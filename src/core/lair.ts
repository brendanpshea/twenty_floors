import { hashSeed } from './rng';
import type { Rng } from './rng';
import type { DamageType, GridPos } from './types';

/**
 * The Dragon's Lair, floor 20 (HOUSE RULE): the real end of stage 1. Every run rolls one of the five chromatic dragons for its last floor
 * (from the floor seed: same run, same dragon). The colour picks the dragon and its brood, the guardian of the hoard door (the
 * antechamber's mini-boss), the kobold war bands, how the cave looks and which lair effects fire each round of the dragon fight.
 * Everything that can be tuned is in LAIR_TUNING (one table). Encounters: src/rules/lairEncounters.ts. Effects in a fight: src/rules/combat.ts
 * (`lairRound`), their state is `LairFx` below. Static hazards (vents, thin ice, sinking sand) are placed by src/gen/hazards.ts.
 */

export type DragonColour = 'red' | 'blue' | 'green' | 'black' | 'white';
export const DRAGON_COLOURS: readonly DragonColour[] = ['red', 'blue', 'green', 'black', 'white'];

/** A telegraphed hit: marked cells in the round it is announced, resolved at the start of the next. */
export interface StrikeSpec {
  /** Marked per round (the first round with strikes is `firstRound`). */
  count: number;
  /** 0: the cell only; 1: the cell and the 8 around it. */
  radius: number;
  dice: string;
  element: DamageType;
  /** Dexterity save, DC = dcBase. */
  dc: number;
  label: string;
}

/** A lingering zone: marked in the round it appears, hurts at the start of every round from the next, for `lasts` rounds. */
export interface ZoneSpec {
  every: number;
  count: number;
  radius: number;
  lasts: number;
  maxActive: number;
  dice: string;
  element: DamageType;
  ability: 'con' | 'dex';
  dc: number;
  label: string;
}

export interface LairColourSpec {
  id: DragonColour;
  /** "Red": "The Red Dragon's Lair". */
  name: string;
  adult: string;
  young: string;
  /** Guardians of the hoard door (CR 9 to 15), one drawn from the floor seed. */
  miniBosses: string[];
  element: DamageType;
  /** What the cave looks like: multiplied into the floor and wall colours (the lair theme's own palette is the red one), and the light. */
  look: { floorTint: number; wallTint: number; light: number; fog: number; label: string };
  /** Static hazards of the boss room: counts as [min, max]. */
  vents?: { count: [number, number]; element: 'fire' | 'cold'; label: string };
  thin?: { count: [number, number]; patches: [number, number]; label: string };
  cracks?: { count: [number, number]; label: string };
  /** Dynamic effects each round of the fight (besides the common stalactites and tremors). */
  strike?: StrikeSpec;
  zone?: ZoneSpec;
  /** One line for the intro and the help. */
  blurb: string;
}

