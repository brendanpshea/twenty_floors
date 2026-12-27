import { Rng, hashSeed } from '../core/rng';
import type { GridPos, ItemDef, ItemStack, MonsterDef, NpcOption, NpcTalkInfo, Renderer3D, StoryProgress, VisualSpec } from '../core/types';
import { LANDLORD, type Answer, type Audit, type Crossing, type NamedFoe, type OwnFight } from '../data/characters';
import { MONSTERS } from '../data/monsters';
import { SCROLLS, scrollId } from '../data/wares';
import { chestLoot, curioFor, drawConsumable, getItem, itemEffectLines, lootFitFor, meanChestGold, shopPrice, shopStock, syncFromCreature } from '../rules';
import { theName } from '../rules/bossNames';
import { compass } from '../rules/cage';
import { checkChance, talkDc, talkSkill } from '../rules/disguise';
import { baneForFloor, kitOf } from '../rules/bossKits';
import { CHARACTER_RULE, deedsOf, rememberDeeds, rememberMeeting, verdictOf, type Deeds } from '../rules/characters';
import { instantiateMonster } from '../rules/monster';
import { CHEST_RULE } from '../rules/character';
import { ASKED_KEY } from './deps';
import { leaveLevel } from './disguiseTalk';
import { spotsAround, type CageTools } from './cage';
import { isSeen, livingMonsters, samePos, setEntityVisible, type FloorState, type MonsterState, type SessionCtx } from './floorState';
import { QUEST_CAGE_ID, QUEST_CHEST_ID, groupName, guardKind, type Debt, type NpcState, type QuestStatus } from './npcPlan';
import { MERCY_FREE, MERCY_SOLD } from './mercy';
import { joinHero } from './parley';
import { isParleyAlly } from '../rules/parley';
import { escaperId } from './escape';
import { showTrap } from './traps';

/**
 * The character met on a floor (HOUSE RULE; docs/DESIGN.md "Characters"): the conversation card, its quest (defeat a named foe, find a thing, free a
 * prisoner) and what comes of it. Who, where and what is set by src/game/npcPlan.ts; what is said is data (src/data/characters); what the run remembers is
 * src/rules/characters.ts. The bot never meets anyone, so none of this moves the balance numbers.
 */

export const NPC_ENTITY = 'npc';
/** How solid a ghost is drawn. Above 0.6: a fainter figure writes no depth, and the floor would be drawn over it (entities.ts setFlashOpacity). */
const GHOST_VEIL = 0.64;
const LANDLORD_ID = 'npc_landlord';

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

