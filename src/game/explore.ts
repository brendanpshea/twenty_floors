import type { CellHighlight, GameEvent, GridPos, ItemDef, PickResult } from '../core/types';
import { CellKind, SHORT_RESTS_PER_LONG_REST } from '../core/types';
import {
  castHeal,
  castOutOfCombat,
  parsePrepId,
  prepareSpell,
  floorArrow,
  arrowFor,
  usesBow,
  parseHealId,
  equipOffer,
  chestLoot,
  TOME_RULE,
  neededTomeAbility,
  tomeAbilityOf,
  lootFitFor,
  companionPrayer,
  recallCompanion,
  companionFeats,
  companionShortRest,
  previewRest,
  getItem,
  bondHeroLevel,
  isChasmEdge,
  isChokepoint,
  isHiddenResource,
  longRest,
  nextToHazard,
  longRestGain,
  rollDice,
  useConsumable,
  syncFromCreature,
  takeShortRest,
  disarmSkill,
  rollDisarm,
  trapEffectText,
  type TrapInstance,
  perksOf,
  CACHE_RULE,
  VAULT_RULE,
  vaultLoot,
} from '../rules';
import { theName } from '../rules/bossNames';
import { cacheAtPick, cacheInfo, searchCache, searchable } from './search';
import { gateAt, gateShut, gateText, giveKey, nearGate, restedAtDoor, seenGateCell, settleKey, useGate, withoutKey } from './lock';
import { noteRoom, shortRestEscape } from './escape';
import type { Rng } from '../core/rng';
import type { PuzzleGrade, PuzzleRequest, PuzzleResult, PuzzleSpec } from '../core/types';
import { nextDifficulty, pickKind, updateSkill } from '../puzzles';
import { PRAYER_ID } from './hudModel';
import { describeLoot, gradeWords, lootFor, rewardPreview, rewardWords, type TomeRoll } from './puzzle';
import { Prefs } from './prefs';
import { companionSpot, companionWantsLongRest, longRested, rebuildCompanion } from './party';
import { allyFollows } from './parley';
import { CAGE_TIP, cageAtPick, runCage } from './cage';
import { runShrine, shrineAtPick, shrineHere, shrineTip, shrineWaiting } from './shrine';
import { debtDue, farewell, landlordAtStairs, npcAtPick, npcHere, npcStory, npcTip, questWaiting, runNpc, settleQuest } from './npc';
import { adjacentRestSite, canLongRest, enemyInView, shortRestBlock } from './hudModel';
import { trapDef } from '../data/traps';
import { cellDistance } from './fog';
import { IGNORED_FLAG } from '../rules/disguise';
import { WARY_CELLS } from '../rules/talk';
import { WARY_FLAG } from './disguiseTalk';
import { clearTrapEffects, liveTrap, showTrap, spottedTrapAt, springOnWalker, trapInfoAt } from './traps';
import { hazardInfoAt, iceUnderfoot } from './hazards';
import type { ChestState, MonsterState, SessionCtx } from './floorState';
import {
  blockedAt,
  isEntityVisible,
  isSeen,
  livingMonsters,
  monsterDef,
  samePos,
} from './floorState';

/** Combat starts when a living monster is this close by walking, with line of sight. */
export const AGGRO_RANGE = 7;
/** A hostile the hero can currently see (not fogged) pulls a fight from this far by walking, with line of sight. Tunable. */
export const SPOTTED_AGGRO_RANGE = 9;

interface Goal {
  cell: GridPos;
  /** Open this chest on arrival. */
  chestId?: string;
  /** Rest at this site on arrival. */
  restId?: string;
  /** Offer to disarm this trap on arrival. */
  trapId?: string;
  /** Search this cache or body on arrival. */
  cacheId?: string;
  /** Use the locked door on arrival. */
  gate?: boolean;
  /** Try this locked cage on arrival (src/game/cage.ts). */
  cageId?: string;
  /** Speak to the floor's character on arrival (src/game/npc.ts). */
  npc?: boolean;
  /** See what the shrine offers on arrival (src/game/shrine.ts). */
  shrine?: boolean;
}

export interface ExploreHooks {
  /** Start a fight with these monsters. Resolves when exploration resumes (or the floor ends). */
  beginCombat(monsters: MonsterState[]): Promise<void>;
  /** Play events (a trap going off) through the renderer and the log. */
  play(events: readonly GameEvent[]): Promise<void>;
  /** These monsters are awake and know the hero (a loud cage opening): no Stealth contest against them. */
  alert?(ids: string[]): void;
}

/** Exploration: walking, fog-driven combat triggers, chests, rests, the stairs. */
/** A chest's name by theme (the boss's hoard is named for the boss). */
const CHEST_NAMES: Partial<Record<string, string>> = {
  sewers: 'Rusted Strongbox',
  crypt: 'Sealed Reliquary',
  library: 'Locked Book Chest',
  hold: 'Bandit Lockbox',
  foundry: 'Forge-bound Coffer',
  ice: 'Frost-sealed Chest',
  hell: 'Brimstone Coffer',
  lair: "Dragon's Cache",
};

export class Explore {
  /** A lock puzzle is on screen: the floor holds still and takes no input. */
  puzzleOpen = false;
  private goal: Goal | null = null;
  walking = false;
  private hoverKey = '';
  private itemUses = 0;
  resting = false;
  private shortRests = 0;
  /** Spotted traps the player agreed to walk over, for the walk in progress. */
  private readonly crossOk = new Set<string>();
  private trapPrompt = false;
  /** Monsters that pull no fight while the hero backs away from them (disguise talk). */
  private quiet = new Set<string>();
  private disarms = 0;

  constructor(
    private readonly ctx: SessionCtx,
    private readonly hooks: ExploreHooks,
  ) {}

  /** The counters the floor's random streams fork on (one fork per use): what the mid-floor snapshot keeps of exploring. */
  counters(): { itemUses: number; shortRests: number; disarms: number; spellCasts: number; prayers: number } {
    return { itemUses: this.itemUses, shortRests: this.shortRests, disarms: this.disarms, spellCasts: this.spellCasts, prayers: this.prayers };
  }

  restoreCounters(c: { itemUses: number; shortRests: number; disarms: number; spellCasts: number; prayers: number }): void {
    const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
    this.itemUses = n(c.itemUses);
    this.shortRests = n(c.shortRests);
    this.disarms = n(c.disarms);
    this.spellCasts = n(c.spellCasts);
    this.prayers = n(c.prayers);
  }

  /** After a fight: begin another at once if spotted hostiles remain in reach. */
  async recheckAggro(): Promise<void> {
    const { state } = this.ctx;
    // Not while a rest, a chest or a lock is being played out: the next step checks again.
    if (state.mode !== 'explore' || state.finished || this.occupied) return;
    const trigger = this.combatTrigger();
    if (trigger) {
      this.goal = null;
      await this.hooks.beginCombat(trigger);
    }
  }

  /** Monsters that join a fight if one starts at the player's current cell, else null. */
  combatTrigger(at?: GridPos): MonsterState[] | null {
    const { state, deps } = this.ctx;
    // ?peace=1: monsters stand where they were placed and never notice the hero.
    if (deps.options.peace) return null;
    const p = at ?? state.player.pos;
    const here = state.plan.roomIds[p.y * state.plan.width + p.x] ?? -1;
    const inEntrance = here >= 0 && state.plan.rooms.find((r) => r.id === here)?.role === 'entrance';
    // Groups the hero talked round ("Ignore me", src/game/disguiseTalk.ts) pull no fight; nor do the ones it is backing away from.
    // Wary beasts stay put until the hero is right beside one.
    const tooClose = new Set(livingMonsters(state).filter((m) => m.creature.resources[WARY_FLAG] !== undefined && cellDistance(p, m.creature.pos) <= WARY_CELLS).map((m) => m.roomId));
    const alive = livingMonsters(state).filter((m) => (m.creature.resources[IGNORED_FLAG] === undefined || tooClose.has(m.roomId)) && !this.quiet.has(m.creature.id));
    const rooms = new Set<number>();
    for (const m of alive) {
      const mp = m.creature.pos;
      if (here >= 0 && m.roomId === here) rooms.add(m.roomId);
      else if (
        !inEntrance &&
        state.nav.hasLineOfSight(p, mp) &&
        ((cellDistance(p, mp) <= AGGRO_RANGE && state.nav.findPath(p, mp, { maxCost: AGGRO_RANGE }) !== null) ||
          (cellDistance(p, mp) <= SPOTTED_AGGRO_RANGE &&
            isEntityVisible(state, m.creature.id) &&
            state.nav.findPath(p, mp, { maxCost: SPOTTED_AGGRO_RANGE }) !== null))
      ) {
        rooms.add(m.roomId);
      }
    }
    if (rooms.size === 0) return null;
    return alive.filter((m) => rooms.has(m.roomId));
  }

