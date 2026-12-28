import { hashSeed } from '../core/rng';
import type { CombatApi, Command, CompanionStance, CompanionState, Creature, FloorPlan, PlayerCharacter, PlayerSkill, PuzzleKind, RiderPolicy, SaveSlot } from '../core/types';
import type { PrepEntry, TrapInstance } from '../rules';
import type { NpcBits } from './npc';
import { resumeKey } from './deps';
import type { StorageLike } from './deps';

/**
 * The mid-floor snapshot (one per save slot, under its own key next to the slot's save): what a reload needs to pick the
 * floor up exactly where it was. Android discards a backgrounded tab and reloads it when the player comes back, and the
 * slot's save only holds the run as it entered the floor.
 *
 * The floor itself is not stored: it is generated again from the run seed and depth (the plan, its monsters and its traps
 * are deterministic) and checked against a hash of what was generated when the snapshot was taken. What is stored is
 * everything that changed since: the hero, the companion and each monster as a diff of their top-level fields against a
 * freshly built one, positions, fog, chests, rest sites, traps, the per-floor counters every random stream is forked from
 * (all floor randomness is `floorRng.fork(label)` with a counter in the label, so the counters ARE the rng state), and
 * the floor attempt (traps and fights fork on it).
 *
 * A fight is stored as the floor at the moment it began plus the player's commands since (and stance or rider changes):
 * the fight engine is deterministic, so replaying the same start and the same commands gives the same fight, roll for
 * roll. A reload therefore lands at the start of the hero's current turn (or after the command it had just given), never
 * before a blow already struck: a lost fight cannot be rolled again. See FloorSession and CombatController.resume.
 */
export const RESUME_VERSION = 1;

/** Top-level fields of a creature that differ from a freshly built one: set (`s`) and removed (`d`). */
export interface CreatureDiff {
  s?: Record<string, unknown>;
  d?: string[];
}

/** One thing the player did in a fight, in order. */
export type FightOp = { c: Command } | { stance: CompanionStance } | { rider: string; policy: RiderPolicy };

export interface FightRecord {
  /** Ids of the monsters that joined the fight as it began. */
  monsters: string[];
  ops: FightOp[];
  /** A fingerprint of the fight after the first `n` ops (taken at a quiet moment: the hero's turn, nothing playing). */
  check?: { n: number; h: string };
  /** The hero was down (or dead) when the snapshot was written: a replay that goes wrong must not hand back a fresh fight. */
  down?: boolean;
}

/** Everything on the floor that changed since it was entered (exploration state: no fight in progress). */
export interface FloorBase {
  /** The hero's character, in sync with its creature. */
  pc: PlayerCharacter;
  player: CreatureDiff;
  companion?: { state: CompanionState; diff: CreatureDiff; dispersed: boolean };
  /** [index in the generated list, diff] for monsters that changed. */
  monsters: [number, CreatureDiff][];
  /** Opened chests (ids), and the boss's hoard once it has dropped. */
  opened: string[];
  bossChest?: { x: number; y: number };
  /** The guard room's key chest once it has appeared (where it stands; whether it was opened is in `opened`). */
  keyChest?: { x: number; y: number };
  /** Indices of the rest sites used. */
  restUsed: number[];
  /** [index, spotted|checked<<1|spent<<2|sprung<<3, charges] for traps that changed. */
  traps: [number, number, number][];
  /** Plan caches in order: [noticed | searched << 1 | trap bits << 2]; bodies: [creature id, searched]. Absent in older snapshots. */
  caches?: number[];
  bodies?: [string, number][];
  /** The lock: [opened | forceSpent << 1 | key earned << 2, forcing tries]. Absent when the floor has none (and in older snapshots). */
  lock?: [number, number];
  /** The escaper: [escaped | met << 1, the room it went to or -1]. Absent when the floor has none (and in older snapshots). */
  escape?: [number, number];
  /** The parley: [phase (0 open, 1 declined, 2 won, 3 lost), surprise]. Absent when the floor has none (and in older snapshots). The talker's own changes (it is an ally once won) are in `monsters`. */
  parley?: [number, number];
  /** The floor's character (src/game/npc.ts `npcBits`). Absent when the floor has none (and in older snapshots: such a floor then has none either). */
  npc?: NpcBits;
  /** The shrine: what it offered and what was taken ('' for nothing yet). Absent when the floor has none (and in older snapshots: such a floor then has none either). */
  shrine?: { offers: string[]; taken: string };
  /** Attackable objects: hit points left by index in placement order (0 = broken). Absent in older snapshots. */
  objects?: number[];
  /** Locked cages by object index (src/rules/cage.ts `cageBits`): [status, mood, tries, picks, forces, rolls]. Absent in older snapshots. */
  cages?: [number, number[]][];
  /** Beasts a cage freed (src/game/cage.ts), whole: [creature, room]. Hostile ones, allies, and the dead; the ones that left the floor are not kept. Absent in older snapshots. */
  freed?: [Creature, number][];
  /** Floor hazards that changed: [index, noticed | gone << 1 | checked << 2] (src/core/hazards.ts). Absent in older snapshots. */
  hazards?: [number, number][];
  /** Fog of war, one bit per cell, base64. */
  seen: string;
  shortRestsLeft: number;
  tomePity: number;
  stairsOpen: boolean;
  restSpotted: boolean;
  restHintShown: boolean;
  lastHitBy: string;
  puzzleKinds: PuzzleKind[];
  noticed: string[];
  scouted: number[];
  fallen: string[];
  prepared: PrepEntry[];
  /** The newest log lines. */
  log: string[];
  /** Explore's counters (each names an rng fork). */
  counters: { itemUses: number; shortRests: number; disarms: number; spellCasts: number; prayers: number };
  /** The fight controller's memory: fights begun (an rng fork each) and monsters that already know the hero. */
  fights: { fightNo: number; alerted: string[] };
  puzzleSkill?: PlayerSkill;
}

