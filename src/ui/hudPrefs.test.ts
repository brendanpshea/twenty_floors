import { afterEach, describe, expect, it } from 'vitest';
import { BINDINGS, actionFor } from '../input/keymap';
import { riderWord } from './hud';
import { HERO_PANEL_PREF, LOG_PREF, readPref, writePref } from './hudPrefs';

const g = globalThis as unknown as { localStorage?: unknown };
const original = g.localStorage;
afterEach(() => {
  g.localStorage = original;
});

function fakeStorage(): Storage {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 } as Storage;
}

describe('hud collapse choices', () => {
  it('start undecided (so the compact defaults apply) and remember open and closed per device', () => {
    g.localStorage = fakeStorage();
    expect(readPref(HERO_PANEL_PREF)).toBeNull();
    expect(readPref(LOG_PREF)).toBeNull();
    writePref(HERO_PANEL_PREF, true);
    writePref(LOG_PREF, false);
    expect(readPref(HERO_PANEL_PREF)).toBe(true);
    expect(readPref(LOG_PREF)).toBe(false);
    writePref(HERO_PANEL_PREF, false);
    expect(readPref(HERO_PANEL_PREF)).toBe(false);
  });

  it('survive storage that throws or is missing', () => {
    g.localStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readPref(LOG_PREF)).toBeNull();
    expect(() => writePref(LOG_PREF, true)).not.toThrow();
    g.localStorage = undefined;
    expect(readPref(LOG_PREF)).toBeNull();
    expect(() => writePref(LOG_PREF, true)).not.toThrow();
  });
});

describe('log key and rider labels', () => {
  it('binds L to the log, once', () => {
    expect(BINDINGS.filter((b) => b.keys.includes('l'))).toHaveLength(1);
    expect(actionFor({ key: 'l', code: 'KeyL', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false } as KeyboardEvent)).toBe('log');
  });

  it('says auto, always or off on a rider chip', () => {
    expect(['smart', 'always', 'off'].map((p) => riderWord(p as 'smart'))).toEqual(['auto', 'always', 'off']);
  });
});
