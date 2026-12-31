/**
 * Shared contracts for Twenty Floors.
 *
 * This file is the seam between modules (rules, gen, render, ui, game). It
 * contains types and a few constants only: no logic. Modules import from here
 * and never from each other's internals (see docs/DESIGN.md, "Module map").
 *
 * Do not change this file from inside a module task. If a contract is wrong or
 * missing something, report it; the contract owner updates it for everyone.
 */
import type { ProjectileShape } from './projectileShape';

import type { FloorHazards, PlacedHazard } from './hazards';
import type { LairInfo } from './lair';
import type { PlacedDecal } from './decals';
import type { PlacedRug } from './rugs';
import type { PlacedHanging } from './hangings';
import type { ObjectiveView } from '../rules/objectives';

// ---------------------------------------------------------------------------
// Grid and world
// ---------------------------------------------------------------------------

/** A cell on the floor grid. `y` is the grid row and maps to world Z. */
export interface GridPos {
  x: number;
  y: number;
}

/** One grid cell is a 5-foot square. All ranges and speeds are in cells. */
export const CELL_FEET = 5;

/** Elevation is stored in integer steps; one step is half a cell (2.5 ft). */
export const ELEVATION_STEP_CELLS = 0.5;

/** Two adjacent cells are connected on foot if their elevations differ by at most this. */
export const MAX_STEP_UP = 1;

export const CellKind = {
  /** Solid rock or out of bounds. Not rendered, blocks movement and sight. */
  Void: 0,
  /** Walkable ground. */
  Floor: 1,
  /** A wall face bordering walkable space. Blocks movement and sight. */
  Wall: 2,
  /** Open pit. Blocks movement, does not block sight. */
  Chasm: 3,
  /** Shallow water. Walkable difficult terrain (costs 2). */
  Water: 4,
  /** Doorway threshold between a room and a passage. Walkable, open. */
  Door: 5,
} as const;
export type CellKind = (typeof CellKind)[keyof typeof CellKind];

export type ThemeId = 'warrens' | 'crypt' | 'depths' | 'sewers' | 'fungal' | 'hold' | 'library' | 'foundry' | 'ice' | 'ruin' | 'hell' | 'lair' | 'forest' | 'marsh' | 'peaks' | 'necropolis' | 'drowned';

export type RoomRole = 'entrance' | 'combat' | 'treasure' | 'boss' | 'passage';

export interface Room {
  id: number;
  role: RoomRole;
  /** Inclusive bounding box of the room's cells. */
  bounds: { x0: number; y0: number; x1: number; y1: number };
  /** A walkable cell near the middle of the room. */
  center: GridPos;
  /** Ids of rooms directly connected to this one. */
  neighbors: number[];
  /** Steps along the room graph from the entrance room (entrance = 0). */
  distanceFromEntrance: number;
  /**
   * For rooms with monsters: the name of the formation its spawn slots are
   * laid out in (e.g. 'shieldWall', 'ambush', 'snipers', 'camp', 'throne').
   */
  formation?: string;
  /**
   * What the room was used for, from the theme's list (e.g. 'storeroom', 'shrine', 'barracks', 'nest'); set on
   * every room but the boss hall by the dressing pass (src/gen/dress.ts). It picks the room's set dressing, its
   * density and a bias on its light colour; later features may read it too.
   */
  purpose?: string;
}

export type SpawnRole = 'monster' | 'boss' | 'chest';

/** A candidate position for something to be placed by the encounter builder. */
export interface SpawnSlot {
  pos: GridPos;
  roomId: number;
  role: SpawnRole;
  /** For monster and boss slots: the part this position plays in the room's formation. */
  post?: SpawnPost;
}

export interface PropPlacement {
  /** Prop type key, resolved by the renderer (e.g. 'pillar', 'rubble', 'torch', 'sarcophagus'). */
  type: string;
  pos: GridPos;
  /** Rotation around the vertical axis, in quarter turns (0..3). */
  rotation: number;
  /** True if the prop occupies its cell (the cell is then not walkable). */
  blocking: boolean;
  /** Drawing scale (default 1). The compact landmark variant and clustered groups (hero larger, satellites smaller; see composition.ts) set it. */
  scale?: number;
}

/**
 * A searchable cache: one of the floor's props (a crate, a sack, a desk, a coffin...) that holds something. Fixed by the floor seed
 * (src/gen/caches.ts). The hero only notices it when passive Perception reaches `dc`; nothing here changes when it is searched
 * (that is game state, src/game/search.ts). `trap` is a TrapId from src/data/traps.ts (a small one).
 */
export interface CachePlacement {
  /** The prop's cell. */
  pos: GridPos;
  /** The prop type it is hidden in ('crate', 'sack', 'desk'...). */
  prop: string;
  /** Hide DC: passive Perception must reach it to notice the cache, and the Investigation check to search it must too. */
  dc: number;
  /** An easy one (DC 8): lying in plain sight. */
  obvious: boolean;
  /** A trap rigged to it (a TrapId), undetected until the hero's passive Perception beats the trap's own DC. */
  trap?: string;
  /** HOUSE RULE (boss kits, src/rules/bossKits.ts): this cache holds the floor boss's bane item, always found, with a note naming the danger. */
  bane?: { item: string; kit: string };
}

/**
 * Where the floor's key is earned (src/gen/lock.ts), always in plain sight: a guard room (a combat room; when its last enemy falls a
 * small key chest appears at `chest`) or a key-carrier (one foe of the combat room `room` wears the key, and drops it when it dies).
 * Either room can be reached with the door shut.
 */
export type KeySource = { in: 'guard'; room: number; chest: GridPos } | { in: 'carrier'; room: number };

/**
 * The floor's lock (src/gen/lock.ts): a locked door over the doorway of a room, until the hero opens it with the floor's key (or forces
 * it). At most one per floor; floors 1 and 20 have none. Fixed by the floor seed. `kind` 'vault': a small dead-end treasure room off the
 * route (the vault chest stands inside); 'boss': the boss room itself, whose stairs are beyond the door.
 */
export interface LockedRoom {
  kind: 'vault' | 'boss';
  /** The sealed room's id. */
  room: number;
  /** The doorway cells (floor cells of the room itself) the door fills: blocked, and blocking sight, until it is opened. */
  gate: GridPos[];
  /** Vault: where the vault chest stands inside (the room's ordinary chest is still there too). Absent on a boss door. */
  chest?: GridPos;
  /** Where the key is earned. */
  key: KeySource;
  /** The Strength (Athletics) DC to force the door instead. */
  forceDc: number;
}

export interface LightPlacement {
  pos: GridPos;
  /** 0xRRGGBB */
  color: number;
  /** Relative brightness, about 0.5 to 2. */
  intensity: number;
  /** Radius in cells. */
  radius: number;
}

/**
 * A generated dungeon floor. Fully determined by (seed, depth, theme), so save
 * games store only those and regenerate the plan.
 *
 * Per-cell arrays are row-major: index = y * width + x.
 */
export interface FloorPlan {
  seed: number;
  /** 1-based floor number (1..20). */
  depth: number;
  theme: ThemeId;
  width: number;
  height: number;
  /** What this floor's Chasm cells are: an open drop (default) or lava. */
  chasmHazard?: 'fall' | 'lava';
  /** What this floor's Water cells are: shallow water (default) or ice. */
  waterHazard?: 'water' | 'ice';
  /** CellKind per cell. */
  kinds: Uint8Array;
  /** Elevation step per cell (meaningful for non-Void cells). */
  elevation: Int8Array;
  /** Room id per cell, or -1 for cells that belong to no room. */
  roomIds: Int16Array;
  rooms: Room[];
  /** Where the player arrives. Always walkable, in the 'entrance' room. */
  entrance: GridPos;
  /** The stairs down. Always walkable, in or beyond the 'boss' room. */
  exit: GridPos;
  spawns: SpawnSlot[];
  props: PropPlacement[];
  lights: LightPlacement[];
  /**
   * Safe rest sites: the only places the hero can take a LONG rest (full
   * heal), each usable once. Exactly two per floor, in order along the route: the first
   * about midway along the main path, the second on the approach to the boss
   * room. Each is a walkable, non-Door cell with no prop and no spawn slot, in
   * a spot no monster starts near (a passage alcove or a monster-free nook),
   * reachable from the entrance without passing through the boss room. The
   * game places a 'rest_site' entity on the cell (so the cell itself becomes
   * occupied); the hero rests from an adjacent cell.
   */
  restSpots: GridPos[];
  /**
   * Floor hazards of the deep floors (src/core/hazards.ts, placed by src/gen/hazards.ts): erupting vents, cracked tiles that
   * collapse and thin ice. Absent on floors that have none (floors 1-9, themes without them, or the switch off).
   */
  hazards?: PlacedHazard[];
  /** Searchable caches (src/gen/caches.ts): 3 to 5 props that hold gold and supplies. Absent on a floor with none. */
  caches?: CachePlacement[];
  /**
   * Floor rugs (src/core/rugs.ts, placed by src/gen/rugs.ts): flat textured cut-outs on level floor. Pure decoration: they never block
   * movement or sight. Absent on floors without any.
   */
  rugs?: PlacedRug[];
  /** Wall hangings (src/core/hangings.ts, placed by src/gen/hangings.ts): painted banners, cloths and shields on wall faces of hold, crypt and library floors. Pure decoration. Absent on floors without any. */
  hangings?: PlacedHanging[];
  /** Floor decals (src/core/decals.ts, placed by src/gen/decals.ts and dressEncounters): painted stains and marks on the floor. Pure decoration. */
  decals?: PlacedDecal[];
  /**
   * The final floor (floor 20, theme lair): the dragon's colour and the stages (src/core/lair.ts). Set by the generator; absent on every
   * other floor.
   */
  lair?: LairInfo;
  /** Cells of loose clutter that src/gen/compose.ts took off the floor; the trap pass still treats them as occupied, so a cosmetic pass never moves a trap. Not part of any save. */
  clutterCleared?: number[];
  /** Difficult terrain (src/gen/difficult.ts): sorted cell indices (y * width + x) of floor cells under rubble, undergrowth, drifts or webs. They cost 2 movement (buildCost). Regenerated from the seed, never saved. Absent: none. */
  difficult?: number[];
  /** The locked side room and where its key is (src/gen/lock.ts). Absent on a floor with none. */
  lock?: LockedRoom;
  /**
   * HOUSE RULE (parley, src/gen/parley.ts): the key-carrier of this floor offers a game of knights and knaves instead of a fight, and the
   * boss's bane is not placed. Decided from the seed (and only on a floor whose key is carried by a foe). Absent: an ordinary floor.
   */
  parley?: boolean;
}

/**
 * What a cell does to a creature. 'fall': a pit or open drop; a creature
 * forced into it takes falling damage and climbs back out at the edge.
 * 'lava': the same, as fire damage. 'water': shallow water, difficult
 * terrain. 'ice': slippery; a creature pushed across it slides one cell
 * further.
 */
export type Hazard = 'none' | 'fall' | 'lava' | 'water' | 'ice';

/** Where a formation wants a monster to stand, used to match monsters to spawn slots by tactic. */
export type SpawnPost =
  /** Holding the line between the entrance and the rest. */
  | 'front'
  /** Behind the line, with a view of the approach. */
  | 'back'
  /** Off to a side, to come at intruders from an angle. */
  | 'flank'
  /** On a ledge, dais or far side of a gap. */
  | 'high'
  /** Out of sight from the doorways until intruders are close. */
  | 'hidden'
  /** Beside a doorway, bridge end or other chokepoint. */
  | 'guard'
  /** Next to the boss or the room's centrepiece. */
  | 'escort';

/** How a monster fights; decides its post in a formation and its behaviour. */
export type MonsterTactic =
  /** Walks up and hits hard; shoves enemies into hazards when it can. */
  | 'brute'
  /** Fast and evasive: flanks, strikes and withdraws. */
  | 'skirmisher'
  /** Keeps its distance, uses cover and high ground. */
  | 'archer'
  /** Spells and area effects from the back. */
  | 'caster'
  /** Stays behind its guards and directs; dangerous when cornered. */
  | 'leader'
  /** A support caster: hangs back behind its allies, locks down or weakens the hero and buffs its side, attacks last. */
  | 'controller'
  /** Waits unseen and ambushes. */
  | 'lurker'
  /** Holds a chokepoint and does not chase far. */
  | 'guard';

/** Movement and sight queries over a floor. Implemented in src/gen/nav.ts. */
export interface NavGrid {
  readonly width: number;
  readonly height: number;
  inBounds(p: GridPos): boolean;
  /** True if a creature can stand here (ignores other creatures). */
  isWalkable(p: GridPos): boolean;
  /**
   * Cost in movement cells to step between two adjacent cells (8-way), or
   * Infinity if the step is not allowed (blocked, too steep, or a diagonal
   * that would cut a wall corner). Entering Water costs 2, otherwise 1.
   */
  stepCost(from: GridPos, to: GridPos): number;
  /** True if sight is unobstructed between the centers of two cells. Props never block sight. */
  hasLineOfSight(a: GridPos, b: GridPos): boolean;
  /** Elevation step at a cell. */
  elevationAt(p: GridPos): number;
  /** The hazard a cell is, for any in-bounds cell (walkable or not). */
  hazardAt(p: GridPos): Hazard;
  /**
   * Cover a creature at `target` has against an attack from `attacker`, as
   * the SRD's bonus to Armor Class and Dexterity saves: 0 (none), 2 (half
   * cover: a blocking prop or a wall corner partly in the way) or 5
   * (three-quarters cover). Only meaningful when there is line of sight.
   */
  coverBetween(attacker: GridPos, target: GridPos): 0 | 2 | 5;
  /**
   * Whether the cell holds something that hurts a creature thrown against it:
   * 'fire' (a campfire, brazier, forge) or 'spikes' (stalagmites, ice spikes,
   * crystals, a weapon rack, a palisade). Such cells are not walkable; a
   * creature pushed into one stops short and takes damage.
   */
  obstacleAt?(p: GridPos): 'none' | 'fire' | 'spikes';
  /**
   * Cheapest path from `from` to `to`, excluding `from` and including `to`,
   * or null if unreachable. `blocked` marks cells that cannot be entered
   * (typically other creatures).
   */
  findPath(
    from: GridPos,
    to: GridPos,
    opts?: { blocked?: (p: GridPos) => boolean; maxCost?: number },
  ): GridPos[] | null;
  /** All cells reachable from `from` within `budget` movement, with their cost. */
  reachable(
    from: GridPos,
    budget: number,
    opts?: { blocked?: (p: GridPos) => boolean },
  ): ReachableCell[];
  /** The floor's hazards in play (vents, cracked tiles, thin ice), when it has any. */
  hazards?: FloorHazards;
  /**
   * Turn a cell into an open chasm (a collapsed tile) or open water (broken ice) on THIS grid only: the plan is untouched.
   * Only grids made by `createNavGrid` have it.
   */
  convertCell?(p: GridPos, to: 'chasm' | 'water' | 'plain'): void;
  /** HOUSE RULE (flight): whether the ceiling over this cell is too low to be aloft (src/rules/flight.ts). Absent on hand-made grids: never low. */
  lowCeilingAt?(p: GridPos): boolean;
  /** The walkable cells of the floor's boss room (for lair actions), when the plan has one. */
  readonly bossRoomCells?: readonly GridPos[];
  /** Make these cells difficult terrain (cost 2) or ordinary again, on THIS grid only (lair actions: slick ice, roots, slime). */
  setSlow?(cells: readonly GridPos[], on: boolean): void;
  /**
   * Close (true) or open (false) a locked door over these cells on THIS grid only: closed, they are neither walkable nor see-through
   * (the cells themselves can still be seen from outside). Only grids made by `createNavGrid` have it.
   */
  setGate?(cells: readonly GridPos[], closed: boolean): void;
}

export interface ReachableCell {
  pos: GridPos;
  cost: number;
}

// ---------------------------------------------------------------------------
// Rules: creatures, actions, conditions
// ---------------------------------------------------------------------------

export type Ability = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
export type AbilityScores = Record<Ability, number>;

export type DamageType =
  | 'acid'
  | 'bludgeoning'
  | 'cold'
  | 'fire'
  | 'force'
  | 'lightning'
  | 'necrotic'
  | 'piercing'
  | 'poison'
  | 'psychic'
  | 'radiant'
  | 'slashing'
  | 'thunder';

export type Condition =
  | 'blinded'
  /** Carries only `ongoing` fire damage (HOUSE RULE save-ends in the monster data); no other penalty. */
  | 'burning'
  | 'charmed'
  /** Each turn it rolls a d10: wanders, does nothing, lashes out at a random creature in reach, or acts normally (combat.ts startTurn). */
  | 'confused'
  | 'frightened'
  | 'grappled'
  | 'incapacitated'
  | 'invisible'
  | 'paralyzed'
  | 'petrified'
  | 'poisoned'
  | 'prone'
  | 'restrained'
  | 'slowed'
  | 'stunned'
  | 'unconscious'
  /** Took the Dodge action: attacks against it have disadvantage until its next turn. */
  | 'dodging'
  /** Took the Disengage action: its movement provokes no opportunity attacks this turn. */
  | 'disengaged'
  /** Faerie Fire: outlined in light; attack rolls against it have advantage, and it gains nothing from being invisible. */
  | 'outlined';

export type Size = 'tiny' | 'small' | 'medium' | 'large' | 'huge';
/** 'object': an attackable thing (a keg, a jar, an egg sac; src/core/objects.ts). It takes no turns, is no enemy and is not in the initiative; only the hero's side may target it. */
export type Faction = 'player' | 'ally' | 'enemy' | 'object';
export type ActionCost = 'action' | 'bonus' | 'reaction' | 'free';

export type Skill =
  | 'acrobatics'
  | 'animalHandling'
  | 'arcana'
  | 'athletics'
  | 'deception'
  | 'history'
  | 'insight'
  | 'intimidation'
  | 'investigation'
  | 'medicine'
  | 'nature'
  | 'perception'
  | 'performance'
  | 'persuasion'
  | 'religion'
  | 'sleightOfHand'
  | 'stealth'
  | 'survival';

/** Dice notation: "1d8", "2d6+3", "1d4-1", or a flat number as a string ("5"). */
export type Dice = string;

export interface DamagePart {
  dice: Dice;
  type: DamageType;
}

export type Targeting =
  | { kind: 'self' }
  | {
      kind: 'creature';
      /** True for melee (uses reach); false for ranged. */
      melee: boolean;
      /** Reach or normal range, in cells. */
      range: number;
      /** Long range in cells (attacks beyond `range` have disadvantage). */
      longRange?: number;
      /** True if the action targets allies/self rather than enemies. */
      friendly?: boolean;
    }
  | {
      kind: 'point';
      /** How far away the origin point can be, in cells (0 = centered on self). */
      range: number;
      area: { shape: 'sphere' | 'cone' | 'line'; size: number };
    };

/**
 * A data-driven action: everything a creature can do on its turn. All bonuses
 * and DCs are final numbers. For monsters they come straight from the stat
 * block; for the player the rules engine derives them from the character sheet.
 */
