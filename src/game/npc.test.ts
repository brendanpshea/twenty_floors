import { describe, expect, it } from 'vitest';
import { CHARACTERS, LANDLORD, type CharacterDef } from '../data/characters';
import { MONSTERS } from '../data/monsters';
import { THEMES } from '../core/themes';
import type { PlayerCharacter, StoryProgress, ThemeId } from '../core/types';
import { applyLevelUp, createCharacter, suggestedLevelChoices } from '../rules';
import { rangerBuild } from '../balance/builds';
import { characterFor, dueFloors, rememberMeeting, validStory } from '../rules/characters';
import { pluralName } from '../rules/foeWords';
import { isParleyAlly } from '../rules/parley';
import { floodReach } from '../gen/nav';
import type { CombatController } from './combatController';
import type { Explore } from './explore';
import { ASKED_KEY } from './deps';
import { FloorSession } from './floorSession';
import { floorMapModel } from './floorMap';
import { NPC_ENTITY, npcStory, questGoal, settleQuest } from './npc';
import { QUEST_CAGE_ID, QUEST_CHEST_ID, type NpcState } from './npcPlan';
import { parseSave, runFromSave, writeSave } from './save';
import { makeHarness, type FakeUiScript } from './testing/fakes';

function hero(level = 5): PlayerCharacter {
  let pc = createCharacter(rangerBuild('a'));
  while (pc.level < level) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  return pc;
}

async function enter(meeting: number, script: string[] = [], o: { seed?: number; depth?: number; story?: StoryProgress; theme?: ThemeId; ui?: FakeUiScript; gold?: number } = {}) {
  const seed = o.seed ?? 11;
  const depth = o.depth ?? 4;
  const h = makeHarness({ reveal: true, depth, seed, npc: { id: 'philon', meeting }, ...(o.theme ? { theme: o.theme } : {}) }, { npc: script, ...o.ui });
  const pc = hero();
  pc.gold = o.gold ?? 5000;
  const run = { slot: 1 as const, runSeed: seed, depth, pc, shortRestsLeft: 1, ...(o.story ? { story: o.story } : {}) };
  const s = new FloorSession(h.deps, run, 1, null);
  await s.enter();
  const inner = s as unknown as { combat: CombatController; explore: Explore; ctx: Parameters<typeof settleQuest>[0] };
  const st = s.state;
  /** Stand next to the character and talk. */
  const talk = async (...ids: string[]): Promise<string[]> => {
    const n = st.npc as NpcState;
    const from = h.ui.npcCards.length;
    (h.ui.script.npc as string[]).push(...ids);
    st.player.pos = inner.explore.approachCell(n.pos)?.cell ?? n.pos;
    await inner.explore.talk();
    return h.ui.npcCards.slice(from).map((c) => c.line);
  };
  return { h, s, st, run, talk, npc: st.npc as NpcState, ...inner, ctx: inner.ctx };
}

/** Every line a character can say, with the longest words this game could put in it. */
function linesOf(d: CharacterDef): string[] {
  const out = [d.who, d.again];
  for (const m of d.meetings) {
    out.push(m.greeting, ...Object.values(m.floor), ...m.story.map((s) => s.a), ...Object.values(m.before ?? {}).map((s) => s.a), ...m.chats.map((c) => c.a));
    const { ask, askCarried, accept, notYet, refused, done, already } = m.quest;
    out.push(...[ask, askCarried, accept, notYet, refused, done, already].filter((x): x is string => x !== undefined));
  }
  return out;
}

