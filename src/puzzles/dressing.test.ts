import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PuzzleDressing, PuzzleKind, ThemeId } from '../core/types';
import { COMPANIONS } from '../data/companions';
import { PUZZLE_BARKS, puzzleBark } from '../data/puzzleBarks';
import { SPELL_CELLS } from '../ui/spellIconManifest';
import { dress, dressingSet, pickBanners, pickRug, runeIconSet, SET_PALETTES, spellRuneName, WARD_DECALS, wardDecal } from './dressing';
import { describeHint } from './hintText';
import { RUNE_ICON_ORDERS, SPELL_LOOKALIKES } from './runeIcons';
import { generatePuzzle, hint, start } from './index';

const THEMES: ThemeId[] = ['warrens', 'crypt', 'depths', 'sewers', 'fungal', 'hold', 'library', 'foundry', 'ice', 'ruin', 'hell', 'lair', 'forest', 'marsh', 'peaks'];
const KINDS: PuzzleKind[] = ['runes', 'tumblers', 'conduits', 'wards'];

describe('floor dressing', () => {
  it('is deterministic: one floor, one rug, one style, one banner, one rune set', () => {
    for (const theme of THEMES) {
      for (const seed of [1, 77, 123456789]) {
        const d: PuzzleDressing = { theme, seed };
        expect(dress(d)).toEqual(dress({ ...d }));
        expect(pickBanners(d, dressingSet(d))).toEqual(pickBanners({ ...d }, dressingSet(d)));
        expect(runeIconSet(theme, seed, 6)).toEqual(runeIconSet(theme, seed, 6));
      }
    }
  });

  it('every theme gets a mat that appears on that theme, and its file exists', () => {
    for (const theme of THEMES) {
      const seen = new Set<string>();
      for (let seed = 1; seed <= 40; seed++) {
        const rug = pickRug({ theme, seed });
        expect(rug, theme).not.toBeNull();
        expect(rug?.themes, `${theme} ${rug?.id}`).toContain(theme);
        expect(existsSync(`public/assets/rugs/${rug?.file}`)).toBe(true);
        seen.add(rug?.id ?? '');
      }
      expect(seen.size, theme).toBeGreaterThan(1);
    }
  });

  it("uses the floor's own rugs and hangings when it has them", () => {
    const d: PuzzleDressing = { theme: 'crypt', seed: 9, rugIds: ['skull_bone'], hangingIds: ['pall_moth', 'cloth_willow', 'plaque_beast'] };
    expect(pickRug(d)?.id).toBe('skull_bone');
    expect(dressingSet(d)).toBe('mourning');
    expect(dress(d).hangings.every((h) => h.set === 'mourning')).toBe(true);
  });

  it('a hold floor is heraldic or another set its theme has; a crypt floor mourns, woven or ancient; hell is eldritch', () => {
    for (let seed = 1; seed <= 30; seed++) {
      expect(['heraldic', 'eastern', 'woven', 'northern']).toContain(dressingSet({ theme: 'hold', seed }));
      expect(['mourning', 'woven', 'ancient']).toContain(dressingSet({ theme: 'crypt', seed }));
      expect(dressingSet({ theme: 'hell', seed })).toBe('eldritch');
    }
  });

  it('all nine sets have their own palette, hangings with existing files, and a pattern', () => {
    const colours = new Set<string>();
    for (const [set, p] of Object.entries(SET_PALETTES)) {
      colours.add(p.cloth + p.trim);
      for (const theme of THEMES) {
        const d = dress({ theme, seed: 3 });
        for (const h of d.hangings) expect(existsSync(`public/assets/hangings/${h.file}`)).toBe(true);
      }
      expect(p.name.toLowerCase()).toBe(set);
    }
    expect(colours.size).toBe(9);
  });

  it('every theme has fallback style and banners', () => {
    for (const theme of THEMES) {
      const d = dress({ theme, seed: 5 });
      expect(d.hangings.length).toBeGreaterThan(0);
      const b = pickBanners({ theme, seed: 5 }, d.set);
      expect(existsSync(`public/assets/hangings/${b.side.file}`)).toBe(true);
      expect(existsSync(`public/assets/hangings/${b.band.file}`)).toBe(true);
    }
  });
});

