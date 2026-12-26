import { shotLook } from './shotLook';
import { OBJECT_DEBRIS } from '../core/objects';
import { deathDecalFor } from '../core/decals';
import type { SfxId } from '../audio';
import type { DamageType, EffectElement, GameEvent, GridPos, HazardView, LairMarkView, VisualEffect } from '../core/types';
import { CellKind } from '../core/types';
import { computeAreaCells, isSpellAction, kitOf } from '../rules';
import { QUIET_CONDITIONS, capitalize, logLine } from './eventLog';
import type { SessionCtx } from './floorState';
import { getItem } from '../rules';
import { cellDistance } from './fog';
import { readTurn, turnSlice } from './cameraPlan';
import type { ActionFrameRequest } from '../core/types';
import { showTrap } from './traps';
import { syncHazards } from './hazards';
import { BindCovers } from './bindCovers';
import { CAMERA_TUNING } from '../render/cameraTuning';
import { CONDITION_STATUS, areaSpellFx, bindOf, monsterSpellFx, spellFxOf, turnedMark, type StatusId } from '../render/spellFx';
import { ENLARGE_SCALE, UNSEEN_VEIL, creatureById, lookOf, shownVisual, isEntityVisible, isSeen, setEntityVisible } from './floorState';

/** Damage types that have a spell-hit sound of their own; the rest land as a blunt hit. */
const SPELL_HIT: Partial<Record<DamageType, SfxId>> = {
  fire: 'fireHit',
  cold: 'coldHit',
  lightning: 'lightningHit',
  force: 'forceHit',
  acid: 'acidHit',
  radiant: 'radiantHit',
  necrotic: 'necroticHit',
  poison: 'poisonHit',
  thunder: 'thunderHit',
};

/** Renderer extras for hazards, off the Renderer3D interface (fakes and older renderers may lack them). */
interface HazardRenderer {
  dropEntity?: (id: string, into: 'fall' | 'lava') => Promise<void>;
  riseEntity?: (id: string, at: GridPos) => Promise<void>;
}

/** The look of an effect for a damage type. */
function elementOf(type: DamageType | undefined): EffectElement {
  switch (type) {
    case 'fire':
    case 'cold':
    case 'lightning':
    case 'force':
    case 'acid':
    case 'radiant':
    case 'necrotic':
    case 'poison':
    case 'thunder':
    case 'psychic':
      return type;
    default:
      return 'physical';
  }
}

/** Sounds for structured feature events; the rest only float their label. */
const FEATURE_SOUND: Record<string, SfxId> = {
  sneakAttack: 'sneakAttack',
  shield: 'shield',
  concentrationStart: 'concentrationStart',
  concentrationEnd: 'concentrationBreak',
  ambush: 'crit',
  rouseFeed: 'potion',
  rouse: 'buff',
};

/** Target length of one enemy round, in ms, however many monsters are in view. */
export const ENEMY_ROUND_BUDGET_MS = 5500;
/** Monsters this near the hero are on screen already: the camera stays on the hero. */
const CAMERA_STAY_RANGE = 6;

/**
 * Whether the camera goes to look at an enemy that is about to act: only when the player wants it ("Camera follows enemy turns"),
 * and the enemy is out of view (`onScreen`, when the renderer can say; else it is judged by its distance from the hero).
 */
export function shouldPanToEnemy(follow: boolean, onScreen: boolean | undefined, distance: number): boolean {
  if (!follow) return false;
  return onScreen === undefined ? distance > CAMERA_STAY_RANGE : !onScreen;
}

/**
 * Plays batches of GameEvents back through the renderer, in order, awaiting
 * animations, and writes the log. Knows nothing about input.
 */
/** The glow of a Death Throe by damage type. */
const THROE_COLOUR: Record<string, number> = { fire: 0xff7a2a, cold: 0xa8e0ff, lightning: 0x6aa0ff, poison: 0x86d44a, acid: 0xb4e03a };

export class Playback {
  /** The acting creature has just cast a spell: its damage and healing sound like magic. */
  private spellActive = false;
  /** A Teleport (blink) was announced: the next single-cell move is a jump, not a walk. */
  private pendingBlink: string | null = null;
  /** A fight has just framed its combatants: the first hero turn leaves that view alone. */
  openingFrame = false;
  /** The camera has left the hero to look at a far-off monster. */
  private camAway = false;
  /** Creatures lying down at 0 HP, unconscious but not dead (HOUSE RULE: Downed, not dead). */
  private readonly lyingDown = new Set<string>();
  /** Lasting markers drawn on creatures (held, blinded, a runed armor's aura ...), by creature: cleared when the fight ends. */
  private readonly statuses = new Map<string, Set<StatusId>>();
  /** Creatures under the hero's Hunter's Mark (its arrows at them carry a green glint). */
  private readonly marked = new Set<string>();
  /** A hostile's turn has started and its camera is not planned yet. */
  private pendingActor: string | null = null;
  /** The events of the turn being played (from its turnStart), for planning the camera. */
  private turn: GameEvent[] = [];
  /** The player's camera moves when the enemy round began: a change means the view is in the player's hands. */
  private moves0: number | null = null;
  /** The camera was sent somewhere for this turn's action and may not have arrived: wait for it before the attack. */
  private camMoving = false;
  /** This turn's camera plan when the camera tracks a long walk (it settles on the action when the walk ends). */
  private pathPlan: ActionFrameRequest | null = null;
  /** Attacker>target pairs already shown or toasted this turn (an attack roll comes with its damage event). */
  private readonly blows = new Set<string>();
  /** Enemy-round pacing: set by beginEnemyRound, cleared by endEnemyRound. */
  private pace: { start: number; turnsLeft: number; cap: number } | null = null;

  constructor(private readonly ctx: SessionCtx) {}

  /**
   * Start timing an enemy round with some monster turns that will be seen (visibleTurns). Every animation wait is
   * capped to its share of what is left of the budget, so a crowd acts in a quick run (overlapping
   * animations) rather than one long parade. Turns of unseen monsters cost nothing.
   */
  beginEnemyRound(visibleTurns: number): void {
    this.pace = { start: Date.now(), turnsLeft: visibleTurns, cap: Number.POSITIVE_INFINITY };
    this.moves0 = this.ctx.deps.renderer.cameraMoves?.() ?? null;
  }

  endEnemyRound(): void {
    this.pace = null;
    this.moves0 = null;
  }

  /** The player has panned, zoomed or turned the camera since this round began: leave it alone. */
  private manualCamera(): boolean {
    const now = this.ctx.deps.renderer.cameraMoves?.();
    if (now === undefined) return false;
    if (this.moves0 === null) this.moves0 = now;
    return now !== this.moves0;
  }

  /**
   * Plan the camera for one enemy turn from its events (the rules have resolved it): show the action (where the actor ends up and
   * what it aims at) with the hero as an anchor, or stay when it is all on screen (see src/render/actionFrame.ts). Out of view
   * after this (the setting is off, the view is in the player's hands, or it cannot be framed) the blows are toasted instead.
   */
  private planCamera(id: string, pos: GridPos): void {
    const { state, deps } = this.ctx;
    const r = deps.renderer;
    this.camMoving = false;
    this.pathPlan = null;
    this.blows.clear();
    const follow = this.ctx.followEnemyTurns ? this.ctx.followEnemyTurns() : true;
    if (!follow || this.manualCamera() || typeof r.frameAction !== 'function') return;
    const action = readTurn(id, this.turn, {
      posOf: (who) => creatureById(state, who)?.pos,
      ...(this.ctx.areaCells ? { areaCells: this.ctx.areaCells } : {}),
    });
    if (!action.acts && action.path.length === 0) return;
    const start = r.entityCell?.(id) ?? pos;
    const end = action.path[action.path.length - 1] ?? start;
    const input: ActionFrameRequest = { actorId: id, hero: state.player.pos, start, end, targets: action.targets, heroInvolved: action.heroInvolved, path: action.path };
    const res = r.frameAction(input);
    if (!res.moved) return;
    this.camAway = true;
    this.camMoving = true;
    if (res.followed) this.pathPlan = input;
  }

  /** Plan the camera for the actor whose turn has started, from the events now in hand. */
  private planPending(): void {
    const id = this.pendingActor;
    this.pendingActor = null;
    const c = id ? creatureById(this.ctx.state, id) : undefined;
    if (id && c && !c.dead && isEntityVisible(this.ctx.state, id)) this.planCamera(id, c.pos);
  }

  /**
   * The hero's own attack, spell, shove or shot: the hero and every target (and the area's footprint) should be on screen before
   * it plays. Nothing moves when they already are; else the view slides the least it must, and backs off only if it has to.
   */
  private planHeroAction(e: Extract<GameEvent, { type: 'actionUsed' }>, ahead: readonly GameEvent[]): void {
    const { state, deps } = this.ctx;
    const r = deps.renderer;
    if (typeof r.frameAction !== 'function' || state.mode !== 'combat') return;
    const turn: GameEvent[] = [e];
    for (const x of ahead) {
      if (x.type === 'actionUsed' || x.type === 'turnStart' || x.type === 'turnEnd' || x.type === 'roundStart') break;
      turn.push(x);
    }
    const action = readTurn('player', turn, {
      posOf: (who) => creatureById(state, who)?.pos,
      ...(this.ctx.areaCells ? { areaCells: this.ctx.areaCells } : {}),
    });
    if (action.targets.length === 0) return;
    const here = state.player.pos;
    const res = r.frameAction({ actorId: 'player', hero: here, start: here, end: here, targets: action.targets, heroInvolved: false, path: [] });
    if (res.moved) {
      this.camAway = true;
      this.camMoving = true;
    }
  }

