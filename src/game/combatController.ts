import { objectsInRooms } from './objects';
import { blastZone, objectBurst } from '../rules/objects';
import { cancelHow, onInputChange, tapWord, usesPointer } from '../input/device';
import type { ActionDef, CellHighlight, CombatApi, CombatBeginOptions, Command, CompanionStance, GameEvent, GridPos, PickResult, RiderPolicy } from '../core/types';
import {
  SHOVE_PUSH_ID,
  SHOVE_TRIP_ID,
  advise,
  attacksLeft,
  createCombat,
  createPartyDriver,
  exposedToPush,
  expertPolicy,
  foeStealthProfile,
  heroStealthProfile,
  heroVanishStealth,
  planPush,
  playerPolicy,
  type PushPlan,
  resolveStealth,
  preparedPlanner,
  isDispersed,
  syncCompanion,
  syncFromCreature,
  applyFightRegen,
  magicalCunning,
  perksOf,
  carryOver,
} from '../rules';
import type { PartyDriver } from '../rules';
import { theName, type BossFamily } from '../rules/bossNames';
import { INTRO_MS, buildBossIntro, introSeenBefore } from './bossIntro';

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
import { cellDistance } from './fog';
import type { MonsterState, SessionCtx } from './floorState';
import { blockedAt, isEntityVisible, samePos } from './floorState';
import { companionSpot, rebuildCompanion } from './party';
import { navFor, trapInfoAt } from './traps';
import { hazardInfoAt } from './hazards';
import { Prefs } from './prefs';
import type { Playback } from './playback';
import { fightFingerprint } from './resume';
import { buildObjective } from '../rules/objectives';
import { escapeSpec, escaperId, settleEscape } from './escape';
import { markBodies } from './search';
import { settleKey } from './lock';
import { offerMercy } from './mercy';
import { landlordAmong, landlordOffer, settleQuest } from './npc';
import { CAGE_BREAK_FLAG } from '../rules/cage';
import { afterFightAlly, openCarrier, parleyAllies, placeAlly, runParley } from './parley';
import { brawlers, runDisguiseTalk, settleBrawl, talkEligible, wakeIgnored } from './disguiseTalk';
import { FOUND_FLAG } from '../rules/disguise';
import type { FightOp, FightRecord } from './resume';

type Mode = 'move' | 'target' | 'point';

/** The single action-bar entry that stands for Shove: Push and Shove: Trip (see HudModel and selectAction). */
export const SHOVE_ID = 'shove';

/** Pause lengths, in ms. The injected `delay` makes tests instant. */
const PAUSE = { intro: 650, betweenTurns: 140, autoEnd: 700 } as const;

/** The whole fight: player input while it is the hero's turn, enemy turns, playback, the end. */
export class CombatController {
  combat: CombatApi | null = null;
  mode: Mode = 'move';
  selectedActionId: string | null = null;
  previewActionId: string | null = null;
  /** True while events play or enemies act: input is ignored. */
  busy = false;
  private reach: Map<string, number> = new Map();
  private hoverCell: GridPos | null = null;
  private targetable: string[] = [];
  private autoEndToken = 0;
  private fightNo = 0;
  private hoverEnt: string | null = null;
  /** Monsters that have already been in a fight with the hero on this floor: they know where it is (no new Stealth contest). */
  private readonly alerted = new Set<string>();
  /** Walks the hero away from a group it talked to and backed off from (set by the session: Explore.retreatFrom). */
  retreat: ((ids: string[]) => Promise<boolean>) | null = null;
  private talkNo = 0;
  /** Plays the companion's and the monsters' turns (the stance can change mid-fight). */
  private driver: PartyDriver | null = null;
  /**
   * The fight in progress as the mid-floor snapshot stores it (src/game/resume.ts): who joined, and every command the
   * player gave since. Null between fights.
   */
  record: FightRecord | null = null;
  /** Called as a fight begins, before anything about the floor changes (the session snapshots the floor then). */
  beforeBegin: ((monsterIds: string[]) => void) | null = null;
  /** Called after each player command is executed (before it plays): the session writes the snapshot. */
  afterCommand: (() => void) | null = null;
  /** The prompt to show while aiming, so it can come back after an area warning. */
  private pointPrompt: string | null = null;
  private areaWarning = '';
  /** Builds the aiming prompt in the wording of the device in use; re-shown when the player switches between touch, mouse and keyboard mid-aim. */
  private aimPrompt: (() => string) | null = null;
  private readonly offInput = onInputChange(() => {
    if (!this.aimPrompt || this.areaWarning !== '' || (this.mode !== 'target' && this.mode !== 'point')) return;
    const text = this.aimPrompt();
    if (this.mode === 'point') this.pointPrompt = text;
    this.ctx.prompt(text);
  });

  constructor(
    private readonly ctx: SessionCtx,
    private readonly playback: Playback,
    private readonly attempt: number,
    private readonly onEnded: () => void,
  ) {}

  /** The creatures the selected action can target right now (empty unless choosing a target). */
  get targetableIds(): readonly string[] {
    return this.mode === 'target' ? this.targetable : [];
  }

  get playerTurn(): boolean {
    const c = this.combat;
    return !!c && !c.isOver && c.activeId === 'player' && !this.busy;
  }

  // ----------------------------------------------------------- lifecycle

  /** Start a fight. Resolves when it is the player's first turn (or the fight is already over). */
  async begin(foes: MonsterState[]): Promise<void> {
    const { deps } = this.ctx;
    // Parley (src/game/parley.ts): a foe that talks may offer a game first. Won: it joins the hero, and only its guards are left to fight.
    this.busy = true;
    let monsters = foes;
    let at = this.ctx.state.player.pos;
    try {
      // Disguise talk (Warlock only, src/game/disguiseTalk.ts): a group that has not noticed the hero may be talked round before the fight.
      // Awaited only when he is there: every other fight begins in the same tick as before.
      const due = landlordAmong(this.ctx, foes) ? await landlordOffer(this.ctx, foes) : null;
      if (due) monsters = due;
      else if (talkEligible(this.ctx, foes, (id) => this.alerted.has(id))) {
        const talk = await runDisguiseTalk(this.ctx, foes, { rng: this.ctx.state.floorRng.fork(`talk:${this.attempt}:${this.talkNo++}`), ...(this.retreat ? { retreat: this.retreat } : {}) });
        monsters = talk.monsters;
        if (talk.kind === 'brawl') {
          // The talked-to group fights the other one on the hero's side of the engine; nobody there is surprised (the fight is not about the hero).
          for (const m of monsters) this.alerted.add(m.creature.id);
          at = monsters[0]?.creature.pos ?? at;
        }
      }
      // Only a fight with an open parley waits here: any other fight starts in the same tick, as it always did.
      if (monsters.length > 0 && openCarrier(this.ctx, monsters)) monsters = (await runParley(this.ctx, monsters)).monsters;
    } catch (err) {
      console.warn('The parley failed', err);
    }
    // Groups told to ignore the hero wake for a fight near them (noise) and join it, alerted.
    if (monsters.length > 0) {
      const w = wakeIgnored(this.ctx, monsters, at);
      if (w.woke.length > 0) {
        monsters = w.monsters;
        for (const m of w.woke) this.alerted.add(m.creature.id);
        this.ctx.say('The ones you talked to wake and join in.');
      }
    }
    if (monsters.length === 0) {
      this.busy = false;
      this.ctx.prompt(undefined);
      this.ctx.hud();
      return;
    }
    this.beforeBegin?.(monsters.map((m) => m.creature.id));
    this.record = { monsters: monsters.map((m) => m.creature.id), ops: [] };
    this.busy = true;
    this.ctx.prompt(undefined);
    deps.renderer.setHighlights([]);
    deps.ui.banner('Combat!');
    this.ctx.say('Combat begins.');
    const esc = this.ctx.state.escape;
    const atCoffin = esc?.plan.kind === 'vampire' && esc.escaped && !esc.met && monsters.some((m) => m.creature.id === escaperId(esc));
    const { combat, beginOptions, boss } = this.setupFight(monsters);
    this.ctx.barks?.objectsAtStart(
      combat.objects().filter((o) => !o.dead && o.object).map((o) => ({ cls: (o.object as { cls: string }).cls, pos: o.pos })),
      monsters.filter((m) => !m.creature.dead).map((m) => ({ pos: m.creature.pos })),
    );
    if (atCoffin) this.ctx.barks?.escape('coffinArrive');
    // The fight is on: snapshot it now (a reload during the intro rebuilds it, it does not undo it).
    this.afterCommand?.();
    const intro = !!boss && !deps.options.autoplay && typeof deps.ui.bossIntro === 'function';
    if (!intro) this.frameOpening(monsters);
    try {
      if (boss) deps.audio.setMoment(this.ctx.state.depth >= 20 ? 'finale' : 'boss'); // music hook: the boss track starts with the intro
      if (boss && intro) await this.bossIntro(boss, monsters);
      await deps.delay(PAUSE.intro);
      if (boss) this.ctx.prompt(`Boss: ${boss.creature.name}`, 6000);
      await this.playback.play(combat.begin(beginOptions));
      // Ambush (house rule): the hero's free turn comes first.
      if (combat.ambushTurn) deps.ui.banner('Ambush! Pick a target.');
      await this.advance();
    } catch (err) {
      this.fail(err);
    } finally {
      this.busy = false;
      this.afterGate();
    }
  }

