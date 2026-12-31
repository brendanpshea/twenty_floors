import { hasFlag, flagPool } from '../rules/util';
import { Rng, floorSeed } from '../core/rng';
import { floorEpitaph } from '../data/monsterLore';
import { isSummon } from '../rules/summon';
import { actionFor, isMoveAction, screenToGrid } from '../input/keymap';
import type { KeyAction, KeyLike } from '../input/keymap';
import { inputText } from '../input/device';
import { Stepper } from '../input/stepper';
import { THEMES } from '../core/themes';
import { SHORT_RESTS_PER_LONG_REST } from '../core/types';
import { selectThreatMarks } from '../ui/offscreenMarks';
import type { AnimationSpeed, CompanionDef, CompanionStance, CompanionState, Creature, GearIntent, GearModel, GridPos, HelpMode, HudModel, PickResult, PlayerCharacter, PlayerSkill, Renderer3D, RiderPolicy, ThreatMark, UiIntent } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { getBuff } from '../data/buffs';
import { formDef } from '../data/shapeForms';
import { createNavGrid, dressEncounters, dressObjectives, generateFloor } from '../gen';
import { planObjectives } from '../rules/objectives';
import { applyEscapeBits, escapeBits, planKeyholder, planVampire } from './escape';
import { applyParleyBits, parleyBits } from './parley';
import { planParleyCarrier } from '../rules/parley';
import { SCOUT, addTimedEffect, bondHeroLevel, companionFeats, createCompanion, heroStealthProfile, scoutExtra, scoutLine, buildEncounters, enterFloor, getItem, syncCompanion, syncFromCreature, toCreature, withRiderPolicy } from '../rules';
import { CombatController } from './combatController';
import type { FloorOutcome, GameDeps, RunState } from './deps';
import { AGGRO_RANGE, Explore } from './explore';
import { applyGearIntent, gearModel } from './gear';
import type { GearResult, PackIntent } from './gear';
import { cellDistance, revealAround, revealFrom } from './fog';
import { SHOVE_PUSH_ID, pushPreview } from '../rules';
import type { FloorState, SessionCtx } from './floorState';
import { makeObjects } from './objects';
import { LEFT_FLAG } from './cage';
import { applyCageBits, cageBits } from '../rules/cage';
import { OBJECT_DEBRIS } from '../core/objects';
import { syncObjectMarks } from './objectMarks';
import { creatureById, lookOf, shownVisual, isSeen, livingMonsters, monsterDef, setEntityVisible } from './floorState';
import { CAST_PREFIX, PRAYER_ID, buildHudModel } from './hudModel';
import { makeCompanionRuntime, rebuildCompanion } from './party';
import { Playback } from './playback';
import { floorTheme } from './runPlan';
import { floorMapModel } from './floorMap';
import { newSkill } from '../puzzles';
import { HintDirector } from './hints';
import { heroLook, heroVisual } from './heroLook';
import { LowHpWatch } from './lowHp';
import { BarkDirector } from './barks';
import { companionLook, companionScoutExtra } from './companionSenses';
import { Prefs } from './prefs';
import { ensureQuality } from './quality';
import { savePuzzleProfile, validCharacter, writeSave } from './save';
import { KEY_CHEST_ID, VAULT_CHEST_ID, applyLockBits, lockBits, makeLock, pickCarrier, settleKey, showCarrier, showGate } from './lock';
import { NPC_ENTITY, applyNpcBits, noticeNpc, npcBits, settleQuest, showNpc } from './npc';
import { planNpc } from './npcPlan';
import { noticeTalkers } from './disguiseTalk';
import { OPEN_FLAG, markOpenGroup } from '../rules/talk';
import { SHRINE_ENTITY, applyShrineBits, noticeShrine, planShrine, showShrine, shrineBits } from './shrine';
import { applyCacheBits, cacheBits, lookForCaches, makeBody, makeCaches, showCache, showCaches } from './search';
import { detectTraps, makeTraps, showTrap, trapEffects, trapRngFor } from './traps';
import { lairSpec, lairTitle } from '../core/lair';
import { detectHazards, newHazardVisuals, seedHazardVisuals, syncHazards } from './hazards';
import { RESUME_VERSION, applyCreatureDiff, applyTrapBits, creatureDiff, decodeSeen, encodeSeen, isEmptyDiff, planHash, trapBits, writeResume } from './resume';
import type { FightRecord, FloorBase, FloorSnapshot } from './resume';
import { ChestLook } from './lookAt';
import type { MonsterState } from './floorState';

/** Log lines a snapshot keeps. */
const RESUME_LOG_LINES = 30;
/** At most one snapshot write per this many ms after ordinary events (hiding the page always writes). */
export const RESUME_THROTTLE_MS = 2000;

/** A fight in a snapshot could not be replayed: the floor is entered again with the fight starting over (or lost). */
class FightReplayFailed extends Error {
  constructor() {
    super('The fight could not be replayed');
  }
}

/** The companion creature as freshly built from its state (what the snapshot stores its changes against). */
function freshCompanion(def: CompanionDef, cs: CompanionState, pc: PlayerCharacter, pos: GridPos): Creature {
  return createCompanion(def, bondHeroLevel(pc), cs, { ...pos }, companionFeats(pc).battleBond);
}

/**
 * One visit to one floor: generates it, populates it, routes input to
 * exploration or combat, and resolves `outcome` when the floor is cleared, the
 * hero dies, or the run is abandoned.
 */
export class FloorSession {
  readonly outcome: Promise<FloorOutcome>;
  private resolveOutcome!: (o: FloorOutcome) => void;
  state!: FloorState;
  explore!: Explore;
  combat!: CombatController;
  playback!: Playback;
  /** The character as it entered the floor (what the save holds). */
  entryCharacter!: PlayerCharacter;
  entered = false;
  private menuOpen = false;
  private disposed = false;
  private promptToken = 0;
  private ctx!: SessionCtx;
  private lastMask = new Uint8Array(0);
  readonly prefs: Prefs;
  readonly hints: HintDirector;
  /** One-time low-HP prompts for the hero and the companion. */
  private readonly lowHp: LowHpWatch;
  /** Held movement keys: one step per press, repeating while held. */
  readonly stepper = new Stepper((right, up) => this.stepScreen(right, up));
  /** The floor was picked up from a mid-floor snapshot (src/game/resume.ts), not entered fresh. */
  resumed = false;
  /** Why a snapshot could not be used (shown as a short prompt), when it could not. */
  resumeNote: string | null = null;
  /** Size in characters of the last snapshot written. */
  lastResumeSize = 0;
  private lastResumeWrite = Number.NEGATIVE_INFINITY;
  private resumePending = false;
  /** The floor as the fight in progress began (a snapshot during a fight is this plus the fight's commands). */
  private fightBase: FloorBase | null = null;
  /** The monsters and the traps as generated, and the hash of the generated floor. */
  private pristine: Creature[] = [];
  private pristineTraps: string[] = [];
  private planHash = '';
  private readonly spawned = new Set<string>();
  private pendingRestUsed: number[] = [];

  constructor(
    private readonly deps: GameDeps,
    private readonly run: RunState,
    private readonly attempt: number,
    /** A mid-floor snapshot to pick the floor up from (a reload), if any. */
    private readonly resume: FloorSnapshot | null = null,
  ) {
    this.outcome = new Promise<FloorOutcome>((resolve) => {
      this.resolveOutcome = resolve;
    });
    this.prefs = new Prefs(deps.storage);
    this.hints = new HintDirector(deps.ui, this.prefs, () => this.state?.help ?? 'standard', () => (deps.now ? deps.now() : Date.now()));
    this.lowHp = new LowHpWatch({
      prompt: (text, ttl) => this.setPrompt(text, ttl),
      float: (at, text) => {
        if (this.state.entityVisible.get(at) !== false) this.deps.renderer.floatText(at, text, 'info');
      },
      // A soft falling tone, after the blow's own sound.
      warnSound: () => this.deps.audio.play('debuff', { volume: 0.55, pitch: 0.8, delay: 0.35 }),
      say: (text) => this.ctx.say(text),
    });
  }

  /** The help level for this run: the run's own, else the dev option, else the device default. A bot plays without help. */
  private helpLevel(): HelpMode {
    if (this.deps.options.autoplay) return 'standard';
    return this.run.help ?? this.deps.options.help ?? this.prefs.help() ?? 'standard';
  }

  // -------------------------------------------------------------- entering

  /**
   * Enter the floor: fresh, or, with a mid-floor snapshot (src/game/resume.ts), where the snapshot left it. A snapshot
   * that does not fit (another floor, damaged) is dropped and the floor starts from its entry, with a short note. A fight
   * that cannot be replayed starts over from its beginning, unless the hero was already down in it: then it is lost.
   */
  async enter(): Promise<void> {
    const snap = this.resume;
    if (snap) {
      for (const fightFallback of [false, true]) {
        try {
          await this.enterWith(snap);
          this.entryDone(snap, fightFallback);
          this.resumed = true;
          return;
        } catch (err) {
          this.clearEntered();
          if (fightFallback || !(err instanceof FightReplayFailed)) {
            console.warn('Could not resume the floor', err);
            break;
          }
        }
      }
      this.resumeNote = 'Could not resume: the floor starts over.';
    }
    await this.enterWith(null);
    this.entryDone(null, false);
    if (this.resumeNote) this.setPrompt(this.resumeNote, 5000);
  }

