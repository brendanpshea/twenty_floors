import type { GameAudio, SfxId } from '../../audio';
import type {
  CellHighlight,
  CharacterBuild,
  AnimationSpeed,
  CreationOptions,
  FloorPlan,
  GearIntent,
  GearModel,
  GameUi,
  LootEvent,
  GridPos,
  HelpMode,
  HintRequest,
  HubIntent,
  HubModel,
  HudModel,
  MenuResult,
  PickResult,
  QualityLevel,
  Renderer3D,
  UiIntent,
  PuzzleRequest,
  PuzzleResult,
  VisualEffect,
} from '../../core/types';
import type { CageChoice, CageOfferInfo, NpcTalkInfo, TalkChoice, TalkOfferInfo, ParleyOfferInfo, ParleyRequest, ParleyResult, SaveSlotView, TitleChoice, VictorySummary } from '../../core/types';
import type { GameDeps, GameOptions, StorageLike } from '../deps';
import { quickBuild } from '../quickBuild';

/** A renderer that resolves instantly and records misuse (calls about entities that do not exist). */
export class FakeRenderer implements Renderer3D {
  entities = new Map<string, { pos: GridPos; visible: boolean; dead: boolean; silhouette?: number }>();
  plans: FloorPlan[] = [];
  errors: string[] = [];
  calls = 0;
  highlights: CellHighlight[] = [];
  revealed: Uint8Array = new Uint8Array(0);
  quality: QualityLevel = 'medium';
  following: string | null = null;
  floats: { text: string; style: string; at?: string }[] = [];
  /** Speech bubbles shown, in order. */
  speech: { at: string; text: string }[] = [];
  pickCb: (p: PickResult) => void = () => undefined;
  hoverCb: (p: PickResult) => void = () => undefined;
  /** The camera yaw keyboard steps are relative to, and the cursor the game asked for. */
  yaw = 0;
  cursor = '';
  cameraYaw(): number {
    return this.yaw;
  }
  setCursor(c: string): void {
    this.cursor = c;
  }

  private need(id: string, what: string): void {
    this.calls++;
    if (!this.entities.has(id)) this.errors.push(`${what}: unknown entity ${id}`);
  }