  /**
   * The boss intro (HOUSE RULE): the camera starts on the hero, pans to the boss and holds while a banner shows its portrait, name,
   * epithet and a line until the player dismisses it. A family already seen this run gets the short one with no pan. Then the opening frame.
   */
  private async bossIntro(boss: MonsterState, monsters: MonsterState[]): Promise<void> {
    const { state, deps } = this.ctx;
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const info = buildBossIntro(state, boss);
    const short = introSeenBefore(state.runSeed, info.family as BossFamily);
    const still = short || reduced;
    try {
      const done = deps.ui.bossIntro?.(info, { short, reducedMotion: reduced }) ?? Promise.resolve();
      if (!still) {
        deps.renderer.focusCamera(state.player.pos, { instant: true });
        deps.delay(INTRO_MS.panDelay)
          .then(() => deps.renderer.focusCamera(boss.creature.pos))
          .catch(() => undefined);
      } else deps.renderer.focusCamera(boss.creature.pos, { instant: reduced });
      await done; // held until the player dismisses it (click, tap, Enter, Space, Esc or the Fight button)
    } catch {
      /* the intro is a flourish: never let it stop the fight */
    }
    deps.ui.bossIntroEnd?.();
    this.frameOpening(monsters);
  }

  /**
   * The opening frame: the camera eases out to take in the hero, the companion and every hostile the hero can see (it does not
   * otherwise move when a fight starts, so an enemy past the edge of the view would stay unseen).
   */
  private frameOpening(monsters: MonsterState[]): void {
    const { state, deps } = this.ctx;
    if (typeof deps.renderer.frameCombat !== 'function') return;
    const ids = ['player'];
    if (state.companion && !state.companion.dispersed) ids.push('companion');
    for (const m of monsters) if (!m.creature.dead && m.creature.hp > 0 && (state.entityVisible.get(m.creature.id) ?? isEntityVisible(state, m.creature.id))) ids.push(m.creature.id);
    deps.renderer.frameCombat(ids);
    this.playback.openingFrame = true;
  }

  /**
   * Everything about starting a fight that changes the game (no sound, no pauses): the companion's place, the rolls for
   * stealth and surprise, prepared spells, the engine. Shared by a fight as it begins and one rebuilt after a reload.
   */
  private setupFight(monsters: MonsterState[]): { combat: CombatApi; beginOptions: CombatBeginOptions; boss: MonsterState | undefined } {
    const { state } = this.ctx;
    state.mode = 'combat';
    state.targetId = null;
    state.summons.length = 0;
    this.mode = 'move';
    this.selectedActionId = null;
    // A dispersed companion is away until a long rest: not placed, not in the initiative.
    const comp = state.companion && !state.companion.dispersed ? state.companion : null;
    if (comp) this.placeCompanion();
    // Attackable objects of the rooms the monsters stand in join the fight (they take no turn: src/core/objects.ts).
    const objs = objectsInRooms(state.objects, new Set(monsters.map((m) => m.roomId))).map((o) => o.creature);
    // The talker that won the hero's game fights beside it for the rest of the floor (src/game/parley.ts).
    placeAlly(this.ctx);
    const allies = parleyAllies(state);
    const fighters = [state.player, ...(comp ? [comp.creature] : []), ...allies.map((a) => a.creature), ...brawlers(this.ctx).map((m) => m.creature), ...monsters.map((m) => m.creature), ...objs];
    this.driver = createPartyDriver(comp?.state.stance ?? 'close');
    const rng = state.floorRng.fork(`combat:${this.attempt}:${this.fightNo++}`);
    // Stealth and surprise, rolled once as the encounter starts (src/rules/stealth.ts), from its own fork of the floor's rng.
    const contest = resolveStealth(
      state.floorRng.fork(`stealth:${this.attempt}:${this.fightNo}`),
      heroStealthProfile(state.pc, state.player.name),
      monsters.filter((m) => !m.creature.dead && m.creature.hp > 0).map((m) => foeStealthProfile(m.creature, m.def, m.boss, this.alerted.has(m.creature.id))),
      comp ? [comp.creature.id] : [],
    );
    // A fight objective of the room (src/rules/objectives.ts), from the floor's plan: taken before these monsters count as having fought.
    const objective = buildObjective(state.plan, state.nav, state.objectives, monsters, state.monsters, (c) => this.alerted.has(c.id)) ?? undefined;
    for (const m of monsters) this.alerted.add(m.creature.id);
    const preparedNow = state.prepared;
    state.prepared = []; // used up by this fight
    const escape = escapeSpec(state, monsters);
    const combat = createCombat(fighters, state.nav, rng, { depth: state.depth, exit: state.plan.entrance, traps: state.traps, intimidationDc: perksOf(state.pc).intimidationDc, morale: true, heroStealth: heroVanishStealth(state.pc), ...(objective ? { objective } : {}), ...(escape ? { escape } : {}) });
    this.combat = combat;
    state.shownHp.clear();
    state.shownDead.clear();
    for (const c of fighters) {
      state.shownHp.set(c.id, c.hp);
      if (c.dead) state.shownDead.add(c.id);
    }
    state.shownActive = null;
    const boss = monsters.find((m) => m.creature.resources['_boss'] !== undefined);
    // HOUSE RULE (parley lost): the hero's party is Surprised and every foe acts before it in the first round.
    const foundOut = monsters.find((m) => m.creature.resources[FOUND_FLAG] !== undefined);
    const lostGame = state.parley?.surprise === true || foundOut !== undefined;
    const surpriseBy = state.parley?.surprise === true ? (state.parley.carrierId as string) : (foundOut?.creature.id as string);
    // HOUSE RULE (Break it, src/game/cage.ts): the cage was smashed open between fights, so the hero's side takes the first turn (the Ambush turn).
    const cageBreak = monsters.some((m) => m.creature.resources[CAGE_BREAK_FLAG] !== undefined);
    const beginOptions: CombatBeginOptions = {
      surprised: lostGame ? [...contest.surprised, 'player', ...(comp ? [comp.creature.id] : [])] : contest.surprised,
      heroUnseen: lostGame ? false : contest.heroUnseen,
      ...((contest.heroUnseen || cageBreak) && !lostGame ? { ambush: true } : {}),
      ...(lostGame ? { ambushBy: surpriseBy, foesFirst: true } : contest.ambush?.success ? { ambushBy: contest.ambush.id } : {}),
      notes: lostGame ? [] : cageBreak ? [...contest.lines, 'The cage breaks open. You strike first.'] : contest.lines,
      // HOUSE RULE (Prepared Hunter): spells cast before the fight take effect first (even if the hero is Surprised: they were already up).
      ...(preparedNow.length > 0 ? { precast: preparedPlanner(preparedNow) } : {}),
      ...(state.pc.summons ? { carried: state.pc.summons } : {}),
    };
    return { combat, beginOptions, boss };
  }

  // ------------------------------------------------------------- resume

  /** What the snapshot keeps of the controller between fights: fights begun (each forks the rng) and monsters that know the hero. */
  memory(): { fightNo: number; alerted: string[] } {
    return { fightNo: this.fightNo, alerted: [...this.alerted] };
  }

  /** Monsters that are awake and know where the hero is (a loud cage opening, src/game/cage.ts): no Stealth contest against them. */
  markAlerted(ids: readonly string[]): void {
    for (const id of ids) this.alerted.add(id);
  }

  restoreMemory(m: { fightNo: number; alerted: string[] }): void {
    this.fightNo = Math.max(0, Math.floor(m.fightNo));
    this.alerted.clear();
    for (const id of m.alerted) this.alerted.add(id);
  }

  /** A stance or rider change while a fight is on: kept in the record, in order with the commands. */
  noteOp(op: FightOp): void {
    if (this.combat && this.record) this.record.ops.push(op);
  }

