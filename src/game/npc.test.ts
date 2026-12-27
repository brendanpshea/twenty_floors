import { describe, expect, it } from 'vitest';
import { CHARACTERS, LANDLORD, type CharacterDef } from '../data/characters';
import { MONSTERS } from '../data/monsters';
import { THEMES } from '../core/themes';
import type { PlayerCharacter, StoryProgress, ThemeId } from '../core/types';
import { applyLevelUp, createCharacter, getItem, suggestedLevelChoices } from '../rules';
import { rangerBuild } from '../balance/builds';
import { castOf, characterFor, deedsOf, dueFloors, rememberDeeds, rememberMeeting, validStory, verdictOf } from '../rules/characters';
import { pluralName } from '../rules/foeWords';
import { isParleyAlly } from '../rules/parley';
import { floodReach } from '../gen/nav';
import type { CombatController } from './combatController';
import type { Explore } from './explore';
import { ASKED_KEY } from './deps';
import { FloorSession } from './floorSession';
import { floorMapModel } from './floorMap';
import { curly } from '../ui/npc';
import { NPC_ENTITY, npcStory, questGoal, settleQuest } from './npc';
import { MERCY_FREE, MERCY_SOLD } from './mercy';
import { QUEST_CAGE_ID, QUEST_CHEST_ID, type NpcState } from './npcPlan';
import { parseSave, runFromSave, writeSave } from './save';
import { makeHarness, type FakeUiScript } from './testing/fakes';

function hero(level = 5): PlayerCharacter {
  let pc = createCharacter(rangerBuild('a'));
  while (pc.level < level) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  return pc;
}

