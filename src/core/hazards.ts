import type { GridPos, NavGrid, ThemeId } from './types';
import type { DragonColour, LairFx } from './lair';
import { lairSpec } from './lair';

/**
 * Floor hazards for the deep floors (HOUSE RULES, first slice): erupting vents, a collapsing floor and thin ice. Everything that
 * can be tuned lives in HAZARD_TUNING (one table); placement is src/gen/hazards.ts, the rules in a fight are in
 * src/rules/combat.ts (and src/rules/hazardView.ts for what the AIs and the bot see), the glue for exploring is
 * src/game/hazards.ts. This file holds the data, the pure numbers and the mutable per-floor state.
 */

export type HazardKind = 'vent' | 'crack' | 'thinIce' | 'slime';

/** One hazard as the generator placed it (stored on the FloorPlan, so a seed always gives the same floor). */
export interface PlacedHazard {
  id: string;
  kind: HazardKind;
  pos: GridPos;
  /** Vents: what erupts. */
  element?: 'fire' | 'cold';
  /** Vents: rounds between eruptions (2 or 3) and the stagger. */
  period?: number;
  phase?: number;
  /** Thin ice: which patch it belongs to. */
  patch?: number;
  /** Slime: which patch it belongs to is `patch` as well. */
  /** Shown name ("steam vent", "brimstone vent", "thin ice", "rotten boards"). */
  label: string;
}

/** What one theme gets: counts as [min, max] per floor. A missing entry means none. */
export interface ThemeHazards {
  vents?: { count: [number, number]; element: 'fire' | 'cold'; label: string };
  /** `nearChasm`: cracked tiles prefer cells next to a chasm (edges), then any open floor in a room. */
  cracks?: { count: [number, number]; label: string };
  thin?: { count: [number, number]; patches: [number, number]; label: string };
  /** Green slime patches: `patches` patches of `size` cells each, from `HAZARD_TUNING.slime.minDepth`. */
  slime?: { patches: [number, number]; size: [number, number]; label: string };
}

