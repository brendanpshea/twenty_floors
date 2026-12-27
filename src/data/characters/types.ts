import type { VisualSpec } from '../../core/types';

/**
 * A character met in the dungeon (docs/writing/CHARACTERS_DRAFT.md): everything it says, as data. The rules of when it turns up are in
 * src/rules/characters.ts and what happens on the floor in src/game/npc.ts.
 *
 * Lines are at most 30 words. Placeholders: {room} the quest's room ("the room to the north"), {gold} a price, {chest} and {trap} a room,
 * {dir} a direction, {n} a number, {bane} the thing the floor's boss is weak to ("a Potion of Speed"). A line never names a kind of monster outright: {foes} ("the goblins"), {with} (", with the goblins"), {holder} and
 * {kicker} ("One of the goblins"), {boss} and {bailiffs} ("goblins") are filled in with what really lives on the floor.
 */
export type QuestKind = 'kill' | 'fetch' | 'rescue';
/** How a meeting ended, for the next one: 'none' = never spoken of; 'crossed' = the hero robbed it, and there is no next one. */
export type QuestEnd = 'none' | 'done' | 'refused' | 'failed' | 'crossed';
/**
 * What the hero gets, once told: 'ally' it can come along until the stairs; 'purse' gold; 'traps' every trap shown, a consumable, and it leaves the floor;
 * 'table' one of its wares free; 'heirloom' a magic item; 'scroll' the page it kept its place with; 'rest' a Short Rest more.
 */
export type Reward = 'ally' | 'purse' | 'traps' | 'table' | 'heirloom' | 'scroll' | 'rest';
/** What it knows of the floor: 'finds' an unseen chest and a trap, 'stairs' the way and its guard, 'foes' where every group is, 'bane' the boss's weakness. */
export type Knows = 'finds' | 'stairs' | 'foes' | 'bane';

/** The named foe of a kill quest. `undead`: a dead creature of the leader's strength stands in; else the leader itself takes the name. */
export interface NamedFoe {
  name: string;
  undead?: boolean;
  /** It names a price before the fight (the landlord; src/game/npc.ts). */
  bargains?: boolean;
}

/** The prisoner of a rescue quest. */
export interface Captive {
  face: string;
  visual: VisualSpec;
  /** On the cage's card, and as it leaves. */
  inside: string;
  out: string;
}

export interface Answer {
  q: string;
  a: string;
}

/** One optional question of "Talk a while". `after`: only once that other question has been asked (in any run). */
export interface Chat extends Answer {
  id: string;
  after?: string;
}

export interface QuestLines {
  kind: QuestKind;
  foe?: NamedFoe;
  captive?: Captive;
  reward: Reward;
  /** The log's line when the goal is met. A fetch: only the thing ("It was carrying ...", "Inside lies ..."). */
  met: string;
  /** What the hero says to hand it in. */
  tell: string;
  /** The goal, for the HUD and the map: before and after it is met. */
  goal: string;
  back: string;
  ask: string;
  /** A fetch: said when a foe carries the thing. */
  askCarried?: string;
  accept: string;
  notYet: string;
  refused: string;
  done: string;
  /** Said when the goal was already met before the hero was asked. Absent: `done`. */
  already?: string;
}

export interface Meeting {
  greeting: string;
  /** What it says of the floor, by which facts there are to tell. */
  knows: Knows;
  floor: { all: string; some?: string; none: string };
  /** Story questions, always free to ask. */
  story: Answer[];
  /** A story question about the meeting before, by how it ended. */
  before?: Partial<Record<QuestEnd, Answer>>;
  quest: QuestLines;
  chats: Chat[];
}

/** Something of its own the hero can take, after one plain warning. It fights for it, and the run has no more of it. */
export interface Crossing {
  label: string;
  hint: string;
  warning: string;
  /** The button after the warning, and the one that thinks better of it. */
  sure: string;
  never: string;
  /** What the character says as it attacks, and if the hero leaves the thing alone. */
  attack: string;
  spared: string;
  loot: 'gold' | 'scroll';
  /** Whose statistics it fights with, by floor: the last entry whose floor is reached. */
  fights: { from: number; defId: string }[];
  /** How many of the floor's own creatures come out to help. */
  guards: number;
}

/** A list of its own on the card, beside the questions: a table of wares, a shelf. */
export interface Side {
  label: string;
  line: string;
  /** It sells: three things, at the apothecary's prices. */
  wares?: boolean;
  cross?: Crossing;
}

export interface CharacterDef {
  id: string;
  name: string;
  role: string;
  who: string;
  /** Said when the hero comes back to it. */
  again: string;
  /** First sight of it, in the log. */
  seen: string;
  /** Its picture (a painted face) and whether it is drawn as a ghost. */
  face?: string;
  /** Without a painted face: the monster whose portrait it has. */
  portrait?: string;
  ghost?: boolean;
  /** The creature it is when it walks with the hero. */
  allyId?: string;
  side?: Side;
  visual: VisualSpec;
  /** The floors a meeting falls on, first and last, one pair a meeting (the first floor of the run's draw that has room for it). */
  floors: [number, number][];
  meetings: Meeting[];
}
