import { afterEach, describe, expect, it } from 'vitest';
import type { HubModel } from '../core/types';
import { hubDots, hubTabForKey, hubTabs, initialHubTab, loadHubTab, saveHubTab, validHubTab } from './hubTabs';
import { makeCompanionHubModel, makeHubModel } from './mocks';

const store = new Map<string, string>();
const fake = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };

function plain(): HubModel {
  const m = { ...makeHubModel() } as HubModel;
  delete (m as { levelUp?: unknown }).levelUp;
  delete (m as { companions?: unknown }).companions;
  return m;
}

afterEach(() => {
  store.clear();
  Reflect.deleteProperty(globalThis, 'localStorage');
});

describe('hub tabs', () => {
  it('opens on the apothecary by default', () => {
    expect(initialHubTab(plain(), null)).toBe('apothecary');
  });

  it('lists the companion tab only when companions are on offer', () => {
    expect(hubTabs(plain())).toEqual(['apothecary', 'smith', 'gear']);
    expect(hubTabs(makeCompanionHubModel(true))).toContain('companion');
  });

  it('restores the remembered tab when it exists, else falls back', () => {
    const m = plain();
    expect(initialHubTab(m, 'gear')).toBe('gear');
    expect(initialHubTab(m, 'companion')).toBe('apothecary');
    expect(initialHubTab(m, 'nonsense')).toBe('apothecary');
  });

  it('a waiting level up wins over the remembered tab', () => {
    const m = { ...plain(), levelUp: { fromLevel: 1, toLevel: 2, hpGain: 5, featureSummaries: [], choices: [] } } as unknown as HubModel;
    expect(initialHubTab(m, 'gear')).toBe('levelup');
    expect(validHubTab(plain(), 'levelup')).toBe('apothecary');
  });

  it('remembers the tab per device, and survives missing or throwing storage', () => {
    expect(loadHubTab()).toBeNull();
    Object.defineProperty(globalThis, 'localStorage', { value: fake, configurable: true });
    saveHubTab('smith');
    expect(loadHubTab()).toBe('smith');
    saveHubTab('levelup');
    expect(loadHubTab()).toBe('smith');
    Object.defineProperty(globalThis, 'localStorage', {
      value: { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } },
      configurable: true,
    });
    expect(loadHubTab()).toBeNull();
    expect(() => saveHubTab('gear')).not.toThrow();
  });

  it('dots: unseen pack items on Gear, an unchosen companion on Companion', () => {
    const m = makeCompanionHubModel(true);
    const all = new Set(m.character.inventory.map((s) => s.itemId));
    expect([...hubDots(m, new Set(), 'apothecary')]).toContain('gear');
    expect([...hubDots(m, all, 'apothecary')]).not.toContain('gear');
    expect([...hubDots(m, new Set(), 'gear')]).not.toContain('gear');
    expect(m.companions?.chosenId).toBeNull();
    expect([...hubDots(m, all, 'apothecary')]).toContain('companion');
  });

  it('keys: arrows wrap, Home/End jump, digits pick by position', () => {
    const t = ['apothecary', 'smith', 'gear', 'companion'] as const;
    expect(hubTabForKey(t, 'apothecary', 'ArrowRight')).toBe('smith');
    expect(hubTabForKey(t, 'apothecary', 'ArrowLeft')).toBe('companion');
    expect(hubTabForKey(t, 'smith', 'End')).toBe('companion');
    expect(hubTabForKey(t, 'smith', 'Home')).toBe('apothecary');
    expect(hubTabForKey(t, 'smith', '3')).toBe('gear');
    expect(hubTabForKey(t, 'smith', '9')).toBeNull();
    expect(hubTabForKey(t, 'smith', 'x')).toBeNull();
  });
});