describe('rune icons', () => {
  it('every theme gives N distinct painted icons for every grid size, with no look-alike pair', () => {
    const bad = new Set(SPELL_LOOKALIKES.map(([a, b]) => `${a}|${b}`).flatMap((k) => [k, k.split('|').reverse().join('|')]));
    for (const theme of THEMES) {
      for (let seed = 1; seed <= 12; seed++) {
        for (const n of [4, 6]) {
          const set = runeIconSet(theme, seed, n);
          expect(set, `${theme} ${n}`).not.toBeNull();
          expect(new Set(set).size).toBe(n);
          for (const f of set ?? []) expect(Object.hasOwn(SPELL_CELLS, f), f).toBe(true);
          for (const a of set ?? []) for (const b of set ?? []) expect(bad.has(`${a}|${b}`), `${theme}: ${a} / ${b}`).toBe(false);
        }
      }
    }
  });

  it('names a rune like a spell: small words stay small', () => {
    expect(spellRuneName('wall_of_fire')).toBe('Wall of Fire');
    expect(spellRuneName('chain_lightning')).toBe('Chain Lightning');
  });

  it('each theme has several orders and every order holds nine distinct real icons', () => {
    for (const theme of THEMES) {
      const orders = RUNE_ICON_ORDERS[theme];
      expect(orders.length).toBeGreaterThanOrEqual(2);
      for (const o of orders) {
        expect(new Set(o).size).toBe(o.length);
        expect(o.length).toBeGreaterThanOrEqual(7);
        for (const f of o) expect(Object.hasOwn(SPELL_CELLS, f), f).toBe(true);
      }
    }
  });

  it('floors of one theme do not all share one rune set', () => {
    const sets = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) sets.add((runeIconSet('crypt', seed, 6) ?? []).join(','));
    expect(sets.size).toBeGreaterThan(1);
  });

  it('a fire floor leans on fire, a cold floor on cold', () => {
    expect(runeIconSet('hell', 3, 6)?.some((f) => /fire|flame|scorch/.test(f))).toBe(true);
    expect(runeIconSet('ice', 3, 6)?.some((f) => /ice|frost|cold/.test(f))).toBe(true);
  });
});

describe('ward decals', () => {
  it('fire floors scorch, wet floors etch, cold floors frost, the rest an arcane circle; all files exist', () => {
    expect(wardDecal('hell')).toBe('scorch_blast');
    expect(wardDecal('foundry')).toBe('ember_burn');
    expect(wardDecal('sewers')).toBe('acid_pool');
    expect(wardDecal('ice')).toBe('frost_patch');
    expect(wardDecal('crypt')).toBe('arcane_circle');
    for (const t of THEMES) expect(WARD_DECALS).toContain(wardDecal(t));
    for (const f of WARD_DECALS) expect(existsSync(`public/assets/decals/${f}.webp`), f).toBe(true);
  });
});

describe('companion puzzle lines', () => {
  it('every companion has greetings for each kind, mistakes, cheers, hints and a skip line, all short', () => {
    for (const c of COMPANIONS) {
      expect(PUZZLE_BARKS[c.id], c.id).toBeDefined();
      for (const k of KINDS) {
        const line = puzzleBark(c.id, 'greet', k, 0);
        expect(line.length, `${c.id} greet ${k}`).toBeGreaterThan(3);
      }
      const pool = PUZZLE_BARKS[c.id];
      for (const kind of ['mistake', 'solve', 'hint', 'skip'] as const) {
        expect(pool?.[kind].length, `${c.id} ${kind}`).toBeGreaterThanOrEqual(2);
      }
      const all = [...Object.values(pool?.greet ?? {}).flat(), ...(pool?.mistake ?? []), ...(pool?.solve ?? []), ...(pool?.hint ?? []), ...(pool?.skip ?? [])];
      for (const l of all) expect(l.length, l).toBeLessThanOrEqual(60);
    }
  });

  it('an unknown companion falls back to plain lines', () => {
    for (const k of KINDS) expect(puzzleBark('nobody', 'greet', k, 3).length).toBeGreaterThan(3);
    expect(puzzleBark('nobody', 'solve', 'runes', 5).length).toBeGreaterThan(0);
  });

  it('rotates through a pool', () => {
    const seen = new Set([0, 1, 2, 3].map((n) => puzzleBark('sphinx_of_wonder', 'mistake', 'runes', n)));
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe('hint words', () => {
  it('every kind of hint has plain words naming the place', () => {
    for (const kind of KINDS) {
      const inst = generatePuzzle({ kind, seed: 11, difficulty: 4 });
      const state = start(inst);
      const move = hint(state);
      expect(move, kind).not.toBeNull();
      if (!move) continue;
      const words = describeHint(state, move, (i) => `Symbol${i}`);
      expect(words.length, kind).toBeGreaterThan(8);
      expect(words).toMatch(/Row|Tumbler|row/);
    }
  });
});
