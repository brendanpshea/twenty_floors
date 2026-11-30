import { describe, expect, it } from 'vitest';
import { type ThemeId } from '../core/types';
import { LANDMARKS } from './dressData';
import { generateFloorReport } from './generate';
import { NEI8 } from './grid';
import { PROP_BLOCKING, propAllowed, validateFloor } from './validate';

const THEMES = Object.keys(LANDMARKS) as ThemeId[];
const SEEDS = [1, 2, 3, 4, 5, 6];
const depthOf = (theme: ThemeId, seed: number): number => 1 + ((seed * 5 + THEMES.indexOf(theme) * 3) % 20);
const runs = THEMES.flatMap((theme) => SEEDS.map((seed) => ({ theme, seed, r: generateFloorReport({ theme, seed, depth: depthOf(theme, seed) }) })));

describe('landmarks', () => {
  it('each theme has one allowed, blocking landmark type', () => {
    for (const theme of THEMES) {
      const t = LANDMARKS[theme];
      expect(t.startsWith('lm_'), theme).toBe(true);
      expect(PROP_BLOCKING[t], t).toBe(true);
      expect(propAllowed(theme, t), `${theme}/${t}`).toBe(true);
    }
    expect(new Set(Object.values(LANDMARKS)).size).toBe(THEMES.length);
  });

  it('at most one per floor, of the theme type, clear of routes, slots and the boss hall', () => {
    let withLandmark = 0;
    for (const { theme, seed, r } of runs) {
      if (r.fallback) continue;
      const plan = r.plan;
      const lms = plan.props.filter((p) => p.type.startsWith('lm_'));
      expect(lms.length, `${theme}:${seed}`).toBeLessThanOrEqual(1);
      expect(validateFloor(plan), `${theme}:${seed}`).toEqual([]);
      if (lms.length === 0) continue;
      withLandmark++;
      const lm = lms[0]!;
      const w = plan.width;
      expect(lm.type).toBe(LANDMARKS[theme]);
      expect(plan.rooms[plan.roomIds[lm.pos.y * w + lm.pos.x] as number]?.role).not.toBe('boss');
      const route = new Set(r.dress!.rooms.flatMap((d) => d.route));
      for (const [dx, dy] of [[0, 0], ...NEI8]) expect(route.has((lm.pos.y + dy!) * w + lm.pos.x + dx!), `${theme}:${seed} landmark on/beside a route`).toBe(false);
      for (const s of plan.spawns) expect(Math.max(Math.abs(s.pos.x - lm.pos.x), Math.abs(s.pos.y - lm.pos.y)), `${theme}:${seed} landmark near a slot`).toBeGreaterThanOrEqual(2);
      // the ring around it holds no other dressing
      for (const p of r.dress!.props) if (p !== lm) expect(Math.max(Math.abs(p.pos.x - lm.pos.x), Math.abs(p.pos.y - lm.pos.y)), `${theme}:${seed} ${p.type} in the landmark ring`).toBeGreaterThanOrEqual(2);
    }
    // most floors have one (smallest rooms may not fit it)
    const total = runs.filter((x) => !x.r.fallback).length;
    console.log('landmark rate', withLandmark, total);
    expect(withLandmark / total).toBeGreaterThan(0.6);
  });

  it('is deterministic', () => {
    for (const theme of ['crypt', 'forest', 'library'] as ThemeId[]) {
      const a = generateFloorReport({ theme, seed: 4, depth: depthOf(theme, 4) }).plan;
      const b = generateFloorReport({ theme, seed: 4, depth: depthOf(theme, 4) }).plan;
      expect(JSON.stringify(a.props)).toBe(JSON.stringify(b.props));
    }
  });
});
