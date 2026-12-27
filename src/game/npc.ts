import type { GridPos, NpcOption, NpcTalkInfo, Renderer3D, StoryProgress, VisualSpec } from '../core/types';
import { LANDLORD } from '../data/characters';
import { MONSTERS } from '../data/monsters';
import { drawConsumable, getItem, meanChestGold, syncFromCreature } from '../rules';
import { compass } from '../rules/cage';
import { CHARACTER_RULE, rememberMeeting } from '../rules/characters';
import { instantiateMonster } from '../rules/monster';
import { CHEST_RULE } from '../rules/character';
import { ASKED_KEY } from './deps';
import { leaveLevel } from './disguiseTalk';
import { spotsAround, type CageTools } from './cage';
import { isSeen, livingMonsters, samePos, setEntityVisible, type FloorState, type MonsterState, type SessionCtx } from './floorState';
import { QUEST_CAGE_ID, QUEST_CHEST_ID, type Debt, type NpcState, type QuestStatus } from './npcPlan';
import { joinHero } from './parley';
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

const fill = (line: string, words: Record<string, string>): string => {
  const s = line.replace(/\{(\w+)\}/g, (_, k: string) => words[k] ?? '');
  return s.charAt(0).toUpperCase() + s.slice(1);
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
  return q.debt === 'owed' ? { text: 'The landlord waits at the stairs', met: false } : null;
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
  if (q.kind === 'kill' && down) line = 'The Landlord had a small key on his belt. It fits no door you have seen. It might fit a chain.';
  else if (q.kind === 'fetch' && (down || state.chests.some((c) => c.id === QUEST_CHEST_ID && c.opened))) line = `${down ? 'It was carrying' : 'Inside lies'} a plain clay lamp with a thumbprint in the handle. You take it along.`;
  else if (q.kind === 'rescue' && state.objects.some((o) => o.creature.id === QUEST_CAGE_ID && o.cage?.status === 'open')) line = 'The boy runs for the way out, and is very quiet about it.';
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
  if (!n.gone) deps.renderer.setEntityState(NPC_ENTITY, { badge: !n.talked || (q.settled && q.status !== 'done') ? 'talk' : null });
  if (state.monsters.some((m) => m.creature.id === q.targetId && !m.creature.dead)) deps.renderer.setEntityState(q.targetId, { badge: q.status === 'active' && !q.settled ? 'quest' : null });
}