export interface ActionDef {
  id: string;
  name: string;
  /** One or two sentences shown in the tooltip. */
  description: string;
  /** Icon key for the action bar (the UI falls back to a generic glyph). */
  icon?: string;
  cost: ActionCost;
  targeting: Targeting;
  /** Attack roll against AC with this total bonus. */
  attack?: { bonus: number };
  /** Targets make a saving throw instead of (or after) the attack roll. */
  save?: { ability: Ability; dc: number; halfOnSave: boolean };
  damage?: DamagePart[];
  heal?: Dice;
  /** Condition applied on a hit or failed save. */
  applies?: {
    condition: Condition;
    /** Rounds it lasts; omitted means until removed. */
    rounds?: number;
    /** If set, the target repeats this save at the end of each of its turns to end it. */
    saveEnds?: { ability: Ability; dc: number };
    /**
     * Two-stage effects (Petrifying Gaze): used with `saveEnds`. At the end-of-turn save a success ends the condition as
     * usual; a failure replaces it with this condition, which has no save.
     */
    thenOnFail?: { condition: Condition };
    ongoing?: OngoingDamage;
  };
  /**
   * Further conditions from the same hit or failed save (no extra roll), same entry shape as `applies`.
   * Each ends by its own `rounds`/`saveEnds`; `endsWith: true` also ends it the moment `applies` ends on that
   * target, however that happens ("Restrained until the grapple ends").
   */
  alsoApplies?: Array<{
    condition: Condition;
    rounds?: number;
    saveEnds?: { ability: Ability; dc: number };
    endsWith?: boolean;
    ongoing?: OngoingDamage;
  }>;
  /** Consumes this much of a named resource pool on the creature. */
  uses?: { resource: string; amount: number };
  /** Monster recharge: usable again when a d6 rolled at turn start is >= this. */
  recharge?: number;
  /** Execute these other action ids in order (monster Multiattack). */
  multiattack?: string[];
  /**
   * Ids of special effects implemented in code by the rules engine, for
   * anything the fields above cannot express (e.g. 'dash', 'disengage',
   * 'dodge', 'secondWind', 'actionSurge').
   */
  effects?: string[];
  /**
   * Costs a spell slot (see src/rules/slots.ts): the lowest unspent slot of at least `level` is spent when the action is
   * used. Replaces `uses` for slot spells. A caster with no such slot left cannot use it.
   */
  slot?: { level: number };
  /**
   * Upcasting by the slot actually spent (combat.ts `upcastAction`), only when it is above `slot.level`: per level above, `dice` more
   * dice of the first damage part (or of the healing), `darts` more Magic Missile darts, `rays` more Scorching Rays, `aid` more Aid hit points.
   */
  upcast?: UpcastDef;
  /** 'more': the HUD lists it under the "More" menu instead of on the action bar. */
  menu?: 'more';
}

/** How the hero's automatic riders (Divine Smite, Hunter's Mark) decide when to fire. Stored per hero (PlayerCharacter.riderPolicy). */
export type RiderPolicy = 'smart' | 'always' | 'off';

/**
 * An automatic rider: a spell-like extra that fires by itself on a trigger instead of being picked from the action bar.
 * Declared on a class feature (ClassFeature.rider, active from that feature's level) and played by the combat engine,
 * so it works headless too. A later feature may declare the same `id` again to replace the rider (a bigger die).
 */
export interface RiderDef {
  /** Stable key: the policy is stored under it and it names the chip. */
  id: string;
  /** Short chip label, e.g. "Smite" gives "Smite: Smart". */
  name: string;
  /** The spell's own name for the log and the concentration line ("Hunter's Mark"); defaults to `name`. */
  spell?: string;
  /** 'onHit': after a hit (not on the hero's reactions). 'onAttackTarget': before the attack roll against a creature. */
  trigger: 'onHit' | 'onAttackTarget';
  /** 'bonus': it takes the bonus action. 'free': it takes no action (Eldritch Smite, once per turn). */
  cost: 'bonus' | 'free';
  /** Slot choice: 'lowest' slot that fits; 'highestOnCritBoss' also takes the highest slot on a critical hit against a boss. Omitted: no slot. */
  slot?: 'lowest' | 'highestOnCritBoss';
  /** Lowest slot level it can use (default 1). */
  slotLevel?: number;
  /** Auto policy of a smite: this many slots (of its level or higher) are kept unless the hit is a critical hit or against a boss (default 1: the last one). */
  keep?: number;
  /** Resource pool (class resourcesAt) whose uses are spent before any slot. */
  freeUses?: string;
  effect:
    | {
        /** Extra damage dice now: `dice` plus `perSlotLevel` for each slot level above `slotLevel`, plus `versusDice` against `versus` creature types. Melee weapon hits only. */
        kind: 'smiteDice';
        dice: string;
        perSlotLevel: string;
        damageType: DamageType;
        versus?: string[];
        versusDice?: string;
      }
    | {
        /** Mark a creature (concentration): `dice` extra damage on every weapon hit against it; the mark moves when it dies. */
        kind: 'mark';
        dice: string;
        damageType: DamageType;
        /** Damage never breaks the concentration (a later feature; the combat flag `markUnbreakable` does the same). */
        unbreakable?: boolean;
        /** The extra dice ride on attack rolls of spells too (Hex: Eldritch Blast beams), not only on weapon hits. */
        spells?: boolean;
      };
}

/** A rider on a creature in a fight: its definition and the hero's policy for it. */
export interface RiderState {
  def: RiderDef;
  policy: RiderPolicy;
}

/**
 * Damage taken every turn while a condition lasts, with no save and no attack roll (resistances and immunities still
 * apply). It stops when the condition ends or its source dies. 'targetTurnStart' (default): the start of each of the
 * holder's turns; 'sourceTurnStart': the start of each of the source monster's turns.
 */
export interface OngoingDamage {
  damage: DamagePart[];
  when?: 'targetTurnStart' | 'sourceTurnStart';
}

export interface ActiveCondition {
  condition: Condition;
  /** Remaining rounds, or null for indefinite. */
  rounds: number | null;
  sourceId?: string;
  saveEnds?: { ability: Ability; dc: number };
  /** Ends as soon as this condition, from the same source, leaves the holder (ActionDef.alsoApplies endsWith). */
  endsWith?: Condition;
  /** Condition that replaces this one when the `saveEnds` save fails (see `ActionDef.applies.thenOnFail`). */
  thenOnFail?: { condition: Condition };
  /** Continuing damage while this condition lasts (see `OngoingDamage`). */
  ongoing?: OngoingDamage;
  /** An indefinite restraint (a Falling Net): the Strength check DC to break free, instead of the usual one. */
  escapeDc?: number;
}

export interface ResourcePool {
  /**
   * Display name, e.g. "Second Wind". Pools whose KEY starts with '_' are
   * internal engine flags and must never be shown to the player.
   */
  name: string;
  current: number;
  max: number;
  /** When it refills. 'floor' means only on entering a new floor. */
  refresh: 'shortRest' | 'longRest' | 'floor';
}

/** How a creature looks. Resolved by the renderer through the asset manifest. */
export interface VisualSpec {
  /** Model key in the asset manifest (e.g. 'skeleton_warrior'). Unknown keys get a procedural stand-in. */
  model: string;
  /** Uniform scale multiplier on top of the model's own scale. */
  scale?: number;
  /** 0xRRGGBB tint multiplied into the model's colors. */
  tint?: number;
  /** Extra horizontal scale (1 = as tall as wide); a stocky dwarf is wider than tall. Applied on top of `scale`. */
  widthScale?: number;
  /** 0xRRGGBB skin colour multiplied into the head mesh only (models whose head is a separate mesh). */
  headTint?: number;
  /** Hero skin tone (0xRRGGBB): the rig's skin swatch is repainted in it, so the head, hands and any bare skin follow (src/render/heroSkin.ts). */
  skin?: number;
  /** Hero hair colour (0xRRGGBB) for species whose hair is not the rig's own: scale crest, dark horned hair. */
  hair?: number;
  /** Small primitives kit-bashed onto the figure (horns, tusks, a tail). */
  parts?: VisualPart[];
  /** Rig pieces to hide, by (case-insensitive) substring of the mesh name: 'Shield', 'Hat', '_Head', 'Cape'... */
  hide?: string[];
  /** Rig body meshes (name substrings: 'Arm', 'Leg', 'Body') painted flat in `headTint`, like scales, in place of the rig's skin and cloth. */
  bare?: string[];
  /** Gear built in code and worn on a bone (src/render/accessories.ts): 'tricorne', 'bandana', 'eyepatch', 'cutlass'... */
  accessories?: string[];
  /** Fur, ears, muzzle and tail of the folk species (src/render/furFolk.ts). */
  fur?: import('./fur').FurSpec;
  /** The hero's species and chosen face: ears, horns, tail, beard, hair (src/render/heroFolk.ts). */
  folk?: import('./heroFace').FolkSpec;
  /** A long robe and mantle over a hero rig: cloth, mantle and trim colours (src/render/heroFolk.ts). */
  robe?: { cloth: number; second: number; trim: number };
  /** The hero's class colours: cape, badge, tabard, plume (src/render/liveryMesh.ts). */
  livery?: import('./livery').LiverySpec;
  /** Size of the head against the rig's own (1): below 1 for grown-up proportions. */
  headScale?: number;
  /** What a hero's gear does to the body model (src/game/heroGear.ts): colours multiplied into the torso, arms and legs, and a rarity glow on worn armour and the held weapon. */
  dress?: HeroDress;
}

/** Colour work on a humanoid hero rig; every field optional. Colours are 0xRRGGBB multiplied into the rig's own palette. */
export interface HeroDress {
  body?: number;
  arms?: number;
  legs?: number;
  /** Paint the tinted parts a flat colour instead of multiplying it into the rig's palette (leathers and cloth over a rig of another colour). */
  flat?: boolean;
  /** Rarity glow (colour) added to the body, arms and legs and any shield mesh: magic armour. */
  glow?: number;
  /** Rarity glow on the rig's own held weapon: a magic weapon. */
  weaponGlow?: number;
}

/** A low-poly primitive attached to a bone of a model. Positions and sizes are in the model's own (unscaled) units. */
export interface VisualPart {
  shape: 'cone' | 'box' | 'sphere';
  /** Which bone it rides on. */
  bone: 'head' | 'hips' | 'chest' | 'handR' | 'handL';
  pos: [number, number, number];
  /** Box: width/height/depth; cone and sphere: x = radius, y = height (cone) or y-stretch (sphere), z = z-stretch. */
  size: [number, number, number];
  /** Euler rotation in radians. */
  rot?: [number, number, number];
  color: number;
  /** Also add a copy mirrored across x (pairs: horns, tusks, ears). */
  mirror?: boolean;
  /** Self-lit share of the colour (0..1): scales and glowing things stay bright in a dark room. */
  glow?: number;
}

/**
 * Trait ids the rules engine knows how to apply. Data may only use ids from
 * this list; add to the list (and the engine) together.
 */
export type TraitId =
  | 'packTactics'
  | 'undeadFortitude'
  | 'sunlightSensitivity'
  | 'nimbleEscape'
  | 'aggressive'
  | 'spiderClimb'
  | 'amorphous'
  | 'keenSenses'
  /** HOUSE RULE (Kobold Scalewarden): allies next to this creature have half cover against attacks from farther than an adjacent cell. */
  | 'shieldWall'
  /** HOUSE RULE (Guardian): foes of low cunning that stand next to this creature favour it as their target (see `attention` in src/rules/ai.ts). */
  | 'guardian';

/** A creature in play: the player, an ally or a monster. Plain JSON-serializable data. */
export interface Creature {
  /** Unique within a floor. The player's id is always 'player'. */
  id: string;
  /** MonsterDef id, or the class id for the player. */
  defId: string;
  name: string;
  /** A named boss's epithet ("the Red-Handed"); `name` then reads "Grisk the Red-Handed" (src/rules/bossNames.ts). */
  epithet?: string;
  faction: Faction;
  pos: GridPos;
  size: Size;
  /** Character level for the player; challenge rating for monsters. */
  level: number;
  abilities: AbilityScores;
  proficiencyBonus: number;
  saveProficiencies: Ability[];
  ac: number;
  maxHp: number;
  hp: number;
  tempHp: number;
  /** Walking speed in cells per turn. */
  speed: number;
  resistances: DamageType[];
  vulnerabilities: DamageType[];
  immunities: DamageType[];
  conditionImmunities: Condition[];
  conditions: ActiveCondition[];
  traits: TraitId[];
  /** Passive start-of-turn emanations (copied from MonsterDef.auras). */
  auras?: MonsterAura[];
  /** Legendary Actions (one a round here) and Legendary Resistance; see MonsterLegendary. Copied from the stat block by instantiateMonster. */
  legendary?: MonsterLegendary;
  /** Damage types that switch off this creature's regeneration for a turn (copied from MonsterDef.regeneration). */
  regenStoppedBy?: DamageType[];
  actions: ActionDef[];
  resources: Record<string, ResourcePool>;
  /** Automatic riders the hero fights with (Divine Smite, Hunter's Mark), with the player's policy for each. */
  riders?: RiderState[];
  /** Passives of the hero's potions that also work on its companion (ItemDef.sharesWithCompanion); the combat engine puts them on the companion as the fight begins. */
  sharedPassives?: PassiveEffect[];
  visual: VisualSpec;
  dead: boolean;
  /** Set on an attackable object (faction 'object'): what it is. Present only on objects (see src/core/objects.ts). */
  object?: ObjectInfo;
  /** Left the fight alive (Dimension Door, Misty Escape): out of the fight like the dead, but not dead; the game puts it elsewhere when the fight ends. See `isAlive`. */
  away?: boolean;
  /**
   * HOUSE RULE (Downed, not dead): the hero at 0 HP with a companion still in the fight is Unconscious, not dead, and rolls
   * SRD death saving throws. Present only while down; a downed creature counts as alive (see `isAlive`).
   */
  downed?: DeathSaves;
}

/** What an attackable object is (the Creature's `defId` is its kind id in OBJECT_KINDS). */
export interface ObjectInfo {
  kind: string;
  cls: 'anchor' | 'volatile' | 'hatching' | 'sealed' | 'hidden';
  /** One line for the tooltip ("Powder keg: explodes (fire)"). */
  tip: string;
  /** Anchors: the boss (defId) this one weakens. */
  bossId?: string;
  /** Spawners: the creatures it holds (monster ids), fixed when the floor is made. */
  holds?: string[];
  /** A locked cage that holds a prisoner (a monster id) instead of beasts: out of fights only, and `holds` is empty (src/rules/cage.ts). */
  captive?: string;
}

/** SRD death saving throws of a downed creature: three successes make it stable, three failures kill it. */
export interface DeathSaves {
  successes: number;
  failures: number;
  /** Three successes: no more rolls; still unconscious at 0 HP. */
  stable: boolean;
}

// ---------------------------------------------------------------------------
// Rules: static data definitions
// ---------------------------------------------------------------------------

export type CreatureType =
  | 'aberration'
  | 'beast'
  | 'celestial'
  | 'construct'
  | 'dragon'
  | 'elemental'
  | 'fey'
  | 'fiend'
  | 'giant'
  | 'humanoid'
  | 'monstrosity'
  | 'ooze'
  | 'plant'
  | 'undead';

/** How the encounter builder uses a monster. */
export type MonsterRole = 'minion' | 'standard' | 'elite' | 'boss';

/** A monster stat block, transcribed from SRD 5.2 into game units. */
/** A passive emanation: by default creatures that start their turn within `radius` of the owner make a save or suffer the effect. */
export interface MonsterAura {
  /** Unique within the monster, e.g. 'stench'. */
  id: string;
  name: string;
  description: string;
  /** Reach in cells (5 ft each), by Chebyshev distance from the monster. */
  radius: number;
  /** Omitted: no save, the effect simply happens (the damage is then always full). */
  save?: { ability: Ability; dc: number };
  /** 'targetTurnStart' (default): a hostile creature starting its turn in reach. 'ownerTurnEnd': at the end of the owner's turn, every living hostile creature in reach. */
  trigger?: 'targetTurnStart' | 'ownerTurnEnd';
  /** On a failed save (or always, with no save). */
  applies?: { condition: Condition; rounds?: number };
  /** On a failed save (half on a success only if halfOnSave). */
  damage?: DamagePart[];
  halfOnSave?: boolean;
  /** A creature that succeeds is immune to this monster's aura for the rest of the fight (the SRD's "immune for 24 hours"). */
  immuneOnSuccess?: boolean;
  /** True for magical auras (the Spellguard Shield and Magic Resistance give advantage on the save). */
  magical?: boolean;
}

/**
 * Legendary Actions and Legendary Resistance of a stat block.
 *
 * HOUSE RULE: the SRD gives a legendary creature three uses a round (it expects four or five adventurers). Here it takes
 * ONE legendary action a round, straight after an enemy's turn, because the party is a hero and a companion.
 */
export interface MonsterLegendary {
  /** The options, in the stat block's order. Each performs one action: `use` is the id of one of the monster's ordinary actions or of one in `actions`. */
  options: { name: string; description: string; use: string }[];
  /** Actions that exist only as legendary options (Frightful Presence, a spell cast as a legendary action). Never used on the monster's own turn. */
  actions?: ActionDef[];
  /** Legendary Resistance uses per floor: a failed save becomes a success. */
  resistance?: number;
}

/**
 * One SRD lair action, as data (src/rules/lairActions.ts runs it). It is announced on one lair turn (the `area` is marked on the board and a line
 * is logged) and lands on the next, so the hero can step out. Everything after `area` is optional and stacks: a save, damage, a condition,
 * a shove, ground left behind, a summon.
 */
export interface LairAction {
  id: string;
  name: string;
  /** Logged and floated when it is announced ("Ice cracks overhead..."). */
  warn: string;
  /** Logged when it lands. */
  lands?: string;
  /** The tint of the marks and the effect. */
  element: DamageType;
  /** Where it falls: bursts around the hero's side, a line from the boss, or nowhere (a summon). */
  area?:
    | { shape: 'burst'; radius: number; count?: number }
    | { shape: 'line'; length: number }
    /** Cells in the boss's reach (a lash, a tether): a burst around the boss itself. */
    | { shape: 'around'; radius: number };
  save?: { ability: Ability; dc: number; halfOnSave?: boolean };
  damage?: { dice: Dice; type: DamageType };
  /** Applied to those who fail the save (everyone in the area when there is no save). */
  condition?: { condition: Condition; rounds: number; saveEnds?: boolean };
  /** Forced movement of those who fail the save: toward the boss (negative) or away (positive), in cells. */
  shove?: number;
  /** What the area leaves for `rounds` rounds: difficult ground, and/or a hurt or a condition for whoever starts a turn in it or steps into it. */
  ground?: { rounds: number; difficult?: boolean; slick?: boolean; save?: { ability: Ability; dc: number; halfOnSave?: boolean }; damage?: { dice: Dice; type: DamageType }; condition?: { condition: Condition; rounds: number }; label: string };
  /** A scaled spirit (src/rules/summon.ts templates) that joins the boss's side. */
  summon?: { template: string; level: number; name: string; count?: number };
}