export const LAIR_TUNING = {
  enabled: true,
  /** Effects start at this combat round (round 1 is the opening, and only the first round of a fight can be an ambush). */
  firstRound: 2,
  /** The brood: young dragons of the adult's colour fighting beside it (one or two, by the floor's dice). */
  brood: [1, 2] as [number, number],
  /** HOUSE RULE: the adult dragon in its own lair has this many times its printed hit points. */
  adultHpFactor: 1.15,
  /** HOUSE RULE: in the lair the dragon takes `extra` more legendary actions a round (the SRD has three, the game normally one), weighs a condition as `conditionValue` points of damage (a Wisdom-save Command or Fear beats a Rend) and aims at the hero before the companion. */
  legendary: { extra: 1, conditionValue: 40 },
  /** HOUSE RULE: Frightful Presence as a legendary option of every lair dragon (a cone of `size` cells, Wisdom save). */
  presence: { dc: 21, size: 8 },
  /** Common effects of every colour. */
  stalactite: { count: 5, radius: 1, dice: '8d10', element: 'bludgeoning', dc: 20, label: 'falling stalactite' } as StrikeSpec,
  tremor: { chance: 0.22, fromRound: 3, dc: 20 },
  /** Cells of an effect are drawn on a hero-side creature's own cell with this chance, otherwise within `scatter` cells of it (inside the room). */
  aimChance: 0.7,
  scatter: 2,
  colours: {
    red: {
      id: 'red',
      name: 'Red',
      adult: 'adult_red_dragon',
      young: 'young_red_dragon',
      miniBosses: ['efreeti', 'fire_giant'],
      element: 'fire',
      look: { floorTint: 0xffe0c8, wallTint: 0xffd8c0, light: 0xff7a30, fog: 0x3a1208, label: 'volcanic' },
      vents: { count: [3, 5], element: 'fire', label: 'magma vent' },
      blurb: 'Magma vents erupt around the hoard.',
    },
    blue: {
      id: 'blue',
      name: 'Blue',
      adult: 'adult_blue_dragon',
      young: 'young_blue_dragon',
      miniBosses: ['djinni', 'storm_giant'],
      element: 'lightning',
      look: { floorTint: 0xe8d8a8, wallTint: 0xe0c890, light: 0x8fb4ff, fog: 0x2a2418, label: 'desert ruin' },
      cracks: { count: [6, 9], label: 'sinking sand' },
      strike: { count: 2, radius: 1, dice: '6d10', element: 'lightning', dc: 20, label: 'lightning strike' },
      blurb: 'Lightning strikes marked cells, and the dune sand gives way under weight.',
    },
    green: {
      id: 'green',
      name: 'Green',
      adult: 'adult_green_dragon',
      young: 'young_green_dragon',
      miniBosses: ['treant', 'guardian_naga'],
      element: 'poison',
      look: { floorTint: 0xb8d8a0, wallTint: 0xa8c890, light: 0x9be060, fog: 0x0e2a12, label: 'overgrown' },
      zone: { every: 2, count: 2, radius: 1, lasts: 3, maxActive: 3, dice: '6d8', element: 'poison', ability: 'con', dc: 20, label: 'poison fog' },
      blurb: 'Poison fog drifts over the floor and lingers.',
    },
    black: {
      id: 'black',
      name: 'Black',
      adult: 'adult_black_dragon',
      young: 'young_black_dragon',
      miniBosses: ['aboleth', 'behir'],
      element: 'acid',
      look: { floorTint: 0x8a9890, wallTint: 0x78867e, light: 0x70c090, fog: 0x0a1210, label: 'swamp' },
      zone: { every: 2, count: 2, radius: 1, lasts: 4, maxActive: 3, dice: '6d8', element: 'acid', ability: 'dex', dc: 20, label: 'acid pool' },
      blurb: 'Pools of acid seep up and linger.',
    },
    white: {
      id: 'white',
      name: 'White',
      adult: 'adult_white_dragon',
      young: 'young_white_dragon',
      miniBosses: ['remorhaz', 'ice_devil'],
      element: 'cold',
      look: { floorTint: 0xd8ecff, wallTint: 0xc8e0f8, light: 0xa8d8ff, fog: 0x1a2a3a, label: 'glacier' },
      thin: { count: [8, 12], patches: [2, 3], label: 'thin ice' },
      zone: { every: 2, count: 2, radius: 1, lasts: 3, maxActive: 3, dice: '6d8', element: 'cold', ability: 'con', dc: 20, label: 'freezing fog' },
      blurb: 'Thin ice patches and freezing fog.',
    },
  } as Record<DragonColour, LairColourSpec>,
};

/** The colour a floor-20 seed rolls. */
export function lairColourFor(floorSeed: number): DragonColour {
  const h = hashSeed(floorSeed, 'lair:colour');
  return DRAGON_COLOURS[h % DRAGON_COLOURS.length] as DragonColour;
}

export function lairSpec(colour: DragonColour): LairColourSpec {
  return LAIR_TUNING.colours[colour];
}

/** The mini-boss of the antechamber for a floor seed. */
export function lairMiniBossFor(colour: DragonColour, floorSeed: number): string {
  const list = lairSpec(colour).miniBosses;
  return list[hashSeed(floorSeed, 'lair:mini') % list.length] as string;
}

/** What the plan records about its lair: the colour and the stages. */
export interface LairInfo {
  colour: DragonColour;
  /** The dragon's room (the plan's boss room). */
  bossRoom: number;
  /** The room before it: the mini-boss guards the hoard door. */
  antechamber: number;
}

/** The title of the floor: "The Red Dragon's Lair". */
export function lairTitle(colour: DragonColour): string {
  return `The ${lairSpec(colour).name} Dragon's Lair`;
}

