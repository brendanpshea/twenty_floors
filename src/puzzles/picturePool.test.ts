import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { generatePuzzle } from './engine';
import { PICTURE_COLORS, PICTURE_FLOORS, PICTURE_MASKS } from './pictureMasks';
import { pictureCaption } from './pictureNames';
import { pixelIcon } from './pixelIcons';
import { isSceneKey } from './scenes';
import { ITEM_CAP, RARE_CAP, isRareItem, monsterOnFloor, pickPicture, pictureGroup, picturePool, pictureThemes, readableAtSide } from './picturePool';
import type { ThemeId } from '../core/types';

const N = 3000;

/** Picks over many seeds for a side: share per group, rare-item share, and the keys picked. */
function mix(side: number, colour: boolean, want: { theme?: ThemeId; floor?: number }): { by: Record<string, number>; rare: number; keys: string[] } {
  const by: Record<string, number> = {};
  const keys: string[] = [];
  let rare = 0;
  for (let i = 0; i < N; i++) {
    const k = pickPicture(new Rng(1000 + i * 7), side, colour, want) as string;
    keys.push(k);
    const g = pictureGroup(k);
    by[g] = (by[g] ?? 0) + 1 / N;
    if (isRareItem(k)) rare += 1 / N;
  }
  return { by, rare, keys };
}