  /**
   * "Back off" (disguise talk): walk the hero to the nearest cell where none of these monsters would pull a fight, and stay there. False when there is none close.
   */
  async retreatFrom(ids: string[]): Promise<boolean> {
    const { state } = this.ctx;
    const mine = new Set(ids);
    const from = state.player.pos;
    let best: GridPos | null = null;
    for (let r = 1; r <= 14 && !best; r++) {
      for (let dy = -r; dy <= r && !best; dy++) {
        for (let dx = -r; dx <= r && !best; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const p = { x: from.x + dx, y: from.y + dy };
          if (!state.nav.inBounds(p) || !state.nav.isWalkable(p) || blockedAt(state)(p)) continue;
          const t = this.combatTrigger(p);
          if (t && t.some((m) => mine.has(m.creature.id))) continue;
          const path = state.nav.findPath(from, p, { blocked: this.blockedFn() });
          if (path && path.length <= 18) best = p;
        }
      }
    }
    if (!best) return false;
    this.quiet = mine;
    try {
      await this.walk({ cell: best });
    } finally {
      this.quiet = new Set();
    }
    return true;
  }

  // ---------------------------------------------------------------- input

  hover(pick: PickResult): void {
    const { state, deps } = this.ctx;
    if (this.walking || this.puzzleOpen) return;
    let targetId: string | null = null;
    if (pick.entityId && state.monsters.some((m) => m.creature.id === pick.entityId) && isEntityVisible(state, pick.entityId)) {
      targetId = pick.entityId;
    } else if (pick.entityId === 'companion' && state.companion && !state.companion.dispersed) {
      targetId = 'companion';
    }
    const key = pick.cell ? `${pick.cell.x},${pick.cell.y}` : '';
    // A spotted trap under the pointer: what it does and how to disarm it.
    const found = cacheAtPick(state, pick);
    const cageTip = !targetId && cageAtPick(state, pick) && isEntityVisible(state, (cageAtPick(state, pick) as { creature: { id: string } }).creature.id) ? CAGE_TIP : null;
    const door = pick.cell && !targetId && gateAt(state, pick.cell) && seenGateCell(state, (p) => isSeen(state, p)) ? gateText(state) : null;
    const info = (!targetId && npcAtPick(state, pick) ? npcTip(state) : !targetId && shrineAtPick(state, pick) ? shrineTip(state) : null) ?? cageTip ?? door ?? (pick.cell && !targetId ? (trapInfoAt(state, pick.cell) ?? hazardInfoAt(state, pick.cell) ?? (found ? cacheInfo(found) : null)) : found ? cacheInfo(found) : null);
    if (info) {
      this.trapPrompt = true;
      this.ctx.prompt(info);
    } else if (this.trapPrompt) {
      this.trapPrompt = false;
      this.ctx.prompt(undefined);
    }
    if (targetId !== state.targetId) {
      state.targetId = targetId;
      this.ctx.hud();
    }
    if (key === this.hoverKey) return;
    this.hoverKey = key;
    deps.renderer.setHighlights(this.pathHighlights(pick.cell));
  }

  private pathHighlights(cell: GridPos | null): CellHighlight[] {
    const { state } = this.ctx;
    if (!cell || !state.nav.isWalkable(cell) || blockedAt(state)(cell) || samePos(cell, state.player.pos)) return [];
    const path = state.nav.findPath(state.player.pos, cell, { blocked: this.blockedFn() }) ?? state.nav.findPath(state.player.pos, cell, { blocked: blockedAt(state, { crossTraps: true }) })
      // Last resort: wade through spotted slime when it is the only way (generation keeps the floor connected, but props and chests can close the gap).
      ?? state.nav.findPath(state.player.pos, cell, { blocked: blockedAt(state, { crossTraps: true, crossSlime: true }) });
    return path ? path.map((pos) => ({ pos, style: 'path' as const })) : [];
  }

  async tap(pick: PickResult): Promise<void> {
    const { state } = this.ctx;
    if (this.puzzleOpen || this.resting) return;
    const chest =
      state.chests.find((c) => c.id === pick.entityId) ??
      (pick.cell ? state.chests.find((c) => samePos(c.pos, pick.cell as GridPos)) : undefined);
    if (chest) {
      if (isSeen(state, chest.pos)) await this.approachChest(chest.id);
      return;
    }
    const cache = cacheAtPick(state, pick);
    if (cache) {
      await this.approachCache(cache.id);
      return;
    }
    const site =
      state.restSites.find((r) => r.id === pick.entityId) ??
      (pick.cell ? state.restSites.find((r) => samePos(r.pos, pick.cell as GridPos)) : undefined);
    if (site) {
      if (isSeen(state, site.pos)) await this.approachRest(site.id);
      return;
    }
    if (npcAtPick(state, pick)) {
      await this.approachNpc();
      return;
    }
    if (shrineAtPick(state, pick)) {
      await this.approachShrine();
      return;
    }
    const cage = cageAtPick(state, pick);
    if (cage) {
      if (isSeen(state, cage.creature.pos)) await this.approachCage(cage.creature.id);
      return;
    }
    const mon =
      state.monsters.find((m) => m.creature.id === pick.entityId) ??
      (pick.cell
        ? livingMonsters(state).find((m) => samePos(m.creature.pos, pick.cell as GridPos))
        : undefined);
    if (mon && isEntityVisible(state, mon.creature.id)) {
      state.targetId = mon.creature.id;
      this.ctx.hud();
      return;
    }
    if (pick.entityId === 'companion' && !state.companion?.dispersed) {
      state.targetId = 'companion';
      this.ctx.hud();
      return;
    }
    if (pick.entityId === 'player') {
      if (samePos(state.player.pos, state.plan.exit)) await this.takeStairs();
      return;
    }
    if (!pick.cell) return;
    if (gateAt(state, pick.cell)) {
      if (seenGateCell(state, (p) => isSeen(state, p))) await this.approachGate();
      return;
    }
    const trap = spottedTrapAt(state, pick.cell);
    if (trap && !trap.spent) {
      await this.approachTrap(trap.id);
      return;
    }
    await this.walkToCell(pick.cell);
  }

  // ---------------------------------------------------------- keyboard

  /** True while the hero is mid-walk, resting or at a lock: nothing new can be started. */
  get occupied(): boolean {
    return this.walking || this.resting || this.puzzleOpen;
  }

  /**
   * One keyboard step to the neighbouring cell. Chests, campfires, spotted traps and monsters in that cell are
   * handled as a click on them would be; plain floor is walked onto only when it is a single step away (a diagonal
   * past a corner does nothing). Walls and blocked cells are ignored quietly, so a held key does not nag.
   */
  async step(dx: number, dy: number): Promise<void> {
    if (this.occupied) return;
    const { state } = this.ctx;
    this.ctx.deps.renderer.resumeFollow?.();
    const to = { x: state.player.pos.x + dx, y: state.player.pos.y + dy };
    const special =
      state.chests.some((c) => samePos(c.pos, to)) ||
      state.restSites.some((r) => samePos(r.pos, to)) ||
      gateAt(state, to) ||
      npcAtPick(state, { entityId: null, cell: to }) ||
      shrineAtPick(state, { entityId: null, cell: to }) ||
      state.objects.some((o) => o.cage && !o.creature.dead && samePos(o.creature.pos, to)) ||
      livingMonsters(state).some((m) => samePos(m.creature.pos, to));
    if (special) {
      await this.tap({ cell: to, entityId: null });
      return;
    }
    if (!state.nav.isWalkable(to) || blockedAt(state)(to)) return;
    const trap = spottedTrapAt(state, to);
    if (trap && !trap.spent) {
      await this.approachTrap(trap.id);
      return;
    }
    const path = state.nav.findPath(state.player.pos, to, { blocked: this.blockedFn() });
    if (!path || path.length !== 1) return;
    await this.walk({ cell: to });
  }

