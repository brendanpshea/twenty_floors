import { afterEach, describe, expect, it } from 'vitest';
import { newCompanionState } from '../rules';
import { CHESS_TALKERS, PARLEY_CONTROL, PARLEY_TUNING, isParleyAlly } from '../rules/parley';
import { FloorSession } from './floorSession';
import type { CombatController } from './combatController';
import { hasKey } from './lock';
import { parleyAlly } from './parley';
import { quickCharacter } from './quickBuild';
import { parseResume, type FloorSnapshot } from './resume';
import { makeHarness, type FakeUiScript } from './testing/fakes';

afterEach(() => {
  PARLEY_TUNING.chessChance = 0.75;
  PARLEY_CONTROL.mode = 'auto';
  PARLEY_TUNING.allyLeavesAt = 0;
});

async function enter(seed: number, depth: number, script: FakeUiScript, snap: FloorSnapshot | null = null) {
  const h = makeHarness({ reveal: true, peace: false, depth, seed }, script);
  const run = { slot: 1 as const, runSeed: seed, depth, pc: quickCharacter(Math.max(4, depth)), shortRestsLeft: 1, companion: newCompanionState('sphinx_of_wonder', 4) };
  const s = new FloorSession(h.deps, run, snap?.attempt ?? 1, snap);
  await s.enter();
  const combat = (s as unknown as { combat: CombatController }).combat;
  return { h, s, st: s.state, combat, run };
}

/** A parley floor (with a guard besides the talker in its key room when `guards`). */
async function parleyFloor(script: FakeUiScript, guards: boolean) {
  PARLEY_CONTROL.mode = 'on';
  for (let seed = 1; seed <= 80; seed++) {
    for (const depth of [4, 5, 6, 7]) {
      const f = await enter(seed, depth, script);
      const p = f.st.parley;
      if (!p) continue;
      const carrier = f.st.monsters.find((m) => m.creature.id === p.carrierId)!;
      const others = f.st.monsters.filter((m) => m.roomId === carrier.roomId && m !== carrier);
      if (others.length > 0 || !guards) return { ...f, carrier, others };
    }
  }
  throw new Error('no parley floor');
}

const stored = (s: FloorSession): FloorSnapshot => parseResume(JSON.stringify(s.snapshot())) as FloorSnapshot;