export const HAZARD_TUNING = {
  /** Master switch: off, no floor has any hazard (floors are generated exactly as before). */
  enabled: true,
  /** Floors shallower than this never get hazards, whatever their theme. */
  minDepth: 10,
  /** Per theme. Fixed run themes for floors 10+: library 10-11, foundry 12-13, ice 14-15, ruin 16-17, hell 18-19, lair 20. */
  themes: {
    foundry: { vents: { count: [3, 6], element: 'fire', label: 'steam vent' } },
    hell: { vents: { count: [3, 6], element: 'fire', label: 'brimstone vent' } },
    ice: { thin: { count: [6, 14], patches: [2, 4], label: 'thin ice' } },
    ruin: { cracks: { count: [4, 10], label: 'cracked flagstone' } },
    depths: { cracks: { count: [3, 6], label: 'cracked ledge' } },
    // Off by default (counts of zero): library cracks, frost geysers on the ice floors, rotten boards over the marsh.
    library: { cracks: { count: [0, 0], label: 'cracked flagstone' } },
    marsh: { thin: { count: [0, 0], patches: [2, 3], label: 'rotten boards' } },
  } as Partial<Record<ThemeId, ThemeHazards>>,
  vent: {
    /** Dexterity save DC: base + floor(depth / dcDepthDiv). */
    dcBase: 13,
    dcDepthDiv: 4,
    /** Dice (d6) of an eruption: floor(depth / diceDepthDiv), at least 1, at most maxDice, times `damageScale`. */
    diceDepthDiv: 2,
    maxDice: 12,
    damageScale: 1,
    /** Rounds between eruptions are drawn from this list, each vent with its own stagger. */
    periods: [2, 3] as number[],
    /** An eruption hits the vent's cell and every cell within this many (8-way). */
    radius: 1,
    /** The first round an eruption can happen (round 1 only shows the glow). */
    firstRound: 2,
  },
  crack: {
    /** Passive Perception or Investigation needed to notice a cracked tile or thin ice: base + floor(depth / noticeDepthDiv). */
    noticeBase: 12,
    noticeDepthDiv: 3,
    /** A tile gives way under a Large or bigger creature that ends a move on it. */
    largeTriggers: true,
    /** Under any creature that is shoved or pushed onto it. */
    shoveTriggers: true,
    /** When a thunder effect hits it. */
    thunderTriggers: true,
  },
  thin: {
    /** Strength (Athletics) DC to climb out: base + floor(depth / escapeDepthDiv). */
    escapeBase: 12,
    escapeDepthDiv: 4,
    /** Cold damage at the start of each of the creature's turns in the water: floor(depth / coldDepthDiv) d6, at least 1. */
    coldDepthDiv: 4,
    coldScale: 1,
  },
  /**
   * Green slime (HOUSE RULE, adapted from the DMG's green slime): a patch of corrosive ooze on the floor, in plain sight. Difficult terrain
   * (2 movement a cell); a creature that steps onto it, is shoved onto it or starts its turn in it makes a Dexterity save and takes
   * `dice`d10 acid, half on a save (once a turn for each creature). Fliers, hoverers, oozes and acid-immune creatures are not touched.
   * DMG departure: the real slime is a creature that eats metal and wood and clings; here it is a floor patch that only burns.
   * Unlike the deep-floor hazards it starts early, in damp or ooze-friendly themes, and is never hidden.
   */
  slime: {
    minDepth: 2,
    dcBase: 10,
    dcDepthDiv: 6,
    /** Dice (d10): 1 + floor(depth / diceDepthDiv), at most maxDice. */
    diceDepthDiv: 6,
    maxDice: 4,
    themes: {
      sewers: { patches: [1, 2], size: [2, 4], label: 'green slime' },
      depths: { patches: [1, 2], size: [2, 4], label: 'green slime' },
      fungal: { patches: [1, 2], size: [2, 4], label: 'green slime' },
      marsh: { patches: [1, 2], size: [2, 3], label: 'green slime' },
      warrens: { patches: [1, 1], size: [2, 3], label: 'green slime' },
      crypt: { patches: [1, 1], size: [2, 3], label: 'green slime' },
    } as Partial<Record<ThemeId, NonNullable<ThemeHazards['slime']>>>,
  },
  /** How close (cells, with line of sight) a hidden cracked tile or thin ice must be before the hero gets to notice it. */
  detectRange: 4,
};

/** True when floor hazards may be placed on this floor at all. */
export function hazardsFor(depth: number, theme: ThemeId, lairColour?: DragonColour): ThemeHazards | null {
  if (!HAZARD_TUNING.enabled || depth < HAZARD_TUNING.minDepth) return null;
  // The final floor: the dragon's colour decides (the lair's own vents, thin ice or sinking sand).
  if (lairColour) {
    const s = lairSpec(lairColour);
    return s.vents || s.thin || s.cracks ? { ...(s.vents ? { vents: s.vents } : {}), ...(s.thin ? { thin: s.thin } : {}), ...(s.cracks ? { cracks: s.cracks } : {}) } : null;
  }
  return HAZARD_TUNING.themes[theme] ?? null;
}

/** The slime spec of a floor (floors 2+, the themes listed; never the dragon's lair), or null. */
export function slimeFor(depth: number, theme: ThemeId, lairColour?: DragonColour): ThemeHazards['slime'] | null {
  if (!HAZARD_TUNING.enabled || lairColour || depth < HAZARD_TUNING.slime.minDepth) return null;
  return HAZARD_TUNING.slime.themes[theme] ?? null;
}

/** Hazards that are never hidden: vents and slime (the rest have to be noticed). */
export function isOpenHazard(h: Pick<PlacedHazard, 'kind'>): boolean {
  return h.kind === 'vent' || h.kind === 'slime';
}

export function slimeDc(depth: number): number {
  return HAZARD_TUNING.slime.dcBase + Math.floor(depth / HAZARD_TUNING.slime.dcDepthDiv);
}
export function slimeDice(depth: number): number {
  const t = HAZARD_TUNING.slime;
  return Math.max(1, Math.min(t.maxDice, 1 + Math.floor(depth / t.diceDepthDiv)));
}