async function enter(meeting: number, script: string[] = [], o: { seed?: number; depth?: number; story?: StoryProgress; theme?: ThemeId; ui?: FakeUiScript; gold?: number; id?: string } = {}) {
  const seed = o.seed ?? 11;
  const depth = o.depth ?? 4;
  const h = makeHarness({ reveal: true, depth, seed, npc: { id: o.id ?? 'philon', meeting }, ...(o.theme ? { theme: o.theme } : {}) }, { npc: script, ...o.ui });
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
  const out = [d.who, d.chat, d.more];
  if (d.side) out.push(...[d.side.line, d.side.free, d.side.taken, d.side.sold].filter((x): x is string => x !== undefined));
  if (d.side?.cross) out.push(d.side.cross.warning, d.side.cross.attack, d.side.cross.spared);
  for (const m of d.meetings) {
    out.push(m.greeting, m.again, m.after, ...[m.ready, m.who].filter((x): x is string => x !== undefined), ...Object.values(m.floor), ...m.story.flatMap((s) => [s.a, ...(s.sold ? [s.sold] : []), ...(s.none ? [s.none] : [])]),
      ...(m.audit ? [m.audit.favour, m.audit.against, m.audit.kept, m.audit.due, m.audit.stairs, m.audit.paid, m.audit.fight.attack] : []), ...Object.values(m.before ?? {}).map((s) => s.a), ...m.chats.map((c) => c.a));
    const { ask, askCarried, accept, notYet, refused, done, already, donePaid, peace, keep, farewell, foe } = m.quest;
    const t = foe?.talk;
    out.push(...[ask, askCarried, accept, notYet, refused, done, already, donePaid, peace?.done, keep?.line, keep?.again, farewell, t?.greeting, t?.won, t?.lost, t?.paid].filter((x): x is string => x !== undefined));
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
    for (const w of ['giant', 'guard', 'guards', 'mage', 'of', 'the', 'boss', 'adult', 'young', 'fire', 'stone', 'ice', 'water', 'earth', 'air', 'lord', 'king', 'swarm', 'tough', 'flying', 'black', 'white', 'green', 'red', 'lore', 'dire', 'brown', 'ghost', 'ghosts', 'night', 'sea', 'sword', 'cloud', 'bone', 'horse', 'armor', 'dragon', 'storm', 'chain', 'clay', 'brass']) kinds.delete(w);
    for (const k of ['rats', 'ogres', 'goblins', 'spiders', 'trolls', 'wolves', 'skeletons', 'zombies']) kinds.add(k);
    // All at once, so that one run shows every word to look at.
    const found = all.flatMap((l) => (l.replace(/\{\w+\}/g, '').toLowerCase().match(/[a-z'-]+/g) ?? []).filter((w) => kinds.has(w)).map((w) => `"${w}" in: ${l}`));
    expect(found).toEqual([]);
  });

  it('no greeting is used twice, and every quest says what it pays', () => {
    const hello = CHARACTERS.flatMap((c) => c.meetings.flatMap((m) => [m.greeting, m.again, m.after, ...(m.ready ? [m.ready] : [])]));
    expect(new Set(hello).size).toBe(hello.length);
    for (const c of CHARACTERS) for (const m of c.meetings) if (m.quest.kind !== 'audit') expect([m.quest.pays.length > 5, !!m.ready], c.id).toEqual([true, true]);
  });

  it('quotes face the right way', () => {
    expect(curly("I said, 'Stop that!' It's 'here'.")).toBe('I said, ‘Stop that!’ It’s ‘here’.');
  });

  it('plurals', () => {
    expect(['Goblin Warrior', 'Dire Wolf', 'Swarm of Bats', 'Harpy', 'Lich', 'Vampire Spawn', 'Violet Fungus'].map(pluralName)).toEqual(['goblin warriors', 'dire wolves', 'swarms of bats', 'harpies', 'liches', 'vampire spawn', 'violet fungi']);
  });
});

describe('who turns up', () => {
  const plan = (depth: number, parley = false) => ({ depth, theme: 'crypt' as const, ...(parley ? { parley: true as const } : {}) });
  /** Every meeting of a run whose hero speaks to everybody. */
  const run = (seed: number): { met: Record<string, number[]>; story: StoryProgress | undefined } => {
    let story: StoryProgress | undefined;
    const met: Record<string, number[]> = {};
    for (let d = 1; d <= 20; d++) {
      const parley = d % 4 === 0;
      const who = characterFor(seed, plan(d, parley) as Parameters<typeof characterFor>[1], story);
      if (!who) continue;
      expect(parley).toBe(false);
      (met[who.def.id] ??= []).push(who.meeting);
      story = rememberMeeting(story, who.def.id, true, 'done');
    }
    return { met, story };
  };

  it('two characters a run, three meetings each in order, never on a parley floor; every character has its runs', () => {
    const seen = new Set<string>();
    let whole = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const { met } = run(seed);
      expect(Object.keys(met).sort()).toEqual(castOf(seed).map((c) => c.id).sort());
      expect(Object.keys(met)).toHaveLength(2);
      for (const [id, m] of Object.entries(met)) {
        seen.add(id);
        expect(m).toEqual([1, 2, 3].slice(0, m.length));
        if (m.length === 3) whole++;
      }
    }
    expect(seen).toEqual(new Set(CHARACTERS.map((c) => c.id)));
    expect(whole / 400).toBeGreaterThan(0.97);
  });

  it('a character walked past turns up again as if for the first time; one that was robbed does not', () => {
    const seed = Array.from({ length: 50 }, (_, i) => i + 1).find((k) => castOf(k).some((c) => c.id === 'nasir')) as number;
    const only = (c: ReturnType<typeof characterFor>): string => `${c?.def.id}:${c?.meeting}`;
    const past = rememberMeeting(undefined, 'nasir', false, 'none');
    const others = Object.fromEntries(CHARACTERS.filter((c) => c.id !== 'nasir').map((c) => [c.id, { met: 3, shown: 3, ends: [] }]));
    expect(only(characterFor(seed, plan(12) as never, { ...others, ...past }))).toBe('nasir:1');
    expect(characterFor(seed, plan(12) as never, { ...others, ...rememberMeeting(undefined, 'nasir', true, 'crossed') })).toBeNull();
  });

  it('a run that began with a character keeps it, whoever its seed would draw', () => {
    const seed = Array.from({ length: 50 }, (_, i) => i + 1).find((k) => !castOf(k).some((c) => c.id === 'philon')) as number;
    expect(castOf(seed, rememberMeeting(undefined, 'philon', true, 'done')).map((c) => c.id)).toContain('philon');
  });

  it('the story is saved with the run, and a damaged one is dropped', () => {
    const h = makeHarness();
    const story = rememberMeeting(undefined, 'philon', true, 'refused');
    writeSave(h.deps.storage, { slot: 1, runSeed: 3, depth: 4, pc: hero(), shortRestsLeft: 1, story });
    const raw = h.deps.storage.get('twenty-floors.save.1');
    const save = parseSave(raw);
    expect(save && runFromSave(save, 1).story).toEqual(story);
    const page = rememberDeeds(rememberDeeds(story, { free: 1, sold: 0 }), { free: 0, sold: 1 });
    expect(deedsOf(validStory(JSON.parse(JSON.stringify(page))))).toEqual({ free: 1, sold: 1 });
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
      for (let k = 0; k < 11; k++) {
        const meeting = (k % 3) + 1;
        const f = await enter(meeting, [], { id: CHARACTERS[Math.floor(k / 3)]?.id ?? 'philon', seed: 100 + k * 7, depth: [3, 9, 15][k % 3] as number, theme });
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
  }, 90000);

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
    expect(npcStory(f.st, undefined)?.['philon']?.ends).toEqual(['kept']);
  });
});

