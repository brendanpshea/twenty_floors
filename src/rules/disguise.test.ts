import { describe, expect, it } from 'vitest';
import type { Creature, PlayerCharacter } from '../core/types';
import { Rng } from '../core/rng';
import { INVOCATIONS, MASK_OF_MANY_FACES, freeInvocations, invocationsKnown } from '../data/warlock';
import { turnedMark } from '../render/spellFx';
import { MONSTERS } from '../data/monsters';
import { applyLevelUp, createCharacter, suggestedLevelChoices } from '../rules';
import { warlockBuild } from '../balance/builds';
import { quickCharacter } from '../game/quickBuild';
import { instantiateMonster } from './monster';
import {
  DISGUISE_CONTROL, DISGUISE_TUNING, TALKED_FLAG, askChance, botAsk, botTalk, canDisguise, checkChance, disguiseSaveDc, groupTalkable, nearestOtherGroup, noTalkReason, rollTalk, talkDc, wakesFor,
} from './disguise';

const mk = (id: string, int?: number): Creature => {
  const def = MONSTERS.find((d) => d.id === id) ?? (MONSTERS[0] as (typeof MONSTERS)[number]);
  const c = instantiateMonster(def, `t_${id}`, { x: 1, y: 1 });
  if (int !== undefined) c.abilities.int = int;
  return c;
};
const def = (id: string) => MONSTERS.find((d) => d.id === id);
const warlock = (): PlayerCharacter => {
  let pc = createCharacter(warlockBuild('a'));
  while (pc.level < 5) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  return pc;
};
/** A rng whose d20 gives these numbers in turn. */
const stub = (...rolls: number[]): Rng => ({ die: () => rolls.shift() ?? 10, fork: () => stub(...rolls) }) as unknown as Rng;