  /** The hero is down or dead. */
  get heroDown(): boolean {
    const p = this.ctx.state.player;
    return p.dead || p.hp <= 0 || p.downed !== undefined;
  }

  /**
   * Rebuild a fight after a reload: begin it as it began (the floor was restored to that moment) and replay the player's
   * commands, and the turns of everyone else in between, with no animation. The engine is deterministic, so this is the
   * same fight, roll for roll. False when the replay does not match the fingerprint taken when the snapshot was written,
   * or fails. On success the fight stands where the snapshot left it; `continueResumed` then hands it to the player.
   */
  resume(monsters: MonsterState[], record: FightRecord, apply: { stance(s: CompanionStance): void; rider(id: string, policy: RiderPolicy): void }): boolean {
    const { state } = this.ctx;
    this.record = { monsters: [...record.monsters], ops: [] };
    const { combat, beginOptions } = this.setupFight(monsters);
    const driver = this.driver ?? createPartyDriver('close');
    const others = (): void => {
      for (let guard = 0; guard < 400 && !combat.isOver && combat.activeId !== 'player'; guard++) {
        this.playback.applySilently(driver.playTurn(combat, navFor(state, combat.creature(combat.activeId))));
      }
    };
    const check = record.check;
    const matches = (n: number): void => {
      if (check && check.n === n && fightFingerprint(combat) !== check.h) throw new Error(`The fight replay went another way after ${n} commands`);
    };
    try {
      this.playback.applySilently(combat.begin(beginOptions));
      others();
      record.ops.forEach((op, i) => {
        matches(i);
        this.record?.ops.push(op);
        if ('c' in op) {
          if (combat.isOver) throw new Error('A command after the end of the fight');
          const events = combat.execute(op.c);
          driver.noteHeroEvents(events);
          this.playback.applySilently(events);
          if (!combat.isOver && combat.activeId !== 'player') others();
        } else if ('stance' in op) {
          apply.stance(op.stance);
          driver.stance = op.stance;
        } else {
          apply.rider(op.rider, op.policy);
        }
      });
      matches(record.ops.length);
    } catch (err) {
      console.warn('Could not rebuild the fight', err);
      return false;
    }
    for (const c of combat.creatures()) {
      state.shownHp.set(c.id, Math.max(0, c.hp));
      if (c.dead) state.shownDead.add(c.id);
    }
    state.shownActive = combat.activeId;
    return true;
  }

  /** After `resume`: the hero's turn as it stood, or the end of the fight (victory, or the death flow). */
  async continueResumed(): Promise<void> {
    const combat = this.combat;
    if (!combat) return;
    this.busy = true;
    try {
      if (combat.isOver) await this.finishCombat();
      else if (combat.activeId === 'player') this.beginPlayerTurn();
      else await this.advance();
    } catch (err) {
      this.fail(err);
    } finally {
      this.busy = false;
      this.afterGate();
    }
  }

  /** Stop listening for input-device changes (a session thrown away before it was played). */
  detach(): void {
    this.offInput();
  }

  /** Whether this monster has been in a fight with the hero already (it is no longer unaware). */
  isAlerted(id: string): boolean {
    return this.alerted.has(id);
  }

  /** The stance the companion's driver is playing with (for tests and the HUD). */
  get driverStance(): CompanionStance | undefined {
    return this.driver?.stance;
  }

  setStance(stance: CompanionStance): void {
    if (this.driver) this.driver.stance = stance;
  }

  /** Put the companion on a free cell beside the hero (and off the hero's own cell) as the fight starts. */
  private placeCompanion(): void {
    const { state, deps } = this.ctx;
    const rt = state.companion;
    if (!rt) return;
    const c = rt.creature;
    const near = cellDistance(c.pos, state.player.pos) <= 2 && !samePos(c.pos, state.player.pos);
    const clash = state.monsters.some((m) => !m.creature.dead && samePos(m.creature.pos, c.pos));
    if (!near || clash) {
      const spot = companionSpot(state, state.player.pos, c.pos, 2) ?? companionSpot(state, state.player.pos, c.pos, 5);
      if (spot) {
        c.pos = spot;
        deps.renderer.placeEntity('companion', spot);
      }
    }
  }

  /** When the floor's boss has fallen: its hoard appears on the nearest free cell, with a flourish. */
  private dropBossChest(): void {
    const { state, deps } = this.ctx;
    if (state.chests.some((c) => c.boss)) return;
    const boss = state.monsters.find((m) => m.boss && m.creature.dead);
    if (!boss) return;
    const taken = (p: GridPos): boolean =>
      samePos(p, state.player.pos) ||
      (state.companion !== null && samePos(p, state.companion.creature.pos)) ||
      samePos(p, state.plan.exit) ||
      state.chests.some((c) => samePos(c.pos, p)) ||
      state.restSites.some((r) => samePos(r.pos, p)) ||
      state.monsters.some((m) => !m.creature.dead && m.creature.hp > 0 && samePos(m.creature.pos, p));
    let at: GridPos | null = null;
    for (let r = 0; r <= 8 && !at; r++) {
      for (let dy = -r; dy <= r && !at; dy++) {
        for (let dx = -r; dx <= r && !at; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const p = { x: boss.creature.pos.x + dx, y: boss.creature.pos.y + dy };
          if (state.nav.inBounds(p) && state.nav.isWalkable(p) && state.nav.hazardAt(p) === 'none' && !taken(p)) at = p;
        }
      }
    }
    if (!at) return;
    const id = 'chest_boss';
    state.chests.push({ id, pos: at, opened: false, boss: true });
    deps.renderer.spawnEntity(id, { model: 'chest_boss' }, at, { faction: 'ally', size: 'small' });
    // Spawned hidden, then shown with its arrival flourish.
    deps.renderer.setEntityState(id, { visible: false });
    deps.renderer.setEntityState(id, { visible: true });
    state.entityVisible.set(id, true);
    void deps.renderer.playAnim(id, 'cast', { facing: at });
    this.ctx.say(`${cap(theName(boss.creature))} drops its hoard.`);
    deps.renderer.focusCamera(at);
    void deps.delay(1600).then(() => {
      if (!state.finished && state.mode === 'explore') deps.renderer.followEntity('player');
    });
  }

  /**
   * After a won fight: store the companion's state as it is. No healing: its hit points carry over to the next fight,
   * and one that dropped to 0 HP stays dispersed (hidden, out of fights) until the next long rest.
   */
  private syncCompanionAfterFight(): void {
    const { state, deps } = this.ctx;
    const rt = state.companion;
    if (!rt || isDispersed(rt.state)) return;
    rt.state = syncCompanion(rt.state, rt.creature);
    rebuildCompanion(state);
    if (rt.dispersed) {
      deps.renderer.setEntityState('companion', { dead: true, visible: false, selected: false, targetable: false });
      state.entityVisible.set('companion', false);
    } else deps.renderer.setEntityState('companion', { selected: false, hpFraction: rt.creature.hp / rt.creature.maxHp });
  }

  /** Enemy turns until it is the player's turn again, or the fight ends. */
  private async advance(): Promise<void> {
    const combat = this.combat;
    if (!combat) return;
    const state = this.ctx.state;
    // Pace the enemies: a crowd in view acts in a quick run instead of a parade (see Playback.beginEnemyRound).
    const seenEnemies = combat.creatures().filter((c) => c.id !== 'player' && !c.dead && c.hp > 0 && isEntityVisible(state, c.id)).length;
    const driver = this.driver ?? createPartyDriver('close');
    this.playback.beginEnemyRound(seenEnemies);
    try {
      for (let guard = 0; guard < 400 && !combat.isOver && combat.activeId !== 'player'; guard++) {
        const actor = combat.activeId;
        const wasSeen = isEntityVisible(state, actor);
        await this.playback.play(driver.playTurn(combat, navFor(state, combat.creature(actor))));
        // No pause for a monster the hero never saw act.
        if (wasSeen || isEntityVisible(state, actor)) await this.ctx.deps.delay(this.playback.turnGap(PAUSE.betweenTurns));
      }
    } finally {
      this.playback.endEnemyRound();
    }
    if (combat.isOver) await this.finishCombat();
    else this.beginPlayerTurn();
  }

  private beginPlayerTurn(): void {
    this.mode = 'move';
    this.selectedActionId = null;
    this.previewActionId = null;
    this.refreshReach();
  }

