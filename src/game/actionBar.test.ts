import { describe, expect, it } from 'vitest';
import type { ActionDef, GameEvent, GridPos, HudModel } from '../core/types';
import { dodgeHintText, splitBarActions } from '../ui/actionBar';
import { FloorSession } from './floorSession';
import { blockedAt } from './floorState';
import { Playback } from './playback';
import { quickCharacter } from './quickBuild';
import { makeHarness, until } from './testing/fakes';
import type { FakeUiScript } from './testing/fakes';

const CUNNING_DASH: ActionDef = { id: 'cunning_dash', name: 'Cunning Action: Dash', description: 'Bonus action Dash.', icon: 'dash', cost: 'bonus', targeting: { kind: 'self' }, effects: ['dash'] };
const CUNNING_DISENGAGE: ActionDef = { id: 'cunning_disengage', name: 'Cunning Action: Disengage', description: 'Bonus action Disengage.', icon: 'disengage', cost: 'bonus', targeting: { kind: 'self' }, effects: ['disengage'] };

/** A fight with the hero beside one monster, on the hero's turn. */
async function fight(script: FakeUiScript = {}, extra: ActionDef[] = []) {
  const h = makeHarness({ reveal: true, depth: 2, seed: 3 }, script);
  const pc = quickCharacter(2);
  pc.maxHp = pc.hp = 500;
  const s = new FloorSession(h.deps, { slot: 1, runSeed: 3, depth: 2, pc, shortRestsLeft: 2 }, 1);
  await s.enter();
  const st = s.state;
  const m = st.monsters.find((x) => !x.boss) as (typeof st.monsters)[number];
  const foe = m.creature;
  const around = (p: GridPos): GridPos[] => [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => ({ x: p.x + dx, y: p.y + dy })));
  const free = (c: GridPos): boolean => st.nav.isWalkable(c) && !st.monsters.some((o) => o.creature.pos.x === c.x && o.creature.pos.y === c.y);
  const spot = around(foe.pos).find((c) => (c.x !== foe.pos.x || c.y !== foe.pos.y) && free(c)) as GridPos;
  st.player.pos = spot;
  h.renderer.placeEntity('player', spot);
  st.player.actions.push(...extra);
  const events: GameEvent[] = [];
  const orig = Playback.prototype.play;
  Playback.prototype.play = async function (ev: GameEvent[]) { events.push(...ev); return orig.call(this, ev); };
  void s.combat.begin([m]);
  await until(() => s.combat.playerTurn, 20000);
  Playback.prototype.play = orig;
  const record = (): void => { Playback.prototype.play = async function (ev: GameEvent[]) { events.push(...ev); return orig.call(this, ev); }; };
  const restore = (): void => { Playback.prototype.play = orig; };
  return { h, s, st, foe, spot, events, record, restore };
}

type Fight = Awaited<ReturnType<typeof fight>>;

/** A cell the hero cannot reach with this turn's movement but can with a Dash (and that is not the foe's own cell). */
function dashCell(f: Fight): GridPos {
  const api = f.s.combat.combat as NonNullable<typeof f.s.combat.combat>;
  const left = api.turn.movementLeft;
  const walk = new Set(api.reachable().map((r) => `${r.pos.x},${r.pos.y}`));
  const blocked = blockedAt(f.st);
  const far = f.st.nav.reachable(f.st.player.pos, left + f.st.player.speed, { blocked });
  const pick = far.filter((r) => !walk.has(`${r.pos.x},${r.pos.y}`) && r.cost > left + 1e-9).sort((a, b) => b.cost - a.cost)[0];
  expect(pick).toBeDefined();
  return (pick as { pos: GridPos }).pos;
}

const actionsUsed = (f: Fight, id: string): boolean => f.events.some((e) => e.type === 'actionUsed' && e.creatureId === 'player' && e.actionId === id);
const lastHud = (f: Fight): HudModel => f.h.ui.huds[f.h.ui.huds.length - 1] as HudModel;