export interface MonsterDef {
  id: string;
  name: string;
  size: Size;
  type: CreatureType;
  /** Challenge rating as a number (1/8 = 0.125, 1/4 = 0.25, 1/2 = 0.5). */
  cr: number;
  xp: number;
  ac: number;
  /** Average hit points from the stat block. */
  hp: number;
  /** Hit dice expression from the stat block, e.g. "2d8+4". */
  hpDice: Dice;
  /** Walking speed in feet, as printed. */
  speedFt: number;
  abilities: AbilityScores;
  proficiencyBonus: number;
  saveProficiencies: Ability[];
  resistances: DamageType[];
  vulnerabilities: DamageType[];
  immunities: DamageType[];
  conditionImmunities: Condition[];
  traits: TraitId[];
  /** Passive Perception as printed in the stat block's Senses line. When omitted: 10 + Wis modifier. */
  passivePerception?: number;
  /** Stealth bonus as printed in the stat block's Skills line. When omitted the monster is not trained (Dex modifier). */
  stealth?: number;
  /** Passive emanations that hit hostile creatures near the monster (Stench, Fear Aura, Fire Aura). */
  auras?: MonsterAura[];
  legendary?: MonsterLegendary;
  /** Hurt-when-hit: a creature that hits this monster with a melee attack takes the damage (Corrosive Form). Sets the same hidden pool as the Fire Shield potion. */
  retaliate?: { dice: Dice; damageType: DamageType; /** Feature label, e.g. 'Corrosive Form'. */ name?: string };
  /**
   * Fighting features the rules engine plays for any creature (src/rules/combat.ts); instantiateMonster turns them into hidden pools
   * and actions. Players get the same pools later.
   * - stunningStrike: a melee weapon hit may spend one of `uses` (per fight): Constitution save (DC) or Stunned until the end of its next turn.
   * - recklessAttack: the free Reckless Attack action (the AI uses it while it has half its hit points or more).
   * - superiority: `dice` superiority dice (die size and save DC); `maneuvers` it knows: 'menacing' (die on a weapon hit, Wisdom save or Frightened)
   *   and 'commander' (Commander's Strike: an ally's free weapon attack with the die added).
   */
  features?: {
    stunningStrike?: { dc: number; uses: number };
    recklessAttack?: boolean;
    superiority?: { dice: number; die: 'd6' | 'd8' | 'd10' | 'd12'; dc: number; maneuvers: ('menacing' | 'commander')[] };
    /** Rage (the `rage` bonus-action effect): resistance to bludgeoning, piercing and slashing and `damage` more on melee weapon hits, for the rest of the fight. The AI rages on its first turn. */
    rage?: { damage: number };
    /** Ignores difficult terrain from rubble, undergrowth and snow (the Hopling's Light Feet; a ranger's trackless step). */
    lightFeet?: boolean;
    /** Relentless: the first time a hit would drop it to 0 hit points in a fight it stays on 1 instead (no save; `uses` per fight, default 1). */
    relentless?: { uses?: number };
    /** Deflect Missiles (reaction): a ranged weapon attack that hits it deals `dice` (e.g. '1d10+10') less damage. */
    deflectMissiles?: { reduce: Dice };
    /** Cutting Words (reaction, `uses` a fight): when a creature it can see within 60 ft hits, the attack roll loses a `die`; a hit that falls under the target's AC misses. */
    cuttingWords?: { die: 'd6' | 'd8' | 'd10'; uses: number };
    /**
     * Caster-boss defences (SRD 5e Lich): `shield` (reaction, `uses` a fight: +5 AC until its next turn when that turns a hit into a miss; the engine's
     * Shield), `counterspell` (reaction, `uses` a fight: a player-side spell of level 3 or less is countered; a higher one needs a d20 + the caster's
     * Intelligence modifier against DC 10 + the spell's level) and `mistyStep` (bonus action, `uses` a fight: teleport up to 30 ft; the AI takes it to
     * leave melee for a cell with a line of sight).
     */
    shield?: { uses: number };
    counterspell?: { uses: number };
    mistyStep?: { uses: number };
    /**
     * Escape (src/rules/escape.ts; the game switches it on for one creature a floor): `dimensionDoor` (action, `uses` a fight; SRD Dimension Door,
     * or Teleport for the archmage, named by `name`): the key-holder leaves the fight for a room the hero can reach without the key, at its current
     * hit points, when it is below ESCAPES.keyholder.hpFraction of them. `mistyEscape` (SRD Vampire, Misty Escape): at 0 hit points, unless the
     * blow was radiant, it turns to mist and goes to its coffin.
     */
    dimensionDoor?: { uses: number; name?: string };
    mistyEscape?: boolean;
    /**
     * Summon Aid (generic summoner): when `trigger` is met the creature spends its action to call ONE scaled ally (see SummonSpec in
     * src/rules/summon.ts: a template at spell level `level`) that fights on its side until the fight ends, it is slain or the summoner's
     * concentration breaks (`concentration`) or the summoner dies. At most once a fight. `trigger`: 'bloodied' (at half hit points or
     * fewer) or 'start' (its first turn).
     */
    summonAid?: { trigger: 'bloodied' | 'start'; template: string; level: number; concentration: boolean; name?: string };
  };
  /**
   * Death Throe (generic; mephit-style): when the creature drops to 0 hit points it glows for a beat, then bursts. Every other creature
   * within `radius` cells (friend or foe) makes a `save` against `dc` or takes `damage` of `type` (half on a success). `after` leaves
   * something behind: 'burning' (its cell burns 1 round), 'ice' (its cell is slick ice for a few rounds), 'arc' (the burst also jumps
   * to the nearest other creature within 3 cells), 'corrode' (a failed save lowers the target's AC by 1 for the fight), 'cloud' (a 2-cell
   * haze for 1 round: Constitution save or Poisoned).
   */
  /** SRD lair actions (docs/BOSS_KITS.md, "Lair actions"): while this boss lives and fights in its boss room, one is announced each round on Initiative count 20. */
  lair?: { actions: LairAction[] };
  deathBurst?: {
    label: string;
    radius: number;
    save: Ability;
    dc: number;
    damage: Dice;
    type: DamageType;
    after?: 'burning' | 'ice' | 'arc' | 'corrode' | 'cloud';
  };
  /** Data flag for later: this creature can be talked to (no behaviour yet). */
  parley?: boolean;
  /** Regains `amount` hit points at the start of each of its turns; damage of a `stoppedBy` type switches it off for that turn. */
  regeneration?: { amount: number; stoppedBy?: DamageType[] };
  /** Ranges in cells (5 ft = 1). Attack bonuses and DCs as printed. */
  actions: ActionDef[];
  visual: VisualSpec;
  /** Themes whose encounter tables include this monster. */
  themes: ThemeId[];
  role: MonsterRole;
  /** How it fights. When omitted the rules engine infers it from the stat block. */
  tactic?: MonsterTactic;
  /** One sentence of flavor for the inspect panel. */
  description: string;
}

export type WeaponProperty =
  | 'finesse'
  | 'light'
  | 'heavy'
  | 'twoHanded'
  | 'versatile'
  | 'reach'
  | 'thrown'
  | 'ammunition'
  | 'loading';

export type ItemRarity = 'common' | 'uncommon' | 'rare' | 'veryRare' | 'legendary';

/** Where a worn magic item goes. A character has one of each, and two rings ('ring' items fill either). */
export type WornSlot = 'head' | 'neck' | 'cloak' | 'hands' | 'wrists' | 'belt' | 'feet' | 'ring';

/** How many attuned items a character can benefit from at once (SRD). */
export const ATTUNEMENT_LIMIT = 3;

/**
 * A lasting effect of an equipped (and, where required, attuned) item. Items
 * are built from these so that most need no code of their own.
 */
export type PassiveEffect =
  /** Bonus to Armor Class (Ring of Protection, Cloak of Protection). */
  | { type: 'acBonus'; amount: number }
  /** Bonus to AC only while wearing no armor and no shield (Bracers of Defense). */
  | { type: 'unarmoredAcBonus'; amount: number }
  /** Bonus to all saving throws. */
  | { type: 'saveBonus'; amount: number }
  /** The ability score becomes this value if it is lower (Gauntlets of Ogre Power: Strength 19). */
  | { type: 'setAbility'; ability: Ability; score: number }
  /** The ability score rises by this amount, up to `max` (default 20). */
  | { type: 'abilityBonus'; ability: Ability; amount: number; max?: number }
  | { type: 'resistance'; damageType: DamageType }
  | { type: 'immunity'; damageType: DamageType }
  | { type: 'conditionImmunity'; condition: Condition }
  /** Extra walking speed, in cells. */
  | { type: 'speedBonus'; cells: number }
  | { type: 'maxHpBonus'; flat?: number; perLevel?: number }
  | { type: 'initiativeAdvantage' }
  /** Critical hits against the wearer count as normal hits (Adamantine Armor). */
  | { type: 'critImmunity' }
  /** The wearer ignores this hazard: no damage from falls, no prone in water, no sliding on ice, and so on. */
  | { type: 'ignoreHazard'; hazard: 'fall' | 'lava' | 'water' | 'ice' | 'fire' | 'spikes' }
  /** Attack rolls against the wearer have disadvantage until the wearer is hit; it returns at the start of the wearer's turn (Cloak of Displacement). */
  | { type: 'displacement' }
  /** Hit Dice spent on a short rest heal twice as much (Periapt of Wound Closure). */
  | { type: 'doubleHitDiceHealing' }
  /** Regain this many hit points at the start of each of the wearer's turns while above 0 (keep it small). */
  | { type: 'regeneration'; amount: number }
  /** On a weapon: extra damage on every hit, optionally only against some creature types (Flame Tongue; Dragon Slayer). */
  | { type: 'weaponDamage'; dice: Dice; damageType?: DamageType; versus?: CreatureType[] }
  /** On a weapon: a plain bonus to its attack and damage rolls that is not a +N (the Scimitar of Speed's +2 keeps it a wonder, not +N gear). */
  | { type: 'weaponBonus'; amount: number }
  /** Extra damage on ranged attacks made with a Longbow or Shortbow (Bracers of Archery). */
  | { type: 'bowDamage'; amount: number }
  /** On a bow: Sworn Enemy (Oathbow). The first creature the bow hits in a fight (a boss or elite first) is sworn: advantage, no cover or long-range penalty and extra dice against it, disadvantage with other weapons while it lives. */
  | { type: 'swornEnemy'; dice: Dice }
  /** On a weapon: one attack with it as a Bonus Action on each turn, with the full ability modifier (Scimitar of Speed). */
  | { type: 'bonusAttack' }
  /** On a weapon: a natural 20 deals this much extra damage; `except` creature types take none; `leech`: the wielder gains that much temporary hit points (Sword of Sharpness, Sword of Life Stealing). */
  | { type: 'critExtra'; amount: number; damageType: DamageType; except?: CreatureType[]; leech?: boolean }
  /** On a weapon: a natural 20 against a creature with a head cuts it off and it dies; one that cannot lose its head (or spends Legendary Resistance) takes `extra` instead (Vorpal Sword). The weapon ignores Slashing resistance. */
  | { type: 'behead'; extra: number }
  /** On a weapon: a natural 20 against a creature under `hpBelow` hit points forces a Constitution save or it dies; Constructs and Undead pass; each kill spends a charge, `charges` a long rest (Nine Lives Stealer). */
  | { type: 'lifeStealing'; dc: number; hpBelow: number; charges: number }
  /** On a weapon: while held, the wielder and its friends near it have advantage on saving throws against spells and magical effects (Holy Avenger). */
  | { type: 'holyAura' }
  /** On a weapon: part of its bonus (`amount`) moves from attack and damage to Armor Class while the wielder is hurt (Defender; automatic). */
  | { type: 'defender'; amount: number }
  /** On a weapon: once a long rest, a failed save (or a missed attack against a boss or elite) is rerolled (Luck Blade). */
  | { type: 'bladeLuck' }
  /** Ring of Evasion: a failed Dexterity save succeeds instead, spending a charge and the reaction (automatic). `charges` is the maximum; a long rest gives back 1d3. */
  | { type: 'evasion'; charges: number }
  /** Ring of Regeneration (HOUSE RULE translation: 10 minutes = one fight): after each fight won, regain these dice of hit points (needs 1 hit point left). */
  | { type: 'fightRegen'; dice: Dice }
  /** On a weapon: extra damage when it is thrown and hits; `versusExtra` are further dice against `versus` creatures (Dwarven Thrower: 1d8 force, 2d8 against Giants). */
  | { type: 'thrownDamage'; dice: Dice; damageType: DamageType; versus?: CreatureType[]; versusExtra?: Dice }
  /** On a weapon: once a long rest the first hit (against a boss or elite while one stands) forces a save or deals extra damage and Poisons (Dagger of Venom). */
  | { type: 'venom'; dc: number; dice: Dice; damageType: DamageType }
  /** HOUSE RULE (runed weapons, src/data/runedWeapons.ts): on a weapon, a stored single-target spell that fires by itself on a hit, with the weapon's own `dc` and `attack`. `charges` come back each floor (0 for a cantrip: it never spends any). */
  | { type: 'runedSpell'; spellId: string; level: number; lists: SpellList[]; dc: number; attack: number; charges: number }
  /** On a weapon: extra dice on a critical hit (Vicious Weapon). */
  | { type: 'weaponCritDamage'; dice: Dice; damageType?: DamageType }
  /** On a weapon: a different critical range (crits on `from` or higher). */
  | { type: 'critRange'; from: number }
  /** Death Ward: the first time the bearer would drop to 0 hit points it drops to 1 instead, and the ward ends. */
  | { type: 'deathWard' }
  /** Mirror Image: illusory duplicates. When an attack hits, each remaining one rolls a d6 and on a 3 or higher one of them is hit and destroyed instead. */
  | { type: 'mirrorImage'; images: number }
  /** The bearer's attack rolls have advantage (Greater Invisibility, with attackersDisadvantage). */
  | { type: 'attackAdvantage' }
  /** The bearer is drawn see-through (invisible to its enemies, shown faintly to the player). */
  | { type: 'unseen' }
  /** Polymorph: the bearer takes the form and game statistics of this monster, with the monster's hit points as temporary hit points; it ends when those are gone. */
  | { type: 'polymorph'; monsterId: string; /** Shapechange: keep the bearer's own Intelligence, Wisdom and Charisma, proficiency bonus, saving throw proficiencies and resistances; no spells while in the form. */ keepMind?: boolean }
  /** Walking speed multiplied (Haste: 2). */
  | { type: 'speedMultiplier'; factor: number }
  /** Advantage on saving throws of one ability (Haste: Dexterity; Enlarge: Strength). */
  | { type: 'saveAdvantage'; ability: Ability }
  /** One more weapon attack each turn (Haste). */
  | { type: 'extraAttack' }
  /** Extra dice on every weapon hit, of the weapon's damage type (Enlarge: 1d4). */
  | { type: 'bonusWeaponDice'; dice: Dice }
  /** The creature is drawn larger (Enlarge). Space and reach do not change. */
  | { type: 'sizeUp' }
  /** Armor Class cannot be lower than this (Barkskin: 17). */
  | { type: 'minimumAc'; ac: number }
  /** A creature that hits the bearer with a melee attack takes this damage (Fire Shield). */
  | { type: 'retaliate'; dice: Dice; damageType: DamageType; /** Feature label (default Fire Shield). */ name?: string }
  /** Blade Ward: attack rolls against the bearer subtract this die. */
  | { type: 'attackRollPenalty'; dice: Dice }
  /** HOUSE RULE (runed armor, src/data/runedArmor.ts): on armor, a stored defensive spell (a BUFFS id) that switches on by itself at the start of each fight. `charges` come back each floor. */
  | { type: 'runedArmor'; spellId: string; level: number; buff: string; charges: number }
  /** The Bless spell: 1d4 added to every attack roll and saving throw. */
  | { type: 'bless' }
  /** Temporary hit points gained once, when the effect starts (a potion of False Life or Heroism). */
  | { type: 'tempHp'; amount: number }
  /** The Blur spell: attack rolls against the bearer have disadvantage. */
  | { type: 'attackersDisadvantage' }
  /** Protection from Evil and Good: attack rolls by creatures of these types against the bearer have disadvantage. */
  | { type: 'wardVersus'; versus: CreatureType[] }
  /** Extra Armor Class against ranged attack rolls only (Arrow-Catching Shield). */
  | { type: 'rangedAcBonus'; amount: number }
  /**
   * A ranged attack aimed at an ally within `cells` of the bearer is aimed at the bearer instead. `reaction`: it costs the
   * bearer's reaction (Arrow-Catching Shield); otherwise it always happens (the curse of the Shield of Missile Attraction).
   * `weaponOnly`: ranged weapon attacks only, not spell attacks.
   */
  | { type: 'interceptRanged'; cells: number; reaction: boolean; weaponOnly: boolean }
  /** Half damage from ranged weapon attacks (Shield of Missile Attraction). */
  | { type: 'rangedWeaponResistance' }
  /** Advantage on saving throws against spells and magical effects; spell attack rolls against the bearer have disadvantage (Spellguard Shield). */
  | { type: 'spellWard' }
  /** Rod of the Pact Keeper: +N to the attack rolls and save DCs of the bearer's class spells. */
  | { type: 'spellBonus'; amount: number }
  /** +N to the bearer's spell attack rolls only (Staff of Power, Wand of the War Mage); the save DCs stay. */
  | { type: 'spellAttackBonus'; amount: number }
  /** Advantage on saving throws against spells and magical effects, nothing more (Mantle of Spell Resistance, Ring of Spell Turning, Robe of the Archmagi). */
  | { type: 'magicResistance' }
  /** Robe of the Archmagi: while wearing no armor (or light armor) the base Armor Class is this value plus Dexterity, if that is better. */
  | { type: 'unarmoredBaseAc'; ac: number }
  /** On a shield: it floats beside the bearer, so a two-handed weapon can be used with it (Animated Shield). */
  | { type: 'handsFree' }
  /** The item lets its bearer cast a spell from src/data/spells.ts with charges that return on a long rest (wands, staffs). `extra`: the most extra charges one cast may spend to cast at a higher level (SRD wands: +1 spell level per extra charge); each is its own action. */
  | { type: 'castSpell'; spellId: string; charges: number; saveDc?: number; attackBonus?: number; extra?: number }
  /** Narrow flight: crosses pits, lava and water freely, cannot end a move over a pit or lava, cannot be pushed into one. */
  | { type: 'flight'; /** Winged Boots (HOUSE RULE): the fights of flight a long rest gives; absent: unlimited. */ fights?: number }
  /**
   * Freedom of Movement (the rest of it; a potion adds the conditionImmunity passives for paralyzed, restrained, grappled and slowed):
   * grapples and restraints already on the bearer fall away, difficult terrain costs no extra movement, and nothing slows it.
   */
  | { type: 'freedom' }
  /** Dust of Appearance: thrown at a point, the creatures in its cloud lose any invisibility and cannot hide or turn invisible for this many rounds. */
  | { type: 'revealInvisible'; rounds: number }
  /**
   * A summon item (src/rules/summon.ts): in the pack it gives one action that calls creatures into a fight. `spec` is a summon spec id
   * (SUMMON_SPECS). `use` 'floor': once per floor (back on taking the stairs, never from a rest); 'consumed': one use and the item is gone.
   */
  | { type: 'summonItem'; spec: string; use: 'floor' | 'consumed' };

/**
 * A passing effect on the hero (a potion, a scroll). Durations are counted in
 * fights: "one minute" or "ten minutes" is 1 fight, "one hour" is 3.
 */
export interface TimedEffect {
  id: string;
  name: string;
  passives: PassiveEffect[];
  fightsLeft: number;
  /** Narrow flight while it lasts. */
  hover?: boolean;
}

/** Stacks the hero can use straight from the action bar. */
export const QUICK_SLOTS = 4;

export type WeaponMastery = 'cleave' | 'graze' | 'nick' | 'push' | 'sap' | 'slow' | 'topple' | 'vex';