/** What the run remembers after this floor (undefined: nothing yet). */
export function npcStory(state: FloorState, before: StoryProgress | undefined): StoryProgress | undefined {
  const n = state.npc;
  if (!n) return before;
  const q = n.quest;
  // A foe that fell and a prisoner that went home are done, told or not; a thing still in the hero's pocket is not.
  const done = q.status === 'done' || (q.settled && q.kind !== 'fetch');
  return rememberMeeting(before, n.def.id, n.talked, done ? 'done' : q.status === 'active' ? 'failed' : q.status === 'refused' ? 'refused' : 'none');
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
  if (n.meeting === 1) {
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
  if (n.meeting === 2) {
    n.told = 'stairs';
    return fill(state.monsters.some((m) => m.boss && !m.creature.dead) && n.words['boss'] ? f.all : f.none, n.words);
  }
  n.told = 'foes';
  const rooms = new Set(livingMonsters(state).map((m) => m.roomId));
  for (const r of rooms) state.scouted.add(r);
  ctx.reveal();
  return fill(rooms.size > 1 ? f.all : f.none, { n: String(rooms.size) });
}

/** The quest is done and told: the reward. Returns nothing to say; the character's own line is the thanks. */
function reward(ctx: SessionCtx, n: NpcState): void {
  const { state, deps } = ctx;
  if (n.quest.kind === 'rescue') {
    const gold = Math.max(1, Math.round(meanChestGold(state.depth) * CHARACTER_RULE.purseShare));
    const next = syncFromCreature(state.pc, state.player);
    next.gold += gold;
    state.pc = next;
    ctx.rebuildPlayer();
    deps.audio.play('coins');
    deps.renderer.floatText('player', `+${gold} gold`, 'info');
    ctx.say(`Behind the brick is a purse: ${gold} gold.`);
  }
  if (n.quest.kind === 'fetch') {
    for (const t of state.traps) {
      if (t.spotted || t.spent) continue;
      t.spotted = true;
      showTrap(ctx, t);
    }
    const item = drawConsumable(state.depth, state.floorRng.fork('npc:gift'), CHEST_RULE.healingShare);
    if (item) {
      const next = syncFromCreature(state.pc, state.player);
      const stack = next.inventory.find((x) => x.itemId === item.itemId);
      if (stack) stack.quantity += item.quantity;
      else next.inventory.push({ ...item });
      state.pc = next;
      ctx.rebuildPlayer();
      const name = getItem(item.itemId)?.name ?? 'something';
      ctx.say(`Every trap on this floor is lit up. ${n.def.name} also gives you a find of his: ${name}. He called out to ask whose it was, and nobody answered.`);
      deps.ui.loot({ source: 'chest', gold: 0, items: [{ itemId: item.itemId, quantity: item.quantity }] });
    }
    ctx.reveal();
  }
}

/** The character comes along until the stairs: an ally like one won at parley (src/game/parley.ts), in its own shape. */
function comeAlong(ctx: SessionCtx, n: NpcState): void {
  const { state } = ctx;
  const def = MONSTERS.find((m) => m.id === 'specter');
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

const TELL: Record<NpcState['quest']['kind'], string> = { kill: 'I have your key.', fetch: 'Is this your lamp?', rescue: 'The boy is out.' };

/** The hero speaks with the character next to it, until one of them has had enough. */
export async function runNpc(ctx: SessionCtx): Promise<void> {
  const { state, deps } = ctx;
  const n = state.npc;
  const show = deps.ui.npcTalk;
  if (!n || n.gone || !show || state.mode !== 'explore') return;
  const { def, lines, quest } = n;
  const q = lines.quest;
  const known = askedEver(ctx);
  const past = ctx.story?.()?.[def.id]?.ends;
  const before = n.meeting > 1 ? lines.before?.[past?.[n.meeting - 2] ?? 'none'] : undefined;
  const story = [...(before ? [before] : []), ...lines.story].slice(0, 2);
  const seenBefore = new Set(known);
  /** This meeting's other questions, the ones never asked first. */
  const chats = () => {
    const open = lines.chats.filter((c) => !c.after || known.has(`${def.id}:${c.after}`));
    const old = (id: string): number => (seenBefore.has(`${def.id}:${id}`) ? 1 : 0);
    return open.sort((a, b) => old(a.id) - old(b.id));
  };
  let view: 'main' | 'chat' | 'offer' = 'main';
  let line = fill(n.talked ? def.again : lines.greeting, n.words);
  let asked: string | undefined;
  n.talked = true;
  marks(ctx);
  try {
    // Bounded only so that a broken card cannot hold the floor for ever.
    for (let i = 0; i < 200 && state.mode === 'explore' && !n.gone; i++) {
      const fresh = chats().filter((c) => !known.has(`${def.id}:${c.id}`)).length;
      const options: NpcOption[] = [];
      if (view === 'offer') {
        options.push({ id: 'yes', kind: 'act', label: "I'll see to it", hint: `${q.goal}. Marked on your map.` }, { id: 'no', kind: 'ask', label: 'Not today' });
      } else if (view === 'chat') {
        for (const c of chats()) options.push({ id: `chat:${c.id}`, kind: 'ask', label: c.q, asked: known.has(`${def.id}:${c.id}`) });
        options.push({ id: 'main', kind: 'more', label: 'Back' });
      } else {
        if (quest.settled && quest.status !== 'done') options.push({ id: 'help', kind: 'act', label: TELL[quest.kind] });
        else if (quest.status !== 'done') options.push({ id: 'help', kind: 'ask', label: 'Can I help?', asked: quest.status === 'active' });
        else if (quest.kind === 'kill') options.push({ id: 'join', kind: 'act', label: 'Come along, then', hint: 'He goes with you, and into your fights, until the stairs.' });
        options.push({ id: 'who', kind: 'ask', label: 'Who are you?', asked: n.asked.has('who') });
        options.push({ id: 'floor', kind: 'ask', label: 'What do you know about this floor?', asked: n.asked.has('floor') });
        story.forEach((s, k) => options.push({ id: `story:${k}`, kind: 'ask', label: s.q, asked: n.asked.has(`story:${k}`) }));
        if (chats().length > 0) options.push({ id: 'chat', kind: 'more', label: 'Talk a while', ...(fresh > 0 ? { hint: `${fresh} new question${fresh === 1 ? '' : 's'}` } : {}) });
      }
      const info: NpcTalkInfo = { face: def.face, ...(def.ghost ? { ghost: true } : {}), key: NPC_ENTITY, depth: state.depth, name: def.name, role: def.role, ...(asked ? { asked } : {}), line, options, leave: 'Goodbye' };
      const id = await show.call(deps.ui, info);
      if (id === 'leave') break;
      const chosen = options.find((o) => o.id === id);
      if (!chosen) continue;
      asked = chosen.kind === 'more' ? undefined : chosen.label;
      if (id === 'main' || id === 'chat') {
        view = id;
        continue;
      }
      n.asked.add(id);
      if (id === 'who') line = def.who;
      else if (id === 'floor') line = n.floorLine ??= floorFacts(ctx, n);
      else if (id.startsWith('story:')) line = story[Number(id.slice(6))]?.a ?? line;
      else if (id.startsWith('chat:')) {
        line = lines.chats.find((c) => c.id === id.slice(5))?.a ?? line;
        known.add(`${def.id}:${id.slice(5)}`);
        deps.storage.set(ASKED_KEY, JSON.stringify([...known]));
      } else if (id === 'help') {
        if (quest.settled) {
          line = quest.status === 'active' ? q.done : (q.already ?? q.done);
          quest.status = 'done';
          reward(ctx, n);
        } else if (quest.status === 'active') line = q.notYet;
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
    if (!n.gone && quest.kind === 'fetch' && quest.status === 'done') {
      ctx.say(`${def.name} holds up his lamp, looks round once more, and walks through the wall.`);
      goAway(ctx);
    }
    ctx.hud();
  }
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

/** Whether the landlord is among these foes, still to be dealt with, and there is a card to say it on. */
export function landlordAmong(ctx: SessionCtx, foes: MonsterState[]): boolean {
  const q = ctx.state.npc?.quest;
  return !!q && q.kind === 'kill' && !q.settled && !!ctx.deps.ui.npcTalk && ctx.state.player.hp > 0 && foes.some((m) => m.creature.id === q.targetId);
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
        { id: 'promise', kind: 'warn', label: "Say you'll pay later", hint: `He leaves now, and waits at the stairs with company. ${price(state, true)} gold by then.` },
      ],
      'Fight',
    );
  } finally {
    deps.ui.npcTalkEnd?.();
  }
  if (id !== 'pay' && id !== 'promise') return foes;
  if (id === 'pay') pay(ctx, gold);
  n.quest.debt = id === 'pay' ? 'closed' : 'owed';
  n.quest.settled = true;
  ctx.say(`The Landlord: "${fill(id === 'pay' ? LANDLORD.paid : LANDLORD.promise, n.words)}"`);
  marks(ctx);
  await leaveLevel(ctx, group);
  ctx.prompt(n.quest.status === 'active' ? `${n.lines.quest.back}.` : 'You have a small key.', 4000);
  ctx.hud();
  return foes.filter((m) => !group.includes(m));
}

export const debtDue = (state: FloorState): boolean => state.npc?.quest.debt === 'owed';

/** He keeps his appointment at the stairs: paid, the way is free; else he and two of his own fight for it. */
export async function landlordAtStairs(ctx: SessionCtx, tools: CageTools): Promise<'passed' | 'stay' | 'fight'> {
  const { state, deps } = ctx;
  const n = state.npc;
  if (!n || !deps.ui.npcTalk) return 'passed';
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
  const foes: MonsterState[] = [];
  [def, mate, mate].forEach((d, i) => {
    const pos = spots[i];
    if (!pos) return;
    const c = instantiateMonster(d, i === 0 ? LANDLORD_ID : `npc_bailiff_${i}`, { ...pos });
    if (i === 0) {
      c.name = LANDLORD.name;
      c.epithet = LANDLORD.name;
      c.maxHp = Math.round(c.maxHp * CHARACTER_RULE.foeHp);
      c.hp = c.maxHp;
    }
    const m: MonsterState = { creature: c, roomId, def: d, boss: false };
    state.monsters.push(m);
    deps.renderer.spawnEntity(c.id, c.visual, c.pos, { faction: c.faction, size: c.size, defId: c.defId, named: i === 0 });
    deps.renderer.setEntityState(c.id, { visible: true, hpFraction: 1 });
    state.entityVisible.set(c.id, true);
    foes.push(m);
  });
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
}

export function npcBits(n: NpcState): NpcBits {
  return { id: n.def.id, meeting: n.meeting, talked: n.talked, gone: n.gone, asked: [...n.asked], told: n.told, ...(n.floorLine ? { line: n.floorLine } : {}), status: n.quest.status, settled: n.quest.settled, debt: n.quest.debt };
}

export function applyNpcBits(n: NpcState, b: NpcBits | undefined): void {
  if (!b || b.id !== n.def.id || b.meeting !== n.meeting) throw new Error('The snapshot has a character the floor does not');
  n.talked = b.talked === true;
  n.gone = b.gone === true;
  n.asked = new Set(Array.isArray(b.asked) ? b.asked : []);
  n.told = typeof b.told === 'string' ? b.told : '';
  if (typeof b.line === 'string') n.floorLine = b.line;
  n.quest.status = (['new', 'active', 'refused', 'done'] as const).find((s) => s === b.status) ?? 'new';
  n.quest.settled = b.settled === true;
  n.quest.debt = (['none', 'owed', 'closed'] as const).find((s) => s === b.debt) ?? 'none';
}