  async loadFloor(plan: FloorPlan): Promise<void> {
    this.plans.push(plan);
  }
  /** The model each entity was spawned with. */
  models = new Map<string, string>();
  spawnEntity(id: string, visual: unknown, pos: GridPos): void {
    this.calls++;
    this.models.set(id, (visual as { model?: string } | undefined)?.model ?? '');
    if (this.entities.has(id)) this.errors.push(`spawnEntity: duplicate ${id}`);
    this.entities.set(id, { pos: { ...pos }, visible: true, dead: false });
  }
  removeEntity(id: string): void {
    this.need(id, 'removeEntity');
    this.entities.delete(id);
  }
  async moveEntity(id: string, path: GridPos[]): Promise<void> {
    this.need(id, 'moveEntity');
    const e = this.entities.get(id);
    const end = path[path.length - 1];
    if (e && end) e.pos = { ...end };
  }
  /** The off-interface hazard effects of the real renderer (makeHarness can take them away to test the fallback). */
  drops: { id: string; into: string }[] = [];
  rises: { id: string; at: GridPos }[] = [];
  async dropEntity(id: string, into: 'fall' | 'lava'): Promise<void> {
    this.need(id, 'dropEntity');
    this.drops.push({ id, into });
    const e = this.entities.get(id);
    if (e) e.visible = false;
  }
  async riseEntity(id: string, at: GridPos): Promise<void> {
    this.need(id, 'riseEntity');
    this.rises.push({ id, at: { ...at } });
    const e = this.entities.get(id);
    if (e) {
      e.pos = { ...at };
      e.visible = true;
    }
  }
  /** The locked door's cells while it is shown (null: none, or opened). */
  gate: GridPos[] | null = null;
  setGate(cells: readonly GridPos[] | null): void {
    this.gate = cells ? cells.map((c) => ({ ...c })) : null;
  }
  /** Entities put somewhere without walking (teleports, spawns), in order. */
  placed: string[] = [];
  placeEntity(id: string, pos: GridPos): void {
    this.need(id, 'placeEntity');
    this.placed.push(id);
    const e = this.entities.get(id);
    if (e) e.pos = { ...pos };
  }
  anims: { id: string; anim: string; facing?: GridPos }[] = [];
  async playAnim(id: string, anim: string, opts?: { facing?: GridPos }): Promise<void> {
    this.need(id, 'playAnim');
    this.anims.push(opts?.facing ? { id, anim, facing: opts.facing } : { id, anim });
  }
  /** The lasting condition and buff markers each entity currently wears (see Renderer3D.setEntityState). */
  statuses = new Map<string, string[]>();
  /** Entities that wear the gold key glint right now (the key-carrier; the hero while holding the key up). */
  keyed = new Set<string>();
  /** Every change of the key glint, in order ("m_1_0:on", "player:off"). */
  keyEvents: string[] = [];
  /** The badge over each attackable object right now ('hatch:3', 'seal', 'anchor'); absent: none. */
  badges = new Map<string, string>();
  /** Floor decals left so far (what a broken object leaves, a dead monster's remains), in order. */
  decals: { id: string; at: GridPos }[] = [];
  addDecal(id: string, at: GridPos): void {
    this.decals.push({ id, at: { ...at } });
  }
  setEntityState(id: string, state: { visible?: boolean; dead?: boolean; silhouette?: number; statuses?: string[]; keyed?: boolean; breath?: boolean; badge?: string | null; aloft?: boolean }): void {
    this.need(id, 'setEntityState');
    if (state.badge !== undefined) {
      if (state.badge) this.badges.set(id, state.badge);
      else this.badges.delete(id);
    }
    if (state.keyed !== undefined) {
      this.keyEvents.push(`${id}:${state.keyed ? 'on' : 'off'}`);
      if (state.keyed) this.keyed.add(id);
      else this.keyed.delete(id);
    }
    if (state.statuses !== undefined) this.statuses.set(id, [...state.statuses]);
    const e = this.entities.get(id);
    if (!e) return;
    if (state.visible !== undefined) e.visible = state.visible;
    if (state.dead !== undefined) e.dead = state.dead;
    if (state.silhouette !== undefined) e.silhouette = state.silhouette;
  }
  floatText(at: string | GridPos, text: string, style: string): void {
    if (typeof at === 'string') this.need(at, 'floatText');
    this.floats.push(typeof at === 'string' ? { text, style, at } : { text, style });
  }
  say(entityId: string, text: string): void {
    this.need(entityId, 'say');
    this.speech.push({ at: entityId, text });
  }
  setHighlights(cells: CellHighlight[]): void {
    this.highlights = cells;
  }
  setRevealed(mask: Uint8Array): void {
    this.revealed = mask;
  }
  focusCamera(): void {}
  followEntity(id: string | null): void {
    if (id !== null) this.need(id, 'followEntity');
    this.following = id;
  }
  onPick(cb: (p: PickResult) => void): void {
    this.pickCb = cb;
  }
  onHover(cb: (p: PickResult) => void): void {
    this.hoverCb = cb;
  }
  setQuality(level: QualityLevel): void {
    this.quality = level;
  }
  /** Effects played, in order (the game does not send any yet). */
  effects: VisualEffect[] = [];
  async playEffect(effect: VisualEffect): Promise<void> {
    this.effects.push(effect);
  }
  animationSpeed: AnimationSpeed = 'normal';
  setAnimationSpeed(speed: AnimationSpeed): void {
    this.animationSpeed = speed;
  }
  start(): void {}
  stop(): void {}
  dispose(): void {}
}

export interface FakeUiScript {
  /** Title picks, in order. A bare 'new' or 'continue' means slot 1. */
  title?: (TitleChoice | 'new' | 'continue')[];
  /** Per showCreation call: 'back' leaves to the title. Default: build the hero. */
  creation?: ('back' | 'ok')[];
  death?: ('retry' | 'quit')[];
  /** Per showVictory call: 'new' starts a new run in the slot. Default: back to the title. */
  victory?: ('new' | 'title')[];
  /** Called for every hub model; return the intents to send, in order. */
  hub?: (model: HubModel) => HubIntent[];
  menu?: MenuResult[];
  /** Called for every inventory the bag opens; return the intents to send, in order. */
  inventory?: (model: GearModel) => GearIntent[];
  /** Answers to confirm() questions, in order; the default is to confirm. */
  confirm?: { ok: boolean; remember: boolean; alt?: boolean }[];
  /** Results of lock puzzles, in order; the default is solved for silver. */
  puzzle?: PuzzleResult[];
  /** The answer to the help-mode question (default 'standard'). */
  help?: HelpMode;
  /** Parley: the choices on the offer card and the results of the games, in order. Setting it makes the fake offer parleys (absent: it never does, the fight begins as before). */
  parley?: { choice?: ('fight' | 'play')[]; result?: ParleyResult[] };
  /** Disguise talk: the choices on the talk card, in order (absent: the fake never offers it). */
  talk?: { choice?: TalkChoice[] };
  /** Locked cage card: the choices, in order (absent: the fake never offers it). */
  cage?: { choice?: CageChoice[] };
  /** Conversation cards: the option ids chosen, in order, then 'leave' (absent: no character turns up). */
  npc?: string[];
}