/** Fell the quest's foe, wherever it is. */
function fell(f: Awaited<ReturnType<typeof enter>>): void {
  const foe = f.st.monsters.find((m) => m.creature.id === f.npc.quest.targetId) as (typeof f.st.monsters)[number];
  foe.creature.hp = 0;
  foe.creature.dead = true;
  settleQuest(f.ctx);
}
const count = (pc: PlayerCharacter): number => pc.inventory.reduce((a, i) => a + i.quantity, 0);

describe('Nasir', () => {
  it('sells from his table at a price, and each thing once', async () => {
    const f = await enter(2, [], { id: 'nasir', depth: 9 });
    await f.talk('side');
    const wares = (f.h.ui.npcCards.at(-1)?.options ?? []).filter((o) => o.id.startsWith('ware:'));
    expect(wares).toHaveLength(3);
    const gold = f.st.pc.gold;
    const had = count(f.st.pc);
    await f.talk('side', (wares[1] as { id: string }).id);
    expect(f.st.pc.gold).toBeLessThan(gold);
    expect(count(f.st.pc)).toBe(had + 1);
    expect(f.h.ui.npcCards.at(-1)?.options.filter((o) => o.id.startsWith('ware:'))).toHaveLength(2);
    const poor = await enter(2, [], { id: 'nasir', depth: 9, gold: 0 });
    await poor.talk('side');
    expect(poor.h.ui.npcCards.at(-1)?.options.filter((o) => o.id.startsWith('ware:')).every((o) => o.off)).toBe(true);
  });

  it('his book back: one thing from the table, free, and only one', async () => {
    const f = await enter(1, [], { id: 'nasir', gold: 0 });
    f.npc.quest.settled = true;
    await f.talk('help', 'side');
    const free = f.h.ui.npcCards.at(-1)?.options.filter((o) => o.id.startsWith('ware:')) ?? [];
    expect(free.every((o) => !o.off)).toBe(true);
    const had = count(f.st.pc);
    await f.talk('side', (free[0] as { id: string }).id, 'side');
    expect(count(f.st.pc)).toBe(had + 1);
    expect(f.h.ui.npcCards.at(-1)?.options.filter((o) => o.id.startsWith('ware:')).every((o) => o.off)).toBe(true);
  });

  it('Auntie Cudgel is one of the floor\'s own under that name, asks no price, and is worth a magic item', async () => {
    const f = await enter(3, [], { id: 'nasir', depth: 14 });
    const her = f.st.monsters.find((m) => m.creature.id === f.npc.quest.targetId);
    expect(her?.creature.name).toBe('Auntie Cudgel');
    await f.combat.begin(f.st.monsters.filter((m) => m.roomId === f.npc.quest.roomId));
    expect(f.h.ui.npcCards).toHaveLength(0);
    expect(f.combat.combat).not.toBeNull();
    const g = await enter(3, [], { id: 'nasir', depth: 14 });
    fell(g);
    const had = g.st.pc.inventory.map((i) => i.itemId);
    await g.talk('help');
    const got = g.st.pc.inventory.find((i) => !had.includes(i.itemId));
    expect(got && getItem(got.itemId)?.kind).not.toBe('consumable');
    expect(got).toBeDefined();
  });

  it('the cashbox: one plain warning, then gold and a fight with him and two of the floor\'s own; the run sees no more of him', async () => {
    const f = await enter(1, [], { id: 'nasir' });
    const kinds = new Set(f.st.monsters.map((m) => m.creature.defId));
    await f.talk('side', 'taking', 'spare');
    expect(f.npc.crossed).toBe(false);
    const gold = f.st.pc.gold;
    await f.talk('side', 'taking', 'cross');
    expect(f.st.pc.gold).toBeGreaterThan(gold);
    const foes = f.combat.combat?.creatures().filter((c) => c.id.startsWith('npc_')) ?? [];
    expect(foes.map((c) => c.name)).toContain('Nasir');
    expect(foes).toHaveLength(3);
    for (const c of foes.filter((x) => x.name !== 'Nasir')) expect(kinds.has(c.defId)).toBe(true);
    expect(npcStory(f.st, undefined)).toEqual({ nasir: { met: 1, shown: 1, ends: ['crossed'] } });
    expect(f.h.renderer.entities.has(NPC_ENTITY)).toBe(false);
    expect(f.h.renderer.errors).toEqual([]);
  });
});