describe('picture pool', () => {
  it('groups pictures by where their painting lives', () => {
    expect(pictureGroup('longsword')).toBe('item');
    expect(pictureGroup('monsters/aboleth')).toBe('monster');
    expect(pictureGroup('decals/acid_pool')).toBe('decal');
    expect(pictureGroup('spells/aid')).toBe('spell');
    expect(pictureGroup('silhouettes/sil_cat')).toBe('sil');
    expect(isRareItem('potion_healing')).toBe(true);
    expect(isRareItem('longsword')).toBe(true);
    expect(isRareItem('sun_blade')).toBe(true);
    expect(isRareItem('dagger')).toBe(false);
    expect(isRareItem('monsters/aboleth')).toBe(false);
  });

  it('item icons stay within about 15 % of the picks, potions and swords within about 5 %, at every size and mode', () => {
    for (const [side, colour] of [[7, false], [8, false], [9, false], [10, true], [12, true], [13, true], [15, true]] as const) {
      const m = mix(side, colour, { theme: 'crypt', floor: 5 });
      expect(m.by['item'] ?? 0, `side ${side}${colour ? ' colour' : ''} items`).toBeLessThanOrEqual(ITEM_CAP + 0.02);
      expect(m.rare, `side ${side}${colour ? ' colour' : ''} potions and swords`).toBeLessThanOrEqual(RARE_CAP + 0.01);
      expect(m.by['item'] ?? 0, `side ${side} items still appear`).toBeGreaterThan(0.05);
    }
  });

  it('the mix is varied: many different pictures, no single one dominating', () => {
    for (const [side, colour] of [[5, false], [8, false], [15, true]] as const) {
      const m = mix(side, colour, { theme: 'ruin', floor: 8 });
      const count = new Map<string, number>();
      for (const k of m.keys) count.set(k, (count.get(k) ?? 0) + 1);
      expect(count.size, `side ${side}`).toBeGreaterThan(side === 5 ? 15 : 60);
      expect(Math.max(...count.values()) / N, `side ${side} top share`).toBeLessThan(0.12);
    }
  });

  it('silhouettes carry the small boards and thin out on the big ones', () => {
    const small = mix(7, false, {});
    expect(small.by['sil'] ?? 0).toBeGreaterThan(0.25);
    expect(small.by['sil'] ?? 0).toBeLessThan(0.45);
    // from 10 tiles the unreadable photo-derived pictures are out of the pool (BLOB_FROM_SIDE), so the readable silhouettes are most of what is left
    expect(mix(12, false, {}).by['sil'] ?? 0).toBeGreaterThan(0.5);
    for (const side of [10, 12, 13, 15]) expect(picturePool(side, false).every((k) => readableAtSide(k, side)), `side ${side}`).toBe(true);
    expect(readableAtSide('boots_shadow', 12)).toBe(false);
    expect(readableAtSide('boots_shadow', 9)).toBe(true);
    expect(picturePool(12, false).length).toBeGreaterThanOrEqual(30);
    // none of them in the colour mode (they have one colour)
    expect(mix(12, true, {}).by['sil'] ?? 0).toBe(0);
  });

  it('leans towards the floor theme: its monsters, decals and silhouettes beat other themes', () => {
    const own = (theme: ThemeId, on: ThemeId, group: string, side: number, colour: boolean): number =>
      mix(side, colour, { theme, floor: 12 }).keys.filter((k) => pictureGroup(k) === group && pictureThemes(k).includes(on)).length / N;
    for (const [theme, other] of [['ice', 'forest'], ['hell', 'marsh'], ['foundry', 'ice']] as const) {
      expect(own(theme, theme, 'monster', 13, true), `${theme} monsters`).toBeGreaterThan(own(other, theme, 'monster', 13, true) * 1.5);
    }
    // decals are fewer after the filter: over the three themes together
    let mine = 0;
    let theirs = 0;
    for (const [theme, other] of [['ice', 'forest'], ['hell', 'marsh'], ['foundry', 'ice'], ['crypt', 'peaks']] as const) {
      mine += own(theme, theme, 'decal', 9, false);
      theirs += own(other, theme, 'decal', 9, false);
    }
    expect(mine).toBeGreaterThan(theirs * 1.5);
    // small boards: a spider is likelier in a crypt than on peaks
    const spiders = (theme: ThemeId): number => mix(7, false, { theme }).keys.filter((k) => k === 'silhouettes/sil_spider').length;
    const pixSpiders = (theme: ThemeId): number => mix(5, false, { theme }).keys.filter((k) => k === 'px/spider_5').length;
    expect(spiders('crypt')).toBeGreaterThan(spiders('peaks'));
    expect(pixSpiders('crypt')).toBeGreaterThan(pixSpiders('peaks'));
  });

  it('prefers monsters that really appear on the floor', () => {
    const floor = 12;
    const themed = (k: string): boolean => pictureGroup(k) === 'monster' && pictureThemes(k).includes('ruin');
    const picks = mix(15, true, { theme: 'ruin', floor }).keys.filter(themed);
    const pool = picturePool(15, true).filter(themed);
    const poolShare = pool.filter((k) => monsterOnFloor(k, floor)).length / pool.length;
    const pickShare = picks.filter((k) => monsterOnFloor(k, floor)).length / picks.length;
    expect(pool.length).toBeGreaterThan(2);
    expect(pickShare).toBeGreaterThan(poolShare);
  });

  it('pools hold only pictures the table has at that size; the colour mode adds the busts the one-colour filter rejects', () => {
    for (const side of [7, 8, 15]) for (const k of picturePool(side, false).filter((q) => !isSceneKey(q))) expect(PICTURE_MASKS[k]).toBeDefined();
    for (const side of [10, 15]) for (const k of picturePool(side, true).filter((q) => !isSceneKey(q))) expect(PICTURE_COLORS[k]).toBeDefined();
    expect(picturePool(15, true).filter((k) => pictureGroup(k) === 'monster').length).toBeGreaterThan(picturePool(15, false).filter((k) => pictureGroup(k) === 'monster').length * 3);
    expect(picturePool(15, true).some((k) => pictureGroup(k) === 'hero')).toBe(true);
    expect(mix(15, false, {}).by['hero'] ?? 0).toBe(0);
    expect(mix(15, true, {}).by['hero'] ?? 0).toBeGreaterThan(0.05);
    expect(picturePool(11, false)).toEqual([]);
    expect(Object.keys(PICTURE_FLOORS).every((k) => k.startsWith('monsters/'))).toBe(true);
  });

  it('a generated board draws its picture from the pool, not from the chest, and follows theme and seed', () => {
    const pic = (seed: number, d: number, theme?: ThemeId): string | null => {
      const i = generatePuzzle({ kind: 'picturecross', seed, difficulty: d, ...(theme ? { theme } : {}) });
      return i.kind === 'picturecross' ? i.data.picture : null;
    };
    const seen = new Set<string | null>();
    for (let s = 1; s <= 60; s++) seen.add(pic(s, 5, 'crypt'));
    expect(seen.size).toBeGreaterThan(25);
    expect(pic(3, 5, 'crypt')).toBe(pic(3, 5, 'crypt'));
  });

  it('5 x 5 and 6 x 6 boards use only the hand-drawn icons of that size, with their theme weighting', () => {
    for (const side of [5, 6]) {
      const pool = picturePool(side, false);
      expect(pool.length).toBe(side === 5 ? 50 : 40);
      expect(pool.every((k) => pictureGroup(k) === 'pixel' && pixelIcon(k)?.side === side)).toBe(true);
      for (const colour of [false]) {
        for (const theme of ['crypt', 'forest', undefined] as const) {
          const m = mix(side, colour, theme ? { theme } : {});
          expect(m.keys.every((k) => pool.includes(k))).toBe(true);
        }
      }
      expect(picturePool(side, true)).toEqual([]);
    }
    const share = (theme: ThemeId): number => mix(5, false, { theme }).keys.filter((k) => pictureThemes(k).includes('crypt')).length / N;
    expect(share('crypt')).toBeGreaterThan(share('peaks'));
  });

  it('every source in every pool has a readable name for the reveal', () => {
    const keys = new Set<string>();
    for (const [side, colour] of [[5, false], [6, false], [7, false], [8, false], [9, false], [10, false], [10, true], [12, true], [13, true], [15, true]] as const) for (const k of picturePool(side, colour)) keys.add(k);
    expect(keys.size).toBeGreaterThan(500);
    for (const k of keys) {
      const cap = pictureCaption(k);
      expect(cap, k).toMatch(/^(A|An) [a-z][a-z' -]*[a-z]\.$/);
      expect(cap, k).not.toMatch(/_|\bsil\b|\d/);
    }
    expect(pictureCaption('px/bell_5')).toBe('A bell.');
    expect(pictureCaption('px/owl_5')).toBe('An owl.');
    expect(pictureCaption('silhouettes/sil_wolf_howl')).toBe('A howling wolf.');
    expect(pictureCaption('monsters/aboleth')).toBe('An aboleth.');
    expect(pictureCaption('potion_healing')).toBe('A potion of healing.');
  });
});