  /** The hero walks in a fight: keep the end of the walk on screen with the least motion (no camera move per step). */
  private frameHeroMove(path: readonly GridPos[]): void {
    const { state, deps } = this.ctx;
    const r = deps.renderer;
    const end = path[path.length - 1];
    if (!end || state.mode !== 'combat' || typeof r.frameAction !== 'function') return;
    const start = r.entityCell?.('player') ?? path[0] ?? end;
    const res = r.frameAction({ actorId: 'player', hero: end, start, end, targets: [], heroInvolved: false, path });
    if (res.moved) this.camAway = true;
  }

  /** Before an attack or a spell: let the camera arrive (about 0.3 s at most). Nothing to wait for when it did not move. */
  private async settleCamera(): Promise<void> {
    if (!this.camMoving) return;
    this.camMoving = false;
    const r = this.ctx.deps.renderer;
    if (typeof r.cameraSettled === 'function') await this.ctx.guard(r.cameraSettled(CAMERA_TUNING.settleMs * this.scale()), CAMERA_TUNING.waitMaxMs + 100);
  }

  /** The walk that the camera tracked is over: settle on the actor and its targets. */
  private settleOnAction(id: string, end: GridPos): void {
    const plan = this.pathPlan;
    if (!plan || plan.actorId !== id || plan.end.x !== end.x || plan.end.y !== end.y) return;
    this.pathPlan = null;
    const r = this.ctx.deps.renderer;
    if (this.manualCamera() || typeof r.frameAction !== 'function') return;
    const res = r.frameAction({ ...plan, start: plan.end, path: [] });
    if (res.moved) this.camMoving = true;
  }

  /**
   * A blow by a creature of the hero's fight that the player cannot see (the attacker or its target is out of frame):
   * a small toast with the attacker's portrait and its arrow flashes. Nothing when both are on screen.
   */
  private toastBlow(attackerId: string, targetId: string, line: (who: string, target: string) => string): void {
    const { state, deps } = this.ctx;
    const r = deps.renderer;
    if (attackerId === 'player' || typeof r.isOnScreen !== 'function' || typeof deps.ui.actionToast !== 'function') return;
    if (r.isOnScreen(attackerId) && r.isOnScreen(targetId)) return;
    if (!isEntityVisible(state, attackerId) && targetId !== 'player') return;
    const att = creatureById(state, attackerId);
    const who = this.nameOf(attackerId);
    const target = targetId === 'player' ? 'you' : this.nameOf(targetId);
    deps.ui.actionToast({ text: line(who, target), ...(att?.faction === 'enemy' && att.defId ? { defId: att.defId, id: att.id, depth: state.depth } : {}) });
    if (!r.isOnScreen(attackerId)) r.flashThreatMark?.(attackerId);
  }

  /**
   * The acting enemy is out of view and the camera should go and look: always on (unless the player turned "Camera follows
   * enemy turns" off), judged by what is on screen now when the renderer can say, else by distance from the hero.
   */
  private offScreen(id: string, pos: GridPos): boolean {
    const { state, deps } = this.ctx;
    const r = deps.renderer;
    return shouldPanToEnemy(this.ctx.followEnemyTurns ? this.ctx.followEnemyTurns() : true, typeof r.isOnScreen === 'function' ? r.isOnScreen(id) : undefined, cellDistance(pos, state.player.pos));
  }

  /** The longest to wait on an animation that normally takes ms; share is its part of a turn. */
  private wait(ms: number, share = 0.5): number {
    const p = this.pace;
    return (p ? Math.min(ms, Math.max(0, p.cap * share)) : ms) * this.scale();
  }

  /** How much the animation speed setting shortens our own pauses (the renderer shortens its animations itself). */
  private scale(): number {
    const speed = this.ctx.state.speed;
    return speed === 'skip' ? 0.2 : speed === 'fast' ? 0.5 : 1;
  }

  /** A fixed pause, scaled by the animation speed. */
  private pause(ms: number): Promise<void> {
    return this.ctx.guard(this.ctx.deps.delay(ms * this.scale()), 600);
  }

  /** Play a one-shot visual effect and wait for its main beat (the renderer may not have effects yet: then nothing). */
  private async fx(effect: VisualEffect): Promise<void> {
    const r = this.ctx.deps.renderer as { playEffect?: (e: VisualEffect) => Promise<void> };
    if (typeof r.playEffect !== 'function') return;
    try {
      await this.ctx.guard(r.playEffect(effect), this.wait(900, 0.6));
    } catch (err) {
      console.warn('Effect failed', effect, err);
    }
  }

  /** Add or remove one lasting marker on a creature (the renderer draws them while they last). */
  private setStatus(id: string, status: StatusId, on: boolean): void {
    const set = this.statuses.get(id) ?? new Set<StatusId>();
    if (on) set.add(status);
    else set.delete(status);
    if (set.size > 0) this.statuses.set(id, set);
    else this.statuses.delete(id);
    this.ctx.deps.renderer.setEntityState(id, { statuses: this.withTurned(id, set) });
  }

  /** The markers to draw: the ones kept here, plus the "borrowed for the hero's side" ring of a brawling group or a dominated creature. */
  private withTurned(id: string, set: ReadonlySet<StatusId>): StatusId[] {
    const c = creatureById(this.ctx.state, id);
    return [...set, ...(c && turnedMark(c) ? (['turned'] as const) : [])];
  }

  /** Charm came or went: a dominated creature takes (or drops) the "borrowed side" ring. */
  private refreshTurned(id: string): void {
    this.ctx.deps.renderer.setEntityState(id, { statuses: this.withTurned(id, this.statuses.get(id) ?? new Set()) });
  }

  private clearStatuses(id?: string): void {
    if (id) this.binds.free(id);
    else this.binds.clear();
    for (const k of id ? [id] : [...this.statuses.keys()]) {
      if (!this.statuses.delete(k)) continue;
      const c = creatureById(this.ctx.state, k);
      this.ctx.deps.renderer.setEntityState(k, { statuses: c && !c.dead && turnedMark(c) ? ['turned'] : [] });
    }
  }

  /** The vines and webs on the floor and who they hold. */
  private silent = false;
  private readonly binds = new BindCovers({
    show: (id, view) => this.ctx.deps.renderer.setSpellGround?.(id, view, this.silent),
    hide: (id) => this.ctx.deps.renderer.setSpellGround?.(id, null),
    mark: (id, status, on) => this.setStatus(id, status, on),
  });

  /**
   * The cells an action covers. A monster's turn is over in the engine by the time it is played, so the engine (which answers for whoever's
   * turn it is) no longer knows the action: then they are worked out from where the caster stands on the board.
   */
  private castCells(e: Extract<GameEvent, { type: 'actionUsed' }>, act: import('../core/types').ActionDef | undefined): GridPos[] {
    if (!act || !e.point || act.targeting.kind !== 'point') return [];
    const cells = this.ctx.areaCells?.(act.id, e.point) ?? [];
    if (cells.length > 0) return cells;
    const from = this.ctx.deps.renderer.entityCell?.(e.creatureId) ?? this.posOf(e.creatureId);
    return from ? computeAreaCells(this.ctx.state.nav, from, e.point, act.targeting.range, act.targeting.area) : [];
  }

  /** A binding spell takes hold: its vines or web spread over the cells it covers (the target's own, for a web spat at one creature). */
  private castBind(e: Extract<GameEvent, { type: 'actionUsed' }>, act: import('../core/types').ActionDef | undefined): void {
    this.binds.close();
    if (!act || !bindOf(act.id)) return;
    const centre = e.point ?? (e.targetId ? this.posOf(e.targetId) : undefined);
    if (!centre) return;
    const cells = (e.point ? this.castCells(e, act) : [centre]).filter((c) => isSeen(this.ctx.state, c));
    this.binds.cast(act.id, centre, cells);
  }

  /** A creature became Restrained, or free again: vines or webbing if a spell of that kind did it, else the plain shackles. */
  private setRestrained(id: string, on: boolean): void {
    if (on) this.setStatus(id, 'held', !this.binds.restrained(id));
    else {
      this.binds.free(id);
      this.setStatus(id, 'held', false);
    }
  }

  /** The lasting marker of a condition that came or went. */
  private conditionMark(e: Extract<GameEvent, { type: 'conditionAdded' | 'conditionRemoved' }>): void {
    const on = e.type === 'conditionAdded';
    const status = CONDITION_STATUS[e.condition];
    if (e.condition === 'restrained') this.setRestrained(e.creatureId, on);
    else if (status) this.setStatus(e.creatureId, status, on);
    else if (e.condition === 'charmed') this.refreshTurned(e.creatureId);
  }

  /** Nerve broken (src/rules/morale.ts): the creature runs a few steps from the hero and is gone; a mindless one falls to dust. Several go nearly at once. */
  private async playRout(id: string, kind: 'flee' | 'crumble', at: GridPos): Promise<void> {
    const { deps, state } = this.ctx;
    const r = deps.renderer;
    this.clearStatuses(id);
    state.shownDead.add(id);
    state.shownHp.set(id, 0);
    r.setEntityState(id, { selected: false, targetable: false });
    const gone = (): void => {
      r.setEntityState(id, { dead: true, visible: false });
      state.entityVisible.set(id, false);
    };
    if (isEntityVisible(state, id)) {
      r.floatText(id, kind === 'flee' ? 'Flees!' : 'Crumbles', 'info');
      if (kind === 'crumble') void this.fx({ kind: 'aura', on: id, style: 'debuff' });
      const path = kind === 'flee' ? this.runFrom(at) : [];
      void this.ctx.guard(Promise.all([path.length > 0 ? r.moveEntity(id, path) : undefined, deps.delay(this.wait(600, 0.3))]), this.wait(2500)).then(gone, gone);
      await deps.delay(this.wait(220, 0.3));
    } else gone();
    this.ctx.hud();
  }

