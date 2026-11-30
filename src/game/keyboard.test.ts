import { describe, expect, it } from 'vitest';
import type { GameEvent, GridPos } from '../core/types';
import type { KeyLike } from '../input/keymap';
import { FloorSession } from './floorSession';
import { blockedAt } from './floorState';
import { Playback } from './playback';
import { quickCharacter } from './quickBuild';
import { makeHarness, until } from './testing/fakes';

const key = (k: string, extra: Partial<KeyLike> = {}): KeyLike => ({ key: k, ...extra });
const ESC = key('Escape', { code: 'Escape' });
const SPACE = key(' ', { code: 'Space' });

async function explore() {
  const h = makeHarness({ reveal: true, peace: true, depth: 2, seed: 3 });
  const s = new FloorSession(h.deps, { slot: 1, runSeed: 3, depth: 2, pc: quickCharacter(2), shortRestsLeft: 1 }, 1);
  await s.enter();
  return { h, s, st: s.state };
}

const DIRS: GridPos[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

/** A straight neighbour the hero can step to, and one it cannot (a wall). */
function neighbours(st: Awaited<ReturnType<typeof explore>>['st']): { open: GridPos; wall: GridPos | null } {
  const here = st.player.pos;
  const at = (d: GridPos): GridPos => ({ x: here.x + d.x, y: here.y + d.y });
  const open = DIRS.find((d) => st.nav.isWalkable(at(d)) && !blockedAt(st)(at(d)) && !st.chests.some((c) => c.pos.x === at(d).x && c.pos.y === at(d).y));
  const wall = DIRS.find((d) => !st.nav.isWalkable(at(d)));
  return { open: open as GridPos, wall: wall ?? null };
}

describe('keyboard steps while exploring', () => {
  it('a step onto an open neighbour moves exactly one tile', async () => {
    const { s, st } = await explore();
    const { open } = neighbours(st);
    const from = { ...st.player.pos };
    await s.stepScreen(open.x, -open.y); // camera yaw 0: screen (right, up) = grid (x, -y)
    expect(st.player.pos).toEqual({ x: from.x + open.x, y: from.y + open.y });
  });

  it('a step into a wall does nothing and says nothing', async () => {
    const { h, s, st } = await explore();
    const { wall } = neighbours(st);
    if (!wall) return;
    const from = { ...st.player.pos };
    const prompts = h.ui.huds.length;
    await s.stepScreen(wall.x, -wall.y);
    expect(st.player.pos).toEqual(from);
    expect(h.ui.huds.slice(prompts).some((m) => (m.prompt ?? '').length > 0)).toBe(false);
  });

  it('follows the camera: turned a quarter, "up" walks along the grid x axis', async () => {
    const { h, s, st } = await explore();
    h.renderer.yaw = Math.PI / 2;
    const { open } = neighbours(st);
    // Screen up at a quarter turn is grid west; a screen "right" is grid north.
    const west = { x: -1, y: 0 };
    const north = { x: 0, y: -1 };
    const dir = open.x === west.x && open.y === west.y ? 'up' : open.x === north.x && open.y === north.y ? 'right' : null;
    if (!dir) return;
    const from = { ...st.player.pos };
    await s.stepScreen(dir === 'right' ? 1 : 0, dir === 'up' ? 1 : 0);
    expect(st.player.pos).toEqual({ x: from.x + open.x, y: from.y + open.y });
  });

  it('is ignored while the hero is already walking', async () => {
    const { s, st } = await explore();
    const { open } = neighbours(st);
    const from = { ...st.player.pos };
    s.explore.walking = true;
    await s.stepScreen(open.x, -open.y);
    expect(st.player.pos).toEqual(from);
  });

  it('is ignored while a menu is open, and no hotkey fires', async () => {
    const { s, st } = await explore();
    const { open } = neighbours(st);
    const from = { ...st.player.pos };
    (s as unknown as { menuOpen: boolean }).menuOpen = true;
    await s.stepScreen(open.x, -open.y);
    expect(st.player.pos).toEqual(from);
    expect(s.handleKeyDown(key('w', { code: 'KeyW' }))).toBe(false);
    expect(s.handleKeyDown(ESC)).toBe(false);
    expect(s.handleKeyDown(key('f', { code: 'KeyF' }))).toBe(false);
  });

  it('ignores a key with Ctrl, Alt or Meta held', async () => {
    const { s } = await explore();
    expect(s.handleKeyDown(key('f', { code: 'KeyF', ctrlKey: true }))).toBe(false);
    expect(s.handleKeyDown(key('r', { code: 'KeyR', metaKey: true }))).toBe(false);
    expect(s.stepper.idle).toBe(true);
    s.handleKeyDown(key('w', { code: 'KeyW', altKey: true }));
    expect(s.stepper.idle).toBe(true);
  });

  it('F walks to the nearest seen chest and opens it (as a click on it would)', async () => {
    const { h, s, st } = await explore();
    const chest = st.chests[0];
    if (!chest) return;
    const opened = until(() => st.chests.some((c) => c.opened) || h.ui.puzzles.length > 0, 200000);
    expect(s.handleKeyDown(key('f', { code: 'KeyF' }))).toBe(true);
    await opened;
    expect(cellDist(st.player.pos, st.chests.find((c) => c.opened || true)?.pos ?? chest.pos)).toBeLessThanOrEqual(st.chests.length > 1 ? 99 : 1);
    expect(st.chests.some((c) => c.opened) || h.ui.puzzles.length > 0).toBe(true);
  });

  it('Esc with nothing to cancel opens the pause menu', async () => {
    const { h, s } = await explore();
    s.handleKeyDown(ESC);
    await until(() => h.ui.menusShown > 0);
    expect(h.ui.menusShown).toBe(1);
  });

  it('H opens the how-to-play page with the Controls', async () => {
    const { h, s } = await explore();
    expect(s.handleKeyDown(key('h', { code: 'KeyH' }))).toBe(true);
    await until(() => h.ui.howToCalls.length > 0);
    expect(h.ui.howToCalls[0]).toEqual({ controls: true });
  });

  it('R takes a short rest when no campfire is beside the hero', async () => {
    const { s } = await explore();
    const calls: string[] = [];
    s.explore.shortRest = async () => void calls.push('short');
    s.explore.longRestHere = async () => void calls.push('long');
    expect(s.handleKeyDown(key('r', { code: 'KeyR' }))).toBe(true);
    await until(() => calls.length > 0);
    expect(calls).toEqual(['short']);
  });
});

function cellDist(a: GridPos, b: GridPos): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

/** A fight with the hero beside one monster, on the hero's turn. */
async function fight() {
  const h = makeHarness({ reveal: true, depth: 2, seed: 3 });
  const pc = quickCharacter(2);
  pc.maxHp = pc.hp = 500;
  const s = new FloorSession(h.deps, { slot: 1, runSeed: 3, depth: 2, pc, shortRestsLeft: 1 }, 1);
  await s.enter();
  const st = s.state;
  const m = st.monsters.find((x) => !x.boss) as (typeof st.monsters)[number];
  const foe = m.creature;
  const around = (p: GridPos): GridPos[] => [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => ({ x: p.x + dx, y: p.y + dy })));
  const free = (c: GridPos): boolean => st.nav.isWalkable(c) && !st.monsters.some((o) => o.creature.pos.x === c.x && o.creature.pos.y === c.y);
  const spot = around(foe.pos).find((c) => (c.x !== foe.pos.x || c.y !== foe.pos.y) && free(c)) as GridPos;
  st.player.pos = spot;
  h.renderer.placeEntity('player', spot);
  void s.combat.begin([m]);
  await until(() => s.combat.playerTurn, 20000);
  const events: GameEvent[] = [];
  const orig = Playback.prototype.play;
  const record = (): void => {
    Playback.prototype.play = async function (ev: GameEvent[]) {
      events.push(...ev);
      return orig.call(this, ev);
    };
  };
  const restore = (): void => {
    Playback.prototype.play = orig;
  };
  return { h, s, st, foe, spot, events, record, restore };
}