  /** The floor is in play: the HUD, and a resumed fight picks up (or starts over). */
  private entryDone(snap: FloorSnapshot | null, fightFallback: boolean): void {
    this.entered = true;
    this.ctx.hud();
    if (snap?.fight) this.resumeFight(snap.fight, fightFallback);
    else if (snap) this.setPrompt('Resumed.', 3000);
    else {
      this.devForm();
      if (this.deps.options.fightAt !== undefined) this.safe(this.devFightAtRange(this.deps.options.fightAt));
    }
  }

  /** Dev (?form=<spell id>): the hero already wears a Shapechange form, with its temporary hit points (for screenshots). */
  private devForm(): void {
    const buff = this.deps.options.form ? getBuff(this.deps.options.form) : undefined;
    const form = buff?.passives.find((p) => p.type === 'polymorph');
    if (!buff || !form || form.type !== 'polymorph') return;
    const pc = addTimedEffect(this.state.pc, { id: buff.id, name: buff.name, passives: buff.passives, fightsLeft: buff.fights });
    pc.resources['_tempHp'] = { name: 'Temporary HP', current: formDef(form.monsterId)?.hp ?? 0, max: 0, refresh: 'longRest' };
    this.state.pc = pc;
    this.ctx.rebuildPlayer();
  }

