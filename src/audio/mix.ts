/**
 * The mix: pure functions and constants for how the buses sit against each other. No audio nodes here, so every rule
 * is unit-tested. See docs/AUDIO.md for the graph.
 */
import type { SfxId } from './types';

export const MIX = {
  /** Music slider default (0..1; the gain is the square). */
  musicVolume: 0.55,
  /** SFX slider default. The SFX bus is the loud one: 1 = unity. */
  sfxVolume: 1,
  /** Ambience bus gain while music plays / does not (the bed sits under the music, never over it). */
  ambienceUnderMusic: 0.5,
  ambienceAlone: 1,
  /** Floor piece level during a fight: a quiet underlay, the combat layer is the foreground. */
  pieceUnderCombat: 0.12,
  /** Combat layer level (its bus; the player's velocity gain is separate). */
  combatLayer: 1,
} as const;

/** What is audible on the music side. */
export interface MusicState {
  piece: boolean;
  combat: boolean;
  sting: boolean;
}

/** Target bus gains for the three musical sources. Never two sources above `PROMINENT`. */
export interface MusicLevels {
  piece: number;
  combat: number;
  sting: number;
}

/** A source counts as "prominent" (full-level) above this gain. */
export const PROMINENT = 0.5;

/** Stings own the stage; a fight turns the piece into an underlay; otherwise the piece plays alone. */
export function musicLevels(s: MusicState): MusicLevels {
  if (s.sting) return { piece: 0, combat: 0, sting: 1 };
  if (s.combat) return { piece: s.piece ? MIX.pieceUnderCombat : 0, combat: MIX.combatLayer, sting: 0 };
  return { piece: s.piece ? 1 : 0, combat: 0, sting: 0 };
}

/** How many sources are prominent (must be 0 or 1). */
export function prominentCount(l: MusicLevels): number {
  return [l.piece, l.combat, l.sting].filter((g) => g > PROMINENT).length;
}

/** Fade (seconds) used to take the old music out when a sting cuts in: short, so the two never overlap audibly. */
export const STING_CUT_FADE = 0.35;

export interface DuckSpec {
  /** Music gain multiplier at the bottom of the duck (0.5 = -6 dB). */
  gain: number;
  /** Seconds held at the bottom. */
  hold: number;
  /** Seconds to recover (time constant x3). */
  release: number;
}

const dB = (d: number): number => 10 ** (-d / 20);

const DUCK_HEAVY: DuckSpec = { gain: dB(6), hold: 0.18, release: 0.45 };
const DUCK_MEDIUM: DuckSpec = { gain: dB(4), hold: 0.12, release: 0.4 };

/** Sidechain-style duck of the music under important effects; null = leave the music alone. */
export const SFX_DUCK: Partial<Record<SfxId, DuckSpec>> = {
  crit: DUCK_HEAVY,
  sneakAttack: DUCK_HEAVY,
  deathMonster: DUCK_HEAVY,
  deathHero: { gain: dB(6), hold: 0.4, release: 0.6 },
  combatStart: DUCK_HEAVY,
  thunderHit: DUCK_HEAVY,
  hitBlade: DUCK_MEDIUM,
  hitBlunt: DUCK_MEDIUM,
  hitPierce: DUCK_MEDIUM,
  arrowHit: DUCK_MEDIUM,
  hurtHero: DUCK_MEDIUM,
  hurtMonster: DUCK_MEDIUM,
  fireHit: DUCK_MEDIUM,
  coldHit: DUCK_MEDIUM,
  lightningHit: DUCK_MEDIUM,
  forceHit: DUCK_MEDIUM,
  acidHit: DUCK_MEDIUM,
  radiantHit: DUCK_MEDIUM,
  necroticHit: DUCK_MEDIUM,
  poisonHit: DUCK_MEDIUM,
  spellCast: DUCK_MEDIUM,
  healSpell: DUCK_MEDIUM,
  shield: DUCK_MEDIUM,
  levelUp: { gain: dB(5), hold: 0.3, release: 0.6 },
  chestOpen: DUCK_MEDIUM,
  bowShot: { gain: dB(3), hold: 0.08, release: 0.3 },
  bite: { gain: dB(3), hold: 0.08, release: 0.3 },
  claw: { gain: dB(3), hold: 0.08, release: 0.3 },
};

export const duckSpec = (id: SfxId): DuckSpec | null => SFX_DUCK[id] ?? null;

/** Gain-envelope breakpoints of a duck: [time offset, gain] pairs after "now" (down fast, hold, ease back to 1). */
export function duckEnvelope(d: DuckSpec): { attack: number; hold: number; release: number; gain: number } {
  return { attack: 0.015, hold: d.hold, release: d.release, gain: d.gain };
}

// ---------------------------------------------------------------- key of a piece (so the combat layer sits in it)

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function corr(a: readonly number[], b: readonly number[], shift: number): number {
  const n = 12;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[(i + shift) % n]!; mb += b[i]!; }
  ma /= n; mb /= n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) {
    const x = a[(i + shift) % n]! - ma;
    const y = b[i]! - mb;
    num += x * y; da += x * x; db += y * y;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

/** Krumhansl-Schmuckler key estimate from duration-weighted pitch classes. `notes` need only midi, dur, drum. */
export function estimateKey(notes: readonly { midi: number; dur: number; drum?: boolean }[]): { tonic: number; minor: boolean } | null {
  const hist = new Array<number>(12).fill(0);
  let any = false;
  for (const n of notes) {
    if (n.drum) continue;
    hist[((n.midi % 12) + 12) % 12]! += Math.max(0.05, n.dur);
    any = true;
  }
  if (!any) return null;
  let best = { tonic: 0, minor: false, r: -2 };
  for (let tonic = 0; tonic < 12; tonic++) {
    const rMaj = corr(hist, MAJOR, tonic);
    const rMin = corr(hist, MINOR, tonic);
    if (rMaj > best.r) best = { tonic, minor: false, r: rMaj };
    if (rMin > best.r) best = { tonic, minor: true, r: rMin };
  }
  return { tonic: best.tonic, minor: best.minor };
}

/** MIDI root (36..47, C2..B2) for the minor combat layer: the piece's tonic, or its relative minor when it is major. */
export function combatRoot(key: { tonic: number; minor: boolean } | null, fallback = 38): number {
  if (!key) return fallback;
  const pc = key.minor ? key.tonic : (key.tonic + 9) % 12;
  return 36 + pc;
}
