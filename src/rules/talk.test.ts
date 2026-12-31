import { describe, expect, it } from 'vitest';
import type { Rng } from '../core/rng';
import type { CharacterBuild, Creature, PlayerCharacter, Skill } from '../core/types';
import { clericBuild, heroBuild, rangerBuild, warlockBuild } from '../balance/builds';
import { FAMILY_TALK, VERMIN } from '../data/talk';
import { MONSTERS } from '../data/monsters';
import { applyLevelUp, createCharacter, instantiateMonster, suggestedLevelChoices } from './index';
import { groupTalkable } from './disguise';
import { OPEN_FLAG, TALK_GATE, botTalk, familyOfGroup, markOpenGroup, moodOf, payFor, rollOption, talkBonus, talkPlan, type TalkSituation } from './talk';
import { flagPool } from './util';

const mk = (id: string, n = 0, open = true): Creature => {
  const c = instantiateMonster(MONSTERS.find((m) => m.id === id)!, `${id}_${n}`, { x: 3, y: 3 });
  if (open) c.resources[OPEN_FLAG] = flagPool('open');
  return c;
};
/** A hero with these skills and scores, set after the levels (the rules would not let a build start so). A Sage's own skills play no part here. */
const hero = (build: CharacterBuild, level: number, skills?: Skill[], ab: Partial<PlayerCharacter['build']['baseAbilities']> = {}): PlayerCharacter => {
  let pc = createCharacter(build);
  while (pc.level < level) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  return { ...pc, gold: 1000, build: { ...pc.build, backgroundId: 'sage', skills: skills ?? pc.build.skills, baseAbilities: { ...pc.build.baseAbilities, ...ab } } };
};
const sit = (o: Partial<TalkSituation> = {}): TalkSituation => ({ seed: 1, depth: 5, fails: 0, haveTarget: true, canJoin: true, ...o });
const stub = (...rolls: number[]): Rng => ({ die: () => rolls.shift() ?? 10, fork: () => stub(...rolls) }) as unknown as Rng;
/** A floor seed that gives this group the mood. */
const seedFor = (mood: string, g: Creature[]): number => [...Array(99).keys()].find((s) => moodOf(s, g) === mood)!;

describe('plain talk', () => {
  it('needs a willing group and training', () => {
    const g = [mk('bandit'), mk('bandit', 1)];
    const asks = (pc: PlayerCharacter, group = g) => talkPlan(pc, group, sit())?.options.map((o) => o.ask) ?? null;
    const pc = hero(heroBuild('a'), 5, ['persuasion'], { cha: 18 });
    expect(asks(pc)).toEqual(['ignore', 'leave']);
    expect(asks(pc, [mk('bandit', 0, false)])).toBeNull();
    expect(asks({ ...pc, build: { ...pc.build, skills: ['athletics'] } })).toBeNull();
  });

  it('the asks open at +5, +7 and +9', () => {
    const pc = hero(heroBuild('a'), 1, ['persuasion'], { cha: 16 });
    expect(TALK_GATE).toEqual({ ignore: 5, leave: 7, join: 9 });
    const seen = new Set<number>();
    for (let level = 1; level <= 20; level++) {
      const at = { ...pc, level };
      const b = talkBonus(at, 'persuasion') as number;
      seen.add(b);
      const n = (b >= 5 ? 1 : 0) + (b >= 7 ? 1 : 0) + (b >= 9 ? 1 : 0);
      expect(talkPlan(at, [mk('bandit')], sit())?.options.length ?? 0, `level ${level}, +${b}`).toBe(n);
    }
    expect(seen.has(9)).toBe(true);
  });

  it('every family has its own words, and its favourite skill is likelier', () => {
    expect((['bandit', 'goblin_warrior', 'ogre', 'imp', 'wight', 'young_green_dragon', 'harpy'] as const).map((id) => familyOfGroup([mk(id)]))).toEqual(['people', 'warband', 'giant', 'fiend', 'undead', 'dragon', 'other']);
    const pc = hero(heroBuild('a'), 9, ['persuasion', 'intimidation'], { cha: 16 });
    expect(talkPlan(pc, [mk('bandit')], sit())?.options[0]).toMatchObject({ label: FAMILY_TALK.people.persuade.ignore, skill: 'Persuasion' });
    expect(talkPlan(pc, [mk('goblin_warrior')], sit())?.options[0]?.skill).toBe('Intimidation');
  });

  it('a price is paid only when it works, and not offered to a hero who cannot pay', () => {
    const pc = hero(heroBuild('a'), 9, ['persuasion'], { cha: 16 });
    const pay = talkPlan(pc, [mk('bandit')], sit())!.options[0]!;
    expect(pay.price?.gold).toBe(15);
    expect(pay.hint).toContain('15 gold');
    expect(payFor(pc, pay, false).gold).toBe(1000);
    expect(payFor(pc, pay, true).gold).toBe(985);
    const blood = talkPlan(pc, [mk('imp')], sit())!.options[0]!;
    expect(payFor(pc, blood, true).hp).toBe(pc.hp - blood.price!.hp!);
    const poor = talkPlan({ ...pc, gold: 0 }, [mk('bandit')], sit());
    expect(poor?.options.some((o) => o.price)).not.toBe(true);
  });

  it('one try; a miss by 5 and they strike first', () => {
    const pc = hero(heroBuild('a'), 9, ['persuasion'], { cha: 16 });
    const g = [mk('bandit')];
    const plan = talkPlan(pc, g, sit())!;
    const o = plan.options[0]!;
    expect(rollOption(stub(o.dc - o.bonus), pc, g, plan, o).success).toBe(true);
    expect(rollOption(stub(o.dc - o.bonus - 4), pc, g, plan, o)).toMatchObject({ success: false, angered: false });
    expect(rollOption(stub(o.dc - o.bonus - 5), pc, g, plan, o)).toMatchObject({ success: false, angered: true });
    expect(talkPlan(pc, g, sit({ fails: 1 }))).toBeNull();
  });

  it('one willing group a floor: never a boss, beasts or the mindless', () => {
    for (let seed = 0; seed < 12; seed++) {
      const list = ['bandit', 'wolf', 'skeleton', 'goblin_warrior'].map((id, roomId) => ({ roomId, creature: mk(id, 0, false) }));
      const ids = markOpenGroup(list, seed);
      expect(['bandit_0', 'goblin_warrior_0']).toContain(ids[0]);
      expect(ids).toHaveLength(1);
      expect(markOpenGroup([{ roomId: 0, creature: mk('bandit', 0, false) }], seed, 'bandit_0')).toEqual([]);
    }
  });
});

