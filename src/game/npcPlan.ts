import { Rng, hashSeed } from '../core/rng';
import { CellKind, type GridPos, type StoryProgress } from '../core/types';
import { characterDef, type CharacterDef, type Meeting, type NamedFoe, type QuestKind } from '../data/characters';
import { MONSTERS } from '../data/monsters';
import { stillConnected } from '../gen/hazards';
import { floodReach } from '../gen/nav';
import { compass } from '../rules/cage';
import { meanChestGold } from '../rules/search';
import { CHARACTER_RULE, characterFor } from '../rules/characters';
import { HANDED_TYPES, pluralName } from '../rules/foeWords';
import { baneForFloor, kitOf } from '../rules/bossKits';
import { getItem } from '../rules/items';
import { ENCOUNTER_TUNING } from '../rules/encounters';
import { theName } from '../rules/bossNames';
import { instantiateMonster } from '../rules/monster';
import { isParleyAlly } from '../rules/parley';
import { instantiateObject } from '../rules/objects';
import { newCage } from '../rules/cage';
import { escaperId } from './escape';
import { cellDistance } from './fog';
import type { FloorState, MonsterState } from './floorState';

/**
 * Where the floor's character stands and what its quest is (src/game/npc.ts plays it). Worked out as the floor is entered, from the floor's seed and what was
 * generated, on its own random stream: nothing else on the floor moves, and a resumed floor works out the same.
 */

export type QuestStatus = 'new' | 'active' | 'refused' | 'done';
/** The landlord's bargain: 'owed' means the hero gave its word and he waits at the stairs. */
export type Debt = 'none' | 'owed' | 'closed';

export interface NpcState {
  def: CharacterDef;
  /** 1 to 3. */
  meeting: number;
  lines: Meeting;
  pos: GridPos;
  roomId: number;
  /** The words that fit this floor, for the placeholders of its lines. */
  words: Record<string, string>;
  talked: boolean;
  /** It has left the floor, or walks with the hero. */
  gone: boolean;
  /** Who it is, the floor and the story questions already asked here (the option ids). */
  asked: Set<string>;
  /** What it told of the floor: a chest's id, 'stairs' or 'foes'; '' before. */
  told: string;
  /** What it answered about the floor (it says the same again). */
  floorLine?: string;
  /** Wares still free to take from its table, and those gone from it. */
  picks: number;
  sold: string[];
  /** The hero robbed it: it fights, and the run sees no more of it. */
  crossed: boolean;
  /** How the named foe was dealt with without a fight, and whether the thing it asked for was kept. */
  deal?: 'paid' | 'promised' | 'talked';
  kept?: boolean;
  quest: {
    kind: QuestKind;
    status: QuestStatus;
    /** The goal itself is met (the foe is down, the thing in hand, the prisoner out). */
    settled: boolean;
    roomId: number;
    pos: GridPos;
    /** The foe, the chest or the cage. */
    targetId: string;
    debt: Debt;
    /** The foe the landlord brings to the stairs (a kind from his own group). */
    bailiff?: string;
  };
}

export const QUEST_CHEST_ID = 'chest_quest';
export const QUEST_CAGE_ID = 'cage_quest';
/** The character a creature on the floor is (it fights the hero, or walks along), or undefined. */
export const characterOf = (c: { id: string }): CharacterDef | undefined => (c.id.startsWith('npc_') ? characterDef(c.id.slice(4)) : undefined);
/** The picture it fights under: a creature's, or a hero's face. */
export const characterFace = (c: { id: string }): string | undefined => {
  const d = characterOf(c);
  return d?.portrait ?? d?.face;
};

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const lower = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);
const handed = (m: MonsterState): boolean => !!m.def && HANDED_TYPES.includes(m.def.type) && !/swarm/i.test(m.def.name);
const strength = (m: MonsterState): number => m.def?.xp ?? m.creature.maxHp;

/** "the goblins", "the ogre": a group by its most numerous kind. */
export function groupName(list: readonly MonsterState[]): string {
  const best = commonest(list);
  if (!best) return 'everybody';
  return best.n > 1 ? `the ${pluralName(best.name)}` : `the ${best.name.toLowerCase()}`;
}

function commonest(list: readonly MonsterState[]): { name: string; n: number } | null {
  const by = new Map<string, number>();
  for (const m of list) if (m.def) by.set(m.def.name, (by.get(m.def.name) ?? 0) + 1);
  let best: { name: string; n: number } | null = null;
  for (const [name, n] of by) if (!best || n > best.n) best = { name, n };
  return best;
}

