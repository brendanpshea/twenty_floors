import { describe, expect, it } from 'vitest';
import { MONSTERS } from './monsters';
import { MONSTER_LORE, attribution, epitaphInfo, floorEpitaph, loreFor, pickEpitaph } from './monsterLore';

const words = (s: string): number => s.split(/\s+/).filter(Boolean).length;
const ids = new Set(MONSTERS.map((m) => m.id));

describe('monster lore data', () => {
  it('every boss has at least one quote', () => {
    const bosses = MONSTERS.filter((m) => m.role === 'boss');
    expect(bosses.length).toBeGreaterThan(0);
    for (const b of bosses) expect(loreFor(b.id).length, b.id).toBeGreaterThan(0);
  });

  it('every lore id is a real monster, and every quote is well formed and short', () => {
    for (const [id, quotes] of Object.entries(MONSTER_LORE)) {
      expect(ids.has(id), `unknown monster ${id}`).toBe(true);
      expect(quotes.length, id).toBeGreaterThan(0);
      for (const q of quotes) {
        expect(q.text.trim(), id).toBe(q.text);
        expect(q.text.length, id).toBeGreaterThan(0);
        expect(q.work.length, id).toBeGreaterThan(0);
        expect(words(q.text), `${id}: ${q.text}`).toBeLessThanOrEqual(45);
        // A quote in another language carries both wordings, its language, and a translator.
        if (q.original !== undefined) {
          expect(q.lang, id).toBeTruthy();
          expect(q.translator, id).toBeTruthy();
        }
      }
    }
  });

  it('has no duplicate quotes for one monster', () => {
    for (const [id, quotes] of Object.entries(MONSTER_LORE)) expect(new Set(quotes.map((q) => q.text)).size, id).toBe(quotes.length);
  });
});

describe('epitaph pick', () => {
  it('is deterministic per floor seed and uses the whole pool across seeds', () => {
    const id = 'pit_fiend';
    expect(loreFor(id).length).toBeGreaterThan(1);
    const seen = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const a = pickEpitaph(id, seed);
      expect(pickEpitaph(id, seed)).toBe(a);
      seen.add(a?.text ?? '');
    }
    expect(seen.size).toBe(loreFor(id).length);
  });

  it('a single-quote boss always gets that quote', () => {
    expect(pickEpitaph('lich', 7)).toBe(MONSTER_LORE['lich']?.[0]);
  });

  it('shows nothing without lore', () => {
    expect(pickEpitaph('no_such_monster', 1)).toBeUndefined();
    expect(floorEpitaph(undefined, 1)).toBeUndefined();
    expect(floorEpitaph('no_such_monster', 1)).toBeUndefined();
  });

  it('formats the attribution, with or without an author', () => {
    expect(attribution({ text: 'x', author: 'Milton', work: 'Paradise Lost' })).toBe('Milton, Paradise Lost');
    expect(attribution({ text: 'x', work: 'Beowulf' })).toBe('Beowulf');
    expect(attribution({ text: 'x', author: 'Aeschylus', work: 'Eumenides', translator: 'ours' })).toBe('Aeschylus, Eumenides (trans. ours)');
    expect(attribution({ text: 'x', author: 'Homer', work: 'Odyssey', translator: 'Samuel Butler' })).toBe('Homer, Odyssey');
  });

  it('keeps the original wording for the inspect panel only', () => {
    const q = { text: 'Hail', work: 'W', author: 'A', translator: 'ours', original: 'Ave', lang: 'la' };
    expect(epitaphInfo(q)).toEqual({ text: 'Hail', attribution: 'A, W (trans. ours)', original: 'Ave', lang: 'la' });
    expect(epitaphInfo(undefined)).toBeUndefined();
  });
});
