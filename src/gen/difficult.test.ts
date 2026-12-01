import { describe, expect, it } from 'vitest';
import { generateFloor } from './generate';
import { ALL_THEMES } from './auditSweep';
import { DIFFICULT } from './difficult';
import { buildCost, createNavGrid } from './nav';
import { CellKind } from '../core/types';
import type { FloorPlan, ThemeId } from '../core/types';

const DEPTHS = [3, 9, 14];
const floors: { theme: ThemeId; depth: number; plan: FloorPlan }[] = [];
for (const theme of ALL_THEMES) for (const depth of DEPTHS) for (const seed of [1, 2]) floors.push({ theme, depth, plan: generateFloor({ seed, depth, theme }) });

describe('difficult terrain', () => {
  it('is deterministic by seed', () => {
    const a = generateFloor({ seed: 5, depth: 6, theme: 'ruin' });
    const b = generateFloor({ seed: 5, depth: 6, theme: 'ruin' });
    expect(a.difficult).toEqual(b.difficult);
  });

  it('appears in the themes with rubble, undergrowth, drifts and webs', () => {
    const by = new Map<string, number>();
    for (const f of floors) by.set(f.theme, (by.get(f.theme) ?? 0) + (f.plan.difficult?.length ?? 0));
    for (const t of ['ruin', 'forest', 'marsh', 'ice', 'peaks'] as ThemeId[]) expect(by.get(t) ?? 0, t).toBeGreaterThan(0);
  });

  it('respects the caps and protected cells', () => {
    for (const { plan, theme, depth } of floors) {
      const w = plan.width;
      const d = new Set(plan.difficult ?? []);
      const where = `${theme} ${depth}`;
      const near = (p: { x: number; y: number }): boolean => [...d].some((i) => Math.max(Math.abs((i % w) - p.x), Math.abs(((i / w) | 0) - p.y)) <= 1);
      expect(near(plan.entrance), where + ' entrance').toBe(false);
      expect(near(plan.exit), where + ' exit').toBe(false);
      for (const s of plan.restSpots) expect(near(s), where + ' rest').toBe(false);
      for (const c of plan.caches ?? []) expect(near(c.pos), where + ' cache').toBe(false);
      for (const g of plan.lock?.gate ?? []) expect(near(g), where + ' gate').toBe(false);
      for (const i of d) {
        expect(plan.kinds[i], where).toBe(CellKind.Floor);
        expect(plan.props.some((p) => p.blocking && p.pos.y * w + p.pos.x === i), where).toBe(false);
      }
      for (const r of plan.rooms) {
        let floor = 0;
        let hit = 0;
        for (let i = 0; i < plan.kinds.length; i++) {
          if (plan.roomIds[i] !== r.id) continue;
          if (plan.kinds[i] === CellKind.Floor) floor++;
          if (d.has(i)) hit++;
        }
        expect(hit, `${where} room ${r.id}`).toBeLessThanOrEqual(Math.max(floor >= 12 ? 1 : 0, Math.floor(floor * DIFFICULT.maxShare)));
        if (r.role === 'boss') for (const i of d) if (plan.roomIds[i] === r.id) expect(Math.max(Math.abs((i % w) - r.center.x), Math.abs(((i / w) | 0) - r.center.y))).toBeGreaterThan(DIFFICULT.bossClear);
      }
    }
  });

  it('keeps a normal-cost path from entrance to exit and costs 2 on the cells', () => {
    for (const { plan, theme, depth } of floors) {
      const cost = buildCost(plan);
      for (const i of plan.difficult ?? []) expect(cost[i]).toBe(2);
      // Walk the nav grid without ever entering a difficult cell: the exit must still be reached.
      const nav = createNavGrid(plan);
      const diff = new Set(plan.difficult ?? []);
      const w = plan.width;
      const seen = new Set<number>([plan.entrance.y * w + plan.entrance.x]);
      const queue = [plan.entrance];
      for (let qi = 0; qi < queue.length; qi++) {
        const p = queue[qi]!;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const q = { x: p.x + dx, y: p.y + dy };
          const k = q.y * w + q.x;
          if ((!dx && !dy) || seen.has(k) || diff.has(k) || !Number.isFinite(nav.stepCost(p, q))) continue;
          seen.add(k);
          queue.push(q);
        }
      }
      expect(seen.has(plan.exit.y * w + plan.exit.x), `${theme} ${depth}`).toBe(true);
      if (plan.difficult?.length) {
        const i = plan.difficult[0] as number;
        const x = i % plan.width;
        const y = (i / plan.width) | 0;
        const from = [{ x: x - 1, y }, { x: x + 1, y }, { x, y: y - 1 }, { x, y: y + 1 }].find((p) => nav.isWalkable(p) && !diff.has(p.y * plan.width + p.x));
        if (from) expect(nav.stepCost(from, { x, y })).toBe(2);
      }
    }
  });
});