// ----------------------------------------------------------------------- numbers

export function ventDc(depth: number): number {
  return HAZARD_TUNING.vent.dcBase + Math.floor(depth / HAZARD_TUNING.vent.dcDepthDiv);
}
export function ventDice(depth: number): number {
  const v = HAZARD_TUNING.vent;
  return Math.max(1, Math.min(v.maxDice, Math.round(Math.floor(depth / v.diceDepthDiv) * v.damageScale)));
}
export function noticeDc(depth: number): number {
  return HAZARD_TUNING.crack.noticeBase + Math.floor(depth / HAZARD_TUNING.crack.noticeDepthDiv);
}
export function iceEscapeDc(depth: number): number {
  return HAZARD_TUNING.thin.escapeBase + Math.floor(depth / HAZARD_TUNING.thin.escapeDepthDiv);
}
export function iceColdDice(depth: number): number {
  return Math.max(1, Math.round(Math.floor(depth / HAZARD_TUNING.thin.coldDepthDiv) * HAZARD_TUNING.thin.coldScale));
}

/** The round at whose START the vent erupts (round r erupts when r >= firstRound and (r + phase) % period == 0). */
export function ventErupts(v: Pick<PlacedHazard, 'period' | 'phase'>, round: number): boolean {
  const period = v.period ?? 2;
  return round >= HAZARD_TUNING.vent.firstRound && (round + (v.phase ?? 0)) % period === 0;
}

/** During `round` the vent glows (it erupts at the start of the next round). Combat rounds only (round 1 and up). */
export function ventPrimed(v: Pick<PlacedHazard, 'period' | 'phase'>, round: number): boolean {
  return round >= 1 && ventErupts(v, round + 1);
}

const cheb = (a: GridPos, b: GridPos): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

// ----------------------------------------------------------------------- state

/**
 * The hazards of the floor in play: the placed list plus what has happened (noticed, collapsed, broken). One per floor entry,
 * attached to the nav grid (`nav.hazards`) so the rules and the AIs reach it from the nav they already have.
 */
export class FloorHazards {
  readonly depth: number;
  readonly list: readonly PlacedHazard[];
  /** The combat round in progress (0 outside a fight and during the hero's free ambush turn). */
  round = 0;
  /** Vents only erupt (and glow) during a fight. */
  inCombat = false;
  /** Cracked tiles and thin ice the hero has noticed. */
  readonly spotted = new Set<string>();
  /** Ids already tested for noticing (one roll per hazard). */
  readonly checked = new Set<string>();
  /** Collapsed tiles and broken ice: they are chasm or water cells now. */
  readonly gone = new Set<string>();
  /** Counters for the balance harness and tests: what the hazards did this floor. */
  /** The dragon's lair effects (floor 20 only): see src/core/lair.ts. */
  lair?: LairFx;
  readonly stats = { eruptions: 0, eruptionHits: 0, collapses: 0, collapseFalls: 0, iceBreaks: 0, shoves: 0, monsterShoves: 0, climbOuts: 0, slimeHits: 0 };
  private readonly byCell = new Map<number, PlacedHazard>();
  private nav: NavGrid | null = null;
  private width: number;

  constructor(list: readonly PlacedHazard[], width: number, depth: number) {
    this.list = list;
    this.width = width;
    this.depth = depth;
    for (const h of list) {
      this.byCell.set(h.pos.y * width + h.pos.x, h);
      if (h.kind === 'slime') this.spotted.add(h.id);
    }
  }

  /** Connect the nav grid whose cells collapse and break (called by createNavGrid). */
  bind(nav: NavGrid): void {
    this.nav = nav;
    for (const h of this.list) if (this.gone.has(h.id)) this.convert(h);
  }

  private convert(h: PlacedHazard): void {
    this.nav?.convertCell?.(h.pos, h.kind === 'crack' ? 'chasm' : 'water');
  }

  private unconvert(h: PlacedHazard): void {
    this.nav?.convertCell?.(h.pos, 'plain');
  }

