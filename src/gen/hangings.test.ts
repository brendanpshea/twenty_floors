import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HANGINGS, HANGING_SET_WEIGHT, HANGING_TUNING, hangingById, isWide } from '../core/hangings';
import type { FloorPlan, ThemeId } from '../core/types';
import { CellKind } from '../core/types';
import { THEMES } from '../audio/ambience';
import { generateFloor } from './index';
import { floorHangingDefs, hangingProblem, validateHangings } from './hangings';
import { Rng } from '../core/rng';

const DIR = new URL('../../public/assets/hangings/', import.meta.url);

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

describe('hanging table', () => {
  it('has unique ids and a file for each, with the stated pixel size', () => {
    expect(new Set(HANGINGS.map((r) => r.id)).size).toBe(HANGINGS.length);
    for (const r of HANGINGS) {
      expect(r.file).toBe(`${r.id}.webp`);
      const [w, h] = webpSize(readFileSync(new URL(r.file, DIR)));
      expect([r.id, w, h]).toEqual([r.id, r.w, r.h]);
      expect(Math.max(w, h)).toBe(256);
    }
  });

  it('lists every hanging file in the folder (a new file needs a row)', () => {
    const files = readdirSync(DIR).filter((f) => f.endsWith('.webp')).sort();
    expect(files).toEqual(HANGINGS.map((r) => r.file).sort());
  });

  it('gives each of hold, crypt and library at least five hangings', () => {
    for (const t of HANGING_TUNING.themes) expect(HANGINGS.filter((h) => h.themes.includes(t)).length, t).toBeGreaterThanOrEqual(5);
  });
});

const DEPTH: Partial<Record<ThemeId, number>> = { warrens: 1, crypt: 2, sewers: 4, hold: 8, library: 10, foundry: 12, ice: 14, ruin: 16, hell: 18, lair: 20, necropolis: 17, drowned: 13 };
const plans: FloorPlan[] = [];
for (const theme of THEMES) for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) plans.push(generateFloor({ seed, depth: DEPTH[theme] ?? 5, theme }));

describe('hanging placement', () => {
  it('follows the rules on every floor', () => {
    let n = 0;
    for (const plan of plans) {
      expect(validateHangings(plan), `${plan.theme} ${plan.seed}`).toEqual([]);
      n += plan.hangings?.length ?? 0;
    }
    expect(n).toBeGreaterThan(10);
  });

  it('only decorates hold, crypt and library floors with hangings of that theme', () => {
    for (const plan of plans) {
      if (!HANGING_TUNING.themes.includes(plan.theme)) expect(plan.hangings, plan.theme).toBeUndefined();
      for (const h of plan.hangings ?? []) expect(hangingById(h.id)!.themes).toContain(plan.theme);
    }
    for (const t of HANGING_TUNING.themes) expect(plans.some((p) => p.theme === t && (p.hangings?.length ?? 0) > 0), t).toBe(true);
  });

  it('keeps to the caps and the camera-side walls, and never touches doors, props or the entrance', () => {
    for (const plan of plans) {
      const hs = plan.hangings ?? [];
      expect(hs.length).toBeLessThanOrEqual(HANGING_TUNING.maxPerFloor);
      const perRoom = new Map<number, number>();
      for (const h of hs) {
        const i = h.y * plan.width + h.x;
        expect(plan.kinds[i]).toBe(CellKind.Floor);
        expect(HANGING_TUNING.sides).toContain(h.side);
        const room = plan.roomIds[i]!;
        perRoom.set(room, (perRoom.get(room) ?? 0) + 1);
        expect(plan.props.some((p) => p.pos.x === h.x && p.pos.y === h.y)).toBe(false);
        expect(i).not.toBe(plan.entrance.y * plan.width + plan.entrance.x);
        expect(i).not.toBe(plan.exit.y * plan.width + plan.exit.x);
        const wx = h.x + (h.side === 'w' ? -1 : h.side === 'e' ? 1 : 0);
        const wy = h.y + (h.side === 'n' ? -1 : h.side === 's' ? 1 : 0);
        expect(plan.kinds[wy * plan.width + wx]).toBe(CellKind.Wall);
        // no door cell on the wall run or in front of it
        for (const s of [-1, 0, 1]) {
          const ax = h.side === 'n' || h.side === 's' ? h.x + s : h.x;
          const ay = h.side === 'n' || h.side === 's' ? h.y : h.y + s;
          expect(plan.kinds[ay * plan.width + ax]).not.toBe(CellKind.Door);
        }
      }
      for (const [room, n] of perRoom) expect(n, `room ${room}`).toBeLessThanOrEqual(plan.rooms[room]?.role === 'boss' ? HANGING_TUNING.maxPerBossHall : HANGING_TUNING.maxPerRoom);
    }
  });

  it('never mixes style sets on one floor when its set has two or more rows (else falls back to the whole theme)', () => {
    let single = 0;
    let fellBack = 0;
    for (const theme of [...HANGING_TUNING.themes, 'peaks', 'ice', 'marsh', 'forest', 'ruin'] as ThemeId[]) {
      for (let seed = 1; seed <= 40; seed++) {
        const rows = HANGINGS.filter((d) => d.themes.includes(theme));
        const defs = floorHangingDefs(theme, new Rng(seed));
        const sets = new Set(defs.map((d) => d.set));
        const names = [...new Set(rows.map((d) => d.set))].sort();
        const w = HANGING_SET_WEIGHT[theme] ?? {};
        const chosen = new Rng(seed).fork('set').weighted(names, names.map((x) => w[x] ?? 1));
        if (rows.filter((d) => d.set === chosen).length >= 2) {
          expect(sets.size, `${theme} ${seed}`).toBe(1);
          single++;
        } else {
          expect(defs.map((d) => d.id).sort()).toEqual(rows.map((d) => d.id).sort());
          fellBack++;
        }
      }
    }
    expect(single).toBeGreaterThan(0);
    expect(fellBack).toBeGreaterThan(0);
  });

  it('hangs wide pieces only where a neighbouring wall cell is clear too', () => {
    for (const plan of plans) {
      for (const h of plan.hangings ?? []) {
        if (!isWide(hangingById(h.id)!)) continue;
        const horiz = h.side === 'n' || h.side === 's';
        const ok = [-1, 1].some((s) => !hangingProblem(plan, h.x + (horiz ? s : 0), h.y + (horiz ? 0 : s), h.side));
        expect(ok, `${plan.theme} ${plan.seed} ${h.id}`).toBe(true);
      }
    }
  });

  it('is deterministic by seed', () => {
    for (const theme of HANGING_TUNING.themes) {
      const a = generateFloor({ seed: 11, depth: DEPTH[theme]!, theme });
      const b = generateFloor({ seed: 11, depth: DEPTH[theme]!, theme });
      expect(JSON.stringify(a.hangings ?? [])).toBe(JSON.stringify(b.hangings ?? []));
    }
  });

  it('is rejected by the validator when a hanging is turned to a bare side or has an unknown id', () => {
    const plan = plans.find((p) => (p.hangings?.length ?? 0) > 0)!;
    const first = plan.hangings![0]!;
    expect(validateHangings({ ...plan, hangings: [{ ...first, side: 's' }] }).length).toBeGreaterThan(0);
    expect(validateHangings({ ...plan, hangings: [{ ...first, id: 'nope' }] }).length).toBeGreaterThan(0);
  });
});
