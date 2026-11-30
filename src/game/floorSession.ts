import { Rng, floorSeed } from '../core/rng';
import { actionFor, isMoveAction, screenToGrid } from '../input/keymap';
import type { KeyAction, KeyLike } from '../input/keymap';
import { Stepper } from '../input/stepper';
import { THEMES } from '../core/themes';
import { SHORT_RESTS_PER_LONG_REST } from '../core/types';
import type { AnimationSpeed, CompanionStance, Creature, GearIntent, GearModel, GridPos, HelpMode, HudModel, PickResult, PlayerCharacter, RiderPolicy, UiIntent } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { createNavGrid, dressEncounters, generateFloor } from '../gen';
import { SCOUT, heroStealthProfile, scoutExtra, scoutLine, buildEncounters, enterFloor, getItem, syncCompanion, syncFromCreature, toCreature, withRiderPolicy } from '../rules';
import { CombatController } from './combatController';
import type { FloorOutcome, GameDeps, RunState } from './deps';
import { AGGRO_RANGE, Explore } from './explore';
import { applyGearIntent, gearModel } from './gear';
import type { GearResult, PackIntent } from './gear';
import { cellDistance, revealFrom } from './fog';
import { SHOVE_PUSH_ID, pushPreview } from '../rules';
import type { FloorState, SessionCtx } from './floorState';
import { creatureById, lookOf, shownVisual, isSeen, livingMonsters, monsterDef, setEntityVisible } from './floorState';
import { CAST_PREFIX, PRAYER_ID, buildHudModel } from './hudModel';
import { makeCompanionRuntime, rebuildCompanion } from './party';
import { Playback } from './playback';
import { floorTheme } from './runPlan';
import { newSkill } from '../puzzles';
import { HintDirector } from './hints';
import { heroLook, heroVisual } from './heroLook';
import { LowHpWatch } from './lowHp';
import { Prefs } from './prefs';
import { ensureQuality } from './quality';
import { writeSave } from './save';
import { detectTraps, makeTraps, showTrap, trapRngFor } from './traps';

