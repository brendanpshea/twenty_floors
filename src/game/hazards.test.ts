import { describe, expect, it } from 'vitest';
import { noticeDc } from '../core/hazards';
import type { GridPos } from '../core/types';
import { heroTrapSense } from '../rules';
import { FloorSession } from './floorSession';
import { blockedAt } from './floorState';
import { quickCharacter } from './quickBuild';
import { makeHarness } from './testing/fakes';

/** A peaceful deep floor (no fight triggers) with the whole floor in view. */
async function floor(opts: { depth: number; seed?: number; wis?: number; int?: number; level?: number }) {
  const seed = opts.seed ?? 3;
  // Floor 14 of seed 3 is an ice floor (pinned: the run plan changes whenever a theme is added to the pool).
  const h = makeHarness({ reveal: true, peace: true, depth: opts.depth, seed, ...(opts.depth === 14 && seed === 3 ? { theme: 'ice' as const } : {}) }, {});
  const pc = quickCharacter(opts.level ?? opts.depth);
  if (opts.wis !== undefined) pc.build.baseAbilities.wis = opts.wis;
  if (opts.int !== undefined) pc.build.baseAbilities.int = opts.int;
  const run = { slot: 1 as const, runSeed: seed, depth: opts.depth, pc, shortRestsLeft: 1 };
  const s = new FloorSession(h.deps, run, 1);
  await s.enter();
  const ctx = (s as unknown as { ctx: { reveal(): void } }).ctx;
  return { h, s, st: s.state, ctx };
}

const near = (a: GridPos, b: GridPos): GridPos => ({ x: a.x + (a.x < b.x ? 1 : -1), y: a.y });

describe('floor hazards while exploring', () => {
  it('thin ice is only noticed by a hero whose passive Perception or Investigation reaches the notice DC', async () => {
    const dc = noticeDc(14);
    const blind = await floor({ depth: 14, wis: 1, int: 1 });
    const keen = await floor({ depth: 14, wis: 30, int: 1 });
    expect(heroTrapSense(blind.st.pc).passive).toBeLessThan(dc);
    expect(heroTrapSense(keen.st.pc).passive).toBeGreaterThanOrEqual(dc);
    for (const f of [blind, keen]) {
      const hz = f.st.nav.hazards;
      expect(hz?.list.some((h) => h.kind === 'thinIce')).toBe(true);
      // Walk to the middle of a patch of ice: everything in range and in sight is tested once.
      const first = hz?.list.find((h) => h.kind === 'thinIce');
      f.st.player.pos = { ...(first?.pos as GridPos) };
      f.ctx.reveal();
    }
    const spotted = (f: typeof blind): number => f.st.nav.hazards?.spotted.size ?? 0;
    expect(spotted(blind)).toBe(0);
    expect(spotted(keen)).toBeGreaterThan(0);
    // One roll per hazard: the blind hero does not get another chance by looking again.
    const hz = blind.st.nav.hazards;
    expect(hz?.checked.size).toBeGreaterThan(0);
    blind.ctx.reveal();
    expect(spotted(blind)).toBe(0);
    expect(keen.st.log.some((l) => /You spot .*thin ice .*(Perception|Investigation) \d+ vs DC \d+/i.test(l))).toBe(true);
  });

  it('a noticed patch is walked around: the paths of the hero treat it as blocked', async () => {
    const f = await floor({ depth: 14, wis: 30 });
    const hz = f.st.nav.hazards;
    const ice = hz?.list.find((h) => h.kind === 'thinIce');
    expect(ice).toBeDefined();
    const cell = ice?.pos as GridPos;
    expect(blockedAt(f.st)(cell)).toBe(false);
    hz?.spotted.add(ice?.id as string);
    expect(blockedAt(f.st)(cell)).toBe(true);
    expect(blockedAt(f.st, { crossTraps: true })(cell)).toBe(true);
    // A broken (gone) hazard is no longer a hazard cell.
    hz?.breakAt(cell);
    expect(blockedAt(f.st)(cell)).toBe(false);
  });

  it('thin ice nobody noticed gives way underfoot: open water, one dose of cold, the hero wades on', async () => {
    const f = await floor({ depth: 14, wis: 1, int: 1 });
    const hz = f.st.nav.hazards;
    const ice = hz?.list.find((h) => h.kind === 'thinIce');
    const cell = ice?.pos as GridPos;
    // Stand next to the ice and walk onto it.
    const start = near(cell, { x: cell.x + 1, y: cell.y });
    f.st.player.pos = start;
    const full = f.st.player.hp;
    await f.s.explore.walkToCell(cell);
    expect(f.st.nav.hazardAt(cell)).toBe('water');
    expect(hz?.gone.has(ice?.id as string)).toBe(true);
    expect(f.st.player.hp).toBeLessThan(full);
    expect(f.st.player.hp).toBeGreaterThanOrEqual(1);
    expect(f.st.log.some((l) => /crashes through the thin ice/i.test(l))).toBe(true);
    // The renderer shows open water there.
    expect(f.st.hazardVis.gone.has(ice?.id as string)).toBe(true);
  });

  it('a snapshot keeps what was noticed and what has gone, and puts the nav grid back', async () => {
    const f = await floor({ depth: 14 });
    const hz = f.st.nav.hazards;
    const a = hz?.list.filter((h) => h.kind === 'thinIce')[0];
    const b = hz?.list.filter((h) => h.kind === 'thinIce')[1];
    hz?.spotted.add(a?.id as string);
    hz?.breakAt(b?.pos as GridPos);
    const snap = hz?.snapshot() ?? [];
    expect(snap.length).toBe(2);
    hz?.restore([]);
    expect(f.st.nav.hazardAt(b?.pos as GridPos)).toBe('none');
    expect(hz?.spotted.size).toBe(0);
    hz?.restore(snap);
    expect(hz?.spotted.has(a?.id as string)).toBe(true);
    expect(hz?.gone.has(b?.id as string)).toBe(true);
    expect(f.st.nav.hazardAt(b?.pos as GridPos)).toBe('water');
  });
});