describe('parley flow', () => {
  it('offers the game when a fight with the talker begins; Fight declines it for good', async () => {
    const f = await parleyFloor({ parley: { choice: ['fight'] } }, true);
    await f.combat.begin([f.carrier, ...f.others]);
    expect(f.h.ui.offers).toHaveLength(1);
    expect(f.st.parley?.phase).toBe('declined');
    expect(f.st.parley?.surprise).toBe(false);
    expect(hasKey(f.st.pc)).toBe(false);
    expect(f.combat.combat?.creatures().some((c) => c.id === f.carrier.creature.id && c.faction === 'enemy')).toBe(true);
  });

  it('win: the key, and the talker joins the hero (its guards still fight, with the ally on the hero side)', async () => {
    const f = await parleyFloor({ parley: { choice: ['play'], result: [{ solved: true, hintsUsed: 0, seconds: 30, backedOut: false }] } }, true);
    await f.combat.begin([f.carrier, ...f.others]);
    expect(f.h.ui.games).toHaveLength(1);
    expect(f.st.parley?.phase).toBe('won');
    expect(hasKey(f.st.pc)).toBe(true);
    expect(f.carrier.creature.faction).toBe('ally');
    expect(isParleyAlly(f.carrier.creature)).toBe(true);
    expect(parleyAlly(f.st)).toBe(f.carrier);
    const fighters = f.combat.combat!.creatures();
    expect(fighters.find((c) => c.id === f.carrier.creature.id)?.faction).toBe('ally');
    expect(fighters.filter((c) => c.faction === 'enemy').map((c) => c.id)).not.toContain(f.carrier.creature.id);
    // No surprise round.
    expect(f.st.parley?.surprise).toBe(false);
  });

  it('win with no guards: no fight at all, the talker is simply beside the hero', async () => {
    const f = await parleyFloor({ parley: { choice: ['play'] } }, true);
    await f.combat.begin([f.carrier]);
    expect(f.st.mode).toBe('explore');
    expect(f.combat.combat).toBeNull();
    expect(hasKey(f.st.pc)).toBe(true);
    expect(parleyAlly(f.st)).toBe(f.carrier);
  });

  it('loss: no key, the fight starts at once and every foe acts before the hero (a free surprise round)', async () => {
    const f = await parleyFloor({ parley: { choice: ['play'], result: [{ solved: false, hintsUsed: 0, seconds: 30, backedOut: false }] } }, true);
    // A hero with no way with words: the check that would spare it the surprise cannot succeed.
    f.st.pc.build = { ...f.st.pc.build, skills: [], baseAbilities: { ...f.st.pc.build.baseAbilities, cha: -20 } };
    await f.combat.begin([f.carrier, ...f.others]);
    expect(f.st.parley?.phase).toBe('lost');
    expect(hasKey(f.st.pc)).toBe(false);
    const c = f.combat.combat!;
    expect(c.surprised).toContain('player');
    const heroAt = c.order.indexOf('player');
    const foesAt = c.order.flatMap((id, i) => (c.creature(id)?.faction === 'enemy' ? [i] : []));
    expect(foesAt.length).toBeGreaterThan(0);
    for (const i of foesAt) expect(i).toBeLessThan(heroAt);
    // The foes' side is the whole group.
    expect(c.creature(f.carrier.creature.id)?.faction).toBe('enemy');
  });

  it('a chess-minded talker offers chess: the offer says so, the game is a chess problem on the floor theme, a win joins it', async () => {
    PARLEY_TUNING.chessChance = 1;
    const script = { parley: { choice: ['play' as const], result: [{ solved: true, hintsUsed: 1, seconds: 30, backedOut: false }] } };
    const f = await parleyFloor(script, false);
    (CHESS_TALKERS as string[]).push(f.carrier.creature.defId);
    try {
      await f.combat.begin([f.carrier, ...f.others]);
    } finally {
      (CHESS_TALKERS as string[]).pop();
    }
    expect(f.h.ui.offers[0]?.game).toBe('chess');
    expect(f.h.ui.offers[0]?.theme).toBe(f.st.plan.theme);
    const req = f.h.ui.games[0];
    expect(req?.game).toBe('chess');
    if (req?.game === 'chess') {
      expect(req.chess.solution.length).toBeGreaterThan(0);
      expect(req.theme).toBe(f.st.plan.theme);
    }
    expect(f.st.parley?.phase).toBe('won');
    expect(hasKey(f.st.pc)).toBe(true);
    expect(f.run.slot).toBe(1);
  });

  it('backing out of the game is a plain fight, and the offer is not made twice', async () => {
    const f = await parleyFloor({ parley: { choice: ['play', 'play'], result: [{ solved: false, hintsUsed: 0, seconds: 3, backedOut: true }] } }, true);
    await f.combat.begin([f.carrier, ...f.others]);
    expect(f.st.parley?.surprise).toBe(false);
    expect(f.combat.combat?.surprised ?? []).not.toContain('player');
    expect(f.h.ui.offers).toHaveLength(1);
  });

  it('a reload after the win keeps the ally, the key and the phase', async () => {
    const f = await parleyFloor({ parley: { choice: ['play'] } }, true);
    await f.combat.begin([f.carrier]);
    f.carrier.creature.hp = Math.max(1, f.carrier.creature.hp - 3);
    const snap = stored(f.s);
    expect(snap.base.parley?.[0]).toBe(2);
    const g = await enter(f.run.runSeed, f.run.depth, { parley: {} }, snap);
    const m = g.st.monsters.find((x) => x.creature.id === f.carrier.creature.id)!;
    expect(g.st.parley?.phase).toBe('won');
    expect(m.creature.faction).toBe('ally');
    expect(m.creature.hp).toBe(f.carrier.creature.hp);
    expect(parleyAlly(g.st)).toBe(m);
    expect(g.st.lock?.keyGiven).toBe(true);
  });

  it('an ally at or under the weakening threshold leaves after a fight (off by default)', async () => {
    PARLEY_TUNING.allyLeavesAt = 0.5;
    const f = await parleyFloor({ parley: { choice: ['play'] } }, true);
    await f.combat.begin([f.carrier]);
    f.carrier.creature.hp = Math.floor(f.carrier.creature.maxHp / 2);
    const { afterFightAlly } = await import('./parley');
    const ctx = (f.s as unknown as { ctx: Parameters<typeof afterFightAlly>[0] }).ctx;
    expect(afterFightAlly(ctx)).toBe(true);
    expect(parleyAlly(f.st)).toBeUndefined();
  });
});