export interface ItemDef {
  id: string;
  name: string;
  /** 'wondrous' covers worn magic items (rings, cloaks, belts...) and wands. */
  kind: 'weapon' | 'armor' | 'shield' | 'consumable' | 'wondrous';
  description: string;
  /** Price in gold pieces. */
  cost: number;
  icon?: string;
  /**
   * Magic enhancement, 1 to 3. On a weapon it adds to attack and damage rolls;
   * on armor or a shield it adds to Armor Class. Absent on mundane items.
   */
  magicBonus?: number;
  rarity?: ItemRarity;
  /** For a magic variant, the id of the mundane item it is based on. */
  baseId?: string;
  /** For 'wondrous' items: where it is worn. Wands and the like have no slot and work from the pack. */
  slot?: WornSlot;
  /** True if the item only works while attuned (at most ATTUNEMENT_LIMIT attuned items). */
  attunement?: boolean;
  /** Who may attune to it (absent: anyone): a class, a species, or (`orAttunedTo`) a hero attuned to that other item. */
  attunementBy?: { classId?: string; speciesId?: string; orAttunedTo?: string; /** Any hero whose class or subclass casts spells (Cleric, Warlock, Wizard Knight, Paladin, Ranger). */ spellcaster?: boolean; text: string };
  /** True for an item only the travelling companion can wear (Collar of Protection): the hero cannot, and shops never sell it. */
  companionOnly?: boolean;
  /** Lasting effects while equipped (and attuned, if required). May also appear on magic weapons, armor and shields. */
  passives?: PassiveEffect[];
  /** HOUSE RULE (Arrows of Slaying, src/rules/arrows.ts): the creature type this single-use arrow slays. The pack holds it; a bow hit uses it. */
  slayingArrow?: CreatureType;
  weapon?: {
    category: 'simple' | 'martial';
    melee: boolean;
    damage: DamagePart;
    /** The weapon's SRD 5.2 mastery property. */
    mastery?: WeaponMastery;
    /** Two-handed damage dice for versatile weapons. */
    versatileDice?: Dice;
    properties: WeaponProperty[];
    /** Normal and long range in cells, for ranged and thrown weapons. */
    range?: { normal: number; long: number };
  };
  armor?: {
    category: 'light' | 'medium' | 'heavy';
    baseAc: number;
    /** Maximum Dexterity modifier added to AC; omitted = unlimited; 0 = none. */
    dexCap?: number;
    strRequirement?: number;
    /** True if the armor imposes Disadvantage on Stealth checks (recorded; no effect yet). */
    stealthDisadvantage?: boolean;
  };
  /** AC bonus for shields. */
  shieldBonus?: number;
  /**
   * HOUSE RULE: a protective potion or oil also works, automatically and for the same duration, on the drinker's companion
   * (applied at the start of each fight it lasts, and at once when it is drunk in a fight). Set on Heroism, Bless, Resistance,
   * Protection, Freedom and the Oil of Slipperiness.
   */
  sharesWithCompanion?: boolean;
  /** A stat tome or manual (kind 'consumable', but not a potion): read out of combat, it raises this ability by 2 and its cap by 2. Never sold. */
  tome?: Ability;
  consumable?:
    | {
        /** Effect id handled by the rules engine. */
        effect: 'heal';
        dice: Dice;
      }
    | { effect: 'timed'; passives: PassiveEffect[]; fights: number; hover?: boolean }
    /** A Spell Scroll: one casting in a fight, with the scroll's save DC and attack bonus (src/data/wares.ts). */
    | { effect: 'scroll'; spellId: string; dc: number; attack: number }
    /** Bottled Rest: a Short Rest at once, between fights. */
    | { effect: 'rest' };
}

// ---------------------------------------------------------------------------
// Rules: character creation and the persistent character sheet
// ---------------------------------------------------------------------------

export interface ChoiceOption {
  id: string;
  name: string;
  description: string;
}

/** A named choice the player makes at creation or on level up (e.g. Fighting Style). */
export interface ChoiceSlot {
  /** Key stored in CharacterBuild.choices. */
  key: string;
  name: string;
  options: ChoiceOption[];
  /**
   * Slots sharing a group draw from the same pool: an option picked in one
   * slot cannot be picked in another slot of the same group (e.g. the two
   * cantrips of Magic Initiate).
   */
  group?: string;
  /** Only offered to heroes of this subclass (absent: every subclass). */
  subclass?: string;
  /**
   * An Ability Score Improvement slot that may also be a feat: the feats on offer. The ability scores are `options`; a feat is
   * picked by storing `feat:<id>` under `key`, plus its follow-ups (`FeatOffer.abilityKey`, `FeatOffer.slots`).
   */
  feats?: FeatOffer[];
}

/** One feat on offer in an Ability Score Improvement slot (see `ChoiceSlot.feats`). */
export interface FeatOffer {
  id: string;
  name: string;
  /** One short line. */
  summary: string;
  /** The abilities the feat's +1 may go to (one or two). Unshakable: the saving throws still to learn. */
  abilityOptions?: Ability[];
  /** Key in `build.choices` that holds the ability pick. */
  abilityKey?: string;
  /** What the ability pick means when it is not only a +1 ("Save proficiency"). */
  abilityLabel?: string;
  /** The build's own pick. */
  suggested?: boolean;
  /** Why it cannot be taken now (a failed prerequisite); absent when it can. */
  disabled?: string;
  /** Follow-up choices (the Magic Initiate picks); their keys are stored like any other choice. */
  slots?: ChoiceSlot[];
}

/** A feat granted at character creation (an SRD 5.2 origin feat). */
export interface FeatInfo {
  id: string;
  name: string;
  description: string;
  /** Short bullet lines describing what it does in this game. */
  summaries: string[];
  /** Choices the feat asks for (e.g. Magic Initiate: two cantrips, one spell, a casting ability). */
  choices: ChoiceSlot[];
}

export interface SpeciesInfo {
  id: string;
  name: string;
  description: string;
  /** Short bullet lines describing traits, for the creation screen. */
  traitSummaries: string[];
  visual: VisualSpec;
  /** Choices the species asks for at creation (Draconic Ancestry, Fiendish Legacy), stored in CharacterBuild.choices. */
  choices?: ChoiceSlot[];
  /** ChoiceSlot.key -> the option preselected at creation (and used when a saved build lacks the choice). */
  defaultChoices?: Record<string, string>;
}

export interface ClassInfo {
  id: string;
  name: string;
  description: string;
  hitDie: number;
  primaryAbilities: Ability[];
  /** Short bullet lines describing level-1 features. */
  featureSummaries: string[];
  /** How many skills to pick, and from which list. */
  skillChoices: { count: number; from: Skill[] };
  /** Choices made at level 1. */
  choices: ChoiceSlot[];
  /** Suggested standard-array assignment for the class's default play style. */
  recommendedAbilities: AbilityScores;
  /** The subclasses to pick from on the class card (one entry: no choice). Absent: none. */
  subclasses?: SubclassInfo[];
  /** Spellcasting ability of the class (a subclass may override it), if it casts. */
  castingAbility?: Ability;
  /** Level-1 fighting styles the class offers (the options of its `fightingStyle` choice), empty when it has none. */
  styles: ChoiceOption[];
  /** For each style id: the starting kits that fit it, the first being the default (see `styleKitCandidates`). */
  styleKits: Record<string, string[]>;
  /**
   * Ready-made play styles (e.g. Defender, Great Weapon, Archer). Choosing one
   * pre-fills coherent abilities and class choices; everything stays editable.
   * The first preset is the default used by Quick start.
   */
  presets?: BuildPreset[];
}

/** A subclass on a class card (creation screen). */
export interface SubclassInfo {
  id: string;
  name: string;
  summary: string;
  castingAbility?: Ability;
  /** The ability the default score plan puts first (default: Strength, or Dexterity for an archer): the Bound Blade warlock fights with Charisma. */
  mainAbility?: Ability;
  /** The starting kits that fit this subclass (default: every kit of the class), the first being the default. */
  kitIds?: string[];
  /** Level-1 choices a card of this subclass starts with (ChoiceSlot.key -> option id), e.g. the invocation of a patron. */
  defaultChoices?: Record<string, string>;
}

/** A coherent starting build for a class: abilities and class choices that fit together. */
export interface BuildPreset {
  /** Only for heroes of this subclass of the class (absent: the class's first subclass). */
  subclass?: string;
  id: string;
  name: string;
  /** One sentence on how it plays. */
  description: string;
  /** Standard-array assignment suited to this style (e.g. Dexterity first for an archer). */
  abilities: AbilityScores;
  /** ChoiceSlot.key -> ChoiceOption.id for the class's level-1 choices (fighting style, starting kit…). */
  choices: Record<string, string>;
  /** Abilities to favour, in order, when assigning a background's increases. */
  abilityPriority: Ability[];
  /** The class skills the preset trains (default: Perception and Survival). Ones the background already grants are replaced from the class list. */
  skills?: Skill[];
}

export interface BackgroundInfo {
  id: string;
  name: string;
  description: string;
  skills: Skill[];
  /**
   * The background's traditional origin feat: the default pick. House rule: the player may take any origin feat
   * (`CreationOptions.originFeats`); the pick is stored in `CharacterBuild.choices['originFeat']`.
   */
  feat?: FeatInfo;
}

// ---------------------------------------------------------------------------
// Rules: spells
// ---------------------------------------------------------------------------

export type SpellList = 'cleric' | 'druid' | 'wizard' | 'sorcerer' | 'warlock' | 'bard' | 'paladin' | 'ranger';

export type SpellSchool =
  | 'abjuration'
  | 'conjuration'
  | 'divination'
  | 'enchantment'
  | 'evocation'
  | 'illusion'
  | 'necromancy'
  | 'transmutation';

/**
 * A spell, transcribed from SRD 5.2 into game units. Caster-dependent numbers
 * (attack bonus, save DC, the modifier added to healing) are not stored here:
 * the rules engine derives them when it turns a known spell into an ActionDef.
 */
/** What a spell gains per spell slot level above its own (SRD "Using a Higher-Level Spell Slot"), as far as the engine models it. */
export interface UpcastDef {
  dice?: number;
  darts?: number;
  rays?: number;
  aid?: number;
  /** Summon spells: levels the summoned spirit gains per slot level above the spell's own. */
  summon?: number;
  /** Buff spells (Armor of Agathys): the buff of this slot level is applied (`<id>_<level>` in src/data/buffs.ts). */
  buff?: boolean;
  /** Single-target control (Command, Hold Person, Bane): this many more creatures per slot level above the spell's own (`extraTargets:N`). */
  targets?: number;
}

export interface SpellDef {
  id: string;
  name: string;
  /** 0 for a cantrip. */
  level: number;
  school: SpellSchool;
  lists: SpellList[];
  castingTime: ActionCost;
  concentration: boolean;
  /** Duration in rounds (1 minute = 10); omitted for instantaneous spells. */
  durationRounds?: number;
  /** One or two original sentences for the tooltip. */
  description: string;
  icon?: string;
  /** Ranges and areas in cells (5 ft = 1). */
  targeting: Targeting;
  /**
   * How the spell resolves: a spell attack roll, a saving throw by each
   * target, automatically (no roll), as healing, or as a lasting buff.
   */
  resolution: 'attack' | 'save' | 'auto' | 'heal' | 'buff';
  /** For 'save' spells: which save, and whether a success halves the damage. */
  save?: { ability: Ability; halfOnSave: boolean };
  /** Damage at character level 1 (cantrips) or when cast at spell level 1. */
  damage?: DamagePart[];
  /** Cantrips only: the damage dice at character levels 5, 11 and 17. */
  cantripScaling?: [Dice, Dice, Dice];
  /** Healing dice; the engine adds the spellcasting modifier when `addsModifier` is true. */
  heal?: Dice;
  addsModifier?: boolean;
  /** Condition applied on a hit or failed save. `saveEnds` names the save repeated each turn. */
  applies?: { condition: Condition; rounds?: number; saveEnds?: Ability };
  /**
   * Ids of effects the rules engine implements in code, for everything the
   * fields above cannot express (e.g. 'magicMissile', 'shield', 'bless').
   */
  effects?: string[];
  /** Gains when cast with a higher slot (see UpcastDef). */
  upcast?: UpcastDef;
}

/** Everything the creation screen needs. Produced by the rules engine. */
export interface CreationOptions {
  species: SpeciesInfo[];
  classes: ClassInfo[];
  backgrounds: BackgroundInfo[];
  /** Every origin feat a hero may take, whatever the background. */
  originFeats: FeatInfo[];
  standardArray: number[];
  pointBuy: { budget: number; min: number; max: number; costs: Record<number, number> };
}

/** The player's creation decisions. Validated by the rules engine. */
export interface CharacterBuild {
  name: string;
  speciesId: string;
  classId: string;
  backgroundId: string;
  /** Base scores before background increases. */
  baseAbilities: AbilityScores;
  /** Free +2 and +1 on two different abilities (house rule: backgrounds do not tie to abilities). */
  abilityIncreases: Partial<Record<Ability, number>>;
  skills: Skill[];
  /** ChoiceSlot.key -> ChoiceOption.id, accumulated across levels. */
  choices: Record<string, string>;
  /**
   * Stat tomes and manuals read (a permanent record, so level-ups and saves keep it): ability -> books read. Each adds 2 to the
   * score and 2 to its cap of 20 (see finalAbilities). Absent in older saves: none read.
   */
  tomes?: Partial<Record<Ability, number>>;
  /** The hero's painted face (a portrait id such as "hero_elf_3", chosen at creation). Absent in older saves: the species sample is used. */
  portrait?: string;
  /** The player's choice to draw the hero bareheaded, whatever they wear (looks only). Absent: the helmet or hat shows. */
  hideHelm?: boolean;
}

export interface ItemStack {
  itemId: string;
  quantity: number;
}

/** The persistent player character. Plain JSON; stored in the save game. */
/** A lasting gift from a shrine (HOUSE RULE, src/data/blessings.ts). */
export type BlessingId = 'asclepius' | 'skadi' | 'brigid' | 'twins' | 'heracles' | 'hermes';

export interface PlayerCharacter {
  build: CharacterBuild;
  /** HOUSE RULE (summon spells last 3 fights, src/rules/summon.ts `carryOver`): the hero's spirits that stand between fights on this floor. */
  summons?: Creature[];
  level: number;
  maxHp: number;
  hp: number;
  /** Unspent Hit Dice (maximum = level). Spent on short rests, restored by a long rest. */
  hitDiceLeft: number;
  resources: Record<string, ResourcePool>;
  inventory: ItemStack[];
  /**
   * `mainHand` and `offHand` are the melee set: a weapon, plus a shield or a
   * second Light weapon (two-weapon fighting). `ranged` is a separate ranged
   * weapon (bow, crossbow) the hero switches to freely when shooting.
   */
  equipped: {
    mainHand?: string;
    offHand?: string;
    ranged?: string;
    armor?: string;
  };
  /** Worn magic items by slot; both ring slots take ring items. */
  worn?: Partial<Record<Exclude<WornSlot, 'ring'> | 'ring' | 'ring2', string>>;
  /** Ids of the items the hero is attuned to (at most ATTUNEMENT_LIMIT). */
  attuned?: string[];
  /** Passing effects, counted down once per fight. */
  timed?: TimedEffect[];
  /** Quick-slot item ids, at most QUICK_SLOTS; missing means the first consumable stacks. */
  quick?: string[];
  /** Policy per automatic rider id (see RiderDef). Missing means 'smart'. Saved with the hero. */
  riderPolicy?: Record<string, RiderPolicy>;
  gold: number;
  /** Gifts taken at shrines, in order. */
  blessings?: BlessingId[];
}

/** What the level-up screen shows and asks for. Produced by the rules engine. */
export interface LevelUpPreview {
  fromLevel: number;
  toLevel: number;
  hpGain: number;
  /** Short lines describing new features. */
  featureSummaries: string[];
  /** New choices to make at this level (may be empty). */
  choices: ChoiceSlot[];
}

/** One of the three save slots. */
export type SaveSlot = 1 | 2 | 3;

/** What the title shows for one save slot. */
export interface SaveSlotView {
  slot: SaveSlot;
  /** `damaged`: something is stored there but it cannot be read. */
  state: 'empty' | 'filled' | 'damaged';
  hero?: string;
  className?: string;
  level?: number;
  depth?: number;
  theme?: string;
  /** The floor's theme id (picks the colour on the title card). */
  themeId?: ThemeId;
  /** The hero's species and chosen face (the title card's portrait). */
  speciesId?: string;
  portrait?: string;
  companion?: string;
  /** ISO time of the last save (older saves have none). */
  savedAt?: string;
  /** Runs of this slot that ended in victory (kept when the hero is deleted or a new run starts). */
  victories?: number;
}

/** What the player picked on the title. */
export interface TitleChoice {
  action: 'continue' | 'new' | 'delete' | 'inn';
  /** The save slot the action is about (the first slot for 'inn', which is about no slot). */
  slot: SaveSlot;
}

/** One game on the inn's board: a chest puzzle kind, or one of the parley games. */
export interface InnGameCard {
  id: RatedKind;
  name: string;
  blurb: string;
  /** The player's level for it, 1..10 (from the puzzle rating). */
  level: number;
  group: 'puzzle' | 'parley';
}

/** What the inn screen shows. */
export interface InnModel {
  name: string;
  line: string;
  games: InnGameCard[];
}

/** Picture Lock's pictures at the inn: left to the level, black and white only, or in colour. */
export type InnPictures = 'auto' | 'bw' | 'colour';

/** What the player picked at the inn: a game with its practice settings, or back to the title. */
export type InnChoice =
  | { action: 'title' }
  | {
      action: 'play';
      game: RatedKind;
      /** Easier (-2) to harder (+2) than the adaptive level. */
      offset: number;
      /** Picture Lock only. */
      pictures?: InnPictures;
      /** Chess only: the foe's piece set (a key of CHESS_SETS in src/puzzles/chess/sets.ts). Absent: random. */
      chessSet?: string;
    };

/** How a game at the inn ended, for the card between games. */
export interface InnResultView {
  game: string;
  /** "Solved", "Not this time" ... */
  headline: string;
  won: boolean;
  /** One short plain line: the time, the hints used. */
  detail: string;
  /** The level before and after the game (1..10). */
  levelBefore: number;
  levelAfter: number;
  /** The level the game was played at. */
  played: number;
}

/** What the player picked after a game. */
export type InnAfter = 'again' | 'inn' | 'title';

/** A save taken in the hub: the floor just cleared, and whether its level-up was already taken there. */
export interface HubSave {
  cleared: number;
  levelTaken: boolean;
  /** The other stairs are picked (absent: the main ones). */
  fork?: true;
}

/** What a run keeps count of for its victory screen. */
export interface RunStats {
  /** Times the hero fell (every retry). */
  deaths: number;
  /** Floors the hero died on at least once (so cleared on a later try, not the first). */
  retried: number[];
  /** Milliseconds spent on floors (the hub is not timed). */
  playMs: number;
}

/** The run summary on the victory screen. */
export interface VictorySummary {
  hero: string;
  /** The hero's species and chosen face, for the victory portrait. */
  speciesId?: string;
  portrait?: string;
  className: string;
  speciesName: string;
  level: number;
  companion?: string;
  /** Total time on floors, in milliseconds (absent when not tracked). */
  playMs?: number;
  floorsCleared: number;
  /** Floors cleared on the first try. */
  firstTryFloors: number;
  deaths: number;
  gold: number;
  bestItem?: { name: string; rarity: string };
  /** The dragon that fell: "Red". */
  dragon?: string;
  /** Victories of this slot, this one included. */
  victories: number;
}

/** What the run remembers of one character: meetings held, times it turned up, and how each meeting's quest ended. */
export interface CharacterStory {
  met: number;
  shown: number;
  ends: ('none' | 'done' | 'refused' | 'failed' | 'crossed' | 'kept' | 'spared')[];
  /** The hero's own page (key 'hero'): foes that begged and were let go for nothing, and those that paid with their purse. */
  free?: number;
  sold?: number;
}
/** By character id (src/data/characters). */
export type StoryProgress = Record<string, CharacterStory>;

export interface SaveGame {
  version: 1;
  /** ISO time of the save (older saves have none). */
  savedAt?: string;
  runSeed: number;
  /** The floor the player is on (the save is taken at its entrance). */
  depth: number;
  character: PlayerCharacter;
  /** Short rests left before the next long rest (the save is taken fully rested, so normally the maximum). */
  shortRestsLeft: number;
  /** The companion travelling with the hero, once one has joined. */
  companion?: CompanionState;
  /** Guided or standard help, chosen at the start of the run. */
  help?: HelpMode;
  /** The player's chest-puzzle rating. */
  puzzleSkill?: PlayerSkill;
  /** Boss chests opened since the last stat tome dropped (the pity counter; absent: 0). */
  tomePity?: number;
  /** The run so far, for the victory summary (absent in older saves: counted from here). */
  stats?: RunStats;
  /** The themes of the run's floors, once the hero has taken a side stair (absent: the ones the run seed plans). */
  route?: ThemeId[];
  /** The characters met so far (src/rules/characters.ts). Absent: none yet. */
  story?: StoryProgress;
  /**
   * Saved in the hub between floors: `depth` is then the NEXT floor, `character` and `companion` are the hub's (cleared-floor
   * rewards already granted, purchases and gear changes made). Continue reopens the hub from here; nothing is granted again.
   */
  hub?: HubSave;
}

