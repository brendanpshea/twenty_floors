import { afterEach, describe, expect, it } from 'vitest';
import { bondHeroLevel, companionMaxHp, requireCompanion } from '../rules';
import { arriveAt } from './floorFit.shared';

describe('harness: Beast Bond', () => {
  afterEach(() => {
    delete process.env['FIT_CLASS'];
  });
  it('arriveAt gives a Ranger the bonded companion level, a Fighter the plain one', () => {
    const def = requireCompanion('blink_dog');
    const f = arriveAt(15);
    expect(f.companion?.hp).toBe(companionMaxHp(def, 7));
    process.env['FIT_CLASS'] = 'ranger';
    const r = arriveAt(15);
    expect(bondHeroLevel(r.pc)).toBe(20);
    expect(r.companion?.hp).toBe(companionMaxHp(def, 10));
  });
});