  /** Dev (?fightat=N): bring a monster to about N cells (by path) from the hero, in view of nothing in particular, and start the fight. */
  private async devFightAtRange(range: number): Promise<void> {
    const state = this.state;
    const m = state.monsters.find((q) => q.boss && !q.creature.dead) ?? livingMonsters(state)[0];
    if (!m) return;
    const from = state.player.pos;
    const seen = new Map<string, number>([[`${from.x},${from.y}`, 0]]);
    const queue: GridPos[] = [from];
    let best: GridPos | null = null;
    let bestGap = Infinity;
    for (let i = 0; i < queue.length; i++) {
      const p = queue[i]!;
      const d = seen.get(`${p.x},${p.y}`)!;
      const gap = Math.abs(d - range);
      if (d >= 2 && gap < bestGap && state.nav.hazardAt(p) === 'none' && !(state.companion && cellDistance(p, state.companion.creature.pos) < 1)) {
        best = p;
        bestGap = gap;
      }
      if (d >= range) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const n = { x: p.x + dx, y: p.y + dy };
        const k = `${n.x},${n.y}`;
        if (seen.has(k) || !state.nav.inBounds(n) || !state.nav.isWalkable(n)) continue;
        seen.set(k, d + 1);
        queue.push(n);
      }
    }
    if (!best) return;
    m.creature.pos = { ...best };
    this.deps.renderer.placeEntity(m.creature.id, best);
    setEntityVisible(this.ctx, m.creature.id, true);
    await this.combat.begin([m]);
  }

  /** The walkable cells of the room `at` is in (none in a corridor). */
  private roomCells(at: GridPos): GridPos[] {
    const { plan } = this.state;
    const id = plan.roomIds[at.y * plan.width + at.x] ?? -1;
    const out: GridPos[] = [];
    if (id < 0) return out;
    for (let i = 0; i < plan.roomIds.length; i++) {
      const c = { x: i % plan.width, y: Math.floor(i / plan.width) };
      if (plan.roomIds[i] === id && this.state.nav.isWalkable(c)) out.push(c);
    }
    return out;
  }

  private async enterWith(snap: FloorSnapshot | null): Promise<void> {
    const { deps, run } = this;
    const { renderer, ui } = deps;
    const depth = run.depth;
    const theme = floorTheme(run.runSeed, depth, deps.options, run.route);
    let themeName = THEMES[theme].name;
    ui.setLoading(`Floor ${depth}: ${themeName}`);
    if (snap && (snap.runSeed !== run.runSeed || snap.depth !== depth || !Number.isInteger(snap.attempt) || snap.attempt < 1)) throw new Error('The snapshot is of another floor');

    const seed = floorSeed(run.runSeed, depth);
    const plan = generateFloor({ seed, depth, theme });
    // The final floor shows the dragon the run rolled: "The Red Dragon's Lair".
    if (plan.lair) themeName = lairTitle(plan.lair.colour);
    const nav = createNavGrid(plan);
    const floorRng = new Rng(seed);
    const placed = buildEncounters(plan, MONSTERS, floorRng.fork('encounters'));
    // Parley (src/rules/parley.ts): on a parley floor the key-carrier is a talker (the strongest foe of the key's room, swapped for one if need be).
    const parleyCarrier = planParleyCarrier(plan, placed, MONSTERS);
    // Dress rooms after their monsters (webs, slime, scorch, gnawed bones); flat props only, so nothing else changes.
    dressEncounters(plan, placed.map((p) => ({ roomId: p.roomId, def: monsterDef(p.creature.defId), pos: p.creature.pos })));
    // Fight objectives (src/rules/objectives.ts): fixed by the floor's seed; their places get a mark on the floor.
    const objectives = planObjectives(plan, placed, (c) => monsterDef(c.defId), nav, floorRng.fork('objectives'));
    dressObjectives(plan, [...objectives.values()].filter((o) => o.kind === 'ritual' || !o.lookouts).map((o) => ({ kind: o.kind, cell: o.kind === 'ritual' ? o.focus : o.gong })));
    // The vampire boss's coffin (src/rules/escape.ts): fixed by the seed, drawn on the floor.
    const escape = planVampire(plan, nav, placed, floorRng.fork('escape'));
    const pc = enterFloor(run.pc);
    this.entryCharacter = pc;
    // The monsters as generated: what the snapshot stores each one's changes against.
    this.pristine = placed.map((p) => JSON.parse(JSON.stringify(p.creature)) as Creature);
    let livePc = pc;
    if (snap) {
      if (!validCharacter(snap.base.pc)) throw new Error('The snapshot hero is damaged');
      livePc = JSON.parse(JSON.stringify(snap.base.pc)) as PlayerCharacter;
    }

    const player = this.makePlayer(livePc, plan.entrance);
    this.state = {
      runSeed: run.runSeed,
      depth,
      themeName,
      plan,
      nav,
      floorRng,
      pc: livePc,
      player,
      companion: null,
      help: this.helpLevel(),
      puzzleKinds: [],
      speed: this.deps.options.speed ?? this.prefs.speed(),
      noticed: new Set<string>(),
      objectives,
      escape,
      parley: parleyCarrier ? { carrierId: parleyCarrier, phase: 'open', surprise: false } : null,
      objects: makeObjects(plan, placed.find((p) => p.creature.resources['_boss'] !== undefined)?.creature.defId),
      monsters: placed.map((p) => ({
        creature: p.creature,
        roomId: p.roomId,
        def: monsterDef(p.creature.defId),
        // The floor's boss carries the engine's hidden _boss flag; elite boss-role monsters in ordinary rooms do not count.
        boss: p.creature.resources['_boss'] !== undefined,
      })),
      chests: [
        ...plan.spawns.filter((s) => s.role === 'chest').map((s, i) => ({ id: `chest_${i}`, pos: { ...s.pos }, opened: false })),
        // The vault chest of the locked side room, if the floor has one (src/game/lock.ts).
        ...(plan.lock?.chest ? [{ id: VAULT_CHEST_ID, pos: { ...plan.lock.chest }, opened: false, vault: true }] : []),
      ],
      lock: makeLock(plan),
      caches: makeCaches(plan, theme),
      restSites: [],
      traps: makeTraps(plan, floorRng, this.attempt, theme),
      trapRng: trapRngFor(floorRng, this.attempt),
      restSpotted: false,
      restHintShown: false,
      seen: new Uint8Array(plan.width * plan.height),
      revealAll: deps.options.reveal === true,
      shortRestsLeft: SHORT_RESTS_PER_LONG_REST,
      tomePity: run.tomePity ?? 0,
      mode: 'explore',
      stairsOpen: false,
      log: [],
      targetId: null,
      summons: [],
      shownHp: new Map(),
      shownDead: new Set(),
      shownActive: null,
      lastHitBy: '',
      fallen: new Set(),
      hazardVis: newHazardVisuals(),
      prepared: [],
      scouted: new Set(),
      ghosted: new Set(),
      entityVisible: new Map(),
      companionLooked: new Set(),
      finished: false,
    };
    const state = this.state;
    state.stairsOpen = !state.monsters.some((m) => m.boss);
    if (state.lock) state.lock.carrierId = state.parley?.carrierId ?? pickCarrier(state);
    // A parley floor's key-carrier talks instead of fleeing.
    if (!state.parley) state.escape ??= planKeyholder(state);
    if (state.escape) state.escape.lastRoom = state.plan.roomIds[state.plan.entrance.y * state.plan.width + state.plan.entrance.x] ?? -1;
    state.companion = makeCompanionRuntime(state, snap?.base.companion?.state ?? run.companion);
    if (state.revealAll) state.seen.fill(1);
    this.planHash = planHash(plan, this.pristine, state.traps);
    this.pristineTraps = state.traps.map((t) => `${trapBits(t)}:${t.charges}`);
    // The character of the floor and its quest (src/game/npcPlan.ts), after the hash: a floor saved before there were any still resumes, without one.
    if (typeof deps.ui.npcTalk === 'function' && !deps.options.autoplay && (!snap || snap.base.npc)) {
      state.npc = planNpc(state, run.story, deps.options.npc);
      const named = state.npc ? state.monsters.findIndex((m) => m.creature.id === state.npc?.quest.targetId) : -1;
      if (named >= 0) this.pristine[named] = JSON.parse(JSON.stringify((state.monsters[named] as MonsterState).creature)) as Creature;
    }
    if (typeof deps.ui.npcTalk === 'function' && !deps.options.autoplay && (!snap || snap.base.shrine)) state.shrine = planShrine(state);
    // The one group willing to talk (src/rules/talk.ts), after the hash for the same reason.
    for (const id of markOpenGroup(state.monsters, plan.seed, state.parley?.carrierId ?? null)) {
      const i = state.monsters.findIndex((m) => m.creature.id === id);
      const p = this.pristine[i];
      if (p) p.resources[OPEN_FLAG] = flagPool('open');
    }
    if (snap) {
      if (snap.plan !== this.planHash) throw new Error('The snapshot is of another floor (the floor generates differently now)');
      this.applyBase(snap.base);
    }

    this.ctx = this.makeCtx();
    this.ctx.barks = new BarkDirector(
      this.ctx,
      () => this.prefs.chatter(),
      (taught) => {
        // Saved with the run: a reload (or the hub) keeps the lessons already given.
        if (this.run.companion) {
          this.run.companion = { ...this.run.companion, taught: [...taught] };
          writeSave(this.deps.storage, { ...this.run, pc: this.entryCharacter });
        }
      },
      () => (this.deps.now ? this.deps.now() : Date.now()),
    );
    const playback = (this.playback = new Playback(this.ctx));
    this.explore = new Explore(this.ctx, { beginCombat: (m) => this.combat.begin(m), play: (events) => this.playback.play(events), alert: (ids) => this.combat.markAlerted(ids) });
    this.combat = new CombatController(this.ctx, playback, this.attempt, () => {
      this.requestResume();
      void this.deps.delay(700).then(() => (this.disposed ? undefined : this.explore.recheckAggro())).catch(() => undefined);
    });
    this.combat.retreat = (ids) => this.explore.retreatFrom(ids);
    this.combat.beforeBegin = () => {
      this.ctx.barks?.newFight();
      this.fightBase = this.captureBase();
    };
    this.combat.afterCommand = () => {
      if (this.entered) this.writeResumeNow();
    };
    if (snap) {
      this.explore.restoreCounters(snap.base.counters);
      this.combat.restoreMemory(snap.base.fights);
    }

    await renderer.loadFloor(plan);
    renderer.setBlood?.(this.prefs.blood());
    this.applySpeed(state.speed);
    // Warm the model cache (bounded) so entities show real models on the first frame, before the veil drops.
    const warm = (renderer as { preloadModels?: (keys: string[], timeoutMs?: number) => Promise<void> }).preloadModels;
    if (typeof warm === 'function') {
      const keys = new Set<string>([heroLook(state.pc).model, 'chest', 'rest_site']);
      for (const m of state.monsters) keys.add(m.creature.visual.model);
      if (state.companion) keys.add(state.companion.creature.visual.model);
      try {
        await warm.call(renderer, [...keys], 2000);
      } catch (err) {
        console.warn('Model preload failed', err);
      }
    }
    const shown = shownVisual(state.player);
    this.spawn('player', shown.visual, state.player.pos, { faction: 'player', size: shown.size });
    renderer.setEntityState('player', lookOf(state.player));
    state.entityVisible.set('player', true);
    if (state.companion) {
      const c = state.companion.creature;
      this.spawn('companion', c.visual, c.pos, { faction: 'ally', size: c.size });
      // A dispersed companion is spawned hidden: a long rest on this floor brings it back.
      if (state.companion.dispersed) renderer.setEntityState('companion', { dead: true, visible: false });
      state.entityVisible.set('companion', !state.companion.dispersed);
    }
    for (const m of state.monsters) {
      const c = m.creature;
      this.spawn(c.id, c.visual, c.pos, { faction: c.faction, size: c.size, defId: c.defId, named: !!c.epithet });
      renderer.setEntityState(c.id, { visible: false, hpFraction: 1 });
      state.entityVisible.set(c.id, false);
    }
    for (const o of state.objects) {
      const c = o.creature;
      this.spawn(c.id, c.visual, c.pos, { faction: 'object', size: c.size });
      renderer.setEntityState(c.id, { visible: false, hpFraction: 1 });
      state.entityVisible.set(c.id, false);
      // A resumed floor: what was broken leaves its decal again (derived from the broken object, not stored twice).
      const debris = c.dead ? OBJECT_DEBRIS[c.defId] : undefined;
      if (debris) renderer.addDecal?.(debris, c.pos);
    }
    for (const ch of state.chests) {
      this.spawn(ch.id, { model: ch.key ? 'chest_key' : ch.boss || ch.vault ? 'chest_boss' : 'chest' }, ch.pos, { faction: 'ally', size: 'small' });
      renderer.setEntityState(ch.id, { visible: false });
      state.entityVisible.set(ch.id, false);
    }
    (plan.restSpots ?? []).forEach((pos) => this.addRestSite(pos));
    if (snap) this.showRestored(snap.base);
    showCaches(this.ctx);
    showGate(this.ctx);
    showCarrier(this.ctx);
    showNpc(this.ctx, (id, visual, pos, opts) => this.spawn(id, visual, pos, opts));
    showShrine(this.ctx, (id, visual, pos, opts) => this.spawn(id, visual, pos, opts));
    this.ctx.reveal();
    // A guard room with no foe in it shows its chest from the start; nothing appears out of thin air on a floor being entered.
    settleKey(this.ctx, false);
    settleQuest(this.ctx, false);
    renderer.setExploreProbe?.(() => this.state.mode === 'explore');
    const look = new ChestLook(() => this.state);
    renderer.setLookProbe?.(() => look.target());
    renderer.followEntity('player');
    renderer.frameArrival?.(this.roomCells(this.state.player.pos));
    deps.audio.setAmbience(theme);
    ui.setLoading(null);
    const bossMon = this.state.monsters.find((m) => m.boss);
    ui.banner(`Floor ${depth}`, snap ? 'Resumed' : themeName, floorEpitaph(bossMon?.creature.defId, this.state.plan.seed));
    if (!snap) this.ctx.say(`Floor ${depth}: ${themeName}. ${THEMES[theme].tagline}`);
    if (!snap && this.state.plan.lair) this.ctx.say(`${lairSpec(this.state.plan.lair.colour).name} dragon: ${lairSpec(this.state.plan.lair.colour).blurb}`);
  }

  // ---------------------------------------------------------- mid-floor snapshot

  /** Spawn an entity as the floor is entered, remembering it (a snapshot that fails halfway takes them all back). */
  private spawn(id: string, visual: Parameters<Renderer3D['spawnEntity']>[1], pos: GridPos, opts: Parameters<Renderer3D['spawnEntity']>[3]): void {
    this.spawned.add(id);
    this.deps.renderer.spawnEntity(id, visual, pos, opts);
  }

  /** Undo a half-done entry: everything spawned goes, ready to enter again. */
  private clearEntered(): void {
    const r = this.deps.renderer;
    for (const id of this.spawned) r.removeEntity(id);
    this.spawned.clear();
    if (this.state && this.ctx) {
      for (const t of this.state.traps) showTrap(this.ctx, t, true);
      for (const c of this.state.caches) r.removeSearchMark?.(c.id);
      r.setGate?.(null);
    }
    this.combat?.detach();
    this.entered = false;
    this.lastMask = new Uint8Array(0);
    this.fightBase = null;
  }

  /** The floor as it is now (no fight in progress), as the snapshot stores it. */
  captureBase(): FloorBase {
    const st = this.state;
    const pc = this.currentCharacter();
    const base: FloorBase = {
      pc: JSON.parse(JSON.stringify(pc)) as PlayerCharacter,
      player: creatureDiff(this.makePlayer(pc, st.plan.entrance), st.player),
      monsters: [],
      opened: st.chests.filter((c) => c.opened).map((c) => c.id),
      restUsed: st.restSites.flatMap((r, i) => (r.used ? [i] : [])),
      traps: [],
      caches: st.caches.filter((c) => c.kind === 'cache').map((c) => cacheBits(c, trapBits)),
      ...(st.lock ? { lock: lockBits(st.lock) } : {}),
      ...(st.escape ? { escape: escapeBits(st.escape) } : {}),
      ...(st.parley ? { parley: parleyBits(st.parley) } : {}),
      ...(st.npc ? { npc: npcBits(st.npc) } : {}),
      ...(st.shrine ? { shrine: shrineBits(st.shrine) } : {}),
      bodies: st.caches.filter((c) => c.kind === 'body').map((c) => [c.monsterId as string, c.searched ? 1 : 0] as [string, number]),
      hazards: st.nav.hazards?.snapshot() ?? [],
      objects: st.objects.map((o) => (o.creature.dead ? 0 : Math.max(1, o.creature.hp))),
      cages: st.objects.flatMap((o, i) => (o.cage ? [[i, cageBits(o.cage)] as [number, number[]]] : [])),
      freed: st.monsters.slice(this.pristine.length).filter((m) => m.creature.resources[LEFT_FLAG] === undefined).map((m) => [JSON.parse(JSON.stringify(m.creature)) as Creature, m.roomId] as [Creature, number]),
      seen: encodeSeen(st.seen),
      shortRestsLeft: st.shortRestsLeft,
      tomePity: st.tomePity,
      stairsOpen: st.stairsOpen,
      restSpotted: st.restSpotted,
      restHintShown: st.restHintShown,
      lastHitBy: st.lastHitBy,
      puzzleKinds: [...st.puzzleKinds],
      noticed: [...st.noticed],
      scouted: [...st.scouted],
      fallen: [...st.fallen],
      prepared: JSON.parse(JSON.stringify(st.prepared)) as FloorBase['prepared'],
      log: st.log.slice(-RESUME_LOG_LINES),
      counters: this.explore.counters(),
      fights: this.combat.memory(),
    };
    st.monsters.forEach((m, i) => {
      const was = this.pristine[i];
      if (!was) return;
      const d = creatureDiff(was, m.creature);
      if (!isEmptyDiff(d)) base.monsters.push([i, d]);
    });
    const boss = st.chests.find((c) => c.boss);
    if (boss) base.bossChest = { x: boss.pos.x, y: boss.pos.y };
    const keyChest = st.chests.find((c) => c.key);
    if (keyChest) base.keyChest = { x: keyChest.pos.x, y: keyChest.pos.y };
    st.traps.forEach((t, i) => {
      const was = this.pristineTraps[i];
      if (was === undefined || was !== `${trapBits(t)}:${t.charges}`) base.traps.push([i, trapBits(t), t.charges]);
    });
    const rt = st.companion;
    if (rt) {
      const cs = JSON.parse(JSON.stringify(rt.state)) as CompanionState;
      base.companion = { state: cs, diff: creatureDiff(freshCompanion(rt.def, cs, pc, st.plan.entrance), rt.creature), dispersed: rt.dispersed };
    }
    if (this.run.puzzleSkill) base.puzzleSkill = JSON.parse(JSON.stringify(this.run.puzzleSkill)) as PlayerSkill;
    return base;
  }

  /** Put the changes of a snapshot onto the freshly generated floor (data only: entities are spawned after). */
  private applyBase(base: FloorBase): void {
    const st = this.state;
    // Beasts a cage freed come back first (they stand after the generated ones; the diffs below are by index in the generated list).
    for (const [c, roomId] of Array.isArray(base.freed) ? base.freed : []) {
      st.monsters.push({ creature: JSON.parse(JSON.stringify(c)) as Creature, roomId, def: monsterDef(c.defId), boss: false });
    }
    (Array.isArray(base.cages) ? base.cages : []).forEach(([i, bits]) => {
      const o = st.objects[i];
      if (o?.cage) applyCageBits(o.cage, bits);
    });
    for (const [i, d] of base.monsters) {
      const m = st.monsters[i];
      if (!m) throw new Error(`The snapshot has a monster ${i} the floor does not`);
      applyCreatureDiff(m.creature, d);
    }
    applyCreatureDiff(st.player, base.player);
    const rt = st.companion;
    if (base.companion && rt) {
      rt.creature = freshCompanion(rt.def, rt.state, st.pc, st.plan.entrance);
      applyCreatureDiff(rt.creature, base.companion.diff);
      rt.dispersed = base.companion.dispersed === true;
    }
    if (base.bossChest) st.chests.push({ id: 'chest_boss', pos: { x: base.bossChest.x, y: base.bossChest.y }, opened: false, boss: true });
    if (base.keyChest && st.plan.lock?.key.in === 'guard') st.chests.push({ id: KEY_CHEST_ID, pos: { x: base.keyChest.x, y: base.keyChest.y }, opened: false, key: true });
    if (st.lock) applyLockBits(st.lock, base.lock);
    applyEscapeBits(st, base.escape);
    if (st.parley) applyParleyBits(st.parley, base.parley);
    if (st.npc) applyNpcBits(st.npc, base.npc);
    if (st.shrine && base.shrine) applyShrineBits(st.shrine, base.shrine);
    for (const id of base.opened) {
      const c = st.chests.find((x) => x.id === id);
      if (!c) throw new Error(`The snapshot has a chest ${id} the floor does not`);
      c.opened = true;
    }
    for (const [i, bits, charges] of base.traps) {
      const t = st.traps[i];
      if (!t) throw new Error(`The snapshot has a trap ${i} the floor does not`);
      applyTrapBits(t, bits, charges);
    }
    // Caches (plan order) and bodies (rebuilt from the fallen creature); a snapshot from before they existed has neither.
    const bits = Array.isArray(base.caches) ? base.caches : [];
    st.caches.filter((c) => c.kind === 'cache').forEach((c, i) => {
      const b = bits[i];
      if (typeof b === 'number') applyCacheBits(c, b, (t, tb) => applyTrapBits(t, tb, (tb & 4) !== 0 ? 0 : 1));
    });
    for (const [id, searched] of Array.isArray(base.bodies) ? base.bodies : []) {
      const m = st.monsters.find((x) => x.creature.id === id);
      if (!m) throw new Error(`The snapshot has a body ${id} the floor does not`);
      const body = makeBody(st, id, m.creature.name, m.creature.pos, m.boss || m.def?.role === 'boss' || m.def?.role === 'elite');
      body.searched = searched === 1;
      st.caches.push(body);
    }
    // Attackable objects: hit points left by index (0 = broken for good).
    (Array.isArray(base.objects) ? base.objects : []).forEach((hp, i) => {
      const o = st.objects[i];
      if (!o || typeof hp !== 'number') return;
      if (hp <= 0) {
        o.creature.dead = true;
        o.creature.hp = 0;
      } else o.creature.hp = Math.min(o.creature.maxHp, hp);
    });
    st.nav.hazards?.restore(Array.isArray(base.hazards) ? base.hazards : []);
    seedHazardVisuals(st);
    if (!st.revealAll) st.seen = decodeSeen(base.seen, st.plan.width * st.plan.height);
    const n = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
    st.shortRestsLeft = n(base.shortRestsLeft, st.shortRestsLeft);
    st.tomePity = n(base.tomePity, st.tomePity);
    st.stairsOpen = base.stairsOpen === true || st.stairsOpen;
    st.restSpotted = base.restSpotted === true;
    st.restHintShown = base.restHintShown === true;
    st.lastHitBy = typeof base.lastHitBy === 'string' ? base.lastHitBy : '';
    st.puzzleKinds = Array.isArray(base.puzzleKinds) ? [...base.puzzleKinds] : [];
    st.noticed = new Set(base.noticed ?? []);
    st.scouted = new Set(base.scouted ?? []);
    st.fallen = new Set(base.fallen ?? []);
    st.prepared = Array.isArray(base.prepared) ? (JSON.parse(JSON.stringify(base.prepared)) as FloorBase['prepared']) : [];
    st.log = Array.isArray(base.log) ? base.log.filter((l) => typeof l === 'string') : [];
    if (base.puzzleSkill) this.run.puzzleSkill = JSON.parse(JSON.stringify(base.puzzleSkill)) as PlayerSkill;
    this.pendingRestUsed = Array.isArray(base.restUsed) ? base.restUsed : [];
  }

  /** The look of a restored floor: the fallen, opened chests, cold campfires, spotted traps, wounds. */
  private showRestored(base: FloorBase): void {
    const st = this.state;
    const r = this.deps.renderer;
    for (const i of this.pendingRestUsed) {
      const site = st.restSites[i];
      if (!site) throw new Error(`The snapshot has a rest site ${i} the floor does not`);
      site.used = true;
      r.setEntityState(site.id, { dead: true });
    }
    this.pendingRestUsed = [];
    for (const c of st.chests) if (c.opened) r.setEntityState(c.id, { dead: true });
    for (const t of st.traps) showTrap(this.ctx, t);
    for (const o of st.objects) {
      const c = o.creature;
      if (c.dead || c.hp <= 0) r.setEntityState(c.id, { dead: true, hpFraction: 0, visible: false });
      else if (c.hp < c.maxHp) r.setEntityState(c.id, { hpFraction: c.hp / c.maxHp });
    }
    for (const m of st.monsters) {
      const c = m.creature;
      if (c.dead || c.hp <= 0) r.setEntityState(c.id, { dead: true, hpFraction: 0, ...(hasFlag(c, 'fled') ? { visible: false } : {}), searchable: st.caches.some((b) => b.monsterId === c.id && !b.searched) });
      else if (c.hp < c.maxHp) r.setEntityState(c.id, { hpFraction: c.hp / c.maxHp });
    }
    r.setEntityState('player', { hpFraction: st.player.maxHp > 0 ? st.player.hp / st.player.maxHp : 1 });
    if (st.companion && !st.companion.dispersed) r.setEntityState('companion', { hpFraction: st.companion.creature.hp / Math.max(1, st.companion.creature.maxHp) });
    this.ctx.say(base.log.length > 0 ? 'Resumed where you left off.' : 'Resumed.');
  }

  /**
   * The fight of a snapshot: replayed to where it stood (see CombatController.resume). If the replay fails, it starts
   * over from its beginning (the floor is already back at that moment), unless the hero was down in it: a reload must
   * not buy a lost fight a second chance, so that fight is lost.
   */
  private resumeFight(fight: FightRecord, fallback: boolean): void {
    const st = this.state;
    const monsters = fight.monsters.map((id) => st.monsters.find((m) => m.creature.id === id));
    if (monsters.some((m) => m === undefined)) throw new Error('The snapshot fight has a monster the floor does not');
    const joined = monsters as MonsterState[];
    if (!fallback) {
      const ok = this.combat.resume(joined, fight, {
        stance: (s) => {
          if (st.companion) st.companion.state.stance = s;
        },
        rider: (id, policy) => {
          const rider = st.player.riders?.find((x) => x.def.id === id);
          if (rider) rider.policy = policy;
          st.pc = withRiderPolicy(st.pc, id, policy);
        },
      });
      if (!ok) throw new FightReplayFailed();
      this.fightBase = this.resume?.base ?? null;
      this.syncFighters();
      this.deps.audio.setCombat(true);
      this.setPrompt('Resumed.', 3000);
      this.safe(this.combat.continueResumed());
      return;
    }
    if (fight.down) {
      this.ctx.say('The fight could not be restored, and the hero had fallen in it.');
      this.finish({ type: 'dead', killedBy: st.lastHitBy || 'the dungeon' });
      return;
    }
    this.setPrompt('Resumed: the fight starts over.', 4000);
    this.safe(this.combat.begin(joined));
  }

  /** After a replayed fight: every fighter where the engine has it, wounded, fallen or gone. */
  private syncFighters(): void {
    const st = this.state;
    const r = this.deps.renderer;
    for (const c of this.combat.combat?.creatures() ?? []) {
      const id = c.id;
      // A summoned creature that is gone has no figure left (the replay already hid it).
      if (isSummon(c) && c.dead) continue;
      r.placeEntity(id, c.pos);
      if (id === 'companion' && st.companion?.dispersed) {
        r.setEntityState('companion', { dead: true, visible: false });
        st.entityVisible.set('companion', false);
        continue;
      }
      if (c.dead) r.setEntityState(id, { dead: true, hpFraction: 0 });
      else r.setEntityState(id, { hpFraction: c.maxHp > 0 ? Math.max(0, c.hp) / c.maxHp : 0 });
      if (st.fallen.has(id)) {
        r.setEntityState(id, { visible: false });
        st.entityVisible.set(id, false);
      }
    }
    this.ctx.reveal();
    this.ctx.hud();
  }

  /** The snapshot of the floor as it is now; null when there is nothing to resume (not entered, finished, a fight just starting). */
  snapshot(): FloorSnapshot | null {
    if (!this.entered || this.disposed || !this.state || this.state.finished) return null;
    const st = this.state;
    const record = this.combat.record;
    const fighting = st.mode === 'combat' || this.combat.combat !== null;
    const base = fighting ? (record ? this.fightBase : null) : this.captureBase();
    if (!base) return null;
    const snap: FloorSnapshot = { v: RESUME_VERSION, runSeed: st.runSeed, depth: st.depth, attempt: this.attempt, plan: this.planHash, savedAt: new Date().toISOString(), base };
    if (fighting && record) {
      snap.fight = { monsters: [...record.monsters], ops: record.ops.slice(), down: this.combat.heroDown };
      if (record.check) snap.fight.check = { ...record.check };
    }
    return snap;
  }

  /** Write the snapshot now (the page is being hidden or closed). Returns its size in characters (0: nothing written). */
  writeResumeNow(): number {
    if (this.deps.options.autoplay) return 0;
    const snap = this.snapshot();
    if (!snap) return 0;
    this.lastResumeWrite = this.clock();
    this.lastResumeSize = writeResume(this.deps.storage, this.run.slot, snap);
    return this.lastResumeSize;
  }

  /** Write the snapshot after something happened, at most every RESUME_THROTTLE_MS (a late write catches up). */
  requestResume(): void {
    if (this.deps.options.autoplay || this.disposed || this.resumePending || !this.entered) return;
    const wait = this.lastResumeWrite + RESUME_THROTTLE_MS - this.clock();
    if (wait <= 0) {
      this.writeResumeNow();
      return;
    }
    this.resumePending = true;
    void this.deps.delay(wait).then(() => {
      this.resumePending = false;
      if (!this.disposed && !this.finished) this.writeResumeNow();
    });
  }

  private clock(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  /** Place a rest site entity on a cell (the generator's spots, or a test's). */
  addRestSite(pos: GridPos): void {
    const state = this.state;
    const id = `rest_${state.restSites.length}`;
    state.restSites.push({ id, pos: { ...pos }, used: false });
    this.spawn(id, { model: 'rest_site' }, pos, { faction: 'ally', size: 'small' });
    this.deps.renderer.setEntityState(id, { visible: false });
    state.entityVisible.set(id, false);
  }

  private makePlayer(pc: PlayerCharacter, pos: GridPos) {
    const p = toCreature(pc, pos);
    p.visual = heroVisual(pc);
    return p;
  }

  private makeCtx(): SessionCtx {
    const self = this;
    return {
      deps: this.deps,
      get state() {
        return self.state;
      },
      hud: () => this.pushHud(),
      story: () => this.run.story,
      followEnemyTurns: () => this.prefs.followEnemyTurns(),
      say: (text) => {
        this.state.log.push(text);
        if (this.state.log.length > 80) this.state.log.splice(0, this.state.log.length - 80);
      },
      prompt: (text, ttlMs) => this.setPrompt(text, ttlMs),
      reveal: () => this.reveal(),
      guard: (p, ms = 2500) => this.guard(p, ms),
      puzzleSkill: () => this.run.puzzleSkill ?? newSkill(),
      setPuzzleSkill: (skill) => {
        this.run.puzzleSkill = skill;
        // The player's profile follows every change, so a new run (any slot) starts from it.
        if (!this.deps.options.autoplay) savePuzzleProfile(this.deps.storage, skill);
      },
      hint: (def) => {
        if (!this.deps.options.autoplay) this.hints.offer(def, true);
      },
      areaCells: (actionId, point) => (this.combat?.combat ? this.combat.combat.areaCells(actionId, point) : []),
      finish: (o) => this.finish(o),
      applyGear: (intent) => this.applyGear(intent),
      attuneStep: () => this.attuneStep(),
      rebuildPlayer: () => {
        const prev = this.state.player;
        this.state.player = this.makePlayer(this.state.pc, prev.pos);
        // A condition a trap left on the hero lasts until a rest or the end of the next fight (src/data/traps.ts TRAP_LINGER).
        this.state.player.conditions.push(...trapEffects(prev));
        // Spell effects on the hero show on the figure: a new form (Polymorph), size, a see-through body, duplicates.
        const now = shownVisual(this.state.player);
        if (JSON.stringify(now.visual) !== JSON.stringify(shownVisual(prev).visual)) {
          this.deps.renderer.removeEntity('player');
          this.deps.renderer.spawnEntity('player', now.visual, this.state.player.pos, { faction: 'player', size: now.size, ...(this.state.player.resources['_polymorph'] ? { defId: this.state.player.resources['_polymorph'].name } : {}) });
        }
        this.deps.renderer.setEntityState('player', lookOf(this.state.player));
      },
    };
  }

  // ------------------------------------------------------------- plumbing

  pushHud(): void {
    if (this.disposed) return;
    const busy = this.combat.busy || this.explore.walking || this.explore.resting;
    const model = buildHudModel({
      state: this.state,
      combat: this.combat.combat,
      selectedActionId: this.combat.selectedActionId,
      previewActionId: this.combat.previewActionId,
      busy,
      help: this.state.help,
    });
    this.addBossChestPrompt(model);
    this.deps.ui.setHud(model);
    this.updateThreatMarks();
    syncObjectMarks(this.state, this.combat.combat, this.deps.renderer);
    this.updateHints(model, busy);
    if (this.entered) this.lowHp.update(model, this.state);
    // A quiet moment after something happened: keep the mid-floor snapshot fresh (throttled).
    if (this.entered && !busy && !this.state.finished) this.requestResume();
  }

  private threatKey = '';

  /** In a fight, the living hostiles the player can see get edge arrows when off screen; outside a fight none. */
  private updateThreatMarks(): void {
    const r = this.deps.renderer;
    if (typeof r.setThreatMarks !== 'function') return;
    const state = this.state;
    let marks: ThreatMark[] = [];
    const order = this.combat?.combat?.order;
    if (state.mode === 'combat' && !state.finished && order) {
      // Only creatures in this fight's initiative order: never monsters elsewhere on the floor.
      marks = selectThreatMarks(
        order,
        state.monsters.map((m) => {
          const c = m.creature;
          const threat = m.boss || m.def?.role === 'boss' ? 'boss' : m.def?.role === 'elite' ? 'elite' : 'normal';
          return { id: c.id, dead: c.dead || c.hp <= 0, hostile: true, visible: !!state.entityVisible.get(c.id), mark: { id: c.id, threat, defId: c.defId, depth: state.depth, name: c.name } };
        }),
      );
    }
    const key = marks.map((m) => `${m.id}:${m.threat}`).join(',');
    if (key === this.threatKey) return;
    this.threatKey = key;
    r.setThreatMarks(marks.length > 0 ? marks : null);
  }

  /** Tell the renderer (when it can) and the playback pacing how fast animations play. */
  private applySpeed(speed: AnimationSpeed): void {
    this.state.speed = speed;
    const r = this.deps.renderer as { setAnimationSpeed?: (s: AnimationSpeed) => void };
    if (typeof r.setAnimationSpeed === 'function') r.setAnimationSpeed(speed);
  }

  /** Change the help level (the menu): saved with the run and as the device default; tips come back on. */
  setHelp(mode: HelpMode): void {
    this.state.help = mode;
    this.run.help = mode;
    this.prefs.setHelp(mode);
    this.prefs.setTipsOff(false);
    this.hints.reset();
    writeSave(this.deps.storage, { ...this.run, pc: this.entryCharacter });
    this.pushHud();
  }

  setSpeed(speed: AnimationSpeed): void {
    this.prefs.setSpeed(speed);
    this.applySpeed(speed);
  }

  /** The persistent nudge while the floor boss's chest is unopened. */
  private addBossChestPrompt(model: HudModel): void {
    if (model.prompt === undefined && this.state.mode === 'explore' && this.state.chests.some((c) => c.boss && !c.opened)) {
      model.prompt = "The boss's chest is waiting";
    }
  }

  /** Offer a first-time hint when the moment fits (never while things are playing), and clear one the player acted on. */
  private updateHints(model: HudModel, busy: boolean): void {
    if (this.deps.options.autoplay || this.state.finished || !this.entered) return;
    const state = this.state;
    const heroTurn = model.mode !== 'combat' || model.combat?.playerTurn === true;
    let edgeShove = false;
    const combat = this.combat.combat;
    if (state.help === 'guided' && combat && model.combat?.playerTurn) {
      edgeShove = combat
        .creatures()
        .some((c) => c.faction === 'enemy' && !c.dead && c.hp > 0 && cellDistance(c.pos, state.player.pos) <= 1 && pushPreview(combat, SHOVE_PUSH_ID, c.id) !== null);
    }
    this.hints.update({ model, state, edgeShove }, busy || !heroTurn || this.menuOpen);
  }

  private setPrompt(text: string | undefined, ttlMs?: number): void {
    const token = ++this.promptToken;
    if (text === undefined) delete this.state.prompt;
    else this.state.prompt = inputText(text);
    this.pushHud();
    if (text !== undefined && ttlMs) {
      void this.deps.delay(ttlMs).then(() => {
        if (token === this.promptToken && !this.disposed) {
          delete this.state.prompt;
          this.pushHud();
        }
      });
    }
  }

  private async guard(p: Promise<unknown>, ms: number): Promise<void> {
    await Promise.race([p.then(() => undefined, () => undefined), this.deps.delay(ms)]);
  }

  private reveal(): void {
    const state = this.state;
    const { renderer } = this.deps;
    let changed = !state.revealAll && revealFrom(state.seen, state.plan.kinds, state.nav, state.player.pos);
    if (!state.revealAll && (state.mode === 'combat' || this.combat.combat !== null)) {
      // In a fight the ground under every foe that is shown (or sensed) is drawn too, never left as fog.
      for (const m of state.monsters) {
        const c = m.creature;
        if (c.dead || c.hp <= 0 || state.fallen.has(c.id)) continue;
        if (state.entityVisible.get(c.id) === true || state.ghosted.has(c.id) || state.scouted.has(m.roomId)) {
          if (revealAround(state.seen, state.plan.width, state.plan.height, c.pos)) changed = true;
        }
      }
    }
    if (changed || this.lastMask.length === 0) {
      this.lastMask = state.seen.slice();
      renderer.setRevealed(this.lastMask);
    }
    this.scout();
    for (const m of state.monsters) {
      // A creature down in a pit stays out of sight, whatever the fog says.
      if (state.fallen.has(m.creature.id)) continue;
      // One that broke and ran is gone, once its flight has been shown.
      const ran = hasFlag(m.creature, 'fled') && (this.combat.combat === null || state.shownDead.has(m.creature.id));
      const seenNow = !ran && isSeen(state, m.creature.pos);
      setEntityVisible(this.ctx, m.creature.id, seenNow);
      // SCOUT: a group that is only heard shows as a faint silhouette in the fog (the fog itself is not lifted).
      const ghost = !seenNow && state.scouted.has(m.roomId) && !m.creature.dead && m.creature.hp > 0;
      if (ghost !== state.ghosted.has(m.creature.id)) {
        if (ghost) state.ghosted.add(m.creature.id);
        else state.ghosted.delete(m.creature.id);
        this.deps.renderer.setEntityState(m.creature.id, ghost ? { visible: true, silhouette: SCOUT.veil } : { silhouette: 1 });
      }
    }
    for (const o of state.objects) setEntityVisible(this.ctx, o.creature.id, !o.creature.dead && o.creature.hp > 0 && isSeen(state, o.creature.pos));
    for (const c of state.chests) setEntityVisible(this.ctx, c.id, isSeen(state, c.pos));
    for (const r of state.restSites) setEntityVisible(this.ctx, r.id, isSeen(state, r.pos));
    noticeNpc(this.ctx);
    noticeShrine(this.ctx);
    noticeTalkers(this.ctx);
    detectTraps(this.ctx);
    lookForCaches(this.ctx);
    detectHazards(this.ctx);
    syncHazards(this.ctx);
    companionLook(this.ctx);
    if (!state.restSpotted && state.restSites.some((r) => isSeen(state, r.pos))) {
      state.restSpotted = true;
      this.ctx.say('A safe place to rest.');
    }
    this.ctx.barks?.calm();
  }

  /**
   * SCOUT (src/rules/stealth.ts): a group that has not noticed the hero is announced, once, and shown as silhouettes when one of
   * its members is within AGGRO range + extra from passive Perception, by path (doorways open, walls not).
   */
  private scout(): void {
    const state = this.state;
    if (state.mode !== 'explore' || this.deps.options.peace) return;
    const heroRange = AGGRO_RANGE + scoutExtra(heroStealthProfile(state.pc).passivePerception);
    // The companion's senses count too: a group only it can hear is announced by its bark.
    const range = Math.max(heroRange, AGGRO_RANGE + companionScoutExtra(this.ctx));
    if (range <= AGGRO_RANGE) return;
    const p = state.player.pos;
    const fresh = livingMonsters(state).filter((m) => !state.scouted.has(m.roomId) && !this.combat.isAlerted(m.creature.id));
    const near = new Set<number>();
    // A group with anyone in plain sight is simply seen: nothing to hear.
    const inSight = new Set(fresh.filter((m) => isSeen(state, m.creature.pos)).map((m) => m.roomId));
    for (const m of fresh) {
      if (near.has(m.roomId) || inSight.has(m.roomId)) continue;
      if (cellDistance(p, m.creature.pos) <= range && state.nav.findPath(p, m.creature.pos, { maxCost: range }) !== null) near.add(m.roomId);
    }
    for (const room of near) {
      const group = fresh.filter((m) => m.roomId === room);
      state.scouted.add(room);
      const heardByCompanion = !group.some((m) => cellDistance(p, m.creature.pos) <= heroRange && state.nav.findPath(p, m.creature.pos, { maxCost: heroRange }) !== null);
      const line = scoutLine(group.map((m) => m.creature.name), group.some((m) => m.boss));
      if (heardByCompanion && this.ctx.barks?.say('spotMonsters', { key: `room:${room}` })) continue;
      this.ctx.say(line);
    }
  }

  private finish(outcome: FloorOutcome): void {
    if (this.state.finished) return;
    this.state.finished = true;
    this.explore.stop();
    this.resolveOutcome(outcome);
  }

  get finished(): boolean {
    return this.state?.finished === true;
  }

  /** Remove everything this floor put into the renderer. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stepper.stop();
    this.combat?.detach();
    const r = this.deps.renderer;
    r.setHighlights([]);
    r.followEntity(null);
    r.removeEntity('player');
    if (this.state.companion) r.removeEntity('companion');
    for (const m of this.state.monsters) r.removeEntity(m.creature.id);
    for (const o of this.state.objects) r.removeEntity(o.creature.id);
    for (const s of this.state.summons) r.removeEntity(s.id);
    for (const c of this.state.chests) r.removeEntity(c.id);
    for (const rs of this.state.restSites) r.removeEntity(rs.id);
    if (this.state.npc) r.removeEntity(NPC_ENTITY);
    if (this.state.shrine) r.removeEntity(SHRINE_ENTITY);
    for (const t of this.state.traps) showTrap(this.ctx, t, true);
    for (const c of this.state.caches) r.removeSearchMark?.(c.id);
    r.setGate?.(null);
  }

  // ---------------------------------------------------------------- input

  /** Whether keys are being handled right now (not in a menu, not before entry, not after the floor ended). */
  get acceptsKeys(): boolean {
    return !this.inputBlocked;
  }

  /** A fight animation, a menu or a puzzle is running: not a good moment to time frames. */
  get probeBusy(): boolean {
    return this.inputBlocked || this.combat.busy;
  }

  private get inputBlocked(): boolean {
    // A lock puzzle holds the game still: no input reaches the floor while it is open.
    return this.disposed || this.menuOpen || !this.entered || this.state.finished || this.explore?.puzzleOpen === true || this.deps.ui.modalOpen?.() === true;
  }

  private safe(p: Promise<void>): void {
    p.catch((err) => {
      console.error('Input handler failed', err);
      this.setPrompt(`Error: ${err instanceof Error ? err.message : String(err)}`, 4000);
    });
  }

  handlePick(pick: PickResult): void {
    if (this.inputBlocked) return;
    this.safe(this.state.mode === 'combat' ? this.combat.tap(pick) : this.explore.tap(pick));
  }

  handleHover(pick: PickResult): void {
    if (this.inputBlocked) {
      this.deps.renderer.setCursor?.('');
      return;
    }
    if (this.state.mode === 'combat') this.combat.hover(pick);
    else this.explore.hover(pick);
    this.deps.renderer.setCursor?.(this.state.mode === 'combat' ? this.combat.cursorFor(pick) : this.explore.cursorFor(pick));
  }

  /** A right click on the floor view: let go of whatever is being aimed, or of the selected target. */
  handleSecondary(): void {
    if (this.inputBlocked) return;
    if (this.state.mode === 'combat' && this.combat.selectedActionId) {
      this.handleIntent({ type: 'cancel' });
      return;
    }
    if (this.state.targetId !== null && !this.combat.busy) {
      this.state.targetId = null;
      this.pushHud();
    }
  }

  /**
   * A key went down. Returns true when it was a game key (the caller then stops the browser acting on it).
   * Slots, the More menu, Dodge, the stance and the pack belong to the HUD, which answers them first.
   */
  handleKeyDown(e: KeyLike): boolean {
    if (this.inputBlocked) return false;
    const a = actionFor(e);
    if (a === null) return false;
    if (isMoveAction(a)) {
      this.stepper.press(a);
      return true;
    }
    if (!this.isGameAction(a)) return false;
    if (!e.repeat) this.runKeyAction(a);
    return true;
  }

  private isGameAction(a: KeyAction): boolean {
    return a === 'cancel' || a === 'confirm' || a === 'targetNext' || a === 'targetPrev' || a === 'interact' || a === 'rest' || a === 'help' || a === 'camRecenter';
  }

  /** A key went up: stop repeating its step. */
  handleKeyUp(e: KeyLike): void {
    const a = actionFor({ key: e.key, code: e.code });
    if (isMoveAction(a)) this.stepper.release(a);
  }

  /** The window lost focus: no key is held any more. */
  releaseKeys(): void {
    this.stepper.stop();
  }

  private runKeyAction(a: KeyAction): void {
    switch (a) {
      case 'cancel':
        this.escape();
        break;
      case 'confirm':
        this.safe(this.confirm());
        break;
      case 'targetNext':
        this.cycleTarget(1);
        break;
      case 'targetPrev':
        this.cycleTarget(-1);
        break;
      case 'interact':
        if (this.state.mode === 'explore') this.safe(this.explore.interact());
        break;
      case 'rest':
        if (this.state.mode === 'explore') this.safe(this.explore.rest());
        break;
      case 'help':
        this.safe(this.openHowTo());
        break;
      case 'camRecenter':
        this.recenterCamera();
        break;
      default:
        break;
    }
  }

  /** Esc: let go of an aimed action, else close the hint callout, else open the pause menu. */
  escape(): void {
    if (this.inputBlocked) return;
    if (this.state.mode === 'combat' && this.combat.selectedActionId) {
      this.handleIntent({ type: 'cancel' });
      return;
    }
    if (this.deps.ui.dismissHint?.()) return;
    this.handleIntent({ type: 'openMenu' });
  }

  /** Space or Enter: use the aimed action, otherwise end the turn (asking first when the rules say to). */
  async confirm(): Promise<void> {
    if (this.state.mode !== 'combat') return;
    if (this.combat.aiming) {
      await this.combat.confirmAim();
      return;
    }
    this.handleIntent({ type: 'endTurn' });
  }

  /** One step in a screen direction (right, up): turned into a grid step by the camera's yaw, then taken as a click would. */
  async stepScreen(right: number, up: number): Promise<void> {
    if (this.inputBlocked) {
      // A panel or lock took over while a key was held: its keyup never reaches us, so stop repeating.
      this.stepper.stop();
      return;
    }
    const [dx, dy] = screenToGrid(right, up, this.deps.renderer.cameraYaw?.() ?? 0);
    if (dx === 0 && dy === 0) return;
    await this.stepGrid(dx, dy);
  }

  /** One step to a neighbouring cell, exploring or fighting. */
  async stepGrid(dx: number, dy: number): Promise<void> {
    if (this.inputBlocked) return;
    const here = this.state.player.pos;
    if (this.state.mode === 'combat') {
      if (this.combat.mode === 'point') this.combat.aimStep(dx, dy);
      else await this.combat.stepTo({ x: here.x + dx, y: here.y + dy });
      return;
    }
    await this.explore.step(dx, dy);
  }

  /** Home: the camera back on the hero. */
  recenterCamera(): void {
    const r = this.deps.renderer;
    r.focusCamera(this.state.player.pos);
    if (this.state.mode === 'explore') r.followEntity('player');
  }

  /** H or ?: the how-to-play pages (which carry the Controls list). */
  private async openHowTo(): Promise<void> {
    if (this.menuOpen || this.combat.busy) return;
    this.stepper.stop();
    this.menuOpen = true;
    try {
      await this.deps.ui.showHowToPlay({ controls: true });
    } finally {
      this.menuOpen = false;
    }
  }

  /**
   * Tab / Shift+Tab: select the next (or previous) visible living monster, nearest first. While the hero is
   * choosing a target for an action it cycles only the creatures that action can hit.
   */
  cycleTarget(dir: 1 | -1): void {
    const state = this.state;
    const here = state.player.pos;
    const choosing = state.mode === 'combat' ? this.combat.targetableIds : [];
    const pool = livingMonsters(state)
      .map((m) => m.creature)
      .filter((c) => (choosing.length > 0 ? choosing.includes(c.id) : state.entityVisible.get(c.id) === true));
    if (pool.length === 0) return;
    pool.sort((a, b) => cellDistance(here, a.pos) - cellDistance(here, b.pos) || a.id.localeCompare(b.id));
    const at = pool.findIndex((c) => c.id === state.targetId);
    const next = pool[(at + dir + pool.length) % pool.length] as Creature;
    state.targetId = next.id;
    if (state.mode === 'combat' && !this.combat.busy) this.deps.renderer.focusCamera(next.pos);
    if (state.mode === 'combat' && this.combat.mode === 'point') this.combat.aimAt(next.pos);
    this.deps.audio.play('uiClick');
    this.pushHud();
  }

  handleIntent(intent: UiIntent): void {
    if (this.disposed || !this.entered || this.state.finished) return;
    if (this.menuOpen || this.explore.puzzleOpen) return;
    const state = this.state;
    switch (intent.type) {
      case 'openMenu':
        if (!this.combat.busy) {
          this.deps.audio.play('uiClick');
          this.safe(this.openMenu());
        }
        break;
      case 'camera':
        if (intent.action === 'recenter') this.recenterCamera();
        else this.deps.renderer.zoomCamera?.(intent.action === 'zoomIn' ? 1 / 1.25 : 1.25);
        break;
      case 'openMap':
        if (this.canOpenInventory && this.deps.ui.showMap) {
          this.deps.audio.play('uiClick');
          this.safe(this.openMap());
        }
        break;
      case 'openInventory':
        if (this.canOpenInventory) {
          this.deps.audio.play('uiClick');
          this.safe(this.openInventory());
        }
        break;
      case 'shortRest':
        if (state.mode === 'explore') this.safe(this.explore.shortRest());
        break;
      case 'longRest':
        if (state.mode === 'explore') this.safe(this.explore.longRestHere());
        break;
      case 'cancel':
        if (state.mode === 'combat') {
          if (this.combat.selectedActionId) this.deps.audio.play('uiCancel');
          this.combat.cancel();
        }
        break;
      case 'endTurn':
        if (state.mode === 'combat' && this.combat.playerTurn) this.deps.audio.play('uiClick');
        if (state.mode === 'combat') this.safe(this.endTurnChecked());
        break;
      case 'selectAction':
        if (state.mode === 'combat') this.safe(this.combat.selectAction(intent.actionId));
        else if (intent.actionId === PRAYER_ID) this.safe(this.explore.prayer());
        else if (intent.actionId.startsWith(CAST_PREFIX)) this.safe(this.explore.castSpell(intent.actionId.slice(CAST_PREFIX.length)));
        else this.explore.useItem(intent.actionId);
        break;
      case 'setStance':
        this.setStance(intent.stance);
        break;
      case 'setRiderPolicy':
        this.setRiderPolicy(intent.riderId, intent.policy);
        break;
      case 'recallCompanion':
        if (state.mode === 'explore') this.safe(this.explore.recall());
        break;
      case 'selectCreature': {
        const c = creatureById(state, intent.creatureId);
        if (!c) break;
        state.targetId = c.id;
        if (!this.combat.busy && state.mode === 'combat' && state.entityVisible.get(c.id)) this.deps.renderer.focusCamera(c.pos);
        this.pushHud();
        break;
      }
    }
  }

  /** Change the companion's stance, now and in the save (any time, also mid-fight). */
  setStance(stance: CompanionStance): void {
    const rt = this.state.companion;
    if (!rt || rt.state.stance === stance) return;
    rt.state.stance = stance;
    this.combat.setStance(stance);
    this.combat.noteOp({ stance });
    this.deps.audio.play('stanceChange');
    if (this.run.companion) {
      this.run.companion = { ...this.run.companion, stance };
      writeSave(this.deps.storage, { ...this.run, pc: this.entryCharacter });
    }
    this.pushHud();
  }

  /** Change a rider's policy (Smite: Smart...), now, in the fight in progress and in the save. */
  setRiderPolicy(riderId: string, policy: RiderPolicy): void {
    const { state } = this;
    const rider = state.player.riders?.find((r) => r.def.id === riderId);
    if (!rider || rider.policy === policy) return;
    rider.policy = policy;
    this.combat.noteOp({ rider: riderId, policy });
    state.pc = withRiderPolicy(state.pc, riderId, policy);
    this.entryCharacter = withRiderPolicy(this.entryCharacter, riderId, policy);
    this.run.pc = withRiderPolicy(this.run.pc, riderId, policy);
    this.deps.audio.play('uiClick');
    writeSave(this.deps.storage, { ...this.run, pc: this.entryCharacter });
    this.pushHud();
  }

  /** Guided mode: ending a turn with the action unspent and an enemy in reach asks first. */
  private async endTurnChecked(): Promise<void> {
    const combat = this.combat.combat;
    if (this.state.help === 'guided' && combat && this.combat.playerTurn && !combat.turn.actionUsed && !this.deps.options.autoplay) {
      const canAttack = combat.availableActions().some((a) => a.cost === 'action' && a.attack !== undefined && combat.canUse(a.id).ok && combat.validTargets(a.id).length > 0);
      if (canAttack && !this.prefs.remembered('endTurnUnused')) {
        const answer = await this.deps.ui.confirm({
          title: 'End your turn?',
          lines: ['You still have your action.'],
          confirmLabel: 'End turn',
          cancelLabel: 'Keep going',
          rememberKey: 'endTurnUnused',
        });
        if (!answer.ok) return;
        if (answer.remember) this.prefs.remember('endTurnUnused');
      }
    }
    await this.combat.endTurn();
  }

  private async openMenu(): Promise<void> {
    this.stepper.stop();
    this.menuOpen = true;
    try {
      for (;;) {
        const quality = ensureQuality(this.deps);
        const result = await this.deps.ui.showMenu({
          quality: quality.level,
          auto: quality.mode === 'auto',
          depth: this.state.depth,
          muted: this.deps.audio.isMuted(),
          music: this.deps.audio.musicPanel(),
          help: this.state.help,
          speed: this.state.speed,
          chatter: this.prefs.chatter(),
          blood: this.prefs.blood(),
          followEnemyTurns: this.prefs.followEnemyTurns(),
        });
        if (result.type === 'quality') {
          if (result.level === 'auto') quality.setAuto();
          else quality.setManual(result.level);
        } else if (result.type === 'sound') {
          this.deps.audio.setMuted(result.muted);
        } else if (result.type === 'help') {
          this.setHelp(result.mode);
          continue;
        } else if (result.type === 'speed') {
          this.setSpeed(result.speed);
          continue;
        } else if (result.type === 'chatter') {
          this.prefs.setChatter(result.mode);
          continue;
        } else if (result.type === 'blood') {
          this.prefs.setBlood(result.on);
          this.deps.renderer.setBlood?.(result.on);
          continue;
        } else if (result.type === 'followEnemyTurns') {
          this.prefs.setFollowEnemyTurns(result.on);
          continue;
        } else if (result.type === 'resetView') {
          this.deps.renderer.resetView?.();
          this.recenterCamera();
        } else if (result.type === 'howToPlay') {
          await this.deps.ui.showHowToPlay();
          continue;
        } else if (result.type === 'saveQuit') {
          // Keep the hero: write the mid-floor snapshot so Continue picks up right here.
          this.writeResumeNow();
          this.finish({ type: 'saveQuit' });
        } else if (result.type === 'abandon') {
          this.finish({ type: 'abandon' });
        }
        return;
      }
    } finally {
      this.menuOpen = false;
    }
  }

  /** The bag opens only while exploring, with nothing playing out (no fight, walk, rest or lock). */
  get canOpenInventory(): boolean {
    return (
      !this.disposed &&
      this.entered &&
      !this.state.finished &&
      !this.menuOpen &&
      this.state.mode === 'explore' &&
      !this.combat.busy &&
      !this.explore.walking &&
      !this.explore.resting &&
      !this.explore.puzzleOpen
    );
  }

  /** The pack screen's model for the live hero (and companion). */
  private liveGearModel(notice?: string): GearModel {
    const companion = this.state.companion?.state;
    const model = gearModel(this.currentCharacter(), companion, { resting: this.restAttune });
    model.canDrink = !this.restAttune;
    if (this.restAttune) model.restStep = true;
    if (this.state.companion) {
      const rt = this.state.companion;
      model.companion = { name: rt.creature.name, species: rt.def.name, dispersed: rt.dispersed, ...(rt.state.collar ? { collar: rt.state.collar } : {}) };
    }
    if (notice) model.notice = notice;
    return model;
  }

  /** True while the rest screen's attunement step is open: the only time the dungeon lets the hero attune or end attunement. */
  private restAttune = false;

  /** After a rest: the pack opens on attunement. Only when the hero owns something that needs it (the bot skips it). */
  async attuneStep(): Promise<void> {
    if (this.deps.options.autoplay || this.disposed || this.menuOpen) return;
    const pc = this.currentCharacter();
    if (!pc.inventory.some((s) => s.quantity > 0 && getItem(s.itemId)?.attunement) && (pc.attuned ?? []).length === 0) return;
    this.restAttune = true;
    try {
      await this.openInventory();
    } finally {
      this.restAttune = false;
    }
  }

  /** The floor map; a cell picked on it is walked to like a tap on the floor. */
  private async openMap(): Promise<void> {
    this.stepper.stop();
    this.menuOpen = true;
    let to: GridPos | null = null;
    try {
      to = (await this.deps.ui.showMap?.(floorMapModel(this.state, this.deps.renderer.cameraYaw?.() ?? 0))) ?? null;
    } finally {
      this.menuOpen = false;
    }
    if (to && !this.inputBlocked && this.state.mode === 'explore') await this.explore.tap({ cell: to, entityId: null });
  }

  private async openInventory(): Promise<void> {
    this.stepper.stop();
    this.menuOpen = true;
    try {
      this.hints.clear('inventory');
      await this.deps.ui.showInventory(this.liveGearModel(), (intent: GearIntent) => this.inventoryIntent(intent));
    } finally {
      this.menuOpen = false;
      if (!this.disposed) this.pushHud();
    }
  }

  /** One change from the bag: a potion is drunk, anything else is a gear change. The model comes back with a note on what happened. */
  private inventoryIntent(intent: GearIntent): GearModel {
    if (this.disposed || this.state.finished || this.state.mode !== 'explore') return this.liveGearModel();
    if (intent.type === 'drink') {
      const before = this.currentCharacter();
      const held = before.inventory.find((s) => s.itemId === intent.itemId)?.quantity ?? 0;
      const heal = getItem(intent.itemId)?.consumable?.effect === 'heal';
      if (heal && before.hp >= before.maxHp) return this.liveGearModel('Already at full health.');
      this.explore.useItem(`drink_${intent.itemId}`);
      const after = this.currentCharacter();
      const drunk = (after.inventory.find((s) => s.itemId === intent.itemId)?.quantity ?? 0) < held;
      return this.liveGearModel(drunk ? undefined : 'Cannot use that now.');
    }
    let result: GearResult;
    try {
      result = this.applyGear(intent);
    } catch (err) {
      this.deps.audio.play('uiError');
      return this.liveGearModel(err instanceof Error ? err.message : String(err));
    }
    if (result.refused) this.deps.audio.play('uiError');
    else this.deps.audio.play(intent.type === 'setQuickSlot' || intent.type === 'showHelm' ? 'uiClick' : intent.type === 'read' ? 'levelUp' : 'uiConfirm');
    if (intent.type === 'read' && !result.refused && result.notice) this.ctx.say(result.notice);
    return this.liveGearModel(result.notice);
  }

  /**
   * A gear change on the live hero. The live character (hit points, resources, spent potions) goes through the same
   * rules as the hub, the player creature is rebuilt from it, a collar rebuilds the companion creature, and the save is
   * updated. The floor restarts from its entry state on a reload, so the save replays the same change on that state when
   * it can (items found on this floor are not in it and are skipped).
   */
  applyGear(intent: PackIntent): GearResult {
    const state = this.state;
    const rt = state.companion;
    const live = this.currentCharacter();
    if (rt && !rt.dispersed) rt.state = syncCompanion(rt.state, rt.creature);
    const result = applyGearIntent(live, rt?.state, intent, { resting: this.restAttune });
    if (result.refused) return result;
    state.pc = result.pc;
    this.ctx.rebuildPlayer();
    if (rt && result.companion) {
      rt.state = result.companion;
      rebuildCompanion(state);
    }
    this.persistGear(intent);
    this.pushHud();
    return result;
  }

  /** Save a gear change: replay it on the floor's entry state (what a reload restores) and write the save. */
  private persistGear(intent: PackIntent): void {
    try {
      const replay = applyGearIntent(this.entryCharacter, this.run.companion, intent, { resting: this.restAttune });
      if (!replay.refused) {
        this.entryCharacter = replay.pc;
        if (replay.companion) this.run.companion = replay.companion;
      }
    } catch {
      // Not possible on the entry state (the item was found on this floor): the save keeps what it had.
    }
    writeSave(this.deps.storage, { ...this.run, pc: this.entryCharacter });
  }

  /** The hero's current character, in sync with the creature. */
  currentCharacter(): PlayerCharacter {
    return syncFromCreature(this.state.pc, this.state.player);
  }
}