/** A free cell of the room, near its middle: open round about, clear of everything that stands there, and never closing a way. */
function freeCell(state: FloorState, roomId: number, taken: readonly GridPos[]): GridPos | null {
  const { plan, nav } = state;
  const room = plan.rooms.find((r) => r.id === roomId);
  if (!room) return null;
  const { width: w } = plan;
  const solid = [...state.objects.map((o) => o.creature.pos), ...plan.restSpots, ...state.chests.map((c) => c.pos), ...taken];
  const near: GridPos[] = [...solid, ...state.monsters.map((m) => m.creature.pos), ...(plan.caches ?? []).map((c) => c.pos), ...(plan.hazards ?? []).map((h) => h.pos), ...(plan.lock?.gate ?? [])];
  const base = floodReach(plan, plan.entrance);
  const cells: { p: GridPos; d: number }[] = [];
  for (let y = room.bounds.y0; y <= room.bounds.y1; y++) {
    for (let x = room.bounds.x0; x <= room.bounds.x1; x++) {
      const p = { x, y };
      if (plan.roomIds[y * w + x] !== roomId || plan.kinds[y * w + x] !== CellKind.Floor || !nav.isWalkable(p) || nav.hazardAt(p) !== 'none') continue;
      if (cellDistance(p, plan.entrance) < 3 || cellDistance(p, plan.exit) < 3 || near.some((q) => cellDistance(p, q) < 2)) continue;
      let open = 0;
      let door = false;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (nav.isWalkable({ x: x + dx, y: y + dy })) open++;
          if (plan.kinds[(y + dy) * w + x + dx] === CellKind.Door) door = true;
        }
      }
      if (open >= 6 && !door) cells.push({ p, d: cellDistance(p, room.center) });
    }
  }
  cells.sort((a, b) => a.d - b.d);
  // Chests, cages and campfires block as well: the way must stay open with all of them standing.
  return cells.find((c) => stillConnected(plan, [...solid, c.p], base))?.p ?? cells.find((c) => stillConnected(plan, [c.p], base))?.p ?? null;
}

/** A free cell in a quiet room (no foes, not the boss's, the exit's or a locked one): a room meant for a shrine first, then the nearest to the way in. */
export function quietCell(state: FloorState, taken: readonly GridPos[], not: readonly number[]): GridPos | null {
  const { plan, nav } = state;
  const exitRoom = plan.roomIds[plan.exit.y * plan.width + plan.exit.x];
  const way = (to: GridPos): number => nav.findPath(plan.entrance, to)?.length ?? Infinity;
  const rank = (r: (typeof plan.rooms)[number]): number => (not.includes(r.id) ? 1000 : 0) + (r.role === 'entrance' ? 500 : 0) - (r.purpose === 'shrine' ? 200 : 0) + way(r.center);
  const rooms = plan.rooms
    .filter((r) => r.role !== 'boss' && r.id !== exitRoom && r.id !== plan.lock?.room && Number.isFinite(way(r.center)) && !state.monsters.some((m) => m.roomId === r.id))
    .sort((a, b) => rank(a) - rank(b));
  for (const r of rooms) {
    const pos = freeCell(state, r.id, taken);
    if (pos) return pos;
  }
  return null;
}

