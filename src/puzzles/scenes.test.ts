import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { generatePuzzle } from './engine';
import { cluesOfMask, countSolutions } from './nonogram';
import { colorCluesOf, countColorSolutions } from './colornonogram';
import { PICTURE_COLOR_SIZES, PICTURE_SIZES } from './pictureMasks';
import { pictureCaption } from './pictureNames';
import { pickPicture, pictureGroup, picturePool, pictureThemes } from './picturePool';
import { pictureColorMap, pictureMask } from './picturecross';
import { SCENES, SCENE_DENSITY, SCENE_SIDES, isIconKey, isSceneKey, scene, sceneUrl, scenesOfSide } from './scenes';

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
      expect(PICTURE_SIZES as readonly number[], s.key).toContain(s.side);
      if (s.colors) expect(PICTURE_COLOR_SIZES as readonly number[], s.key).toContain(s.side);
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
      expect(picturePool(s.side, s.colors !== undefined)).toContain(s.key);
      expect(picturePool(s.side, s.colors === undefined)).not.toContain(s.key);
    }
    for (const side of [5, 6, 7, 8, 9]) expect(picturePool(side, false).some((k) => isSceneKey(k))).toBe(false);
  });

  it('scenes are the largest single group on a size that has them, with the photo-derived pictures still in the mix', () => {
    for (const [side, colour] of [[12, false], [10, true], [12, true]] as const) {
      expect(scenesOfSide(side, colour).length).toBeGreaterThan(0);
      const sc = share(side, colour, 'scene');
      expect(sc, `side ${side}${colour ? ' colour' : ''}`).toBeGreaterThan(0.3);
      expect(sc, `side ${side}${colour ? ' colour' : ''}`).toBeLessThan(0.55);
      expect(share(side, colour, 'monster') + share(side, colour, 'decal'), `side ${side}`).toBeGreaterThan(0.15);
    }
    const obj = share(15, false, 'object');
    expect(obj).toBeGreaterThan(0.05);
    expect(obj).toBeLessThan(0.2);
    expect(share(15, false, 'scene')).toBeGreaterThan(share(15, false, 'object'));
  });

  it('boards generated at the top difficulties use scenes as drawn, in colour where they have it', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 400; seed++) {
      for (const d of [6, 7, 8, 10]) {
        const inst = generatePuzzle({ kind: 'picturecross', seed, difficulty: d, theme: 'crypt' });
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
  });
});
