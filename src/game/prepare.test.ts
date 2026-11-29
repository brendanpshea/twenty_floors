import { describe, expect, it } from 'vitest';
import type { GridPos, PlayerCharacter } from '../core/types';
import { applyLevelUp, previewLevelUp, suggestedLevelChoices } from '../rules';
import { concentratingOn } from '../rules/spells';
import type { RunState } from './deps';
import { FloorSession } from './floorSession';
import { quickCharacter } from './quickBuild';
import { makeHarness, until } from './testing/fakes';
import type { Harness } from './testing/fakes';

/** HOUSE RULE (Prepared Hunter): the explore bar casts conjure spells and buffs before the fight; they take effect as it starts. */
function rangerAt(level: number): PlayerCharacter {
  let p = quickCharacter(1, { cls: 'ranger' });
  while (p.level < level && previewLevelUp(p)) p = applyLevelUp(p, suggestedLevelChoices(p));
  return p;
}

async function enter(level: number, confirm: { ok: boolean; remember: boolean }[] = []) {
  const h = makeHarness({ reveal: true }, { confirm });
  const run: RunState = { slot: 1, runSeed: 5, depth: 1, pc: rangerAt(level), shortRestsLeft: 2 };
  const s = new FloorSession(h.deps, run, 1);
  await s.enter();
  return { h, s };
}

const press = async (s: FloorSession, spellId: string): Promise<void> => {
  s.handleIntent({ type: 'selectAction', actionId: `cast_prep:${spellId}` });
  await until(() => false, 300);
};
const slot3 = (s: FloorSession): number => s.state.pc.resources['slot3']?.current ?? 0;

function neighbour(s: FloorSession, p: GridPos): GridPos {
  const st = s.state;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const c = { x: p.x + dx, y: p.y + dy };
      if ((dx || dy) && st.nav.inBounds(c) && st.nav.isWalkable(c) && !st.monsters.some((m) => m.creature.pos.x === c.x && m.creature.pos.y === c.y)) return c;
    }
  }
  throw new Error('no free cell');
}

async function startFight(s: FloorSession, h: Harness): Promise<void> {
  const st = s.state;
  const mon = st.monsters.find((m) => !m.creature.dead) as NonNullable<(typeof st.monsters)[number]>;
  const at = neighbour(s, mon.creature.pos);
  st.player.pos = at;
  h.renderer.placeEntity('player', at);
  void s.combat.begin(st.monsters.filter((m) => m.roomId === mon.roomId));
  expect(await until(() => s.combat.playerTurn)).toBe(true);
}

describe('manual precast on the explore bar', () => {
  it('shows the prep buttons for a Ranger only', async () => {
    const { h } = await enter(9);
    const ids = h.ui.hud?.actions.map((a) => a.id) ?? [];
    expect(ids).toContain('cast_prep:conjure_animals');
    expect(ids).toContain('cast_prep:barkskin');
    const fighter = makeHarness({ reveal: true });
    const s = new FloorSession(fighter.deps, { slot: 1, runSeed: 5, depth: 1, pc: quickCharacter(3), shortRestsLeft: 2 }, 1);
    await s.enter();
    expect((fighter.ui.hud?.actions ?? []).some((a) => a.id.startsWith('cast_prep:'))).toBe(false);
  });

  it('shows the Paladin its own prep spells (Vigil), and preparing one spends a slot and shows the chip', async () => {
    const h = makeHarness({ reveal: true });
    const s = new FloorSession(h.deps, { slot: 1, runSeed: 5, depth: 1, pc: quickCharacter(1, { cls: 'paladin' }), shortRestsLeft: 2 }, 1);
    await s.enter();
    const ids = h.ui.hud?.actions.map((a) => a.id) ?? [];
    expect(ids).toContain('cast_prep:bless');
    expect(ids).toContain('cast_prep:protection_from_evil_and_good');
    expect(ids).not.toContain('cast_prep:conjure_animals');
    const before = s.state.pc.resources['slot1']?.current ?? 0;
    await press(s, 'protection_from_evil_and_good');
    expect(s.state.pc.resources['slot1']?.current).toBe(before - 1);
    expect(h.ui.hud?.player.prepared?.map((c) => c.name)).toEqual(['Protection from Evil and Good']);
  });

  it('spends the slot at once and shows a "Prepared" chip', async () => {
    const { h, s } = await enter(9);
    const before = slot3(s);
    await press(s, 'conjure_animals');
    expect(slot3(s)).toBe(before - 1);
    expect(s.state.prepared).toEqual([{ spellId: 'conjure_animals', slotLevel: 3 }]);
    expect(h.ui.hud?.player.prepared?.map((c) => c.name)).toEqual(['Conjure Animals']);
    const btn = h.ui.hud?.actions.find((a) => a.id === 'cast_prep:conjure_animals');
    expect(btn?.enabled).toBe(false);
  });

  it('a second concentration spell asks first: declined keeps the first, accepted replaces it with no refund', async () => {
    const { s } = await enter(13, [{ ok: false, remember: false }, { ok: true, remember: false }]);
    await press(s, 'conjure_animals');
    const slot4 = (): number => s.state.pc.resources['slot4']?.current ?? 0;
    const before4 = slot4();
    await press(s, 'conjure_woodland_beings');
    expect(s.state.prepared.map((p) => p.spellId)).toEqual(['conjure_animals']);
    expect(slot4()).toBe(before4);
    await press(s, 'conjure_woodland_beings');
    expect(s.state.prepared.map((p) => p.spellId)).toEqual(['conjure_woodland_beings']);
    expect(slot3(s)).toBe(s.state.pc.resources['slot3']!.max - 1);
  });

  it('takes effect as the next fight starts, at no action cost, and is used up; the bot adds no second conjuration', async () => {
    const { h, s } = await enter(9);
    await press(s, 'conjure_animals');
    const slots = slot3(s);
    await startFight(s, h);
    expect(s.state.prepared).toEqual([]);
    expect(concentratingOn(s.state.player)).toBe('Conjure Animals');
    expect(s.state.log.some((l) => l === 'Prepared: Conjure Animals.')).toBe(true);
    expect(s.state.player.resources['slot3']?.current).toBe(slots);
    const combat = (s.combat as unknown as { combat: { turn: { actionUsed: boolean; bonusUsed: boolean } } }).combat;
    expect(combat.turn.actionUsed).toBe(false);
    expect(combat.turn.bonusUsed).toBe(false);
  });

  it('a rest drops what was prepared, with no refund', async () => {
    const { s } = await enter(9);
    await press(s, 'conjure_animals');
    const spent = slot3(s);
    // No enemy in view: stand far from every monster.
    const st = s.state;
    const far = [...Array(st.nav.height).keys()]
      .flatMap((y) => [...Array(st.nav.width).keys()].map((x) => ({ x, y })))
      .filter((p) => st.nav.isWalkable(p))
      .sort((a, b) => Math.min(...st.monsters.map((m) => Math.abs(m.creature.pos.x - b.x) + Math.abs(m.creature.pos.y - b.y))) - Math.min(...st.monsters.map((m) => Math.abs(m.creature.pos.x - a.x) + Math.abs(m.creature.pos.y - a.y))))[0] as GridPos;
    st.player.pos = far;
    st.monsters.forEach((m) => (m.creature.pos = { x: 0, y: 0 }));
    st.player.hp = 1;
    await s.explore.shortRest();
    expect(s.state.prepared).toEqual([]);
    expect(slot3(s)).toBe(spent); // a short rest does not give slots back to a Ranger
  });
});