/** The player's model, whatever the species. */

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

  constructor(
    private readonly deps: GameDeps,
    private readonly run: RunState,
    private readonly attempt: number,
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

  async enter(): Promise<void> {
    const { deps, run } = this;
    const { renderer, ui } = deps;
    const depth = run.depth;
    const theme = floorTheme(run.runSeed, depth, deps.options);
    const themeName = THEMES[theme].name;
    ui.setLoading(`Floor ${depth}: ${themeName}`);

    const seed = floorSeed(run.runSeed, depth);
    const plan = generateFloor({ seed, depth, theme });
    const nav = createNavGrid(plan);
    const floorRng = new Rng(seed);
    const placed = buildEncounters(plan, MONSTERS, floorRng.fork('encounters'));
    // Dress rooms after their monsters (webs, slime, scorch, gnawed bones); flat props only, so nothing else changes.
    dressEncounters(plan, placed.map((p) => ({ roomId: p.roomId, def: monsterDef(p.creature.defId), pos: p.creature.pos })));
    const pc = enterFloor(run.pc);
    this.entryCharacter = pc;

    const player = this.makePlayer(pc, plan.entrance);
    this.state = {
      runSeed: run.runSeed,
      depth,
      themeName,
      plan,
      nav,
      floorRng,
      pc,
      player,
      companion: null,
      help: this.helpLevel(),
      puzzleKinds: [],
      speed: this.deps.options.speed ?? this.prefs.speed(),
      noticed: new Set<string>(),
      monsters: placed.map((p) => ({
        creature: p.creature,
        roomId: p.roomId,
        def: monsterDef(p.creature.defId),
        // The floor's boss carries the engine's hidden _boss flag; elite boss-role monsters in ordinary rooms do not count.
        boss: p.creature.resources['_boss'] !== undefined,
      })),
      chests: plan.spawns
        .filter((s) => s.role === 'chest')
        .map((s, i) => ({ id: `chest_${i}`, pos: { ...s.pos }, opened: false })),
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
      shownHp: new Map(),
      shownDead: new Set(),
      shownActive: null,
      lastHitBy: '',
      fallen: new Set(),
      prepared: [],
      scouted: new Set(),
      ghosted: new Set(),
      entityVisible: new Map(),
      finished: false,
    };
    const state = this.state;
    state.stairsOpen = !state.monsters.some((m) => m.boss);
    state.companion = makeCompanionRuntime(state, run.companion);
    if (state.revealAll) state.seen.fill(1);

    this.ctx = this.makeCtx();
    const playback = (this.playback = new Playback(this.ctx));
    this.explore = new Explore(this.ctx, { beginCombat: (m) => this.combat.begin(m), play: (events) => this.playback.play(events) });
    this.combat = new CombatController(this.ctx, playback, this.attempt, () => undefined);

    await renderer.loadFloor(plan);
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
    renderer.spawnEntity('player', shown.visual, state.player.pos, { faction: 'player', size: shown.size });
    renderer.setEntityState('player', lookOf(state.player));
    state.entityVisible.set('player', true);
    if (state.companion) {
      const c = state.companion.creature;
      renderer.spawnEntity('companion', c.visual, c.pos, { faction: 'ally', size: c.size });
      // A dispersed companion is spawned hidden: a long rest on this floor brings it back.
      if (state.companion.dispersed) renderer.setEntityState('companion', { dead: true, visible: false });
      state.entityVisible.set('companion', !state.companion.dispersed);
    }
    for (const m of state.monsters) {
      const c = m.creature;
      renderer.spawnEntity(c.id, c.visual, c.pos, { faction: c.faction, size: c.size });
      renderer.setEntityState(c.id, { visible: false, hpFraction: 1 });
      state.entityVisible.set(c.id, false);
    }
    for (const ch of state.chests) {
      renderer.spawnEntity(ch.id, { model: 'chest' }, ch.pos, { faction: 'ally', size: 'small' });
      renderer.setEntityState(ch.id, { visible: false });
      state.entityVisible.set(ch.id, false);
    }
    (plan.restSpots ?? []).forEach((pos) => this.addRestSite(pos));
    this.ctx.reveal();
    renderer.followEntity('player');
    deps.audio.setAmbience(theme);
    ui.setLoading(null);
    ui.banner(`Floor ${depth}`, themeName);
    this.ctx.say(`Floor ${depth}: ${themeName}. ${THEMES[theme].tagline}`);
    this.entered = true;
    this.ctx.hud();
  }

  /** Place a rest site entity on a cell (the generator's spots, or a test's). */
  addRestSite(pos: GridPos): void {
    const state = this.state;
    const id = `rest_${state.restSites.length}`;
    state.restSites.push({ id, pos: { ...pos }, used: false });
    this.deps.renderer.spawnEntity(id, { model: 'rest_site' }, pos, { faction: 'ally', size: 'small' });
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
        // Spell effects on the hero show on the figure: a new form (Polymorph), size, a see-through body, duplicates.
        const now = shownVisual(this.state.player);
        if (now.visual.model !== shownVisual(prev).visual.model) {
          this.deps.renderer.removeEntity('player');
          this.deps.renderer.spawnEntity('player', now.visual, this.state.player.pos, { faction: 'player', size: now.size });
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
    this.updateHints(model, busy);
    if (this.entered) this.lowHp.update(model, this.state);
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
    else this.state.prompt = text;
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
    const changed = !state.revealAll && revealFrom(state.seen, state.plan.kinds, state.nav, state.player.pos);
    if (changed || this.lastMask.length === 0) {
      this.lastMask = state.seen.slice();
      renderer.setRevealed(this.lastMask);
    }
    this.scout();
    for (const m of state.monsters) {
      // A creature down in a pit stays out of sight, whatever the fog says.
      if (state.fallen.has(m.creature.id)) continue;
      const seenNow = isSeen(state, m.creature.pos);
      setEntityVisible(this.ctx, m.creature.id, seenNow);
      // SCOUT: a group that is only heard shows as a faint silhouette in the fog (the fog itself is not lifted).
      const ghost = !seenNow && state.scouted.has(m.roomId) && !m.creature.dead && m.creature.hp > 0;
      if (ghost !== state.ghosted.has(m.creature.id)) {
        if (ghost) state.ghosted.add(m.creature.id);
        else state.ghosted.delete(m.creature.id);
        this.deps.renderer.setEntityState(m.creature.id, ghost ? { visible: true, silhouette: SCOUT.veil } : { silhouette: 1 });
      }
    }
    for (const c of state.chests) setEntityVisible(this.ctx, c.id, isSeen(state, c.pos));
    for (const r of state.restSites) setEntityVisible(this.ctx, r.id, isSeen(state, r.pos));
    detectTraps(this.ctx);
    if (!state.restSpotted && state.restSites.some((r) => isSeen(state, r.pos))) {
      state.restSpotted = true;
      this.ctx.say('A safe place to rest.');
    }
  }

  /**
   * SCOUT (src/rules/stealth.ts): a group that has not noticed the hero is announced, once, and shown as silhouettes when one of
   * its members is within AGGRO range + extra from passive Perception, by path (doorways open, walls not).
   */
  private scout(): void {
    const state = this.state;
    if (state.mode !== 'explore' || this.deps.options.peace) return;
    const range = AGGRO_RANGE + scoutExtra(heroStealthProfile(state.pc).passivePerception);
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
      this.ctx.say(scoutLine(group.map((m) => m.creature.name), group.some((m) => m.boss)));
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
    const r = this.deps.renderer;
    r.setHighlights([]);
    r.followEntity(null);
    r.removeEntity('player');
    if (this.state.companion) r.removeEntity('companion');
    for (const m of this.state.monsters) r.removeEntity(m.creature.id);
    for (const c of this.state.chests) r.removeEntity(c.id);
    for (const rs of this.state.restSites) r.removeEntity(rs.id);
    for (const t of this.state.traps) showTrap(this.ctx, t, true);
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
          help: this.state.help,
          speed: this.state.speed,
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
        } else if (result.type === 'howToPlay') {
          await this.deps.ui.showHowToPlay();
          continue;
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
    else this.deps.audio.play(intent.type === 'setQuickSlot' ? 'uiClick' : intent.type === 'read' ? 'levelUp' : 'uiConfirm');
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
