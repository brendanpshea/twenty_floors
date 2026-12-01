import { existsSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RECIPES } from './recipes';
import { SAMPLE_TABLE, sampleGainDb } from './samples';

const DIR = new URL('../../public/assets/sfx/', import.meta.url);

describe('recorded sfx layers', () => {
  it('every entry has a recipe fallback and a shipped file', () => {
    for (const [id, e] of Object.entries(SAMPLE_TABLE)) {
      expect(RECIPES[id as keyof typeof RECIPES], id).toBeDefined();
      expect(e!.files.length, id).toBeGreaterThan(0);
      for (const f of e!.files) expect(existsSync(new URL(`${f}.ogg`, DIR)), f).toBe(true);
      expect(e!.gain, id).toBeGreaterThan(0.05);
      expect(e!.gain, id).toBeLessThan(8);
      expect(e!.proc, id).toBeGreaterThanOrEqual(0);
      expect(e!.proc, id).toBeLessThanOrEqual(1);
    }
  });
  it('the shipped set stays small', () => {
    let total = 0;
    for (const e of Object.values(SAMPLE_TABLE)) for (const f of e!.files) total += statSync(new URL(`${f}.ogg`, DIR)).size;
    expect(total).toBeLessThan(300 * 1024);
  });
  it('sample level follows the recipe peak target', () => {
    expect(sampleGainDb(-12) - sampleGainDb(-24)).toBeCloseTo(12);
  });
});
