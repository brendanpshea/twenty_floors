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
    expect(pictureMaxSide(1440, 900)).toBe(20);
    expect(pictureMaxSide(1280, 800)).toBeGreaterThanOrEqual(16);
    expect(pictureMaxSide(1280, 700)).toBe(15);
    expect(pictureMaxSide(768, 1024)).toBe(15);
    expect(pictureMaxSide(1024, 600)).toBeLessThanOrEqual(15);
    expect(pictureMaxSide(800, 390)).toBeLessThanOrEqual(8);
    expect(pictureMaxSide(200, 300)).toBe(5);
  });

  it('the spec gets the cap and the floor theme, not the reward icon; other kinds and set fields are left alone', () => {
    const out = withScreen(spec, { preview: preview('longsword'), dressing: { theme: 'ice', seed: 3 } }, 400, 800);
    expect(out.picture).toBeUndefined();
    expect(out.maxSide).toBe(pictureMaxSide(400, 800));
    expect(out.theme).toBe('ice');
    expect(withScreen({ ...spec, picture: 'dagger', maxSide: 7, theme: 'crypt' }, { preview: preview('longsword'), dressing: { theme: 'ice', seed: 3 } }, 400, 800)).toMatchObject({ picture: 'dagger', maxSide: 7, theme: 'crypt' });
    const runes: PuzzleSpec = { kind: 'runes', seed: 1, difficulty: 3 };
    expect(withScreen(runes, { preview: preview('longsword') }, 400, 800)).toBe(runes);
  });

  it('the capped spec makes the board the screen can show, still unique, the same one every time, and not the reward', () => {
    const phone = withScreen(spec, { preview: preview('longsword') }, 400, 800);
    const a = generatePuzzle(phone);
    const b = generatePuzzle(phone);
    expect(a).toEqual(b);
    if (a.kind !== 'picturecross') throw new Error();
    expect(a.data.w).toBeLessThanOrEqual(10); // 9 at most, or the 10 x 10 colour board a phone is allowed
    const desk = generatePuzzle(withScreen(spec, { preview: preview('longsword') }, 1280, 800));
    if (desk.kind !== 'picturecross') throw new Error();
    expect(desk.data.w).toBe(15);
    // the picture is picked from the pool whatever the chest holds
    const other = generatePuzzle(withScreen(spec, { preview: preview('dagger') }, 1280, 800));
    expect(other).toEqual(desk);
  });
});
