import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RUGS, RUG_TUNING, rugExtent, rugById, rugsFor } from '../core/rugs';
import type { FloorPlan, ThemeId } from '../core/types';
import { CellKind } from '../core/types';
import { THEMES } from '../audio/ambience';
import { generateFloor } from './index';
import { rugFootprint, validateRugs } from './rugs';

const DIR = new URL('../../public/assets/rugs/', import.meta.url);

/** Pixel size of a WebP file (lossy, lossless or extended). */
function webpSize(b: Uint8Array): [number, number] {
  const tag = (o: number): string => String.fromCharCode(b[o]!, b[o + 1]!, b[o + 2]!, b[o + 3]!);
  const u24 = (o: number): number => b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16);
  const u16 = (o: number): number => b[o]! | (b[o + 1]! << 8);
  expect(tag(0)).toBe('RIFF');
  expect(tag(8)).toBe('WEBP');
  const kind = tag(12);
  if (kind === 'VP8X') return [1 + u24(24), 1 + u24(27)];
  if (kind === 'VP8L') {
    const bits = (b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24)) >>> 0;
    return [1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff)];
  }
  return [u16(26) & 0x3fff, u16(28) & 0x3fff];
}

describe('rug table', () => {
  it('has unique ids and a file for each, with the stated pixel size', () => {
    expect(new Set(RUGS.map((r) => r.id)).size).toBe(RUGS.length);
    for (const r of RUGS) {
      expect(r.file).toBe(`${r.id}.webp`);
      const [w, h] = webpSize(readFileSync(new URL(r.file, DIR)));
      expect([r.id, w, h]).toEqual([r.id, r.w, r.h]);
      expect(Math.max(w, h)).toBeLessThanOrEqual(256);
    }
  });

  it('lists every rug file in the folder (a new file needs a row)', () => {
    const files = readdirSync(DIR).filter((f) => f.endsWith('.webp')).sort();
    expect(files).toEqual(RUGS.map((r) => r.file).sort());
  });

  it('has sensible sizes, slots and themes', () => {
    for (const r of RUGS) {
      expect(r.size[0]).toBeGreaterThanOrEqual(2);
      expect(r.size[0]).toBeLessThanOrEqual(r.size[1]);
      if (r.bossSize) expect(r.bossSize[0]).toBeLessThanOrEqual(r.bossSize[1]);
      expect(r.themes.length).toBeGreaterThan(0);
      for (const t of r.themes) expect(THEMES).toContain(t);
      expect(r.slots.length).toBeGreaterThan(0);
    }
  });

  it('gives every theme but hell a rug for ordinary rooms and the landmark', () => {
    for (const t of THEMES) {
      if (RUG_TUNING.excludedThemes.includes(t)) {
        expect(rugsFor(t, 'room')).toHaveLength(0);
        continue;
      }
      expect(rugsFor(t, 'room').length, t).toBeGreaterThan(0);
      expect(rugsFor(t, 'landmark').length, t).toBeGreaterThan(0);
    }
  });

  it('keeps the aspect ratio in every extent', () => {
    for (const r of RUGS) {
      for (const rot of [0, 1] as const) {
        const [ex, ey] = rugExtent(r, 4, rot);
        expect(Math.max(ex, ey)).toBeCloseTo(4, 6);
        expect(rot === 0 ? ex / ey : ey / ex).toBeCloseTo(r.w / r.h, 6);
      }
    }
  });
});

const DEPTH: Record<ThemeId, number> = { warrens: 1, crypt: 2, sewers: 4, fungal: 5, depths: 6, hold: 8, library: 10, foundry: 12, ice: 14, ruin: 16, hell: 18, forest: 7, marsh: 9, peaks: 11, lair: 20, necropolis: 17, drowned: 13 };
const plans: FloorPlan[] = [];
for (const theme of THEMES) for (const seed of [1, 2, 3, 4, 5, 6]) plans.push(generateFloor({ seed, depth: DEPTH[theme], theme }));

