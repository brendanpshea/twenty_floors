import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { DISGUISE_CONTROL, DISGUISE_TUNING } from '../rules/disguise';
import { canDisguise } from '../rules/disguise';
import { arriveAt } from './floorFit.shared';
import { simulateFloor } from './index';
import { TALK_STATS } from './floor';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
beforeAll(() => {
  env['FIT_CLASS'] = 'warlock';
});
afterAll(() => {
  delete env['FIT_CLASS'];
});
const TIERS = { ...DISGUISE_TUNING.tier };
afterEach(() => {
  Object.assign(DISGUISE_TUNING.tier, TIERS);
  DISGUISE_CONTROL.mode = 'auto';
  for (const k of Object.keys(TALK_STATS)) TALK_STATS[k] = 0;
});

/** The bot plays the talk in the headless floor harness: every outcome runs, the brawl included (group against group, survivors hostile). */
describe('disguise talk in the balance harness', () => {
  const run = (n: number): number => {
    const { pc } = arriveAt(5);
    const hero = pc;
    let fights = 0;
    for (let i = 0; i < n; i++) fights += simulateFloor(hero, { runSeed: 31000 + i, depth: 5 }).fightsWon;
    return fights;
  };

  it('a warlock talks (the mask is free from level 2); with the switch off it never does', () => {
    run(24);
    expect(TALK_STATS['talks'] ?? 0).toBeGreaterThan(0);
    const before = TALK_STATS['talks'] ?? 0;
    const { pc } = arriveAt(5);
    DISGUISE_CONTROL.mode = 'off'; // (arriveAt sets it from the harness knobs)
    simulateFloor(pc, { runSeed: 31000, depth: 5 });
    expect(TALK_STATS['talks'] ?? 0).toBe(before);
  });

  it('the brawl: with attack the only ask that can work, groups fight each other and floors still resolve', () => {
    DISGUISE_TUNING.tier.ignore = 100;
    DISGUISE_TUNING.tier.leave = 100;
    DISGUISE_TUNING.tier.attack = -100;
    run(24);
    expect(TALK_STATS['attack'] ?? 0).toBeGreaterThan(0);
  });

  it('the switch turns it off', () => {
    env['FIT_NO_DISGUISE'] = '1'; // the harness knob
    run(8);
    delete env['FIT_NO_DISGUISE'];
    expect(TALK_STATS['talks'] ?? 0).toBe(0);
  });
});
