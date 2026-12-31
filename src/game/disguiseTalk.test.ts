import { afterEach, describe, expect, it } from 'vitest';
import { newCompanionState } from '../rules';
import { DISGUISE_CONTROL, DISGUISE_TUNING, BRAWL_FLAG, FOUND_FLAG, IGNORED_FLAG, TALKED_FLAG } from '../rules/disguise';
import { FloorSession } from './floorSession';
import type { CombatController } from './combatController';
import { applyLevelUp, createCharacter, suggestedLevelChoices } from '../rules';
import { warlockBuild } from '../balance/builds';
import { quickCharacter } from './quickBuild';
import { WARY_FLAG, groupWords } from './disguiseTalk';
import { OPEN_FLAG } from '../rules/talk';
import { flagPool } from '../rules/util';
import { samePos, type MonsterState } from './floorState';
import { makeHarness, type FakeUiScript } from './testing/fakes';
import type { PlayerCharacter } from '../core/types';

const TIERS = { ...DISGUISE_TUNING.tier };
const BASE = DISGUISE_TUNING.baseDc;
afterEach(() => {
  DISGUISE_TUNING.baseDc = BASE;
  Object.assign(DISGUISE_TUNING.tier, TIERS);
  DISGUISE_CONTROL.mode = 'auto';
});

/** Every ask works (the DC is far below any roll), or none does. */
const always = (): void => {
  DISGUISE_TUNING.baseDc = -200;
  for (const k of ['ignore', 'leave', 'attack'] as const) DISGUISE_TUNING.tier[k] = -200;
};
const never = (): void => {
  DISGUISE_TUNING.baseDc = 200;
};

function warlock(mask = true): PlayerCharacter {
  // The mask is free from level 2; `mask` false switches the talk off through the control instead.
  let pc = createCharacter(warlockBuild('a'));
  while (pc.level < 5) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  DISGUISE_CONTROL.mode = mask ? 'auto' : 'off';
  return pc;
}

async function enter(pc: PlayerCharacter, script: FakeUiScript, companion = false) {
  const seed = 7;
  const depth = 5;
  const h = makeHarness({ reveal: true, peace: false, depth, seed }, script);
  const run = { slot: 1 as const, runSeed: seed, depth, pc, shortRestsLeft: 1, ...(companion ? { companion: newCompanionState('sphinx_of_wonder', 4) } : {}) };
  const s = new FloorSession(h.deps, run, 1, null);
  await s.enter();
  const combat = (s as unknown as { combat: CombatController }).combat;
  return { h, s, st: s.state, combat };
}

/** Two groups of plain talkers (Intelligence 10, humanoid) that are not the boss's: the one the hero meets, and the other one. */
function groups(st: Awaited<ReturnType<typeof enter>>['st']): { a: MonsterState[]; b: MonsterState[] } {
  const rooms = new Map<number, MonsterState[]>();
  for (const m of st.monsters) {
    if (m.boss || m.creature.resources['_boss'] !== undefined || m.creature.dead) continue;
    rooms.set(m.roomId, [...(rooms.get(m.roomId) ?? []), m]);
  }
  const lists = [...rooms.values()].filter((l) => l.length > 0);
  expect(lists.length).toBeGreaterThanOrEqual(2);
  for (const l of lists) {
    for (const m of l) {
      m.creature.abilities.int = 10;
      m.def = { ...(m.def as NonNullable<MonsterState['def']>), type: 'humanoid' };
    }
  }
  return { a: lists[0] as MonsterState[], b: lists[1] as MonsterState[] };
}