// ---------------------------------------------------------------------------
// Companions
// ---------------------------------------------------------------------------

export type CompanionRole = 'healer' | 'blaster' | 'skirmisher';

/**
 * How the companion behaves in a fight. 'close': stays next to the hero and
 * engages what threatens them. 'back': keeps its distance and avoids melee.
 * 'focus': attacks whatever the hero last attacked.
 * 'guard': holds the gap between the hero and the enemies (a doorway when there is one) and does not chase.
 */
export type CompanionStance = 'close' | 'back' | 'focus' | 'guard';

/** One step of a companion's growth. */
export interface CompanionFeature {
  /** Companion level at which it unlocks. */
  level: number;
  name: string;
  /** One line for the hub and HUD. */
  summary: string;
  /** A spell from src/data/spells.ts this step grants, if any. */
  spellId?: string;
  /** Uses per long rest of that spell (omitted for cantrips and passive features). */
  uses?: number;
  /** Id of an effect the rules engine implements in code (e.g. 'packFlank', 'blink'). */
  effect?: string;
}

/** A companion the hero can travel with. Static data in src/data/companions.ts. */
export interface CompanionDef {
  id: string;
  name: string;
  role: CompanionRole;
  /** Two or three sentences (shown under Details in the hub's picker). */
  description: string;
  /** What the picker card shows: a 2 to 4 word signature ability and one short sentence. */
  card: { signature: string; blurb: string };
  /** Whether it talks (a sphinx) or only makes sounds (a hound, a pseudodragon). See src/data/companionBarks.ts. */
  voice: 'speech' | 'beast';
  /** The creature's SRD stat block: what it is at companion level 1. */
  base: MonsterDef;
  /** Growth, in level order. Companion level = hero level − 2 (minimum 1). */
  kit: CompanionFeature[];
  /** How it looks as it grows; the last entry whose `fromLevel` is reached applies. */
  visualTiers: { fromLevel: number; visual: VisualSpec }[];
}

/** A companion as shown in the hub picker. Produced by the rules engine. */
export interface CompanionInfo {
  id: string;
  name: string;
  role: CompanionRole;
  description: string;
  /** The card's 2 to 4 word signature ability and one short sentence. */
  signature: string;
  blurb: string;
  /** The level it would have alongside the hero on the next floor. */
  level: number;
  maxHp: number;
  ac: number;
  /** Lines describing what it can do at that level. */
  summaries: string[];
  /** The next thing it will learn, if any. */
  nextUnlock?: { level: number; summary: string };
  visual: VisualSpec;
}

/** Longest name the player may give a companion. */
export const COMPANION_NAME_MAX = 20;

/** The travelling companion's persistent state. Plain JSON; stored in the save game. */
export interface CompanionState {
  id: string;
  hp: number;
  /** Temporary hit points (Rally): they last until the next long rest. Absent: none. */
  tempHp?: number;
  resources: Record<string, ResourcePool>;
  stance: CompanionStance;
  /** The name the player gave it (sanitized; see sanitizeCompanionName). Absent: it goes by its species name. */
  name?: string;
  /**
   * Dispersed: it dropped to 0 HP and vanished (Find Familiar / Find Steed flavour). It stays away (not on the board,
   * not in fights) until the next long rest, which brings it back at full HP. Absent (older saves): present.
   */
  dispersed?: boolean;
  /** The Collar of Protection the companion wears (an item id of a companionOnly item). Absent: none. */
  collar?: string;
  /** Ids of the "teach once" lines it has already said this run (see src/data/companionBarks.ts). Absent: none yet. */
  taught?: string[];
}

/** How much the companion speaks up: all its lines, only the ones that matter, or none. A per-device setting. */
export type ChatterMode = 'on' | 'fewer' | 'off';

/** Hero level at which a companion first joins (chosen in the hub before that floor). */
export const COMPANION_JOIN_LEVEL = 2;

/** Short rests allowed between long rests. */
export const SHORT_RESTS_PER_LONG_REST = 1;

// ---------------------------------------------------------------------------
// Rules: combat
// ---------------------------------------------------------------------------

export interface TurnState {
  creatureId: string;
  /** Movement left this turn, in cells. */
  movementLeft: number;
  actionUsed: boolean;
  bonusUsed: boolean;
}

export type Command =
  /** Walk along a path of adjacent cells (as returned by NavGrid.findPath). */
  | { type: 'move'; path: GridPos[] }
  | { type: 'action'; actionId: string; targetId?: string; point?: GridPos }
  | { type: 'endTurn' };

export type AttackOutcome = 'crit' | 'hit' | 'miss' | 'fumble';

/**
 * Everything that happens in combat is reported as an ordered list of events.
 * The game layer plays them back as animations, floating text and log lines.
 */
export type GameEvent =
  | { type: 'combatStart'; order: string[] }
  | { type: 'roundStart'; round: number }
  | { type: 'turnStart'; creatureId: string }
  | { type: 'turnEnd'; creatureId: string }
  | { type: 'move'; creatureId: string; path: GridPos[] }
  | { type: 'actionUsed'; creatureId: string; actionId: string; name: string; targetId?: string; point?: GridPos }
  | {
      type: 'attackRoll';
      attackerId: string;
      targetId: string;
      actionName: string;
      /** The d20 result that counted. */
      d20: number;
      /** Both dice when rolled with advantage or disadvantage. */
      dice: number[];
      mode: 'normal' | 'advantage' | 'disadvantage';
      bonus: number;
      total: number;
      targetAc: number;
      outcome: AttackOutcome;
      /** True for opportunity attacks and other reactions. */
      reaction: boolean;
    }
  | {
      type: 'saveRoll';
      creatureId: string;
      ability: Ability;
      d20: number;
      bonus: number;
      total: number;
      dc: number;
      success: boolean;
    }
  | {
      type: 'damage';
      targetId: string;
      sourceId?: string;
      amount: number;
      damageType: DamageType;
      modifier: 'none' | 'resisted' | 'vulnerable' | 'immune';
      crit: boolean;
      hpAfter: number;
    }
  | { type: 'heal'; targetId: string; amount: number; hpAfter: number }
  /**
   * A named feature or reaction took effect: Sneak Attack, Cleave,
   * Indomitable, Shield, Burst of Ingenuity, concentration starting or
   * ending, an ambush, and so on. Emitted next to the ordinary events so the
   * game can show a float and play a sound without parsing log text. `id` is
   * a stable camelCase key ('sneakAttack', 'cleave', 'indomitable', 'shield',
   * 'concentrationStart', 'concentrationEnd', 'peerlessAim', 'heroicRally',
   * 'burstOfIngenuity', 'uncannyDodge', 'evasion', 'ambush', 'tacticalShift',
   * 'lastStand', 'savageAttacker'); `label` is the short text to display.
   */
  | { type: 'feature'; creatureId: string; id: string; label: string; targetId?: string; amount?: number; at?: GridPos; /** A detail for the visuals (Protection from Energy: the damage type). */ detail?: string }
  /**
   * A creature was forced into a hazard. Followed by its damage event and,
   * if it survives, a `move` event whose path is the single cell it climbs
   * back out onto.
   */
  | { type: 'hazard'; creatureId: string; hazard: Hazard; at: GridPos; sourceId?: string }
  /**
   * Floor hazards at work (src/core/hazards.ts). 'ventPrime': these vents glow, they erupt at the start of the next round.
   * 'ventErupt': a vent erupted (`cells` are the cells it hit; saves and damage follow as ordinary events). 'collapse': the cracked tile
   * at `at` gave way and is a chasm now (a fall event follows for whoever stood on it). 'iceBreak': thin ice broke under `creatureId`
   * (the cell is open water now).
   */
  | { type: 'hazardFx'; fx: 'ventPrime' | 'ventErupt' | 'collapse' | 'iceBreak'; ids: string[]; at?: GridPos; cells?: GridPos[]; creatureId?: string }
  /** A trap went off under a creature (see src/rules/traps.ts). `cells` are the cells its effect covered; `spent` when it will not go off again. */
  /**
   * The dragon's lair at work (src/core/lair.ts, floor 20). 'show': the marks now on the floor (replaces what was shown): strikes
   * announced for the next round and lingering zones (`primed` while they only warn). 'strike': these cells were hit now (effect, then
   * the saves and damage follow as ordinary events). 'tremor': the lair shakes; `primed` announces it for the next round. 'clear': nothing left.
   */
  | { type: 'objective'; fx: 'start' | 'tick' | 'primed' | 'broken' | 'restart' | 'ring' | 'ended' | 'done'; kind: 'ritual' | 'alarm'; text: string; at?: GridPos }
  /**
   * Something happens to an attackable object (src/core/objects.ts): 'tick' (a hatching one is closer), 'hatch' / 'release' (creatures come out; `text` names them),
   * 'broken' (it fell; a volatile one's burst follows as a deathBurst), 'anchorBroken' (a boss's anchor fell; `left` still stand), 'unanchored' (the last one fell).
   */
  | { type: 'object'; fx: 'tick' | 'hatch' | 'release' | 'broken' | 'anchorBroken' | 'unanchored'; creatureId: string; kind: string; cls: ObjectInfo['cls']; text: string; at: GridPos; left?: number }
  /** A creature of the floor joins the fight in progress (an alarm's reinforcements) at a cell by the door. */
  | { type: 'join'; creatureId: string; at: GridPos; creature: Creature }
  | { type: 'lairFx'; fx: 'show' | 'strike' | 'tremor' | 'clear'; marks?: LairMarkView[]; cells?: GridPos[]; element?: DamageType; primed?: boolean; label?: string }
  | { type: 'trap'; trapId: string; name: string; creatureId: string; at: GridPos; cells: GridPos[]; damageType: DamageType; spent: boolean }
  | { type: 'conditionAdded'; creatureId: string; condition: Condition }
  | { type: 'conditionRemoved'; creatureId: string; condition: Condition }
  /** A Divine Smite landed: its radiant damage event follows. `slotLevel` is the spell level it was cast at. */
  | {
      type: 'smite';
      creatureId: string;
      targetId: string;
      amount: number;
      slotLevel: number;
      crit: boolean;
      label?: string;
      element?: EffectElement;
      /** A runed weapon's spell: picks its own visual effect (src/render/spellFx.ts). */
      spellId?: string;
      /** An area rune: the cells the blast covers. */
      cells?: GridPos[];
    }
  /**
   * Hunter's Mark: 'set' (first mark), 'move' (jumps from `fromId` to the new target), 'hit' (a marked hit with `amount`
   * extra damage) and 'end' (the target died or the concentration ended: the reticle goes).
   */
  | { type: 'mark'; creatureId: string; targetId: string; state: 'set' | 'move' | 'hit' | 'end'; fromId?: string; amount?: number }
  | { type: 'death'; creatureId: string }
  /**
   * A summoned creature appears (src/rules/summon.ts). `creature` is the live creature (it is in `combat.creatures()` from now on);
   * `at` is the cell it appears on. It acts straight after its summoner in the initiative order.
   */
  | { type: 'summon'; creatureId: string; summonerId: string; at: GridPos; creature: Creature }
  /**
   * A summoned creature is gone: 'slain' (0 hit points), 'concentration' (its summoner lost the spell), 'summoner' (the summoner fell) or
   * 'fight' (the fight ended). No body, no loot, no experience.
   */
  | { type: 'dismiss'; creatureId: string; reason: 'slain' | 'concentration' | 'summoner' | 'fight' | 'broken' | 'hatched'; at: GridPos }
  /**
   * A creature leaves the fight alive: 'door' (Dimension Door or Teleport) or 'mist' (a vampire's Misty Escape); the game layer sets it down elsewhere when
   * the fight ends. 'flee' and 'crumble' (morale, src/rules/morale.ts) are for good: it counts as defeated, without a body.
   */
  | { type: 'escape'; creatureId: string; kind: 'door' | 'mist' | 'banish' | 'flee' | 'crumble'; at: GridPos }
  /** A Death Throe: the creature glows `element` for a beat, then bursts over `cells` (the damage events follow). */
  | {
      type: 'deathBurst';
      creatureId: string;
      label: string;
      element: DamageType;
      at: GridPos;
      cells: GridPos[];
      /** What the burst leaves on the ground (burning embers, ice, a poison haze, an acid pit) over `cells`, until the round `until` has ended; for the picture only. */
      linger?: { kind: 'burning' | 'ice' | 'cloud' | 'corrode'; cells: GridPos[]; until: number };
    }
  | { type: 'combatEnd'; winner: Faction }
  /** A recharging action (a breath weapon) was spent (`ready` false) or came back (`ready` true); the renderer drives a dragon's throat glow from it. */
  | { type: 'recharge'; creatureId: string; actionId: string; ready: boolean }
  /** Anything else worth telling the player (trait triggers, recharge, etc.). */
  | { type: 'log'; text: string };

/**
 * A running fight. Created by the rules engine from the creatures involved and
 * a NavGrid. Mutates the Creature objects it was given.
 */
/** How the fight opens, from the Stealth contest (src/rules/stealth.ts). Omitted: nobody is surprised. */
export interface CombatBeginOptions {
  /** Creature ids that roll Initiative with Disadvantage. */
  surprised?: readonly string[];
  /** The hero ('player') starts unseen: Advantage on its first attack, which ends it. */
  heroUnseen?: boolean;
  /**
   * HOUSE RULE (Ambush): the hero engaged the group unseen (never a boss), so the fight opens with an AMBUSH TURN: the hero
   * alone takes one full turn before Initiative order begins (Advantage on all its attacks; a ranged Attack action may be
   * taken twice; no reactions against it). Needs a living hero.
   */
  ambush?: boolean;
  /** The monster whose ambush surprised the hero (it gets the "Ambush!" callout). */
  ambushBy?: string;
  /** HOUSE RULE (parley lost): the foes get a free surprise round: every enemy acts before the hero's side in the first round. */
  foesFirst?: boolean;
  /** Log lines that explain the contest, written before the Initiative line. */
  notes?: readonly string[];
  /**
   * HOUSE RULE (Prepared Hunter, src/rules/prepare.ts): spells the hero cast BEFORE the fight (slot already spent). Called before
   * Initiative, each time with the combat in "precast" mode (canUse, validTargets and areaCells answer for the hero, actions cost
   * nothing and no slot): returns the next cast, or null when done. A pack or spirit is placed by the caller's own choice of point.
   */
  precast?: (combat: CombatApi, nav: NavGrid) => PrecastStep | null;
  /** HOUSE RULE (summon spells last 3 fights): the hero's spirits from earlier fights on this floor (`PlayerCharacter.summons`); they stand beside the hero as the fight opens. */
  carried?: readonly Creature[];
}

/** One prepared spell cast as the fight starts: the action command plus the slot level it was prepared with (a higher slot scales the spell). */
export type PrecastStep = { type: 'action'; actionId: string; targetId?: string; point?: GridPos; slotLevel?: number };

