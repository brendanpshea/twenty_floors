import type { Rng } from '../core/rng';
import type { PlayerSkill, PuzzleKind, AnimationSpeed, HelpMode, CompanionDef, CompanionState, Creature, FloorPlan, GridPos, MonsterDef, NavGrid, PlayerCharacter } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { formDef } from '../data/shapeForms';
import type { PrepEntry, TrapInstance } from '../rules';
import type { CageRuntime } from '../rules/cage';
import type { ObjectivePlan } from '../rules/objectives';
import type { EscapePlan } from '../rules/escape';
import type { GameDeps } from './deps';
import type { HazardVisuals } from './hazards';
import type { GearResult, PackIntent } from './gear';
import type { FloorOutcome } from './deps';

/** An attackable object of the floor (src/core/objects.ts): a creature of faction 'object' in a room. Broken ones stay broken (the resume snapshot keeps them). */
export interface ObjectState {
  creature: Creature;
  roomId: number;
  /** A locked cage out of combat (src/rules/cage.ts, src/game/cage.ts). */
  cage?: CageRuntime;
}

export interface MonsterState {
  creature: Creature;
  roomId: number;
  def: MonsterDef | undefined;
  boss: boolean;
}

/** The floor's escaper in play (src/rules/escape.ts, src/game/escape.ts): who may slip away, and what has happened. Saved in the resume snapshot. */
export interface EscapeState {
  plan: EscapePlan;
  /** It has left a fight (it is somewhere else, hurt, until the hero meets it again). */
  escaped: boolean;
  /** Where it went (the room id). */
  room: number | null;
  /** The hero has met it again (a fight with it began after it escaped). */
  met: boolean;
  /** Where the key-holder would go if it left the fight now (set as a fight begins; not saved). */
  pending: number | null;
  /** The room the hero was last in (to notice a new one; not saved). */
  lastRoom: number;
}

export interface ChestState {
  id: string;
  pos: GridPos;
  opened: boolean;
  /** The floor boss's hoard (better loot, named in the stairs confirmation). */
  boss?: boolean;
  /** The vault chest of the locked side room (src/game/lock.ts): not an ordinary chest, not locked by a puzzle. */
  vault?: boolean;
  /** The floor's key chest (a guard room's, src/game/lock.ts): small, iron, no puzzle; opening it gives the key. */
  key?: boolean;
  /** Holds only the thing a character asked for (src/game/npc.ts): no puzzle, no loot. */
  quest?: boolean;
}

/** The floor's locked side room in play (from plan.lock, src/game/lock.ts). Saved in the resume snapshot. */
export interface LockState {
  /** The door is open (key turned or forced): its cells are walkable and see-through. */
  opened: boolean;
  /** The hero forced (and failed) since the last rest: one try per rest. */
  forceSpent: boolean;
  /** How many times the hero has tried to force it (the rng stream's counter). */
  forceTries: number;
  /** The key has been earned (the guard room's chest opened, or the key-carrier fell): it is in the pack (or was used). Saved. */
  keyGiven: boolean;
  /** The foe that carries the key (a creature id), chosen when the floor is entered; null when the key is a guard room's. Not saved. */
  carrierId: string | null;
}

/**
 * A searchable cache (a prop of the floor's plan) or a fallen foe's body (src/game/search.ts). Bodies are always noticed; a cache is
 * noticed when passive Perception reaches its DC. Searched is forever (it is in the resume snapshot).
 */
export interface CacheState {
  /** `cache_<index in plan.caches>` or `body_<creature id>`. */
  id: string;
  kind: 'cache' | 'body';
  /** Index in plan.caches (caches only). */
  index?: number;
  pos: GridPos;
  /** What it is, for the log and the hover line ('crate'; 'Fallen Goblin Boss'). */
  label: string;
  /** The Investigation DC (a cache's hide DC; a body's is lower). */
  dc: number;
  noticed: boolean;
  searched: boolean;
  /** A rigged cache's one-shot trap (kept here, not on the floor's trap list). Spent once sprung or disarmed. */
  trap?: TrapInstance;
  /** Boss kit (src/rules/bossKits.ts): the cache holds the boss's bane item, always found, with a note (from the plan). */
  bane?: { item: string; kit: string };
  /** Bodies: the fallen creature's id (its model lies on the cell), and whether it was the boss or an elite. */
  monsterId?: string;
  big?: boolean;
}

export interface RestSiteState {
  id: string;
  pos: GridPos;
  used: boolean;
}