export interface FloorSnapshot {
  v: number;
  runSeed: number;
  depth: number;
  /** The floor attempt (traps and fights fork on it). */
  attempt: number;
  /** Hash of the generated floor (plan, monsters, traps): a snapshot of another floor never applies. */
  plan: string;
  savedAt: string;
  base: FloorBase;
  fight?: FightRecord;
}

// ------------------------------------------------------------------ helpers

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function hashString(s: string, seed = 0x811c9dc5): string {
  // Chunked through the FNV mixer (hashSeed): fast enough for a floor's worth of cells.
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i += 4096) h = hashSeed(h, s.slice(i, i + 4096));
  return h.toString(16).padStart(8, '0');
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** One bit per cell, as base64. */
export function encodeSeen(seen: Uint8Array): string {
  const bytes = new Uint8Array(Math.ceil(seen.length / 8));
  for (let i = 0; i < seen.length; i++) if (seen[i]) bytes[i >> 3] = (bytes[i >> 3] as number) | (1 << (i & 7));
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] as number;
    const b = i + 1 < bytes.length ? (bytes[i + 1] as number) : 0;
    const c = i + 2 < bytes.length ? (bytes[i + 2] as number) : 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (i + 1 < bytes.length ? B64[(n >> 6) & 63]! : '=') + (i + 2 < bytes.length ? B64[n & 63]! : '=');
  }
  return out;
}

export function decodeSeen(text: string, cells: number): Uint8Array {
  const clean = text.replace(/=+$/, '');
  const bytes: number[] = [];
  let buf = 0;
  let bits = 0;
  for (const ch of clean) {
    const v = B64.indexOf(ch);
    if (v < 0) throw new Error('Bad fog data');
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buf >> bits) & 255);
    }
  }
  if (bytes.length !== Math.ceil(cells / 8)) throw new Error('Fog data of another size');
  const out = new Uint8Array(cells);
  for (let i = 0; i < cells; i++) out[i] = ((bytes[i >> 3] as number) >> (i & 7)) & 1;
  return out;
}

/** The top-level fields of `now` that differ from `base` (null when none). */
export function creatureDiff(base: Creature, now: Creature): CreatureDiff {
  const b = base as unknown as Record<string, unknown>;
  const n = now as unknown as Record<string, unknown>;
  const out: CreatureDiff = {};
  for (const k of new Set([...Object.keys(b), ...Object.keys(n)])) {
    const was = b[k];
    const is = n[k];
    if (is === undefined) {
      if (was !== undefined) (out.d ??= []).push(k);
      continue;
    }
    const json = JSON.stringify(is);
    if (json !== JSON.stringify(was)) (out.s ??= {})[k] = JSON.parse(json) as unknown;
  }
  return out;
}

export function isEmptyDiff(d: CreatureDiff): boolean {
  return !d.s && !d.d;
}

export function applyCreatureDiff(c: Creature, diff: CreatureDiff): void {
  const r = c as unknown as Record<string, unknown>;
  for (const k of diff.d ?? []) delete r[k];
  for (const [k, v] of Object.entries(diff.s ?? {})) r[k] = JSON.parse(JSON.stringify(v)) as unknown;
}