describe('the disguise', () => {
  it('works on any group that speaks, with no training or willing group, two tries and an ask of its own; never on beasts', () => {
    const pc = hero(warlockBuild('a'), 5, []);
    const g = [mk('goblin_warrior', 0, false)];
    expect(talkPlan(pc, g, sit())).toMatchObject({ mode: 'disguise', tries: 2 });
    expect(talkPlan(pc, g, sit())?.options.map((o) => o.ask)).toEqual(['ignore', 'leave', 'join', 'attack']);
    expect(talkPlan(pc, g, sit({ haveTarget: false, canJoin: false }))?.options.map((o) => o.ask)).toEqual(['ignore', 'leave']);
    expect(talkPlan(pc, g, sit({ fails: 1 }))?.options[0]?.dc).toBe(20);
    expect(talkPlan(pc, g, sit({ fails: 2 }))).toBeNull();
    expect(talkPlan(pc, [mk('wolf')], sit())).toBeNull();
    expect(botTalk(stub(1, 1, 1, 1), pc, g, sit()).tries).toBeLessThanOrEqual(2);
  });

  it('hounds and other brutes hold no conversation, whatever their Intelligence; they are handled like beasts', () => {
    const pc = hero(rangerBuild('a'), 5, []);
    for (const id of ['hell_hound', 'worg', 'winter_wolf', 'owlbear']) {
      expect(groupTalkable([mk('goblin_warrior'), mk(id)].map((creature) => ({ creature, def: MONSTERS.find((d) => d.id === creature.defId) })), () => false), id).toBe(false);
      expect(talkPlan(pc, [mk(id)], sit())?.mode, id).toBe('beast');
    }
  });
});

describe('beasts', () => {
  const wolves = [mk('wolf', 0, false), mk('wolf', 1, false)];
  it('the mood says which one thing works; rats and other vermin are only fought', () => {
    const ranger = hero(rangerBuild('a'), 3, ['animalHandling']);
    const first = (mood: string) => talkPlan(ranger, wolves, sit({ seed: seedFor(mood, wolves) }))!.options[0]!;
    expect(first('hungry')).toMatchObject({ label: 'Throw food', ask: 'ignore', price: { gold: 8 } });
    expect(first('wary')).toMatchObject({ label: 'Back away slowly', ask: 'ignore' });
    expect(first('nervous')).toMatchObject({ label: 'Drive off', ask: 'leave' });
    for (const id of VERMIN) expect(talkPlan(ranger, [mk(id)], sit()), id).toBeNull();
  });

  it('others need training and +5; a Ranger does not, and has a second try', () => {
    const cl = (skills: Skill[]) => talkPlan(hero(clericBuild('a'), 5, skills), wolves, sit());
    expect(cl([])).toBeNull();
    expect(cl(['animalHandling'])?.tries).toBe(1);
    expect(talkPlan(hero(heroBuild('a'), 1, ['animalHandling'], { wis: 10 }), wolves, sit())).toBeNull();
    const r = talkPlan(hero(rangerBuild('a'), 1, []), wolves, sit());
    expect(r?.tries).toBe(2);
  });

  it('winning one over takes +9, or Animal Friendship and a slot', () => {
    const r = hero(rangerBuild('a'), 13, ['animalHandling'], { wis: 18 });
    const plan = talkPlan(r, wolves, sit())!;
    expect(plan.options.map((o) => o.id)).toContain('join');
    const f = plan.options.find((o) => o.id === 'friendship');
    if (f) {
      const paid = payFor(r, f, false);
      expect(paid.resources[`slot${f.price!.slot}`]!.current).toBe(r.resources[`slot${f.price!.slot}`]!.current - 1);
    }
    expect(talkPlan(r, wolves, sit({ canJoin: false }))?.options.every((o) => o.ask !== 'join')).toBe(true);
  });
});