  private async finishCombat(): Promise<void> {
    const { state, deps } = this.ctx;
    const combat = this.combat;
    if (!combat) return;
    this.setTargetable([]);
    deps.renderer.setHighlights([]);
    // Summoned creatures last one fight: their figures go with it (no body, no loot).
    for (const s of state.summons) {
      deps.renderer.removeEntity(s.id);
      state.entityVisible.delete(s.id);
    }
    state.summons.length = 0;
    for (const m of state.monsters) deps.renderer.setEntityState(m.creature.id, { selected: false });
    deps.renderer.setEntityState('player', { selected: false });
    state.pc = syncFromCreature(state.pc, state.player);
    // The hero's summon spells last up to an hour: 3 fights.
    const kept = carryOver(combat.creatures());
    if (kept) state.pc.summons = kept;
    else delete state.pc.summons;
    state.player.conditions = [];
    const comp = state.companion;
    const won = combat.winner === 'player' && state.player.hp > 0;
    const fought = this.record?.monsters ?? [];
    this.combat = null;
    this.record = null;
    state.shownHp.clear();
    state.shownDead.clear();
    state.shownActive = null;
    state.targetId = null;
    if (!won) {
      state.mode = 'explore';
      this.ctx.finish({ type: 'dead', killedBy: state.lastHitBy || 'the dungeon' });
      return;
    }
    state.mode = 'explore';
    // Ring of Regeneration: ten minutes pass in a fight, so hit points come back after each one won.
    const regen = applyFightRegen(state.pc, state.floorRng.fork(`fightRegen:${this.attempt}:${this.fightNo}`));
    if (regen.healed > 0) {
      state.pc = regen.pc;
      this.ctx.rebuildPlayer();
      this.ctx.say(`${state.pc.build.name} regenerates ${regen.healed} hit point${regen.healed === 1 ? '' : 's'}.`);
    }
    const cunning = magicalCunning(state.pc);
    if (cunning.slots > 0) {
      state.pc = cunning.pc;
      this.ctx.rebuildPlayer();
      this.ctx.say(`Magical Cunning: ${cunning.slots} Pact slot${cunning.slots === 1 ? '' : 's'} back.`);
    }
    if (comp) this.syncCompanionAfterFight();
    if (state.parley) state.parley.surprise = false;
    for (const m of state.monsters) delete m.creature.resources[CAGE_BREAK_FLAG];
    afterFightAlly(this.ctx);
    // Disguise talk: the brawlers that lived are foes again, in the room of the group they fought.
    settleBrawl(this.ctx, state.monsters.find((m) => m.creature.id === fought[0])?.roomId);
    this.dropBossChest();
    settleEscape(this.ctx);
    markBodies(this.ctx, fought);
    settleKey(this.ctx);
    settleQuest(this.ctx);
    const sealedBefore = !state.stairsOpen;
    if (sealedBefore && !state.monsters.some((m) => m.boss && !m.creature.dead)) state.stairsOpen = true;
    if (sealedBefore && state.stairsOpen) {
      deps.audio.play('stairsUnlock', { delay: 0.6 });
      const hoard = state.monsters.find((m) => m.boss && m.creature.dead);
      deps.ui.banner('Victory', hoard ? `${cap(theName(hoard.creature))} drops its hoard` : 'Stairs open');
      this.ctx.say(`${hoard ? hoard.creature.name : 'Boss'} defeated. Stairs open.`);
    } else {
      deps.ui.banner('Victory');
      this.ctx.say('Victory!');
    }
    deps.renderer.followEntity('player');
    deps.renderer.releaseCombatFrame?.();
    if (state.stairsOpen && samePos(state.player.pos, state.plan.exit)) this.ctx.prompt(`On the stairs. ${tapWord()} yourself${usesPointer() ? ' or press F' : ''} to descend.`, 6000);
    if (state.depth === 1 && !state.restHintShown && state.player.hp < state.player.maxHp) {
      state.restHintShown = true;
      this.ctx.prompt('Short rest anywhere safe, twice. Campfires fully heal, once each.', 9000);
    }
    this.onEnded();
    await offerMercy(this.ctx, fought);
  }

  // --------------------------------------------------------------- input

  /** Take the gate, run `fn`, release it. Errors surface as a HUD prompt. */
  private async run(fn: () => Promise<void>): Promise<void> {
    if (this.busy || !this.combat || this.combat.isOver) return;
    this.busy = true;
    this.autoEndToken++;
    this.ctx.hud();
    try {
      await fn();
    } catch (err) {
      this.fail(err);
    } finally {
      this.busy = false;
      this.afterGate();
    }
  }

  private fail(err: unknown): void {
    console.error('Combat error', err);
    this.ctx.prompt(`Error: ${err instanceof Error ? err.message : String(err)}`, 4000);
  }

  /** After the gate opens again: refresh highlights, HUD, auto end-of-turn. */
  private afterGate(): void {
    if (this.combat && !this.combat.isOver && this.combat.activeId === 'player') {
      // A quiet moment (the hero's turn, nothing playing): fingerprint the fight, so a replay after a reload can be checked.
      if (this.record) this.record.check = { n: this.record.ops.length, h: fightFingerprint(this.combat) };
      if (this.reach.size === 0 && this.mode === 'move') this.refreshReach();
      else this.renderHighlights();
      this.scheduleAutoEnd();
    }
    this.ctx.hud();
  }

  /** Execute one player command and play it out (gate must be held). */
  private async perform(cmd: Command): Promise<void> {
    const combat = this.combat;
    if (!combat) return;
    this.setTargetable([]);
    this.ctx.deps.renderer.setHighlights([]);
    let events;
    try {
      events = combat.execute(cmd);
      // Kept for the mid-floor snapshot before anything plays: a reload during the animation replays it, it is never undone.
      this.record?.ops.push({ c: JSON.parse(JSON.stringify(cmd)) as Command });
      // Written at once, not throttled: a page killed during the blow must not wake up before it.
      this.afterCommand?.();
    } catch (err) {
      this.fail(err);
      this.mode = 'move';
      this.selectedActionId = null;
      this.refreshReach();
      return;
    }
    this.mode = 'move';
    this.selectedActionId = null;
    this.ctx.prompt(undefined);
    this.pointPrompt = null;
    this.areaWarning = '';
    this.driver?.noteHeroEvents(events as GameEvent[]);
    await this.playback.play(events);
    if (combat.isOver || combat.activeId !== 'player') await this.advance();
    else {
      this.refreshReach();
      // Wizard Knight, Surge Step: right after Action Surge, offer the teleport (Esc skips it).
      if (!this.ctx.deps.options.autoplay && cmd.type === 'action' && cmd.actionId === 'action_surge' && combat.availableActions().some((x) => x.id === 'surge_step') && combat.canUse('surge_step').ok) {
        this.mode = 'point';
        this.selectedActionId = 'surge_step';
        this.aimPrompt = () => `Surge Step: ${tapWord().toLowerCase()} a cell within 30 ft to teleport, or press Esc to skip.`;
        this.pointPrompt = this.aimPrompt();
        this.areaWarning = '';
        this.ctx.prompt(this.pointPrompt);
        this.renderHighlights();
      }
    }
  }