export interface CombatApi {
  readonly round: number;
  /** Creature ids in initiative order (dead creatures stay in the list). */
  readonly order: readonly string[];
  /** Whose turn it is. */
  readonly activeId: string;
  readonly turn: Readonly<TurnState>;
  readonly isOver: boolean;
  readonly winner: Faction | null;
  /** Events from rolling initiative and starting the first turn. Call once. */
  begin(options?: CombatBeginOptions): GameEvent[];
  /** True during the Ambush turn (round 0): the hero alone is acting, before Initiative order begins. */
  readonly ambushTurn: boolean;
  /** Creatures that were Surprised as the fight began (they rolled Initiative with Disadvantage). */
  readonly surprised: readonly string[];
  creature(id: string): Creature | undefined;
  creatures(): Creature[];
  /** Vanish (HOUSE RULE, Hide made automatic): enemies that lost track of the hero and the cell they last knew it at. */
  lostTrack(): readonly { id: string; cell: GridPos }[];
  /** True while every living enemy has lost track of the hero. */
  heroHidden(): boolean;
  /** The hero's Stealth numbers when the Vanish rule is on (see CombatOptions.heroStealth). */
  readonly heroStealth: { bonus: number; mode: 'normal' | 'advantage' | 'disadvantage' } | undefined;
  /**
   * The boss's lair acts each round on Initiative count 20 (src/rules/lairActions.ts): the number of creatures in `order` that act before it, or
   * undefined when no lair is at work in this fight. The HUD draws a "Lair" chip at that place.
   */
  readonly lairAt: number | undefined;
  /** What the lair has announced and not yet landed, for the HUD. */
  readonly lairNext: string | undefined;
  /** The fight's objective (src/rules/objectives.ts), while it is on: the chip text, what stops it, and who to go for. Undefined when there is none or it is over. */
  readonly objective: ObjectiveView | undefined;
  /** Cells the active creature can still walk to this turn (includes its own cell at cost 0). */
  reachable(): ReachableCell[];
  /**
   * Floor hazards (src/core/hazards.ts): set by the drivers that play a turn for the AI or the bot. While true, `reachable()` leaves out
   * cells the active creature should not end a move on (a vent about to erupt, thin ice, a cracked tile under a Large creature, and for
   * the hero's side only those it has noticed). The human's reach (the UI) never sets it.
   */
  safeReach?: boolean;
  /** True when the active creature should not end a move on this cell (see `safeReach`); the drivers trim moves that would. */
  unsafeCell?(p: GridPos): boolean;
  /**
   * Every action the active creature has right now: its `actions` plus any
   * generated on the fly (e.g. Break Free while restrained). Includes actions
   * that currently fail `canUse`; the HUD shows those disabled.
   */
  availableActions(): ActionDef[];
  /** Whether the active creature can use this action right now, and why not. */
  canUse(actionId: string): { ok: boolean; reason?: string };
  /** Ids of creatures the active creature could legally target with this action from where it stands. */
  validTargets(actionId: string, withObjects?: boolean): string[];
  /** The attackable objects in this fight (src/core/objects.ts), broken ones included. Not in `order`; `creatures()` lists them too (they take a cell). */
  objects(): Creature[];
  /** A hatching object: rounds left before it breaks open (counted at the start of each round); undefined for anything else. */
  hatchLeft?(id: string): number | undefined;
  /** What a boss draws from its standing anchors now (regen per turn start, resists all damage) and how many stand; zeros for any other creature. */
  anchorBoonOf?(id: string): { regen: number; resistAll: boolean; standing: number };
  /** Chance (0..1) that this attack hits, or that the target fails the save; null if not applicable. */
  hitChance(actionId: string, targetId: string): number | null;
  /** A runed weapon's attack on this target: whether its spell would fire, as one short line, and the area it would cover (empty for a single target). Null for any other action. */
  runePreview?(actionId: string, targetId: string): { text: string; cells: GridPos[] } | null;
  /** Cells covered by an area action if aimed at `point`. */
  areaCells(actionId: string, point: GridPos): GridPos[];
  /**
   * Ids of the creatures that would make an opportunity attack if the active creature walked this path now (in the
   * order they would strike). Empty when it has Disengaged, when the movement is free (Tactical Shift) or nobody can react.
   */
  opportunityThreats(path: GridPos[]): string[];
  /**
   * Apply a command for the active creature. Returns the resulting events,
   * including the start of the next turn after 'endTurn'. Throws on an
   * illegal command.
   */
  execute(command: Command): GameEvent[];
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

/**
 * 'shoot', 'block' and 'dodge' are optional extras: a model without the clip
 * falls back to 'attack' (for shoot) or a procedural motion.
 */
export type AnimName = 'idle' | 'walk' | 'attack' | 'hit' | 'death' | 'cast' | 'shoot' | 'block' | 'dodge';

/** The look of a spell or missile effect, usually its damage type. */
export type EffectElement =
  | 'physical'
  | 'fire'
  | 'cold'
  | 'lightning'
  | 'force'
  | 'acid'
  | 'radiant'
  | 'necrotic'
  | 'poison'
  | 'thunder'
  | 'psychic'
  | 'heal'
  | 'holy'
  | 'arcane'
  /** Green-gold: Hunter's Mark. */
  | 'hunt';

/** Where an effect starts or ends: an entity (by id) or a cell. */
export type EffectAnchor = string | GridPos;

/**
 * A short one-shot visual. The renderer resolves each when its main beat
 * lands (a projectile arriving, a burst at full size), so the game can time
 * damage numbers and sounds to it. All are brief (about 0.2 to 0.6 s).
 */
export type VisualEffect =
  /** Something that flies: an arrow, bolt, javelin, rock, dart, or a spell bolt. `count` > 1 fires a volley (Magic Missile). A miss flies past. */
  | {
      kind: 'projectile';
      from: EffectAnchor;
      to: EffectAnchor;
      shape: ProjectileShape;
      /** A runed weapon's element: the shot trails it (embers, glitter, crackle ...). */
      trail?: EffectElement;
      /** The weapon's +N (1..3) or magic ammunition: a faint glow and a longer pale trail. */
      plus?: number;
      /** The target is the hero's Hunter's Mark quarry: a green glint on the head and a green flash on impact. */
      marked?: boolean;
      /** Weapon shots: a natural 20, a miss that only just missed the armour, or a hit that drops the target. */
      crit?: boolean;
      glance?: boolean;
      kills?: boolean;
      element: EffectElement;
      hit: boolean;
      count?: number;
    }
  /** An instant line between two points (Ray of Frost, Lightning Bolt along its cells). */
  | { kind: 'beam'; from: EffectAnchor; to: EffectAnchor; element: EffectElement }
  /** A flash across a set of cells from an origin: cones, lines, and bursts (Burning Hands, Fireball, Thunderwave, breath weapons). */
  | { kind: 'area'; origin: EffectAnchor; cells: GridPos[]; element: EffectElement }
  /** Something on or around one entity: healing motes, a shield dome, a blessing ring, a buff or debuff shimmer. */
  | { kind: 'aura'; on: EffectAnchor; style: 'heal' | 'shield' | 'bless' | 'buff' | 'debuff' | 'teleport'; element?: EffectElement }
  /** The moment a blow lands: knock-back away from `from`, a brief freeze, and camera shake scaled by `strength` (0..1; crits and boss hits near 1). */
  | { kind: 'impact'; on: string; from?: EffectAnchor; strength: number; element?: EffectElement }
  /** Divine Smite: a golden flash along the attacker's arm, a radiant burst and light pulse on the target, a ring of motes. `big` for a critical hit. */
  | { kind: 'smite'; from: EffectAnchor; on: EffectAnchor; big?: boolean; element?: EffectElement }
  /** Hunter's Mark: a short green-gold tether from the hunter to the quarry, with sparks on it. */
  | { kind: 'tether'; from: EffectAnchor; to: EffectAnchor }
  /**
   * A spell with its own look (src/render/spellFx.ts, by spell or buff id): the travel from `from` to `on`, then the impact.
   * `cells` is the area it covers (Fireball, Ice Storm), `hops` the further targets a chain jumps to, `element` a tint override.
   */
  | { kind: 'spell'; id: string; from: EffectAnchor; on: EffectAnchor; cells?: GridPos[]; hops?: EffectAnchor[]; element?: EffectElement };

/** How fast combat animations play. 'skip' shows the hero's own animations fast and enemies' almost instantly. */
export type AnimationSpeed = 'normal' | 'fast' | 'skip';

/** 'guided' explains things as they come up and suggests moves; 'standard' only shows first-time hints about the controls. */
export type HelpMode = 'guided' | 'standard';

export interface ModelEntry {
  /** URL relative to the site root, e.g. 'assets/models/skeleton_warrior.glb'. */
  url: string;
  /** Scale that makes a Medium creature about 1.8 world units tall. */
  scale?: number;
  /** Extra rotation in radians so the model faces +Z. */
  rotationY?: number;
  /** Our animation names mapped to clip names inside the file. */
  animations?: Partial<Record<AnimName, string>>;
}

/** public/assets/manifest.json */
export interface AssetManifest {
  models: Record<string, ModelEntry>;
}

export type HighlightStyle = 'move' | 'path' | 'target' | 'area' | 'danger' | 'dash';

export interface CellHighlight {
  pos: GridPos;
  style: HighlightStyle;
}

export type FloatTextStyle = 'damage' | 'crit' | 'heal' | 'miss' | 'info' | 'smite';

export interface PickResult {
  /** The grid cell under the pointer, or null if it missed the floor. */
  cell: GridPos | null;
  /** The entity under the pointer, if any. */
  entityId: string | null;
}

export type QualityLevel = 'low' | 'medium' | 'high';

/** The 3D view. Implemented in src/render. Knows nothing about rules. */
/** A hostile the off-screen arrows may point at (src/ui/offscreenMarks.ts). */
export type Threat = 'normal' | 'elite' | 'boss';
/** What the game tells the renderer about one enemy turn's action (cells). */
export interface ActionFrameRequest {
  actorId: string;
  hero: GridPos;
  start: GridPos;
  end: GridPos;
  targets: readonly GridPos[];
  heroInvolved: boolean;
  path: readonly GridPos[];
}

export interface ThreatMark {
  id: string;
  threat: Threat;
  defId?: string;
  depth: number;
  name?: string;
}

/** What a binding spell leaves on the floor while it holds someone (see Renderer3D.setSpellGround): vines, a web, a burning circle. */
export interface SpellGroundView {
  kind: 'vines' | 'web' | 'glyph';
  centre: GridPos;
  cells: GridPos[];
}

/** How a floor hazard is drawn (see Renderer3D.setHazard). */
export interface HazardView {
  kind: 'vent' | 'crack' | 'thinIce' | 'slime' | 'mark';
  /** Vents: what it breathes, and whether it glows (it erupts at the start of the next round). Marks: the damage type of the effect (tints it). */
  element?: 'fire' | 'cold' | DamageType;
  /** Marks: a strike (telegraphed hit) or a lingering zone. */
  markKind?: 'strike' | 'zone';
  primed?: boolean;
  /** A collapsed tile (a dark pit) or broken ice (open water). */
  gone?: boolean;
  /** The hazard's name ("steam vent", "brimstone vent"), which tints the breath. */
  label?: string;
  /** Slime and thin ice: the patch the cell belongs to, so the renderer draws one pool for the whole patch. */
  patch?: number;
}

/** A mark of the dragon's lair as the renderer shows it. */
export interface LairMarkView {
  cell: GridPos;
  kind: 'strike' | 'zone';
  element: DamageType;
  /** Only warning (a strike due next round, a zone that starts hurting next round). */
  primed: boolean;
  label: string;
}

/** How a trap is drawn: its kind and damage type pick the shape and tint; `sprung` shows it after it went off. */
export interface TrapView {
  kind: string;
  damageType: DamageType;
  sprung: boolean;
}

/** How a noticed, unsearched cache or body is marked: a small glint above it. `trapped`: a trap the hero detected (a warning tint). */
export interface SearchMarkView {
  kind: 'cache' | 'body';
  trapped: boolean;
  /** How tall the thing is, in cells (the glint hovers above it). */
  height?: number;
}

export interface Renderer3D {
  /** Build the scene for a floor, replacing any previous floor. */
  loadFloor(plan: FloorPlan): Promise<void>;
  /**
   * Every creature occupies exactly one cell in this milestone, whatever its
   * Size: the entity is centred on `pos` and Size only affects how big it is drawn.
   */
  spawnEntity(id: string, visual: VisualSpec, pos: GridPos, opts: { faction: Faction; size: Size; defId?: string; named?: boolean }): void;
  removeEntity(id: string): void;
  /** Animate an entity along a path; resolves when it arrives. */
  moveEntity(id: string, path: GridPos[]): Promise<void>;
  /** Teleport without animation. */
  placeEntity(id: string, pos: GridPos): void;
  /** Play a one-shot animation, optionally turning to face a cell first; resolves when done. */
  playAnim(id: string, anim: AnimName, opts?: { facing?: GridPos }): Promise<void>;
  setEntityState(
    id: string,
    /** `scale`: how big the entity is drawn, as a multiple of its normal size (1 = normal; Enlarge 1.5). It swells or shrinks to it over a moment. */
    state: {
      selected?: boolean;
      targetable?: boolean;
      hpFraction?: number;
      dead?: boolean;
      visible?: boolean;
      scale?: number;
      /** How solid the entity is drawn, 0 to 1 (1 = normal; an invisible hero about 0.35). It fades to it over a moment. */
      veil?: number;
      /** Scout silhouette: a group the hero only hears is drawn this faint (0 to 1; 1 = off), without bars or targeting. */
      silhouette?: number;
      /** Illusory duplicates drawn circling the entity (Mirror Image), 0 to 3. */
      images?: number;
      /** A rotating rune hovers above the entity while it is the quarry of Hunter's Mark. */
      marked?: boolean;
      /** Lasting markers drawn on the entity while a condition or buff lasts (src/render/spellFx.ts STATUS_IDS); the list replaces the previous one. */
      statuses?: string[];
      /** A small "?" hovers above an enemy that lost track of the hero (Vanish). */
      lost?: boolean;
      /** HOUSE RULE (flight): floats about 15 feet up with a shadow below. */
      aloft?: boolean;
      /** A fallen body that can be searched: it stays pickable (a tap walks the hero to it). */
      searchable?: boolean;
      /** A small gold key glints over the entity: the floor's key-carrier, or the hero holding the key up for a moment. */
      keyed?: boolean;
      /** Dragons: the breath weapon is recharged (the throat glow pulses) or spent. */
      breath?: boolean;
      /** A round badge over an attackable object: 'hatch:3' (rounds left), 'hatch:!' (it will hatch in a fight), 'seal' (sealed), 'anchor', 'quest' (the foe of a quest) or 'talk' (a character with something to say); null removes it. */
      badge?: string | null;
    },
  ): void;
  /** Rising text above an entity or cell. */
  floatText(at: string | GridPos, text: string, style: FloatTextStyle): void;
  /** A speech bubble over an entity that follows it; one at a time (a new line replaces the current one), about 2.5 s. */
  say(entityId: string, text: string): void;
  /** Replace all cell highlights. Pass [] to clear. */
  setHighlights(cells: CellHighlight[]): void;
  /** Fog of war: one byte per cell, 0 = unseen, 1 = seen. Same indexing as FloorPlan.kinds. */
  setRevealed(mask: Uint8Array): void;
  /** Move the camera target to a cell. */
  focusCamera(pos: GridPos, opts?: { instant?: boolean }): void;
  /** If set, the camera keeps following this entity. Null to stop. */
  followEntity(id: string | null): void;
  /** Tell the renderer when the hero is exploring (not fighting): the camera then follows it with a dead zone instead of centring it. */
  setExploreProbe?(fn: () => boolean): void;
  /** Tell the renderer which cell to keep in view beside the exploring hero (an unopened chest nearby), or null for none. */
  setLookProbe?(fn: () => GridPos | null): void;
  /** A floor was just entered: put the middle of the room in view (`cells`), not the hero in its doorway, in the middle of the screen. The hero stays in view. */
  frameArrival?(cells: GridPos[]): void;
  /** Follow the hero again after a drag or look-around (a new move started). */
  resumeFollow?(): void;
  /** One zoom step: the camera distance times `factor` (below 1 is closer), kept as the player's own zoom. */
  zoomCamera?(factor: number): void;
  /** Tap or click on the 3D view (not fired for drags or UI clicks). */
  onPick(cb: (pick: PickResult) => void): void;
  /** Pointer hover (mouse only); fires when the hovered cell or entity changes. */
  onHover(cb: (pick: PickResult) => void): void;
  setQuality(level: QualityLevel): void;
  /** Called with every frame's time in ms (drives the automatic quality probe). Optional: headless fakes have no frames. */
  onFrame?(cb: (dtMs: number) => void): void;
  /** Right click on the 3D view without a drag (mouse only). Optional: fakes have no mouse. */
  onSecondary?(cb: () => void): void;
  /** The camera's current yaw in radians (0 looks toward grid north); keyboard steps are camera-relative. */
  cameraYaw?(): number;
  /** The mouse cursor over the 3D view: a CSS cursor name, '' for the default. */
  setCursor?(cursor: string): void;
  /** Play a one-shot effect; resolves when its main beat lands. Never rejects; unknown anchors resolve at once. */
  playEffect(effect: VisualEffect): Promise<void>;
  /** Scale the duration of entity animations, movement and effects ('fast' about 0.5x, 'skip' about 0.2x). */
  setAnimationSpeed(speed: AnimationSpeed): void;
  /** Show (or update) a trap marker on a cell: spotted traps and sprung ones. Optional: fakes and older renderers may lack it. */
  setTrap?(id: string, cell: GridPos, view: TrapView): void;
  /** Remove a trap marker (disarmed). */
  removeTrap?(id: string): void;
  /** Show (or update) the glint over a noticed, unsearched cache or body (hidden again while its cell is in the fog). */
  setSearchMark?(id: string, cell: GridPos, view: SearchMarkView): void;
  /** Take a search glint away (searched). */
  removeSearchMark?(id: string): void;
  /** Show the locked door over these cells (iron-banded, padlocked), or take it away (null: opened). */
  setGate?(cells: readonly GridPos[] | null): void;
  /**
   * Show (or update) a floor hazard on a cell: a vent (idle or glowing), a cracked tile or thin ice the hero has noticed, or the
   * look of a tile that has collapsed or ice that has broken (`gone`). Optional: fakes and older renderers may lack it.
   */
  setHazard?(id: string, cell: GridPos, view: HazardView): void;
  /** Take a hazard marker away. */
  removeHazard?(id: string): void;
  /** Spread the vines, web or glyph of a binding spell over its cells (`instant`: full grown at once), or let it wither (null). */
  setSpellGround?(id: string, view: SpellGroundView | null, instant?: boolean): void;
  /** One-shot hazard effects: a vent erupting, a tile dropping away, ice breaking. Resolves when the main beat lands. */
  /** A Death Throe: the creature glows `color` (0xRRGGBB) for `seconds`, then fades. */
  pulseEntity?(id: string, color: number, seconds: number): void;
  hazardEffect?(fx: 'ventErupt' | 'collapse' | 'iceBreak', cells: GridPos[], opts?: { element?: string }): Promise<void>;
  /** Leave a floor decal on a cell (a dead creature's blood, ichor or slime). Optional: fakes and the low tier do nothing. */
  addDecal?(id: import('./decals').DecalId, cell: GridPos): void;
  /** The Blood setting: false hides the blood decals. */
  setBlood?(on: boolean): void;
  /**
   * Combat opening frame: ease the camera (cut, with reduced motion) to take in these creatures, backing off up to the zoom limit.
   * Optional: fakes and previews do nothing.
   */
  frameCombat?(ids: string[]): void;
  /** Whether an entity or cell is inside the part of the view the HUD leaves clear. */
  isOnScreen?(at: string | GridPos): boolean;
  /** The hostiles to point at with edge arrows when they are off screen (null or empty outside a fight). */
  setThreatMarks?(marks: ThreatMark[] | null): void;
  /** Make one enemy's edge arrow flash (an attack by it happened out of view). */
  flashThreatMark?(id: string): void;
  /** The cell an entity is drawn on right now (its walk may be under way), or null. */
  entityCell?(id: string): GridPos | null;
  /**
   * Frame one enemy turn before it plays (src/render/actionFrame.ts): the camera shifts or backs off to show the actor, its path
   * end and its targets with the hero as an anchor, or stays when all of it is on screen. `moved` says the camera is on its way
   * (the game then waits for `cameraSettled` before an attack); `followed` that it tracks the actor along a long walk.
   */
  frameAction?(input: ActionFrameRequest): { moved: boolean; followed: boolean; heroKept: boolean; fits: boolean };
  /** Resolves when the camera has (nearly) arrived, or after `maxMs`; at once when it is not moving. */
  cameraSettled?(maxMs: number): Promise<void>;
  /** How many times the player has moved the camera by hand (drag, pinch, wheel, keys). */
  cameraMoves?(): number;
  /**
   * The hero's turn in a fight: undo an action zoom-out and come back to the hero when the camera was sent away, or recentre when the
   * hero is off screen; does nothing when the hero is in view and the camera has not been moved for the enemy. Keeps the player's zoom.
   */
  returnToHero?(): void;
  /** The View entry of the menu: the default zoom for this screen and the camera on the hero again. */
  resetView?(): void;
  /** After a fight: undo the zoom-out of the opening frame, unless the player has zoomed or panned since. */
  releaseCombatFrame?(): void;
  start(): void;
  stop(): void;
  dispose(): void;
}

// ---------------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------------

export interface HudAction {
  id: string;
  name: string;
  description: string;
  icon?: string;
  cost: ActionCost;
  enabled: boolean;
  /** Why it is disabled, for the tooltip. */
  disabledReason?: string;
  /** True while the player is choosing a target for it. */
  selected: boolean;
  /** Remaining uses, when the action draws on a resource (for a slot spell: slots it could still use). */
  usesLeft?: number;
  /** 'more': listed under the "More" menu, not on the bar. */
  menu?: 'more';
  /** Guided mode only: this is the adviser's suggested move right now; the HUD gives it a soft glow. */
  suggested?: boolean;
  /** A healing potion while the hero is badly hurt: the HUD gives it a subtle red glow. */
  urgent?: boolean;
  /** The item a quick-slot action uses (drink_/use_), so the bar can show its painted icon. */
  itemId?: string;
  /** A spell the hero casts on the companion ("Cure Wounds (Pseudodragon)"): the HUD lists it in the companion menu, not the bar. */
  forCompanion?: boolean;
}

/** Where a limited-use feature comes from: the hero's class, species, a feat or background spell, or a house rule (Last Stand). */
export type HudFeatureSource = 'class' | 'species' | 'feat' | 'house';

export interface HudInitiativeEntry {
  id: string;
  name: string;
  faction: Faction;
  hpFraction: number;
  active: boolean;
  dead: boolean;
  /** Surprised as the fight began (shown through the first round). */
  surprised?: boolean;
  /** The hero's free Ambush turn (acting alone, before Initiative order): its tile is tagged. */
  ambush?: boolean;
  /** A swarm shown as one tile: how many of its creatures are still standing. */
  count?: number;
  /** An enemy's monster data id: picks its woodcut portrait (src/ui/monsterPortraits.ts), with `id` as the instance. */
  defId?: string;
  /** This foe carries the floor's key (a gold key badge on its tile); it drops it when it falls. */
  key?: boolean;
  /** The boss's lair, acting on Initiative count 20: a small "Lair" chip, not a creature. The text is its tooltip (what it has announced). */
  lair?: string;
  /** The chip's own label when it is not the lair's ("Ritual 2/4", "Alarm!"): a fight objective stands in the order like the lair does (`lair` holds its tooltip). */
  chip?: string;
}

/** A complete snapshot of what the HUD shows. The game layer rebuilds and pushes it on every change. */
export interface HudModel {
  mode: 'explore' | 'combat';
  floor: { depth: number; themeName: string };
  /** The key slot by the floor label: present while the floor has a shut lock; `held` once the hero has the key (gold), else an empty outline. */
  key?: { held: boolean };
  /** The quest in hand (src/game/npc.ts): its goal, and whether it is met and only the telling is left. */
  quest?: { text: string; met: boolean };
  player: {
    name: string;
    /** For the round portrait beside the name: the build's species and chosen face (absent in older saves). */
    speciesId?: string;
    portrait?: string;
    level: number;
    className: string;
    hp: number;
    maxHp: number;
    tempHp: number;
    ac: number;
    conditions: Condition[];
    /** Limited-use features with pips. `source` says where each comes from, for the headings of the expanded hero panel. */
    resources: { name: string; current: number; max: number; source?: HudFeatureSource; sourceName?: string }[];
    /** Spell slots by spell level, for the pips in the hero panel ("Slots I ●●○ II ●"). Absent for a hero without slots. */
    slots?: { level: number; current: number; max: number }[];
    /** Automatic riders (Divine Smite, Hunter's Mark) with the player's policy, for the chips by the action bar. */
    riders?: { id: string; name: string; policy: RiderPolicy; hint: string }[];
    /** HOUSE RULE (Prepared Hunter): spells cast before the fight, shown as "Prepared: ..." chips until it starts. */
    prepared?: { name: string; hint: string }[];
    /** Vanish: every enemy has lost track of the hero (the "Hidden" chip). */
    hidden?: boolean;
    /** HOUSE RULE (flight): the hero is aloft (the "Flying" chip). */
    aloft?: boolean;
    /** HOUSE RULE (Downed, not dead): the hero is down at 0 HP, with its death save counts ("Down" chip with pips; "Stable" when stable). */
    down?: { successes: number; failures: number; stable: boolean };
    /** Passing effects from potions and the like: "Flying, 1 fight left". */
    timed?: { name: string; fightsLeft: number; detail?: string }[];
    /** How hurt the hero is (src/core/hpBand.ts); derived from hp/maxHp when absent. */
    hpBand?: import('./hpBand').HpBand;
  };
  /** The hero's companion, when one is travelling with them. */
  companion?: {
    id: string;
    /** What it is called: the player's name for it, else its species name. */
    name: string;
    /** Its species name ("Blink Dog"), shown beside a given name. */
    species?: string;
    role: CompanionRole;
    level: number;
    hp: number;
    maxHp: number;
    conditions: Condition[];
    /** True while it is out (dispersed at 0 HP); the HUD's greyed-out styling keys off it. */
    downed: boolean;
    /** The collar it wears: its name and what it does, one line each. */
    collar?: { name: string; effects: string[] };
    /** How hurt it is (src/core/hpBand.ts); derived from hp/maxHp when absent. */
    hpBand?: import('./hpBand').HpBand;
    /** Dispersed at 0 HP: away, in and out of fights, until the next long rest. */
    dispersed: boolean;
    stance: CompanionStance;
    /** The companion has given its one-time "set my stance" lesson: the HUD pulses the stance chip once when this turns true. */
    stanceTaught?: boolean;
    resources: { name: string; current: number; max: number }[];
    /** Out of combat, a dispersed companion the hero can call back (a class feature with `recall`): the party panel shows "Recall <name>". */
    recall?: { label: string; enabled: boolean; hint: string };
  };
  /** Present in combat only. */
  combat?: {
    round: number;
    playerTurn: boolean;
    movementLeft: number;
    speed: number;
    actionAvailable: boolean;
    bonusAvailable: boolean;
    /**
     * Weapon attacks the hero can still make this turn, once the hero has more
     * than one per Attack action (Extra Attack). Omitted for a single-attack hero.
     */
    attacksLeft?: { current: number; max: number };
    /** The action is unused and an enemy is adjacent: End Turn hints that Dodge is under "More". */
    dodgeHint?: boolean;
    initiative: HudInitiativeEntry[];
  };
  actions: HudAction[];
  /** The spell the hero is concentrating on, if any, and the turns it has left. */
  /** `fightsLeft`: a concentration that lasts fights, not rounds (a Shapechange form, a summon): the chip reads "N fights". */
  concentration?: { spellName: string; roundsLeft: number; fightsLeft?: number };
  /** Info on the hovered or selected creature. */
  target?: {
    name: string;
    /** "Large Dragon, CR 10" under the name (monsters only). */
    kind?: string;
    hp: number;
    maxHp: number;
    ac: number;
    conditions: Condition[];
    description?: string;
    /** A literary quote about the creature (src/data/monsterLore.ts); `original` is the source-language wording when it is a translation. */
    lore?: { text: string; attribution: string; original?: string };
    /** Whose side it is on; the panel reads as friendly for 'ally' and 'player'. */
    faction?: Faction;
    /** An ally stands on its far side: the hero's melee attacks have the flanking bonus. */
    flanked?: number;
    /** Cover it has against the hero from where the hero stands: the bonus to its AC and Dexterity saves. */
    cover?: 0 | 2 | 5;
    /**
     * With a push selected: what the target would be shoved into. `damage` is
     * given for a fall, lava, fire or spikes; `prone` for water.
     */
    pushInto?: { hazard: Hazard | 'fire' | 'spikes' | 'thinIce'; damage?: Dice; prone?: boolean };
    /** How it fights, once the hero has seen it act or stands close enough to judge. */
    tactic?: MonsterTactic;
    /** 0..1 hit chance with the selected action, if one is selected. */
    hitChance?: number;
    /** A runed weapon's spell on this target: "Fireball will fire" or why it is held. */
    rune?: string;
    /** An enemy: its monster data id and instance id (creature id), which pick its woodcut portrait. */
    defId?: string;
    instanceId?: string;
    /** This foe carries the floor's key (a gold key badge on its card). */
    key?: boolean;
  };
  /** Newest last. The HUD shows the tail. */
  log: string[];
  /** One-line contextual hint, e.g. "Choose a target" or "The stairs are sealed". */
  prompt?: string;
  /** Guided mode only: the adviser's suggestion in words, e.g. "Suggested: Shove the Skeleton (60%) — it falls for 3d6". */
  suggestion?: string;
  /** Short rests left before the next long rest. */
  shortRestsLeft: number;
  /**
   * True while exploring with no enemy in view, a short rest left, and
   * something to gain from one. The HUD enables its Short Rest button then.
   */
  canShortRest: boolean;
  /** Why a short rest is unavailable ("An enemy is in view", "No short rests left", "Nothing to recover"). */
  shortRestBlockedReason?: string;
  /** The hero's Hit Dice, spent automatically on short rests. */
  hitDice: { current: number; max: number; die: number };
  /** Unused rest sites remaining on this floor. */
  restSitesLeft: number;
  /**
   * True only while exploring, standing next to an unused rest site, and
   * missing anything a long rest restores. The HUD shows "Rest here" only then.
   */
  canLongRest: boolean;
}

export type UiIntent =
  | { type: 'selectAction'; actionId: string }
  | { type: 'cancel' }
  | { type: 'endTurn' }
  | { type: 'shortRest' }
  /** Long rest at the adjacent rest site. */
  | { type: 'longRest' }
  /** Change how the companion behaves. Allowed at any time, including mid-fight. */
  | { type: 'setStance'; stance: CompanionStance }
  /** Change how an automatic rider decides (the chip by the action bar). Allowed at any time. */
  | { type: 'setRiderPolicy'; riderId: string; policy: RiderPolicy }
  /** Call a dispersed companion back (explore mode; costs what the class feature says). */
  | { type: 'recallCompanion' }
  | { type: 'openMenu' }
  /** The camera buttons on the HUD: one zoom step in or out, or the camera back on the hero. */
  | { type: 'camera'; action: 'zoomIn' | 'zoomOut' | 'recenter' }
  /** Open the in-dungeon inventory (explore mode only; ignored in a fight). */
  | { type: 'openInventory' }
  /** Open the floor map (explore mode only). */
  | { type: 'openMap' }
  | { type: 'selectCreature'; creatureId: string };

/** One line of a before-and-after comparison, e.g. "Damage  1d8+3 (7.5) → 1d12+3 (9.5)". */
export interface StatChange {
  label: string;
  from: string;
  to: string;
  /** True if the change helps the hero, false if it hurts, null if it is neither. */
  better: boolean | null;
}

/** How an item compares with what the hero has equipped. Computed by the rules engine with the hero's real build. */
export interface ItemComparison {
  verdict: 'upgrade' | 'tradeoff' | 'sidegrade' | 'downgrade' | 'unsuitable' | 'owned';
  /** One short sentence, e.g. "+2 damage, −2 AC (no shield)" or "Needs Strength 15". */
  summary: string;
  changes: StatChange[];
  /** Names of items that would be put away to use it. */
  replaces: string[];
}

export interface HubShopEntry {
  item: ItemDef;
  /** The apothecary's one rotating curio of this visit (a single magic item, never legendary, never plain +N gear). */
  curio?: boolean;
  /** What this hero pays (the list price less Haggling). */
  price: number;
  /** The undiscounted price, when Haggling lowered it. */
  listPrice?: number;
  affordable: boolean;
  /** Present for weapons, armor and shields. */
  compare?: ItemComparison;
}

/** A hand that holds gear: where a smith upgrade or a sale finds the item. */
export type GearSlot = 'armor' | 'mainHand' | 'offHand' | 'ranged';

/** One upgrade the smith can do to a piece of plain gear the hero owns (see rules/smith.ts). */
export interface SmithEntry {
  /** Stable key: where the item is (a slot, or the pack), what it is and which step. */
  key: string;
  itemId: string;
  name: string;
  /** 'tier': the next armor of the line (chain mail to splint), the +N kept; 'bonus': the next +N. */
  step: 'tier' | 'bonus';
  to: string;
  toName: string;
  /** The slot the item is worn or wielded in; absent for a spare in the pack. */
  slot?: GearSlot;
  /** What this hero pays (the list price less Haggling), and the list price when it differs. */
  price: number;
  listPrice?: number;
  /** The hero level that opens this step. */
  needLevel: number;
  /** True when the hero can do it now; else `reason` says why ("Needs level 10", "Not enough gold"). */
  ok: boolean;
  reason?: string;
  /** What it changes, e.g. "AC 16 \u2192 18" or "+1 \u2192 +2 to attack and damage". */
  change: string;
}

/** Gear the smith cannot change (an item with magic of its own) or has nothing more to do for. */
export interface SmithNote {
  itemId: string;
  name: string;
  slot?: GearSlot;
  reason: string;
}

/** An item the smith buys: half its list value. */
export interface SellEntry {
  itemId: string;
  name: string;
  price: number;
  /** How many the hero owns, and how many of them are spare (in the pack, not worn or wielded). */
  count: number;
  spare: number;
  /** True when selling it takes it off the hero (no spare copy): the screen asks to confirm. */
  inUse: boolean;
}

/** The smith's side of the hub. */
export interface SmithModel {
  level: number;
  entries: SmithEntry[];
  notes: SmithNote[];
  sell: SellEntry[];
}

/** What a rest would do, shown before the player commits to it. */
export interface RestPreview {
  kind: 'short' | 'long';
  /** Lines such as "Recover about 15 HP (2 Hit Dice)", "Second Wind restored", "Your Blink Dog recovers 9 HP". */
  gains: string[];
  /** Lines such as "This site cannot be used again", "1 short rest left afterwards". */
  costs: string[];
  /** True when little would be gained, so the dialog can advise saving it. */
  wasteful: boolean;
}

/** A first-time hint or a guided explanation. */
export interface HintRequest {
  /** Stable id; a hint is shown at most once per player unless `repeat` is set. */
  id: string;
  title?: string;
  text: string;
  /** What it points at. An action id points at that button on the action bar. */
  anchor?: 'actionBar' | 'bag' | 'endTurn' | 'player' | 'companion' | 'target' | 'rest' | 'log' | 'initiative' | 'center' | { actionId: string };
  /** Dismiss automatically after this many seconds (default: stays until dismissed or replaced). */
  seconds?: number;
}

/** What the between-floors hub shows. */
/** One way down from the hub: what can be seen of the floor below from its stairs. */
export interface StairsOption {
  id: 'main' | 'side';
  themeName: string;
  tagline: string;
  /** Who lives there, most common first: "undead, fiends". */
  foes: string;
  /** What sets the floor apart: "Vault", "Locked boss door", "4 chests", "Lava". */
  features: string[];
}

export interface HubModel {
  /** Whether the hero is drawn with headgear (see GearModel.helm). */
  helm?: GearModel['helm'];
  /** The floor about to be entered. */
  nextDepth: number;
  nextThemeName: string;
  /** Two ways down, when there is a choice: the picked one is what Descend takes. */
  stairs?: { options: StairsOption[]; chosen: StairsOption['id'] };
  /**
   * `character.inventory` lists everything owned, including equipped items
   * (which are also named in `character.equipped`).
   */
  character: PlayerCharacter;
  /** Definitions for every item id in the character's inventory and equipment. */
  items: Record<string, ItemDef>;
  characterSummary: { name: string; className: string; speciesName: string; ac: number; feats?: { name: string; summary: string }[]; blessings?: { name: string; summary: string }[] };
  /** Present when the character has a level to take. */
  levelUp?: LevelUpPreview;
  shop: HubShopEntry[];
  /** The smith: upgrades to the plain gear the hero owns, and what it buys. */
  smith?: SmithModel;
  /** The hero's Haggling discount in percent (0 to 25) and the formula for its tooltip. */
  haggle?: { percent: number; tooltip: string };
  /**
   * Present once the hero is about to reach COMPANION_JOIN_LEVEL or beyond.
   * The player picks one companion, and may swap at every hub visit.
   * `required` is true when none has been chosen yet: Descend waits for a pick.
   */
  companions?: { options: CompanionInfo[]; chosenId: string | null; required: boolean };
  /**
   * Per owned item id: what the pack screen needs beyond the ItemDef. Filled by
   * the game from the rules; the UI shows it and never works it out itself.
   */
  itemNotes?: Record<string, HubItemNote>;
  /** The abilities raised by tomes read, with the score now (for "Strength 22 (tome)"). */
  tomes?: { ability: Ability; name: string; read: number; score: number }[];
  /** Attunement in use, e.g. { used: 2, limit: 3 }. */
  attunement?: { used: number; limit: number };
  /** The four quick slots in order; null is an empty slot. `count` is the stack size. */
  quickSlots?: ({ itemId: string; count: number } | null)[];
  /** The name the player gave the chosen companion, if any (shown in the picker's name field). */
  companionName?: string;
  /** The id of the collar the chosen companion wears, if any (its definition is in `items`). */
  companionCollar?: string;
}

/**
 * What the pack screen shows, in the hub (between floors) and in the dungeon (the bag): the hero's gear and pack with
 * the notes the screen needs, and the companion's collar. The hub's HubModel carries the same fields.
 */
export interface GearModel {
  character: PlayerCharacter;
  items: Record<string, ItemDef>;
  characterSummary: { name: string; className: string; speciesName: string; ac: number; feats?: { name: string; summary: string }[]; blessings?: { name: string; summary: string }[] };
  itemNotes?: Record<string, HubItemNote>;
  attunement?: { used: number; limit: number };
  quickSlots?: ({ itemId: string; count: number } | null)[];
  /** The travelling companion, when there is one: for the collar block. */
  companion?: { name: string; species: string; collar?: string; dispersed: boolean };
  /** The abilities raised by tomes read, with the score now (for "Strength 22 (tome)"). */
  tomes?: { ability: Ability; name: string; read: number; score: number }[];
  /** Whether the hero is drawn with headgear; absent when what they wear has none. */
  helm?: { kind: 'helmet' | 'hat' | 'hood'; shown: boolean };
  /** True in the dungeon: the pack offers "Drink" for potions. */
  canDrink?: boolean;
  /** False in the dungeon outside a rest: attunement buttons are disabled ("Attune during a rest."). Absent means allowed (the hub). */
  attuneNow?: boolean;
  /** True on the rest screen's attunement step: the pack opens as "Attunement" with a line on choosing. */
  restStep?: boolean;
  /** What the last change said (why something was refused, what an equip put away). */
  notice?: string;
}

export interface HubItemNote {
  /** Plain lines for the item's effects ("+1 to AC", "Resistance to fire", "Cast Fireball, 3 charges"). */
  effects: string[];
  /** Where it is worn, if it is. */
  wornIn?: WornSlot | 'ring2';
  /** Can be put on or wielded now; `reason` says why not. */
  canEquip: boolean;
  reason?: string;
  needsAttunement: boolean;
  attuned: boolean;
  /** False when attunement is full or the item needs none. */
  canAttune: boolean;
  /** True when the item does nothing right now (needs attunement and is not attuned). */
  inert: boolean;
  /** A consumable that may sit in a quick slot. */
  quickable: boolean;
  compare?: ItemComparison;
}

export type HubIntent =
  /** Leave for the title with the hub saved as it stands (Continue reopens it). */
  | { type: 'saveQuit' }
  | { type: 'confirmLevelUp'; choices: Record<string, string> }
  | { type: 'buy'; itemId: string }
  /** The smith changes a piece of plain gear (`slot`: the one worn or wielded; absent: a spare in the pack). */
  | { type: 'smithUpgrade'; itemId: string; step: 'tier' | 'bonus'; slot?: GearSlot }
  /** Sell an item to the smith for half its value; `confirm` is needed to sell the last copy of something in use. */
  | { type: 'sell'; itemId: string; confirm?: boolean }
  | { type: 'equip'; itemId: string }
  /** Take off a worn item (also ends its attunement). */
  | { type: 'unequip'; itemId: string }
  | { type: 'attune'; itemId: string }
  | { type: 'unattune'; itemId: string }
  /** Put a consumable in quick slot 0..3, or clear the slot with null. */
  | { type: 'setQuickSlot'; slot: number; itemId: string | null }
  | { type: 'chooseCompanion'; id: string }
  /** Name the chosen companion (sanitized by the game; empty clears it back to the species name). */
  | { type: 'nameCompanion'; name: string }
  /** Put a Collar of Protection from the hero's pack on the companion (a collar already worn goes back to the pack). */
  | { type: 'equipCollar'; itemId: string }
  /** Take the companion's collar off, back into the hero's pack. */
  | { type: 'removeCollar' }
  /** Read a stat tome from the pack (out of combat). */
  | { type: 'read'; itemId: string }
  /** Draw the hero with or without their helmet, hood or hat (looks only). */
  | { type: 'showHelm'; show: boolean }
  /** Pick which stairs Descend takes. */
  | { type: 'chooseStairs'; id: StairsOption['id'] }
  | { type: 'descend' };

/** The intents of the pack screen, shared by the hub and the in-dungeon inventory (the dungeon adds drinking a potion). */
export type GearIntent = Extract<HubIntent, { type: 'equip' | 'unequip' | 'attune' | 'unattune' | 'setQuickSlot' | 'equipCollar' | 'removeCollar' | 'read' | 'showHelm' }> | { type: 'drink'; itemId: string };

/**
 * The DOM overlay. Implemented in src/ui. Pure presentation: it renders the
 * models it is given and reports intents. It never imports rules or render.
 */
/** One pickup batch, for the loot pop-up. The log line is separate. */
export interface LootEvent {
  /** Where it came from: an ordinary chest, the boss's hoard, or something else found. */
  source: 'chest' | 'boss' | 'found' | 'vault' | 'key' | 'gift';
  gold: number;
  items: { itemId: string; quantity: number }[];
}

/** What the boss intro banner shows (src/game/bossIntro.ts builds it, src/ui/bossIntro.ts draws it). */
export interface BossIntroInfo {
  defId: string;
  /** The boss creature's id (picks its portrait variant). */
  key: string;
  depth: number;
  /** "Grisk". */
  name: string;
  /** "the Red-Handed" (empty when the boss has none). */
  epithet: string;
  /** "Goblin Boss". */
  typeLabel: string;
  /** "Large Dragon, CR 10": size, creature type and challenge rating (empty without a stat block). */
  kindLine?: string;
  family: string;
  /** The spoken line. */
  line: string;
  /** The hero holds the kit's bane. */
  bane?: { itemId: string; name: string };
  /** The floor's note about the kit, when the hero found it but holds no bane. */
  hint?: string;
  /** A literary epitaph for the boss (src/data/monsterLore.ts), when it has lore. */
  epitaph?: { text: string; attribution: string };
  /** The boss can parley (the Talk chip is shown a little brighter; it is off for every boss for now). */
  talk: boolean;
}

export interface GameUi {
  /**
   * The slot picker. For `new` and `delete` the screen first awaits `confirmAction`
   * and only resolves when it says yes (otherwise the title stays up).
   */
  showTitle(opts: { slots: SaveSlotView[]; confirmAction?: (choice: TitleChoice) => Promise<boolean> }): Promise<TitleChoice>;
  /** The title's live 3D backdrop is up (true: the painted still fades out) or gone. Optional: headless fakes have no screens. */
  setTitleLive?(on: boolean): void;
  /** Resolves null when the player backs out to the title. */
  showCreation(options: CreationOptions): Promise<CharacterBuild | null>;
  /** Show the HUD (idempotent) and update it. */
  setHud(model: HudModel): void;
  hideHud(): void;
  onIntent(cb: (intent: UiIntent) => void): void;
  /** Show the hub; `onIntent` is called for each action and returns the updated model. Resolves on 'descend'. */
  showHub(model: HubModel, onIntent: (intent: HubIntent) => HubModel): Promise<void>;
  showDeath(info: { depth: number; killedBy: string }): Promise<'retry' | 'quit'>;
  /** The victory screen: the dragon falls, the hoard, the run summary. 'new': start a new run in the slot; 'title': back to the title. */
  showVictory(info: { floorsCleared: number; summary?: VictorySummary }): Promise<'new' | 'title'>;
  /**
   * The boss intro card as the fight opens. Resolves when the player skips it (tap, click or any key); the game times it
   * and calls `bossIntroEnd`. `short` is the quick version (a family already seen this run). Optional: headless fakes and the bot skip it.
   */
  bossIntro?(info: BossIntroInfo, opts: { short: boolean; reducedMotion: boolean }): Promise<void>;
  /** Take the boss intro card down (it also ends when skipped). */
  bossIntroEnd?(): void;
  /** Brief centered banner, e.g. "Floor 2: The Forgotten Crypt" or "Combat!". */
  banner(text: string, subtext?: string, epitaph?: { text: string; attribution: string }): void;
  /** A small pop-up of what was just picked up (gold and items). */
  loot(event: LootEvent): void;
  /** A short-lived note of a blow that landed out of view: the attacker's portrait and a line ("Goblin hits Pip for 5"). At most two show. */
  actionToast?(toast: { text: string; defId?: string; id?: string; depth?: number }): void;
  /** A small, quiet "now playing" note when a piece of music starts. Dropped while a dialog or screen is open. */
  nowPlaying?(info: { title: string; composer: string }): void;
  /** Full-screen loading veil with a message; call with null to hide. */
  setLoading(message: string | null): void;
  /**
   * The pause menu (opened by the game on the 'openMenu' intent). Resolves
   * when the player picks something: resume, a new quality level, or abandon
   * the run (after an in-menu confirmation).
   */
  showMenu(state: {
    /** The tier in use now. */
    quality: QualityLevel;
    /** Graphics is on Auto (the tier above is then the automatic one). */
    auto?: boolean;
    depth: number;
    muted?: boolean;
    help?: HelpMode;
    speed?: AnimationSpeed;
    /** Companion chatter; the menu shows the row when given. */
    chatter?: ChatterMode;
    /** Blood decals on or off; the menu shows the row when given. */
    blood?: boolean;
    /** "Camera follows enemy turns" (on by default); the menu shows the row when given. */
    followEnemyTurns?: boolean;
    /** Music settings (volume, per-place pieces, own MIDI files); the menu shows a Music page when given. */
    music?: import('../audio/music/controller').MusicPanelApi | null;
  }): Promise<MenuResult>;
  /** Asked once when a new game starts: "New to this kind of game?" */
  showHelpChoice(): Promise<HelpMode>;
  /**
   * A small modal question over the game (rest confirmations and the like).
   * Resolves true on confirm. When `rememberKey` is given the dialog offers
   * "Don't ask again"; `remember` is then true if the player ticked it.
   */
  confirm(q: {
    title: string;
    lines: string[];
    warning?: string;
    confirmLabel: string;
    cancelLabel?: string;
    rememberKey?: string;
    /** A third choice between cancel and confirm; choosing it resolves `{ ok: false, alt: true }`. */
    altLabel?: string;
    /** The confirm button is styled as dangerous. */
    danger?: boolean;
    /** Cancel has the focus and Enter on the dialog cancels: only an explicit pick confirms. */
    defaultCancel?: boolean;
    /** No answer is the expected one: the buttons all look alike. */
    even?: boolean;
  }): Promise<{ ok: boolean; remember: boolean; alt?: boolean }>;
  /** Show a hint (replacing any hint on screen); the callback fires when the player dismisses it or turns tips off. */
  showHint(hint: HintRequest, onClose?: (result: 'dismissed' | 'tipsOff') => void): void;
  /** Remove the hint with this id if it is showing (the player did the thing). */
  clearHint(id: string): void;
  /** Close the hint callout that is showing, if any. Returns true when there was one. */
  dismissHint?(): boolean;
  /** True while a full-screen screen, a confirm dialog or a lock puzzle is up (keys then belong to it, not the floor). */
  modalOpen?(): boolean;
  /** Open the "How to play" page (also reachable from the pause menu). */
  showHowToPlay(opts?: { controls?: boolean }): Promise<void>;
  /** The in-dungeon inventory (out of combat): `onIntent` applies each change and returns the updated model. Resolves when it is closed. */
  showInventory(model: GearModel, onIntent: (intent: GearIntent) => GearModel): Promise<void>;
  /** The floor map. Resolves with the explored cell the player picked to walk to, or null when it is just closed. Optional: headless fakes have none. */
  showMap?(model: FloorMapModel): Promise<GridPos | null>;
  /**
   * Play a chest's lock puzzle as a modal over the (paused) game. Always
   * resolves: forcing the lock or closing the puzzle gives outcome 'skipped'
   * and grade 'none'.
   */
  playPuzzle(req: PuzzleRequest): Promise<PuzzleResult>;
  /**
   * The parley offer (HOUSE RULE): a foe that offers a game instead of a fight, before combat begins. Resolves with the choice.
   * Optional: headless fakes and the bot skip it (the bot always plays, see src/game/parley.ts).
   */
  parleyOffer?(info: ParleyOfferInfo): Promise<'fight' | 'play'>;
  /** Take the offer card down (it also ends when a choice is made). */
  parleyOfferEnd?(): void;
  /** The disguise talk (HOUSE RULE, Warlock only, src/game/disguiseTalk.ts): a group that has not noticed the disguised hero, with the asks and their odds. Optional: headless fakes skip it (the bot picks by odds). */
  talkOffer?(info: TalkOfferInfo): Promise<TalkChoice>;
  talkOfferEnd?(): void;
  /** The locked cage card (src/game/cage.ts): what the hero may try, with the odds. Resolves with the choice; shown again after a try that leaves the cage shut. Optional: headless fakes skip it (the bot picks by rule). */
  cageOffer?(info: CageOfferInfo): Promise<CageChoice>;
  cageOfferEnd?(): void;
  /**
   * The conversation card (src/game/npc.ts): one line said, and what the hero may answer. Resolves with the id of the option chosen ('leave' for Escape). The card
   * stays up between answers, until npcTalkEnd. Optional: without it no character turns up.
   */
  npcTalk?(info: NpcTalkInfo): Promise<string>;
  npcTalkEnd?(): void;
  /** The knights and knaves puzzle of a parley, as a modal over the paused floor. Always resolves. */
  playParley?(req: ParleyRequest): Promise<ParleyResult>;
  /** The inn (a hub of the games on their own, from the title). Optional: headless fakes have none. */
  showInn?(model: InnModel): Promise<InnChoice>;
  /** The card after a game at the inn. */
  showInnResult?(view: InnResultView): Promise<InnAfter>;
}

export type MapMarkKind = 'hero' | 'companion' | 'stairs' | 'stairsShut' | 'chest' | 'campfire' | 'lock' | 'cache' | 'trap' | 'foe' | 'unexplored' | 'npc' | 'shrine' | 'quest';

/** The floor map: only what the hero has seen (src/game/floorMap.ts builds it, src/ui/floorMap.ts draws it). */
export interface FloorMapModel {
  title: string;
  width: number;
  height: number;
  /** Per cell: 0 not seen, 1 floor, 2 wall, 3 water, 4 a drop or lava. */
  cells: Uint8Array;
  /** Camera yaw in radians: the map is turned so that up on it is away from the camera. */
  yaw: number;
  marks: { kind: MapMarkKind; pos: GridPos }[];
  /** The quest in hand, one line under the title. */
  goal?: string;
}

/** What the disguise talk card shows (src/game/disguiseTalk.ts builds it, src/ui/talk.ts draws it). */
export interface TalkOfferInfo {
  /** The lead creature of the group (its portrait). */
  defId: string;
  key: string;
  depth: number;
  /** "3 goblins". */
  name: string;
  typeLabel: string;
  line: string;
  mode: 'disguise' | 'plain' | 'beast';
  /** The one line of the small bar that comes first. */
  bar: string;
  asks: { id: string; ask: 'ignore' | 'leave' | 'join' | 'attack'; label: string; /** What it does, one short line. */ hint: string; /** Chance of success, 0..1. */ chance: number; dc: number }[];
  /** Chance a failed ask is seen through, 0..1. */
  risk: number;
  /** Failed asks so far on this group. */
  fails: number;
  companion?: { id: string; name: string };
}
/** One thing the hero may say or do on the conversation card. */
export interface NpcOption {
  id: string;
  label: string;
  /** What it does, one short line (only where it does something). */
  hint?: string;
  /** 'ask' a question, 'act' something that changes the floor, 'warn' something that starts a fight, 'more' opens or closes the list of other questions. */
  kind: 'ask' | 'act' | 'warn' | 'more';
  /** Already asked: ticked. */
  asked?: boolean;
  /** Cannot be chosen now, and why. */
  off?: string;
}
export interface NpcTalkInfo {
  /** An icon in place of a face (a shrine). */
  icon?: string;
  /** A painted face, or a monster's portrait. */
  face?: string;
  ghost?: boolean;
  defId?: string;
  key: string;
  depth: number;
  name: string;
  role: string;
  /** The hero's question this line answers. */
  asked?: string;
  line: string;
  /** The line is told, not spoken: no quotation marks. */
  told?: boolean;
  /** What the hero has just been given, in plain words, and what it does. */
  got?: string;
  options: NpcOption[];
  /** The last button: leaves the card. */
  leave: string;
}
/** What the locked cage card shows (src/game/cage.ts builds it, src/ui/cage.ts draws it). */
export type CageOptionId = 'key' | 'pick' | 'force' | 'break' | 'knock' | 'calm' | 'befriend' | 'friendship' | 'speak';
export interface CageOfferInfo {
  /** The portrait: the first beast inside, or the prisoner. */
  defId: string;
  /** A painted face instead (a prisoner of a quest). */
  face?: string;
  key: string;
  depth: number;
  name: string;
  typeLabel: string;
  /** One short line: what the hero sees and hears, and what has been tried. */
  line: string;
  options: {
    id: CageOptionId;
    label: string;
    /** What it does, one short line. */
    hint: string;
    /** Chance of success, 0..1 (absent: no roll). */
    chance?: number;
    /** Loud: it wakes groups nearby. */
    loud?: boolean;
    enabled: boolean;
    /** Why it is off, one short line. */
    why?: string;
  }[];
}
export type CageChoice = { kind: 'do'; id: CageOptionId } | { kind: 'leave' };
/** `id` is the option's (TalkOfferInfo.asks). */
export type TalkChoice = { kind: 'ask'; id: string } | { kind: 'fight' } | { kind: 'back' };

/** What the parley offer card shows (src/game/parley.ts builds it, src/ui/parley.ts draws it). */
export interface ParleyOfferInfo {
  defId: string;
  /** The foe's creature id (picks its portrait variant). */
  key: string;
  depth: number;
  name: string;
  epithet: string;
  typeLabel: string;
  /** What it says, in its voice. */
  line: string;
  /** What winning gets and losing costs, in one short line each. */
  win: string;
  lose: string;
  /** The travelling companion, who gives the hints in the practice lessons. Absent: none (or chatter is off). */
  companion?: { id: string; name: string };
  /** Which game is on offer (absent: knights and knaves). */
  game?: 'knights' | 'chess';
  /** The floor's theme (picks the chess piece sets). */
  theme?: ThemeId;
}

/** The parley puzzle, as plain data for the view (the logic is in src/puzzles/knights). */
export type ParleyRequest = KnightsParleyRequest | ChessParleyRequest;

/** A chess problem for the view (the logic is in src/puzzles/chess): the foe plays the floor's piece set, the hero a contrasting one. */
export interface ChessParleyRequest {
  game: 'chess';
  /** A game at the inn: no key, no fight; the words say so. */
  inn?: boolean;
  title: string;
  foe: string;
  prompt: string;
  chess: import('../puzzles/chess').ChessData;
  theme: ThemeId;
  difficulty: number;
  type: string;
  companion?: { id: string; name: string };
}

export interface KnightsParleyRequest {
  game?: 'knights';
  /** A game at the inn: no key, no fight; the words say so. */
  inn?: boolean;
  title: string;
  /** The foe's short name and the puzzle itself. */
  foe: string;
  prompt: string;
  data: import('../puzzles/knights/logic').KnightsData;
  /** Which islander is the foe (marked in the list). */
  bossIndex: number;
  /** The 1..10 rating asked for and the puzzle's pack type, for the card. */
  difficulty: number;
  type: string;
  /** The travelling companion, who gives the hints. Absent: no companion (or chatter is off): a plain hint line. */
  companion?: { id: string; name: string };
}

export interface ParleyResult {
  /** The answer was right. */
  solved: boolean;
  /** Hints taken. */
  hintsUsed: number;
  seconds: number;
  /** The player left without checking (chose to fight instead). */
  backedOut: boolean;
}

// ---------------------------------------------------------------------------
// Chest lock puzzles (logic in src/puzzles, view in src/ui/puzzles)
// ---------------------------------------------------------------------------

/** The kinds the player's puzzle rating is kept for: the chest lock kinds, and the parley's knights and knaves. */
export type RatedKind = PuzzleKind | 'knights' | 'chess';

export type PuzzleKind = 'runes' | 'tumblers' | 'conduits' | 'wards' | 'picturecross' | 'potiondrop' | 'strongbox';

/** Same spec, same puzzle, always. */
export interface PuzzleSpec {
  kind: PuzzleKind;
  seed: number;
  /** Integer 1 (gentle) to 10 (fiendish). */
  difficulty: number;
  /**
   * Picture-cross only: the picture (a key of src/puzzles/picturePool.ts: an item icon name or "monsters/<id>" ...). Absent: the
   * picture is picked from the seed and the floor's theme. Part of the spec, so the same spec is still the same puzzle.
   */
  picture?: string;
  /** Picture-cross only: the floor's theme and depth, which the picture pick leans towards (its monsters, its decals). */
  theme?: ThemeId;
  floor?: number;
  /** Picture-cross only: the longest side the screen can show well (a phone asks for less than a desktop). Absent: no cap. */
  maxSide?: number;
}

/** Also the chest loot grade: gold pays most, 'none' is a forced lock. */
export type PuzzleGrade = 'gold' | 'silver' | 'bronze' | 'none';

export interface PuzzleResult {
  outcome: 'solved' | 'skipped' | 'failed';
  grade: PuzzleGrade;
  seconds: number;
  mistakes: number;
  hintsUsed: number;
  /** Seconds hints added to the graded time (Strongbox Stuck? presses); `seconds` is the real clock. Absent: none. */
  penaltySeconds?: number;
  /** Guesses or taps where the kind counts them, else 0. */
  moves: number;
  /**
   * The grade at the original pace (gold within par time, silver within twice par), which the player-skill model learns
   * from. `grade` (what the chest pays) allows more time (GRADE_TIME in src/puzzles/grading.ts). Absent on old saves.
   */
  paceGrade?: PuzzleGrade;
  /** Seconds over the par time (below 1 is faster than par); a fast gold counts a little extra in the skill model. */
  pace?: number;
}

/** The player's puzzle rating, kept in the save. Ratings are on the 1..10 difficulty scale. */
export interface PlayerSkill {
  overall: number;
  byKind: Partial<Record<RatedKind, number>>;
  played: number;
  playedByKind: Partial<Record<RatedKind, number>>;
}

export interface PuzzleRequest {
  spec: PuzzleSpec;
  /** The chest's name, e.g. "Ironbound Chest" or "The Warden's Hoard". */
  title: string;
  flavor?: string;
  /** What each grade would pay, already worded ("120 gp and a potion of healing"). */
  rewards: { gold: string; silver: string; bronze: string; skip: string };
  /** A boss chest: the view may dress it up. */
  boss?: boolean;
  /** The hero's Intelligence bonus on the lock (more time, more tries). Omitted when there is none. */
  lock?: { intMod: number; timeMult: number; extraAttempts: number };
  /** The chest's main reward as a silhouette, and what each grade really pays of it (src/game/puzzle.ts rewardPreview). */
  preview?: PuzzlePreview;
  /** The floor the lock is on: the view dresses the board with its rug and wall-hanging style (src/ui/puzzles/dressing.ts). */
  dressing?: PuzzleDressing;
  /** The travelling companion, who greets, reacts and gives the hints. Absent: no companion (or chatter is off). */
  companion?: { id: string; name: string };
  /** A puzzle played at the inn: no rewards, no forcing the lock (leaving is free). */
  inn?: boolean;
}

/** One previewed reward: an item (shown by its painted icon) or the chest's gold. */
export interface PuzzlePrize {
  /** The item, or absent for gold. */
  item?: ItemDef;
  /** Plain caption for the silhouette: "Something sword-shaped", "A potion", "Gold". */
  noun: string;
}

export interface PuzzlePreview {
  main: PuzzlePrize;
  /** The gold a gold grade pays (a big purse shows a pouch, a small one a pile). */
  gold: number;
  /** A reward only a gold grade adds (the gold grade's second potion, a better tome roll): shown as a hidden extra. */
  bonus?: PuzzlePrize;
  /** Per grade: whether the main reward and the bonus really are paid (derived from the same loot roll the payout uses). */
  grants: Record<PuzzleGrade, { main: boolean; bonus: boolean }>;
}

/** What the puzzle view needs to dress itself like the floor. All plain data. */
export interface PuzzleDressing {
  theme: ThemeId;
  /** A per-floor number: the same floor always gets the same rug, hanging set and rune icons. */
  seed: number;
  /** Rugs the floor actually has (plan.rugs ids); the mat is chosen among them when present. */
  rugIds?: string[];
  /** Hangings the floor actually has (plan.hangings ids); their set is the style. */
  hangingIds?: string[];
}

export type MenuResult =
  | { type: 'resume' }
  /** A graphics choice; 'auto' turns the automatic tier back on. */
  | { type: 'quality'; level: QualityLevel | 'auto' }
  /** The player toggled sound; `muted` is the new state. */
  | { type: 'sound'; muted: boolean }
  | { type: 'help'; mode: HelpMode }
  | { type: 'speed'; speed: AnimationSpeed }
  | { type: 'chatter'; mode: ChatterMode }
  | { type: 'blood'; on: boolean }
  | { type: 'followEnemyTurns'; on: boolean }
  /** Back to the default zoom for this screen, camera on the hero. */
  | { type: 'resetView' }
  | { type: 'howToPlay' }
  | { type: 'saveQuit' }
  | { type: 'abandon' };