  /** The hazard on a cell (live or gone). */
  anyAt(p: GridPos): PlacedHazard | undefined {
    return this.byCell.get(p.y * this.width + p.x);
  }

  /** The hazard on a cell that is still there (a vent, an intact tile, unbroken ice). */
  at(p: GridPos): PlacedHazard | undefined {
    const h = this.anyAt(p);
    return h && !this.gone.has(h.id) ? h : undefined;
  }

  vents(): PlacedHazard[] {
    return this.list.filter((h) => h.kind === 'vent');
  }

  /** Slime on a cell, if any. */
  slimeAt(p: GridPos): PlacedHazard | undefined {
    const h = this.at(p);
    return h && h.kind === 'slime' ? h : undefined;
  }

  /** What would give way under a creature ending a move on the cell: 'crack' or 'thinIce'. */
  fragileAt(p: GridPos): 'crack' | 'thinIce' | null {
    const h = this.at(p);
    return h && (h.kind === 'crack' || h.kind === 'thinIce') ? h.kind : null;
  }

  /** Mark a tile collapsed or ice broken, and turn the nav cell into a chasm or water. */
  breakAt(p: GridPos): PlacedHazard | undefined {
    const h = this.at(p);
    if (!h || (h.kind !== 'crack' && h.kind !== 'thinIce')) return undefined;
    this.gone.add(h.id);
    this.spotted.add(h.id);
    this.convert(h);
    return h;
  }

  /** The cells an eruption of this vent covers: its own cell and the walkable ones around it. */
  zone(v: PlacedHazard): GridPos[] {
    const r = HAZARD_TUNING.vent.radius;
    const out: GridPos[] = [];
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const p = { x: v.pos.x + dx, y: v.pos.y + dy };
        if (!this.nav || (this.nav.inBounds(p) && (this.nav.isWalkable(p) || (dx === 0 && dy === 0)))) out.push(p);
      }
    }
    return out;
  }

  /** Vents that erupt at the start of `round`. */
  erupting(round: number): PlacedHazard[] {
    return this.vents().filter((v) => ventErupts(v, round));
  }

  /** Vents glowing right now: in a fight, they erupt at the start of the next round. */
  primed(): PlacedHazard[] {
    return this.inCombat ? this.vents().filter((v) => ventPrimed(v, this.round)) : [];
  }

  /** The glowing vent whose eruption would reach this cell, if any. */
  threatAt(p: GridPos): PlacedHazard | undefined {
    if (!this.inCombat) return undefined;
    const r = HAZARD_TUNING.vent.radius;
    return this.vents().find((v) => ventPrimed(v, this.round) && cheb(v.pos, p) <= r);
  }

  /** Noticed by the hero (vents are always in plain sight). */
  isKnown(h: PlacedHazard): boolean {
    return isOpenHazard(h) || this.spotted.has(h.id);
  }

  /** A plain list of the ids noticed or gone, for the mid-floor snapshot: [index, bits] with bit 0 noticed, bit 1 gone. */
  snapshot(): [number, number][] {
    const out: [number, number][] = [];
    this.list.forEach((h, i) => {
      const bits = (this.spotted.has(h.id) ? 1 : 0) | (this.gone.has(h.id) ? 2 : 0) | (this.checked.has(h.id) ? 4 : 0);
      if (bits !== 0) out.push([i, bits]);
    });
    return out;
  }

  restore(state: readonly (readonly [number, number])[]): void {
    for (const h of this.list) if (this.gone.has(h.id)) this.unconvert(h);
    this.spotted.clear();
    for (const h of this.list) if (h.kind === 'slime') this.spotted.add(h.id);
    this.gone.clear();
    this.checked.clear();
    for (const [i, bits] of state) {
      const h = this.list[i];
      if (!h) continue;
      if (bits & 1) this.spotted.add(h.id);
      if (bits & 4) this.checked.add(h.id);
      if (bits & 2) {
        this.gone.add(h.id);
        this.convert(h);
      }
    }
  }
}