const fill = (line: string, words: Record<string, string>): string => {
  const s = line.replace(/\{(\w+)\}/g, (_, k: string) => words[k] ?? '');
  // A word filled in may open the line or a sentence of it.
  return s.replace(/(^|[.!?] )([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());
};

export const npcHere = (state: FloorState): boolean => !!state.npc && !state.npc.gone && isSeen(state, state.npc.pos);

export function npcAtPick(state: FloorState, pick: { entityId: string | null; cell: GridPos | null }): boolean {
  return npcHere(state) && (pick.entityId === NPC_ENTITY || (pick.cell !== null && samePos(pick.cell, (state.npc as NpcState).pos)));
}

export const npcTip = (state: FloorState): string | null => (state.npc ? `${state.npc.def.name}, ${state.npc.def.role.toLowerCase()}. Tap to talk.` : null);

// -------------------------------------------------------------------- the quest

/** The quest in hand, as the HUD and the map say it. */
export function questGoal(state: FloorState): { text: string; met: boolean } | null {
  const q = state.npc?.quest;
  if (!q || !state.npc) return null;
  if (q.status === 'active') return { text: q.settled ? state.npc.lines.quest.back : state.npc.lines.quest.goal, met: q.settled };
  return q.debt === 'owed' ? { text: state.npc.lines.audit?.goal ?? 'The landlord waits at the stairs', met: false } : null;
}

/** Where the quest is, once the hero has taken it on. */
export function questMark(state: FloorState): { roomId: number; pos: GridPos } | null {
  const q = state.npc?.quest;
  return q && q.status === 'active' && !q.settled ? { roomId: q.roomId, pos: q.pos } : null;
}

/** What leaving the floor now would mean, or null. */
export function questWaiting(state: FloorState): string | null {
  const n = state.npc;
  if (!n || n.gone || n.quest.status !== 'active') return null;
  return n.quest.settled ? `${n.def.name} is still waiting to hear from you.` : `You told ${n.def.name} you would help, and it is not done.`;
}

/** Notice that the goal is met, by whatever means and in whatever order: the foe fell, the thing's carrier fell or its chest was opened, the cage is open. */
export function settleQuest(ctx: SessionCtx, aloud = true): void {
  const { state } = ctx;
  const n = state.npc;
  if (!n || n.quest.settled) return;
  const q = n.quest;
  const foe = state.monsters.find((m) => m.creature.id === q.targetId);
  const down = foe !== undefined && (foe.creature.dead || foe.creature.hp <= 0);
  let line: string | null = null;
  const met = n.lines.quest.met;
  if (q.kind === 'kill' && down) line = n.deal === 'talked' ? (n.lines.quest.peace?.met ?? met) : met;
  else if (q.kind === 'fetch' && (down || state.chests.some((c) => c.id === QUEST_CHEST_ID && c.opened))) line = `${down ? 'It was carrying' : 'Inside lies'} ${met}. You take it along.`;
  else if (q.kind === 'rescue' && state.objects.some((o) => o.creature.id === QUEST_CAGE_ID && o.cage?.status === 'open')) line = met;
  if (!line) return;
  q.settled = true;
  if (aloud) {
    ctx.say(line);
    if (q.status === 'active') ctx.prompt(`${n.lines.quest.back}.`, 4000);
    ctx.deps.audio.play('uiConfirm');
  }
  marks(ctx);
  ctx.hud();
}

/** The badges: over the character while there is something new to say, over the foe the quest is about. */
function marks(ctx: SessionCtx): void {
  const { state, deps } = ctx;
  const n = state.npc;
  if (!n) return;
  const q = n.quest;
  if (!n.gone) deps.renderer.setEntityState(NPC_ENTITY, { badge: !n.talked || (q.settled && q.status !== 'done' && !n.kept) ? 'talk' : null });
  if (state.monsters.some((m) => m.creature.id === q.targetId && !m.creature.dead)) deps.renderer.setEntityState(q.targetId, { badge: q.status === 'active' && !q.settled ? 'quest' : null });
}

/** This floor's beggars: at most one a floor. */
const floorDeeds = (state: FloorState): Deeds => ({ free: state.noticed.has(MERCY_FREE) ? 1 : 0, sold: state.noticed.has(MERCY_SOLD) ? 1 : 0 });

/** The hero's page so far, this floor included. */
function deedsNow(ctx: SessionCtx): Deeds {
  const a = deedsOf(ctx.story?.());
  const b = floorDeeds(ctx.state);
  return { free: a.free + b.free, sold: a.sold + b.sold };
}

/** What the run remembers after this floor (undefined: nothing yet). */
export function npcStory(state: FloorState, past: StoryProgress | undefined): StoryProgress | undefined {
  const n = state.npc;
  const before = rememberDeeds(past, floorDeeds(state));
  if (!n) return before;
  const q = n.quest;
  if (n.crossed) return rememberMeeting(before, n.def.id, true, 'crossed');
  // A foe that fell and a prisoner that went home are done, told or not; a thing still in the hero's pocket is not.
  const done = q.status === 'done' || (q.settled && q.kind !== 'fetch');
  const kept = n.kept === true || (q.kind === 'fetch' && q.settled && q.status === 'active');
  const spared = q.settled && n.deal === 'talked';
  return rememberMeeting(before, n.def.id, n.talked, kept ? 'kept' : spared ? 'spared' : done ? 'done' : q.status === 'active' ? 'failed' : q.status === 'refused' ? 'refused' : 'none');
}

// -------------------------------------------------------------------- on the floor

type Spawn = (id: string, visual: VisualSpec, pos: GridPos, opts: Parameters<Renderer3D['spawnEntity']>[3]) => void;

/** Put the character on the floor as it is entered (or restored). */
export function showNpc(ctx: SessionCtx, spawn: Spawn): void {
  const { state, deps } = ctx;
  const n = state.npc;
  if (!n) return;
  if (!n.gone) {
    spawn(NPC_ENTITY, n.def.visual, n.pos, { faction: 'ally', size: 'medium' });
    deps.renderer.setEntityState(NPC_ENTITY, { visible: false, ...(n.def.ghost ? { veil: GHOST_VEIL } : {}) });
    state.entityVisible.set(NPC_ENTITY, false);
  }
  // Walking with the hero after a reload: as see-through as before.
  const pal = state.monsters.find((m) => m.creature.id === `npc_${n.def.id}`);
  if (pal && n.def.ghost) deps.renderer.setEntityState(pal.creature.id, { veil: GHOST_VEIL });
  marks(ctx);
}

/** The character comes into view: shown, and pointed out once. */
export function noticeNpc(ctx: SessionCtx): void {
  const { state } = ctx;
  const n = state.npc;
  if (!n || n.gone) return;
  const seen = isSeen(state, n.pos);
  setEntityVisible(ctx, NPC_ENTITY, seen);
  if (!seen || state.noticed.has('npc')) return;
  state.noticed.add('npc');
  ctx.say(n.def.seen);
  ctx.prompt(`${n.def.name} would like a word.`, 4000);
}

/** The character leaves the floor for good (or takes another shape). */
function goAway(ctx: SessionCtx): void {
  const n = ctx.state.npc as NpcState;
  n.gone = true;
  ctx.deps.renderer.removeEntity(NPC_ENTITY);
  ctx.state.entityVisible.delete(NPC_ENTITY);
}

// -------------------------------------------------------------------- the talk

/** The "Talk a while" questions asked on this device, as `<character>:<question>`. */
function askedEver(ctx: SessionCtx): Set<string> {
  try {
    const v: unknown = JSON.parse(ctx.deps.storage.get(ASKED_KEY) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

/** What it knows of the floor. The first time it is asked, what it tells goes on the map. */
function floorFacts(ctx: SessionCtx, n: NpcState): string {
  const { state } = ctx;
  const f = n.lines.floor;
  const there = (p: GridPos): string => `the room to the ${compass(n.pos, p)}`;
  if (n.lines.knows === 'finds') {
    const chest = state.chests.find((c) => c.id === n.told) ?? state.chests.find((c) => !c.opened && !c.key && !c.quest && !c.boss && !c.vault && !isSeen(state, c.pos));
    const trap = state.traps.find((t) => !t.spotted && !t.spent);
    n.told = chest?.id ?? 'nothing';
    if (chest && trap) {
      trap.spotted = true;
      showTrap(ctx, trap);
    }
    const words = { chest: chest ? there(chest.pos) : '', trap: trap ? there(trap.pos) : '' };
    return fill(chest && trap ? f.all : chest ? (f.some ?? f.none) : f.none, words);
  }
  if (n.lines.knows === 'bane') {
    n.told = 'bane';
    const count = livingMonsters(state).length;
    const words = { ...n.words, count: String(count), licensed: String(Math.floor(count / 3)) };
    return fill(n.words['bane'] && state.monsters.some((m) => m.boss && !m.creature.dead) ? f.all : f.none, words);
  }
  if (n.lines.knows === 'stairs') {
    n.told = 'stairs';
    return fill(state.monsters.some((m) => m.boss && !m.creature.dead) && n.words['boss'] ? f.all : f.none, n.words);
  }
  n.told = 'foes';
  const rooms = new Set(livingMonsters(state).map((m) => m.roomId));
  for (const r of rooms) state.scouted.add(r);
  ctx.reveal();
  return fill(rooms.size > 1 ? f.all : f.none, { n: String(rooms.size) });
}

/** Put gold and items in the hero's hands, with the card that shows them. */
function give(ctx: SessionCtx, gold: number, items: ItemStack[]): void {
  const { state, deps } = ctx;
  const next = syncFromCreature(state.pc, state.player);
  next.gold += gold;
  for (const item of items) {
    const stack = next.inventory.find((x) => x.itemId === item.itemId);
    if (stack) stack.quantity += item.quantity;
    else next.inventory.push({ ...item });
  }
  state.pc = next;
  ctx.rebuildPlayer();
  if (gold > 0) {
    deps.audio.play('coins');
    deps.renderer.floatText('player', `+${gold} gold`, 'info');
  }
  if (items.length > 0) deps.ui.loot({ source: 'gift', gold, items: items.map((i) => ({ itemId: i.itemId, quantity: i.quantity })) });
}

const nameOf = (itemId: string): string => getItem(itemId)?.name ?? 'something';

/** What a thing does, in a line: its first two effects, without how long they last. */
function whatItDoes(item: ItemDef): string {
  // A scroll's own words say what its spell does; its effect line only that it casts it.
  if (item.id.startsWith('scroll_')) return (item.description.split(/\. (?=[A-Z])/)[0] ?? item.description).replace(/\.$/, '');
  const lines = itemEffectLines(item).filter((l) => !/^Lasts/.test(l));
  return (lines.length > 0 ? lines.slice(0, 2).join('. ') : item.description).replace(/\.$/, '');
}
const gotItem = (itemId: string): string => {
  const item = getItem(itemId);
  return item ? `You get: ${item.name}. ${whatItDoes(item)}.` : '';
};

/** The strongest Spell Scroll of the depth: Vaf's bookmark, and the page that can be torn out. */
function pageOf(state: FloorState): string {
  const open = SCROLLS.filter((x) => state.depth >= x.from);
  return scrollId((open.at(-1) ?? SCROLLS[0])?.spellId ?? 'scorching_ray');
}

/** Three things on the table, the same however often it is looked at: consumables, and from the second meeting a curio. */
function wares(n: NpcState, state: FloorState): ItemDef[] {
  const rng = new Rng(hashSeed(state.plan.seed, `wares:${n.def.id}`));
  const small = rng.shuffle(shopStock(state.depth).filter((i) => i.kind === 'consumable'));
  const curio = n.meeting > 1 ? curioFor(state.depth, state.plan.seed) : undefined;
  return [...(curio && curio.kind !== 'consumable' ? [curio] : []), ...small].slice(0, 3);
}

/** A magic item that suits the hero: Nasir's own. */
function heirloom(state: FloorState): ItemStack | null {
  for (let i = 0; i < 24; i++) {
    const found = chestLoot(state.depth, state.floorRng.fork(`npc:heirloom:${i}`), { boss: true, grade: 'gold', fit: lootFitFor(state.pc) }).items.find((x) => getItem(x.itemId)?.kind !== 'consumable');
    if (found) return { itemId: found.itemId, quantity: 1 };
  }
  return drawConsumable(state.depth, state.floorRng.fork('npc:gift'), 0);
}

/** The group nobody would miss: out of sight, and with no boss, key or quest of its own. */
function idleGroup(state: FloorState, n: NpcState): MonsterState[] {
  const by = new Map<number, MonsterState[]>();
  for (const m of livingMonsters(state)) by.set(m.roomId, [...(by.get(m.roomId) ?? []), m]);
  const ok = [...by].filter(
    ([id, list]) =>
      id !== n.quest.roomId && id !== state.plan.lock?.room && list.every((m) => !m.boss && m.creature.id !== state.lock?.carrierId && !isParleyAlly(m.creature) && state.entityVisible.get(m.creature.id) !== true && !(state.escape && escaperId(state.escape) === m.creature.id)),
  );
  const way = (l: MonsterState[]): number => Math.min(...l.map((m) => Math.hypot(m.creature.pos.x - n.pos.x, m.creature.pos.y - n.pos.y)));
  const groups = ok.map(([, l]) => l);
  // A handful, not the floor's biggest crowd: the most there are up to four (the nearest of those), else the smallest group.
  return groups.filter((l) => l.length <= 4).sort((a, b) => b.length - a.length || way(a) - way(b))[0] ?? groups.sort((a, b) => a.length - b.length)[0] ?? [];
}

/** The quest is done and told: the reward. Returns what the hero got, in plain words, for the card. ('ally' is offered on the card.) */
function reward(ctx: SessionCtx, n: NpcState): string {
  const { state } = ctx;
  const given = n.lines.quest.given ?? '';
  switch (n.lines.quest.reward) {
    case 'purse': {
      const gold = Math.max(1, Math.round(meanChestGold(state.depth) * CHARACTER_RULE.purseShare));
      give(ctx, gold, []);
      ctx.say(fill(given, { gold: String(gold) }));
      return `You get: ${gold} gold.`;
    }
    case 'suspend': {
      const group = idleGroup(state, n);
      if (group.length > 0) {
        ctx.say(fill(given, { suspended: groupName(group) }));
        void leaveLevel(ctx, group, false);
        return group.length > 1 ? `${group.length} foes have left this floor.` : 'One foe has left this floor.';
      }
      const gold = Math.max(1, Math.round(meanChestGold(state.depth) * CHARACTER_RULE.purseShare));
      give(ctx, gold, []);
      ctx.say(`There is nobody left to suspend. She pays you ${gold} gold instead, and stamps the receipt.`);
      return `You get: ${gold} gold.`;
    }
    case 'bane': {
      const boss = state.monsters.find((m) => m.boss && !m.creature.dead);
      const kit = boss ? kitOf(boss.creature) : undefined;
      const item = boss && kit ? { itemId: baneForFloor(state.plan.seed, kit, boss.creature.defId), quantity: 1 } : drawConsumable(state.depth, state.floorRng.fork('npc:gift'), 0);
      if (!item) break;
      give(ctx, 0, [item]);
      ctx.say(fill(given, { item: nameOf(item.itemId) }));
      return `${gotItem(item.itemId)}${boss && kit ? ` Good against ${theName(boss.creature)}.` : ''}`;
    }
    case 'traps': {
      for (const t of state.traps) {
        if (t.spotted || t.spent) continue;
        t.spotted = true;
        showTrap(ctx, t);
      }
      const item = drawConsumable(state.depth, state.floorRng.fork('npc:gift'), CHEST_RULE.healingShare);
      if (item) {
        give(ctx, 0, [item]);
        ctx.say(`Every trap on this floor is lit up. ${n.def.name} also gives you a find of his: ${nameOf(item.itemId)}. He called out to ask whose it was, and nobody answered.`);
      }
      ctx.reveal();
      return `Every trap on this floor is on your map.${item ? ` ${gotItem(item.itemId)}` : ''}`;
    }
    case 'table':
      n.picks = 1;
      return 'Choose one thing from the table, free.';
    case 'heirloom': {
      const item = heirloom(state);
      if (!item) break;
      give(ctx, 0, [item]);
      ctx.say(`${n.def.name} gives you ${nameOf(item.itemId)}, wrapped in a clean cloth.`);
      return gotItem(item.itemId);
    }
    case 'scroll': {
      const id = pageOf(state);
      give(ctx, 0, [{ itemId: id, quantity: 1 }]);
      ctx.say(`The bookmark is a ${nameOf(id)}.`);
      return gotItem(id);
    }
    case 'rest':
      state.shortRestsLeft += 1;
      state.player.hp = state.player.maxHp;
      ctx.say('You sit for an hour and listen to the story. You are fully healed, and can take one more Short Rest on this floor.');
      return 'You are fully healed, and can take one more Short Rest on this floor.';
    case 'ally':
      break;
  }
  return '';
}

/** The character comes along until the stairs: an ally like one won at parley (src/game/parley.ts), in its own shape. */
function comeAlong(ctx: SessionCtx, n: NpcState): void {
  const { state } = ctx;
  const def = MONSTERS.find((m) => m.id === n.def.allyId);
  if (!def) return;
  const c = instantiateMonster(def, `npc_${n.def.id}`, { ...n.pos });
  c.name = n.def.name;
  c.epithet = n.def.name;
  c.visual = { ...n.def.visual };
  const m: MonsterState = { creature: c, roomId: n.roomId, def, boss: false };
  goAway(ctx);
  state.monsters.push(m);
  // joinHero draws the figure again as one of the party: there has to be one to replace.
  ctx.deps.renderer.spawnEntity(c.id, c.visual, c.pos, { faction: 'ally', size: c.size });
  joinHero(ctx, m);
  if (n.def.ghost) ctx.deps.renderer.setEntityState(c.id, { veil: GHOST_VEIL });
  ctx.say(`${n.def.name} comes with you until the stairs.`);
}

/** The hero has taken what was not for sale: it is the hero's, and its owner (with help, if it has any) wants it back. */
async function cross(ctx: SessionCtx, n: NpcState, by: Crossing, tools: CageTools): Promise<void> {
  const { state } = ctx;
  if (by.loot === 'gold') {
    const gold = Math.max(1, Math.round(meanChestGold(state.depth) * CHARACTER_RULE.cashShare));
    give(ctx, gold, []);
    ctx.say(`There are ${gold} gold in the cashbox.`);
  } else {
    give(ctx, 0, [{ itemId: pageOf(state), quantity: 1 }]);
    ctx.say(`The page is a ${nameOf(pageOf(state))}.`);
  }
  await ownFight(ctx, n, by, tools);
}

/** The character itself turns on the hero, from where it stands (`at`), and is out of the run's story. */
async function ownFight(ctx: SessionCtx, n: NpcState, by: OwnFight, tools: CageTools, at: GridPos = n.pos): Promise<void> {
  const { state } = ctx;
  n.crossed = true;
  n.picks = 0;
  n.quest.debt = 'closed';
  if (n.quest.status === 'active') n.quest.status = 'refused';
  ctx.say(`${n.def.name}: "${by.attack}"`);
  const own = MONSTERS.find((m) => m.id === by.fights.filter((f) => state.depth >= f.from).at(-1)?.defId);
  const help = by.guardId ? MONSTERS.find((m) => m.id === by.guardId) : (guardKind(state) ?? MONSTERS.find((m) => m.id === by.fights[0]?.defId));
  goAway(ctx);
  ctx.hud();
  if (!own) return;
  const spots = spotsAround(ctx, at, 24).filter((p) => !samePos(p, state.player.pos) && !samePos(p, at));
  const roomId = state.plan.roomIds[at.y * state.plan.width + at.x] ?? n.roomId;
  const foes = standUp(ctx, [{ def: own, id: `npc_${n.def.id}`, pos: at, name: n.def.name, visual: n.def.visual }, ...(help ? spots.slice(0, by.guards).map((pos, i) => ({ def: help, id: `npc_guard_${i}`, pos })) : [])], roomId);
  tools.alert?.(foes.map((m) => m.creature.id));
  await tools.beginCombat(foes);
}

/** New foes on the floor, where they are wanted. They come back with a resumed floor like freed beasts do (floorSession.ts `freed`). */
function standUp(ctx: SessionCtx, list: { def: MonsterDef; id: string; pos: GridPos; name?: string; visual?: VisualSpec; hp?: number }[], roomId: number): MonsterState[] {
  const { state, deps } = ctx;
  return list.map(({ def, id, pos, name, visual, hp }) => {
    const c = instantiateMonster(def, id, { ...pos });
    if (name) {
      c.name = name;
      c.epithet = name;
    }
    if (visual) c.visual = { ...visual };
    if (hp) {
      c.maxHp = Math.round(c.maxHp * hp);
      c.hp = c.maxHp;
    }
    const m: MonsterState = { creature: c, roomId, def, boss: false };
    state.monsters.push(m);
    deps.renderer.spawnEntity(c.id, c.visual, c.pos, { faction: c.faction, size: c.size, defId: c.defId, named: name !== undefined });
    deps.renderer.setEntityState(c.id, { visible: true, hpFraction: 1 });
    state.entityVisible.set(c.id, true);
    return m;
  });
}

/** A story answer, by the hero's page where it speaks of that. */
const answerBy = (s: Answer | undefined, d: Deeds): string | undefined => (d.free + d.sold === 0 ? s?.none : d.sold > d.free ? s?.sold : undefined) ?? s?.a;

/** The hero speaks with the character next to it, until one of them has had enough. */
export async function runNpc(ctx: SessionCtx, tools: CageTools): Promise<void> {
  const { state, deps } = ctx;
  const n = state.npc;
  const show = deps.ui.npcTalk;
  if (!n || n.gone || !show || state.mode !== 'explore') return;
  const { def, lines, quest } = n;
  const q = lines.quest;
  const known = askedEver(ctx);
  const past = ctx.story?.()?.[def.id]?.ends;
  const audit = lines.audit;
  const ended = past?.[n.meeting - 2] ?? 'none';
  const before = n.meeting > 1 ? (lines.before?.[ended] ?? (ended === 'kept' ? lines.before?.failed : undefined)) : undefined;
  const story = [...(before ? [before] : []), ...lines.story].slice(0, 2);
  const seenBefore = new Set(known);
  /** This meeting's other questions, the ones never asked first. */
  const chats = () => {
    const open = lines.chats.filter((c) => !c.after || known.has(`${def.id}:${c.after}`));
    const old = (id: string): number => (seenBefore.has(`${def.id}:${id}`) ? 1 : 0);
    return open.sort((a, b) => old(a.id) - old(b.id));
  };
  const side = def.side;
  const stock = side?.wares ? wares(n, state) : [];
  let robbed = false;
  let defied = false;
  const deeds = deedsNow(ctx);
  const fine = price(state);
  let view: 'main' | 'chat' | 'offer' | 'side' | 'warned' = 'main';
  const back = n.kept && q.keep ? q.keep.again : quest.status === 'done' ? lines.after : quest.settled && lines.ready ? lines.ready : lines.again;
  let line = fill(quest.debt === 'owed' && audit ? audit.due : n.talked ? back : lines.greeting, n.words);
  let got = '';
  let asked: string | undefined;
  n.talked = true;
  marks(ctx);
  try {
    // Bounded only so that a broken card cannot hold the floor for ever.
    for (let i = 0; i < 200 && state.mode === 'explore' && !n.gone; i++) {
      const fresh = chats().filter((c) => !known.has(`${def.id}:${c.id}`)).length;
      const options: NpcOption[] = [];
      if (view === 'offer') {
        options.push({ id: 'yes', kind: 'act', label: "Yes, I'll do it", hint: `${q.goal}. Reward: ${q.pays.replace('{pay}', n.words['pay'] ?? '')}.` }, { id: 'no', kind: 'ask', label: 'Not today' });
      } else if (view === 'warned' && side?.cross) {
        options.push({ id: 'cross', kind: 'warn', label: side.cross.sure, hint: `${def.name} will fight you${side.cross.guards > 0 ? ', and not alone' : ''}.` }, { id: 'spare', kind: 'ask', label: side.cross.never });
      } else if (view === 'side' && side) {
        for (const item of stock) {
          if (n.sold.includes(item.id)) continue;
          const price = shopPrice(state.pc, item);
          const what = whatItDoes(item);
          const poor = n.picks === 0 && state.pc.gold < price;
          options.push({ id: `ware:${item.id}`, kind: 'act', label: `${item.name}${n.picks > 0 ? '' : `, ${price} gold`}`, hint: what, ...(poor ? { off: `${what}. You have ${Math.floor(state.pc.gold)} gold.` } : {}) });
        }
        if (side.cross && n.picks === 0) options.push({ id: 'taking', kind: 'warn', label: side.cross.label, hint: side.cross.hint });
        options.push({ id: 'main', kind: 'more', label: 'Back' });
      } else if (view === 'chat') {
        for (const c of chats()) options.push({ id: `chat:${c.id}`, kind: 'ask', label: c.q, asked: known.has(`${def.id}:${c.id}`) });
        options.push({ id: 'main', kind: 'more', label: 'Back' });
      } else {
        const owing = audit !== undefined && quest.debt === 'owed';
        if (owing) {
          options.push({ id: 'fine', kind: 'act', label: `Pay the fine, ${fine} gold`, ...(state.pc.gold < fine ? { off: `You have ${Math.floor(state.pc.gold)} gold.` } : {}) });
          options.push({ id: 'defy', kind: 'warn', label: audit.defy, hint: `${def.name} will fight you, and not alone.` });
        } else if (audit) {
          if (quest.status !== 'done') options.push({ id: 'help', kind: 'act', label: audit.question });
        } else if (n.kept) {
          // Kept: there is nothing more to say about it.
        } else if (quest.settled && quest.status !== 'done') {
          options.push({ id: 'help', kind: 'act', label: n.deal === 'talked' && q.peace ? q.peace.tell : q.tell });
          if (q.keep && !n.kept) options.push({ id: 'keep', kind: 'warn', label: q.keep.label, hint: fill(q.keep.hint, n.words) });
        }
        else if (quest.status !== 'done') options.push({ id: 'help', kind: 'ask', label: 'Can I help?', asked: quest.status === 'active' });
        else if (q.reward === 'ally') options.push({ id: 'join', kind: 'act', label: 'Come along, then', hint: 'He goes with you, and into your fights, until the stairs.' });
        options.push({ id: 'who', kind: 'ask', label: 'Who are you?', asked: n.asked.has('who') });
        options.push({ id: 'floor', kind: 'ask', label: 'What do you know about this floor?', asked: n.asked.has('floor') });
        story.forEach((s, k) => options.push({ id: `story:${k}`, kind: 'ask', label: s.q, asked: n.asked.has(`story:${k}`) }));
        if (side) options.push(n.picks > 0 ? { id: 'side', kind: 'act', label: 'Choose from the table', hint: 'One thing, free.' } : { id: 'side', kind: 'more', label: side.label });
        if (chats().some((c) => !n.asked.has(`chat:${c.id}`)) && !owing) options.push({ id: 'chat', kind: 'more', label: 'Talk a while', ...(fresh > 0 ? { hint: `${fresh} new question${fresh === 1 ? '' : 's'}` } : {}) });
      }
      const info: NpcTalkInfo = { ...(def.face ? { face: def.face } : {}), ...(def.portrait ? { defId: def.portrait } : {}), ...(def.ghost ? { ghost: true } : {}), key: NPC_ENTITY, depth: state.depth, name: def.name, role: def.role, ...(asked ? { asked } : {}), line, ...(got ? { got } : {}), options, leave: 'Goodbye' };
      const id = await show.call(deps.ui, info);
      if (id === 'leave') break;
      const chosen = options.find((o) => o.id === id);
      if (!chosen) continue;
      asked = chosen.kind === 'more' ? undefined : chosen.label;
      got = '';
      if (id === 'main' || id === 'chat') {
        view = id;
        line = id === 'main' ? def.more : def.chat;
        continue;
      }
      if (id === 'side' && side) {
        view = 'side';
        line = (n.picks > 0 ? side.free : undefined) ?? side.line;
        continue;
      }
      if (id === 'taking' && side?.cross) {
        view = 'warned';
        line = side.cross.warning;
        continue;
      }
      if (id === 'spare' && side?.cross) {
        view = 'side';
        line = side.cross.spared;
        continue;
      }
      if (id === 'defy') {
        defied = true;
        break;
      }
      if (id === 'fine' && audit) {
        if (state.pc.gold < fine) continue;
        pay(ctx, fine);
        quest.debt = 'closed';
        quest.status = 'done';
        line = audit.paid;
        ctx.hud();
        continue;
      }
      if (id === 'cross') {
        robbed = true;
        break;
      }
      if (id.startsWith('ware:')) {
        const item = stock.find((x) => x.id === id.slice(5));
        if (!item) continue;
        if (n.picks > 0) {
          n.picks--;
          view = 'main';
          line = side?.taken ?? line;
        } else {
          const price = shopPrice(state.pc, item);
          if (state.pc.gold < price) continue;
          pay(ctx, price);
          line = side?.sold ?? line;
        }
        n.sold.push(item.id);
        give(ctx, 0, [{ itemId: item.id, quantity: 1 }]);
        got = gotItem(item.id);
        ctx.say(`${def.name} hands you ${item.name}.`);
        ctx.hud();
        continue;
      }
      if (id === 'keep' && q.keep) {
        n.kept = true;
        quest.status = 'refused';
        const gold = Number(n.words['pay']);
        give(ctx, gold, []);
        line = q.keep.line;
        got = `You get: ${gold} gold.`;
        ctx.say(fill(q.keep.got, n.words));
        marks(ctx);
        ctx.hud();
        continue;
      }
      n.asked.add(id);
      if (id === 'who') line = lines.who ?? def.who;
      else if (id === 'floor') line = n.floorLine ??= floorFacts(ctx, n);
      else if (id.startsWith('story:')) line = answerBy(story[Number(id.slice(6))], deeds) ?? line;
      else if (id.startsWith('chat:')) {
        line = lines.chats.find((c) => c.id === id.slice(5))?.a ?? line;
        known.add(`${def.id}:${id.slice(5)}`);
        deps.storage.set(ASKED_KEY, JSON.stringify([...known]));
      } else if (id === 'help' && audit) {
        if (verdictOf(past ?? [], deeds) === 'favour') {
          line = audit.favour;
          quest.status = 'done';
          got = reward(ctx, n);
        } else {
          line = past?.includes('kept') ? audit.kept : audit.against;
          quest.debt = 'owed';
        }
      } else if (id === 'help') {
        if (quest.settled) {
          const how = n.deal === 'talked' ? q.peace?.done : n.deal === 'paid' ? q.donePaid : undefined;
          line = fill(how ?? (quest.status === 'active' ? q.done : (q.already ?? q.done)), n.words);
          quest.status = 'done';
          got = reward(ctx, n);
        } else if (quest.status === 'active') line = fill(q.notYet, n.words);
        else {
          line = fill(quest.kind === 'fetch' && quest.targetId !== QUEST_CHEST_ID && q.askCarried ? q.askCarried : q.ask, n.words);
          view = 'offer';
        }
      } else if (id === 'yes' || id === 'no') {
        quest.status = id === 'yes' ? 'active' : 'refused';
        line = id === 'yes' ? q.accept : q.refused;
        view = 'main';
        if (id === 'yes') ctx.say(`${q.goal}. The room is on your map.`);
      } else if (id === 'join') {
        comeAlong(ctx, n);
        break;
      }
      marks(ctx);
      ctx.hud();
    }
  } finally {
    deps.ui.npcTalkEnd?.();
    // The lamp was the last thing he was waiting for.
    if (!n.gone && q.reward === 'traps' && quest.status === 'done') {
      ctx.say(`${def.name} holds up his lamp, looks round once more, and walks through the wall.`);
      goAway(ctx);
    }
    ctx.hud();
  }
  if (robbed && side?.cross) await cross(ctx, n, side.cross, tools);
  if (defied && audit) await ownFight(ctx, n, audit.fight, tools);
}

// -------------------------------------------------------------------- the landlord

const price = (state: FloorState, late = false): number => Math.max(1, Math.round(meanChestGold(state.depth) * CHARACTER_RULE.payShare * (late ? CHARACTER_RULE.lateFee : 1)));

function pay(ctx: SessionCtx, gold: number): void {
  const { state, deps } = ctx;
  state.pc = { ...state.pc, gold: state.pc.gold - gold };
  deps.audio.play('coins');
  deps.renderer.floatText('player', `-${gold} gold`, 'info');
}

function landlordCard(ctx: SessionCtx, m: MonsterState | undefined, line: string, options: NpcOption[], leave: string): Promise<string> {
  const show = ctx.deps.ui.npcTalk as NonNullable<typeof ctx.deps.ui.npcTalk>;
  return show.call(ctx.deps.ui, { defId: m?.creature.defId ?? 'skeleton', key: LANDLORD_ID, depth: ctx.state.depth, name: LANDLORD.name, role: LANDLORD.role, line, options, leave });
}

/** Whether a named foe with something to say before the fight (the landlord, Norman) is among these, still to be dealt with, and there is a card to say it on. */
export function landlordAmong(ctx: SessionCtx, foes: MonsterState[]): boolean {
  const q = ctx.state.npc?.quest;
  return !!q && (ctx.state.npc?.lines.quest.foe?.bargains === true || !!ctx.state.npc?.lines.quest.foe?.talk) && !q.settled && !!ctx.deps.ui.npcTalk && ctx.state.player.hp > 0 && foes.some((m) => m.creature.id === q.targetId);
}

/**
 * As a fight with the landlord's group begins: he names his price. Returns the foes still to be fought (all, or those of other groups), or null when he is
 * not among them. Paid, or promised, he and his group go; a promise he comes to the stairs to collect.
 */
export async function landlordOffer(ctx: SessionCtx, foes: MonsterState[]): Promise<MonsterState[] | null> {
  const { state, deps } = ctx;
  const n = state.npc;
  if (!n || !landlordAmong(ctx, foes)) return null;
  const him = foes.find((m) => m.creature.id === n.quest.targetId);
  if (!him) return null;
  const talk = n.lines.quest.foe?.talk;
  if (talk) return talkRound(ctx, n, him, foes, talk);
  const gold = price(state);
  const group = foes.filter((m) => m.roomId === him.roomId);
  deps.renderer.focusCamera(him.creature.pos);
  let id: string;
  try {
    id = await landlordCard(
      ctx,
      him,
      LANDLORD.greeting,
      [
        { id: 'pay', kind: 'act', label: `Pay ${gold} gold`, hint: 'He hands over the key, and they all leave.', ...(state.pc.gold < gold ? { off: `You have ${state.pc.gold} gold.` } : {}) },
        { id: 'promise', kind: 'warn', label: "Say you'll pay later", hint: `He leaves now, and waits at the stairs with two guards. It will be ${price(state, true)} gold.` },
      ],
      'Fight',
    );
  } finally {
    deps.ui.npcTalkEnd?.();
  }
  if (id !== 'pay' && id !== 'promise') return foes;
  if (id === 'pay') pay(ctx, gold);
  n.quest.debt = id === 'pay' ? 'closed' : 'owed';
  n.deal = id === 'pay' ? 'paid' : 'promised';
  n.quest.settled = true;
  ctx.say(`The Landlord: "${fill(id === 'pay' ? LANDLORD.paid : LANDLORD.promise, n.words)}"`);
  marks(ctx);
  await leaveLevel(ctx, group);
  ctx.prompt(n.quest.status === 'active' ? `${n.lines.quest.back}.` : 'You have a small key.', 4000);
  ctx.hud();
  return foes.filter((m) => !group.includes(m));
}

/** Dreadful Norman: he can be sent to get his permit (a check, by the hero's best word), or his fee paid; else, or if the check fails, he and his group fight. */
async function talkRound(ctx: SessionCtx, n: NpcState, him: MonsterState, foes: MonsterState[], say: NonNullable<NamedFoe['talk']>): Promise<MonsterState[]> {
  const { state, deps } = ctx;
  const group = foes.filter((m) => m.roomId === him.roomId);
  const fee = Math.max(1, Math.round(meanChestGold(state.depth) * CHARACTER_RULE.feeShare));
  const skill = talkSkill(state.pc, [him.creature]);
  const dc = talkDc([him.creature], 'leave', 0, 'plain');
  const all = group.length > 1 ? 'they all leave' : 'he leaves';
  deps.renderer.focusCamera(him.creature.pos);
  let id: string | undefined;
  try {
    id = await deps.ui.npcTalk?.({
      defId: him.creature.defId,
      key: him.creature.id,
      depth: state.depth,
      name: him.creature.name,
      role: say.role,
      line: say.greeting,
      options: [
        { id: 'urge', kind: 'act', label: say.urge, hint: `${skill.name}, ${Math.round(checkChance(skill.bonus, dc) * 100)}% chance: ${all}. If it fails, you fight.` },
        { id: 'fee', kind: 'act', label: `${say.fee}, ${fee} gold`, hint: `${cap(all)}, for certain.`, ...(state.pc.gold < fee ? { off: `You have ${Math.floor(state.pc.gold)} gold.` } : {}) },
      ],
      leave: 'Fight',
    });
  } finally {
    deps.ui.npcTalkEnd?.();
  }
  if (id !== 'urge' && id !== 'fee') return foes;
  if (id === 'fee') pay(ctx, fee);
  else {
    const d20 = state.floorRng.fork('npc:talkround').int(1, 20);
    const won = d20 + skill.bonus >= dc;
    ctx.say(`${skill.name}: ${d20} + ${skill.bonus} = ${d20 + skill.bonus} against ${dc}. ${won ? 'Success.' : 'Failure.'}`);
    if (!won) {
      ctx.say(`${him.creature.name}: "${say.lost}"`);
      return foes;
    }
  }
  ctx.say(`${him.creature.name}: "${id === 'fee' ? say.paid : say.won}"`);
  n.deal = 'talked';
  await leaveLevel(ctx, group);
  settleQuest(ctx);
  return foes.filter((m) => !group.includes(m));
}

/** One that came along says goodbye at the stairs. Null when nobody did (the stairs then work in the same tick). */
export function farewell(ctx: SessionCtx): Promise<void> | null {
  const { state, deps } = ctx;
  const n = state.npc;
  const line = n?.lines.quest.farewell;
  if (!n || !line || !deps.ui.npcTalk || !state.monsters.some((m) => m.creature.id === `npc_${n.def.id}` && !m.creature.dead && m.creature.hp > 0 && m.creature.faction === 'ally')) return null;
  return sayFarewell(ctx, n, line);
}
async function sayFarewell(ctx: SessionCtx, n: NpcState, line: string): Promise<void> {
  const { state, deps } = ctx;
  try {
    await deps.ui.npcTalk?.({ ...(n.def.face ? { face: n.def.face } : {}), ...(n.def.portrait ? { defId: n.def.portrait } : {}), ...(n.def.ghost ? { ghost: true } : {}), key: NPC_ENTITY, depth: state.depth, name: n.def.name, role: n.def.role, line, options: [], leave: 'Goodbye' });
  } finally {
    deps.ui.npcTalkEnd?.();
  }
}

export const debtDue = (state: FloorState): boolean => state.npc?.quest.debt === 'owed';

/** An unpaid fine, at the stairs: she has walked round to be there. */
async function fineAtStairs(ctx: SessionCtx, n: NpcState, audit: Audit, tools: CageTools): Promise<'passed' | 'stay' | 'fight'> {
  const { state, deps } = ctx;
  const gold = price(state);
  let id: string | undefined;
  try {
    id = await deps.ui.npcTalk?.({
      ...(n.def.face ? { face: n.def.face } : {}),
      key: NPC_ENTITY,
      depth: state.depth,
      name: n.def.name,
      role: n.def.role,
      line: fill(audit.stairs, { gold: `${gold} gold` }),
      options: [
        { id: 'pay', kind: 'act', label: `Pay the fine, ${gold} gold`, ...(state.pc.gold < gold ? { off: `You have ${Math.floor(state.pc.gold)} gold.` } : {}) },
        { id: 'defy', kind: 'warn', label: audit.defy, hint: `${n.def.name} will fight you, and not alone.` },
      ],
      leave: 'Go back',
    });
  } finally {
    deps.ui.npcTalkEnd?.();
  }
  if (id === 'pay' && state.pc.gold >= gold) {
    pay(ctx, gold);
    n.quest.debt = 'closed';
    n.quest.status = 'done';
    ctx.say(`${n.def.name}: "${audit.paid}"`);
    return 'passed';
  }
  if (id !== 'defy') return 'stay';
  const at = spotsAround(ctx, state.player.pos, 12).at(-1);
  await ownFight(ctx, n, audit.fight, tools, at ?? n.pos);
  return 'fight';
}

/** He keeps his appointment at the stairs: paid, the way is free; else he and two of his own fight for it. */
export async function landlordAtStairs(ctx: SessionCtx, tools: CageTools): Promise<'passed' | 'stay' | 'fight'> {
  const { state, deps } = ctx;
  const n = state.npc;
  if (!n || !deps.ui.npcTalk) return 'passed';
  if (n.lines.audit) return fineAtStairs(ctx, n, n.lines.audit, tools);
  const old = state.monsters.find((m) => m.creature.id === n.quest.targetId);
  const gold = price(state, true);
  let id: string;
  try {
    id = await landlordCard(
      ctx,
      old,
      fill(LANDLORD.stairs, { gold: `${gold} gold` }),
      [
        { id: 'pay', kind: 'act', label: `Pay ${gold} gold`, ...(state.pc.gold < gold ? { off: `You have ${state.pc.gold} gold.` } : {}) },
        { id: 'never', kind: 'warn', label: 'Tell him he can whistle for it', hint: 'The three of them fight you.' },
      ],
      'Go back',
    );
  } finally {
    deps.ui.npcTalkEnd?.();
  }
  if (id === 'pay') {
    pay(ctx, gold);
    n.quest.debt = 'closed';
    ctx.say(`The Landlord: "${LANDLORD.settled}"`);
    return 'passed';
  }
  if (id !== 'never') return 'stay';
  n.quest.debt = 'closed';
  ctx.say(`The Landlord: "${LANDLORD.never}"`);
  const def = old?.def ?? MONSTERS.find((m) => m.id === 'skeleton');
  const mate = MONSTERS.find((m) => m.id === n.quest.bailiff) ?? def;
  if (!def || !mate) return 'passed';
  const roomId = state.plan.roomIds[state.plan.exit.y * state.plan.width + state.plan.exit.x] ?? 0;
  // A few steps off, so that nobody starts with a sword in the hero's face.
  const spots = spotsAround(ctx, state.player.pos, 24).sort((a, b) => Math.hypot(b.x - state.player.pos.x, b.y - state.player.pos.y) - Math.hypot(a.x - state.player.pos.x, a.y - state.player.pos.y));
  const foes = standUp(
    ctx,
    [def, mate, mate].flatMap((d, i) => {
      const pos = spots[i];
      return pos ? [{ def: d, id: i === 0 ? LANDLORD_ID : `npc_bailiff_${i}`, pos, ...(i === 0 ? { name: LANDLORD.name, hp: CHARACTER_RULE.foeHp } : {}) }] : [];
    }),
    roomId,
  );
  if (foes.length === 0) return 'passed';
  tools.alert?.(foes.map((m) => m.creature.id));
  await tools.beginCombat(foes);
  return 'fight';
}

// -------------------------------------------------------------------- snapshot

export interface NpcBits {
  id: string;
  meeting: number;
  talked: boolean;
  gone: boolean;
  asked: string[];
  told: string;
  line?: string;
  status: QuestStatus;
  settled: boolean;
  debt: Debt;
  picks?: number;
  sold?: string[];
  crossed?: boolean;
  deal?: 'paid' | 'promised' | 'talked';
  kept?: boolean;
}

export function npcBits(n: NpcState): NpcBits {
  return { id: n.def.id, meeting: n.meeting, talked: n.talked, gone: n.gone, asked: [...n.asked], told: n.told, ...(n.floorLine ? { line: n.floorLine } : {}), status: n.quest.status, settled: n.quest.settled, debt: n.quest.debt, ...(n.picks > 0 ? { picks: n.picks } : {}), ...(n.sold.length > 0 ? { sold: [...n.sold] } : {}), ...(n.crossed ? { crossed: true } : {}), ...(n.deal ? { deal: n.deal } : {}), ...(n.kept ? { kept: true } : {}) };
}

export function applyNpcBits(n: NpcState, b: NpcBits | undefined): void {
  if (!b || b.id !== n.def.id || b.meeting !== n.meeting) throw new Error('The snapshot has a character the floor does not');
  n.talked = b.talked === true;
  n.gone = b.gone === true;
  n.asked = new Set(Array.isArray(b.asked) ? b.asked : []);
  n.told = typeof b.told === 'string' ? b.told : '';
  if (typeof b.line === 'string') n.floorLine = b.line;
  n.picks = b.picks === 1 ? 1 : 0;
  n.sold = Array.isArray(b.sold) ? b.sold.filter((x) => typeof x === 'string') : [];
  n.crossed = b.crossed === true;
  const deal = (['paid', 'promised', 'talked'] as const).find((d) => d === b.deal);
  if (deal) n.deal = deal;
  if (b.kept === true) n.kept = true;
  n.quest.status = (['new', 'active', 'refused', 'done'] as const).find((s) => s === b.status) ?? 'new';
  n.quest.settled = b.settled === true;
  n.quest.debt = (['none', 'owed', 'closed'] as const).find((s) => s === b.debt) ?? 'none';
}
