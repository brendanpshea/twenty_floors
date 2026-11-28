import { describe, expect, it } from 'vitest';
import { hpBand, hpBandOf, hpCritical } from './hpBand';

describe('hpBand', () => {
  it('is ok above half, hurt at half or less, low at a quarter or less', () => {
    expect(hpBand(40, 40)).toBe('ok');
    expect(hpBand(21, 40)).toBe('ok');
    expect(hpBand(20, 40)).toBe('hurt');
    expect(hpBand(11, 40)).toBe('hurt');
    expect(hpBand(10, 40)).toBe('low');
    expect(hpBand(1, 40)).toBe('low');
    expect(hpBand(0, 40)).toBe('low');
  });

  it('copes with odd inputs', () => {
    expect(hpBand(-3, 10)).toBe('low');
    expect(hpBand(5, 0)).toBe('ok');
    expect(hpBandOf(Number.NaN)).toBe('low');
    expect(hpBandOf(0.51)).toBe('ok');
    expect(hpBandOf(0.26)).toBe('hurt');
  });

  it('is critical at a tenth or less while standing', () => {
    expect(hpCritical(4, 40)).toBe(true);
    expect(hpCritical(5, 40)).toBe(false);
    expect(hpCritical(0, 40)).toBe(false);
  });
});