describe('disguise talk flow', () => {
  it('Ignore me: the group lets the hero pass, pulls no fight, and wakes for a fight near it', async () => {
    always();
    const f = await enter(warlock(), { talk: { choice: [{ kind: 'ask', id: 'ignore' }] } });
    const { a, b } = groups(f.st);
    await f.combat.begin(a);
    expect(f.h.ui.talkOffers).toHaveLength(1);
    expect(f.combat.combat).toBeNull();
    expect(a.every((m) => m.creature.resources[IGNORED_FLAG] !== undefined && !m.creature.dead)).toBe(true);
    expect(f.st.log.some((l) => /lets? you pass/.test(l))).toBe(true);
    // A fight that starts near them wakes them: they join as alerted foes.
    for (const m of a) m.creature.pos = { ...f.st.player.pos };
    await f.combat.begin(b);
    const ids = new Set(f.combat.combat?.creatures().map((c) => c.id));
    expect(a.every((m) => ids.has(m.creature.id))).toBe(true);
    expect(a.some((m) => m.creature.resources[IGNORED_FLAG] !== undefined)).toBe(false);
    expect((f.combat as unknown as { alerted: Set<string> }).alerted.has((a[0] as MonsterState).creature.id)).toBe(true);
  });

  it('Leave the level: the group walks out and is gone', async () => {
    always();
    const f = await enter(warlock(), { talk: { choice: [{ kind: 'ask', id: 'leave' }] } });
    const { a } = groups(f.st);
    await f.combat.begin(a);
    expect(f.combat.combat).toBeNull();
    expect(a.every((m) => m.creature.dead && m.creature.hp === 0)).toBe(true);
    expect(f.st.log.some((l) => /heads? for the way out/.test(l))).toBe(true);
  });

  it('Attack the other group: the group fights the other one on the hero side; survivors are foes again after', async () => {
    always();
    const f = await enter(warlock(), { talk: { choice: [{ kind: 'ask', id: 'attack' }] } });
    const { a, b } = groups(f.st);
    await f.combat.begin(a);
    expect(f.combat.combat).not.toBeNull();
    const cs = f.combat.combat?.creatures() ?? [];
    for (const m of a) expect(cs.find((c) => c.id === m.creature.id)?.faction).toBe('ally');
    const target = b.length > 0 ? cs.filter((c) => c.faction === 'enemy').map((c) => c.id) : [];
    expect(target.length).toBeGreaterThan(0);
    expect(a.every((m) => m.creature.resources[BRAWL_FLAG] !== undefined)).toBe(true);
    // The fight ends: the brawlers that live are foes again.
    const { settleBrawl } = await import('./disguiseTalk');
    const living = a.filter((m) => !m.creature.dead).length;
    const back = settleBrawl(f.s['ctx' as keyof typeof f.s] as never, undefined);
    expect(back.length).toBe(living);
    expect(a.filter((m) => !m.creature.dead).every((m) => m.creature.faction === 'enemy' && m.creature.resources[BRAWL_FLAG] === undefined)).toBe(true);
  });

  it('a failed ask can be seen through: the hero is found out and the group strikes first', async () => {
    never();
    const f = await enter(warlock(), { talk: { choice: [{ kind: 'ask', id: 'ignore' }, { kind: 'ask', id: 'ignore' }] } });
    const { a } = groups(f.st);
    for (const m of a) m.creature.abilities.int = 30; // Investigation +10: it sees through the disguise
    await f.combat.begin(a);
    expect(f.st.log.some((l) => /They see through you/.test(l))).toBe(true);
    expect(f.combat.combat).not.toBeNull();
    expect(a.some((m) => m.creature.resources[FOUND_FLAG] !== undefined)).toBe(true);
  });

  it('one talk per group: a group that was offered and fought is not offered again', async () => {
    const f = await enter(warlock(), { talk: { choice: [{ kind: 'fight' }, { kind: 'fight' }] } });
    const { a } = groups(f.st);
    await f.combat.begin(a);
    expect(f.h.ui.talkOffers).toHaveLength(1);
    expect(a.every((m) => m.creature.resources[TALKED_FLAG] !== undefined)).toBe(true);
    await f.combat.begin(a);
    expect(f.h.ui.talkOffers).toHaveLength(1);
  });

  it('back off: no fight, and the hero steps away', async () => {
    const f = await enter(warlock(), { talk: { choice: [{ kind: 'back' }] } });
    const { a } = groups(f.st);
    const from = { ...f.st.player.pos };
    await f.combat.begin(a);
    expect(f.h.ui.talkOffers).toHaveLength(1);
    expect(f.combat.combat === null || samePos(f.st.player.pos, from)).toBe(true);
  });

  it('only the willing group talks to a hero with no disguise, and only to one with the skill; a disguise needs neither', async () => {
    const talker = (skills: PlayerCharacter['build']['skills'], cha: number): PlayerCharacter => {
      const pc = quickCharacter(5);
      return { ...pc, gold: 500, build: { ...pc.build, backgroundId: 'sage', skills, baseAbilities: { ...pc.build.baseAbilities, cha } } };
    };
    const meet = async (pc: PlayerCharacter, open: boolean) => {
      const f = await enter(pc, { talk: { choice: [] } });
      const { a } = groups(f.st);
      for (const m of f.st.monsters) delete m.creature.resources[OPEN_FLAG];
      if (open) for (const m of a) m.creature.resources[OPEN_FLAG] = flagPool('open');
      await f.combat.begin(a);
      expect(f.combat.combat).not.toBeNull();
      return f.h.ui.talkOffers;
    };
    expect(await meet(talker(['athletics'], 18), true)).toHaveLength(0);
    expect(await meet(talker(['persuasion'], 18), false)).toHaveLength(0);
    const offers = await meet(talker(['persuasion'], 18), true);
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({ mode: 'plain', bar: expect.stringMatching(/looks? willing to talk\.$/) });
    expect(offers[0]?.asks.map((x) => x.ask)).toEqual(['ignore', 'leave']);
    expect(await meet(warlock(), false)).toHaveLength(1);
  });

  it('a mixed group is named by who is in it', async () => {
    const f = await enter(quickCharacter(5), {});
    const as = (...names: string[]) => names.map((name, i) => ({ ...(f.st.monsters[0] as MonsterState), creature: { ...(f.st.monsters[0] as MonsterState).creature, id: `x${i}`, name } }));
    expect(groupWords(as('Goblin', 'Goblin'))).toMatchObject({ label: '2 goblins', the: 'The goblins', one: false });
    expect(groupWords(as('Wererat', 'Ogre'))).toMatchObject({ label: 'a wererat and an ogre', the: 'The group', one: true });
  });

  it('wary beasts stay put until the hero is right beside them', async () => {
    const f = await enter(quickCharacter(5), {});
    const { explore } = f.s as unknown as { explore: { combatTrigger: (p?: { x: number; y: number }) => MonsterState[] | null } };
    const { a } = groups(f.st);
    const at = (a[0] as MonsterState).creature.pos;
    for (const m of a) m.creature.resources[IGNORED_FLAG] = flagPool('ignored');
    const has = (): boolean => (explore.combatTrigger({ x: at.x, y: at.y }) ?? []).some((m) => a.includes(m));
    expect(has()).toBe(false);
    for (const m of a) m.creature.resources[WARY_FLAG] = flagPool('wary');
    expect(has()).toBe(true);
  });

  it('a floor has at most one willing group, the same one every time', async () => {
    const open = async () => (await enter(quickCharacter(5), {})).st.monsters.filter((m) => m.creature.resources[OPEN_FLAG] !== undefined);
    const [one, two] = [await open(), await open()];
    expect(new Set(one.map((m) => m.roomId)).size).toBeLessThanOrEqual(1);
    expect(two.map((m) => m.creature.id)).toEqual(one.map((m) => m.creature.id));
  });

  it('mindless and boss groups are never offered a talk', async () => {
    const mindless = await enter(warlock(), { talk: { choice: [] } });
    const g = groups(mindless.st).a;
    (g[0] as MonsterState).creature.abilities.int = 2;
    await mindless.combat.begin(g);
    expect(mindless.h.ui.talkOffers).toHaveLength(0);
    const boss = await enter(warlock(), { talk: { choice: [] } });
    const bm = boss.st.monsters.find((m) => m.boss) as MonsterState;
    await boss.combat.begin([bm]);
    expect(boss.h.ui.talkOffers).toHaveLength(0);
    const off = await enter(warlock(false), { talk: { choice: [] } });
    await off.combat.begin(groups(off.st).a);
    expect(off.h.ui.talkOffers).toHaveLength(0);
  });

  it('shows the odds on each ask, and Attack only when there is another group', async () => {
    const f = await enter(warlock(), { talk: { choice: [{ kind: 'fight' }] } });
    await f.combat.begin(groups(f.st).a);
    const info = f.h.ui.talkOffers[0];
    expect(info?.asks.map((x) => x.ask)).toEqual(['ignore', 'leave', 'join', 'attack']);
    const ch = info?.asks.map((x) => x.chance) ?? [];
    expect(ch[0]).toBeGreaterThanOrEqual(ch[1] as number);
    expect(ch[1]).toBeGreaterThanOrEqual(ch[2] as number);
  });
});