export class FakeUi implements GameUi {
  huds: HudModel[] = [];
  onHud: (m: HudModel) => void = () => undefined;
  banners: string[] = [];
  /** Every loot pop-up event, in order. */
  loots: LootEvent[] = [];
  hubModels: HubModel[] = [];
  deaths: { depth: number; killedBy: string }[] = [];
  victories = 0;
  titles = 0;
  hudHidden = false;
  loading: string | null = null;
  intentCb: (i: UiIntent) => void = () => undefined;
  /** Called when the title screen is requested after the script ran out. */
  onIdle: () => void = () => undefined;

  /** Every parley offer card and every knights and knaves game put to the player (set only when the script has `parley`). */
  offers: ParleyOfferInfo[] = [];
  games: ParleyRequest[] = [];
  parleyOffer?: GameUi['parleyOffer'];
  /** Every disguise talk card put to the player (set only when the script has `talk`). */
  talkOffers: TalkOfferInfo[] = [];
  talkOffer?: GameUi['talkOffer'];
  /** Every locked cage card put to the player (set only when the script has `cage`). */
  cageOffers: CageOfferInfo[] = [];
  cageOffer?: GameUi['cageOffer'];
  /** Every conversation card shown (set only when the script has `npc`). */
  npcCards: NpcTalkInfo[] = [];
  npcTalk?: GameUi['npcTalk'];
  playParley?: GameUi['playParley'];

  constructor(
    public script: FakeUiScript = {},
    private build: () => CharacterBuild = quickBuild,
  ) {
    if (script.npc) {
      this.npcTalk = async (info) => {
        this.npcCards.push(info);
        return this.script.npc?.shift() ?? 'leave';
      };
    }
    if (script.cage) {
      this.cageOffer = async (info) => {
        this.cageOffers.push(info);
        return this.script.cage?.choice?.shift() ?? { kind: 'leave' };
      };
    }
    if (script.talk) {
      this.talkOffer = async (info) => {
        this.talkOffers.push(info);
        return this.script.talk?.choice?.shift() ?? { kind: 'fight' };
      };
    }
    if (script.parley) {
      this.parleyOffer = async (info) => {
        this.offers.push(info);
        return this.script.parley?.choice?.shift() ?? 'fight';
      };
      this.playParley = async (req) => {
        this.games.push(req);
        return this.script.parley?.result?.shift() ?? { solved: true, hintsUsed: 0, seconds: 20, backedOut: false };
      };
    }
  }

  get hud(): HudModel | undefined {
    return this.huds[this.huds.length - 1];
  }

  /** The slots the title showed, each time. */
  titleSlots: SaveSlotView[][] = [];
  async showTitle(opts: { slots: SaveSlotView[]; confirmAction?: (c: TitleChoice) => Promise<boolean> }): Promise<TitleChoice> {
    this.titles++;
    this.titleSlots.push(opts.slots);
    for (;;) {
      const next = this.script.title?.shift();
      if (!next) break;
      const choice: TitleChoice = typeof next === 'string' ? { action: next, slot: 1 } : next;
      // Like the real title: new and delete resolve only once confirmed; otherwise the next pick is taken.
      if (choice.action !== 'continue' && opts.confirmAction && !(await opts.confirmAction(choice))) continue;
      return choice;
    }
    this.onIdle();
    return new Promise<never>(() => undefined);
  }
  async showCreation(_options: CreationOptions): Promise<CharacterBuild | null> {
    this.creations++;
    if (this.script.creation?.shift() === 'back') return null;
    return this.build();
  }
  creations = 0;
  setHud(model: HudModel): void {
    this.hudHidden = false;
    this.huds.push(model);
    this.onHud(model);
    if (this.huds.length > 400) this.huds.splice(0, 200);
  }
  hideHud(): void {
    this.hudHidden = true;
  }
  onIntent(cb: (i: UiIntent) => void): void {
    this.intentCb = cb;
  }
  async showHub(model: HubModel, onIntent: (intent: HubIntent) => HubModel): Promise<void> {
    this.hubModels.push(model);
    let m = model;
    for (const intent of this.script.hub?.(model) ?? []) {
      m = onIntent(intent);
      this.hubModels.push(m);
    }
    onIntent({ type: 'descend' });
  }
  async showDeath(info: { depth: number; killedBy: string }): Promise<'retry' | 'quit'> {
    this.deaths.push(info);
    return this.script.death?.shift() ?? 'quit';
  }
  /** What the victory screen was shown (the run summary included). */
  victoryInfos: { floorsCleared: number; summary?: VictorySummary }[] = [];
  async showVictory(info: { floorsCleared: number; summary?: VictorySummary }): Promise<'new' | 'title'> {
    this.victories++;
    this.victoryInfos.push(info);
    return this.script.victory?.shift() ?? 'title';
  }
  epitaphs: ({ text: string; attribution: string } | undefined)[] = [];
  banner(text: string, _subtext?: string, epitaph?: { text: string; attribution: string }): void {
    this.banners.push(text);
    this.epitaphs.push(epitaph);
  }
  loot(event: LootEvent): void {
    this.loots.push(event);
  }
  /** Out-of-view action toasts shown, in order. */
  actionToasts: { text: string; defId?: string; id?: string; depth?: number }[] = [];
  actionToast(toast: { text: string; defId?: string; id?: string; depth?: number }): void {
    this.actionToasts.push(toast);
  }
  setLoading(message: string | null): void {
    this.loading = message;
  }
  /** How many times the pause menu was opened. */
  menusShown = 0;
  async showMenu(): Promise<MenuResult> {
    this.menusShown++;
    return this.script.menu?.shift() ?? { type: 'resume' };
  }
  /** Every model the in-dungeon inventory showed (the opening one, then one per change). */
  inventoryModels: GearModel[] = [];
  /** Whether the inventory is open right now. */
  inventoryOpen = false;
  async showInventory(model: GearModel, onIntent: (intent: GearIntent) => GearModel): Promise<void> {
    this.inventoryOpen = true;
    this.inventoryModels.push(model);
    for (const intent of this.script.inventory?.(model) ?? []) this.inventoryModels.push(onIntent(intent));
    this.inventoryOpen = false;
  }
  async showHelpChoice(): Promise<HelpMode> {
    return this.script.help ?? 'standard';
  }
  confirms: unknown[] = [];
  async confirm(q?: unknown): Promise<{ ok: boolean; remember: boolean; alt?: boolean }> {
    this.confirms.push(q);
    return this.script.confirm?.shift() ?? { ok: true, remember: false };
  }
  hints: HintRequest[] = [];
  showHint(hint: HintRequest): void {
    this.hints.push(hint);
  }
  clearHint(): void {}
  howToCalls: ({ controls?: boolean } | undefined)[] = [];
  async showHowToPlay(opts?: { controls?: boolean }): Promise<void> {
    this.howToCalls.push(opts);
  }
  /** Every lock puzzle that was put to the player. */
  puzzles: PuzzleRequest[] = [];
  async playPuzzle(req: PuzzleRequest): Promise<PuzzleResult> {
    this.puzzles.push(req);
    return this.script.puzzle?.shift() ?? { outcome: 'solved', grade: 'silver', seconds: 20, mistakes: 0, hintsUsed: 0, moves: 0 };
  }
}

