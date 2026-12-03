import { describe, expect, it } from 'vitest';
import type { Rng } from '../core/rng';
import type { GridPos } from '../core/types';
import { createTrap, disarmBonus, newCompanionState, type TrapInstance } from '../rules';
import type { TrapId } from '../data/traps';
import type { FloorOutcome } from './deps';
import { FloorSession } from './floorSession';
import { samePos } from './floorState';
import { clearTrapEffects } from './traps';
import { quickCharacter } from './quickBuild';
import { ScriptedRng } from '../rules/testing/fixtures';
import { makeHarness, until } from './testing/fakes';
import type { FakeUiScript } from './testing/fakes';

/** A peaceful floor (no fight triggers), the hero set to a Wisdom, no traps but the ones a test puts down. */
async function floor(opts: { wis?: number; hp?: number; depth?: number; level?: number; companion?: boolean; script?: FakeUiScript; seed?: number } = {}) {
  const depth = opts.depth ?? 1;
  const seed = opts.seed ?? 3;
  const h = makeHarness({ reveal: true, peace: true, depth, seed }, opts.script ?? {});
  const pc = quickCharacter(opts.level ?? 1);
  if (opts.wis !== undefined) pc.build.baseAbilities.wis = opts.wis;
  if (opts.hp !== undefined) pc.maxHp = pc.hp = opts.hp;
  const run = { slot: 1 as const, runSeed: seed, depth, pc, shortRestsLeft: 1, ...(opts.companion ? { companion: newCompanionState('blink_dog', pc.level) } : {}) };
  const s = new FloorSession(h.deps, run, 1);
  await s.enter();
  const st = s.state;
  st.traps.length = 0;
  // A boss door would shut the route to the stairs (these tests walk toward them): the door is taken as open.
  if (st.plan.lock?.kind === 'boss') st.nav.setGate?.(st.plan.lock.gate, false);
  const ctx = (s as unknown as { ctx: { reveal(): void } }).ctx;
  let outcome: FloorOutcome | null = null;
  void s.outcome.then((o) => (outcome = o));
  return { h, s, st, ctx, outcome: () => outcome };
}
type Fl = Awaited<ReturnType<typeof floor>>;

const put = (f: Fl, kind: TrapId, pos: GridPos, over: Partial<TrapInstance> = {}): TrapInstance => {
  const t = createTrap(`trap_${f.st.traps.length}`, kind, pos, f.st.depth, f.st.plan.theme);
  Object.assign(t, over);
  f.st.traps.push(t);
  return t;
};

/** The hero's walk from the entrance toward the stairs. */
function route(f: Fl): GridPos[] {
  const path = f.st.nav.findPath(f.st.player.pos, f.st.plan.exit) as GridPos[];
  return [f.st.player.pos, ...path];
}

/** A cell on the route and the goal beyond it: `around` says whether the floor has another way past the cell. */
function crossing(f: Fl, around: boolean): { at: GridPos; goal: GridPos } {
  const r = route(f);
  for (let i = 4; i < r.length - 4; i++) {
    const at = r[i] as GridPos;
    const goal = r[Math.min(r.length - 1, i + 3)] as GridPos;
    const alt = f.st.nav.findPath(f.st.player.pos, goal, { blocked: (p) => samePos(p, at) });
    if ((alt !== null) === around) return { at, goal };
  }
  throw new Error('no such crossing on this floor');
}