describe('dash by clicking past your move', () => {
  it('asks "Dash here?", spends the action and walks the whole path', async () => {
    const f = await fight();
    const target = dashCell(f);
    f.record();
    await f.s.combat.tap({ cell: target, entityId: null });
    f.restore();
    const q = f.h.ui.confirms[0] as { title: string };
    expect(q.title).toMatch(/Dash here\?.*uses your action/);
    expect(f.st.player.pos).toEqual(target);
    expect(actionsUsed(f, 'dash')).toBe(true);
    expect((f.s.combat.combat as NonNullable<typeof f.s.combat.combat>).turn.actionUsed).toBe(true);
  });

  it('declining the Dash leaves the hero in place with the action unspent', async () => {
    const f = await fight({ confirm: [{ ok: false, remember: false }] });
    const target = dashCell(f);
    await f.s.combat.tap({ cell: target, entityId: null });
    expect(f.st.player.pos).toEqual(f.spot);
    expect((f.s.combat.combat as NonNullable<typeof f.s.combat.combat>).turn.actionUsed).toBe(false);
  });

  it('with Cunning Action the Dash costs the bonus action and the action stays free', async () => {
    const f = await fight({}, [CUNNING_DASH]);
    const target = dashCell(f);
    f.record();
    await f.s.combat.tap({ cell: target, entityId: null });
    f.restore();
    const q = f.h.ui.confirms[0] as { title: string; confirmLabel: string };
    expect(q.title).toMatch(/uses your bonus action/);
    expect(q.confirmLabel).toBe('Dash (bonus action)');
    expect(f.st.player.pos).toEqual(target);
    expect(actionsUsed(f, 'cunning_dash')).toBe(true);
    const turn = (f.s.combat.combat as NonNullable<typeof f.s.combat.combat>).turn;
    expect(turn.bonusUsed).toBe(true);
    expect(turn.actionUsed).toBe(false);
  });

  it('with the action spent and no bonus Dash the old "can\'t move there" message stays', async () => {
    const f = await fight();
    await f.s.combat.selectAction('dodge');
    const target = dashCell(f);
    const before = f.h.ui.confirms.length;
    await f.s.combat.tap({ cell: target, entityId: null });
    expect(f.h.ui.confirms.length).toBe(before);
    expect(f.st.player.pos).toEqual(f.spot);
  });

  it('a Dash that leaves reach still asks about the free hit, and cannot Disengage with the action', async () => {
    const f = await fight();
    const target = dashCell(f);
    await f.s.combat.tap({ cell: target, entityId: null });
    const leave = f.h.ui.confirms.find((c) => (c as { title: string }).title.includes('free hit')) as { lines: string[]; altLabel?: string } | undefined;
    if (leave) {
      expect(leave.altLabel).toBeUndefined();
      expect(leave.lines.join(' ')).toMatch(/Dash takes your action/);
    }
  });

  it('a bonus Dash leaves the action for Disengage in the leave prompt', async () => {
    const f = await fight({ confirm: [{ ok: true, remember: false }, { ok: false, remember: false, alt: true }] }, [CUNNING_DASH]);
    const target = dashCell(f);
    f.record();
    await f.s.combat.tap({ cell: target, entityId: null });
    f.restore();
    const leave = f.h.ui.confirms.find((c) => (c as { title: string }).title.includes('free hit')) as { altLabel?: string } | undefined;
    if (leave) {
      expect(leave.altLabel).toBe('Disengage first');
      expect(actionsUsed(f, 'disengage')).toBe(true);
      expect(f.events.some((e) => e.type === 'actionUsed' && e.name.startsWith('Opportunity'))).toBe(false);
    }
    expect(f.st.player.pos).toEqual(target);
  });
});

describe('Disengage lives in the leave prompt, not on the bar', () => {
  it('the bar holds neither Dash, Disengage nor Dodge; they are in More', async () => {
    const f = await fight();
    const { bar, more } = splitBarActions(lastHud(f).actions);
    for (const id of ['dash', 'disengage', 'dodge']) {
      expect(bar.some((a) => a.id === id)).toBe(false);
      expect(more.some((a) => a.id === id)).toBe(true);
    }
  });

  it('a bonus-action Disengage is offered, labelled, and used first', async () => {
    const f = await fight({ confirm: [{ ok: false, remember: false, alt: true }] }, [CUNNING_DISENGAGE]);
    const away = [-2, -1, 0, 1, 2].flatMap((dx) => [-2, -1, 0, 1, 2].map((dy) => ({ x: f.spot.x + dx, y: f.spot.y + dy })))
      .find((c) => f.st.nav.isWalkable(c) && !f.st.monsters.some((o) => o.creature.pos.x === c.x && o.creature.pos.y === c.y) && Math.max(Math.abs(c.x - f.foe.pos.x), Math.abs(c.y - f.foe.pos.y)) >= 2 && Math.max(Math.abs(c.x - f.spot.x), Math.abs(c.y - f.spot.y)) === 1) as GridPos;
    f.record();
    await f.s.combat.tap({ cell: away, entityId: null });
    f.restore();
    const q = f.h.ui.confirms[0] as { lines: string[]; altLabel?: string };
    expect(q.altLabel).toBe('Disengage first (bonus action)');
    expect(q.lines.join(' ')).toMatch(/uses your bonus action/);
    expect(actionsUsed(f, 'cunning_disengage')).toBe(true);
    expect(f.st.player.pos).toEqual(away);
  });
});

describe('Dodge from the More menu', () => {
  it('Dodge is on the More list and selecting it (the D shortcut sends the same intent) dodges', async () => {
    const f = await fight();
    const { more } = splitBarActions(lastHud(f).actions);
    expect(more.find((a) => a.id === 'dodge')?.enabled).toBe(true);
    f.record();
    await f.s.combat.selectAction('dodge');
    f.restore();
    expect(actionsUsed(f, 'dodge')).toBe(true);
  });
});

describe('End Turn hint', () => {
  it('shows with the action unused and an enemy adjacent, and goes once the action is spent', async () => {
    const f = await fight();
    const hud = lastHud(f);
    expect(hud.combat?.dodgeHint).toBe(true);
    const text = dodgeHintText(hud.combat?.dodgeHint, splitBarActions(hud.actions).more);
    expect(text).toBe('Action unused — Dodge from ⋯ More (or press D)');
    await f.s.combat.selectAction('dodge');
    expect(lastHud(f).combat?.dodgeHint).toBeFalsy();
  });

  it('is absent when no enemy is next to the hero', () => {
    expect(dodgeHintText(undefined, [])).toBeNull();
    expect(dodgeHintText(true, [])).toBeNull();
  });
});