/** Records every sound the game asked for. */
export class FakeAudio implements GameAudio {
  plays: SfxId[] = [];
  ambience: string | null = null;
  combat = false;
  muted = false;
  unlocked = false;
  unlock(): void {
    this.unlocked = true;
  }
  play(id: SfxId): void {
    this.plays.push(id);
  }
  setAmbience(theme: string | null): void {
    this.ambience = theme;
  }
  setCombat(active: boolean): void {
    this.combat = active;
  }
  moment = 'explore';
  setMoment(m: string): void {
    this.moment = m;
  }
  onNowPlaying(): () => void {
    return () => undefined;
  }
  musicPanel(): null {
    return null;
  }
  setMuted(m: boolean): void {
    this.muted = m;
  }
  isMuted(): boolean {
    return this.muted;
  }
  setVolume(): void {}
  dispose(): void {}
}

export class MemoryStorage implements StorageLike {
  data = new Map<string, string>();
  get(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  set(key: string, value: string): void {
    this.data.set(key, value);
  }
  remove(key: string): void {
    this.data.delete(key);
  }
}

export interface Harness {
  renderer: FakeRenderer;
  ui: FakeUi;
  audio: FakeAudio;
  storage: MemoryStorage;
  deps: GameDeps;
}

export function makeHarness(options: GameOptions = {}, script: FakeUiScript = {}, extras: { hazardFx?: boolean } = {}): Harness {
  const renderer = new FakeRenderer();
  if (extras.hazardFx === false) {
    // An older renderer without the drop and rise effects: the game falls back to hiding and placing.
    (renderer as { dropEntity?: unknown }).dropEntity = undefined;
    (renderer as { riseEntity?: unknown }).riseEntity = undefined;
  }
  const ui = new FakeUi(script);
  const audio = new FakeAudio();
  const storage = new MemoryStorage();
  let seed = 100;
  const deps: GameDeps = {
    renderer,
    ui,
    audio,
    storage,
    delay: () => Promise.resolve(),
    newSeed: () => seed++,
    options,
  };
  return { renderer, ui, audio, storage, deps };
}

/** Let queued promise callbacks run until `cond` holds (or give up). */
export async function until(cond: () => boolean, maxTurns = 200000): Promise<boolean> {
  for (let i = 0; i < maxTurns; i++) {
    if (cond()) return true;
    await Promise.resolve();
    if (i % 1000 === 999) await new Promise((r) => setTimeout(r, 0));
  }
  return cond();
}