describe('a trap while exploring', () => {
  it('goes off under the hero: the walk stops on the trap, the log says so, the hero is hurt, the trap is sprung', async () => {
    const f = await floor({ wis: 1 });
    const { at, goal } = crossing(f, false);
    const t = put(f, 'hiddenPit', at);
    const before = f.st.player.hp;
    await f.s.explore.walkToCell(goal);
    expect(f.st.player.pos).toEqual(at);
    expect(f.st.player.hp).toBeLessThan(before);
    expect(f.st.player.hp).toBeGreaterThanOrEqual(1);
    expect(t.sprung).toBe(true);
    expect(t.spent).toBe(true);
    expect(f.st.log.some((l) => /sets off a hidden pit/i.test(l))).toBe(true);
    // The hero can go on from there; a sprung trap is only a marker.
    await f.s.explore.walkToCell(goal);
    expect(f.st.player.pos).toEqual(goal);
    expect(f.st.player.hp).toBeGreaterThanOrEqual(1);
  });

  it('FAIRNESS: a hero at full hit points is never taken to 0 by a trap, only to 1', async () => {
    const f = await floor({ wis: 1, hp: 10, depth: 20 });
    delete f.st.player.resources['lastStand'];
    const { at, goal } = crossing(f, false);
    put(f, 'hiddenPit', at); // 12d6 at depth 20: at least 12
    await f.s.explore.walkToCell(goal);
    expect(f.st.player.hp).toBe(1);
    expect(f.st.player.dead).toBeFalsy();
    expect(f.outcome()).toBeNull();
    expect(f.st.log.some((l) => /survives at 1 HP/.test(l))).toBe(true);
  });

  it('but a hero who was already hurt can be killed by one: the floor ends in a death', async () => {
    const f = await floor({ wis: 1, hp: 10, depth: 20 });
    delete f.st.player.resources['lastStand'];
    f.st.player.hp = 9;
    const { at, goal } = crossing(f, false);
    put(f, 'hiddenPit', at);
    await f.s.explore.walkToCell(goal);
    expect(await until(() => f.outcome() !== null)).toBe(true);
    expect(f.outcome()).toEqual({ type: 'dead', killedBy: 'Hidden Pit' });
  });

  it('the Falling Net outside a fight is damage only: it never restrains', async () => {
    const f = await floor({ wis: 1 });
    const { at, goal } = crossing(f, false);
    f.st.trapRng = fixedRng([1, 3, 3, 3, 3, 99]); // fails the save, 4d6 or so, no lingering effect
    put(f, 'fallingNet', at);
    const hp = f.st.player.hp;
    await f.s.explore.walkToCell(goal);
    expect(f.st.player.conditions.some((c) => c.condition === 'restrained')).toBe(false);
    expect(f.st.player.hp).toBeLessThan(hp);
    expect(f.st.log.some((l) => /pulls free/.test(l))).toBe(false);
  });

  it('a rare lingering effect rides into the next fight, runs out there, and a rest clears it', async () => {
    const f = await floor({ wis: 1, hp: 80 });
    const { at, goal } = crossing(f, false);
    f.st.trapRng = fixedRng([1, 5, 5, 5, 5, 1]); // fails the save, damage, d100 = 1: lingers
    put(f, 'fallingNet', at);
    await f.s.explore.walkToCell(goal);
    const slowed = () => f.st.player.conditions.find((c) => c.condition === 'slowed');
    expect(slowed()).toMatchObject({ rounds: 5, sourceId: 'trap' });
    expect(f.st.log.some((l) => /bruised and slowed/.test(l))).toBe(true);
    // A rebuild of the hero (a potion, gear) keeps it.
    (f.s as unknown as { ctx: { rebuildPlayer(): void } }).ctx.rebuildPlayer();
    expect(slowed()).toBeDefined();
    // The condition is on the creature that enters the next fight; clearing is what a rest does.
    clearTrapEffects(f.st.player);
    expect(slowed()).toBeUndefined();
  });

  it('a companion that follows onto a trap that is still live (the statue resets) sets it off too', async () => {
    const f = await floor({ wis: 1, level: 6, depth: 4, companion: true });
    const { at, goal } = crossing(f, false);
    const t = put(f, 'fireStatue', at);
    const pal = f.st.companion?.creature as NonNullable<typeof f.st.companion>['creature'];
    const hpBefore = pal.hp;
    await f.s.explore.walkToCell(goal);
    expect(t.sprung).toBe(true);
    // The hero stopped on the plate; walking on drags the companion over the same cell.
    await f.s.explore.walkToCell(goal);
    await f.s.explore.walkToCell(goal);
    const companionHit = f.st.log.filter((l) => /^.*sets off a fire-casting statue/.test(l) && l.includes(pal.name));
    expect(companionHit.length + (pal.hp < hpBefore ? 1 : 0)).toBeGreaterThan(0);
  });
});

/** An rng for trap rolls: every fork rolls these d20s first (ScriptedRng), then plays on. */
function fixedRng(queue: number[]): Rng {
  const r = new ScriptedRng(1);
  r.queue = queue;
  return { fork: () => r } as unknown as Rng;
}

