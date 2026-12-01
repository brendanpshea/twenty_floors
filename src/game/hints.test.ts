import { describe, expect, it } from 'vitest';
import { HINTS, hintAllowedNow } from './hints';

describe('hints during combat', () => {
  it('only combat hints may show while a fight is on', () => {
    const move = HINTS.find((h) => h.id === 'move')!;
    const first = HINTS.find((h) => h.id === 'firstTurn')!;
    expect(hintAllowedNow(move, true)).toBe(false);
    expect(hintAllowedNow(move, false)).toBe(true);
    expect(hintAllowedNow(first, true)).toBe(true);
  });
  it('every hint that needs a combat turn is flagged combat', () => {
    for (const id of ['firstTurn', 'endTurn', 'hitChance', 'bonusAction', 'lowHp', 'shove', 'cover']) expect(HINTS.find((h) => h.id === id)?.combat).toBe(true);
  });
});