describe('disguise parley rules', () => {
  it('Mask of Many Faces is a FREE invocation from level 2: not a pickable one, granted by level', () => {
    expect(INVOCATIONS.some((i) => i.id === 'mask_of_many_faces')).toBe(false);
    expect(MASK_OF_MANY_FACES.minLevel).toBe(2);
    expect(freeInvocations(1)).toEqual([]);
    expect(freeInvocations(2)).toEqual([MASK_OF_MANY_FACES]);
    const pc = warlock();
    expect(invocationsKnown(pc.build.choices)).not.toContain('mask_of_many_faces'); // it takes no pick
  });

  it('every Warlock from level 2 can disguise (no pick needed, saves included); level 1, other classes and the switch say no', () => {
    expect(canDisguise(warlock())).toBe(true);
    const lv1 = createCharacter(warlockBuild('a'));
    expect(canDisguise(lv1)).toBe(false);
    expect(canDisguise(applyLevelUp(lv1, suggestedLevelChoices(lv1)))).toBe(true);
    expect(canDisguise(quickCharacter(5))).toBe(false);
    DISGUISE_CONTROL.mode = 'off';
    expect(canDisguise(warlock())).toBe(false);
    DISGUISE_CONTROL.mode = 'auto';
  });

  it('the borrowed-side ring: a brawling or dominated creature on the hero side only', () => {
    const flag = { name: 'x', current: 0, max: 0, refresh: 'longRest' };
    expect(turnedMark({ faction: 'ally', resources: { _brawl: flag } })).toBe('turned');
    expect(turnedMark({ faction: 'ally', resources: { _dominated: flag } })).toBe('turned');
    expect(turnedMark({ faction: 'enemy', resources: { _brawl: flag } })).toBeNull();
    expect(turnedMark({ faction: 'ally', resources: {} })).toBeNull();
  });

  it('DC: 15 or the best Intelligence, plus 0 / 5 / 6 by ask, plus 5 a failure', () => {
    const dim = [mk('goblin_warrior', 8)];
    expect(talkDc(dim, 'ignore', 0)).toBe(15);
    expect(talkDc(dim, 'leave', 0)).toBe(20);
    expect(talkDc(dim, 'attack', 0)).toBe(21);
    expect(talkDc(dim, 'ignore', 1)).toBe(20);
    expect(talkDc([mk('goblin_warrior', 8), mk('goblin_warrior', 18)], 'ignore', 0)).toBe(18);
    expect(talkDc([mk('goblin_warrior', 18)], 'attack', 1)).toBe(29);
  });

  it('who cannot be talked to: mindless, oozes, constructs, beasts, silent undead, Truesight, bosses', () => {
    expect(noTalkReason(mk('goblin_warrior', 10), def('goblin'))).toBeNull();
    expect(noTalkReason(mk('goblin_warrior', 3), def('goblin'))).toBe('mindless');
    const types = new Set(['ooze', 'construct', 'beast', 'plant', 'elemental']);
    const seen = new Set<string>();
    for (const d of MONSTERS) {
      if (!types.has(d.type)) continue;
      seen.add(d.type);
      expect(noTalkReason(mk(d.id, 12), d)).toBe('mindless');
    }
    expect(seen.size).toBeGreaterThanOrEqual(3);
    const zombie = MONSTERS.find((d) => d.type === 'undead' && !['vampire', 'vampire_spawn', 'wight', 'wight_lord', 'banshee_queen', 'lich'].includes(d.id)) as (typeof MONSTERS)[number];
    expect(noTalkReason(mk(zombie.id, 12), zombie)).toBe('mindless');
    const seer = MONSTERS.find((d) => d.id === 'erinyes') ?? MONSTERS.find((d) => d.id === 'glabrezu');
    if (seer) expect(noTalkReason(mk(seer.id, 12), seer)).toBe('truesight');
    const boss = mk('goblin_warrior', 10);
    boss.resources['_boss'] = { name: 'boss', current: 0, max: 0, refresh: 'longRest' };
    expect(noTalkReason(boss, def('goblin'))).toBe('boss');
  });

  it('a group is talkable only when every member is, none has fought the hero, and none was talked to', () => {
    const g = [mk('goblin_warrior', 10), mk('goblin_warrior', 10)].map((creature) => ({ creature, def: def('goblin') }));
    expect(groupTalkable(g, () => false)).toBe(true);
    expect(groupTalkable(g, (c) => c === g[0]?.creature)).toBe(false);
    (g[1] as { creature: Creature }).creature.resources[TALKED_FLAG] = { name: 't', current: 0, max: 0, refresh: 'longRest' };
    expect(groupTalkable(g, () => false)).toBe(false);
    expect(groupTalkable([], () => false)).toBe(false);
  });

  it('odds fall as the ask gets harder; a plain check has no automatic hit', () => {
    const pc = warlock();
    const g = [mk('goblin_warrior', 10)];
    const p = (['ignore', 'leave', 'attack'] as const).map((a) => askChance(pc, g, a, 0));
    expect(p[0]).toBeGreaterThanOrEqual(p[1] as number);
    expect(p[1]).toBeGreaterThanOrEqual(p[2] as number);
    expect(askChance(pc, g, 'ignore', 1)).toBeLessThanOrEqual(p[0] as number);
    expect(checkChance(0, 25)).toBe(0);
    expect(checkChance(10, 5)).toBe(1);
    expect(checkChance(0, 11)).toBeCloseTo(0.5);
  });

  it('a failed ask is answered by an Investigation check against the spell save DC', () => {
    const pc = warlock();
    const g = [mk('goblin_warrior', 14)]; // +2
    const dc = disguiseSaveDc(pc);
    const fail = rollTalk(stub(1, dc - 2), pc, g, 'ignore', 0);
    expect(fail.success).toBe(false);
    expect(fail.seen).toMatchObject({ found: true, dc });
    const safe = rollTalk(stub(1, dc - 3), pc, g, 'ignore', 0);
    expect(safe.seen?.found).toBe(false);
    expect(rollTalk(stub(20), pc, g, 'ignore', 0).seen).toBeUndefined();
  });

  it('one more try only: the bot stops after two failures, and when found out', () => {
    const pc = warlock();
    const g = [mk('goblin_warrior', 10)];
    const t = botTalk(stub(1, 1, 1, 1), pc, g, true);
    expect(t.rolls.length).toBeLessThanOrEqual(2);
    expect(['fight', 'found']).toContain(t.outcome);
  });

  it('the bot declines when the odds are hopeless', () => {
    const pc = warlock();
    expect(botAsk(pc, [mk('goblin_warrior', 30)], true, 1)).toBeNull();
  });

  it('nearest group and noise range (8 cells)', () => {
    expect(DISGUISE_TUNING.noiseCells).toBe(8);
    expect(nearestOtherGroup({ x: 0, y: 0 }, [{ key: 'far', centre: { x: 9, y: 9 } }, { key: 'near', centre: { x: 2, y: 3 } }])).toBe('near');
    expect(nearestOtherGroup({ x: 0, y: 0 }, [])).toBeNull();
    expect(wakesFor({ x: 0, y: 0 }, { x: DISGUISE_TUNING.noiseCells, y: 0 })).toBe(true);
    expect(wakesFor({ x: 0, y: 0 }, { x: DISGUISE_TUNING.noiseCells + 1, y: 0 })).toBe(false);
  });
});