  async tap(pick: PickResult): Promise<void> {
    if (!this.playerTurn) return;
    const combat = this.combat as CombatApi;
    const ent = this.creatureAtPick(pick);
    if (this.mode === 'target' && this.selectedActionId) {
      const actionId = this.selectedActionId;
      if (ent && combat.validTargets(actionId, true).includes(ent)) {
        // A volatile object with you or your companion in its blast: the first tap (no hover on touch) shows the blast, the second confirms.
        const blast = this.blastOf(ent);
        if (blast && blast.friends.length > 0 && this.ctx.state.targetId !== ent) {
          this.ctx.state.targetId = ent;
          this.hoverEnt = ent;
          this.renderHighlights();
          this.ctx.hud();
          return;
        }
        await this.run(() => this.perform({ type: 'action', actionId, targetId: ent }));
      } else if (ent) {
        this.ctx.state.targetId = ent;
        this.ctx.deps.audio.play('uiError');
        this.ctx.prompt('Invalid target.', 2000);
        this.ctx.hud();
      } else {
        this.cancel();
      }
      return;
    }
    if (this.mode === 'point' && this.selectedActionId) {
      const actionId = this.selectedActionId;
      const cell = pick.cell;
      if (!cell) return;
      const a = combat.availableActions().find((x) => x.id === actionId);
      const range = a?.targeting.kind === 'point' ? a.targeting.range : 0;
      if (range === 0) {
        // A cone or line from the hero: the tapped cell gives the direction. Touch has no hover, so the first
        // tap aims (and shows the area) and a second tap on the same cell confirms.
        if (samePos(cell, this.ctx.state.player.pos)) {
          this.ctx.prompt('Not on yourself.', 1800);
          return;
        }
        if (!sameCell(cell, this.hoverCell)) {
          this.hoverCell = { ...cell };
          this.renderHighlights();
          this.ctx.prompt(`${a?.name ?? 'Spell'}: ${usesPointer() ? 'click again or press Space' : 'tap again'} to confirm.`, 2500);
          return;
        }
      } else if (cellDistance(this.ctx.state.player.pos, cell) > range) {
        this.ctx.prompt('Out of range.', 1800);
        return;
      }
      await this.run(() => this.perform({ type: 'action', actionId, point: cell }));
      return;
    }
    // Movement mode.
    if (ent) {
      this.ctx.state.targetId = ent;
      if (ent === 'player' || ent === 'companion' || combat.creature(ent)?.faction !== 'enemy') {
        // Yourself, your companion and your summoned allies are looked at, never attacked. An object is never hit by a stray tap either: pick an attack first.
        const o = combat.creature(ent);
        if (o?.faction === 'object') this.ctx.prompt(`${o.name}: pick an attack, then ${tapWord().toLowerCase()} it.`, 2600);
        this.ctx.hud();
        return;
      }
      const quick = this.quickAttackFor(ent);
      if (quick) await this.run(() => this.perform({ type: 'action', actionId: quick, targetId: ent }));
      else {
        const plan = this.approachPlan(ent);
        if (!plan || plan.path.length === 0) {
          this.ctx.deps.audio.play('uiError');
          this.ctx.prompt(this.whyNoAttack(ent), 2600);
          this.ctx.hud();
          return;
        }
        const leave = await this.confirmLeave(plan.path);
        if (leave === 'cancel') return;
        this.ctx.prompt(undefined);
        await this.run(async () => {
          if (leave === 'disengage') await this.perform({ type: 'action', actionId: this.disengageId });
          await this.perform({ type: 'move', path: plan.path });
          const c = this.combat;
          if (plan.attackId && c && !c.isOver && c.activeId === 'player') {
            await this.perform({ type: 'action', actionId: plan.attackId, targetId: ent });
          } else if (!plan.reaches && c && !c.isOver) {
            this.ctx.prompt('Out of reach this turn.', 2500);
          }
        });
      }
      return;
    }
    const cell = pick.cell;
    if (!cell) return;
    const trapInfo = trapInfoAt(this.ctx.state, cell) ?? hazardInfoAt(this.ctx.state, cell);
    if (trapInfo) {
      this.ctx.prompt(trapInfo, 3500);
      return;
    }
    if (!this.reach.has(key(cell))) {
      const dash = this.dashPlan(cell);
      if (dash) {
        await this.dashMove(dash, cell);
        return;
      }
      this.ctx.deps.audio.play('uiError');
      this.ctx.prompt("You can't move there this turn.", 1800);
      return;
    }
    const path = this.pathTo(cell);
    if (!path) return;
    const leave = await this.confirmLeave(path);
    if (leave === 'cancel') return;
    this.ctx.prompt(undefined);
    this.warnEdge(cell);
    await this.run(async () => {
      if (leave === 'disengage') await this.perform({ type: 'action', actionId: this.disengageId });
      await this.perform({ type: 'move', path });
    });
  }

  async selectAction(actionId: string): Promise<void> {
    if (!this.playerTurn) return;
    const combat = this.combat as CombatApi;
    // One "Shove" button: the first press aims a push, the second switches to Trip, the third cancels.
    if (actionId === SHOVE_ID) {
      if (this.selectedActionId === SHOVE_TRIP_ID) {
        this.cancel();
        return;
      }
      const pushing = this.selectedActionId === SHOVE_PUSH_ID;
      // Push is a bonus action and Trip an attack: with only one of the two left, the button aims that one.
      if (pushing && !combat.canUse(SHOVE_TRIP_ID).ok) {
        this.cancel();
        return;
      }
      actionId = pushing || (!combat.canUse(SHOVE_PUSH_ID).ok && combat.canUse(SHOVE_TRIP_ID).ok) ? SHOVE_TRIP_ID : SHOVE_PUSH_ID;
      if (!combat.availableActions().some((x) => x.id === actionId)) return;
      const check = combat.canUse(actionId);
      if (!check.ok) {
        this.ctx.deps.audio.play('uiError');
        this.ctx.prompt(check.reason ?? "You can't shove now.", 2200);
        return;
      }
      const valid = combat.validTargets(actionId, true);
      if (valid.length === 0) {
        this.ctx.deps.audio.play('uiError');
        this.ctx.prompt('Nothing to shove in reach.', 2000);
        return;
      }
      this.ctx.deps.audio.play('uiClick');
      this.mode = 'target';
      this.selectedActionId = actionId;
      this.setTargetable(valid);
      this.ctx.prompt(
        actionId === SHOVE_PUSH_ID
          ? 'Push one cell. Shove again for Trip, Esc to cancel.'
          : 'Knock prone. Shove again to cancel.',
      );
      this.autoEndToken++;
      this.renderHighlights();
      this.ctx.hud();
      return;
    }
    if (this.selectedActionId === actionId) {
      this.cancel();
      return;
    }
    const a = combat.availableActions().find((x) => x.id === actionId);
    if (!a) return;
    const check = combat.canUse(actionId);
    if (!check.ok) {
      this.ctx.deps.audio.play('uiError');
      this.ctx.prompt(check.reason ?? "You can't do that now.", 2200);
      return;
    }
    this.ctx.deps.audio.play('uiClick');
    switch (a.targeting.kind) {
      case 'self':
        await this.run(() => this.perform({ type: 'action', actionId }));
        return;
      case 'creature': {
        const valid = combat.validTargets(actionId, true);
        if (valid.length === 0) {
          this.ctx.deps.audio.play('uiError');
          this.ctx.prompt('No target in range.', 2000);
          return;
        }
        this.mode = 'target';
        this.selectedActionId = actionId;
        this.setTargetable(valid);
        this.aimPrompt = () => `${a.name}: choose a target. ${cancelHow()}`;
        this.areaWarning = '';
        this.ctx.prompt(this.aimPrompt());
        break;
      }
      case 'point':
        this.mode = 'point';
        this.selectedActionId = actionId;
        this.aimPrompt = () => `${a.name}: choose where to aim. ${cancelHow()}`;
        this.pointPrompt = this.aimPrompt();
        this.areaWarning = '';
        this.ctx.prompt(this.pointPrompt);
        break;
    }
    this.autoEndToken++;
    this.renderHighlights();
    this.ctx.hud();
  }

  async endTurn(): Promise<void> {
    if (!this.playerTurn) return;
    await this.run(() => this.perform({ type: 'endTurn' }));
  }

  cancel(): void {
    if (!this.playerTurn) return;
    this.pointPrompt = null;
    this.areaWarning = '';
    this.mode = 'move';
    this.selectedActionId = null;
    this.setTargetable([]);
    this.ctx.prompt(undefined);
    this.renderHighlights();
    this.scheduleAutoEnd();
    this.ctx.hud();
  }

  // ------------------------------------------------------------ keyboard

  /** True while the hero is choosing a target or a point for an action. */
  get aiming(): boolean {
    return this.selectedActionId !== null && (this.mode === 'target' || this.mode === 'point');
  }

  /**
   * One keyboard step toward a neighbouring cell. A creature there is bumped (an attack, as a click on it would be);
   * floor is walked onto only within this turn's movement, so a held key never turns into a Dash by accident.
   */
  async stepTo(cell: GridPos): Promise<void> {
    if (!this.playerTurn || this.mode !== 'move') return;
    const ent = this.creatureAtPick({ cell, entityId: null });
    if (ent) {
      await this.tap({ cell, entityId: ent });
      return;
    }
    if (!this.ctx.state.nav.isWalkable(cell)) return;
    if (!this.reach.has(key(cell))) {
      this.ctx.prompt('No movement left.', 1400);
      return;
    }
    await this.tap({ cell, entityId: null });
  }

  /** Aiming a point action from the keyboard: move the aim by one cell (it starts at the nearest enemy). */
  aimStep(dx: number, dy: number): void {
    if (!this.playerTurn || this.mode !== 'point') return;
    const base = this.hoverCell ?? this.nearestEnemyCell() ?? this.ctx.state.player.pos;
    this.aimAt({ x: base.x + dx, y: base.y + dy });
  }

  /** Put the aim of a point action on a cell. */
  aimAt(cell: GridPos): void {
    if (!this.playerTurn || this.mode !== 'point') return;
    const plan = this.ctx.state.plan;
    if (cell.x < 0 || cell.y < 0 || cell.x >= plan.width || cell.y >= plan.height) return;
    this.hover({ cell, entityId: null });
    this.hoverCell = { ...cell };
    this.renderHighlights();
  }