describe('Vaf', () => {
  it('his last page: the bookmark is a scroll', async () => {
    const f = await enter(1, [], { id: 'vaf' });
    f.npc.quest.settled = true;
    const had = count(f.st.pc);
    await f.talk('help');
    expect(count(f.st.pc)).toBe(had + 1);
    expect(f.st.pc.inventory.some((i) => i.itemId.startsWith('scroll_'))).toBe(true);
  });

  it('Shirin has her own face and words, and her story is a rest', async () => {
    const f = await enter(2, [], { id: 'vaf', depth: 9, ui: { cage: { choice: [{ kind: 'leave' }] } } });
    await f.explore.tryCage(QUEST_CAGE_ID);
    expect(f.h.ui.cageOffers[0]?.face).toBe(f.npc.lines.quest.captive?.face);
    f.npc.quest.settled = true;
    const rests = f.st.shortRestsLeft;
    await f.talk('help');
    expect(f.st.shortRestsLeft).toBe(rests + 1);
  });

  it('the Critic gone, he comes along; a page torn out, he fights', async () => {
    const f = await enter(3, [], { id: 'vaf', depth: 15 });
    fell(f);
    await f.talk('help', 'join');
    const pal = f.st.monsters.find((m) => m.creature.name === 'Vaf');
    expect(pal && isParleyAlly(pal.creature)).toBe(true);
    const g = await enter(1, [], { id: 'vaf' });
    await g.talk('side', 'taking', 'cross');
    expect(g.combat.combat?.creatures().filter((c) => c.name === 'Vaf')).toHaveLength(1);
    expect(g.h.renderer.errors).toEqual([]);
  });
});

describe('coming along, and being robbed', () => {
  it('one that came along says goodbye at the stairs, once', async () => {
    const f = await enter(1);
    await f.talk('help', 'yes');
    fell(f);
    await f.talk('help', 'join');
    f.st.stairsOpen = true;
    f.st.player.pos = { ...f.st.plan.exit };
    for (const c of f.st.chests) c.opened = true;
    void (f.explore as unknown as { takeStairs(): Promise<boolean> }).takeStairs();
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(f.h.ui.npcCards.filter((c) => c.line === f.npc.lines.quest.farewell)).toHaveLength(1);
    expect(f.st.finished).toBeTruthy();
  });

  it("Nasir's helpers are never the kind that holds Pip", async () => {
    for (let seed = 11; seed < 19; seed++) {
      const f = await enter(2, [], { id: 'nasir', depth: 9, seed });
      const theirs = new Set(f.st.monsters.filter((m) => m.roomId === f.npc.quest.roomId).map((m) => m.def?.id));
      await f.talk('side', 'taking', 'cross');
      const help = f.st.monsters.filter((m) => m.creature.id.startsWith('npc_guard_'));
      expect(help.length).toBeGreaterThan(0);
      for (const m of help) expect(theirs.has(m.def?.id)).toBe(false);
    }
  });
});