// ----------------------------------------------------------------------- the effects in a fight

const cheb = (a: GridPos, b: GridPos): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

export interface LairMark {
  id: number;
  kind: 'strike' | 'zone';
  /** The cells of the mark (radius already applied). */
  cells: GridPos[];
  element: DamageType;
  /** Resolves (strike) or starts hurting (zone) at the start of this round. */
  due: number;
  /** Zones: the last round that hurts. */
  until: number;
  spec: StrikeSpec | ZoneSpec;
}

/**
 * The effects at work in the fight in progress: marks that are announced (strikes, new zones), zones that linger, and a coming
 * tremor. Lives on the floor's hazards (`hazards.lair`); reset at the start of every fight.
 */
export class LairFx {
  readonly colour: DragonColour;
  readonly spec: LairColourSpec;
  /** Walkable cells of the dragon's room (the effects only run while a hero-side creature stands in it). */
  readonly cells: GridPos[];
  private readonly inRoom: Set<number>;
  private readonly width: number;
  marks: LairMark[] = [];
  tremorDue = 0;
  private nextId = 1;
  /** Counters for the balance harness and tests. */
  readonly stats = { strikes: 0, strikeHits: 0, zoneHits: 0, tremors: 0, tremorFalls: 0 };

  constructor(colour: DragonColour, cells: GridPos[], width: number) {
    this.colour = colour;
    this.spec = lairSpec(colour);
    this.cells = cells;
    this.width = width;
    this.inRoom = new Set(cells.map((p) => p.y * width + p.x));
  }

  inLair(p: GridPos): boolean {
    return this.inRoom.has(p.y * this.width + p.x);
  }

  reset(): void {
    this.marks = [];
    this.tremorDue = 0;
  }

  /** Marks that resolve at the start of `round`. */
  dueStrikes(round: number): LairMark[] {
    return this.marks.filter((m) => m.kind === 'strike' && m.due === round);
  }

  /** Zones that hurt at the start of `round`. */
  hurtingZones(round: number): LairMark[] {
    return this.marks.filter((m) => m.kind === 'zone' && m.due <= round && m.until >= round);
  }

  /** Drop what has resolved or run out before `round` is announced. */
  expire(round: number): void {
    this.marks = this.marks.filter((m) => (m.kind === 'strike' ? m.due > round : m.until > round));
  }

  activeZones(): LairMark[] {
    return this.marks.filter((m) => m.kind === 'zone');
  }

  /** The cells of this cell's mark that would hurt in the coming round: the element, or undefined when the cell is safe. */
  threatAt(p: GridPos, round: number): DamageType | undefined {
    for (const m of this.marks) {
      if (m.kind === 'strike' ? m.due !== round + 1 : m.until < round + 1) continue;
      if (m.cells.some((c) => c.x === p.x && c.y === p.y)) return m.element;
    }
    return undefined;
  }

  /** A cell within `radius` of the centre, spread out over the room's walkable cells. */
  area(centre: GridPos, radius: number, walkable: (p: GridPos) => boolean): GridPos[] {
    return this.cells.filter((p) => cheb(p, centre) <= radius && walkable(p));
  }

  /** Pick a centre near `anchor` (within `scatter` cells) inside the room; null when none. */
  centreNear(anchor: GridPos, scatter: number, rng: Rng, taken: GridPos[]): GridPos | null {
    const near = this.cells.filter((p) => cheb(p, anchor) <= scatter && !taken.some((t) => t.x === p.x && t.y === p.y));
    return near.length > 0 ? rng.pick(near) : null;
  }

  add(kind: LairMark['kind'], cells: GridPos[], element: DamageType, due: number, until: number, spec: StrikeSpec | ZoneSpec): LairMark {
    const m: LairMark = { id: this.nextId++, kind, cells, element, due, until, spec };
    this.marks.push(m);
    return m;
  }
}

/** Turn "5d10" into its parts (for the tests and the help text). */
export function averageDice(dice: string): number {
  const m = /^(\d+)d(\d+)(?:\+(\d+))?$/.exec(dice);
  if (!m) return 0;
  return Number(m[1]) * (Number(m[2]) + 1) / 2 + Number(m[3] ?? 0);
}
