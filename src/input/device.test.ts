import { afterEach, describe, expect, it } from 'vitest';
import { cancelHow, inputText, onInputChange, setInput, tapWord } from './device';
import { EXPLAINERS } from '../puzzles/explain';

afterEach(() => setInput('touch', null));

describe('device-aware wording', () => {
  it('touch keeps "Tap"; mouse and keyboard read "Click"', () => {
    setInput('touch', null);
    expect(tapWord()).toBe('Tap');
    expect(cancelHow()).toContain('Tap empty floor');
    for (const kind of ['mouse', 'keyboard'] as const) {
      setInput(kind, null);
      expect(tapWord()).toBe('Click');
      expect(cancelHow()).toBe('Right-click or press Esc to cancel.');
      expect(cancelHow()).not.toMatch(/tap/i);
    }
  });

  it('inputText turns touch wording into pointer wording and leaves touch text alone', () => {
    const lines = [
      'Tap a tile to turn it a quarter.',
      'One tap: it points up. Four taps bring a tile back; tap only as often as you need.',
      'Press I or tap the bag. Tapping twice does nothing.',
      'Tap or click the floor to walk.',
      'Sure? Tap again',
    ];
    setInput('touch', null);
    expect(lines.map(inputText)).toEqual(lines);
    setInput('mouse', null);
    expect(lines.map(inputText)).toEqual([
      'Click a tile to turn it a quarter.',
      'One click: it points up. Four clicks bring a tile back; click only as often as you need.',
      'Press I or click the bag. Clicking twice does nothing.',
      'Click the floor to walk.',
      'Sure? Click again',
    ]);
    // words that merely contain "tap" are untouched
    expect(inputText('A metaphor of tapestry and Tapir')).toBe('A metaphor of tapestry and Tapir');
  });

  it('no puzzle explainer line says "tap" to a mouse player', () => {
    setInput('keyboard', null);
    for (const info of Object.values(EXPLAINERS)) for (const line of info.lines) expect(inputText(line)).not.toMatch(/\btaps?\b/i);
  });

  it('listeners hear a device switch (the aiming prompt is rebuilt from it)', () => {
    setInput('touch', null);
    const seen: string[] = [];
    const off = onInputChange((k) => seen.push(`${k}:${cancelHow()}`));
    setInput('keyboard', null);
    off();
    expect(seen).toEqual(['keyboard:Right-click or press Esc to cancel.']);
  });
});
