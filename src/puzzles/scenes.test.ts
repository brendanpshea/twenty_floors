import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { generatePuzzle } from './engine';
import { cluesOfMask, countSolutions } from './nonogram';
import { colorCluesOf, countColorSolutions } from './colornonogram';
import { PICTURE_COLOR_SIZES, PICTURE_SIZES } from './pictureMasks';
import { pictureCaption } from './pictureNames';
import { pickPicture, pictureGroup, picturePool, pictureThemes } from './picturePool';
import { pictureColorMap, pictureMask } from './picturecross';
import { BIG_MIN_SIDE, BIG_SIDE, SCENES, SCENE_DENSITY, SCENE_SIDES, isIconKey, isSceneKey, scene, sceneUrl, scenesOfSide } from './scenes';
import { abstractPicture, isAbstractKey } from './abstractGen';

describe('hand-composed scenes and sheet icons', () => {
  it('there are some of each kind, with unique keys, names and grids, on the supported sides', () => {
    expect(SCENES.filter((s) => !s.colors && !isIconKey(s.key)).length).toBeGreaterThanOrEqual(5);
    expect(SCENES.filter((s) => s.colors).length).toBeGreaterThanOrEqual(4);
    expect(SCENES.filter((s) => isIconKey(s.key)).length).toBeGreaterThanOrEqual(15);
    expect(new Set(SCENES.map((s) => s.key)).size).toBe(SCENES.length);
    expect(new Set(SCENES.map((s) => `${s.name}|${s.colors ? 'c' : 'b'}`)).size).toBe(SCENES.length);
    expect(new Set(SCENES.map((s) => s.rows.join('/'))).size).toBe(SCENES.length);
    for (const s of SCENES) {
      expect(SCENE_SIDES, s.key).toContain(s.side);
      if (s.side < BIG_MIN_SIDE) {
        expect(PICTURE_SIZES as readonly number[], s.key).toContain(s.side);
        if (s.colors) expect(PICTURE_COLOR_SIZES as readonly number[], s.key).toContain(s.side);
      } else expect(s.side, s.key).toBeLessThanOrEqual(BIG_SIDE);
    }
  });

  it('every one is a square grid in the density window, with a plain name, themes, and nothing forbidden', () => {
    for (const s of SCENES) {
      expect(s.rows.length, s.key).toBe(s.side);
      for (const r of s.rows) expect(r, s.key).toMatch(new RegExp(s.colors ? `^[.123]{${s.side}}$` : `^[.#]{${s.side}}$`));
      const d = s.mask.filter(Boolean).length / (s.side * s.side);
      expect(d, `${s.key} density`).toBeGreaterThanOrEqual(SCENE_DENSITY.min);
      expect(d, `${s.key} density`).toBeLessThanOrEqual(SCENE_DENSITY.max);
      expect(s.themes.length, s.key).toBeGreaterThan(0);
      expect(s.name, s.key).toMatch(/^[a-z][a-z' -]*[a-z]$/);
      expect(s.name, s.key).not.toMatch(/cross|star|letter|crescent|flag|rune/);
      expect(pictureCaption(s.key), s.key).toMatch(/^(A|An) [a-z][a-z' -]*[a-z]\.$/);
      expect(pictureCaption(s.key).startsWith('An '), s.key).toBe(/^[aeiou]/.test(s.name));
      expect(sceneUrl(s.key), s.key).toMatch(/^data:image\/svg\+xml,/);
      if (s.colors) {
        expect(s.palette?.length, s.key).toBeGreaterThanOrEqual(2);
        expect(s.palette?.length, s.key).toBeLessThanOrEqual(3);
        for (const p of s.palette ?? []) expect(p, s.key).toMatch(/^#[0-9a-f]{6}$/);
        expect(Math.max(...s.colors), s.key).toBeLessThanOrEqual(s.palette?.length ?? 0);
      }
    }
  });

  it('every one is uniquely solvable as drawn (colour scenes by the colour solver)', () => {
    for (const s of SCENES) {
      const n = s.side;
      if (s.colors) {
        const { rows, cols } = colorCluesOf(s.colors as number[], n, n);
        const cs = countColorSolutions({ w: n, h: n, rows, cols }, s.palette?.length ?? 3, undefined, 60000);
        expect(cs.count, `${s.key} unique`).toBe(1);
        expect(cs.capped, s.key).toBe(false);
      } else {
        const { rows, cols } = cluesOfMask(s.mask, n, n);
        const cs = countSolutions({ w: n, h: n, rows, cols }, undefined, 60000);
        expect(cs.count, `${s.key} unique`).toBe(1);
        expect(cs.capped, s.key).toBe(false);
      }
    }
  });

  it('the 19 and 20 tile boards solve and grade (speed: each under a second on the line solver, the count search included)', () => {
    const big = SCENES.filter((s) => s.side >= 19);
    expect(big.length).toBeGreaterThan(10);
    for (const s of big) {
      const n = s.side;
      const t0 = performance.now();
      if (s.colors) {
        const { rows, cols } = colorCluesOf(s.colors as number[], n, n);
        expect(countColorSolutions({ w: n, h: n, rows, cols }, s.palette?.length ?? 3, undefined, 60000).count, s.key).toBe(1);
      } else {
        const { rows, cols } = cluesOfMask(s.mask, n, n);
        expect(countSolutions({ w: n, h: n, rows, cols }, undefined, 60000).count, s.key).toBe(1);
      }
      if (import.meta.env.MODE === 'speed') expect(performance.now() - t0, `${s.key} solve time`).toBeLessThan(1000);
    }
  });

  it('are found by key, give their mask and colour map at their side only, and have a group and themes', () => {
    for (const s of SCENES) {
      expect(isSceneKey(s.key)).toBe(true);
      expect(scene(s.key)).toBe(s);
      expect(pictureGroup(s.key)).toBe(isIconKey(s.key) ? 'object' : 'scene');
      expect(pictureThemes(s.key)).toEqual(s.themes);
      expect(pictureMask(s.key, s.side)).toEqual([...s.mask]);
      expect(pictureMask(s.key, s.side === 10 ? 12 : 10)).toBeNull();
      const cm = pictureColorMap(s.key, s.side);
      if (s.colors) expect(cm?.colors).toEqual([...s.colors]);
      else expect(cm).toBeNull();
    }
  });
});

describe('scenes in the picture pool', () => {
  const N = 2000;
  const share = (side: number, colour: boolean, group: string): number => {
    let n = 0;
    for (let i = 0; i < N; i++) if (pictureGroup(pickPicture(new Rng(500 + i * 11), side, colour, {}) as string) === group) n++;
    return n / N;
  };

  it('every side with scenes has them in its pool, and none leak into other pools', () => {
    for (const s of SCENES) {
      const at = s.side >= BIG_MIN_SIDE ? BIG_SIDE : s.side;
      expect(picturePool(at, s.colors !== undefined)).toContain(s.key);
      expect(picturePool(at, s.colors === undefined)).not.toContain(s.key);
    }
    for (const side of [5, 6, 7, 8, 9]) expect(picturePool(side, false).some((k) => isSceneKey(k))).toBe(false);
  });

  it('the sheet icons and colour scenes are a modest part of the mix on the sizes that have them, with the photo-derived pictures still in it', () => {
    const obj = share(12, false, 'object');
    expect(obj).toBeGreaterThan(0.05);
    expect(obj).toBeLessThan(0.2);
    expect(share(12, false, 'sil')).toBeGreaterThan(0.4);
    expect(share(12, true, 'item')).toBeGreaterThan(0.05);
    // the photo-derived colour pictures at 10 to 15 are items only now (faces and busts did not read)
    expect(share(12, true, 'monster') + share(12, true, 'hero')).toBe(0);
    // the colour sizes 10 to 15 have hand-picked colour pictures (colour icons, and funny scenes at 15)
    for (const side of [10, 12, 13, 15]) {
      const icons = picturePool(side, true).filter((k) => isIconKey(k));
      expect(icons.length, `colour icons at ${side}`).toBeGreaterThanOrEqual(12);
      expect(share(side, true, 'object'), `colour icon share at ${side}`).toBeGreaterThan(0.15);
      expect(share(side, true, 'object'), `colour icon share at ${side}`).toBeLessThan(0.5);
    }
    expect(scenesOfSide(15, true).filter((s) => !isIconKey(s.key)).length).toBeGreaterThanOrEqual(5);
  });

  it('the colour icons are colour objects of 10 to 15 tiles, with no cross-like, rune, star or occult subject', () => {
    const icons = SCENES.filter((s) => s.colors && isIconKey(s.key));
    expect(icons.length).toBeGreaterThanOrEqual(60);
    for (const s of icons) {
      expect(s.side, s.key).toBeGreaterThanOrEqual(10);
      expect(s.side, s.key).toBeLessThanOrEqual(15);
      expect(s.name, s.key).not.toMatch(/cross|star|rune|letter|psi|trident|beholder|eye|grave|coffin|pentagram|sigil|cult/);
    }
  });

  it('the big boards (a scene of 16 to 20 tiles a side) offer only scenes that fit the screen, with no photo-derived picture', () => {
    for (const colour of [false, true]) {
      const pool = picturePool(BIG_SIDE, colour);
      expect(pool.length).toBeGreaterThan(10);
      const sideOf = (k: string): number => (isAbstractKey(k) ? (abstractPicture(k)?.side ?? 0) : (scene(k)?.side ?? 0));
      expect(pool.every((k) => (isSceneKey(k) || isAbstractKey(k)) && sideOf(k) >= BIG_MIN_SIDE)).toBe(true);
      for (let i = 0; i < 300; i++) {
        const k = pickPicture(new Rng(900 + i), BIG_SIDE, colour, { maxSide: 17 }) as string;
        expect(sideOf(k), k).toBeLessThanOrEqual(17);
        expect(sideOf(k), k).toBeGreaterThanOrEqual(BIG_MIN_SIDE);
      }
    }
    expect(share(BIG_SIDE, false, 'object')).toBeGreaterThan(0.2);
    expect(share(BIG_SIDE, false, 'scene')).toBeGreaterThan(0.1);
  });

  it('boards generated at the top difficulties use scenes as drawn, in colour where they have it', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 400; seed++) {
      for (const d of [6, 7, 8, 10]) {
        const inst = generatePuzzle({ kind: 'picturecross', seed, difficulty: d, theme: 'crypt', maxSide: 20 });
        if (inst.kind !== 'picturecross') throw new Error('kind');
        const key = inst.data.picture;
        if (!key || !isSceneKey(key)) continue;
        seen.add(key);
        const s = scene(key);
        expect(inst.data.w, key).toBe(s?.side);
        if (s?.colors) {
          expect(inst.colors, key).toEqual([...s.colors]);
          expect(inst.data.palette, key).toEqual(s.palette);
        } else {
          expect(inst.solution, key).toEqual([...(s?.mask as boolean[])]);
          expect(inst.data.palette, key).toBeUndefined();
        }
      }
    }
    expect(seen.size).toBeGreaterThanOrEqual(6);
    expect([...seen].some((k) => (scene(k)?.side ?? 0) >= BIG_MIN_SIDE)).toBe(true);
  });
});