/** The companion on this floor. Its creature is id 'companion', faction 'ally'. */
export interface CompanionRuntime {
  def: CompanionDef;
  /** Persistent state (hit points, uses, stance), synced after every fight and rest. */
  state: CompanionState;
  creature: Creature;
  /**
   * Dispersed at 0 HP: gone from the board (hidden, out of fights, not following the hero) until the next long rest.
   * Mirrors `state.dispersed`, but is set the moment it drops (the state is synced when the fight ends).
   */
  dispersed: boolean;
}

/**
 * The floor's parley (HOUSE RULE, src/rules/parley.ts, src/game/parley.ts): the key-carrier is a talker that offers a game. One attempt per
 * floor. Saved in the resume snapshot (phase and surprise); the carrier's own changes (it is an ally once won) ride in its creature diff.
 */
export interface ParleyState {
  /** The talker that carries the key (a creature id). */
  carrierId: string;
  /** open: not offered yet; declined: the hero chose to fight; won: the talker is the hero's ally; lost: the game was lost and the fight follows. */
  phase: 'open' | 'declined' | 'won' | 'lost';
  /** The foes get a free surprise round in the fight that follows a lost game (cleared when that fight ends). */
  surprise: boolean;
}

export type FloorMode = 'explore' | 'combat';

/** Everything about the floor in play. Plain data, shared by the controllers. */
export interface FloorState {
  runSeed: number;
  depth: number;
  themeName: string;
  plan: FloorPlan;
  nav: NavGrid;
  floorRng: Rng;
  pc: PlayerCharacter;
  player: Creature;
  monsters: MonsterState[];
  /** The floor's attackable objects (kegs, jars, egg sacs, a boss's anchors), in placement order. They join the fight of their room. */
  objects: ObjectState[];
  /** The floor's fight objectives by room (src/rules/objectives.ts): fixed by the floor's seed; a fight takes the one of its room when it begins. */
  objectives: Map<number, ObjectivePlan>;
  /** The floor's escaper (a key-holder caster, or the vampire boss), when it has one. */
  escape: EscapeState | null;
  /** The floor's parley, when its key-carrier offers a game (src/game/parley.ts). */
  parley: ParleyState | null;
  /** The character met on this floor, with its quest (src/game/npc.ts). Saved in the resume snapshot. */
  npc?: import('./npcPlan').NpcState | null;
  /** The floor's shrine (src/game/shrine.ts). Saved in the resume snapshot. */
  shrine?: import('./shrine').ShrineState | null;
  /** Creatures summoned into the fight in play (src/rules/summon.ts): not monsters of the floor, gone when the fight ends. Rebuilt by the fight's replay on a reload. */
  summons: Creature[];
  /** The travelling companion, once the hero is level 4 or more and has picked one. */
  companion: CompanionRuntime | null;
  chests: ChestState[];
  /** The locked side room, when the floor has one. */
  lock: LockState | null;
  /** Searchable caches (from the plan) and bodies (after fights). */
  caches: CacheState[];
  restSites: RestSiteState[];
  /** The floor's traps, rolled per attempt (src/gen/traps.ts), hidden until spotted. */
  traps: TrapInstance[];
  /** The rng stream for trap rolls on this attempt (disarm checks, saves). */
  trapRng: Rng;
  /** The "you spot a safe place to rest" hint has been shown. */
  restSpotted: boolean;
  /** The first-floor explanation of the two rests has been shown. */
  restHintShown: boolean;
  seen: Uint8Array;
  revealAll: boolean;
  shortRestsLeft: number;
  /** Boss chests opened since the last stat tome dropped: the run's pity counter, moved by the boss chest and handed on when the floor is cleared. */
  tomePity: number;
  mode: FloorMode;
  stairsOpen: boolean;
  log: string[];
  prompt?: string;
  /** What the HUD target panel shows (hovered or selected creature). */
  targetId: string | null;
  /** HP and liveness as the player has seen them so far (events lag the engine). */
  shownHp: Map<string, number>;
  shownDead: Set<string>;
  shownActive: string | null;
  lastHitBy: string;
  /** How fast animations play (the menu's setting): pauses scale with it. */
  speed: AnimationSpeed;
  /** The kinds of lock puzzle met on this floor, newest last (so the next differs). */
  puzzleKinds: PuzzleKind[];
  /** Help level for this floor: 'guided' also shows concept hints and the adviser. */
  help: HelpMode;
  /** Feature ids that took effect this floor (for hints: 'lastStand'). */
  noticed: Set<string>;
  /** What the renderer shows of the floor hazards (vents glowing, tiles collapsed): see src/game/hazards.ts. */
  hazardVis: HazardVisuals;
  /** Creatures that are down in a pit or lava right now: out of sight until they climb out (or for good). */
  fallen: Set<string>;
  /**
   * HOUSE RULE (Prepared Hunter, src/rules/prepare.ts): spells the hero cast before the fight, whose slots are spent; they take effect
   * as the next fight starts and are then used up. A rest empties it. Floor state only: a reload from the floor-entry save loses it (no refund).
   */
  prepared: PrepEntry[];
  /** Scout: room ids of monster groups already announced ("You hear ..."), once each. */
  scouted: Set<number>;
  /** Scout: monsters currently drawn as silhouettes (heard, not seen). */
  ghosted: Set<string>;
  /** The visibility last pushed to the renderer for each entity. */
  entityVisible: Map<string, boolean>;
  /** Hidden things the companion has already had its one look at (`trap:<id>`, `haz:<id>`). Floor state only. */
  companionLooked: Set<string>;
  finished: boolean;
}