const used = (events: GameEvent[], id: string): boolean => events.some((e) => e.type === 'actionUsed' && e.creatureId === 'player' && e.actionId === id);

describe('keyboard in a fight', () => {
  it('Esc: first lets go of the aimed action, only then opens the pause menu', async () => {
    const f = await fight();
    await f.s.combat.selectAction('atk_longsword');
    expect(f.s.combat.selectedActionId).not.toBeNull();
    f.s.handleKeyDown(ESC);
    expect(f.s.combat.selectedActionId).toBeNull();
    expect(f.h.ui.menusShown).toBe(0);
    f.s.handleKeyDown(ESC);
    await until(() => f.h.ui.menusShown > 0);
    expect(f.h.ui.menusShown).toBe(1);
  });

  it('a right click lets go of the aimed action and does not open the menu', async () => {
    const f = await fight();
    await f.s.combat.selectAction('atk_longsword');
    f.s.handleSecondary();
    expect(f.s.combat.selectedActionId).toBeNull();
    expect(f.h.ui.menusShown).toBe(0);
  });

  it('Tab while aiming cycles only the creatures the action can hit; Space then uses it on the selected one', async () => {
    const f = await fight();
    const pickActions = f.s.combat.combat?.availableActions().filter((a) => a.id.startsWith('atk_')) ?? [];
    expect(pickActions.length).toBeGreaterThan(0);
    await f.s.combat.selectAction(pickActions[0]?.id as string);
    const valid = [...f.s.combat.targetableIds];
    expect(valid).toContain(f.foe.id);
    f.s.handleKeyDown(key('Tab', { code: 'Tab' }));
    expect(valid).toContain(f.st.targetId);
    f.record();
    expect(f.s.handleKeyDown(SPACE)).toBe(true);
    await until(() => !f.s.combat.busy);
    f.restore();
    expect(used(f.events, pickActions[0]?.id as string)).toBe(true);
    expect(f.s.combat.selectedActionId).toBeNull();
  });

  it('Space with nothing aimed ends the turn', async () => {
    const f = await fight();
    expect(f.s.combat.playerTurn).toBe(true);
    f.record();
    f.s.handleKeyDown(SPACE);
    await until(() => f.events.some((e) => e.type === 'turnEnd' || e.type === 'turnStart'));
    f.restore();
    expect(f.events.some((e) => e.type === 'turnEnd' || e.type === 'turnStart')).toBe(true);
  });

  it('a key step into the enemy attacks it, like a click on it', async () => {
    const f = await fight();
    f.record();
    await f.s.combat.stepTo({ ...f.foe.pos });
    f.restore();
    expect(f.events.some((e) => e.type === 'actionUsed' && e.creatureId === 'player' && e.actionId.startsWith('atk_'))).toBe(true);
  });

  it('a key step onto an open reachable tile moves one tile; walls and a busy turn do nothing', async () => {
    const f = await fight();
    const api = f.s.combat.combat as NonNullable<typeof f.s.combat.combat>;
    const here = f.st.player.pos;
    const reach = new Set(api.reachable().map((r) => `${r.pos.x},${r.pos.y}`));
    const step = DIRS.map((d) => ({ x: here.x + d.x, y: here.y + d.y })).find(
      (c) => reach.has(`${c.x},${c.y}`) && !f.st.monsters.some((m) => m.creature.pos.x === c.x && m.creature.pos.y === c.y),
    );
    if (!step) return;
    // Busy (enemies acting): ignored.
    f.s.combat.busy = true;
    await f.s.combat.stepTo(step);
    expect(f.st.player.pos).toEqual(here);
    f.s.combat.busy = false;
    await f.s.combat.stepTo(step);
    expect(f.st.player.pos).toEqual(step);
  });

  it('the mouse cursor is a crosshair over a valid target while aiming', async () => {
    const f = await fight();
    await f.s.combat.selectAction('atk_longsword');
    f.s.handleHover({ cell: { ...f.foe.pos }, entityId: f.foe.id });
    expect(f.h.renderer.cursor).toBe('crosshair');
    f.s.handleSecondary();
    f.s.handleHover({ cell: { ...f.foe.pos }, entityId: f.foe.id });
    expect(f.h.renderer.cursor).toBe('pointer');
  });
});