/** A hash of the generated floor: its cells, the monsters and traps placed on it. */
export function planHash(plan: FloorPlan, monsters: readonly Creature[], traps: readonly TrapInstance[]): string {
  const parts = [
    `${plan.width}x${plan.height}`,
    Array.from(plan.kinds).join(''),
    Array.from(plan.elevation).join(','),
    `${plan.entrance.x},${plan.entrance.y};${plan.exit.x},${plan.exit.y}`,
    plan.spawns.map((s) => `${s.role}@${s.pos.x},${s.pos.y}`).join(';'),
    (plan.restSpots ?? []).map((p) => `${p.x},${p.y}`).join(';'),
    monsters.map((m) => `${m.id}:${m.defId}@${m.pos.x},${m.pos.y}:${m.maxHp}`).join(';'),
    traps.map((t) => `${t.id}:${t.kind}@${t.pos.x},${t.pos.y}`).join(';'),
    (plan.hazards ?? []).map((h) => `${h.kind}@${h.pos.x},${h.pos.y}`).join(';'),
    plan.lock ? `lock:${plan.lock.room}:${plan.lock.gate.map((g) => `${g.x},${g.y}`).join('/')}:${plan.lock.kind}:${plan.lock.chest?.x ?? ''},${plan.lock.chest?.y ?? ''}:${JSON.stringify(plan.lock.key)}` : '',
  ];
  return hashString(parts.join('|'));
}

/** A fingerprint of a fight: whose turn, and every fighter's hit points, cell and conditions. */
export function fightFingerprint(combat: CombatApi): string {
  const parts = [`${combat.round}:${combat.activeId}:${combat.isOver ? 1 : 0}`];
  for (const c of combat.creatures()) {
    parts.push(`${c.id}:${c.hp}:${c.tempHp}:${c.pos.x},${c.pos.y}:${c.dead ? 1 : c.away ? 2 : 0}:${c.downed ? `${c.downed.successes}${c.downed.failures}` : '-'}:${c.conditions.map((x) => x.condition).join('+')}`);
  }
  return hashString(parts.join('|'));
}

export function trapBits(t: TrapInstance): number {
  return (t.spotted ? 1 : 0) | (t.checked ? 2 : 0) | (t.spent ? 4 : 0) | (t.sprung ? 8 : 0);
}

export function applyTrapBits(t: TrapInstance, bits: number, charges: number): void {
  t.spotted = (bits & 1) !== 0;
  t.checked = (bits & 2) !== 0;
  t.spent = (bits & 4) !== 0;
  t.sprung = (bits & 8) !== 0;
  t.charges = charges;
}

// ------------------------------------------------------------------ storage

/** Parse a stored snapshot: anything damaged, or of another version, is no snapshot. */
export function parseResume(raw: string | null): FloorSnapshot | null {
  if (!raw) return null;
  try {
    const d: unknown = JSON.parse(raw);
    if (!isRecord(d) || d['v'] !== RESUME_VERSION) return null;
    const num = (k: string): boolean => typeof d[k] === 'number' && Number.isFinite(d[k]);
    if (!num('runSeed') || !num('depth') || !num('attempt') || typeof d['plan'] !== 'string') return null;
    const base = d['base'];
    if (!isRecord(base) || !isRecord(base['pc']) || typeof base['seen'] !== 'string' || !Array.isArray(base['monsters']) || !isRecord(base['counters']) || !isRecord(base['fights'])) return null;
    const fight = d['fight'];
    if (fight !== undefined && (!isRecord(fight) || !Array.isArray(fight['monsters']) || !Array.isArray(fight['ops']))) return null;
    return d as unknown as FloorSnapshot;
  } catch {
    return null;
  }
}

export function loadResume(storage: StorageLike, slot: SaveSlot): FloorSnapshot | null {
  try {
    return parseResume(storage.get(resumeKey(slot)));
  } catch {
    return null;
  }
}

/** Write a slot's snapshot. Returns its size in characters (0 when it could not be written). */
export function writeResume(storage: StorageLike, slot: SaveSlot, snap: FloorSnapshot): number {
  try {
    const text = JSON.stringify(snap);
    storage.set(resumeKey(slot), text);
    return text.length;
  } catch (e) {
    console.warn('Could not write the floor snapshot', e);
    return 0;
  }
}

export function deleteResume(storage: StorageLike, slot: SaveSlot): void {
  try {
    storage.remove(resumeKey(slot));
  } catch {
    /* ignore */
  }
}