describe('Dreadful Norman', () => {
  const meet = async (answer: string, o: { gold?: number; seed?: number } = {}) => {
    const f = await enter(1, [], { id: 'quill', ...o });
    await f.talk('help', 'yes');
    (f.h.ui.script.npc as string[]).push(answer);
    await f.combat.begin(f.st.monsters.filter((m) => m.roomId === f.npc.quest.roomId));
    return f;
  };

  it('his fee paid: they all leave, Quill hears of it, and the run remembers he was spared', async () => {
    const f = await meet('fee');
    expect(f.combat.combat).toBeNull();
    expect(f.npc.quest.settled).toBe(true);
    expect((await f.talk('help'))[1]).toBe(f.npc.lines.quest.peace?.done);
    expect(f.h.ui.npcCards.at(-1)?.got).toMatch(/^You get: \d+ gold\.$/);
    const story = npcStory(f.st, undefined) as StoryProgress;
    expect(story['quill']?.ends).toEqual(['spared']);
    expect(validStory(JSON.parse(JSON.stringify(story)))).toEqual(story);
    const next = await enter(2, [], { id: 'quill', depth: 9, story });
    expect((await next.talk('story:0'))[1]).toBe(next.npc.lines.before?.spared?.a);
  });

  it('asked to get a permit: sometimes he goes, sometimes he fights, and the odds are on the button', async () => {
    const ends = new Set<string>();
    for (let seed = 11; seed < 40 && ends.size < 2; seed++) {
      const f = await meet('urge', { seed });
      expect(f.h.ui.npcCards.at(-1)?.options.find((o) => o.id === 'urge')?.hint).toMatch(/\d+% chance/);
      ends.add(f.combat.combat ? 'fights' : 'goes');
      expect(f.npc.quest.settled).toBe(!f.combat.combat);
      expect(f.h.renderer.errors).toEqual([]);
    }
    expect(ends).toEqual(new Set(['fights', 'goes']));
  });

  it('or fought, as anybody', async () => {
    const f = await meet('leave', { gold: 0 });
    expect(f.h.ui.npcCards.at(-1)?.options.find((o) => o.id === 'fee')?.off).toBeTruthy();
    expect(f.combat.combat).not.toBeNull();
  });
});