/** What the controllers need from the session. */
export interface SessionCtx {
  deps: GameDeps;
  state: FloorState;
  /** Push a fresh HudModel. */
  hud(): void;
  /** Append a line to the log. */
  say(text: string): void;
  /** Show a prompt in the HUD; it clears itself after `ttlMs` if given. */
  prompt(text: string | undefined, ttlMs?: number): void;
  /** Recompute fog from the player's cell and push it to the renderer. */
  reveal(): void;
  /** What the run remembers of the characters met before this floor. Absent in tests that build a bare context. */
  story?(): import('../core/types').StoryProgress | undefined;
  /** The player's puzzle rating, and a way to store the updated one. */
  puzzleSkill(): PlayerSkill;
  setPuzzleSkill(skill: PlayerSkill): void;
  /** Offer a one-off hint (it is shown at once if the director allows). */
  hint(def: { id: string; kind: 'control' | 'concept'; text: string; anchor?: import('../core/types').HintRequest['anchor'] }): void;
  /** The cells an area action would cover if aimed at `point` (for the flash of a cone or burst). */
  areaCells?(actionId: string, point: GridPos): GridPos[];
  /** The companion's short lines (a speech bubble and a log line). Absent in tests that build a bare context. */
  barks?: import('./barks').BarkDirector;
  /** Await a renderer promise, but never longer than `ms` (hidden tabs pause animation). */
  guard(p: Promise<unknown>, ms?: number): Promise<void>;
  /** "Camera follows enemy turns" setting (on when absent). */
  followEnemyTurns?(): boolean;
  /** Resolve the floor's outcome. */
  finish(outcome: FloorOutcome): void;
  /** Rebuild the player Creature from the PlayerCharacter (after rests, loot). */
  rebuildPlayer(): void;
  /**
   * Change the hero's gear (or the companion's collar) on the live hero, out of combat: the creature is rebuilt keeping
   * hit points and resources, and the change is saved. Returns what happened (a refusal comes back as `refused`).
   */
  applyGear(intent: PackIntent): GearResult;
  /** The rest screen's attunement step: choose what to be attuned to (up to 3). Skipped when the hero has nothing to attune. */
  attuneStep(): Promise<void>;
}

/** How much bigger an enlarged creature is drawn (the Enlarge spell: one size category up). */
export const ENLARGE_SCALE = 1.5;
/** How solid an invisible creature of the player's side is drawn (it must stay findable on screen). */
export const UNSEEN_VEIL = 0.35;

/** The model a creature is shown with: its own, or the form it is polymorphed into (the rules keep the true look on a hero between fights). */
export function shownVisual(c: Creature): { visual: Creature['visual']; size: Creature['size'] } {
  const form = c.resources['_polymorph'] ? formDef(c.resources['_polymorph'].name) : undefined;
  return form ? { visual: { ...form.visual }, size: form.size } : { visual: c.visual, size: c.size };
}

/** Spell effects that show on a creature: Enlarge's size, Greater Invisibility's see-through body, Mirror Image's duplicates. */
export function lookOf(c: Creature): { scale: number; veil: number; images: number } {
  return {
    scale: c.resources['_enlarged'] ? ENLARGE_SCALE : 1,
    veil: c.resources['_unseen'] ? UNSEEN_VEIL : 1,
    images: Math.max(0, c.resources['_mirror']?.current ?? 0),
  };
}

export function monsterDef(defId: string): MonsterDef | undefined {
  return MONSTERS.find((m) => m.id === defId);
}

