import { describe, expect, it } from 'vitest';
import type { ThemeId } from "../core/types";
import { fogStyleFor } from './fogStyle';
import { LOOKS } from './themeLooks';

describe('fogStyleFor', () => {
  it('cuts out unseen cells on indoor themes', () => {
    for (const id of ['warrens', 'crypt', 'sewers', 'library', 'depths']) {
      expect(fogStyleFor(LOOKS[id as ThemeId]).mode).toBe('cut');
    }
  });
  it('shrouds unseen cells on sky (outdoor) themes', () => {
    for (const id of ['forest', 'marsh', 'peaks', 'ice', 'ruin']) {
      const s = fogStyleFor(LOOKS[id as ThemeId]);
      expect(s.mode).toBe('shroud');
      expect(s.dark).toBeGreaterThan(0);
      expect(s.dark).toBeLessThan(1);
    }
  });
});
