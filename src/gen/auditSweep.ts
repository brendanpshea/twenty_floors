import { Rng } from '../core/rng';
import type { FloorPlan, ThemeId } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { buildEncounters } from '../rules/encounters';
import { scoreFloor, type FloorScore } from './audit';
import { dressEncounters } from './dress';
import { generateFloorReport } from './generate';

export const ALL_THEMES: ThemeId[] = ['warrens', 'crypt', 'depths', 'sewers', 'fungal', 'hold', 'library', 'foundry', 'ice', 'forest', 'marsh', 'peaks', 'hell', 'lair', 'ruin', 'necropolis', 'drowned'];
/** The depth a theme normally sits at (the audit also tries other offsets). */
export const HOME_DEPTH: Record<ThemeId, number> = { warrens: 1, crypt: 2, depths: 3, sewers: 4, fungal: 6, hold: 8, library: 10, foundry: 12, ice: 14, ruin: 16, hell: 18, lair: 20, forest: 3, marsh: 6, peaks: 9, necropolis: 17, drowned: 13 };

/** A floor as the game plays it: generated, then dressed after its rolled monsters (like floorSession and preview.ts?enc=1). */
export function gamePlan(theme: ThemeId, seed: number, depth: number): FloorPlan {
  const plan = generateFloorReport({ seed, depth, theme }).plan;
  const placed = buildEncounters(plan, MONSTERS, new Rng(plan.seed).fork('encounters'));
  const defs = new Map(MONSTERS.map((m) => [m.id, m]));
  dressEncounters(plan, placed.map((p) => ({ roomId: p.roomId, def: defs.get(p.creature.defId), pos: p.creature.pos })));
  return plan;
}

export interface Swept {
  plan: FloorPlan;
  score: FloorScore;
  off: number;
}

export function sweep(themes: ThemeId[], seeds: number[], depthOffsets: number[]): Swept[] {
  const out: Swept[] = [];
  const done = new Set<string>();
  for (const theme of themes) {
    for (const seed of seeds) {
      for (const off of depthOffsets) {
        const depth = Math.max(1, Math.min(20, HOME_DEPTH[theme] + off));
        if (done.has(`${theme}:${seed}:${depth}`)) continue;
        done.add(`${theme}:${seed}:${depth}`);
        const plan = gamePlan(theme, seed, depth);
        out.push({ plan, score: scoreFloor(plan), off });
      }
    }
  }
  return out;
}
