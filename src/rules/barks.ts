import type { ChatterMode, CompanionDef } from '../core/types';
import { BARK_KINDS, TEACH_ORDER, poolFor, type BarkKind, type BarkLine } from '../data/companionBarks';

/**
 * Companion barks: when a companion may speak, and what it says. Pure rules; the game feeds in the clock and shows the result
 * (src/game/barks.ts). The lines are data (src/data/companionBarks.ts).
 *
 * Anti-grind rules:
 * - A global cooldown between any two barks (longer on "fewer"); rare, important kinds ("major") use a short one.
 * - No repeat of a line within the last few barks.
 * - "Teach once" lines are said once a run (saved with the companion), only when calm, with a gap between lessons.
 * - At most one non-major bark per event key (a room, a fight).
 * - Chatter "off" is silent; "fewer" drops the optional kinds.
 */
export const BARK_RULES = {
  /** Minimum ms between two barks. */
  cooldownMs: 20_000,
  /** The same on "fewer". */
  fewerCooldownMs: 40_000,
  /** Minimum ms between two barks when the new one is major. */
  majorCooldownMs: 6_000,
  /** Minimum ms between two lessons. */
  teachGapMs: 45_000,
  /** The first lesson waits this long after the companion first appears on a floor. */
  firstTeachMs: 12_000,
  /** A line is not used again within this many barks (when the pool allows). */
  noRepeat: 4,
  /** How long a bubble stays up, ms. */
  bubbleMs: 2500,
};

/** What lives across barks while a floor is played (not saved). */
export interface BarkMemory {
  lastAt: number;
  lastTeachAt: number;
  /** When the companion was first seen on this floor, for the first lesson's delay. */
  startedAt: number;
  /** Ids of recent lines, newest last. */
  recent: string[];
  /** Fight-scoped flags ("hurt25"): once per fight each. */
  fight: Set<string>;
  /** The event key of the last bark. */
  lastKey: string | null;
}

export function newBarkMemory(now: number): BarkMemory {
  return { lastAt: -Infinity, lastTeachAt: -Infinity, startedAt: now, recent: [], fight: new Set(), lastKey: null };
}

export interface BarkRequest {
  kind: BarkKind;
  companion: Pick<CompanionDef, 'id' | 'voice'>;
  /** The companion's chosen (or species) name, for the log. */
  name: string;
  mode: ChatterMode;
  now: number;
  inCombat: boolean;
  /** The lessons already given this run (CompanionState.taught). */
  taught: readonly string[];
  mem: BarkMemory;
  /** A number in [0, 1) to pick a variant. */
  roll: number;
  /** An event this bark belongs to (a room id, a trap id): only one non-major bark per key in a row. */
  key?: string;
}

export interface Bark {
  kind: BarkKind;
  /** The bubble text. */
  say: string;
  /** The log line, with the name. */
  log: string;
  /** Set for a lesson: the id to add to `taught`. */
  teach?: BarkKind;
}

/** The log line for a line from a pool: `Name: "..."` for a speaker, `Name growls.` for a beast. */
export function logFor(line: BarkLine, voice: CompanionDef['voice'], name: string): string {
  const say = typeof line === 'string' ? line : line.say;
  const log = typeof line === 'string' ? undefined : line.log;
  if (voice === 'speech') return `${name}: "${log ?? say}"`;
  if (log !== undefined) return `${name} ${log}`;
  const emote = /^\*(.+)\*$/.exec(say);
  return emote ? `${name} ${emote[1]}.` : `${name}: ${say}`;
}

const sayOf = (line: BarkLine): string => (typeof line === 'string' ? line : line.say);

/** Would the chatter setting let this kind through at all? */
export function chatterAllows(mode: ChatterMode, kind: BarkKind): boolean {
  if (mode === 'off') return false;
  return mode === 'on' || BARK_KINDS[kind].tier === 'core';
}

/** The next lesson not given yet, or null. */
export function nextTeach(taught: readonly string[]): BarkKind | null {
  return TEACH_ORDER.find((k) => !taught.includes(k)) ?? null;
}

/**
 * Decide a bark. Returns null when it may not speak now (and changes nothing); otherwise the bark, and the memory is updated.
 * The caller adds `teach` to the companion's `taught` list.
 */
export function tryBark(req: BarkRequest): Bark | null {
  const { kind, mem, now } = req;
  const def = BARK_KINDS[kind];
  if (!chatterAllows(req.mode, kind)) return null;
  if (def.teach) {
    if (req.inCombat || req.taught.includes(kind)) return null;
    if (now - mem.startedAt < BARK_RULES.firstTeachMs) return null;
    if (now - mem.lastTeachAt < BARK_RULES.teachGapMs) return null;
  }
  const cooldown = def.major ? BARK_RULES.majorCooldownMs : req.mode === 'fewer' ? BARK_RULES.fewerCooldownMs : BARK_RULES.cooldownMs;
  if (now - mem.lastAt < cooldown) return null;
  if (!def.major && req.key !== undefined && req.key === mem.lastKey) return null;
  const pool = poolFor(req.companion.id, req.companion.voice, kind);
  if (pool.length === 0) return null;
  const ids = pool.map((_, i) => `${kind}:${i}`);
  // Avoid the lines used lately, as far as the pool allows (always at least the very last one).
  const avoid = Math.min(BARK_RULES.noRepeat, pool.length - 1);
  const banned = new Set(mem.recent.slice(mem.recent.length - avoid));
  const free = ids.map((id, i) => ({ id, i })).filter((x) => !banned.has(x.id));
  const pick = free[Math.min(free.length - 1, Math.floor(req.roll * free.length))];
  if (!pick) return null;
  const line = pool[pick.i] as BarkLine;
  mem.lastAt = now;
  if (def.teach) mem.lastTeachAt = now;
  mem.lastKey = req.key ?? null;
  mem.recent.push(pick.id);
  if (mem.recent.length > 12) mem.recent.splice(0, mem.recent.length - 12);
  const bark: Bark = { kind, say: sayOf(line), log: logFor(line, req.companion.voice, req.name) };
  if (def.teach) bark.teach = kind;
  return bark;
}