describe('Quill', () => {
  it('her stamp can be kept, for gold now and her bad opinion later', async () => {
    const f = await enter(2, [], { id: 'quill', depth: 9 });
    await f.talk('help', 'yes');
    f.npc.quest.settled = true;
    const gold = f.st.pc.gold;
    const lines = await f.talk('keep');
    expect(lines[1]).toBe(f.npc.lines.quest.keep?.line);
    expect(f.st.pc.gold).toBeGreaterThan(gold);
    expect((await f.talk())[0]).toBe(f.npc.lines.quest.keep?.again);
    expect(f.h.ui.npcCards.at(-1)?.options.some((o) => o.id === 'help' || o.id === 'keep')).toBe(false);
    const ends = npcStory(f.st, undefined)?.['quill']?.ends ?? [];
    expect(ends).toEqual(['kept']);
    expect(verdictOf(ends, { free: 3, sold: 0 })).toBe('against');
  });

  const past = (a: 'done' | 'refused' | 'kept', b: 'done' | 'refused' | 'kept', deeds = { free: 0, sold: 0 }): StoryProgress =>
    rememberDeeds(rememberMeeting(rememberMeeting(undefined, 'quill', true, a), 'quill', true, b), deeds) as StoryProgress;

  it('judges by the stamp, by what the hero took for mercy, and by her quests', () => {
    expect(verdictOf(['done', 'kept'], { free: 9, sold: 0 })).toBe('against');
    expect(verdictOf(['refused', 'refused'], { free: 0, sold: 1 })).toBe('against');
    expect(verdictOf(['done', 'done'], { free: 0, sold: 5 })).toBe('favour');
    expect(verdictOf(['refused', 'refused'], { free: 1, sold: 1 })).toBe('favour');
    expect(verdictOf([], { free: 0, sold: 0 })).toBe('favour');
  });

  it('what was done with beggars is on the run\'s record, whether or not anybody was met', async () => {
    const f = await enter(1, [], { id: 'quill' });
    f.st.noticed.add(MERCY_SOLD);
    expect(deedsOf(npcStory(f.st, undefined))).toEqual({ free: 0, sold: 1 });
    f.st.npc = null;
    expect(deedsOf(npcStory(f.st, rememberDeeds(undefined, { free: 2, sold: 0 })))).toEqual({ free: 2, sold: 1 });
  });

  it('her folder says what the hero did, this floor included', async () => {
    const said = async (note: string | null): Promise<string | undefined> => {
      const f = await enter(2, [], { id: 'quill', depth: 9 });
      if (note) f.st.noticed.add(note);
      return (await f.talk('story:0'))[1];
    };
    const own = CHARACTERS.find((c) => c.id === 'quill')?.meetings[1]?.story[0];
    expect(await said(null)).toBe(own?.none);
    expect(await said(MERCY_FREE)).toBe(own?.a);
    expect(await said(MERCY_SOLD)).toBe(own?.sold);
  });

  it('her stamp back: a group is sent home, with no fight and no bodies; kept, it is remembered', async () => {
    const f = await enter(2, [], { id: 'quill', depth: 9, seed: 12 });
    await f.talk('help', 'yes');
    f.npc.quest.settled = true;
    expect(npcStory(f.st, undefined)?.['quill']?.ends).toEqual(['kept']);
    const alive = (): number => f.st.monsters.filter((m) => !m.creature.dead).length;
    const was = alive();
    // The harness reveals the floor: nobody in plain view is sent off.
    expect([...f.st.entityVisible.values()].some((v) => v)).toBe(true);
    for (const m of f.st.monsters) f.st.entityVisible.set(m.creature.id, false);
    await f.talk('help');
    expect(alive()).toBeLessThan(was);
    expect(f.st.monsters.filter((m) => m.creature.dead).every((m) => m.creature.resources['_fled'] && !m.boss)).toBe(true);
    expect(was - alive()).toBeLessThanOrEqual(4);
    expect(f.combat.combat).toBeNull();
  });

  it('in favour: a thing for the boss, once', async () => {
    const f = await enter(3, [], { id: 'quill', depth: 15, story: past('done', 'done') });
    const had = count(f.st.pc);
    await f.talk('help', 'help');
    expect(count(f.st.pc)).toBe(had + 1);
    expect(f.npc.quest.debt).toBe('none');
  });

  it('against: pay the fine, there or at the stairs, or fight her and two colleagues', async () => {
    const story = past('done', 'kept');
    const f = await enter(3, [], { id: 'quill', depth: 15, story });
    const gold = f.st.pc.gold;
    await f.talk('help', 'fine');
    expect(f.st.pc.gold).toBeLessThan(gold);
    expect(f.npc.quest.debt).toBe('closed');

    for (const how of ['pay', 'defy'] as const) {
      const g = await enter(3, [], { id: 'quill', depth: 15, story });
      await g.talk('help');
      expect(questGoal(g.st)?.text).toContain('fine');
      g.st.stairsOpen = true;
      g.st.player.pos = { ...g.st.plan.exit };
      const stairs = (): Promise<boolean> => (g.explore as unknown as { takeStairs(): Promise<boolean> }).takeStairs();
      g.h.ui.script.npc = ['leave'];
      expect(await stairs()).toBe(false);
      g.h.ui.script.npc = [how];
      if (how === 'pay') {
        void stairs();
        await Promise.resolve();
        await Promise.resolve();
        expect(g.npc.quest.debt).toBe('closed');
      } else {
        expect(await stairs()).toBe(false);
        expect(g.combat.combat?.creatures().filter((c) => c.id.startsWith('npc_'))).toHaveLength(3);
      }
      expect(g.h.renderer.errors).toEqual([]);
    }
    const poor = await enter(3, [], { id: 'quill', depth: 15, story, gold: 0 });
    await poor.talk('help', 'defy');
    expect(poor.h.ui.npcCards[1]?.options.find((o) => o.id === 'fine')?.off).toBeTruthy();
    expect(poor.combat.combat?.creatures().some((c) => c.name === 'Quill')).toBe(true);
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
    for (const { id } of CHARACTERS) for (const m of [1, 2, 3]) {
      const f = await enter(m, [], { id, story: rememberMeeting(rememberMeeting(undefined, id, true, 'done'), id, true, 'done') });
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

  it('keeps what was sold, a free pick not yet taken, and a robbery', async () => {
    for (const robbed of [false, true]) {
      const f = await enter(1, [], { id: 'nasir' });
      f.npc.quest.settled = true;
      if (robbed) {
        await f.talk('side', 'taking', 'cross');
        for (const m of f.st.monsters.filter((x) => x.creature.id.startsWith('npc_'))) m.creature.dead = true;
        f.combat.combat = null as never;
        f.st.mode = 'explore';
      } else await f.talk('help');
      const snap = f.s.snapshot();
      if (!snap) {
        expect(robbed).toBe(true);
        continue;
      }
      const h = makeHarness({ reveal: true, depth: 4, seed: 11, npc: { id: 'nasir', meeting: 1 } }, { npc: [] });
      const s = new FloorSession(h.deps, { ...f.run }, 1, JSON.parse(JSON.stringify(snap)) as typeof snap);
      await s.enter();
      expect(s.resumed).toBe(true);
      expect(s.state.npc).toMatchObject({ picks: robbed ? 0 : 1, crossed: robbed, gone: robbed });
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