describe('spotting traps by passive Perception', () => {
  it('a sharp hero spots a trap that comes within four cells, once, with the numbers in the log', async () => {
    const f = await floor({ wis: 20 });
    const r = route(f);
    const t = put(f, 'hiddenPit', r[2] as GridPos);
    f.ctx.reveal();
    expect(t.spotted).toBe(true);
    expect(f.st.log.some((l) => /^You spot a hidden pit \(Perception \d+ vs DC 15\)\.$/.test(l))).toBe(true);
  });

  it('a dull hero walks right past: checked once, not spotted, the trap stays invisible', async () => {
    const f = await floor({ wis: 1 });
    const r = route(f);
    const t = put(f, 'hiddenPit', r[2] as GridPos);
    f.ctx.reveal();
    expect(t.checked).toBe(true);
    expect(t.spotted).toBe(false);
    expect(f.st.log.some((l) => /You spot an? .*\(Perception/.test(l))).toBe(false);
  });

  it('a trap out of range is not checked yet', async () => {
    const f = await floor({ wis: 20 });
    const r = route(f);
    const t = put(f, 'hiddenPit', r[Math.min(r.length - 1, 12)] as GridPos);
    f.ctx.reveal();
    expect(t.checked).toBe(false);
  });
});

describe('walking around and over spotted traps', () => {
  it('the hero walks around a spotted trap when there is a way around', async () => {
    const f = await floor();
    const { at, goal } = crossing(f, true);
    const t = put(f, 'hiddenPit', at, { spotted: true, checked: true });
    await f.s.explore.walkToCell(goal);
    expect(f.st.player.pos).toEqual(goal);
    expect(t.sprung).toBe(false);
    expect(f.h.ui.confirms).toHaveLength(0);
  });

  it('when the only way crosses one it asks "Walk over the ...?"; Stay keeps the hero where it is', async () => {
    const f = await floor({ script: { confirm: [{ ok: false, remember: false }] } });
    const { at, goal } = crossing(f, false);
    const t = put(f, 'hiddenPit', at, { spotted: true, checked: true });
    const start = { ...f.st.player.pos };
    await f.s.explore.walkToCell(goal);
    const q = f.h.ui.confirms[0] as { title: string };
    expect(q.title).toBe('Walk over the hidden pit?');
    expect(f.st.player.pos).toEqual(start); // it was asked before taking a step
    expect(samePos(f.st.player.pos, at)).toBe(false);
    expect(t.sprung).toBe(false);
  });

  it('and Walk over goes across and sets it off', async () => {
    const f = await floor({ wis: 20, script: { confirm: [{ ok: true, remember: false }] } });
    const { at, goal } = crossing(f, false);
    const t = put(f, 'hiddenPit', at, { spotted: true, checked: true });
    await f.s.explore.walkToCell(goal);
    expect(f.h.ui.confirms).toHaveLength(1);
    expect(t.sprung).toBe(true);
    expect(f.st.player.pos).toEqual(at);
  });

  it('hover and click show what a spotted trap does', async () => {
    const f = await floor();
    const { at } = crossing(f, true);
    put(f, 'hiddenPit', at, { spotted: true, checked: true });
    f.s.explore.hover({ cell: at, entityId: null });
    expect(f.st.prompt).toBe('Hidden Pit: 1d6 fall damage. Disarm DC 15.');
  });
});

describe('disarming', () => {
  /** A spotted trap with the hero standing next to it and the next trap-roll d20 scripted so the total is `total`. */
  async function setup(total: number, kind: TrapId = 'hiddenPit', script: FakeUiScript = {}) {
    const f = await floor({ wis: 1, script });
    const { at } = crossing(f, true);
    const t = put(f, kind, at, { spotted: true, checked: true });
    const next = (f.st.nav.findPath(f.st.player.pos, at) as GridPos[]).slice(-2)[0] ?? f.st.player.pos;
    f.st.player.pos = { ...next };
    f.h.renderer.placeEntity('player', next);
    f.st.trapRng = fixedRng([total - disarmBonus(f.st.pc)]);
    return { f, t };
  }

  it('asks "Disarm (Sleight of Hand DC 15)?"; success removes the trap and says so', async () => {
    const { f, t } = await setup(15);
    await f.s.explore.disarm(t.id);
    expect((f.h.ui.confirms[0] as { title: string }).title).toBe('Disarm (Sleight of Hand DC 15)?');
    expect(f.st.traps).toHaveLength(0);
    expect(f.st.log.some((l) => /^You disarm the hidden pit \(Sleight of Hand 15 vs DC 15\)\.$/.test(l))).toBe(true);
  });

  it('any failed check sets the trap off on the hero (no second try)', async () => {
    const { f, t } = await setup(14);
    const hp = f.st.player.hp;
    await f.s.explore.disarm(t.id);
    expect(t.sprung).toBe(true);
    expect(f.st.player.hp).toBeLessThan(hp);
    expect(f.st.log.some((l) => /goes off \(Sleight of Hand 14 vs DC 15\)/.test(l))).toBe(true);
    expect(f.st.log.some((l) => /fail to disarm/.test(l))).toBe(false);
  });

  it('declining the question does nothing; clicking a spotted trap walks next to it first', async () => {
    const f = await floor({ wis: 1, script: { confirm: [{ ok: false, remember: false }] } });
    const { at } = crossing(f, true);
    const t = put(f, 'collapsingRoof', at, { spotted: true, checked: true });
    await f.s.explore.tap({ cell: at, entityId: null });
    expect(f.h.ui.confirms).toHaveLength(1);
    expect((f.h.ui.confirms[0] as { title: string }).title).toBe('Disarm (Sleight of Hand DC 11)?');
    expect(Math.max(Math.abs(f.st.player.pos.x - at.x), Math.abs(f.st.player.pos.y - at.y))).toBe(1);
    expect(f.st.traps).toContain(t);
  });
});