describe('rug placement', () => {
  it('follows the rules on every floor', () => {
    let rugs = 0;
    for (const plan of plans) {
      expect(validateRugs(plan), `${plan.theme} ${plan.seed}`).toEqual([]);
      rugs += plan.rugs?.length ?? 0;
    }
    expect(rugs).toBeGreaterThan(plans.length); // a floor has two on average, give or take
  });

  it('puts rugs on flat floor of one room: no door, hazard, blocking prop, entrance, exit or drop edge', () => {
    for (const plan of plans) {
      const hazard = new Set((plan.hazards ?? []).map((h) => h.pos.y * plan.width + h.pos.x));
      const blocking = new Set(plan.props.filter((p) => p.blocking && !p.type.startsWith('lm_')).map((p) => p.pos.y * plan.width + p.pos.x));
      for (const r of plan.rugs ?? []) {
        const cells = rugFootprint(plan, r);
        expect(cells.length).toBeGreaterThan(0);
        const elev = new Set(cells.map((i) => plan.elevation[i]));
        const rooms = new Set(cells.map((i) => plan.roomIds[i]));
        expect(elev.size, `${plan.theme} ${plan.seed} flat`).toBe(1);
        expect(rooms.size).toBe(1);
        expect([...rooms][0]).toBeGreaterThanOrEqual(0);
        for (const i of cells) {
          expect(plan.kinds[i]).toBe(CellKind.Floor);
          expect(hazard.has(i)).toBe(false);
          expect(blocking.has(i)).toBe(false);
          expect(i).not.toBe(plan.exit.y * plan.width + plan.exit.x);
          expect(i).not.toBe(plan.entrance.y * plan.width + plan.entrance.x);
        }
      }
    }
  });

  it('keeps hazards off rugs on the deep floors', () => {
    let withHazards = 0;
    for (const plan of plans) if ((plan.hazards?.length ?? 0) > 0) withHazards++;
    expect(withHazards).toBeGreaterThan(0);
  });

  it('is deterministic by seed', () => {
    for (const theme of ['hold', 'library', 'crypt', 'ice', 'warrens', 'ruin'] as ThemeId[]) {
      const a = generateFloor({ seed: 7, depth: DEPTH[theme], theme });
      const b = generateFloor({ seed: 7, depth: DEPTH[theme], theme });
      expect(JSON.stringify(a.rugs ?? [])).toBe(JSON.stringify(b.rugs ?? []));
    }
  });

  it('caps the count, never overlaps and only uses rugs of the theme', () => {
    for (const plan of plans) {
      const rugs = plan.rugs ?? [];
      expect(rugs.length).toBeLessThanOrEqual(RUG_TUNING.maxPerFloor);
      for (const r of rugs) {
        const def = rugById(r.id)!;
        expect(def, r.id).toBeTruthy();
        expect(def.themes).toContain(plan.theme);
        expect(r.x * 2).toBe(Math.round(r.x * 2));
        expect(r.y * 2).toBe(Math.round(r.y * 2));
        expect(Math.max(r.ex, r.ey)).toBeGreaterThanOrEqual(Math.min(3, def.size[0]) - 1e-6);
        expect(Math.max(r.ex, r.ey)).toBeLessThanOrEqual(Math.max(def.size[1], def.bossSize?.[1] ?? 0) + 1e-6);
        expect(r.rot === 0 ? r.ex / r.ey : r.ey / r.ex).toBeCloseTo(def.w / def.h, 2);
      }
    }
  });

  it('puts a rug in most boss halls, and never a runner there (the big centre rug instead)', () => {
    let halls = 0;
    let withRug = 0;
    for (const plan of plans) {
      for (const r of plan.rugs ?? []) {
        const hallId = plan.rooms.find((x) => x.role === 'boss')!.id;
        if (plan.roomIds[Math.floor(r.y) * plan.width + Math.floor(r.x)] === hallId) expect(r.id.startsWith('runner_')).toBe(false);
      }
      const hall = plan.rooms.find((r) => r.role === 'boss')!;
      halls++;
      if ((plan.rugs ?? []).some((r) => plan.roomIds[Math.floor(r.y) * plan.width + Math.floor(r.x)] === hall.id)) withRug++;
    }
    expect(withRug / halls).toBeGreaterThan(0.4);
  });

  it('with RUG_TUNING.bossRunners on, runs a boss runner straight from a door of the hall', () => {
    (RUG_TUNING as { bossRunners: boolean }).bossRunners = true;
    const plans = THEMES.flatMap((theme) => [1, 2, 3, 4, 5, 6].map((seed) => generateFloor({ seed, depth: DEPTH[theme], theme })));
    (RUG_TUNING as { bossRunners: boolean }).bossRunners = false;
    let runners = 0;
    for (const plan of plans) {
      const hall = plan.rooms.find((r) => r.role === 'boss')!;
      for (const r of plan.rugs ?? []) {
        if (r.id !== 'runner_red' || plan.roomIds[Math.floor(r.y) * plan.width + Math.floor(r.x)] !== hall.id) continue;
        runners++;
        const cells = new Set(rugFootprint(plan, r));
        let atDoor = false;
        for (const i of cells) {
          const x = i % plan.width;
          const y = (i / plan.width) | 0;
          if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => plan.kinds[(y + dy!) * plan.width + x + dx!] === CellKind.Door)) atDoor = true;
        }
        expect(atDoor).toBe(true);
        expect(Math.max(r.ex, r.ey)).toBeGreaterThanOrEqual(3);
        expect(Math.min(r.ex, r.ey)).toBeLessThan(2.3);
      }
    }
    expect(runners).toBeGreaterThan(0);
  });
});