describe('the lines', () => {
  const all = [...CHARACTERS.flatMap(linesOf), LANDLORD.greeting, LANDLORD.paid, LANDLORD.promise, LANDLORD.stairs, LANDLORD.settled, LANDLORD.never];

  it('stay near 30 words', () => {
    for (const l of all) expect(l.split(/\s+/).length, l).toBeLessThanOrEqual(34);
  });

  it('name no kind of monster outright: those come from the floor', () => {
    const kinds = new Set(MONSTERS.flatMap((m) => [m.name.toLowerCase(), pluralName(m.name), ...m.name.toLowerCase().split(' ')]));
    for (const w of ['giant', 'guard', 'guards', 'mage', 'of', 'the', 'boss', 'adult', 'young', 'fire', 'stone', 'ice', 'water', 'earth', 'air', 'lord', 'king', 'swarm', 'tough', 'flying', 'black', 'white', 'green', 'red', 'lore', 'dire', 'brown', 'ghost', 'ghosts', 'night', 'sea', 'sword', 'cloud', 'bone']) kinds.delete(w);
    for (const k of ['rats', 'ogres', 'goblins', 'spiders', 'trolls', 'wolves', 'skeletons', 'zombies']) kinds.add(k);
    for (const l of all) for (const w of l.replace(/\{\w+\}/g, '').toLowerCase().match(/[a-z'-]+/g) ?? []) expect(kinds.has(w), `"${w}" in: ${l}`).toBe(false);
  });

  it('plurals', () => {
    expect(['Goblin Warrior', 'Dire Wolf', 'Swarm of Bats', 'Harpy', 'Lich', 'Vampire Spawn', 'Violet Fungus'].map(pluralName)).toEqual(['goblin warriors', 'dire wolves', 'swarms of bats', 'harpies', 'liches', 'vampire spawn', 'violet fungi']);
  });
});

describe('who turns up', () => {
  const plan = (depth: number, parley = false) => ({ depth, theme: 'crypt' as const, ...(parley ? { parley: true as const } : {}) });
  it('three meetings a run, on drawn floors, never on a parley floor', () => {
    for (let seed = 1; seed < 60; seed++) {
      let story: StoryProgress | undefined;
      const met: number[] = [];
      for (let d = 1; d <= 20; d++) {
        const parley = d % 4 === 0;
        const who = characterFor(seed, plan(d, parley) as Parameters<typeof characterFor>[1], story);
        if (!who) continue;
        expect(parley).toBe(false);
        met.push(who.meeting);
        story = rememberMeeting(story, who.def.id, true, 'done');
      }
      expect(met).toEqual([1, 2, 3]);
      expect(dueFloors(seed, CHARACTERS[0] as CharacterDef)).toEqual(dueFloors(seed, CHARACTERS[0] as CharacterDef));
    }
  });

  it('a character walked past turns up again as if for the first time', () => {
    const [a] = dueFloors(5, CHARACTERS[0] as CharacterDef) as [number];
    const story = rememberMeeting(undefined, 'philon', false, 'none');
    expect(characterFor(5, plan(a) as never, story)).toBeNull();
    expect(characterFor(5, plan(12) as never, story)?.meeting).toBe(1);
  });

  it('the story is saved with the run, and a damaged one is dropped', () => {
    const h = makeHarness();
    const story = rememberMeeting(undefined, 'philon', true, 'refused');
    writeSave(h.deps.storage, { slot: 1, runSeed: 3, depth: 4, pc: hero(), shortRestsLeft: 1, story });
    const raw = h.deps.storage.get('twenty-floors.save.1');
    const save = parseSave(raw);
    expect(save && runFromSave(save, 1).story).toEqual(story);
    expect(validStory({ philon: { met: 'x', shown: 1, ends: [] } })).toBeUndefined();
  });
});

describe('the floor plan', () => {
  it('on every theme and many seeds: a place to stand, a quest that can be reached, nothing cut off, and no gaps in the words', async () => {
    const themes = (Object.keys(THEMES) as ThemeId[]).filter((t) => t !== 'lair');
    let placed = 0;
    let tried = 0;
    const kinds = new Set<string>();
    for (const theme of themes) {
      for (let k = 0; k < 6; k++) {
        const meeting = (k % 3) + 1;
        const f = await enter(meeting, [], { seed: 100 + k * 7, depth: [3, 9, 15][k % 3] as number, theme });
        tried++;
        if (!f.npc) continue;
        placed++;
        const { st, npc } = f;
        const q = npc.quest;
        kinds.add(`${q.kind}:${q.targetId === QUEST_CHEST_ID ? 'chest' : q.targetId === QUEST_CAGE_ID ? 'cage' : 'foe'}`);
        expect(st.monsters.some((m) => m.roomId === npc.roomId)).toBe(false);
        // With everybody out of the way (a foe in a doorway is a fight, not a wall).
        const stood = st.monsters;
        st.monsters = [];
        expect(f.explore.approachCell(npc.pos), `${theme} ${k}`).not.toBeNull();
        expect(f.explore.approachCell(q.pos), `${theme} ${k} quest`).not.toBeNull();
        st.monsters = stood;
        const reach = floodReach(st.plan, st.plan.entrance);
        expect(reach[q.pos.y * st.plan.width + q.pos.x]).toBeTruthy();
        const lines = await f.talk('floor', 'help', 'yes', 'help');
        for (const l of lines) expect(l).not.toMatch(/[{}]|undefined|\s,|\sthe the\s|\s{2}/i);
        expect(questGoal(st)?.met).toBe(false);
        expect(floorMapModel(st).marks.some((m) => m.kind === 'quest')).toBe(true);
        expect(f.h.renderer.errors).toEqual([]);
      }
    }
    expect(placed / tried).toBeGreaterThan(0.85);
    expect(kinds).toEqual(new Set(['kill:foe', 'rescue:cage', 'fetch:foe', 'fetch:chest']));
  }, 60000);

  it('speaks of the creatures that are really there', async () => {
    const f = await enter(2);
    const names = f.st.monsters.filter((m) => m.roomId === f.npc.quest.roomId).map((m) => m.def?.name.toLowerCase() ?? '');
    const lines = await f.talk('help');
    const said = lines[1] ?? '';
    expect(names.some((n) => said.includes(n) || said.includes(pluralName(n)))).toBe(true);
  });
});

describe('the first meeting: the landlord', () => {
  it('kill him, tell Philon, and he comes along until the stairs', async () => {
    const f = await enter(1);
    await f.talk('who', 'help', 'yes');
    const him = f.st.monsters.find((m) => m.creature.id === f.npc.quest.targetId);
    expect(him?.creature.name).toBe(LANDLORD.name);
    expect(him?.def?.type).toBe('undead');
    (him as NonNullable<typeof him>).creature.hp = 0;
    (him as NonNullable<typeof him>).creature.dead = true;
    settleQuest(f.ctx);
    expect(questGoal(f.st)).toEqual({ text: f.npc.lines.quest.back, met: true });
    const lines = await f.talk('help', 'join');
    expect(lines[1]).toBe(f.npc.lines.quest.done);
    const pal = f.st.monsters.find((m) => m.creature.name === 'Philon');
    expect(pal && isParleyAlly(pal.creature)).toBe(true);
    expect(f.h.renderer.entities.has(NPC_ENTITY)).toBe(false);
    expect(npcStory(f.st, undefined)).toEqual({ philon: { met: 1, shown: 1, ends: ['done'] } });
    expect(f.h.renderer.errors).toEqual([]);
  });

  it('the landlord fell before Philon asked: thanked all the same', async () => {
    const f = await enter(1);
    const him = f.st.monsters.find((m) => m.creature.id === f.npc.quest.targetId) as (typeof f.st.monsters)[number];
    him.creature.hp = 0;
    him.creature.dead = true;
    settleQuest(f.ctx);
    const lines = await f.talk('help');
    expect(lines[1]).toBe(f.npc.lines.quest.already);
  });

  it('paid: the gold goes, his group leaves without a fight, and leaves no bodies', async () => {
    const f = await enter(1, ['pay'], { ui: {} });
    const group = f.st.monsters.filter((m) => m.roomId === f.npc.quest.roomId);
    const gold = f.st.pc.gold;
    await f.combat.begin(group);
    expect(f.combat.combat).toBeNull();
    expect(f.st.pc.gold).toBeLessThan(gold);
    expect(f.npc.quest).toMatchObject({ settled: true, debt: 'closed' });
    f.ctx.reveal();
    for (const m of group) expect(f.st.entityVisible.get(m.creature.id)).toBe(false);
  });

  it('too poor to pay: the option is off, and Fight fights', async () => {
    const f = await enter(1, ['leave'], { gold: 0 });
    await f.combat.begin(f.st.monsters.filter((m) => m.roomId === f.npc.quest.roomId));
    expect(f.h.ui.npcCards[0]?.options.find((o) => o.id === 'pay')?.off).toBeTruthy();
    expect(f.combat.combat).not.toBeNull();
  });

  it('a promise is collected at the stairs: go back, pay more, or fight him and two of his own', async () => {
    const f = await enter(1, ['promise']);
    await f.combat.begin(f.st.monsters.filter((m) => m.roomId === f.npc.quest.roomId));
    expect(f.npc.quest.debt).toBe('owed');
    f.st.stairsOpen = true;
    f.st.player.pos = { ...f.st.plan.exit };
    const stairs = (): Promise<boolean> => (f.explore as unknown as { takeStairs(): Promise<boolean> }).takeStairs();
    f.h.ui.script.npc = ['leave'];
    expect(await stairs()).toBe(false);
    expect(f.npc.quest.debt).toBe('owed');
    f.h.ui.script.npc = ['never'];
    expect(await stairs()).toBe(false);
    expect(f.combat.combat?.creatures().filter((c) => c.id.startsWith('npc_'))).toHaveLength(3);
    expect(f.h.renderer.errors).toEqual([]);
  });
});

describe('the second meeting: the boy', () => {
  it('their key opens the cage once the guards are gone; he goes home; Philon knows of a purse', async () => {
    const f = await enter(2, [], { ui: { cage: { choice: [{ kind: 'do', id: 'key' }, { kind: 'leave' }] } } });
    const guards = f.st.monsters.filter((m) => m.roomId === f.npc.quest.roomId);
    expect(guards.length).toBeGreaterThan(0);
    await f.explore.tryCage(QUEST_CAGE_ID);
    expect(f.h.ui.cageOffers[0]?.options.find((o) => o.id === 'key')?.enabled).toBe(false);
    expect(f.npc.quest.settled).toBe(false);
    for (const m of guards) {
      m.creature.hp = 0;
      m.creature.dead = true;
    }
    f.h.ui.script.cage = { choice: [{ kind: 'do', id: 'key' }] };
    await f.explore.tryCage(QUEST_CAGE_ID);
    expect(f.npc.quest.settled).toBe(true);
    const gold = f.st.pc.gold;
    await f.talk('help');
    expect(f.st.pc.gold).toBeGreaterThan(gold);
    expect(f.h.renderer.errors).toEqual([]);
  });
});

describe('the third meeting: the lamp', () => {
  it('found and handed over: the traps are lit, a gift, and he walks through the wall', async () => {
    let f = await enter(3);
    for (let seed = 12; f.npc?.quest.targetId !== QUEST_CHEST_ID; seed++) f = await enter(3, [], { seed });
    f.st.player.pos = f.explore.approachCell(f.npc.quest.pos)?.cell ?? f.st.player.pos;
    await f.explore.openChest(QUEST_CHEST_ID);
    expect(f.npc.quest.settled).toBe(true);
    const items = f.st.pc.inventory.reduce((a, i) => a + i.quantity, 0);
    await f.talk('help');
    expect(f.st.pc.inventory.reduce((a, i) => a + i.quantity, 0)).toBeGreaterThan(items);
    expect(f.st.traps.every((t) => t.spotted || t.spent)).toBe(true);
    expect(f.npc.gone).toBe(true);
  });

  it('never handed over is a failure; never asked is nothing', async () => {
    const f = await enter(3);
    await f.talk();
    expect(npcStory(f.st, undefined)?.['philon']?.ends).toEqual(['none']);
    await f.talk('help', 'yes');
    f.npc.quest.settled = true;
    expect(npcStory(f.st, undefined)?.['philon']?.ends).toEqual(['failed']);
  });
});

describe('the talk', () => {
  it('Talk a while: a follow-up opens after its question, asked ones are ticked and remembered for later runs', async () => {
    const f = await enter(2);
    const ids = (k: number): string[] => (f.h.ui.npcCards[k]?.options ?? []).map((o) => o.id);
    await f.talk('chat');
    expect(ids(1)).not.toContain('chat:brother');
    const g = await enter(1);
    await g.talk('chat', 'chat:rent');
    expect(g.h.ui.npcCards[2]?.options.find((o) => o.id === 'chat:rent')?.asked).toBe(true);
    const kept = g.h.deps.storage.get(ASKED_KEY) as string;
    f.h.deps.storage.set(ASKED_KEY, kept);
    f.h.ui.npcCards.length = 0;
    await f.talk('chat');
    expect(ids(1)).toContain('chat:brother');
  });

  it('asks about the meeting before, by how it ended', async () => {
    const f = await enter(2, [], { story: rememberMeeting(undefined, 'philon', true, 'failed') });
    await f.talk();
    expect(f.h.ui.npcCards[0]?.options.map((o) => o.label)).toContain('Still in chains?');
  });

  it('no more than five questions, a way to talk on and a way out', async () => {
    for (const m of [1, 2, 3]) {
      const f = await enter(m, [], { story: rememberMeeting(rememberMeeting(undefined, 'philon', true, 'done'), 'philon', true, 'done') });
      await f.talk();
      expect(f.h.ui.npcCards[0]?.options.filter((o) => o.kind !== 'more').length).toBeLessThanOrEqual(5);
    }
  });
});

describe('a reload', () => {
  it('keeps the character, the quest, the ally and the landlord as they were', async () => {
    for (const end of ['active', 'joined'] as const) {
      const f = await enter(1);
      await f.talk('floor', 'help', 'yes');
      if (end === 'joined') {
        const him = f.st.monsters.find((m) => m.creature.id === f.npc.quest.targetId) as (typeof f.st.monsters)[number];
        him.creature.hp = 0;
        him.creature.dead = true;
        settleQuest(f.ctx);
        await f.talk('help', 'join');
      }
      const snap = JSON.parse(JSON.stringify(f.s.snapshot())) as NonNullable<ReturnType<FloorSession['snapshot']>>;
      const h = makeHarness({ reveal: true, depth: 4, seed: 11, npc: { id: 'philon', meeting: 1 } }, { npc: [] });
      const s = new FloorSession(h.deps, { ...f.run }, 1, snap);
      await s.enter();
      expect(s.resumed).toBe(true);
      expect(s.state.npc?.quest).toEqual(f.npc.quest);
      expect(s.state.npc?.gone).toBe(end === 'joined');
      expect(s.state.monsters.some((m) => m.creature.name === LANDLORD.name)).toBe(true);
      expect(s.state.monsters.some((m) => m.creature.name === 'Philon')).toBe(end === 'joined');
      expect(h.renderer.errors).toEqual([]);
    }
  });

  it('a floor saved before there were characters resumes without one', async () => {
    const f = await enter(1);
    const plain = makeHarness({ reveal: true, depth: 4, seed: 11 });
    const run = { ...f.run };
    const a = new FloorSession(plain.deps, run, 1, null);
    await a.enter();
    expect(a.state.npc ?? null).toBeNull();
    const snap = JSON.parse(JSON.stringify(a.snapshot())) as NonNullable<ReturnType<FloorSession['snapshot']>>;
    const h = makeHarness({ reveal: true, depth: 4, seed: 11, npc: { id: 'philon', meeting: 1 } }, { npc: [] });
    const s = new FloorSession(h.deps, run, 1, snap);
    await s.enter();
    expect(s.resumed).toBe(true);
    expect(s.state.npc ?? null).toBeNull();
  });
});
