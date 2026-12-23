import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { ABSTRACT_CURATED } from './abstractCurated';
import { ABSTRACT_DENSITY, ABSTRACT_STYLES, STYLE_MIN_SIDE, abstractIssues, abstractKey, abstractKeys, abstractPicture, abstractUrl, composeAbstract, hasCross, hasPlusBlob, isAbstractKey, parseAbstractKey } from './abstractGen';
import { colorCluesOf, countColorSolutions, solvesByLines } from './colornonogram';
import { generatePuzzle } from './engine';
import { cluesOfMask, countSolutions, rate } from './nonogram';
import { ABSTRACT_SHARE, pickPicture, pictureGroup, picturePool } from './picturePool';
import { pictureCaption } from './pictureNames';
import { BIG_SIDE } from './scenes';

const BW_SIDES = [5, 6, 7, 8, 9, 10, 12, 13, 15];
const COLOUR_SIDES = [10, 12, 13, 15];

const allKeys = (): string[] => {
  const out: string[] = [];
  for (const id of Object.keys(ABSTRACT_CURATED)) {
    const colour = id.endsWith('c');
    const side = parseInt(id);
    out.push(...abstractKeys(side, colour));
  }
  return out;
};

describe('abstract picture generator', () => {
  it('offers a deep pool where the hand-picked pictures are thin: every one-colour size 5 to 15 and every colour size', () => {
    for (const side of BW_SIDES) expect(abstractKeys(side, false).length, `bw ${side}`).toBeGreaterThanOrEqual(side <= 5 ? 50 : 100);
    for (const side of COLOUR_SIDES) expect(abstractKeys(side, true).length, `colour ${side}`).toBeGreaterThanOrEqual(150);
    for (const side of [16, 20]) for (const colour of [false, true]) expect(abstractKeys(side, colour).length, `big ${side} ${colour}`).toBeGreaterThanOrEqual(60);
    // several styles at every size
    for (const side of BW_SIDES) expect(Object.keys(ABSTRACT_CURATED[`${side}b`] ?? {}).length, `styles at ${side}`).toBeGreaterThanOrEqual(side <= 5 ? 2 : 3);
  });

  it('is deterministic: a key always draws the same picture and the same title', () => {
    for (const key of allKeys().filter((_, i) => i % 7 === 0)) {
      const p = parseAbstractKey(key);
      expect(p, key).not.toBeNull();
      const a = composeAbstract(p!.style, p!.side, p!.colour, p!.seed);
      const b = composeAbstract(p!.style, p!.side, p!.colour, p!.seed);
      expect(a, key).not.toBeNull();
      expect(b, key).toEqual(a);
      expect(abstractKey(p!.style, p!.side, p!.colour, p!.seed)).toBe(key);
      expect(abstractPicture(key)).toEqual(a);
    }
    expect(parseAbstractKey('ab/nonsense_5b_1')).toBeNull();
    expect(isAbstractKey('sc/barrel')).toBe(false);
  });

  it('every offered picture is within the density window, with no speckle, pinholes, crosses or plus-like blobs', () => {
    for (const key of allKeys()) {
      const pic = abstractPicture(key);
      expect(pic, key).not.toBeNull();
      const p = pic!;
      expect(abstractIssues(p.cells, p.side), key).toEqual([]);
      const dens = p.cells.filter((v) => v > 0).length / p.cells.length;
      expect(dens, key).toBeGreaterThanOrEqual(ABSTRACT_DENSITY.min);
      expect(dens, key).toBeLessThanOrEqual(ABSTRACT_DENSITY.max);
      expect(hasCross(p.cells.map((v) => v > 0), p.side), key).toBe(false);
      expect(p.inks.length, key).toBe(p.colour ? new Set(p.cells.filter((v) => v > 0)).size : 1);
      if (p.colour) expect(p.inks.length, key).toBeGreaterThanOrEqual(2);
      expect(p.inks.length).toBeLessThanOrEqual(3);
    }
  });

  it('the cross detector finds a plus and an X, and passes bars, blocks and discs', () => {
    const grid = (rows: string[]): boolean[] => rows.flatMap((r) => r.split('').map((c) => c === '#'));
    expect(hasCross(grid(['.#.', '###', '.#.']), 3)).toBe(true);
    expect(hasCross(grid(['..#..', '..#..', '#####', '..#..', '..#..']), 5)).toBe(true);
    expect(hasCross(grid(['.##.', '.##.', '####', '####', '.##.', '.##.'].map((r) => r.padEnd(4, '.'))), 4)).toBe(false);
    expect(hasCross(grid(['#.#', '.#.', '#.#']), 3)).toBe(true);
    expect(hasCross(grid(['###', '###', '###']), 3)).toBe(false);
    expect(hasCross(grid(['#...', '#...', '####', '....']), 4)).toBe(false);
    // a four tile disc is a stubby plus; a larger disc, a square and a bar are not
    expect(hasPlusBlob([0, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 0], 4)).toBe(true);
    expect(hasPlusBlob([1, 1, 1, 1, 1, 1, 1, 1, 1], 3)).toBe(false);
  });

  it('is never a letter, star or cross in its title', () => {
    for (const key of allKeys()) expect(pictureCaption(key), key).not.toMatch(/\b(cross|star|letter|sun|flag|saint|temple)\b/i);
  });

  it('every picture is uniquely solvable and solves by line logic alone (no guessing)', () => {
    let checked = 0;
    for (const key of allKeys().filter((_, i) => i % 4 === 0)) {
      const p = abstractPicture(key)!;
      const n = p.side;
      if (p.colour) {
        const { rows, cols } = colorCluesOf(p.cells, n, n);
        const cl = { w: n, h: n, rows, cols };
        expect(solvesByLines(cl, p.inks.length), `${key} lines`).toBe(true);
        const cs = countColorSolutions(cl, p.inks.length, undefined, 20000);
        expect(cs.count, `${key} unique`).toBe(1);
      } else {
        const { rows, cols } = cluesOfMask(p.cells.map((v) => v > 0), n, n);
        const cl = { w: n, h: n, rows, cols };
        const r = rate(cl);
        expect(r.solved && r.level > 0 && r.level <= 2, `${key} level ${r.level}`).toBe(true);
        const cs = countSolutions(cl, undefined, 20000);
        expect(cs.count, `${key} unique`).toBe(1);
        expect(cs.capped).toBe(false);
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(300);
  });

  it('a Picture Lock drawn from an abstract key is exactly the composition, with its title and inks', () => {
    for (const [side, colour, d] of [[5, false, 1], [7, false, 3], [10, false, 6], [12, true, 8], [15, true, 10]] as const) {
      const keys = abstractKeys(side, colour);
      for (const key of [keys[0], keys[Math.floor(keys.length / 2)], keys[keys.length - 1]] as string[]) {
        const inst = generatePuzzle({ kind: 'picturecross', seed: 4, difficulty: d, picture: key });
        if (inst.kind !== 'picturecross') throw new Error('kind');
        const pic = abstractPicture(key)!;
        expect(inst.data.picture, key).toBe(key);
        expect(inst.data.w).toBe(side);
        expect(inst.solution, key).toEqual(pic.cells.map((v) => v > 0));
        if (colour) {
          expect(inst.colors, key).toEqual(pic.cells);
          expect(inst.data.palette, key).toEqual(pic.inks.map((i) => i.hex));
        }
        expect(pictureCaption(key)).toBe(`${pic.title}.`);
        expect(abstractUrl(key)).toMatch(/^data:image\/svg\+xml,/);
      }
    }
  });

  it.runIf(import.meta.env.MODE === 'speed')('speed: generating from an abstract pool is quick', () => {
    const t0 = performance.now();
    let n = 0;
    for (const [side, colour] of [[5, false], [7, false], [10, false], [12, false], [15, false], [10, true], [15, true]] as const) {
      for (const key of abstractKeys(side, colour).filter((_, i) => i % 6 === 0).slice(0, 25)) {
        generatePuzzle({ kind: 'picturecross', seed: n, difficulty: 5, picture: key });
        n++;
      }
    }
    expect((performance.now() - t0) / n, `ms per board over ${n}`).toBeLessThan(40);
  });
});

describe('cubist, figure and drip styles', () => {
  const NEW = ['cubist', 'figure', 'drip'] as const;
  const keysOf = (style: string): string[] => allKeys().filter((k) => parseAbstractKey(k)?.style === style);

  it('each is offered on several sizes, in one colour and in colour, and only from its smallest side', () => {
    for (const style of NEW) {
      const ks = keysOf(style).map((k) => parseAbstractKey(k)!);
      expect(ks.length, style).toBeGreaterThanOrEqual(120);
      expect(new Set(ks.filter((k) => !k.colour).map((k) => k.side)).size, `${style} bw sizes`).toBeGreaterThanOrEqual(3);
      expect(ks.some((k) => k.colour), `${style} colour`).toBe(true);
      for (const k of ks) expect(k.side, style).toBeGreaterThanOrEqual(STYLE_MIN_SIDE[style]);
    }
  });

  it('a sample of each is deterministic, in the density window, free of crosses and uniquely solvable by line logic', () => {
    for (const style of NEW) {
      const sample = keysOf(style).filter((_, i) => i % 5 === 0);
      expect(sample.length).toBeGreaterThan(20);
      for (const key of sample) {
        const p = abstractPicture(key)!;
        const q = parseAbstractKey(key)!;
        expect(composeAbstract(q.style, q.side, q.colour, q.seed), key).toEqual(p);
        expect(abstractIssues(p.cells, p.side), key).toEqual([]);
        expect(hasCross(p.cells.map((v) => v > 0), p.side), key).toBe(false);
        const n = p.side;
        if (p.colour) {
          const { rows, cols } = colorCluesOf(p.cells, n, n);
          expect(solvesByLines({ w: n, h: n, rows, cols }, p.inks.length), `${key} lines`).toBe(true);
        } else {
          const { rows, cols } = cluesOfMask(p.cells.map((v) => v > 0), n, n);
          const r = rate({ w: n, h: n, rows, cols });
          expect(r.solved && r.level > 0 && r.level <= 2, `${key} level ${r.level}`).toBe(true);
        }
      }
    }
  });

  it('keeps to its own inks (earths for the facets, black with silver, yellow or red for the drips) and never names a real artist or work', () => {
    for (const key of keysOf('cubist').filter((k) => /_\d+c_/.test(k))) {
      const names = abstractPicture(key)!.inks.map((i) => i.name);
      expect(names[0], key).toBe('black');
      for (const nm of names.slice(1)) expect(['ochre', 'umber', 'grey'], key).toContain(nm);
    }
    for (const key of keysOf('drip').filter((k) => /_\d+c_/.test(k))) expect(abstractPicture(key)!.inks[0]!.name, key).toBe('black');
    for (const key of allKeys().filter((_, i) => i % 3 === 0)) expect(pictureCaption(key), key).not.toMatch(/picasso|braque|pollock|guernica|mondrian|kandinsky|malevich|klee|miro/i);
  });
});

describe('abstract pictures in the pool', () => {
  const N = 3000;
  const share = (side: number, colour: boolean): number => {
    let hit = 0;
    for (let i = 0; i < N; i++) if (pictureGroup(pickPicture(new Rng(500 + i * 11), side, colour, { theme: 'crypt', floor: 6, maxSide: 20 }) as string) === 'abstract') hit++;
    return hit / N;
  };

  it('are a modest share where the hand-picked pool is deep, a larger one where it is thin, and small in colour and on the big boards', () => {
    for (const side of [5, 6]) expect(share(side, false), `bw ${side}`).toBeGreaterThan(0.1);
    for (const side of [7, 8, 9]) {
      const s = share(side, false);
      expect(s, `bw ${side}`).toBeGreaterThan(0.12);
      expect(s, `bw ${side}`).toBeLessThan(0.3);
    }
    for (const side of [10, 12, 13, 15]) {
      const s = share(side, false);
      expect(s, `bw ${side}`).toBeGreaterThan(0.25);
      expect(s, `bw ${side}`).toBeLessThan(0.45);
      expect(s).toBeLessThanOrEqual(ABSTRACT_SHARE(side, false) + 0.04);
    }
    for (const side of COLOUR_SIDES) {
      const s = share(side, true);
      expect(s, `colour ${side}`).toBeGreaterThan(0.1);
      expect(s, `colour ${side}`).toBeLessThan(0.3);
    }
    const big = share(BIG_SIDE, false);
    expect(big).toBeGreaterThan(0.05);
    expect(big).toBeLessThan(0.2);
  });

  it('are in every pool they are offered in, one-colour and colour alike, with no mixing of modes', () => {
    for (const side of BW_SIDES) for (const k of picturePool(side, false).filter((q) => isAbstractKey(q))) expect(parseAbstractKey(k)).toMatchObject({ side, colour: false });
    for (const side of COLOUR_SIDES) for (const k of picturePool(side, true).filter((q) => isAbstractKey(q))) expect(parseAbstractKey(k)).toMatchObject({ side, colour: true });
    for (const style of ABSTRACT_STYLES) expect(allKeys().some((k) => parseAbstractKey(k)?.style === style), style).toBe(true);
  });
});