  private nearestEnemyCell(): GridPos | null {
    const combat = this.combat;
    if (!combat) return null;
    const me = this.ctx.state.player.pos;
    let best: GridPos | null = null;
    let bd = Infinity;
    for (const c of combat.creatures()) {
      if (c.faction !== 'enemy' || c.dead || c.hp <= 0 || !isEntityVisible(this.ctx.state, c.id)) continue;
      const d = Math.max(Math.abs(c.pos.x - me.x), Math.abs(c.pos.y - me.y));
      if (d < bd) {
        bd = d;
        best = c.pos;
      }
    }
    return best;
  }

  /**
   * Space or Enter while aiming: use the action on the selected target (the nearest one it can hit when none is
   * selected) or at the aimed cell. Returns false when nothing is being aimed.
   */
  async confirmAim(): Promise<boolean> {
    if (!this.playerTurn || !this.aiming || !this.combat) return false;
    const state = this.ctx.state;
    if (this.mode === 'target') {
      let id = state.targetId && this.targetable.includes(state.targetId) ? state.targetId : null;
      if (!id) {
        const me = state.player.pos;
        const dist = (t: string): number => {
          const c = this.combat?.creature(t);
          return c ? Math.max(Math.abs(c.pos.x - me.x), Math.abs(c.pos.y - me.y)) : Infinity;
        };
        id = [...this.targetable].sort((a, b) => dist(a) - dist(b))[0] ?? null;
      }
      const c = id ? this.combat.creature(id) : undefined;
      if (!id || !c) return true;
      state.targetId = id;
      await this.tap({ cell: c.pos, entityId: id });
      return true;
    }
    const cell = this.hoverCell ?? this.nearestEnemyCell();
    if (!cell) {
      this.ctx.prompt('Move the aim first (arrow keys or Tab).', 2000);
      return true;
    }
    this.hoverCell = { ...cell };
    await this.tap({ cell, entityId: null });
    return true;
  }

  /** The mouse cursor over what is under the pointer. */
  cursorFor(pick: PickResult): string {
    if (!this.playerTurn || !this.combat) return '';
    const ent = this.creatureAtPick(pick);
    if (this.mode === 'target' && this.selectedActionId) {
      if (ent) return this.targetable.includes(ent) ? 'crosshair' : 'not-allowed';
      return '';
    }
    if (this.mode === 'point' && this.selectedActionId) {
      if (!pick.cell) return 'not-allowed';
      const a = this.combat.availableActions().find((x) => x.id === this.selectedActionId);
      const range = a?.targeting.kind === 'point' ? a.targeting.range : 0;
      return range === 0 || cellDistance(this.ctx.state.player.pos, pick.cell) <= range ? 'crosshair' : 'not-allowed';
    }
    if (ent) return ent === 'player' || ent === 'companion' ? '' : 'pointer';
    const cell = pick.cell;
    if (!cell || !this.ctx.state.nav.isWalkable(cell)) return '';
    if (this.reach.has(key(cell))) return 'pointer';
    return this.dashPlan(cell) ? 'pointer' : 'not-allowed';
  }

  /** The bot's turn: the scripted hero policy decides. Resolves when the command has played out. */
  async autoAct(): Promise<void> {
    if (!this.playerTurn) return;
    await this.run(async () => {
      const combat = this.combat as CombatApi;
      await this.perform((this.ctx.deps.options.expert ? expertPolicy : playerPolicy)(combat, this.ctx.state.nav));
    });
  }

  hover(pick: PickResult): void {
    const state = this.ctx.state;
    if (this.busy || !this.combat) return;
    const ent = this.creatureAtPick(pick) ?? null;
    const prevTarget = state.targetId;
    state.targetId = ent;
    this.hoverEnt = ent !== 'player' && ent !== 'companion' ? ent : null;
    this.previewActionId = this.mode === 'move' && ent && ent !== 'player' && ent !== 'companion' ? this.quickAttackFor(ent) : null;
    const cell = pick.cell;
    const changed = !sameCell(cell, this.hoverCell) || ent !== prevTarget;
    this.hoverCell = cell ? { ...cell } : null;
    if (changed && this.combat.activeId === 'player') {
      this.renderHighlights();
      const dash = this.mode === 'move' && cell && !ent ? this.dashPlan(cell) : null;
      if (dash) {
        this.dashPrompted = true;
        this.ctx.prompt(`Dash: uses ${dash.bonus ? 'your bonus action' : 'your action'}`);
      } else if (this.dashPrompted) {
        this.dashPrompted = false;
        this.ctx.prompt(undefined);
      }
    }
    if (ent !== prevTarget || this.mode === 'target') this.ctx.hud();
  }

  // ------------------------------------------------------------- helpers

  private creatureAtPick(pick: PickResult): string | undefined {
    const combat = this.combat;
    if (!combat) return undefined;
    const alive = (id: string): boolean => {
      const c = combat.creature(id);
      return !!c && !c.dead && c.hp > 0 && isEntityVisible(this.ctx.state, id);
    };
    if (pick.entityId && alive(pick.entityId)) return pick.entityId;
    if (pick.cell) {
      const here = combat.creatures().find((c) => alive(c.id) && samePos(c.pos, pick.cell as GridPos));
      return here?.id;
    }
    return undefined;
  }

  /** The action a plain tap on this creature would use: melee if it reaches, else ranged. */
  /** Why a click on this enemy cannot become an attack: nothing left to attack with, or nowhere in reach to get to. */
  private whyNoAttack(targetId: string): string {
    const combat = this.combat;
    if (!combat) return 'Not now.';
    const attacks = combat.availableActions().filter((a) => a.attack !== undefined && a.targeting.kind === 'creature' && !a.targeting.friendly);
    const usable = attacks.filter((a) => combat.canUse(a.id).ok);
    if (usable.length === 0) {
      const bonus = combat.availableActions().some((a) => a.cost === 'bonus' && combat.canUse(a.id).ok && a.attack !== undefined);
      return bonus
        ? 'Action spent. Only a bonus attack is left, or End Turn (Space).'
        : 'No attacks left. End Turn (Space).';
    }
    const name = combat.creature(targetId)?.name ?? 'That enemy';
    return combat.turn.movementLeft <= 0
      ? `${name} is out of reach and you have no movement left.`
      : `${name} is out of reach this turn. Use a ranged attack or move closer.`;
  }