/** The character of this floor, placed, with its quest set up; null when there is none or no room for one. Mutates `state` (the named foe, the quest's chest or cage). */
export function planNpc(state: FloorState, story: StoryProgress | undefined, force?: { id: string; meeting: number }): NpcState | null {
  const { plan, nav } = state;
  const forced = force ? characterDef(force.id) : undefined;
  const who = forced && force && forced.meetings[force.meeting - 1] ? { def: forced, meeting: force.meeting } : characterFor(state.runSeed, plan, story);
  if (!who) return null;
  const lines = who.def.meetings[who.meeting - 1] as Meeting;
  const rng = new Rng(hashSeed(plan.seed, `npc:${who.def.id}:${who.meeting}`));
  const way = (to: GridPos): number => nav.findPath(plan.entrance, to)?.length ?? Infinity;
  const exitRoom = plan.roomIds[plan.exit.y * plan.width + plan.exit.x];
  const bossRooms = new Set(state.monsters.filter((m) => m.boss).map((m) => m.roomId));
  const usable = plan.rooms.filter((r) => r.role !== 'boss' && r.id !== exitRoom && !bossRooms.has(r.id) && r.id !== plan.lock?.room && Number.isFinite(way(r.center)));
  const inRoom = (id: number): MonsterState[] => state.monsters.filter((m) => m.roomId === id);

  // It waits somewhere quiet, as near the way in as there is; the first room itself only when nothing else is empty.
  const quiet = usable
    .filter((r) => inRoom(r.id).length === 0)
    .sort((a, b) => (a.role === 'entrance' ? 1 : 0) - (b.role === 'entrance' ? 1 : 0) || way(a.center) - way(b.center));
  let pos: GridPos | null = null;
  let roomId = -1;
  for (const r of quiet) {
    pos = freeCell(state, r.id, []);
    if (pos) {
      roomId = r.id;
      break;
    }
  }
  if (!pos) return null;

  const quest = setQuest(state, lines.quest.kind, lines.quest.foe, rng, pos, roomId, usable.filter((r) => r.role !== 'entrance' && r.id !== roomId).map((r) => r.id));
  if (!quest) return null;
  const roomWords = (p: GridPos): string => `the room to the ${compass(pos as GridPos, p)}`;
  const inQuest = inRoom(quest.roomId);
  const others = inQuest.filter((m) => m.creature.id !== quest.targetId);
  const groups = [...new Set(state.monsters.filter((m) => !m.boss && handed(m) && m.creature.id !== quest.targetId).map((m) => m.roomId))].map((id) => inRoom(id).filter(handed)).sort((a, b) => b.length - a.length);
  const oneOf = (list: readonly MonsterState[]): string => {
    const g = groupName(list);
    return (commonest(list)?.n ?? 0) > 1 ? `One of ${g}` : cap(g);
  };
  const boss = state.monsters.find((m) => m.boss);
  const target = state.monsters.find((m) => m.creature.id === quest.targetId);
  const kit = boss ? kitOf(boss.creature) : undefined;
  const bane = boss && kit ? getItem(baneForFloor(plan.seed, kit, boss.creature.defId))?.name : undefined;
  const paid = lines.quest.keep ? CHARACTER_RULE.cashShare : CHARACTER_RULE.purseShare;
  const words: Record<string, string> = {
    pay: String(Math.max(1, Math.round(meanChestGold(plan.depth) * paid))),
    room: roomWords(quest.pos),
    foes: groupName(inQuest),
    with: others.length > 0 ? `, with ${groupName(others)}` : '',
    holder: target ? oneOf(inQuest.filter((m) => m.def === target.def)) : '',
    kicker: groups[0] ? oneOf(groups[0]) : 'Somebody',
    dir: compass(pos, plan.exit),
    boss: boss ? cap(lower(theName(boss.creature)).startsWith('the ') ? theName(boss.creature).toLowerCase() : theName(boss.creature)) : '',
    bane: bane ? `${/^[aeiou]/i.test(bane) ? 'an' : 'a'} ${bane}` : '',
    bailiffs: quest.bailiff ? pluralName(MONSTERS.find((d) => d.id === quest.bailiff)?.name ?? 'friend') : 'friends',
  };
  return { def: who.def, meeting: who.meeting, lines, pos, roomId, words, talked: false, gone: false, asked: new Set(), told: '', picks: 0, sold: [], crossed: false, quest };
}

