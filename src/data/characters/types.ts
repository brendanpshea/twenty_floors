import type { VisualSpec } from '../../core/types';

/**
 * A character met in the dungeon (docs/writing/CHARACTERS_DRAFT.md): everything it says, as data. The rules of when it turns up are in
 * src/rules/characters.ts and what happens on the floor in src/game/npc.ts.
 *
 * Lines are at most 30 words. Placeholders: {room} the quest's room ("the room to the north"), {gold} a price, {chest} and {trap} a room,
 * {dir} a direction, {n} a number. A line never names a kind of monster outright: {foes} ("the goblins"), {with} (", with the goblins"), {holder} and
 * {kicker} ("One of the goblins"), {boss} and {bailiffs} ("goblins") are filled in with what really lives on the floor.
 */
export type QuestKind = 'kill' | 'fetch' | 'rescue';
/** How a meeting ended, for the next one: 'none' = never spoken of. */
export type QuestEnd = 'none' | 'done' | 'refused' | 'failed';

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
  floor: { all: string; some?: string; none: string };
  /** Story questions, always free to ask. */
  story: Answer[];
  /** A story question about the meeting before, by how it ended. */
  before?: Partial<Record<QuestEnd, Answer>>;
  quest: QuestLines;
  chats: Chat[];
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
  face: string;
  ghost?: boolean;
  visual: VisualSpec;
  /** The floors a meeting falls on, first and last, one pair a meeting (the first floor of the run's draw that has room for it). */
  floors: [number, number][];
  meetings: Meeting[];
}