  /**
   * Walking out of an enemy's reach gives it an opportunity attack. Before such a move, ask: Disengage first (if the hero
   * can still take it), move anyway, or stay. Remembered with "Don't ask again" (then the move simply goes ahead).
   */
  private async confirmLeave(path: GridPos[], reserved?: 'action' | 'bonus'): Promise<'go' | 'disengage' | 'cancel'> {
    const combat = this.combat;
    const { deps } = this.ctx;
    if (!combat || deps.options.autoplay) return 'go';
    const threats = combat.opportunityThreats(path);
    if (threats.length === 0) return 'go';
    const prefs = new Prefs(deps.storage);
    if (prefs.remembered('leaveReach')) return 'go';
    const names = threats.map((id) => combat.creature(id)?.name ?? 'An enemy');
    const who = names.length === 1 ? `${names[0]} gets` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} each get`;
    const dis = this.disengageOption(reserved);
    const cost = dis?.bonus ? 'your bonus action' : 'your action';
    const lines = [`${who} an opportunity attack as you leave reach.`];
    lines.push(dis ? `Disengage first to avoid it (uses ${cost}).` : `Can't Disengage: ${reserved === 'action' ? 'the Dash takes your action' : 'action spent'}.`);
    const answer = await deps.ui.confirm({
      title: 'Leave and take a free hit?',
      lines,
      confirmLabel: 'Move anyway',
      cancelLabel: 'Stay',
      ...(dis ? { altLabel: dis.bonus ? 'Disengage first (bonus action)' : 'Disengage first' } : {}),
      rememberKey: 'leaveReach',
    });
    if (answer.alt && dis) {
      this.disengageId = dis.id;
      return 'disengage';
    }
    if (!answer.ok) return 'cancel';
    if (answer.remember) prefs.remember('leaveReach');
    return 'go';
  }

  /** The Disengage the hero can take now (a bonus-action one first: Cunning Action, Nimble Escape), skipping a cost already reserved. */
  private disengageOption(reserved?: 'action' | 'bonus'): { id: string; bonus: boolean } | null {
    const combat = this.combat;
    if (!combat) return null;
    const player = this.ctx.state.player;
    const found = combat
      .availableActions()
      .filter((a) => a.effects?.includes('disengage') && combat.canUse(a.id).ok)
      .map((a) => ({ id: a.id, bonus: a.cost === 'bonus' || (a.id === 'disengage' && player.traits.includes('nimbleEscape')) }))
      .filter((o) => (o.bonus ? 'bonus' : 'action') !== reserved)
      .sort((x, y) => Number(y.bonus) - Number(x.bonus));
    return found[0] ?? null;
  }

  private disengageId = 'disengage';
  private dashPrompted = false;

  /** The Dash the hero can take now: a bonus-action one (Cunning Action) first, else the plain action. */
  private dashOption(): { id: string; bonus: boolean } | null {
    const combat = this.combat;
    if (!combat) return null;
    const found = combat
      .availableActions()
      .filter((a) => a.effects?.includes('dash') && !a.effects.includes('aggressive') && combat.canUse(a.id).ok)
      .map((a) => ({ id: a.id, bonus: a.cost === 'bonus' }))
      .sort((x, y) => Number(y.bonus) - Number(x.bonus));
    return found[0] ?? null;
  }

  /** A cell beyond this turn's movement but within a Dash of it, when the hero can still Dash: the path and the Dash to use. */
  private dashPlan(cell: GridPos): { path: GridPos[]; id: string; bonus: boolean } | null {
    const combat = this.combat;
    if (!combat || combat.isOver || combat.activeId !== 'player' || this.reach.has(key(cell))) return null;
    const opt = this.dashOption();
    if (!opt) return null;
    const state = this.ctx.state;
    if (samePos(cell, state.player.pos)) return null;
    const blocked = blockedAt(state);
    const path = state.nav.findPath(state.player.pos, cell, { blocked, maxCost: combat.turn.movementLeft + state.player.speed });
    return path && path.length > 0 ? { path, ...opt } : null;
  }

  /** Ask "Dash here?", then take the Dash and walk the path in one go (the leave-reach prompt still applies). */
  private async dashMove(plan: { path: GridPos[]; id: string; bonus: boolean }, cell: GridPos): Promise<void> {
    const { deps } = this.ctx;
    const cost = plan.bonus ? 'your bonus action' : 'your action';
    const answer = await deps.ui.confirm({
      title: `Dash here? (uses ${cost})`,
      lines: [`Extra movement equal to your speed. Uses ${cost}.`],
      confirmLabel: plan.bonus ? 'Dash (bonus action)' : 'Dash',
      cancelLabel: 'Stay',
    });
    if (!answer.ok) return;
    const leave = await this.confirmLeave(plan.path, plan.bonus ? 'bonus' : 'action');
    if (leave === 'cancel') return;
    this.ctx.prompt(undefined);
    this.warnEdge(cell);
    await this.run(async () => {
      await this.perform({ type: 'action', actionId: plan.id });
      if (leave === 'disengage') await this.perform({ type: 'action', actionId: this.disengageId });
      await this.perform({ type: 'move', path: plan.path });
    });
  }

  quickAttackFor(targetId: string): string | null {
    const combat = this.combat;
    if (!combat) return null;
    const cands = combat
      .availableActions()
      .filter(
        (a) =>
          a.attack !== undefined &&
          a.targeting.kind === 'creature' &&
          !a.targeting.friendly &&
          combat.canUse(a.id).ok &&
          combat.validTargets(a.id, true).includes(targetId),
      );
    const melee = cands.find((a) => a.targeting.kind === 'creature' && a.targeting.melee);
    return (melee ?? cands[0])?.id ?? null;
  }

  /** How to get a melee attack onto this creature: walk to the cheapest reachable cell in reach, or as far as possible toward it. */
  private approachPlan(targetId: string): { path: GridPos[]; attackId: string | null; reaches: boolean } | null {
    const combat = this.combat;
    const t = combat?.creature(targetId);
    if (!combat || !t) return null;
    const melee = combat
      .availableActions()
      .find((a) => a.attack !== undefined && a.targeting.kind === 'creature' && a.targeting.melee && !a.targeting.friendly && combat.canUse(a.id).ok);
    if (!melee || melee.targeting.kind !== 'creature') return null;
    const nav = this.ctx.state.nav;
    const range = melee.targeting.range;
    let best: { pos: GridPos; cost: number } | null = null;
    for (const [k, cost] of this.reach) {
      const pos = unkey(k);
      if (cellDistance(pos, t.pos) > range || !nav.hasLineOfSight(pos, t.pos)) continue;
      if (!best || cost < best.cost) best = { pos, cost };
    }
    if (best) {
      const path = this.pathTo(best.pos);
      if (path) return { path, attackId: melee.id, reaches: true };
    }
    // Not reachable this turn: as far as the movement allows along the shortest way in.
    const blocked = blockedAt(this.ctx.state);
    const from = this.ctx.state.player.pos;
    let shortest: GridPos[] | null = null;
    for (let dy = -range; dy <= range; dy++) {
      for (let dx = -range; dx <= range; dx++) {
        const n = { x: t.pos.x + dx, y: t.pos.y + dy };
        if ((dx === 0 && dy === 0) || !nav.inBounds(n) || !nav.isWalkable(n) || blocked(n)) continue;
        const p = nav.findPath(from, n, { blocked });
        if (p && (!shortest || p.length < shortest.length)) shortest = p;
      }
    }
    if (!shortest) return null;
    const prefix: GridPos[] = [];
    let left = combat.turn.movementLeft;
    let cur = from;
    for (const p of shortest) {
      const c = nav.stepCost(cur, p);
      if (c > left) break;
      left -= c;
      prefix.push(p);
      cur = p;
    }
    // A halfling may walk through larger creatures but not stop in their space.
    const stop = (p: GridPos): boolean => this.combat?.creatures().some((o) => o.id !== 'player' && !o.dead && o.hp > 0 && samePos(o.pos, p)) === true;
    while (prefix.length > 0 && stop(prefix[prefix.length - 1] as GridPos)) prefix.pop();
    return { path: prefix, attackId: null, reaches: false };
  }

  private refreshReach(): void {
    const combat = this.combat;
    this.reach = new Map();
    if (combat && !combat.isOver && combat.activeId === 'player') {
      for (const r of combat.reachable()) this.reach.set(key(r.pos), r.cost);
    }
    this.renderHighlights();
  }

  private pathTo(cell: GridPos): GridPos[] | null {
    const combat = this.combat;
    if (!combat) return null;
    const occupied = (p: GridPos): boolean => blockedAt(this.ctx.state)(p);
    return this.ctx.state.nav.findPath(this.ctx.state.player.pos, cell, {
      blocked: occupied,
      maxCost: combat.turn.movementLeft,
    });
  }

  private setTargetable(ids: string[]): void {
    const r = this.ctx.deps.renderer;
    for (const id of this.targetable) if (!ids.includes(id)) r.setEntityState(id, { targetable: false });
    for (const id of ids) if (!this.targetable.includes(id)) r.setEntityState(id, { targetable: true });
    this.targetable = ids;
  }

  private renderHighlights(): void {
    const combat = this.combat;
    const r = this.ctx.deps.renderer;
    if (!combat || combat.isOver || combat.activeId !== 'player') {
      r.setHighlights([]);
      return;
    }
    const out: CellHighlight[] = [];
    if (this.mode === 'move') {
      for (const k of this.reach.keys()) out.push({ pos: unkey(k), style: 'move' });
      // Guided: when the suggestion is a move, its destination is marked.
      if (this.ctx.state.help === 'guided') {
        const adv = advise(combat, this.ctx.state.nav);
        const step = adv?.command.type === 'move' ? adv.command.path[adv.command.path.length - 1] : undefined;
        if (step) out.push({ pos: step, style: 'path' });
      }
      out.push(...this.blastHighlights(this.hoverEnt));
      const h = this.hoverCell;
      const plan = this.hoverEnt && !this.quickAttackFor(this.hoverEnt) ? this.approachPlan(this.hoverEnt) : null;
      if (plan) {
        for (const pos of plan.path) out.push({ pos, style: 'path' });
      } else if (h && this.reach.has(key(h))) {
        const path = this.pathTo(h);
        if (path) for (const pos of path) out.push({ pos, style: 'path' });
      } else if (h && !this.hoverEnt) {
        const dash = this.dashPlan(h);
        if (dash) for (const pos of dash.path) out.push({ pos, style: 'dash' });
      }
    } else if (this.mode === 'target') {
      for (const id of this.targetable) {
        const c = combat.creature(id);
        if (c) out.push({ pos: c.pos, style: 'target' });
      }
      // With a push aimed: where the hovered or selected target would land ('danger' when that is a pit or lava).
      out.push(...this.pushLanding());
      out.push(...this.blastHighlights(this.hoverEnt ?? this.ctx.state.targetId));
    } else if (this.mode === 'point' && this.selectedActionId && this.hoverCell) {
      const state = this.ctx.state;
      const comp = state.companion && !state.companion.dispersed ? state.companion.creature : null;
      const warn: string[] = [];
      for (const pos of combat.areaCells(this.selectedActionId, this.hoverCell)) {
        // The caster's own cell and the companion's are marked: it is the player's call, but they should see it.
        const self = samePos(pos, state.player.pos);
        const friend = comp !== null && samePos(pos, comp.pos);
        if (self) warn.push('You are');
        else if (friend) warn.push('Your companion is');
        out.push({ pos, style: self || friend ? 'danger' : 'area' });
      }
      this.warnArea(warn.length === 0 ? '' : warn.length > 1 ? 'You and your companion are in the area' : `${warn[0]} in the area`);
    }
    if (this.mode === 'move' || this.mode === 'target') this.warnArea(this.blastNote(this.mode === 'target' ? (this.hoverEnt ?? this.ctx.state.targetId) : this.hoverEnt));
    r.setHighlights(out);
  }

  /**
   * The blast of a volatile object (a keg, a jar, an urn, a coil, a pod) as the player should see it before breaking it: the ground it covers and who
   * stands in it, friends included. Null for anything else. Same square and line-of-sight rule as the burst itself (src/rules/objects.ts).
   */
  private blastOf(id: string | null): { cells: GridPos[]; friends: string[]; foes: number } | null {
    const combat = this.combat;
    const o = id ? combat?.creature(id) : undefined;
    if (!combat || !o || o.dead || o.hp <= 0) return null;
    const b = objectBurst(o);
    if (!b) return null;
    const zone = blastZone(this.ctx.state.nav, o.pos, b.radius, combat.creatures(), o.id);
    const friends = zone.victims.filter((v) => v.faction === 'player' || v.faction === 'ally').map((v) => (v.id === 'player' ? 'You' : v.name));
    return { cells: zone.cells, friends, foes: zone.victims.filter((v) => v.faction === 'enemy').length };
  }

  /** The blast area of the hovered or selected volatile object: area tint, a warning tint on the hero's and the companion's cells. */
  private blastHighlights(id: string | null): CellHighlight[] {
    const blast = this.blastOf(id);
    if (!blast) return [];
    const state = this.ctx.state;
    const comp = state.companion && !state.companion.dispersed ? state.companion.creature : null;
    return blast.cells.map((pos) => ({ pos, style: samePos(pos, state.player.pos) || (comp !== null && samePos(pos, comp.pos)) ? ('danger' as const) : ('area' as const) }));
  }

  /** A line under the aim naming who the blast would hit ("Blast: you and Pseudodragon, 2 foes"), shown while a volatile object is hovered or selected. */
  private blastNote(id: string | null): string {
    const blast = this.blastOf(id);
    if (!blast) return '';
    const o = this.combat?.creature(id as string);
    const parts = [...(blast.friends.length > 0 ? [blast.friends.join(' and ')] : []), ...(blast.foes > 0 ? [`${blast.foes} foe${blast.foes === 1 ? '' : 's'}`] : [])];
    return `${o?.name ?? 'Blast'}: ${parts.length > 0 ? `${parts.join(', ')} in the blast.` : 'nobody in the blast.'}${blast.friends.length > 0 && !usesPointer() ? ` ${tapWord()} again to confirm.` : ''}`;
  }

  /**
   * Highlights for the push aimed at the hovered or selected target: the cell it would land in ('danger' when that
   * is a pit or lava, 'path' otherwise); when a fire or spikes obstacle would stop it, the obstacle cell is 'danger'
   * and the cell it stops in is 'path'. (The obstacle field of the plan arrives with the rules; absent, it is ignored.)
   */
  pushLanding(): CellHighlight[] {
    const combat = this.combat;
    const state = this.ctx.state;
    const act = this.selectedActionId;
    const id = state.targetId;
    if (!combat || !act || !id || act !== SHOVE_PUSH_ID || !this.targetable.includes(id)) return [];
    const t = combat.creature(id);
    if (!t) return [];
    const me = state.player.pos;
    const occupied = (p: GridPos): boolean => combat.creatures().some((o) => o.id !== t.id && !o.dead && o.hp > 0 && samePos(o.pos, p));
    const plan = planPush(state.nav, occupied, t.pos, Math.sign(t.pos.x - me.x), Math.sign(t.pos.y - me.y), 1) as PushPlan & {
      obstacle?: { kind: string; at: GridPos };
    };
    const out: CellHighlight[] = [];
    const last = plan.path[plan.path.length - 1];
    if (plan.obstacle) {
      out.push({ pos: plan.obstacle.at, style: 'danger' });
      out.push({ pos: last ?? t.pos, style: 'path' });
    } else if (last) {
      out.push({ pos: last, style: plan.hazard !== undefined ? 'danger' : 'path' });
    }
    return out;
  }

  private edgeWarnedTurn = -1;

  /**
   * A soft warning when the hero steps next to a drop or lava and an enemy could get behind them to shove: once per
   * turn at most, and never a refusal.
   */
  private warnEdge(cell: GridPos): void {
    const combat = this.combat;
    const state = this.ctx.state;
    if (!combat || this.edgeWarnedTurn === combat.round) return;
    const foes = combat.creatures().filter((c) => c.faction === 'enemy' && !c.dead && c.hp > 0);
    if (!exposedToPush(state.nav, cell, foes)) return;
    this.edgeWarnedTurn = combat.round;
    this.ctx.prompt('Edge: you can be shoved off.', 3500);
  }

  /** Show (or clear) the "you are in the area" prompt while aiming. */
  private warnArea(text: string): void {
    if (text === this.areaWarning) return;
    this.areaWarning = text;
    this.ctx.prompt(text !== '' ? text : (this.pointPrompt ?? (this.mode === 'target' ? this.aimPrompt?.() : undefined)));
  }

  /** Nothing worth doing is left this turn. */
  hasUsefulOptions(): boolean {
    const combat = this.combat;
    if (!combat || combat.isOver) return false;
    const turn = combat.turn;
    if (turn.movementLeft > 0 && this.reach.size > 0) return true;
    const player = this.ctx.state.player;
    const useful = (a: ActionDef): boolean => {
      // An unspent action can still Dash or Dodge: never take that choice away. (Disengage is no use without movement.)
      if (a.cost === 'action' && !turn.actionUsed && (a.effects?.includes('dash') || a.effects?.includes('dodge'))) return true;
      if (a.effects?.includes('dash') || a.effects?.includes('dodge') || a.effects?.includes('disengage')) return false;
      if (a.cost === 'bonus') return !!a.heal && !a.damage ? player.hp < player.maxHp : true;
      // Action Surge (free) is worth it once the attacks are spent; the off-hand attack (free for Nick) as soon as it can be made.
      if (a.cost === 'free') return a.effects?.includes('offhand') || a.effects?.includes('surgeStep') ? true : turn.actionUsed && attacksLeft(combat) === 0;
      // Extra Attack: weapon attacks go on while any are left, even though the action is spent.
      if (a.cost === 'action') return !turn.actionUsed || (isWeaponAttack(a) && attacksLeft(combat) > 0);
      return false;
    };
    return combat.availableActions().some((a) => useful(a) && combat.canUse(a.id).ok && hasWhere(combat, a));
  }

  private scheduleAutoEnd(): void {
    const token = ++this.autoEndToken;
    if (this.hasUsefulOptions()) return;
    void (async () => {
      await this.ctx.deps.delay(PAUSE.autoEnd);
      if (token !== this.autoEndToken || !this.playerTurn || this.ctx.state.finished || this.ctx.deps.ui.modalOpen?.() === true) return;
      await this.endTurn();
    })();
  }

}

/** A weapon attack (the kind Extra Attack repeats). */
function isWeaponAttack(a: ActionDef): boolean {
  return a.id.startsWith('atk_') || a.id.startsWith('throw_') || a.id === 'unarmed' || a.effects?.includes('weaponAttack') === true;
}

function hasWhere(combat: CombatApi, a: ActionDef): boolean {
  if (a.targeting.kind === 'creature') return combat.validTargets(a.id, true).length > 0;
  return true;
}

function key(p: GridPos): string {
  return `${p.x},${p.y}`;
}

function unkey(k: string): GridPos {
  const [x, y] = k.split(',');
  return { x: Number(x), y: Number(y) };
}

function sameCell(a: GridPos | null, b: GridPos | null): boolean {
  if (!a || !b) return a === b;
  return a.x === b.x && a.y === b.y;
}