  /**
   * The F key: use what is next to the hero (an unopened chest, an unused campfire, a spotted trap, the open stairs
   * underfoot), else walk to the nearest chest or campfire the hero has seen.
   */
  async interact(): Promise<void> {
    if (this.occupied) return;
    const { state } = this.ctx;
    const here = state.player.pos;
    const chest = state.chests.find((c) => !c.opened && cellDistance(here, c.pos) <= 1);
    if (chest) return this.openChest(chest.id);
    const site = state.restSites.find((r) => !r.used && cellDistance(here, r.pos) <= 1);
    if (site) return this.approachRest(site.id);
    if (npcHere(state) && cellDistance(here, (state.npc as { pos: GridPos }).pos) <= 1) return this.talk();
    if (shrineHere(state) && state.shrine && !state.shrine.taken && cellDistance(here, state.shrine.pos) <= 1) return this.pray();
    if (nearGate(state)) return this.useDoor();
    const near = state.caches.find((c) => searchable(c) && cellDistance(here, c.pos) <= 1);
    if (near) return this.searchHere(near.id);
    const trap = state.traps.find((t) => t.spotted && !t.spent && cellDistance(here, t.pos) <= 1);
    if (trap) return this.disarm(trap.id);
    const cage = state.objects.find((o) => o.cage && !o.creature.dead && o.creature.hp > 0 && cellDistance(here, o.creature.pos) <= 1);
    if (cage) return this.tryCage(cage.creature.id);
    if (samePos(here, state.plan.exit)) {
      await this.takeStairs();
      return;
    }
    // Nothing next to the hero: the nearest thing worth walking to.
    let best: { id: string; kind: 'chest' | 'rest' | 'cache' | 'gate'; len: number } | null = null;
    const consider = (id: string, kind: 'chest' | 'rest' | 'cache' | 'gate', pos: GridPos): void => {
      if (!isSeen(state, pos)) return;
      const a = this.approachCell(pos);
      if (a && (!best || a.path.length < best.len)) best = { id, kind, len: a.path.length };
    };
    for (const c of state.chests) if (!c.opened) consider(c.id, 'chest', c.pos);
    for (const r of state.restSites) if (!r.used) consider(r.id, 'rest', r.pos);
    for (const c of state.caches) if (searchable(c)) consider(c.id, 'cache', c.pos);
    const door = seenGateCell(state, (p) => isSeen(state, p));
    if (door) consider('gate', 'gate', door);
    const pick = best as { id: string; kind: 'chest' | 'rest' | 'cache' | 'gate'; len: number } | null;
    if (!pick) {
      this.ctx.prompt('Nothing to use here.', 1800);
      return;
    }
    if (pick.kind === 'chest') await this.approachChest(pick.id);
    else if (pick.kind === 'gate') await this.approachGate();
    else if (pick.kind === 'cache') await this.approachCache(pick.id);
    else await this.approachRest(pick.id);
  }

  /** The R key: a long rest at the campfire next to the hero, else a short rest. */
  async rest(): Promise<void> {
    if (this.occupied) return;
    const { state } = this.ctx;
    if (canLongRest(state, false)) await this.longRestHere();
    else await this.shortRest();
  }

  /** The mouse cursor for what is under the pointer: a hand over things a click uses. */
  cursorFor(pick: PickResult): string {
    const { state } = this.ctx;
    if (this.puzzleOpen) return '';
    const cell = pick.cell;
    if (pick.entityId === 'companion') return 'pointer';
    if (pick.entityId === 'player') return samePos(state.player.pos, state.plan.exit) ? 'pointer' : '';
    if (!cell) return '';
    if (state.chests.some((c) => !c.opened && samePos(c.pos, cell))) return 'pointer';
    if (state.restSites.some((r) => samePos(r.pos, cell))) return 'pointer';
    if (gateAt(state, cell) && seenGateCell(state, (p) => isSeen(state, p))) return 'pointer';
    if (cacheAtPick(state, pick) || cageAtPick(state, pick) || npcAtPick(state, pick) || shrineAtPick(state, pick)) return 'pointer';
    if (livingMonsters(state).some((m) => samePos(m.creature.pos, cell) && isEntityVisible(state, m.creature.id))) return 'pointer';
    const trap = spottedTrapAt(state, cell);
    if (trap && !trap.spent) return 'pointer';
    return '';
  }

  async walkToCell(cell: GridPos): Promise<void> {
    const { state } = this.ctx;
    if (samePos(cell, state.player.pos)) {
      // Standing on the stairs when they open (the boss died next to them): choosing the cell descends.
      if (samePos(cell, state.plan.exit)) await this.takeStairs();
      return;
    }
    if (!state.nav.isWalkable(cell) || !state.nav.findPath(state.player.pos, cell, { blocked: blockedAt(state, { crossTraps: true, crossSlime: true }) })) {
      this.ctx.prompt("Can't get there.", 1800);
      return;
    }
    this.ctx.prompt(undefined);
    await this.walk({ cell });
  }

  /** Walk next to a chest and open it. */
  async approachChest(chestId: string): Promise<void> {
    const { state } = this.ctx;
    const chest = state.chests.find((c) => c.id === chestId);
    if (!chest || chest.opened) return;
    if (cellDistance(state.player.pos, chest.pos) <= 1) {
      await this.openChest(chestId);
      return;
    }
    const best = this.approachCell(chest.pos);
    if (!best) {
      this.ctx.prompt("Can't reach the chest.", 1800);
      return;
    }
    await this.walk({ cell: best.cell, chestId });
  }

  /** Walk next to a noticed cache or body and search it. */
  async approachCache(cacheId: string): Promise<void> {
    const { state } = this.ctx;
    const c = state.caches.find((x) => x.id === cacheId);
    if (!c || !searchable(c) || state.mode !== 'explore') return;
    if (cellDistance(state.player.pos, c.pos) <= 1) {
      await this.searchHere(cacheId);
      return;
    }
    const best = this.approachCell(c.pos);
    if (!best) {
      this.ctx.prompt("Can't reach it.", 1800);
      return;
    }
    await this.walk({ cell: best.cell, cacheId });
  }

  /** Walk next to a locked cage and try it (src/game/cage.ts). */
  async approachCage(cageId: string): Promise<void> {
    const { state } = this.ctx;
    const o = state.objects.find((x) => x.creature.id === cageId);
    if (!o?.cage || o.creature.dead || state.mode !== 'explore') return;
    if (cellDistance(state.player.pos, o.creature.pos) <= 1) {
      await this.tryCage(cageId);
      return;
    }
    const best = this.approachCell(o.creature.pos);
    if (!best) {
      this.ctx.prompt("Can't reach the cage.", 1800);
      return;
    }
    await this.walk({ cell: best.cell, cageId });
  }

  /** Walk up to the floor's character and speak to it (src/game/npc.ts). */
  async approachNpc(): Promise<void> {
    const { state } = this.ctx;
    if (!npcHere(state) || !state.npc || state.mode !== 'explore') return;
    if (cellDistance(state.player.pos, state.npc.pos) <= 1) return this.talk();
    const best = this.approachCell(state.npc.pos);
    if (!best) {
      this.ctx.prompt("Can't get there.", 1800);
      return;
    }
    await this.walk({ cell: best.cell, npc: true });
  }

  /** The conversation card, with the character next to the hero. */
  async talk(): Promise<void> {
    if (this.occupied || this.ctx.state.mode !== 'explore') return;
    this.puzzleOpen = true;
    try {
      await runNpc(this.ctx, { beginCombat: (m) => this.hooks.beginCombat(m), ...(this.hooks.alert ? { alert: this.hooks.alert } : {}) });
    } finally {
      this.puzzleOpen = false;
    }
  }

  /** Walk up to the shrine and see what it offers (src/game/shrine.ts). */
  async approachShrine(): Promise<void> {
    const { state } = this.ctx;
    if (!shrineHere(state) || !state.shrine || state.mode !== 'explore') return;
    if (cellDistance(state.player.pos, state.shrine.pos) <= 1) return this.pray();
    const best = this.approachCell(state.shrine.pos);
    if (!best) {
      this.ctx.prompt("Can't get there.", 1800);
      return;
    }
    await this.walk({ cell: best.cell, shrine: true });
  }

  /** The shrine's card, with the hero next to it. */
  async pray(): Promise<void> {
    if (this.occupied || this.ctx.state.mode !== 'explore') return;
    this.puzzleOpen = true;
    try {
      await runShrine(this.ctx);
    } finally {
      this.puzzleOpen = false;
    }
  }

  /** The card at a cage next to the hero. */
  async tryCage(cageId: string): Promise<void> {
    const { state } = this.ctx;
    const o = state.objects.find((x) => x.creature.id === cageId);
    if (!o?.cage || o.creature.dead || state.mode !== 'explore') return;
    this.puzzleOpen = true; // the floor holds still and takes no input while the card is up (and while the cage opens)
    try {
      await runCage(this.ctx, o, { beginCombat: (m) => this.hooks.beginCombat(m), ...(this.hooks.alert ? { alert: this.hooks.alert } : {}) });
    } finally {
      this.puzzleOpen = false;
    }
  }

  /** Walk next to the locked door and use it (the key, or forcing it). */
  async approachGate(): Promise<void> {
    const { state } = this.ctx;
    if (!gateShut(state) || state.mode !== 'explore') return;
    if (nearGate(state)) {
      await this.useDoor();
      return;
    }
    let best: { cell: GridPos; path: GridPos[] } | null = null;
    for (const g of state.plan.lock?.gate ?? []) {
      const a = this.approachCell(g);
      if (a && (!best || a.path.length < best.path.length)) best = a;
    }
    if (!best) {
      this.ctx.prompt("Can't reach the door.", 1800);
      return;
    }
    await this.walk({ cell: best.cell, gate: true });
  }

  /** Use the locked door next to the hero. */
  async useDoor(): Promise<void> {
    if (this.occupied) return;
    this.puzzleOpen = true;
    try {
      await useGate(this.ctx);
    } finally {
      this.puzzleOpen = false;
    }
  }