  /** Up to four steps that each lead farther from the hero. */
  private runFrom(at: GridPos): GridPos[] {
    const { nav, player } = this.ctx.state;
    const far = (p: GridPos): number => Math.hypot(p.x - player.pos.x, p.y - player.pos.y);
    const path: GridPos[] = [];
    let p = at;
    for (let i = 0; i < 4; i++) {
      let best = p;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const q = { x: p.x + dx, y: p.y + dy };
          if (nav.inBounds(q) && nav.isWalkable(q) && Number.isFinite(nav.stepCost(p, q)) && far(q) > far(best)) best = q;
        }
      }
      if (best === p) break;
      path.push(best);
      p = best;
    }
    return path;
  }

  /** Spirit Guardians circle their caster until its concentration ends. */
  private guardians(id: string, actionId: string): void {
    if (actionId === 'spirit_guardians' || actionId.endsWith('_spirit_guardians')) this.setStatus(id, 'guardians', true);
  }

  /** Pause between two turns, shorter when many monsters act. */
  turnGap(ms: number): number {
    const p = this.pace;
    return (p ? Math.min(ms, Math.max(0, p.cap * 0.15)) : ms) * this.scale();
  }

  private startTurn(): void {
    const p = this.pace;
    if (!p) return;
    const left = Math.max(1, p.turnsLeft);
    p.cap = Math.max(0, ENEMY_ROUND_BUDGET_MS - (Date.now() - p.start)) / left;
    p.turnsLeft = Math.max(0, p.turnsLeft - 1);
  }

  private nameOf = (id: string): string => creatureById(this.ctx.state, id)?.name ?? id;

  /** A damaging recharge action (a breath weapon) was spent or came back: a dragon's throat glow pulses while it is ready. */
  private breathState(e: Extract<GameEvent, { type: 'recharge' }>): void {
    const act = creatureById(this.ctx.state, e.creatureId)?.actions.find((a) => a.id === e.actionId);
    if (act?.damage?.length) this.ctx.deps.renderer.setEntityState(e.creatureId, { breath: e.ready });
  }

  /**
   * A fight rebuilt after a reload (CombatController.resume): the events change the floor the way `play` would (the log,
   * fog and traps spotted on the hero's moves, creatures in a pit, the companion dispersing, who last hit the hero), with
   * no animation, sound or pause. Whatever `play` does to the game state must happen here too, or the replay drifts.
   */
  applySilently(events: readonly GameEvent[]): void {
    const { state } = this.ctx;
    for (const e of events) {
      const line = logLine(e, this.nameOf);
      if (line) this.ctx.say(line);
      switch (e.type) {
        case 'turnStart':
          this.pendingBlink = null;
          this.binds.turnStart();
          state.shownActive = e.creatureId;
          break;
        case 'recharge':
          this.breathState(e);
          break;
        case 'actionUsed':
          if (e.actionId === 'blink' || e.actionId === 'surge_step') this.pendingBlink = e.creatureId;
          this.silent = true;
          this.castBind(e, creatureById(state, e.creatureId)?.actions.find((a) => a.id === e.actionId));
          this.silent = false;
          this.guardians(e.creatureId, e.actionId);
          break;
        case 'feature':
          if (e.id === 'concentrationEnd') this.setStatus(e.creatureId, 'guardians', false);
          break;
        case 'move': {
          if (e.path.length === 0) break;
          if (this.pendingBlink === e.creatureId && e.path.length === 1) {
            // A teleport: the live playback does not reveal from the far cell.
            this.pendingBlink = null;
            break;
          }
          state.fallen.delete(e.creatureId);
          if (e.creatureId === 'player') this.ctx.reveal();
          break;
        }
        case 'hazard':
          state.fallen.add(e.creatureId);
          break;
        case 'hazardFx':
          this.hazardState(e);
          syncHazards(this.ctx);
          break;
        case 'lairFx':
          if (e.fx === 'show' || e.fx === 'clear') this.showLair(e.fx === 'show' ? e.marks ?? [] : []);
          break;
        case 'trap': {
          const trap = state.traps.find((t) => t.id === e.trapId);
          if (trap) showTrap(this.ctx, trap);
          if (e.creatureId === 'player') state.lastHitBy = e.name;
          break;
        }
        case 'damage':
          state.shownHp.set(e.targetId, Math.max(0, e.hpAfter));
          if (e.targetId === 'player' && e.sourceId) state.lastHitBy = this.nameOf(e.sourceId);
          break;
        case 'conditionAdded':
        case 'conditionRemoved':
          this.conditionMark(e);
          break;
        case 'death':
          this.clearStatuses(e.creatureId);
          if (e.creatureId === 'companion' && state.companion) state.companion.dispersed = true;
          state.shownDead.add(e.creatureId);
          break;
        case 'summon':
          this.placeSummon(e);
          break;
        case 'join':
          this.placeJoin(e);
          break;
        case 'escape':
          this.clearStatuses(e.creatureId);
          state.shownDead.add(e.creatureId);
          state.shownHp.set(e.creatureId, 0);
          this.ctx.deps.renderer.setEntityState(e.creatureId, { visible: false, selected: false, targetable: false });
          state.entityVisible.set(e.creatureId, false);
          break;
        case 'dismiss':
          this.clearStatuses(e.creatureId);
          state.shownDead.add(e.creatureId);
          state.shownHp.set(e.creatureId, 0);
          this.ctx.deps.renderer.setEntityState(e.creatureId, { dead: true, visible: false, selected: false, targetable: false });
          state.entityVisible.set(e.creatureId, false);
          break;
        default:
          break;
      }
    }
  }

  /** A creature of the floor joins the fight in progress (an alarm's reinforcements): it steps out at the door. */
  private placeJoin(e: Extract<GameEvent, { type: 'join' }>): void {
    const { state, deps } = this.ctx;
    deps.renderer.placeEntity(e.creatureId, e.at);
    // A banished creature comes back (src/rules/combat.ts, Banishment): it was hidden by an `escape` event.
    state.shownDead.delete(e.creatureId);
    state.shownHp.set(e.creatureId, e.creature.hp);
    setEntityVisible(this.ctx, e.creatureId, isSeen(state, e.at));
  }

  /** A summoned creature joins the fight: it is a creature of the fight in play (not of the floor) with a figure on the board. */
  private placeSummon(e: Extract<GameEvent, { type: 'summon' }>): void {
    const { state, deps } = this.ctx;
    const c = e.creature;
    if (!state.summons.some((s) => s.id === c.id)) state.summons.push(c);
    deps.renderer.spawnEntity(c.id, c.visual, e.at, { faction: c.faction, size: c.size });
    deps.renderer.setEntityState(c.id, { ...lookOf(c), hpFraction: 1, visible: true });
    state.entityVisible.set(c.id, true);
    state.shownHp.set(c.id, c.maxHp);
  }

  async play(events: readonly GameEvent[]): Promise<void> {
    for (let i = 0; i < events.length; i++) {
      const e = events[i] as GameEvent;
      if (i === 0 && this.pendingActor && e.type !== 'turnStart') {
        // The turn that began at the end of the last list: its events are these.
        this.turn = turnSlice(events, 0);
        this.planPending();
      }
      if (e.type === 'turnStart') this.turn = turnSlice(events, i + 1);
      try {
        await this.one(e, events.slice(i + 1, i + 6));
      } catch (err) {
        console.error('Playback failed on event', e, err);
      }
    }
    this.ctx.hud();
  }

  /** Dice, swing/shot and impact sounds for one attack roll, timed against the attack animation. */
  private attackSounds(e: Extract<GameEvent, { type: 'attackRoll' }>, ahead: readonly GameEvent[]): void {
    const audio = this.ctx.deps.audio;
    const attacker = creatureById(this.ctx.state, e.attackerId);
    const def = attacker?.actions.find((a) => a.name === e.actionName);
    const melee = def?.targeting.kind === 'creature' ? def.targeting.melee : true;
    const spell = def !== undefined && isSpellAction(def);
    const name = e.actionName.toLowerCase();
    audio.play('diceRoll');
    const swing = name.includes('bite') ? 'bite' : name.includes('claw') ? 'claw' : melee ? 'swing' : 'bowShot';
    // A spell attack was announced by the cast sound; it has no swing.
    if (!spell) audio.play(swing, { delay: 0.12 });
    if (e.outcome === 'miss' || e.outcome === 'fumble') {
      audio.play('miss', { delay: 0.3 });
      return;
    }
    const dmg = ahead.find((x) => x.type === 'damage' && x.targetId === e.targetId);
    const type: DamageType = dmg && dmg.type === 'damage' ? dmg.damageType : 'slashing';
    // A spell attack lands as its damage type (the damage event plays it); weapons keep their own sounds.
    if (!spell) {
      const impact = !melee ? 'arrowHit' : type === 'bludgeoning' ? 'hitBlunt' : type === 'piercing' ? 'hitPierce' : 'hitBlade';
      audio.play(impact, { delay: 0.3 });
    }
    if (e.outcome === 'crit') audio.play('crit', { delay: 0.35 });
  }

  /**
   * A named feature took effect (the engine's structured `feature` event, which comes right before its log line):
   * float its label over the creature it happened to, and play the matching sound.
   */
  private feature(e: Extract<GameEvent, { type: 'feature' }>, ahead: readonly GameEvent[] = []): void {
    const { state, deps } = this.ctx;
    const audio = deps.audio;
    // HOUSE RULE (flight): the model rises with Take Off and settles on Land or a fall.
    if (e.id === 'takeOff' || e.id === 'land' || e.id === 'fall') deps.renderer.setEntityState(e.creatureId, { aloft: e.id === 'takeOff' });
    if (e.id === 'concentrationEnd') this.setStatus(e.creatureId, 'guardians', false);
    let sound = FEATURE_SOUND[e.id];
    if (e.id === 'slam') {
      // A pushed creature hit fire or spikes: the sound follows the damage that comes next.
      const dmg = ahead.find((x) => x.type === 'damage');
      sound = dmg && dmg.type === 'damage' && dmg.damageType === 'piercing' ? 'hitPierce' : 'fireHit';
    }
    if (e.id === 'legendaryAction' || e.id === 'legendaryResistance') {
      // A legendary creature acting out of turn, or shrugging off a failed save: a distinct beat. A low accent and the
      // name of what it did in the warning colour; the action's own events follow.
      audio.play(e.id === 'legendaryAction' ? 'crit' : 'shield');
      if (creatureById(state, e.creatureId) && isEntityVisible(state, e.creatureId)) deps.renderer.floatText(e.creatureId, e.label, 'crit');
      return;
    }
    if (sound) audio.play(sound);
    // Spell effects that show on the figure. Enlarge: it swells to half again its size and shrinks back when the spell
    // ends. Greater Invisibility: see-through. Mirror Image: the duplicates left. Polymorph: another creature's model.
    if (e.id === 'enlarge') deps.renderer.setEntityState(e.creatureId, { scale: ENLARGE_SCALE });
    if (e.id === 'enlargeEnd') deps.renderer.setEntityState(e.creatureId, { scale: 1 });
    if (e.id === 'unseen') deps.renderer.setEntityState(e.creatureId, { veil: UNSEEN_VEIL });
    if (e.id === 'unseenEnd') deps.renderer.setEntityState(e.creatureId, { veil: 1 });
    // Vanish: the hero fades while every enemy has lost track of it; an enemy that did shows a "?" until it finds the hero again.
    if (e.id === 'hidden') deps.renderer.setEntityState(e.creatureId, { veil: UNSEEN_VEIL });
    if (e.id === 'hiddenEnd') deps.renderer.setEntityState(e.creatureId, { veil: creatureById(state, e.creatureId)?.resources['_unseen'] ? UNSEEN_VEIL : 1 });
    if (e.id === 'lostTrack') deps.renderer.setEntityState(e.creatureId, { lost: true });
    if (e.id === 'found') deps.renderer.setEntityState(e.creatureId, { lost: false });
    if (e.id === 'mirrorImage' && e.amount !== undefined) deps.renderer.setEntityState(e.creatureId, { images: e.amount });
    if (e.id === 'polymorph' || e.id === 'polymorphEnd') {
      const c = creatureById(state, e.creatureId);
      if (c && isEntityVisible(state, e.creatureId)) {
        void this.fx({ kind: 'aura', on: e.creatureId, style: 'teleport' });
        deps.renderer.removeEntity(e.creatureId);
        const shown = e.id === 'polymorph' ? shownVisual(c) : { visual: c.visual, size: c.size };
        deps.renderer.spawnEntity(e.creatureId, shown.visual, c.pos, { faction: c.faction, size: shown.size, ...(e.id === 'polymorph' && c.faction === 'player' && c.resources['_polymorph'] ? { defId: c.resources['_polymorph'].name } : {}) });
        deps.renderer.setEntityState(e.creatureId, { ...lookOf(c), hpFraction: c.maxHp > 0 ? c.hp / c.maxHp : 1 });
      }
    }
    // Conjure Woodland Beings: the spirits swirl round the caster in the hunt colours (green-gold), with the 10-foot ring.
    if (e.id === 'woodlandBeings' && creatureById(state, e.creatureId) && isEntityVisible(state, e.creatureId)) {
      void this.fx({ kind: 'aura', on: e.creatureId, style: 'bless', element: 'hunt' });
      const at = creatureById(state, e.creatureId)?.pos;
      if (at) void this.fx({ kind: 'area', origin: e.creatureId, cells: ringCells(at, 2), element: 'hunt' });
    }
    // Conjure Animals: the spectral pack and its 10-foot ring, where it appears, moves or strikes.
    if ((e.id === 'packAppears' || e.id === 'packMoves' || e.id === 'packEnd') && e.at) {
      void this.fx({ kind: 'area', origin: e.at, cells: ringCells(e.at, 2), element: 'hunt' });
      deps.renderer.floatText(e.at, e.id === 'packEnd' ? e.label : 'Pack', 'info');
      return;
    }
    // Conjure Elemental: the same marker as the pack, in the element's colour, with the element's name ("Fire spirit").
    if ((e.id === 'spiritAppears' || e.id === 'spiritMoves' || e.id === 'spiritEnd') && e.at) {
      const element: EffectElement = /^Air/.test(e.label) ? 'lightning' : /^Water/.test(e.label) ? 'cold' : /^Earth/.test(e.label) ? 'thunder' : 'fire';
      void this.fx({ kind: 'area', origin: e.at, cells: ringCells(e.at, 1), element });
      deps.renderer.floatText(e.at, e.label, 'info');
      return;
    }
    // A buff spell from the registry taking hold: a shimmer on its target.
    const buffFx = e.id.startsWith('buff:') ? spellFxOf(e.id.slice(5)) : undefined;
    if (buffFx) {
      // Runed armor (and the spells that share the buff): its own cast flash, and a lasting marker where it has one.
      const on = e.targetId ?? e.creatureId;
      void this.fx({ kind: 'spell', id: e.id.slice(5), from: on, on, ...(e.detail ? { element: elementOf(e.detail as DamageType) } : {}) });
      if (buffFx.mark) this.setStatus(on, buffFx.mark, true);
    } else if (e.id.startsWith('buff:') || e.id === 'enlarge') void this.fx({ kind: 'aura', on: e.creatureId, style: e.id === 'buff:bless' ? 'bless' : 'buff' });
    // Armor of Agathys answers a melee hit with a cold burst; Death Ward's flash when it saves the wearer.
    if (e.id === 'retaliate' && e.label === 'Armor of Agathys' && e.targetId) void this.fx({ kind: 'spell', id: 'armor_of_agathys_hit', from: e.creatureId, on: e.targetId });
    if (e.id === 'deathWard') void this.fx({ kind: 'spell', id: 'death_ward_save', from: e.creatureId, on: e.creatureId });
    if (e.id === 'shield') void this.fx({ kind: 'aura', on: e.creatureId, style: 'shield' });
    // The save that Burst of Ingenuity adds to belongs to the target; everything else reads best over the creature itself.
    const at = e.id === 'burstOfIngenuity' && e.targetId ? e.targetId : e.creatureId;
    const who = creatureById(state, at);
    if (who && isEntityVisible(state, at)) deps.renderer.floatText(at, e.amount !== undefined && e.id === 'burstOfIngenuity' ? `+${e.amount} ${e.label}` : e.label, 'info');
  }

  /**
   * HOUSE RULE (Downed, not dead): the hero falls and lies on the floor (the dead pose, but it stays on the board), each death save
   * floats its roll, a stable hero says so, and getting up stands the figure again.
   */
  private async downedFeature(e: Extract<GameEvent, { type: 'feature' }>): Promise<void> {
    const { state, deps } = this.ctx;
    const r = deps.renderer;
    const seen = isEntityVisible(state, e.creatureId);
    if (e.id === 'downed') {
      this.lyingDown.add(e.creatureId);
      if (seen) {
        deps.audio.play(e.creatureId === 'player' ? 'deathHero' : 'deathMonster');
        r.floatText(e.creatureId, e.label, 'damage');
        await this.ctx.guard(r.playAnim(e.creatureId, 'death'), this.wait(1100, 0.3));
      }
      r.setEntityState(e.creatureId, { dead: true, selected: false });
    } else if (e.id === 'getUp') {
      this.lyingDown.delete(e.creatureId);
      r.setEntityState(e.creatureId, { dead: false });
      if (seen) {
        deps.audio.play('buff');
        r.floatText(e.creatureId, e.label, 'heal');
      }
    } else if (seen) {
      if (e.id === 'stable') r.floatText(e.creatureId, e.label, 'info');
      else r.floatText(e.creatureId, e.label, e.id === 'deathSavePass' ? 'heal' : 'damage');
      if (e.id !== 'stable') await this.pause(450);
    }
    this.ctx.hud();
  }

  /**
   * The visible part of a spell beyond the cast animation: a volley of darts for Magic Missile, a beam or a bolt for a
   * save-or-damage spell on one creature, a flash across the cells of a cone or burst, a shimmer for a buff.
   */
  private async spellEffect(e: Extract<GameEvent, { type: 'actionUsed' }>, act: import('../core/types').ActionDef): Promise<void> {
    const type = act.damage?.[0]?.type;
    const element = type ? elementOf(type) : act.heal ? 'heal' : 'arcane';
    const t = act.targeting;
    if (act.effects?.includes('magicMissile') && e.targetId) {
      await this.fx({ kind: 'projectile', from: e.creatureId, to: e.targetId, shape: 'dart', element: 'force', hit: true, count: 3 });
    } else if (t.kind === 'point') {
      const cells = this.castCells(e, act);
      const own = areaSpellFx(act.id);
      if (cells.length > 0 && own && e.point) await this.fx({ kind: 'spell', id: own, from: e.creatureId, on: e.point, cells });
      else if (cells.length > 0 && act.damage) await this.fx({ kind: 'area', origin: e.creatureId, cells, element });
      else if (cells.length > 0) void this.fx({ kind: 'area', origin: e.creatureId, cells, element: 'arcane' });
    } else if (t.kind === 'creature' && act.damage && act.attack === undefined && e.targetId) {
      // A save spell or an auto-hit on one creature: the attack roll event never comes, so the effect is here.
      if (/ray|lightning|beam/i.test(act.name)) await this.fx({ kind: 'beam', from: e.creatureId, to: e.targetId, element });
      else await this.fx({ kind: 'projectile', from: e.creatureId, to: e.targetId, shape: 'orb', element, hit: true });
    } else if (!act.damage && !act.heal) {
      void this.fx({ kind: 'aura', on: e.targetId ?? e.creatureId, style: /bless/i.test(act.name) ? 'bless' : 'buff' });
    }
  }

  /** A forced move (shove, push, ice): a short, quick slide along the path. */
  private async slide(id: string, path: GridPos[]): Promise<void> {
    const { state, deps } = this.ctx;
    const end = path[path.length - 1];
    if (!end) return;
    const startVisible = state.entityVisible.get(id) ?? true;
    if (id === 'player' || id === 'companion' || startVisible || isSeen(state, end)) {
      setEntityVisible(this.ctx, id, true);
      deps.audio.play('hitBlunt');
      // Far from the hero: look at it (the camera returns on the next hero turn).
      const hero = state.player.pos;
      if (id !== 'player' && cellDistance(end, hero) > CAMERA_STAY_RANGE) {
        deps.renderer.focusCamera(end);
        this.camAway = true;
      }
      await this.ctx.guard(deps.renderer.moveEntity(id, path), this.wait(350 + path.length * 100, 0.4));
    } else {
      deps.renderer.placeEntity(id, end);
    }
    if (id === 'player') this.ctx.reveal();
  }

  /** Into a pit or lava: the cry, the thud (or hiss), and the creature drops out of sight. */
  /** What a floor-hazard event changes in the picture of the floor (shared by the live playback and the silent replay). */
  private hazardState(e: Extract<GameEvent, { type: 'hazardFx' }>): void {
    const vis = this.ctx.state.hazardVis;
    if (e.fx === 'ventPrime') vis.primed = new Set(e.ids);
    else if (e.fx === 'ventErupt') for (const id of e.ids) vis.primed.delete(id);
    else if (e.fx === 'collapse' || e.fx === 'iceBreak') for (const id of e.ids) vis.gone.add(id);
  }

  /** Vents glowing, erupting, a tile dropping away, ice breaking: the effect plays where the hero can see it. */
  private async hazardFx(e: Extract<GameEvent, { type: 'hazardFx' }>): Promise<void> {
    const { state, deps } = this.ctx;
    const r = deps.renderer;
    const cells = e.cells && e.cells.length > 0 ? e.cells : e.at ? [e.at] : [];
    const seen = cells.some((p) => isSeen(state, p));
    if (e.fx === 'ventPrime') {
      this.hazardState(e);
      syncHazards(this.ctx);
      return;
    }
    // The eruption's own picture first (the glow ends), then the effect.
    {
      if (e.fx === 'ventErupt') this.hazardState(e);
      if (seen && typeof r.hazardEffect === 'function') {
        const vent = e.fx === 'ventErupt' ? this.ventElement(e.ids[0]) : undefined;
        deps.audio.play(e.fx === 'ventErupt' ? (vent === 'cold' ? 'coldHit' : 'fireHit') : e.fx === 'collapse' ? 'thunderHit' : 'coldHit');
        if (e.at && cellDistance(e.at, state.player.pos) > CAMERA_STAY_RANGE) {
          r.focusCamera(e.at);
          this.camAway = true;
        }
        const label = e.fx === 'ventErupt' ? (vent === 'cold' ? 'Frost!' : 'Eruption!') : e.fx === 'collapse' ? 'Collapse!' : 'Crack!';
        if (e.at) r.floatText(e.at, label, 'damage');
        await this.ctx.guard(r.hazardEffect(e.fx, cells, vent ? { element: vent } : {}), 900);
      }
      if (e.fx !== 'ventErupt') this.hazardState(e);
      syncHazards(this.ctx);
    }
  }

  /** The marks of the dragon's lair now on the floor (strikes announced, zones): each one is a hazard marker of its own. */
  private lairShown: string[] = [];

  private showLair(marks: readonly LairMarkView[]): void {
    const { state, deps } = this.ctx;
    const r = deps.renderer;
    for (const id of this.lairShown) r.removeHazard?.(id);
    this.lairShown = [];
    for (const m of marks) {
      if (!isSeen(state, m.cell)) continue;
      const id = `lair_${m.kind}_${m.cell.x}_${m.cell.y}`;
      r.setHazard?.(id, m.cell, { kind: 'mark', markKind: m.kind, element: m.element, primed: m.primed, label: m.label });
      this.lairShown.push(id);
    }
  }

  /** The lair's effects: marks shown, a strike landing (the picture first, then the saves and damage), a tremor. */
  private async lairFx(e: Extract<GameEvent, { type: 'lairFx' }>): Promise<void> {
    const { state, deps } = this.ctx;
    const r = deps.renderer;
    if (e.fx === 'show' || e.fx === 'clear') {
      this.showLair(e.fx === 'show' ? e.marks ?? [] : []);
      // A lair action announced: the warning floats over the marked cells.
      const seenMark = e.fx === 'show' && e.label ? (e.marks ?? []).find((m) => m.primed && isSeen(state, m.cell)) : undefined;
      if (e.fx === 'show' && e.label) this.ctx.barks?.tactic('lairTelegraph');
      if (e.label && seenMark) r.floatText(seenMark.cell, e.label, 'info');
      else if (e.label && e.fx === 'show' && !(e.marks ?? []).some((m) => m.primed)) r.floatText(state.player.pos, e.label, 'info');
      return;
    }
    if (e.fx === 'tremor') {
      r.floatText(state.player.pos, e.primed ? 'The ground trembles…' : 'Tremor!', e.primed ? 'info' : 'damage');
      if (!e.primed) deps.audio.play('thunderHit');
      return;
    }
    const cells = e.cells ?? [];
    const first = cells[0];
    if (!first || !cells.some((p) => isSeen(state, p)) || typeof r.hazardEffect !== 'function') return;
    deps.audio.play(e.element === 'lightning' || e.element === 'thunder' || e.element === 'bludgeoning' ? 'thunderHit' : e.element === 'cold' || e.element === 'acid' || e.element === 'poison' || e.element === 'necrotic' || e.element === 'psychic' ? 'coldHit' : 'fireHit');
    const mid = cells[Math.floor(cells.length / 2)] ?? first;
    r.floatText(mid, e.label ?? (e.element === 'bludgeoning' ? 'Rockfall!' : e.element === 'lightning' ? 'Lightning!' : 'Strike!'), 'damage');
    await this.ctx.guard(r.hazardEffect(cells.length === 1 ? 'collapse' : 'ventErupt', cells, e.element ? { element: e.element } : {}), 900);
  }

  /** A Death Throe: the creature glows its colour for a beat, then bursts; the damage events follow. */
  private async deathBurst(e: Extract<GameEvent, { type: 'deathBurst' }>): Promise<void> {
    const { state, deps } = this.ctx;
    const r = deps.renderer;
    if (!isEntityVisible(state, e.creatureId)) return;
    const colour = THROE_COLOUR[e.element] ?? 0xffc060;
    r.pulseEntity?.(e.creatureId, colour, 0.45);
    r.floatText(e.creatureId, e.label, 'info');
    await this.pause(480);
    if (typeof r.hazardEffect === 'function' && e.cells.some((p) => isSeen(state, p))) {
      deps.audio.play(e.element === 'lightning' ? 'thunderHit' : e.element === 'cold' ? 'coldHit' : e.element === 'fire' ? 'fireHit' : 'coldHit');
      await this.ctx.guard(r.hazardEffect(e.cells.length <= 2 ? 'collapse' : 'ventErupt', e.cells, { element: e.element }), 900);
    }
    this.showThroe(e);
  }

  /** What a Death Throe left on the ground: each cell is a hazard marker (ice: glassy ice; embers, haze, acid: a tinted zone with puffs) until its round is over. */
  private throeShown: { ids: string[]; until: number }[] = [];

  private showThroe(e: Extract<GameEvent, { type: 'deathBurst' }>): void {
    const { state, deps } = this.ctx;
    const r = deps.renderer;
    const l = e.linger;
    if (!l || typeof r.setHazard !== 'function') return;
    const view: HazardView =
      l.kind === 'ice' ? { kind: 'thinIce' } : { kind: 'mark', markKind: 'zone', element: l.kind === 'burning' ? 'fire' : l.kind === 'cloud' ? 'poison' : 'acid' };
    const ids: string[] = [];
    for (const c of l.cells) {
      if (!isSeen(state, c)) continue;
      const id = `throe_${e.creatureId}_${c.x}_${c.y}`;
      r.setHazard(id, c, view);
      ids.push(id);
    }
    if (ids.length > 0) this.throeShown.push({ ids, until: l.until });
  }

  /** Take down the Death Throe ground effects whose last round is over (`Infinity`: all of them). */
  private expireThroe(round: number): void {
    const r = this.ctx.deps.renderer;
    this.throeShown = this.throeShown.filter((t) => {
      if (t.until >= round) return true;
      for (const id of t.ids) r.removeHazard?.(id);
      return false;
    });
  }

  private ventElement(id: string | undefined): 'fire' | 'cold' | undefined {
    const h = id ? this.ctx.state.nav.hazards?.list.find((x) => x.id === id) : undefined;
    return h?.element;
  }

  private async hazard(e: Extract<GameEvent, { type: 'hazard' }>): Promise<void> {
    const { state, deps } = this.ctx;
    const r = deps.renderer;
    const lava = e.hazard === 'lava';
    state.fallen.add(e.creatureId);
    const seen = e.creatureId === 'player' || e.creatureId === 'companion' || isSeen(state, e.at);
    if (seen) {
      r.floatText(e.at, lava ? 'Lava!' : 'Falls!', 'damage');
      deps.audio.play(lava ? 'fireHit' : 'thunderHit');
      if (e.creatureId !== 'player' && cellDistance(e.at, state.player.pos) > CAMERA_STAY_RANGE) {
        r.focusCamera(e.at);
        this.camAway = true;
      }
      const drop = (r as HazardRenderer).dropEntity;
      if (typeof drop === 'function' && (e.hazard === 'fall' || e.hazard === 'lava')) {
        // The renderer tips it over the edge (or sinks it into the slag) and hides it when it is gone.
        await this.ctx.guard(drop.call(r, e.creatureId, e.hazard), 1100);
      } else {
        await this.pause(180);
      }
    }
    r.setEntityState(e.creatureId, { visible: false });
    state.entityVisible.set(e.creatureId, false);
  }

  /** Back out of the drop onto its edge cell: it reappears there, prone. */
  private async climbOut(id: string, to: GridPos): Promise<void> {
    const { state, deps } = this.ctx;
    const seen = id === 'player' || id === 'companion' || isSeen(state, to);
    const rise = (deps.renderer as HazardRenderer).riseEntity;
    state.fallen.delete(id);
    if (seen && typeof rise === 'function') {
      // The renderer places it at the rim and has it climb up.
      state.entityVisible.set(id, true);
      if (id === 'player') this.ctx.reveal();
      deps.audio.play('step');
      await this.ctx.guard(rise.call(deps.renderer, id, to), 900);
      return;
    }
    // No rise effect: a beat below the edge, so the fall reads, then it simply reappears.
    if (seen) await this.pause(450);
    deps.renderer.placeEntity(id, to);
    deps.renderer.setEntityState(id, { visible: seen });
    state.entityVisible.set(id, seen);
    if (seen) deps.audio.play('step');
    if (id === 'player') this.ctx.reveal();
  }

  /** A blink: the creature vanishes, reappears on the far cell, with a flash of light. */
  private async teleport(id: string, to: GridPos): Promise<void> {
    const { state, deps } = this.ctx;
    const r = deps.renderer;
    const seenBefore = isEntityVisible(state, id);
    const seenAfter = id === 'companion' || isSeen(state, to);
    if (seenBefore || seenAfter) {
      deps.audio.play('teleport');
      r.floatText(id, 'Blink!', 'info');
      r.setEntityState(id, { visible: false });
      await this.pause(160);
    }
    r.placeEntity(id, to);
    setEntityVisible(this.ctx, id, seenAfter);
    this.ctx.deps.renderer.setEntityState(id, { visible: seenAfter });
    this.ctx.state.entityVisible.set(id, seenAfter);
    if (seenAfter) await this.pause(160);
  }

  private posOf(id: string): GridPos | undefined {
    return creatureById(this.ctx.state, id)?.pos;
  }

  private async one(e: GameEvent, ahead: readonly GameEvent[]): Promise<void> {
    const { state, deps } = this.ctx;
    const r = deps.renderer;
    const audio = deps.audio;
    const line = logLine(e, this.nameOf);
    if (line) {
      this.ctx.say(line);
      this.ctx.hud();
    }

    switch (e.type) {
      case 'combatStart':
        audio.play('combatStart');
        audio.setCombat(true);
        break;
      case 'combatEnd':
        audio.setCombat(false);
        audio.setMoment(e.winner === 'player' ? 'explore' : 'defeat'); // music hook
        audio.play(e.winner === 'player' ? 'victory' : 'defeat', { delay: 0.3 });
        // Any Hunter's Mark reticle left (the hero fled or fell) goes with the fight, and so do the Death Throe's embers, ice and haze.
        this.marked.clear();
        this.expireThroe(Infinity);
        r.setEntityState(state.player.id, { aloft: false });
        for (const m of state.monsters) r.setEntityState(m.creature.id, { marked: false, lost: false });
        // Armor auras last the fight; so do shackles and veils.
        this.clearStatuses();
        break;
      case 'actionUsed': {
        if (e.actionId === 'dash') audio.play('dash');
        else if (e.actionId.startsWith('drink_')) audio.play('potion');
        if (e.creatureId === 'player' && (e.targetId || e.point)) this.planHeroAction(e, ahead);
        if (this.camMoving && (e.targetId || e.point)) await this.settleCamera();
        const caster = creatureById(state, e.creatureId);
        const act = caster?.actions.find((a) => a.id === e.actionId);
        if (act && isSpellAction(act)) this.ctx.say(`${this.nameOf(e.creatureId)} casts ${e.name}.`);
        this.spellActive = act !== undefined && isSpellAction(act);
        if (e.actionId === 'blink' || e.actionId === 'surge_step') this.pendingBlink = e.creatureId;
        // Rouse: the companion bends over the fallen hero.
        if (e.actionId === 'rouse' && isEntityVisible(state, e.creatureId)) {
          const facing = e.targetId ? this.posOf(e.targetId) : undefined;
          await this.ctx.guard(r.playAnim(e.creatureId, 'cast', facing ? { facing } : undefined), this.wait(700));
        }
        if (act && isSpellAction(act) && isEntityVisible(state, e.creatureId)) {
          audio.play('spellCast');
          const facing = e.point ?? (e.targetId ? this.posOf(e.targetId) : undefined);
          await this.ctx.guard(r.playAnim(e.creatureId, 'cast', facing ? { facing } : undefined), this.wait(1000));
          await this.spellEffect(e, act);
        }
        if ((e.actionId === 'blink' || e.actionId === 'surge_step') && isEntityVisible(state, e.creatureId)) void this.fx({ kind: 'aura', on: e.creatureId, style: 'teleport' });
        // A monster's support spell (Faerie Fire, Bless, Web, Entangle, Hold Person ...): the cast, then the spell's own look on the target or the area.
        const monsterFx = act && caster && caster.faction === 'enemy' && !isSpellAction(act) ? monsterSpellFx(act.id) : undefined;
        if (monsterFx && act && isEntityVisible(state, e.creatureId)) {
          this.ctx.say(`${this.nameOf(e.creatureId)} casts ${e.name}.`);
          audio.play('spellCast');
          const facing = e.point ?? (e.targetId ? this.posOf(e.targetId) : undefined);
          await this.ctx.guard(r.playAnim(e.creatureId, 'cast', facing ? { facing } : undefined), this.wait(1000));
          const cells = this.castCells(e, act);
          const on = e.targetId ?? e.point ?? e.creatureId;
          await this.fx({ kind: 'spell', id: monsterFx, from: e.creatureId, on, ...(cells.length > 0 ? { cells } : {}) });
        }
        this.castBind(e, act);
        this.guardians(e.creatureId, e.actionId);
        break;
      }
      case 'smite': {
        // Divine Smite: golden flash along the arm, a radiant burst and a ring of motes on the target; the damage event follows.
        if (isEntityVisible(state, e.targetId) || isEntityVisible(state, e.creatureId)) {
          audio.play(e.spellId ? 'spellCast' : 'radiantHit');
          if (e.crit) audio.play('crit', { delay: 0.1 });
          // Arrow of Slaying reuses the burst with its own word and a force tint.
          r.floatText(e.targetId, e.label ?? 'Smite!', e.crit ? 'crit' : 'smite');
          if (e.spellId && spellFxOf(e.spellId)) {
            // A runed weapon's spell: its own look (bolt, ray, burst, column, chain ...), with the area it covers.
            const hops: string[] = [];
            if (e.spellId === 'chain_lightning') for (const x of ahead) if (x.type === 'damage' && x.targetId !== e.targetId && !hops.includes(x.targetId)) hops.push(x.targetId);
            await this.fx({ kind: 'spell', id: e.spellId, from: e.creatureId, on: e.targetId, ...(e.cells ? { cells: e.cells } : {}), ...(hops.length > 0 ? { hops } : {}) });
          } else await this.fx({ kind: 'smite', from: e.creatureId, on: e.targetId, big: e.crit || e.label !== undefined, ...(e.element ? { element: e.element } : {}) });
        }
        break;
      }
      case 'mark': {
        // Hunter's Mark: a rune hovers over the quarry while it is marked; each marked hit flashes a tether from the hunter.
        const seen = isEntityVisible(state, e.targetId) || isEntityVisible(state, e.creatureId);
        if (e.state === 'end') {
          this.marked.delete(e.targetId);
          r.setEntityState(e.targetId, { marked: false });
        } else if (e.state === 'hit') {
          if (seen) void this.fx({ kind: 'tether', from: e.creatureId, to: e.targetId });
        } else {
          if (e.state === 'move' && e.fromId) {
            this.marked.delete(e.fromId);
            r.setEntityState(e.fromId, { marked: false });
          }
          this.marked.add(e.targetId);
          r.setEntityState(e.targetId, { marked: true });
          if (seen) {
            audio.play('buff');
            r.floatText(e.targetId, e.state === 'move' ? 'Mark moves' : 'Marked', 'info');
            await this.fx({ kind: 'tether', from: e.state === 'move' && e.fromId ? e.fromId : e.creatureId, to: e.targetId });
          }
        }
        break;
      }
      case 'feature':
        if (e.id === 'bossAction') await this.pause(450);
        // Boss kit: the fight opens, and the companion names the bane the hero holds (or the danger).
        if (e.id === 'bossKit') {
          const k = kitOf(creatureById(this.ctx.state, e.creatureId) ?? { resources: {} });
          if (k) {
            const boss = creatureById(this.ctx.state, e.creatureId);
            if (!k.passive) {
              if (boss && isEntityVisible(this.ctx.state, e.creatureId)) this.ctx.deps.renderer.floatText(e.creatureId, k.name, 'crit');
              this.ctx.say(`${boss?.name ?? 'The boss'}: ${k.name}.`);
            }
            this.ctx.barks?.bossKit(k, 'start', boss?.defId);
          }
        }
        // Enemy tricks (Shield, Counterspell, Misty Step): the companion says what to do about them, in its own voice.
        if (e.id === 'shield' || e.id === 'counterspell' || e.id === 'mistyStep') {
          const who = creatureById(this.ctx.state, e.creatureId);
          if (who && who.faction === 'enemy') this.ctx.barks?.tactic(e.id === 'shield' ? 'foeShield' : e.id === 'counterspell' ? 'foeCounter' : 'foeMistyStep');
        }
        if (e.id === 'downed' || e.id === 'getUp' || e.id === 'deathSavePass' || e.id === 'deathSaveFail' || e.id === 'stable') {
          await this.downedFeature(e);
          break;
        }
        this.feature(e, ahead);
        break;
      case 'hazard':
        await this.hazard(e);
        break;
      case 'hazardFx':
        await this.hazardFx(e);
        break;
      case 'deathBurst':
        await this.deathBurst(e);
        break;
      case 'roundStart':
        this.expireThroe(e.round);
        break;
      case 'recharge':
        this.breathState(e);
        break;
      case 'lairFx':
        await this.lairFx(e);
        break;
      case 'trap': {
        // A trap went off: its marker shows it sprung, and the hit is felt.
        const trap = state.traps.find((t) => t.id === e.trapId);
        if (trap) showTrap(this.ctx, trap);
        if (e.creatureId === 'player') state.lastHitBy = e.name;
        audio.play('debuff');
        r.floatText(e.at, e.name, 'info');
        await this.pause(250);
        break;
      }
      case 'turnStart': {
        this.spellActive = false;
        this.pendingBlink = null;
        this.blows.clear();
        this.pendingActor = null;
        this.binds.turnStart();
        const prev = state.shownActive;
        if (prev && prev !== e.creatureId && state.entityVisible.has(prev)) r.setEntityState(prev, { selected: false });
        state.shownActive = e.creatureId;
        if (e.creatureId === 'player') audio.play('turnStart');
        const c = creatureById(state, e.creatureId);
        if (e.creatureId !== 'player' && this.pace && c && isEntityVisible(state, e.creatureId)) this.startTurn();
        if (c && !c.dead && isEntityVisible(state, e.creatureId)) {
          r.setEntityState(e.creatureId, { selected: true });
          if (e.creatureId === 'player') {
            // The first hero turn of a fight keeps the opening frame (every combatant in view) unless the camera has been sent away.
            if (state.mode === 'combat' && typeof r.returnToHero === 'function') {
              // In a fight the camera does not trail the hero: it comes back only when it was sent away or the hero is off screen.
              if (!this.openingFrame || this.camAway) r.returnToHero();
            } else if (!this.openingFrame || this.camAway) r.followEntity('player');
            this.openingFrame = false;
            this.camAway = false;
          } else if (typeof r.frameAction !== 'function') {
            // A renderer that cannot plan a frame: look at the enemy when it is out of view, as before.
            if (this.offScreen(e.creatureId, c.pos)) {
              r.focusCamera(c.pos);
              this.camAway = true;
            } else if (this.camAway) {
              r.followEntity('player');
              this.camAway = false;
            }
          } else {
            // The turn's own events come next (the engine resolves a turn when it is its turn to play, so they are not known yet,
            // or they follow in this very list): the camera is planned from them, before the first one plays.
            this.pendingActor = e.creatureId;
            if (this.turn.length > 0) this.planPending();
          }
        }
        this.ctx.hud();
        break;
      }
      case 'move': {
        const end = e.path[e.path.length - 1];
        if (!end) break;
        if (this.pendingBlink === e.creatureId && e.path.length === 1) {
          this.pendingBlink = null;
          await this.teleport(e.creatureId, end);
          break;
        }
        if (state.fallen.has(e.creatureId)) {
          await this.climbOut(e.creatureId, end);
          break;
        }
        // A creature that is not the one whose turn it is was pushed (a shove, Thunderwave, ice): a quick slide, not a walk.
        if (e.creatureId !== state.shownActive) {
          await this.slide(e.creatureId, e.path);
          break;
        }
        const startVisible = state.entityVisible.get(e.creatureId) ?? true;
        if (e.creatureId === 'player' || startVisible || isSeen(state, end)) {
          e.path.forEach((c, i) => {
            const water = state.plan.kinds[c.y * state.plan.width + c.x] === CellKind.Water;
            audio.play(water ? 'stepWater' : 'step', { delay: i * 0.13, volume: e.creatureId === 'player' ? 1 : 0.7 });
          });
        }
        if (e.creatureId === 'player' || startVisible || isSeen(state, end)) {
          setEntityVisible(this.ctx, e.creatureId, true);
          if (e.creatureId === 'player') this.frameHeroMove(e.path);
          await this.ctx.guard(r.moveEntity(e.creatureId, e.path), this.wait(600 + e.path.length * 250));
          this.settleOnAction(e.creatureId, end);
        } else {
          r.placeEntity(e.creatureId, end);
        }
        if (e.creatureId === 'player') this.ctx.reveal();
        else setEntityVisible(this.ctx, e.creatureId, e.creatureId === 'companion' || isSeen(state, end));
        break;
      }
      case 'attackRoll': {
        if (this.camMoving) await this.settleCamera();
        {
          const hitNow = e.outcome === 'hit' || e.outcome === 'crit';
          const dmgNow = ahead.find((x): x is Extract<GameEvent, { type: 'damage' }> => x.type === 'damage' && x.targetId === e.targetId);
          this.blows.add(`${e.attackerId}>${e.targetId}`);
          this.toastBlow(e.attackerId, e.targetId, (who, target) => (hitNow ? `${who} ${e.outcome === 'crit' ? 'crits' : 'hits'} ${target}${dmgNow ? ` for ${dmgNow.amount}` : ''}` : `${who} misses ${target}`));
        }
        const target = this.posOf(e.targetId);
        const visible = isEntityVisible(state, e.attackerId) || isEntityVisible(state, e.targetId);
        if (visible) this.attackSounds(e, ahead);
        const atkDef = creatureById(state, e.attackerId)?.actions.find((a) => a.name === e.actionName);
        // A spell attack already played the cast animation.
        const spellAttack = atkDef !== undefined && isSpellAction(atkDef);
        const rangedWeapon = !spellAttack && atkDef?.targeting.kind === 'creature' && !atkDef.targeting.melee;
        if (visible && !spellAttack) {
          const p = r.playAnim(e.attackerId, rangedWeapon ? 'shoot' : 'attack', target ? { facing: target } : undefined);
          await this.ctx.guard(p, this.wait(1500));
        }
        const hit = e.outcome === 'hit' || e.outcome === 'crit';
        const dmg = ahead.find((x): x is Extract<GameEvent, { type: 'damage' }> => x.type === 'damage' && x.targetId === e.targetId);
        const element = spellAttack ? elementOf(dmg?.damageType) : 'physical';
        if (visible) {
          // The travelling part: an arrow, a bolt of magic or a ray, awaited so the blow lands on the beat.
          if (rangedWeapon) {
            // A miss that was within 2 of the armour glances off it (a natural 1 simply misses).
            const glance = !hit && e.d20 > 1 && e.targetAc - e.total > 0 && e.targetAc - e.total <= 2;
            const kills = hit && dmg !== undefined && dmg.hpAfter <= 0;
            const look = shotLook({ name: e.actionName, ...(atkDef?.effects ? { effects: atkDef.effects } : {}), ...(atkDef?.damage?.[0] ? { damageType: atkDef.damage[0].type } : {}) }, creatureById(state, e.attackerId)?.defId ?? '', e.d20);
            // Hunter's Mark: the hero's arrow at its marked quarry carries a green glint.
            const markedShot = e.attackerId === 'player' && this.marked.has(e.targetId);
            await this.fx({ kind: 'projectile', from: e.attackerId, to: e.targetId, shape: look.shape, element: look.element, ...(look.count > 1 ? { count: look.count } : {}), ...(look.trail ? { trail: look.trail } : {}), ...(look.plus ? { plus: look.plus } : {}), ...(markedShot ? { marked: true } : {}), hit, ...(e.outcome === 'crit' ? { crit: true } : {}), ...(glance ? { glance: true } : {}), ...(kills ? { kills: true } : {}) });
          } else if (spellAttack) {
            if (/ray|lightning|beam/i.test(e.actionName)) await this.fx({ kind: 'beam', from: e.attackerId, to: e.targetId, element });
            else await this.fx({ kind: 'projectile', from: e.attackerId, to: e.targetId, shape: 'orb', element, hit });
          }
        }
        if (hit) {
          if (visible) {
            const maxHp = creatureById(state, e.targetId)?.maxHp ?? 0;
            let strength = dmg && maxHp > 0 ? Math.min(1, Math.max(0.15, dmg.amount / maxHp)) : 0.3;
            if (e.outcome === 'crit' || creatureById(state, e.attackerId)?.resources['_boss'] !== undefined) strength = Math.max(strength, 0.9);
            await this.fx({ kind: 'impact', on: e.targetId, from: e.attackerId, strength, element });
            void r.playAnim(e.targetId, 'hit');
          }
        } else if (isEntityVisible(state, e.targetId)) {
          // A miss: the target gets out of the way (or takes it on the shield).
          const shielded = e.targetId === 'player' && state.pc.equipped.offHand !== undefined && getItem(state.pc.equipped.offHand)?.kind === 'shield';
          void r.playAnim(e.targetId, shielded ? 'block' : 'dodge');
          r.floatText(e.targetId, 'Miss', 'miss');
        }
        break;
      }
      case 'saveRoll':
        if (e.success && isEntityVisible(state, e.creatureId)) r.floatText(e.creatureId, 'Saved', 'info');
        break;
      case 'damage': {
        const c = creatureById(state, e.targetId);
        // A spell or a trap rider has no attack roll: its blow is toasted here when it happened out of view.
        if (e.sourceId && e.sourceId !== e.targetId && !this.blows.has(`${e.sourceId}>${e.targetId}`)) {
          this.blows.add(`${e.sourceId}>${e.targetId}`);
          this.toastBlow(e.sourceId, e.targetId, (who, target) => `${who} hits ${target} for ${e.amount}`);
        }
        if (isEntityVisible(state, e.targetId)) {
          // A spell lands as its damage type (fire, cold...); the hero still hears that it hurt.
          const magic = this.spellActive ? SPELL_HIT[e.damageType] : undefined;
          if (magic) audio.play(magic, { delay: 0.3 });
          if (!magic || e.targetId === 'player') audio.play(e.targetId === 'player' ? 'hurtHero' : 'hurtMonster', { delay: magic ? 0.4 : 0.3 });
        }
        state.shownHp.set(e.targetId, Math.max(0, e.hpAfter));
        if (e.targetId === 'player' && e.sourceId) state.lastHitBy = this.nameOf(e.sourceId);
        if (c && isEntityVisible(state, e.targetId)) {
          const text = e.modifier === 'immune' ? 'Immune' : String(e.amount);
          r.floatText(e.targetId, text, e.crit ? 'crit' : 'damage');
          r.setEntityState(e.targetId, { hpFraction: c.maxHp > 0 ? Math.max(0, e.hpAfter) / c.maxHp : 0 });
        }
        // Boss kit: its trick comes in when it is Bloodied; the companion says so again.
        if (c && c.faction === 'enemy' && e.hpAfter > 0 && e.hpAfter * 2 <= c.maxHp) {
          const k = kitOf(c);
          if (k && k.trigger !== 'start') this.ctx.barks?.bossKit(k, 'bloodied', c.defId);
        }
        if (e.targetId === 'companion') this.ctx.barks?.companionHurt(e.hpAfter, c?.maxHp ?? 0);
        else if (e.targetId === 'player') this.ctx.barks?.heroHurt(e.hpAfter, c?.maxHp ?? 0);
        this.ctx.hud();
        break;
      }
      case 'heal': {
        const c = creatureById(state, e.targetId);
        state.shownHp.set(e.targetId, e.hpAfter);
        if (isEntityVisible(state, e.targetId)) audio.play(this.spellActive ? 'healSpell' : 'heal', { delay: 0.1 });
        if (c && isEntityVisible(state, e.targetId)) {
          void this.fx({ kind: 'aura', on: e.targetId, style: 'heal' });
          r.floatText(e.targetId, `+${e.amount}`, 'heal');
          r.setEntityState(e.targetId, { hpFraction: c.maxHp > 0 ? e.hpAfter / c.maxHp : 1 });
        }
        this.ctx.hud();
        break;
      }
      case 'conditionAdded':
        this.conditionMark(e);
        if (isEntityVisible(state, e.creatureId)) {
          r.floatText(e.creatureId, capitalize(e.condition), 'info');
          if (!QUIET_CONDITIONS.has(e.condition)) {
            audio.play('debuff');
            void this.fx({ kind: 'aura', on: e.creatureId, style: 'debuff' });
          }
        }
        this.ctx.hud();
        break;
      case 'conditionRemoved':
        this.conditionMark(e);
        if (!QUIET_CONDITIONS.has(e.condition) && isEntityVisible(state, e.creatureId)) {
          r.floatText(e.creatureId, `Not ${e.condition}`, 'info');
        }
        this.ctx.hud();
        break;
      case 'death': {
        this.clearStatuses(e.creatureId);
        if (e.creatureId === 'companion' && state.companion) {
          // At 0 HP the companion disperses: it fades from the board and stays away until the next long rest.
          const rt = state.companion;
          rt.dispersed = true;
          state.shownDead.add('companion');
          state.shownHp.set('companion', 0);
          audio.play('companionDown');
          r.floatText('companion', 'Dispersed', 'info');
          this.ctx.barks?.learn('teachDisperse');
          this.ctx.barks?.say('dispersed');
          void this.fx({ kind: 'aura', on: 'companion', style: 'teleport' });
          r.setEntityState('companion', { selected: false, targetable: false, veil: 0.1 });
          await this.ctx.deps.delay(this.wait(700, 0.3));
          r.setEntityState('companion', { dead: true, visible: false });
          state.entityVisible.set('companion', false);
          this.ctx.hud();
          break;
        }
        state.shownDead.add(e.creatureId);
        state.shownHp.set(e.creatureId, 0);
        if (state.monsters.some((m) => m.boss && m.creature.id === e.creatureId)) this.ctx.barks?.say('bossDown');
        if (state.fallen.has(e.creatureId)) {
          // It went into the pit or the lava and is not coming back: no corpse on the floor.
          r.setEntityState(e.creatureId, { dead: true, visible: false, selected: false });
          state.entityVisible.set(e.creatureId, false);
          audio.play(e.creatureId === 'player' ? 'deathHero' : e.creatureId === 'companion' ? 'companionDown' : 'deathMonster', { delay: 0.2 });
        } else if (this.lyingDown.delete(e.creatureId)) {
          // Already on the floor (it was down): no second fall.
          r.setEntityState(e.creatureId, { dead: true, selected: false });
          audio.play(e.creatureId === 'player' ? 'deathHero' : 'deathMonster');
        } else if (isEntityVisible(state, e.creatureId)) {
          audio.play(e.creatureId === 'player' ? 'deathHero' : e.creatureId === 'companion' ? 'companionDown' : 'deathMonster');
          await this.ctx.guard(r.playAnim(e.creatureId, 'death'), this.wait(1500, 0.3));
          r.setEntityState(e.creatureId, { dead: true, selected: false });
        } else {
          r.setEntityState(e.creatureId, { dead: true });
        }
        // What the body leaves on the floor (blood, ichor, slime; nothing for the undead, constructs and elementals).
        if (!state.fallen.has(e.creatureId)) {
          const mon = state.monsters.find((m) => m.creature.id === e.creatureId);
          const decal = mon ? deathDecalFor(mon.def?.type) : null;
          if (mon && decal) r.addDecal?.(decal, mon.creature.pos);
        }
        this.ctx.hud();
        break;
      }
      case 'join': {
        this.placeJoin(e);
        if (isEntityVisible(state, e.creatureId)) {
          audio.play('spellCast');
          void this.fx({ kind: 'aura', on: e.creatureId, style: 'teleport' });
          await deps.delay(this.wait(350, 0.3));
        }
        this.ctx.hud();
        break;
      }
      case 'object': {
        // An attackable object (src/core/objects.ts): the hatching clock, what came out, a boss's anchors.
        const at = e.at;
        if (e.fx === 'broken') {
          // The object is gone: a sound, its name over the spot, and what it leaves on the floor (a bursting one adds its own scorch and cloud).
          if (isSeen(state, at)) {
            audio.play(e.cls === 'anchor' ? 'thunderHit' : 'hitBlunt');
            if (e.cls !== 'volatile') r.floatText(at, e.cls === 'hidden' ? 'Smashed!' : 'Broken!', 'damage');
          }
          const decal = OBJECT_DEBRIS[e.kind];
          if (decal) r.addDecal?.(decal, at);
        } else if (e.fx === 'tick') r.floatText(at, e.text === '1' ? 'Hatches next round!' : `Hatches in ${e.text}`, 'info');
        else if (e.fx === 'hatch' || e.fx === 'release') {
          r.floatText(at, e.fx === 'hatch' ? 'Hatched!' : 'Something was inside!', 'damage');
          audio.play('spellCast');
          if (e.cls === 'hidden') this.ctx.barks?.objectEvent('surprise');
        } else if (e.fx === 'anchorBroken') {
          r.floatText(at, `${e.left} left`, 'info');
          this.ctx.barks?.objectEvent('anchorBroken');
        } else if (e.fx === 'unanchored') {
          r.floatText(at, 'Unanchored!', 'info');
          this.ctx.barks?.objectEvent('unanchored');
        }
        this.ctx.hud();
        break;
      }
      case 'objective': {
        // The objective's clock (src/rules/objectives.ts): a banner and the companion's word as it opens, a float over the place as it moves on.
        if (e.fx === 'start') {
          deps.ui.banner(e.text);
          this.ctx.barks?.objective(e.kind);
        } else if (e.fx !== 'done' && e.fx !== 'ended' && e.text) {
          r.floatText(e.at ?? state.player.pos, e.text, e.fx === 'tick' ? 'info' : 'damage');
        }
        this.ctx.hud();
        break;
      }
      case 'summon': {
        // A short appear effect where it arrives, and its name over it.
        this.placeSummon(e);
        audio.play('spellCast');
        void this.fx({ kind: 'aura', on: e.creatureId, style: 'teleport' });
        r.floatText(e.creatureId, e.creature.name, 'info');
        await deps.delay(this.wait(500, 0.3));
        this.ctx.hud();
        break;
      }
      case 'escape': {
        if (e.kind === 'flee' || e.kind === 'crumble') {
          await this.playRout(e.creatureId, e.kind, e.at);
          break;
        }
        // Out of the fight alive: the same vanish, no body. The creature stays on the floor (it is set down elsewhere when the fight ends).
        this.clearStatuses(e.creatureId);
        state.shownDead.add(e.creatureId);
        state.shownHp.set(e.creatureId, 0);
        if (isEntityVisible(state, e.creatureId)) {
          void this.fx({ kind: 'aura', on: e.creatureId, style: 'teleport' });
          r.floatText(e.creatureId, e.kind === 'mist' ? 'Mist!' : e.kind === 'banish' ? 'Banished!' : 'Gone!', 'info');
          await deps.delay(this.wait(500, 0.3));
        }
        r.setEntityState(e.creatureId, { visible: false, selected: false, targetable: false });
        state.entityVisible.set(e.creatureId, false);
        if (e.kind !== 'banish') this.ctx.barks?.escape(e.kind === 'mist' ? 'vampireMist' : 'keyholderFlees');
        this.ctx.hud();
        break;
      }
      case 'dismiss': {
        // The vanish effect: no body, no decal.
        this.clearStatuses(e.creatureId);
        state.shownDead.add(e.creatureId);
        state.shownHp.set(e.creatureId, 0);
        if (isEntityVisible(state, e.creatureId) && e.reason !== 'broken' && e.reason !== 'hatched') {
          void this.fx({ kind: 'aura', on: e.creatureId, style: 'teleport' });
          await deps.delay(this.wait(400, 0.3));
        }
        r.setEntityState(e.creatureId, { dead: true, visible: false, selected: false, targetable: false });
        state.entityVisible.set(e.creatureId, false);
        this.ctx.hud();
        break;
      }
      default:
        break;
    }
  }
}

/** The cells within `r` (Chebyshev) of a cell: the square 10-foot ring of an emanation. */
function ringCells(at: GridPos, r: number): GridPos[] {
  const out: GridPos[] = [];
  for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) out.push({ x: at.x + dx, y: at.y + dy });
  return out;
}