function setQuest(state: FloorState, kind: QuestKind, foe: NamedFoe | undefined, rng: Rng, npc: GridPos, npcRoom: number, rooms: number[]): NpcState['quest'] | null {
  const { plan } = state;
  const members = (id: number): MonsterState[] => state.monsters.filter((m) => m.roomId === id);
  const made = (roomId: number, pos: GridPos, targetId: string, more: { bailiff?: string } = {}): NpcState['quest'] => ({ kind, status: 'new', settled: false, roomId, pos: { ...pos }, targetId, debt: 'none', ...more });
  // Rooms whose fight has a purpose of its own (a ritual, an alarm), and the key-holder's, are left alone when there is a choice.
  const guarded = rooms.filter((id) => members(id).length > 0);
  const plain = guarded.filter((id) => !state.objectives.has(id) && plan.lock?.key.room !== id);
  const pool = rng.shuffle([...(plain.length > 0 ? plain : guarded)]);

  if (kind === 'audit') return made(npcRoom, npc, '');
  if (kind === 'kill') {
    if (!foe) return null;
    // One of the floor's own takes the name: somebody with hands, where there is such a group; else (and for a dead man) an undead stands in.
    const leadOf = (id: number): MonsterState => members(id).reduce((b, m) => (strength(m) > strength(b) ? m : b));
    const first = foe.undead ? pool : [...pool].sort((a, b) => Number(handed(leadOf(b))) - Number(handed(leadOf(a))));
    for (const id of first) {
      const group = members(id);
      const lead = leadOf(id);
      if ((state.escape && escaperId(state.escape) === lead.creature.id) || state.lock?.carrierId === lead.creature.id) continue;
      if (foe.undead || !handed(lead)) {
        const def = deadDef(state, lead);
        if (!def) continue;
        lead.creature = instantiateMonster(def, lead.creature.id, { ...lead.creature.pos });
        lead.def = def;
      }
      const c = lead.creature;
      c.name = foe.name;
      c.epithet = foe.name;
      c.maxHp = Math.round(c.maxHp * CHARACTER_RULE.foeHp);
      c.hp = c.maxHp;
      const mates = group.filter((m) => m !== lead);
      const weakest = (list: MonsterState[]): MonsterState | undefined => list.filter((m) => !m.boss).reduce<MonsterState | undefined>((b, m) => (!b || strength(m) < strength(b) ? m : b), undefined);
      const bailiff = foe.bargains ? (weakest(mates.filter(handed)) ?? weakest(state.monsters.filter((m) => m !== lead && handed(m))) ?? weakest(state.monsters.filter((m) => m !== lead)))?.creature.defId : undefined;
      return made(id, c.pos, c.id, bailiff ? { bailiff } : {});
    }
    return null;
  }
  if (kind === 'rescue') {
    // Somebody has to have locked him in: a group with hands first.
    for (const id of [...pool].sort((a, b) => Number(members(b).some(handed)) - Number(members(a).some(handed)))) {
      const at = freeCell(state, id, [npc]);
      if (!at) continue;
      const creature = instantiateObject({ id: QUEST_CAGE_ID, kind: 'cage', pos: at, roomId: id }, state.depth, plan.seed);
      if (!creature.object) return null;
      creature.object.holds = [];
      creature.object.captive = 'guard';
      state.objects.push({ creature, roomId: id, cage: { ...newCage('guard'), quest: true } });
      return made(id, at, QUEST_CAGE_ID);
    }
    return null;
  }
  // A foe carries it, or it lies in a chest as far off the way as there is.
  const carriers = pool.flatMap((id) => members(id).filter((m) => handed(m) && m.creature.id !== state.lock?.carrierId).slice(0, 1));
  if (carriers.length > 0 && rng.chance(0.5)) {
    const m = carriers[0] as MonsterState;
    return made(m.roomId, m.creature.pos, m.creature.id);
  }
  const len = (a: GridPos, b: GridPos): number => state.nav.findPath(a, b)?.length ?? 0;
  const off = rooms.map((id) => ({ id, d: detour(state, id, len) })).sort((a, b) => b.d - a.d);
  for (const { id } of off) {
    if (id === npcRoom) continue;
    const at = freeCell(state, id, [npc]);
    if (!at) continue;
    state.chests.push({ id: QUEST_CHEST_ID, pos: at, opened: false, quest: true });
    return made(id, at, QUEST_CHEST_ID);
  }
  return null;
}

function detour(state: FloorState, id: number, len: (a: GridPos, b: GridPos) => number): number {
  const c = state.plan.rooms.find((r) => r.id === id)?.center;
  return c ? len(state.plan.entrance, c) + len(c, state.plan.exit) : 0;
}

/** The kind of creature that comes to a robbed character's help: the strongest of the floor's own with hands, else of any (never the boss, a named foe, nor the kind it has its quarrel with). */
export function guardKind(state: FloorState): MonsterState['def'] {
  const n = state.npc;
  const against = new Set(n ? state.monsters.filter((m) => m.roomId === n.quest.roomId).map((m) => m.def?.id) : []);
  const own = state.monsters.filter((m) => !m.boss && !against.has(m.def?.id) && !m.creature.epithet && !isParleyAlly(m.creature) && m.def && !/swarm/i.test(m.def.name));
  const pool = own.some(handed) ? own.filter(handed) : own;
  return pool.reduce<MonsterState | undefined>((b, m) => (!b || strength(m) > strength(b) ? m : b), undefined)?.def;
}

/** The dead man who stands in for the strongest of a group: an undead of about its strength, one of this floor's own if there is one. */
function deadDef(state: FloorState, lead: MonsterState): MonsterState['def'] {
  const want = strength(lead);
  const depth = state.depth;
  const ok = MONSTERS.filter((d) => d.type === 'undead' && d.size === 'medium' && !/swarm|shadow|ghost|specter|wisp|wraith|mummy/i.test(d.id) && depth >= (ENCOUNTER_TUNING.monsterMinDepth[d.id] ?? 1) && d.xp <= want * 1.5);
  const own = ok.filter((d) => d.themes.includes(state.plan.theme) && d.xp >= want * 0.5);
  const list = own.length > 0 ? own : ok;
  return list.length === 0 ? MONSTERS.find((d) => d.id === 'skeleton') : list.reduce((b, d) => (Math.abs(d.xp - want) < Math.abs(b.xp - want) ? d : b));
}
