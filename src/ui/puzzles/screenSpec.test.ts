import { describe, expect, it } from 'vitest';
import type { PuzzlePreview, PuzzleSpec } from '../../core/types';
import { generatePuzzle } from '../../puzzles';
import { pictureMaxSide, withScreen } from './screenSpec';

const preview = (id: string, kind: 'weapon' | 'consumable' = 'weapon'): PuzzlePreview => ({
  main: { item: { id, kind, name: id } as never, noun: 'x' },
  gold: 50,
  grants: { gold: { main: true, bonus: false }, silver: { main: true, bonus: false }, bronze: { main: true, bonus: false }, none: { main: false, bonus: false } },
});
const spec: PuzzleSpec = { kind: 'picturecross', seed: 4, difficulty: 10 };

describe('Picture Lock on a screen', () => {
  it('a phone gets a small board, a desktop the full one, a landscape phone one that fits its height', () => {
    expect(pictureMaxSide(400, 800)).toBeLessThanOrEqual(9);
    expect(pictureMaxSide(400, 800)).toBeGreaterThanOrEqual(8);
    expect(pictureMaxSide(1280, 800)).toBe(15);
    expect(pictureMaxSide(800, 390)).toBeLessThanOrEqual(8);
    expect(pictureMaxSide(200, 300)).toBe(5);
  });

  it('the spec gets the chest reward icon and the cap; other kinds and set fields are left alone', () => {
    const out = withScreen(spec, { preview: preview('longsword') }, 400, 800);
    expect(out.picture).toBe('longsword');
    expect(out.maxSide).toBe(pictureMaxSide(400, 800));
    expect(withScreen({ ...spec, picture: 'dagger', maxSide: 7 }, { preview: preview('longsword') }, 400, 800)).toMatchObject({ picture: 'dagger', maxSide: 7 });
    const runes: PuzzleSpec = { kind: 'runes', seed: 1, difficulty: 3 };
    expect(withScreen(runes, { preview: preview('longsword') }, 400, 800)).toBe(runes);
  });

  it('the capped spec makes the board the screen can show, still unique, and the same one every time', () => {
    const phone = withScreen(spec, { preview: preview('longsword') }, 400, 800);
    const a = generatePuzzle(phone);
    const b = generatePuzzle(phone);
    expect(a).toEqual(b);
    if (a.kind !== 'picturecross') throw new Error();
    expect(a.data.w).toBeLessThanOrEqual(9);
    expect(a.data.picture).toBe('longsword');
    const desk = generatePuzzle(withScreen(spec, { preview: preview('longsword') }, 1280, 800));
    if (desk.kind !== 'picturecross') throw new Error();
    expect(desk.data.w).toBe(15);
  });
});