export function creatureById(state: FloorState, id: string): Creature | undefined {
  if (id === 'player') return state.player;
  if (id === 'companion') return state.companion?.creature;
  return state.monsters.find((m) => m.creature.id === id)?.creature ?? state.summons.find((c) => c.id === id) ?? state.objects.find((o) => o.creature.id === id)?.creature;
}

export function isSeen(state: FloorState, p: GridPos): boolean {
  return state.revealAll || state.seen[p.y * state.plan.width + p.x] === 1;
}

/** Whether the player can currently see an entity (the player always can). */
export function isEntityVisible(state: FloorState, id: string): boolean {
  if (id === 'player') return true;
  if (id === 'companion') return !!state.companion && !state.companion.dispersed;
  const c = creatureById(state, id);
  if (c) return isSeen(state, c.pos);
  const chest = state.chests.find((ch) => ch.id === id);
  if (chest) return isSeen(state, chest.pos);
  const site = state.restSites.find((r) => r.id === id);
  return site ? isSeen(state, site.pos) : false;
}

export function livingMonsters(state: FloorState): MonsterState[] {
  return state.monsters.filter((m) => !m.creature.dead && m.creature.hp > 0 && m.creature.faction !== 'ally');
}

/**
 * Cells that block walking: living monsters and chests (and rest sites). Spotted traps block too, so the hero's paths go around
 * them; `crossTraps` lets a path run over them (after the player agreed to, or for the bot).
 */
const SIZE_RANK: Record<string, number> = { tiny: 0, small: 1, medium: 2, large: 3, huge: 4 };

export function blockedAt(state: FloorState, opts: { crossTraps?: boolean; crossSlime?: boolean } = {}): (p: GridPos) => boolean {
  // Walking never stops at the companion (the hero swaps places with it); in a fight it is a body like any other.
  const comp = state.mode === 'combat' && state.companion && !state.companion.dispersed ? state.companion.creature : null;
  // Halfling Nimbleness: in a fight the hero may path through the space of a larger creature (the rules reject ending the move there).
  const stepOver = state.mode === 'combat' && state.player.resources['_nimbleness'] !== undefined;
  return (p) =>
    (comp !== null && comp.pos.x === p.x && comp.pos.y === p.y) ||
    state.summons.some((s) => !s.dead && s.hp > 0 && s.pos.x === p.x && s.pos.y === p.y) ||
    state.monsters.some((m) => !m.creature.dead && m.creature.hp > 0 && m.creature.faction !== 'ally' && m.creature.pos.x === p.x && m.creature.pos.y === p.y && !(stepOver && (SIZE_RANK[m.creature.size] ?? 2) > (SIZE_RANK[state.player.size] ?? 2))) ||
    state.objects.some((o) => !o.creature.dead && o.creature.hp > 0 && o.creature.pos.x === p.x && o.creature.pos.y === p.y) ||
    state.chests.some((c) => !c.opened && c.pos.x === p.x && c.pos.y === p.y) ||
    state.restSites.some((r) => r.pos.x === p.x && r.pos.y === p.y) ||
    (state.npc != null && !state.npc.gone && state.npc.pos.x === p.x && state.npc.pos.y === p.y) ||
    (state.shrine != null && state.shrine.pos.x === p.x && state.shrine.pos.y === p.y) ||
    (opts.crossTraps !== true && state.traps.some((t) => t.spotted && !t.spent && t.pos.x === p.x && t.pos.y === p.y)) ||
    spottedHazardAt(state, p, opts.crossSlime === true);
}

/** A cracked tile or patch of thin ice the hero has noticed: paths go around it (the floor stays connected without stepping on a hazard). */
function spottedHazardAt(state: FloorState, p: GridPos, crossSlime = false): boolean {
  const hz = state.nav.hazards;
  const h = hz?.at(p);
  return h !== undefined && h.kind !== 'vent' && !(crossSlime && h.kind === 'slime') && hz !== undefined && hz.spotted.has(h.id);
}

/** Push an entity's visibility to the renderer only when it changed. */
export function setEntityVisible(ctx: SessionCtx, id: string, visible: boolean): void {
  if (ctx.state.entityVisible.get(id) === visible) return;
  ctx.state.entityVisible.set(id, visible);
  ctx.deps.renderer.setEntityState(id, { visible });
}

export function samePos(a: GridPos, b: GridPos): boolean {
  return a.x === b.x && a.y === b.y;
}

export function pushLog(state: FloorState, text: string): void {
  state.log.push(text);
  if (state.log.length > 80) state.log.splice(0, state.log.length - 80);
}