  /** Search the cache or body next to the hero (src/game/search.ts). */
  async searchHere(cacheId: string): Promise<void> {
    const { state } = this.ctx;
    const c = state.caches.find((x) => x.id === cacheId);
    if (!c || this.occupied) return;
    this.puzzleOpen = true;
    try {
      await searchCache(this.ctx, { play: (e) => this.hooks.play(e), nextDisarm: () => this.disarms++ }, c);
    } finally {
      this.puzzleOpen = false;
    }
  }

  /** The nearest free cell next to `pos` that the hero can walk to, with its path length. */
  approachCell(pos: GridPos): { cell: GridPos; path: GridPos[] } | null {
    const { state } = this.ctx;
    let best: { cell: GridPos; path: GridPos[] } | null = null;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const n = { x: pos.x + dx, y: pos.y + dy };
        if ((dx === 0 && dy === 0) || !state.nav.isWalkable(n) || blockedAt(state, { crossTraps: true })(n)) continue;
        const path = samePos(n, state.player.pos) ? [] : (state.nav.findPath(state.player.pos, n, { blocked: blockedAt(state, { crossTraps: true }) }) ?? state.nav.findPath(state.player.pos, n, { blocked: blockedAt(state, { crossTraps: true, crossSlime: true }) }));
        if (path && (!best || path.length < best.path.length)) best = { cell: n, path };
      }
    }
    return best;
  }

  /** Walk next to a rest site and rest there. */
  async approachRest(siteId: string): Promise<void> {
    const { state } = this.ctx;
    const site = state.restSites.find((r) => r.id === siteId);
    if (!site || state.mode !== 'explore') return;
    if (site.used) {
      this.ctx.deps.audio.play('uiError');
      this.ctx.prompt('Already used.', 2500);
      return;
    }
    if (!longRestGain(syncFromCreature(state.pc, state.player)) && !companionWantsLongRest(state)) {
      this.ctx.deps.audio.play('uiError');
      this.ctx.prompt('Already rested.', 2500);
      return;
    }
    if (cellDistance(state.player.pos, site.pos) <= 1) {
      await this.restAt(siteId);
      return;
    }
    const best = this.approachCell(site.pos);
    if (!best) {
      this.ctx.prompt("Can't reach the rest site.", 1800);
      return;
    }
    await this.walk({ cell: best.cell, restId: siteId });
  }

  /** True if walking to the site would not start a fight on the way. */
  restPathSafe(siteId: string): boolean {
    const site = this.ctx.state.restSites.find((r) => r.id === siteId);
    if (!site) return false;
    const best = this.approachCell(site.pos);
    if (!best) return false;
    return [this.ctx.state.player.pos, ...best.path].every((c) => this.combatTrigger(c) === null);
  }

  // -------------------------------------------------------------- walking

  /** Walk toward the goal one cell at a time. A new goal while walking re-targets in place. */
  private async walk(goal: Goal): Promise<void> {
    const { state, deps } = this.ctx;
    this.goal = goal;
    // A new move hands the camera back to the hero (a drag or look-around only suspended the follow).
    deps.renderer.resumeFollow?.();
    if (this.walking) return;
    this.walking = true;
    this.crossOk.clear();
    deps.renderer.setHighlights([]);
    this.hoverKey = '';
    state.targetId = null;
    let arrived: Goal | null = null;
    try {
      while (this.goal && !state.finished) {
        const g: Goal = this.goal;
        const pos = state.player.pos;
        if (samePos(pos, g.cell)) {
          arrived = g;
          this.goal = null;
          break;
        }
        let path = state.nav.findPath(pos, g.cell, { blocked: this.blockedFn() });
        if (!path) {
          // Only a way over a spotted trap is left: ask once per trap.
          const over = state.nav.findPath(pos, g.cell, { blocked: blockedAt(state, { crossTraps: true }) });
          const trap = over?.map((c) => spottedTrapAt(state, c)).find((t) => t !== undefined && !t.spent && !this.crossOk.has(t.id));
          if (over && trap) {
            if (!(await this.confirmCross(trap))) {
              this.goal = null;
              break;
            }
            this.crossOk.add(trap.id);
            path = state.nav.findPath(pos, g.cell, { blocked: this.blockedFn() });
          }
        }
        if (!path) {
          // Only a way through spotted slime is left: wade through (unconfirmed traps still block).
          const slimeOk = blockedAt(state, { crossTraps: true, crossSlime: true });
          path = state.nav.findPath(pos, g.cell, { blocked: (p) => slimeOk(p) || state.traps.some((t) => t.spotted && !t.spent && samePos(t.pos, p) && !this.crossOk.has(t.id)) });
        }
        const step = path?.[0];
        if (!step) {
          this.ctx.prompt("Can't get there.", 1800);
          this.goal = null;
          break;
        }
        deps.audio.play(state.plan.kinds[step.y * state.plan.width + step.x] === CellKind.Water ? 'stepWater' : 'step');
        // The parley ally (src/game/parley.ts) trails the companion (or the hero), taking the cell it leaves.
        const trail = state.companion && !state.companion.dispersed ? { ...state.companion.creature.pos } : pos;
        const followed = this.companionFollows(pos);
        const allyMoved = allyFollows(this.ctx, pos, trail);
        await this.ctx.guard(Promise.all([deps.renderer.moveEntity('player', [step]), followed, allyMoved]), 1200);
        state.player.pos = { x: step.x, y: step.y };
        this.ctx.reveal();

        // A trap under the hero (or under the companion trailing it) goes off and stops the walk.
        let sprung = false;
        const heading = { x: step.x - pos.x, y: step.y - pos.y };
        const hereTrap = liveTrap(state, step);
        if (hereTrap) {
          sprung = true;
          if (await springOnWalker(this.ctx, (e) => this.hooks.play(e), hereTrap, state.player, heading)) return;
        }
        const rt = state.companion;
        const behind = rt && !rt.dispersed && !state.finished ? liveTrap(state, rt.creature.pos) : undefined;
        if (rt && behind && !samePos(rt.creature.pos, state.player.pos)) {
          sprung = true;
          await springOnWalker(this.ctx, (e) => this.hooks.play(e), behind, rt.creature, heading);
        }
        if (sprung) this.goal = null;
        // Thin ice the hero did not notice gives way underfoot.
        if (await iceUnderfoot(this.ctx, (e) => this.hooks.play(e), state.player)) return;

        noteRoom(this.ctx);
        const trigger = this.combatTrigger();
        if (trigger) {
          this.goal = null;
          this.walking = false;
          await this.hooks.beginCombat(trigger);
          return;
        }
        if (sprung) break;
        // Only a walk TO the stairs takes them: a path that merely crosses them goes on.
        if (samePos(step, state.plan.exit) && samePos(g.cell, step)) {
          this.goal = null;
          if (await this.takeStairs()) return;
          break;
        }
      }
    } finally {
      this.walking = false;
    }
    // A guard room left without a living foe (by whatever means) shows its key chest.
    settleKey(this.ctx);
    this.stepAside();
    if (arrived?.chestId) await this.openChest(arrived.chestId);
    if (arrived?.restId) await this.restAt(arrived.restId);
    if (arrived?.trapId) await this.disarm(arrived.trapId);
    if (arrived?.cacheId) await this.searchHere(arrived.cacheId);
    if (arrived?.gate) await this.useDoor();
    if (arrived?.cageId) await this.tryCage(arrived.cageId);
    if (arrived?.npc) await this.talk();
    if (arrived?.shrine) await this.pray();
    this.ctx.hud();
  }

  /** Paths for the hero: around spotted traps, except those the player has agreed to cross. */
  private blockedFn(): (p: GridPos) => boolean {
    const state = this.ctx.state;
    const base = blockedAt(state, { crossTraps: true });
    return (p) => base(p) || state.traps.some((t) => t.spotted && !t.spent && samePos(t.pos, p) && !this.crossOk.has(t.id));
  }

  /** "Walk over the trap?" when the only way is across a spotted one. The bot never asks (it walks over). */
  private async confirmCross(trap: TrapInstance): Promise<boolean> {
    const { deps } = this.ctx;
    if (deps.options.autoplay) return true;
    const answer = await deps.ui.confirm({
      title: `Walk over the ${trap.name.toLowerCase()}?`,
      lines: [trapEffectText(trap), 'It will go off.'],
      confirmLabel: 'Walk over',
      cancelLabel: 'Stay',
    });
    return answer.ok;
  }

  // ---------------------------------------------------------------- traps

  /** Walk next to a spotted trap, then offer to disarm it. */
  async approachTrap(trapId: string): Promise<void> {
    const { state } = this.ctx;
    const trap = state.traps.find((t) => t.id === trapId);
    if (!trap || trap.spent || !trap.spotted || state.mode !== 'explore') return;
    if (cellDistance(state.player.pos, trap.pos) <= 1) {
      await this.disarm(trapId);
      return;
    }
    const best = this.approachCell(trap.pos);
    if (!best) {
      this.ctx.prompt("Can't reach the trap.", 1800);
      return;
    }
    await this.walk({ cell: best.cell, trapId });
  }

  /**
   * "Disarm (Sleight of Hand DC 15)?" then one check of the best skill for it (disarmSkill). Success removes the trap. HOUSE RULE: any failure sets it off
   * on the hero. Out of a fight only; the bot never tries.
   */
  async disarm(trapId: string): Promise<void> {
    const { state, deps } = this.ctx;
    const trap = state.traps.find((t) => t.id === trapId);
    if (!trap || trap.spent || state.mode !== 'explore' || state.finished || deps.options.autoplay) return;
    if (cellDistance(state.player.pos, trap.pos) > 1) return;
    const dc = trapDef(trap.kind).disarmDc;
    const skill = disarmSkill(trap, state.pc).skill;
    const answer = await deps.ui.confirm({
      title: `Disarm (${skill} DC ${dc})?`,
      lines: [`${trap.name}: ${trapEffectText(trap)}.`, 'Fail and it goes off.'],
      confirmLabel: 'Disarm',
      cancelLabel: 'Leave it',
    });
    if (!answer.ok || state.finished) return;
    const r = rollDisarm(trap, syncFromCreature(state.pc, state.player), state.trapRng.fork(`disarm:${trap.id}:${this.disarms++}`));
    const roll = `${r.skill} ${r.total} vs DC ${r.dc}`;
    if (r.outcome === 'success') {
      state.traps.splice(state.traps.indexOf(trap), 1);
      showTrap(this.ctx, trap, true);
      deps.audio.play('uiConfirm');
      deps.renderer.floatText(trap.pos, 'Disarmed', 'info');
      this.ctx.say(`You disarm the ${trap.name.toLowerCase()} (${roll}).`);
    } else {
      this.ctx.say(`The ${trap.name.toLowerCase()} goes off (${roll}).`);
      await springOnWalker(this.ctx, (e) => this.hooks.play(e), trap, state.player, { x: trap.pos.x - state.player.pos.x, y: trap.pos.y - state.player.pos.y });
    }
    this.ctx.hud();
  }

  /** Descend if the hero is on the stairs and they are open; if sealed, say so. Returns true when the floor ended. */
  private async takeStairs(): Promise<boolean> {
    const { state, deps } = this.ctx;
    if (state.finished || state.mode !== 'explore') return false;
    if (!state.stairsOpen) {
      this.ctx.prompt('Stairs sealed. Defeat the boss.', 3500);
      return false;
    }
    if (debtDue(state)) {
      this.puzzleOpen = true;
      try {
        if ((await landlordAtStairs(this.ctx, { beginCombat: (m) => this.hooks.beginCombat(m), ...(this.hooks.alert ? { alert: this.hooks.alert } : {}) })) !== 'passed') return false;
      } finally {
        this.puzzleOpen = false;
      }
    }
    // Chests the hero has seen and not opened, and a character still waiting: leaving them is allowed, but asked about. The bot never asks.
    const left = state.chests.filter((c) => !c.opened && isSeen(state, c.pos));
    const waiting = [questWaiting(state), shrineWaiting(state)].filter((x) => x !== null).join(' ');
    if ((left.length > 0 || waiting) && !deps.options.autoplay) {
      const boss = left.some((c) => c.boss);
      const lines = left.length > 0 ? [`${left.length} unopened chest${left.length === 1 ? '' : 's'} left.`] : [];
      if (boss) lines.unshift("The boss's chest is unopened.");
      if (waiting) lines.push(waiting);
      const answer = await deps.ui.confirm({ title: left.length > 0 ? 'Leave treasure behind?' : 'Leave already?', lines, confirmLabel: 'Leave', cancelLabel: 'Go back' });
      if (!answer.ok) return false;
    }
    const goodbye = farewell(this.ctx);
    if (goodbye) await goodbye;
    deps.audio.play('descend');
    // The floor's key does not leave it.
    const pc = withoutKey(state.pc);
    const story = npcStory(state, this.ctx.story?.());
    this.ctx.finish({ type: 'cleared', pc, ...(state.companion ? { companion: state.companion.state } : {}), tomePity: state.tomePity, ...(story ? { story } : {}) });
    return true;
  }

  // --------------------------------------------------------------- chests

  async openChest(chestId: string): Promise<void> {
    const { state, deps } = this.ctx;
    const chest = state.chests.find((c) => c.id === chestId);
    if (!chest || chest.opened || state.finished || this.occupied) return;
    // Every chest knows how many ordinary chests the floor has, so the floor's treasure stays where the economy expects it;
    // the boss's hoard is the rules' boss chest (about two and a half ordinary chests, and a chance of magic gear).
    if (chest.vault) return this.openVault(chest);
    if (chest.key) return this.openKeyChest(chest);
    if (chest.quest) {
      deps.audio.play('chestOpen');
      await this.openLid(chest);
      settleQuest(this.ctx);
      return;
    }
    const ordinary = Math.max(1, state.chests.filter((c) => !c.boss && !c.vault && !c.key && !c.quest).length);
    const lootRng = (): Rng => state.floorRng.fork(`chest:${chestId}`);
    const boss = chest.boss === true;
    // Magic finds lean toward what this hero can use. One judgement serves the lock's promised rewards and the payout, so they agree.
    const fit = lootFitFor(state.pc, state.companion?.state);
    // Stat tomes (boss chest only): the run's pity counter and the ability this hero needs most, fixed before the lock so the promised words match the payout.
    const tome = boss ? { pity: state.tomePity, ability: neededTomeAbility(syncFromCreature(state.pc, state.player)) } : undefined;
    // Caches and bodies hold a share of the floor's gold and one consumable (src/rules/search.ts): the chests pay that much less.
    const hasCaches = (state.plan.caches?.length ?? 0) > 0;
    const first = !boss && state.chests.filter((c) => !c.boss && !c.vault && !c.key && !c.quest)[0]?.id === chestId;
    // A locked side room pays its gold from the same pool: the other chests give up a little more (src/rules/vault.ts).
    const share = (hasCaches ? CACHE_RULE.goldShare : 0) + (state.plan.lock?.kind === 'vault' ? VAULT_RULE.goldShare : 0);
    const cache = share > 0 ? { cacheShare: share, ...(first && hasCaches ? { noConsumable: true } : {}) } : undefined;
    const grade = await this.lockPuzzle(chest, boss, ordinary, lootRng, fit, tome, cache);
    if (state.finished) return;
    const loot = lootFor(state.depth, lootRng, grade, boss, ordinary, fit, tome, cache);
    // HOUSE RULE (Arrow of Slaying): one ordinary chest of the floor also holds an arrow for the boss's creature type (src/rules/arrows.ts).
    if (!boss) {
      const index = state.chests.filter((c) => !c.boss && !c.vault && !c.key && !c.quest).findIndex((c) => c.id === chestId);
      const bossMonster = state.monsters.find((m) => m.boss);
      const type = bossMonster ? monsterDef(bossMonster.creature.defId)?.type : undefined;
      const arrow = arrowFor(floorArrow(state.depth, state.floorRng, { bossType: type, chests: ordinary, bow: usesBow(state.pc) }), index);
      if (arrow) loot.items.push(arrow);
    }
    deps.ui.banner(`${gradeWords(grade)} ${describeLoot(loot)}`);
    deps.audio.play('chestOpen');
    deps.audio.play('coins', { delay: 0.45 });
    await this.openLid(chest);
    // The pity counter moves with the opened boss chest: back to 0 when a tome drops, else one more (it is kept when the floor is cleared).
    if (boss && state.depth >= TOME_RULE.minDepth) state.tomePity = loot.items.some((i) => tomeAbilityOf(i.itemId)) ? 0 : state.tomePity + 1;
    await this.payOut(chest, loot, boss ? 'boss' : 'chest');
  }

  /**
   * The lid swings up. The floor takes no input meanwhile (a fight begun now would not know the hero that is about to get the loot), and the
   * chest counts as opened only when its loot is handed over, so a snapshot written during the animation never holds an empty chest.
   */
  private async openLid(chest: ChestState): Promise<void> {
    this.resting = true;
    try {
      await this.ctx.guard(this.ctx.deps.renderer.playAnim(chest.id, 'attack', { facing: chest.pos }), 1500);
    } finally {
      this.resting = false;
    }
    chest.opened = true;
  }

  /** The guard room's key chest: no lock puzzle, no loot but the key. */
  private async openKeyChest(chest: ChestState): Promise<void> {
    const { deps } = this.ctx;
    deps.audio.play('chestOpen');
    await this.openLid(chest);
    giveKey(this.ctx);
  }

  /**
   * The vault chest of the locked side room: no lock puzzle (the door was the lock), loot from src/rules/vault.ts, drawn leaning toward
   * what this hero can use. Its gold is the share the floor's other chests gave up.
   */
  private async openVault(chest: ChestState): Promise<void> {
    const { state, deps } = this.ctx;
    const loot = vaultLoot(state.depth, state.floorRng.fork(`chest:${chest.id}`), { fit: lootFitFor(state.pc, state.companion?.state) });
    deps.ui.banner(`Vault: ${describeLoot(loot)}`);
    deps.audio.play('chestOpen');
    deps.audio.play('coins', { delay: 0.45 });
    await this.openLid(chest);
    await this.payOut(chest, loot, 'vault');
  }

  /** Put a chest's loot in the pack: gold, items, the log line and the pop-up; then offer to equip an upgrade. */
  private async payOut(chest: ChestState, loot: { gold: number; items: { itemId: string; quantity: number }[] }, source: 'chest' | 'boss' | 'vault'): Promise<void> {
    const { state, deps } = this.ctx;
    const next = syncFromCreature(state.pc, state.player);
    next.gold += loot.gold;
    const names: string[] = [`${loot.gold} gold`];
    for (const it of loot.items) {
      const stack = next.inventory.find((x) => x.itemId === it.itemId);
      if (stack) stack.quantity += it.quantity;
      else next.inventory.push({ ...it });
      names.push(`${it.quantity > 1 ? it.quantity + ' x ' : ''}${getItem(it.itemId)?.name ?? it.itemId}`);
    }
    state.pc = next;
    this.ctx.rebuildPlayer();
    deps.renderer.floatText(chest.id, `+${loot.gold} gold`, 'info');
    if (loot.items.length > 0) deps.renderer.floatText(state.player.pos, loot.items.length === 1 ? (names[1] as string) : `${loot.items.length} items found`, 'heal');
    this.ctx.say(`${state.pc.build.name} finds ${names.join(' and ')}.`);
    deps.ui.loot({ source, gold: loot.gold, items: loot.items.map((i) => ({ itemId: i.itemId, quantity: i.quantity })) });
    this.ctx.hud();
    await this.offerEquipNow(loot.items.map((i) => i.itemId));
    if (loot.items.length > 0) {
      // The first item in the pack of a run: where the inventory is (once per device, like the other hints).
      this.ctx.hint({ id: 'inventory', kind: 'control', text: 'New item. Press I to open your pack.', anchor: 'bag' });
    }
  }

  /**
   * After a chest: for each find that is an upgrade (the shop's comparison) or a better collar for the companion, ask
   * "Equip now?" with a Later answer. The bot never asks.
   */
  private async offerEquipNow(itemIds: string[]): Promise<void> {
    const { state, deps } = this.ctx;
    if (deps.options.autoplay) return;
    for (const id of itemIds) {
      if (state.finished) return;
      const item = getItem(id);
      const offer = item ? equipOffer(syncFromCreature(state.pc, state.player), id, state.companion?.state) : null;
      if (!item || !offer) continue;
      const pal = state.companion?.creature.name ?? 'your companion';
      const answer = await deps.ui.confirm(
        offer.kind === 'collar'
          ? { title: `Put it on ${pal}?`, lines: [item.name, offer.summary], confirmLabel: `Put on ${pal}`, cancelLabel: 'Later' }
          : { title: 'Equip now?', lines: [item.name, offer.summary], confirmLabel: 'Equip', cancelLabel: 'Later' },
      );
      if (!answer.ok || state.finished) continue;
      try {
        const done = this.ctx.applyGear(offer.kind === 'collar' ? { type: 'equipCollar', itemId: id } : { type: 'equip', itemId: id });
        if (done.refused) continue;
        deps.audio.play('uiConfirm');
        this.ctx.say(offer.kind === 'collar' ? `${pal} wears the ${item.name}.` : `${state.pc.build.name} equips the ${item.name}.${done.notice ? ` ${done.notice}` : ''}`);
      } catch (err) {
        deps.audio.play('uiError');
        this.ctx.prompt(err instanceof Error ? err.message : 'Cannot equip that now.', 2500);
      }
    }
  }

  /**
   * The chest's lock: a puzzle played over the paused floor, graded gold, silver or bronze for the loot (or forced:
   * none). Same chest, same puzzle, on a retried floor (the spec comes from the floor's own stream). The player's rating
   * is updated from the result. The bot and headless runs never see a puzzle: they get silver, which is what an
   * instantly opened chest paid, so the economy keeps its tuned baseline.
   */
  private async lockPuzzle(chest: ChestState, boss: boolean, ordinary: number, lootRng: () => Rng, fit: (item: ItemDef) => number, tome?: TomeRoll, cache?: { cacheShare?: number; noConsumable?: boolean }): Promise<PuzzleGrade> {
    const { state, deps } = this.ctx;
    if (deps.options.autoplay) return 'silver';
    const skill = this.ctx.puzzleSkill();
    const pick = state.floorRng.fork(`puzzlekind:${chest.id}`);
    const kind = deps.options.puzzle ?? pickKind(pick, skill, state.puzzleKinds);
    const difficulty = deps.options.puzzleLevel ?? nextDifficulty(skill, kind, state.depth);
    const spec: PuzzleSpec = { kind, seed: state.floorRng.fork(`puzzle:${chest.id}`).int(1, 2_000_000_000), difficulty, theme: state.plan.theme, floor: state.depth };
    const bossMon = state.monsters.find((m) => m.boss)?.creature;
    const bossName = bossMon ? theName(bossMon).replace(/^the /, 'The ') : undefined;
    const req: PuzzleRequest = {
      spec,
      title: boss ? (bossName ? `${bossName}'s Hoard` : "The Warden's Hoard") : (CHEST_NAMES[state.plan.theme] ?? 'Ironbound Chest'),
      rewards: rewardWords(state.depth, lootRng, boss, ordinary, fit, tome, cache),
      preview: rewardPreview(state.depth, lootRng, boss, ordinary, fit, tome, cache),
      dressing: {
        theme: state.plan.theme,
        seed: state.floorRng.fork('puzzledress').int(1, 2_000_000_000),
        ...((state.plan.rugs?.length ?? 0) > 0 ? { rugIds: state.plan.rugs?.map((r) => r.id) } : {}),
        ...((state.plan.hangings?.length ?? 0) > 0 ? { hangingIds: state.plan.hangings?.map((x) => x.id) } : {}),
      },
    };
    if (state.companion && new Prefs(deps.storage).chatter() !== 'off') req.companion = { id: state.companion.def.id, name: state.companion.creature.name };
    if (boss) req.boss = true;
    const { lock } = perksOf(state.pc);
    if (lock.timeMult > 1 || lock.extraAttempts > 0) req.lock = lock;
    // The first lock: a word about what it is (guided help only).
    this.ctx.hint({ id: 'chestLock', kind: 'concept', text: 'Locked. Solve it fast for better loot, or force it.', anchor: 'center' });
    this.puzzleOpen = true;
    let result: PuzzleResult;
    try {
      result = await deps.ui.playPuzzle(req);
    } finally {
      this.puzzleOpen = false;
    }
    state.puzzleKinds.push(kind);
    this.ctx.setPuzzleSkill(updateSkill(skill, kind, difficulty, result));
    return result.grade;
  }

  // ---------------------------------------------------------------- rests

  /** The shortRest intent: a real short rest, anywhere with no enemy in view. */
  async shortRest(): Promise<void> {
    const { state, deps } = this.ctx;
    if (this.resting || this.walking) return;
    if (shortRestBlock(state) !== undefined) return;
    if (!(await this.confirmRest('short'))) return;
    this.resting = true;
    try {
      const before = syncFromCreature(state.pc, state.player);
      const rng = state.floorRng.fork(`short:${this.shortRests++}`);
      const r = takeShortRest(before, rng);
      state.pc = r.pc;
      state.prepared = []; // a rest drops prepared spells (no refund)
      state.shortRestsLeft -= 1;
      restedAtDoor(state);
      const companionGain = this.restCompanion(false);
      shortRestEscape(this.ctx);
      deps.audio.play('rest');
      deps.ui.banner('Short rest');
      await deps.delay(500);
      clearTrapEffects(state.player);
      this.ctx.rebuildPlayer();
      deps.renderer.setEntityState('player', { hpFraction: state.player.hp / state.player.maxHp });
      if (r.healed > 0) deps.renderer.floatText('player', `+${r.healed}`, 'heal');
      const restored = Object.entries(r.pc.resources)
        .filter(([k, p]) => !isHiddenResource(k) && p.current > (before.resources[k]?.current ?? 0))
        .map(([, p]) => p.name);
      if (companionGain > 0) this.ctx.say(`${state.companion?.creature.name ?? 'Your companion'} recovers ${companionGain} HP.`);
      const dice = r.hitDiceSpent === 1 ? '1 Hit Die' : `${r.hitDiceSpent} Hit Dice`;
      this.ctx.say(
        `${r.pc.build.name} takes a short rest, spends ${dice} and recovers ${r.healed} HP.${restored.map((n) => ` ${n} restored.`).join('')}`,
      );
    } finally {
      this.resting = false;
    }
    this.ctx.hud();
    await this.ctx.attuneStep();
  }

  /**
   * Before a rest: say what it would restore and what it costs, and warn when it would be wasteful. A short rest the
   * player chose to stop asking about goes ahead unasked, unless it is wasteful. Cancelling costs nothing. The bot
   * does not ask.
   */
  async confirmRest(kind: 'short' | 'long'): Promise<boolean> {
    const { state, deps } = this.ctx;
    if (deps.options.autoplay) return true;
    const rt = state.companion;
    const preview = previewRest(
      syncFromCreature(state.pc, state.player),
      rt ? { state: { ...rt.state, hp: rt.creature.hp } } : null,
      kind,
      { shortRestsLeft: state.shortRestsLeft, restSitesLeft: state.restSites.filter((r) => !r.used).length },
    );
    const prefs = new Prefs(deps.storage);
    if (kind === 'short' && prefs.remembered('shortRest') && !preview.wasteful) return true;
    const q: Parameters<typeof deps.ui.confirm>[0] = {
      title: kind === 'short' ? 'Take a short rest?' : 'Rest here?',
      lines: [...preview.gains, ...preview.costs],
      confirmLabel: 'Rest',
      cancelLabel: 'Not now',
    };
    if (preview.wasteful) q.warning = 'Very little to recover. Save it?';
    if (kind === 'short') q.rememberKey = 'shortRest';
    const answer = await deps.ui.confirm(q);
    if (answer.ok && answer.remember && kind === 'short') prefs.remember('shortRest');
    return answer.ok;
  }

  /** The longRest intent: long rest at the adjacent site. */
  async longRestHere(): Promise<void> {
    const site = adjacentRestSite(this.ctx.state);
    if (site) await this.restAt(site.id);
  }

  /** Long rest at a site next to the hero (never in combat). Does not consume the site if nothing would be gained. */
  async restAt(siteId: string): Promise<void> {
    const { state, deps } = this.ctx;
    const site = state.restSites.find((r) => r.id === siteId);
    if (!site || state.mode !== 'explore' || state.finished || this.resting) return;
    if (cellDistance(state.player.pos, site.pos) > 1) return;
    if (enemyInView(state)) {
      deps.audio.play('uiError');
      this.ctx.prompt('Enemies nearby.', 2500);
      return;
    }
    if (site.used) {
      deps.audio.play('uiError');
      this.ctx.prompt('Already used.', 2500);
      return;
    }
    if (!longRestGain(syncFromCreature(state.pc, state.player)) && !companionWantsLongRest(state)) {
      deps.audio.play('uiError');
      this.ctx.prompt('Already rested.', 2500);
      return;
    }
    if (!(await this.confirmRest('long'))) return;
    if (site.used || this.resting) return;
    this.resting = true;
    try {
      site.used = true;
      deps.audio.play('rest');
      await this.ctx.guard(deps.renderer.playAnim(site.id, 'cast'), 1500);
      const before = state.player.hp;
      state.pc = longRest(syncFromCreature(state.pc, state.player), state.floorRng.fork(`longrest:${site.id}`));
      state.prepared = []; // a rest drops prepared spells (no refund)
      state.shortRestsLeft = SHORT_RESTS_PER_LONG_REST;
      restedAtDoor(state);
      clearTrapEffects(state.player);
      this.ctx.rebuildPlayer();
      this.restCompanion(true);
      const gained = state.player.hp - before;
      deps.renderer.setEntityState(site.id, { dead: true });
      deps.renderer.setEntityState('player', { hpFraction: state.player.hp / state.player.maxHp });
      if (gained > 0) deps.renderer.floatText('player', `+${gained}`, 'heal');
      this.ctx.say(`${state.pc.build.name} rests and is fully restored.`);
    } finally {
      this.resting = false;
    }
    this.ctx.hud();
    await this.ctx.attuneStep();
  }

  /** Use a consumable outside combat: a healing potion heals, a timed potion starts its effect for the next fights. */
  useItem(actionId: string): void {
    const { state, deps } = this.ctx;
    if (this.walking || this.resting || state.mode !== 'explore' || !(actionId.startsWith('drink_') || actionId.startsWith('use_'))) return;
    const itemId = actionId.slice(actionId.indexOf('_') + 1);
    const item = getItem(itemId);
    const next = syncFromCreature(state.pc, state.player);
    if (!item?.consumable || !next.inventory.some((s) => s.itemId === itemId && s.quantity > 0)) return;
    const before = next.hp;
    let result: ReturnType<typeof useConsumable>;
    try {
      result = useConsumable(next, itemId, state.floorRng.fork(`item:${itemId}:${this.itemUses++}`));
    } catch (err) {
      deps.audio.play('uiError');
      this.ctx.prompt(err instanceof Error ? err.message : 'Cannot use that now.', 1800);
      return;
    }
    state.pc = result.pc;
    this.ctx.rebuildPlayer();
    deps.audio.play('potion');
    deps.renderer.setEntityState('player', { hpFraction: state.player.hp / state.player.maxHp });
    if (item.consumable.effect === 'timed') {
      const fights = item.consumable.fights;
      deps.renderer.floatText('player', item.name, 'info');
      this.ctx.say(`${result.pc.build.name} drinks ${item.name}. Lasts ${fights === 1 ? 'this fight' : `${fights} fights`}.`);
    } else if (item.consumable.effect === 'rest') {
      if (result.healed > 0) deps.renderer.floatText('player', `+${result.healed}`, 'heal');
      this.ctx.say(`${result.pc.build.name} drinks ${item.name}: a short rest in one swallow.`);
    } else {
      const gained = result.pc.hp - before;
      deps.audio.play('heal', { delay: 0.25 });
      deps.renderer.floatText('player', `+${gained}`, 'heal');
      this.ctx.say(`${result.pc.build.name} drinks ${item.name} and regains ${gained} HP.`);
    }
    this.ctx.hud();
  }

  private spellCasts = 0;

  /** Cast a known spell between fights (castOutOfCombat): cures, False Life, Mage Armor. */
  async castSpell(spellId: string): Promise<void> {
    const { state, deps } = this.ctx;
    if (this.walking || this.resting || state.mode !== 'explore' || state.finished) return;
    if (parseHealId(spellId)) return this.castPartyHeal(spellId);
    const prep = parsePrepId(spellId);
    if (prep) return this.prepare(prep);
    const synced = syncFromCreature(state.pc, state.player);
    const result = castOutOfCombat(synced, spellId, state.floorRng.fork(`cast:${spellId}:${this.spellCasts++}`));
    if ('error' in result) {
      deps.audio.play('uiError');
      this.ctx.prompt(result.error, 2500);
      return;
    }
    this.resting = true; // blocks other input while the cast plays
    try {
      state.pc = result.pc;
      this.ctx.rebuildPlayer();
      this.ctx.hud();
      deps.audio.play('spellCast');
      if (result.healed !== undefined) deps.audio.play('healSpell', { delay: 0.35 });
      await this.ctx.guard(deps.renderer.playAnim('player', 'cast'), 1200);
      const hp = state.player;
      deps.renderer.setEntityState('player', { hpFraction: hp.hp / hp.maxHp });
      if (result.healed !== undefined) deps.renderer.floatText('player', `+${result.healed}`, 'heal');
      else deps.renderer.floatText('player', spellId === 'false_life' ? `+${hp.tempHp} temp HP` : 'Mage Armor', 'info');
      this.ctx.say(result.log);
    } finally {
      this.resting = false;
    }
    this.ctx.hud();
  }

  /**
   * HOUSE RULE (Prepared Hunter, Vigil): cast a conjure spell or buff before the fight. The slot is spent now; the spell takes effect as the
   * next fight starts (see src/rules/prepare.ts). A second concentration spell replaces the first, after a confirm (the slot is lost).
   */
  private async prepare(spellId: string): Promise<void> {
    const { state, deps } = this.ctx;
    const synced = syncFromCreature(state.pc, state.player);
    let result = prepareSpell(synced, state.prepared, spellId);
    if ('confirm' in result) {
      // The bot never asks; it prepares one concentration spell at a time.
      if (deps.options.autoplay) return;
      const answer = await deps.ui.confirm({
        title: 'Replace the prepared spell?',
        lines: [`${result.confirm} is lost, with its slot.`],
        confirmLabel: 'Replace',
        cancelLabel: 'Keep it',
      });
      if (!answer.ok) return;
      result = prepareSpell(syncFromCreature(state.pc, state.player), state.prepared, spellId, { replace: true });
    }
    if ('error' in result || 'confirm' in result) {
      deps.audio.play('uiError');
      this.ctx.prompt('error' in result ? result.error : 'Cannot prepare that.', 2500);
      return;
    }
    this.resting = true;
    try {
      state.pc = result.pc;
      state.prepared = result.prepared;
      this.ctx.rebuildPlayer();
      this.ctx.hud();
      deps.audio.play('spellCast');
      await this.ctx.guard(deps.renderer.playAnim('player', 'cast'), 1200);
      deps.renderer.floatText('player', 'Prepared', 'info');
      this.ctx.say(result.log);
    } finally {
      this.resting = false;
    }
    this.ctx.hud();
  }

  /** Cure Wounds, Prayer of Healing or Lay on Hands between fights, on the hero or the companion (src/rules/partyHeal.ts). */
  private async castPartyHeal(id: string): Promise<void> {
    const { state, deps } = this.ctx;
    const rt = state.companion;
    const result = castHeal(
      syncFromCreature(state.pc, state.player),
      rt ? { state: { ...rt.state, hp: rt.creature.hp }, def: rt.def } : undefined,
      id,
      state.floorRng.fork(`heal:${id}:${this.spellCasts++}`),
    );
    if ('error' in result) {
      deps.audio.play('uiError');
      this.ctx.prompt(result.error, 2500);
      return;
    }
    this.resting = true;
    try {
      const compBefore = rt?.creature.hp ?? 0;
      state.pc = result.pc;
      if (rt && result.companion) rt.state = result.companion;
      this.ctx.rebuildPlayer();
      if (rt) rebuildCompanion(state);
      this.ctx.hud();
      deps.audio.play('spellCast');
      deps.audio.play('healSpell', { delay: 0.35 });
      await this.ctx.guard(deps.renderer.playAnim('player', 'cast'), 1200);
      deps.renderer.setEntityState('player', { hpFraction: state.player.hp / state.player.maxHp });
      if (result.heroHealed > 0) deps.renderer.floatText('player', `+${result.heroHealed}`, 'heal');
      if (rt) {
        deps.renderer.setEntityState('companion', { hpFraction: rt.creature.hp / rt.creature.maxHp });
        if (rt.creature.hp > compBefore) deps.renderer.floatText('companion', `+${rt.creature.hp - compBefore}`, 'heal');
      }
      this.ctx.say(result.log);
    } finally {
      this.resting = false;
    }
    this.ctx.hud();
  }

  // ------------------------------------------------------------ companion

  /**
   * The companion takes the cell the hero is leaving, so it trails one step behind and the hero may walk through it
   * (they swap). Far behind or cut off, it appears beside the hero instead. Resolves when its move has played.
   */
  private companionFollows(heroFrom: GridPos): Promise<void> {
    const { state, deps } = this.ctx;
    const rt = state.companion;
    if (!rt || rt.dispersed) return Promise.resolve();
    const c = rt.creature;
    if (samePos(c.pos, heroFrom)) return Promise.resolve();
    const d = cellDistance(c.pos, heroFrom);
    const path = d <= 1 ? [heroFrom] : d <= 3 ? state.nav.findPath(c.pos, heroFrom, { maxCost: 4 }) : null;
    if (!path || path.length === 0) {
      const spot = companionSpot(state, heroFrom, heroFrom, 2);
      if (spot) {
        c.pos = spot;
        deps.renderer.placeEntity('companion', spot);
      }
      return Promise.resolve();
    }
    c.pos = { x: heroFrom.x, y: heroFrom.y };
    return deps.renderer.moveEntity('companion', path);
  }

  /** When the hero stops: a companion in a doorway, a corridor or on a drop edge steps to a better cell. */
  stepAside(): void {
    const { state, deps } = this.ctx;
    const rt = state.companion;
    if (!rt || rt.dispersed || state.mode !== 'explore' || state.finished) return;
    const c = rt.creature;
    const awkward = isChokepoint(state.nav, c.pos) || isChasmEdge(state.nav, c.pos) || nextToHazard(state.nav, c.pos) || samePos(c.pos, state.player.pos);
    if (!awkward) return;
    const spot = companionSpot(state, state.player.pos, c.pos, 3);
    if (!spot) return;
    if ((isChokepoint(state.nav, spot) || isChasmEdge(state.nav, spot) || nextToHazard(state.nav, spot)) && !samePos(c.pos, state.player.pos)) return;
    const path = state.nav.findPath(c.pos, spot, { maxCost: 5 });
    c.pos = spot;
    if (path && path.length > 0) void deps.renderer.moveEntity('companion', path);
    else deps.renderer.placeEntity('companion', spot);
  }

  /**
   * A rest also rests the companion. A short rest heals a present companion to full (a dispersed one stays away); a
   * long rest restores everything and brings a dispersed companion back beside the hero. Returns the hit points a short
   * rest gave it (a long rest: the gain).
   */
  private restCompanion(long: boolean): number {
    const { state, deps } = this.ctx;
    const rt = state.companion;
    if (!rt) return 0;
    const wasAway = rt.dispersed;
    if (!long && wasAway && !companionFeats(state.pc).battleBond) return 0;
    let healed = 0;
    const before = wasAway ? 0 : rt.creature.hp;
    if (long) {
      const next = longRested(state);
      if (next) rt.state = next;
    } else {
      const r = companionShortRest({ ...rt.state, hp: rt.creature.hp }, rt.def, bondHeroLevel(state.pc), companionFeats(state.pc));
      rt.state = r.state;
      healed = r.healed;
    }
    if (wasAway) rt.creature.pos = companionSpot(state, state.player.pos) ?? { ...state.player.pos };
    rebuildCompanion(state);
    if (wasAway) {
      deps.renderer.placeEntity('companion', rt.creature.pos);
      deps.renderer.setEntityState('companion', { dead: false, visible: true, veil: 1, hpFraction: 1 });
      state.entityVisible.set('companion', true);
      deps.audio.play('companionUp');
      deps.renderer.floatText('companion', 'Returns', 'heal');
      this.ctx.say(`${rt.creature.name} returns.`);
      this.ctx.barks?.learn('teachDisperse');
      this.ctx.barks?.say('returned');
      return rt.creature.hp;
    }
    deps.renderer.setEntityState('companion', { hpFraction: rt.creature.hp / rt.creature.maxHp });
    const gain = rt.creature.hp - before;
    if (gain > 0) deps.renderer.floatText('companion', `+${gain}`, 'heal');
    return long ? gain : healed;
  }

  private prayers = 0;

  /** The Sphinx's Prayer of Healing between fights: heals the hero and the companion. */
  async prayer(): Promise<void> {
    const { state, deps } = this.ctx;
    const rt = state.companion;
    if (!rt || this.walking || this.resting || state.mode !== 'explore' || state.finished) return;
    const result = companionPrayer(
      syncFromCreature(state.pc, state.player),
      { ...rt.state, hp: rt.creature.hp },
      rt.def,
      state.pc.level,
      state.floorRng.fork(`prayer:${this.prayers++}`),
    );
    if ('error' in result) {
      deps.audio.play('uiError');
      this.ctx.prompt(result.error, 2500);
      return;
    }
    this.resting = true;
    try {
      const heroBefore = state.player.hp;
      const compBefore = rt.creature.hp;
      state.pc = result.pc;
      rt.state = result.state;
      this.ctx.rebuildPlayer();
      rebuildCompanion(state);
      this.ctx.hud();
      deps.audio.play('spellCast');
      deps.audio.play('healSpell', { delay: 0.35 });
      await this.ctx.guard(deps.renderer.playAnim('companion', 'cast'), 1200);
      deps.renderer.setEntityState('player', { hpFraction: state.player.hp / state.player.maxHp });
      deps.renderer.setEntityState('companion', { hpFraction: rt.creature.hp / rt.creature.maxHp });
      if (state.player.hp > heroBefore) deps.renderer.floatText('player', `+${state.player.hp - heroBefore}`, 'heal');
      if (rt.creature.hp > compBefore) deps.renderer.floatText('companion', `+${rt.creature.hp - compBefore}`, 'heal');
      this.ctx.say(
        `${rt.creature.name} casts Prayer of Healing: ${state.pc.build.name} regains ${state.player.hp - heroBefore} and ${rt.creature.name} ${rt.creature.hp - compBefore} hit points.`,
      );
    } finally {
      this.resting = false;
    }
    this.ctx.hud();
  }

  /** Call a dispersed companion back (a class feature with `recall`): it returns beside the hero at full health; the hero pays. */
  async recall(): Promise<void> {
    const { state, deps } = this.ctx;
    const rt = state.companion;
    if (!rt || this.walking || this.resting || state.mode !== 'explore' || state.finished) return;
    const result = recallCompanion(syncFromCreature(state.pc, state.player), rt.state, rt.def, bondHeroLevel(state.pc));
    if ('error' in result) {
      deps.audio.play('uiError');
      this.ctx.prompt(result.error, 2500);
      return;
    }
    state.pc = result.pc;
    rt.state = result.state;
    this.ctx.rebuildPlayer();
    rt.creature.pos = companionSpot(state, state.player.pos) ?? { ...state.player.pos };
    rebuildCompanion(state);
    deps.renderer.placeEntity('companion', rt.creature.pos);
    deps.renderer.setEntityState('companion', { dead: false, visible: true, veil: 1, hpFraction: 1 });
    state.entityVisible.set('companion', true);
    state.shownDead.delete('companion');
    state.shownHp.delete('companion');
    deps.audio.play('companionUp');
    deps.renderer.floatText('companion', 'Returns', 'heal');
    this.ctx.say(result.log);
    this.ctx.hud();
  }

  /** Stop walking (the floor is ending or combat is taking over). */
  stop(): void {
    this.goal = null;
  }
}
