import { describe, expect, it } from 'vitest';
import { THEME_RANGE } from '../core/themes';
import { type ThemeId } from '../core/types';
import { LANDMARK_BUILDERS } from '../render/propsLandmarks';
import { LANDMARK_SCALE } from './dress';
import { LANDMARKS } from './dressData';
import { generateFloorReport } from './generate';
import { NEI4, NEI8 } from './grid';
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

  it('every landmark type has a procedural stand-in', () => {
    for (const theme of THEMES) {
      const b = LANDMARK_BUILDERS[LANDMARKS[theme]];
      expect(b, LANDMARKS[theme]).toBeTypeOf('function');
      const geo = b!({ prop: {} } as never);
      expect(geo.lit ?? geo.glow, LANDMARKS[theme]).toBeTruthy();
    }
  });

  it('at most one per floor, of the theme type, clear of routes, slots and the boss hall', () => {
    for (const { theme, seed, r } of runs) {
      if (r.fallback) continue;
      const plan = r.plan;
      const lms = plan.props.filter((p) => p.type.startsWith('lm_'));
      expect(lms.length, `${theme}:${seed}`).toBeLessThanOrEqual(1);
      expect(validateFloor(plan), `${theme}:${seed}`).toEqual([]);
      if (lms.length === 0) continue;
      const lm = lms[0]!;
      const w = plan.width;
      expect(lm.type).toBe(LANDMARKS[theme]);
      const inBoss = plan.rooms[plan.roomIds[lm.pos.y * w + lm.pos.x] as number]?.role === 'boss';
      if (inBoss) {
        // only the micro landmark, three cells from every slot and from the exit
        expect(lm.scale, `${theme}:${seed} boss hall`).toBe(LANDMARK_SCALE[2]);
        for (const s of plan.spawns) expect(Math.max(Math.abs(s.pos.x - lm.pos.x), Math.abs(s.pos.y - lm.pos.y))).toBeGreaterThanOrEqual(4);
        expect(Math.max(Math.abs(plan.exit.x - lm.pos.x), Math.abs(plan.exit.y - lm.pos.y))).toBeGreaterThanOrEqual(4);
      }
      // size tier: full (3x3 clear of walk routes), compact (the four neighbours clear) or micro (its own cell)
      const tier = LANDMARK_SCALE.findIndex((s) => s === (lm.scale ?? 1));
      expect(tier, `${theme}:${seed} scale`).toBeGreaterThanOrEqual(0);
      const route = new Set(r.dress!.rooms.flatMap((d) => d.route));
      expect(route.has(lm.pos.y * w + lm.pos.x), `${theme}:${seed} landmark on a route`).toBe(false);
      if (tier <= 1) for (const [dx, dy] of NEI4) expect(route.has((lm.pos.y + dy!) * w + lm.pos.x + dx!), `${theme}:${seed} landmark beside a route`).toBe(false);
      if (tier === 0) for (const [dx, dy] of NEI8) expect(route.has((lm.pos.y + dy!) * w + lm.pos.x + dx!), `${theme}:${seed} landmark beside a route`).toBe(false);
      for (const s of plan.spawns) expect(Math.max(Math.abs(s.pos.x - lm.pos.x), Math.abs(s.pos.y - lm.pos.y)), `${theme}:${seed} landmark near a slot`).toBeGreaterThanOrEqual(2);
      // the ring around it holds no other dressing
      for (const p of r.dress!.props) if (p !== lm) expect(Math.max(Math.abs(p.pos.x - lm.pos.x), Math.abs(p.pos.y - lm.pos.y)), `${theme}:${seed} ${p.type} in the landmark ring`).toBeGreaterThanOrEqual(2);
    }
  });

  it('only landmarks and clustered satellites (crystal groups, rubble heaps) carry a drawing scale', () => {
    for (const { r } of runs) for (const p of r.plan.props) if (!p.type.startsWith('lm_') && !['crystal', 'rubble', 'bones', 'sack'].includes(p.type)) expect(p.scale).toBeUndefined();
  });

  it('at least 90% of floors have one, for every theme, at every depth it appears on', () => {
    const lines: string[] = [];
    for (const theme of THEMES) {
      const [a, b] = THEME_RANGE[theme];
      const per = Math.max(4, Math.ceil(24 / (b - a + 1)));
      let n = 0;
      let w = 0;
      for (let d = a; d <= b; d++) {
        for (let s = 1; s <= per; s++) {
          const r = generateFloorReport({ theme, seed: s * 7 + d, depth: d });
          if (r.fallback) continue;
          n++;
          if (r.plan.props.some((p) => p.type.startsWith('lm_'))) w++;
        }
      }
      lines.push(`${theme} ${w}/${n}`);
      expect(w / n, `${theme} ${w}/${n}`).toBeGreaterThanOrEqual(0.9);
    }
    console.log('landmark rate', lines.join(', '));
  });

  it('is deterministic', () => {
    for (const theme of ['crypt', 'forest', 'library'] as ThemeId[]) {
      const a = generateFloorReport({ theme, seed: 4, depth: depthOf(theme, 4) }).plan;
      const b = generateFloorReport({ theme, seed: 4, depth: depthOf(theme, 4) }).plan;
      expect(JSON.stringify(a.props)).toBe(JSON.stringify(b.props));
    }
  });

  it('crypt tombs: coffins and gravestones turn up on most crypt floors', () => {
    let n = 0;
    let withTomb = 0;
    for (const depth of [2, 5]) {
      for (let s = 1; s <= 12; s++) {
        const r = generateFloorReport({ theme: 'crypt', seed: s * 7 + depth, depth });
        if (r.fallback) continue;
        n++;
        if (r.plan.props.some((p) => p.type === 'coffin' || p.type === 'gravestone')) withTomb++;
      }
    }
    expect(withTomb / n).toBeGreaterThanOrEqual(0.5);
  });
});
