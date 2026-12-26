import { describe, expect, it } from 'vitest';
import { MAX_WINDOW_TYPES, poolSpan, summarize } from './audit';
import { ALL_THEMES, sweep } from './auditSweep';
import { COMPOSE } from './compose';

/** Composition thresholds (see audit.ts and compose.ts): they keep floors from drifting back to piles of clutter. */
const res = sweep(ALL_THEMES, [1, 2, 3, 4], [0]);
const rooms = res.flatMap((r) => r.score.rooms.map((room) => ({ ...room, theme: r.score.theme })));
const sums = summarize(res.map((r) => r.score));

describe('room composition audit', () => {
  it('leaves most of every theme\'s floor clear', () => {
    for (const s of sums) {
      expect(s.clear, `${s.theme} clear`).toBeGreaterThanOrEqual(0.6);
      expect(s.density, `${s.theme} density`).toBeLessThanOrEqual(0.4);
    }
  });

  it('keeps clutter types per room low', () => {
    for (const s of sums) expect(s.types, `${s.theme} types`).toBeLessThanOrEqual(6);
    for (const r of rooms) expect(r.types, `${r.theme} room ${r.id}`).toBeLessThanOrEqual(COMPOSE.types + 6);
  });

  it('has no crowded 3x3 windows to speak of, and no huge clumps', () => {
    for (const s of sums) expect(s.crowded, `${s.theme} crowded`).toBeLessThanOrEqual(0.5);
    for (const r of rooms) {
      expect(r.maxWindowTypes, `${r.theme} room ${r.id}`).toBeLessThanOrEqual(MAX_WINDOW_TYPES + 2);
      if (r.role !== 'boss') expect(r.maxCluster, `${r.theme} room ${r.id} cluster`).toBeLessThanOrEqual(30);
    }
  });

  it('has few stragglers', () => {
    for (const s of sums) expect(s.stragglers, `${s.theme} stragglers`).toBeLessThanOrEqual(1.3);
  });

  it('does not stack decals or put them under props', () => {
    for (const s of sums) expect(s.layering, `${s.theme} layering`).toBeLessThanOrEqual(0.9);
    expect(rooms.reduce((a, r) => a + r.decalOnDecal, 0)).toBeLessThanOrEqual(2);
  });

  it('does not repeat one arrangement through a floor', () => {
    // Over four seeds: one floor of each is a handful of rooms.
    const many = summarize(sweep(ALL_THEMES, [1, 2, 3, 4], [0, 1, 2, 3]).map((r) => r.score));
    for (const s of many) expect(s.repeated, `${s.theme} repeated`).toBeLessThanOrEqual(0.45);
  });
});

describe('pool levels audit', () => {
  it('has no connected pool spanning more than one step (one shared surface, no waterfalls needed)', () => {
    for (const r of res) expect(poolSpan(r.plan), `${r.score.theme} seed ${r.score.seed}`).toBeLessThanOrEqual(1);
  });
});
