import type { KeyLike } from '../input/keymap';
import { MILESTONE_FLOORS } from '../core/themes';
import { COMPANION_JOIN_LEVEL } from '../core/types';
import type { CompanionState, PlayerCharacter, RunStats, ThemeId, SaveSlot, SaveSlotView, TitleChoice, VictorySummary } from '../core/types';
import { bondHeroLevel, createCharacter, getClass, getCompanion, getCreationOptions, getItem, migrateEquipment, newCompanionState } from '../rules';
import { getSpecies } from '../rules/species';
import { lairSpec } from '../core/lair';
import { defaultCompanionId } from './party';
import { Prefs } from './prefs';
import { runBot } from './autoplay';
import type { BotResult } from './autoplay';
import type { GameDeps, RunState } from './deps';
import { SAVE_SLOTS, SHORT_RESTS_PER_FLOOR } from './deps';
import { FloorSession } from './floorSession';
import { visitInn } from './inn';
import { runHub } from './hubFlow';
import type { HubFlow } from './hubFlow';

/** At most one hub save per this many ms after the player's actions there (hiding the page always writes). */
const HUB_SAVE_THROTTLE_MS = 500;
import { quickCharacter } from './quickBuild';
import { devStartDepth, isDevStart } from './runPlan';
import type { QuickOptions } from './quickBuild';
import { ensureQuality } from './quality';
import { startTitleBackdrop } from './titleBackdrop';
import { runStartSkill } from '../puzzles/skill';
import { loadPuzzleProfile, addVictory, deleteSave, describeSlots, loadSave, migrateLegacySave, runFromSave, writeSave } from './save';
import { deleteResume, loadResume } from './resume';
import type { FloorSnapshot } from './resume';

/** The dev companion: the ?companion= one (or by seed, from level 4), in the ?stance= stance. */
function devCompanion(o: GameDeps['options'], level: number, bondLevel: number, seed: number): CompanionState | undefined {
  if (o.companion === 'none' || level < COMPANION_JOIN_LEVEL) return undefined;
  const id = o.companion && getCompanion(o.companion) ? o.companion : defaultCompanionId(seed);
  const state = newCompanionState(id, bondLevel);
  if (o.stance) state.stance = o.stance;
  return state;
}

/** The ?preset= ?background= ?spell= choices of a dev start. */
function devHero(o: GameDeps['options']): QuickOptions {
  const out: QuickOptions = {};
  if (o.preset) out.preset = o.preset;
  if (o.background) out.background = o.background;
  if (o.spell) out.spell = o.spell;
  if (o.subclass) out.subclass = o.subclass;
  if (o.cls) out.cls = o.cls;
  if (o.style) out.style = o.style;
  if (o.species) out.species = o.species;
  if (o.fur) out.fur = o.fur;
  if (o.skin) out.skin = o.skin;
  if (o.face) out.face = o.face;
  return out;
}

/** The last floor of a normal run: the milestone, or the dev ?floors= (1 to 20). */
export function lastFloor(o: GameDeps['options']): number {
  if (o.floors === undefined) return MILESTONE_FLOORS;
  // The dev ?floors= can shorten a run (for testing) as well as keep the default: 1 to 20.
  return Math.max(1, Math.min(20, Math.floor(o.floors) || MILESTONE_FLOORS));
}

/** "Name, level 7, floor 8" */
function slotSummary(v: SaveSlotView): string {
  return `${v.hero ?? 'Hero'}, level ${v.level ?? 1}, floor ${v.depth ?? 1}`;
}

export type RunEnd = 'victory' | 'quit' | 'again';

const RARITY_RANK: Record<string, number> = { common: 0, uncommon: 1, rare: 2, veryRare: 3, legendary: 4 };
const RARITY_LABEL: Record<string, string> = { common: 'common', uncommon: 'uncommon', rare: 'rare', veryRare: 'very rare', legendary: 'legendary' };

/** The best item the hero carries or wears: the rarest, the first found among equals (worn first). */
export function bestItemOf(pc: PlayerCharacter): { name: string; rarity: string } | undefined {
  const ids = [...Object.values(pc.equipped), ...pc.inventory.map((s) => s.itemId)].filter((id): id is string => typeof id === 'string');
  let best: { name: string; rarity: string; rank: number } | undefined;
  for (const id of ids) {
    const item = getItem(id);
    if (!item?.rarity) continue;
    const rank = RARITY_RANK[item.rarity] ?? 0;
    if (!best || rank > best.rank) best = { name: item.name, rarity: RARITY_LABEL[item.rarity] ?? item.rarity, rank };
  }
  return best ? { name: best.name, rarity: best.rarity } : undefined;
}

/** The run summary of the victory screen. */
export function victorySummary(pc: PlayerCharacter, companion: CompanionState | undefined, stats: RunStats, floorsCleared: number, dragonColour: string | undefined, victories: number): VictorySummary {
  const b = pc.build;
  const comp = companion ? companion.name ?? getCompanion(companion.id)?.name : undefined;
  const best = bestItemOf(pc);
  const out: VictorySummary = {
    hero: b.name,
    speciesId: b.speciesId,
    ...(b.portrait ? { portrait: b.portrait } : {}),
    className: getClass(b.classId)?.name ?? b.classId,
    speciesName: getSpecies(b.speciesId)?.info.name ?? b.speciesId,
    level: pc.level,
    floorsCleared,
    firstTryFloors: Math.max(0, floorsCleared - new Set(stats.retried.filter((d) => d <= floorsCleared)).size),
    deaths: stats.deaths,
    gold: pc.gold,
    victories,
  };
  if (comp) out.companion = comp;
  if (stats.playMs > 0) out.playMs = stats.playMs;
  if (best) out.bestItem = best;
  if (dragonColour) out.dragon = dragonColour;
  return out;
}

/**
 * The conductor: title, creation, runs, floors, hub, death and victory. All of
 * its dependencies are injected so it runs under Vitest with fakes.
 */
export class Game {
  /** The floor currently in play (or just finished, until it is replaced). */
  session: FloorSession | null = null;
  /** Result of the bot on the latest floor, when autoplay is on. */
  botDone: Promise<BotResult> | null = null;
  private stopped = false;
  private attempts = 0;

  constructor(readonly deps: GameDeps) {
    const { renderer, ui, options, storage } = deps;
    renderer.onPick((p) => this.session?.handlePick(p));
    renderer.onHover((p) => this.session?.handleHover(p));
    renderer.onSecondary?.(() => this.session?.handleSecondary());
    ui.onIntent((i) => this.session?.handleIntent(i));
    const quality = ensureQuality(deps);
    quality.isBusy = () => this.session?.probeBusy ?? true;
  }

  /** A key went down (the shell forwards keys here). True when it was a game key. */
  handleKeyDown(e: KeyLike): boolean {
    return this.session?.handleKeyDown(e) ?? false;
  }

  handleKeyUp(e: KeyLike): void {
    this.session?.handleKeyUp(e);
  }

  /** The window lost focus. */
  releaseKeys(): void {
    this.session?.releaseKeys();
  }

  /** The page is being hidden or closed (Android may discard it): write the mid-floor snapshot now. */
  saveNow(): void {
    try {
      this.session?.writeResumeNow();
      this.hubSaveNow?.();
    } catch (err) {
      console.warn('Could not write the floor snapshot', err);
    }
  }

  stop(): void {
    this.stopped = true;
  }

  /** The slot to go straight back into on load: one in the hub, or with a usable mid-floor snapshot (the newest, if several). */
  private resumableSlot(): SaveSlot | null {
    let best: { slot: SaveSlot; at: string } | null = null;
    for (const slot of SAVE_SLOTS) {
      const save = loadSave(this.deps.storage, slot);
      if (!save) continue;
      let at: string | null = null;
      if (save.hub) at = save.savedAt ?? '';
      else {
        const snap = loadResume(this.deps.storage, slot);
        if (snap && snap.runSeed === save.runSeed && snap.depth === save.depth) at = typeof snap.savedAt === 'string' ? snap.savedAt : '';
      }
      if (at === null) continue;
      if (!best || at > best.at) best = { slot, at };
    }
    return best?.slot ?? null;
  }

  /** Title screen loop. Dev shortcuts (?depth=, ?autoplay=) skip straight into a run. */
  async boot(): Promise<void> {
    const { options, ui, storage } = this.deps;
    migrateLegacySave(storage);
    if (isDevStart(options)) {
      // Dev shortcuts reach any floor, 1 to 20, whatever the milestone; normal play stops at MILESTONE_FLOORS.
      const depth = devStartDepth(options);
      const seed = options.seed ?? this.deps.newSeed();
      // ?level= sets the hero's level on its own; by default the hero is as strong as the floor expects.
      const level = Math.max(1, Math.min(20, Math.floor(options.level ?? depth)));
      const pc = quickCharacter(level, devHero(options));
      const companion = devCompanion(options, pc.level, bondHeroLevel(pc), seed);
      await this.playRun({
        slot: options.slot ?? 1,
        runSeed: seed,
        depth,
        pc,
        shortRestsLeft: SHORT_RESTS_PER_FLOOR,
        ...(companion ? { companion } : {}),
      });
    }
    // A floor left in the middle (the page was dropped in the background, or reloaded) goes straight back in, past the title.
    let auto = isDevStart(options) ? null : this.resumableSlot();
    // "Start a new run" on the victory screen: straight into the creation screen of the same (now empty) slot.
    let again: SaveSlot | null = null;
    while (!this.stopped) {
      this.deps.audio.setAmbience(null);
      const choice: TitleChoice = again
        ? { action: 'new', slot: again }
        : auto
        ? { action: 'continue', slot: auto }
        : await this.showTitle();
      auto = null;
      again = null;
      if (this.stopped) return;
      const slot = choice.slot;
      if (choice.action === 'inn') {
        // The inn: the games on their own. Back to the title when the player leaves.
        await visitInn({ ui: this.deps.ui, storage, newSeed: () => this.deps.newSeed() }, () => this.stopped);
        continue;
      }
      if (choice.action === 'delete') {
        // Already confirmed on the title.
        deleteSave(storage, slot);
        continue;
      }
      let run: RunState;
      let resume: FloorSnapshot | null = null;
      if (choice.action === 'continue') {
        const save = loadSave(storage, slot);
        if (!save) continue;
        run = runFromSave(save, slot);
        // A mid-floor snapshot of this slot picks the floor up where it was (a phone that dropped the page, a reload).
        const snap = loadResume(storage, slot);
        if (snap && snap.runSeed === save.runSeed && snap.depth === save.depth) resume = snap;
        else if (snap) deleteResume(storage, slot);
        // An older save has no help level: use the device's.
        const saved = new Prefs(storage).help();
        if (!run.help && saved) run.help = saved;
      } else {
        // The old save in this slot stays until the new hero is really in the dungeon (the first save write).
        const build = await ui.showCreation(getCreationOptions());
        if (!build) continue; // backed out
        let pc;
        try {
          pc = migrateEquipment(createCharacter(build));
        } catch (err) {
          // The creation screen handed over an invalid build: report it and go back to the title.
          console.error('Invalid character build', build, err);
          ui.banner('That character is not valid', err instanceof Error ? err.message : undefined);
          continue;
        }
        // "New to this kind of game?": asked once per new game (not for dev starts or the bot), remembered as the device default.
        const prefs = new Prefs(storage);
        const help = options.help ?? (options.autoplay ? 'standard' : await ui.showHelpChoice());
        if (!options.autoplay) prefs.setHelp(help);
        run = {
          slot,
          runSeed: options.seed ?? this.deps.newSeed(),
          depth: 1,
          pc,
          shortRestsLeft: SHORT_RESTS_PER_FLOOR,
          help,
        };
      }
      const end = await this.playRun(run, resume);
      if (end === 'again') again = slot;
    }
  }

  /** The title: a slow 3D drift behind it on the medium and high tiers (a painted still elsewhere), gone before anything loads. */
  private async showTitle(): Promise<TitleChoice> {
    const { renderer, ui, storage } = this.deps;
    const quality = this.deps.quality?.level ?? 'medium';
    const backdrop = startTitleBackdrop({ renderer, tier: quality, ...(ui.setTitleLive ? { setLive: (on: boolean) => ui.setTitleLive?.(on) } : {}) });
    try {
      return await ui.showTitle({ slots: describeSlots(storage), confirmAction: (c) => this.confirmSlotAction(c) });
    } finally {
      await backdrop.stop();
    }
  }

  /** Ask before a slot is overwritten or deleted. Empty slots need no question. */
  private async confirmSlotAction(c: TitleChoice): Promise<boolean> {
    if (c.action === 'continue') return true;
    const v = describeSlots(this.deps.storage)[c.slot - 1];
    if (!v || v.state === 'empty') return c.action === 'new';
    const damaged = v.state === 'damaged';
    const r =
      c.action === 'new'
        ? await this.deps.ui.confirm({
            title: `Start a new game in slot ${c.slot}?`,
            lines: [damaged ? 'The damaged save will be lost.' : `${slotSummary(v)} will be lost.`],
            confirmLabel: 'Overwrite',
            danger: true,
            defaultCancel: true,
          })
        : await this.deps.ui.confirm({
            title: damaged ? `Delete the damaged save in slot ${c.slot}?` : `Delete ${v.hero ?? 'Hero'} (level ${v.level ?? 1}, floor ${v.depth ?? 1})?`,
            lines: ["This can't be undone."],
            confirmLabel: 'Delete',
            danger: true,
            defaultCancel: true,
          });
    return r.ok;
  }

  /** Play floors from `start` until the run ends. */
  async playRun(start: RunState, startResume: FloorSnapshot | null = null): Promise<RunEnd> {
    const { ui, storage, options } = this.deps;
    let run = start;
    let resume = startResume;
    // A run with no rating of its own (new game, dev start, old save) starts from the player's stored profile.
    if (!run.puzzleSkill && !options.autoplay) run.puzzleSkill = runStartSkill(loadPuzzleProfile(storage));
    // What the run counts for its victory screen: falls, floors retried, time on floors.
    const stats: RunStats = run.stats ? { deaths: run.stats.deaths, retried: [...run.stats.retried], playMs: run.stats.playMs } : { deaths: 0, retried: [], playMs: 0 };
    const clock = (): number => (this.deps.now ? this.deps.now() : Date.now());
    run.stats = stats;
    // Saved in the hub (a reload there): back into the hub as it stood, then on to the next floor.
    if (run.hub) {
      resume = null;
      const left = await this.visitHub(run, true);
      if (!left) return 'quit';
      run = left;
    }
    for (;;) {
      if (this.stopped) return 'quit';
      this.session?.dispose();
      // A snapshot (a reload in the middle of the floor) is used once, by the first floor of the run it was loaded with.
      if (resume) this.attempts = Math.max(this.attempts, resume.attempt - 1);
      run.stats = stats;
      const floorStart = clock();
      const session = new FloorSession(this.deps, run, ++this.attempts, resume);
      resume = null;
      this.session = session;
      try {
        await session.enter();
      } catch (err) {
        console.error('Could not enter the floor', err);
        ui.setLoading(null);
        ui.banner('The floor failed to load', 'Please reload the page');
        return 'quit';
      }
      this.deps.quality?.startProbe();
      // A floor entered fresh makes any older snapshot of the slot stale.
      if (!session.resumed) deleteResume(storage, run.slot);
      writeSave(storage, { ...run, pc: session.entryCharacter, shortRestsLeft: SHORT_RESTS_PER_FLOOR });
      if (options.autoplay) {
        this.botDone = runBot(session, { pause: (ms) => this.deps.delay(ms) }).catch((err) => {
          console.error('Bot failed', err);
          return 'stuck' as const;
        });
      }

      const outcome = await session.outcome;
      stats.playMs += Math.max(0, clock() - floorStart);
      const dragonColour = session.state?.plan.lair?.colour;
      ui.hideHud();
      this.deps.audio.setAmbience(null);
      this.deps.audio.setCombat(false);
      if (outcome.type === 'saveQuit') {
        // Back to the title with the save and the floor snapshot kept.
        session.dispose();
        writeSave(storage, { ...run, pc: session.entryCharacter }); // the time played counts
        return 'quit';
      }
      if (outcome.type === 'abandon') {
        session.dispose();
        deleteSave(storage, run.slot);
        return 'quit';
      }
      if (outcome.type === 'dead') {
        stats.deaths += 1;
        if (!stats.retried.includes(run.depth)) stats.retried.push(run.depth);
        // A dead hero is never resumed: the snapshot goes before the death screen (a reload there starts the floor over, as Retry does).
        deleteResume(storage, run.slot);
        writeSave(storage, { ...run, pc: session.entryCharacter }); // the fall counts, also after a reload here
        const choice = await ui.showDeath({ depth: run.depth, killedBy: outcome.killedBy });
        session.dispose();
        if (choice === 'quit') {
          deleteSave(storage, run.slot);
          return 'quit';
        }
        const save = loadSave(storage, run.slot);
        if (!save) return 'quit';
        // The rating is the player's, not the floor's: what they learned on the failed try stays.
        const skill = run.puzzleSkill;
        run = runFromSave(save, run.slot);
        run.stats = stats;
        if (skill) run.puzzleSkill = skill;
        continue;
      }
      // Floor cleared: the hub save replaces the floor's snapshot.
      deleteResume(storage, run.slot);
      session.dispose();
      if (run.depth >= lastFloor(options)) {
        // The run is over: the slot's tally goes up and its save goes away BEFORE the screen (a reload there lands on the title,
        // never inside a finished run); a new run starts from a clean slot.
        const wins = addVictory(storage, run.slot);
        this.deps.audio.setMoment('victory'); // music hook
        deleteSave(storage, run.slot);
        const colour = dragonColour ? lairSpec(dragonColour).name : undefined;
        const choice = await ui.showVictory({ floorsCleared: run.depth, summary: victorySummary(outcome.pc, outcome.companion ?? run.companion, stats, run.depth, colour, wins) });
        return choice === 'new' ? 'again' : 'victory';
      }
      // The hub, saved as it opens (the floor's rewards are granted there, once) and after each action in it: a reload
      // comes back to this hub, as it stood, and never to the cleared floor.
      const next: RunState = {
        slot: run.slot,
        runSeed: run.runSeed,
        depth: run.depth + 1,
        pc: outcome.pc,
        shortRestsLeft: SHORT_RESTS_PER_FLOOR,
        hub: { cleared: run.depth, levelTaken: false },
        stats,
        ...(run.help ? { help: run.help } : {}),
        ...(run.route ? { route: run.route } : {}),
        ...(run.puzzleSkill ? { puzzleSkill: run.puzzleSkill } : {}),
        ...((outcome.story ?? run.story) ? { story: (outcome.story ?? run.story) as NonNullable<RunState['story']> } : {}),
        ...((outcome.tomePity ?? run.tomePity ?? 0) > 0 ? { tomePity: outcome.tomePity ?? run.tomePity ?? 0 } : {}),
      };
      const travelling = outcome.companion ?? run.companion;
      if (travelling) next.companion = travelling;
      const left = await this.visitHub(next, false);
      // Save and quit in the hub: the hub save stands, back to the title.
      if (!left) return 'quit';
      run = left;
    }
  }

  /** Writes the hub save at once (the page is being hidden), while a hub is open. */
  private hubSaveNow: (() => void) | null = null;

  /**
   * The hub between floors, from a run whose `hub` says which floor was cleared. `resumed`: reopened from a hub save
   * (nothing is granted again). The hub is saved, throttled, after each action. Returns the run for the next floor.
   */
  private async visitHub(next: RunState, resumed: boolean): Promise<RunState | null> {
    const { ui, storage, options } = this.deps;
    const at = next.hub ?? { cleared: next.depth - 1, levelTaken: false };
    const clock = (): number => (this.deps.now ? this.deps.now() : Date.now());
    let open = true;
    let pending = false;
    let last = Number.NEGATIVE_INFINITY;
    let latest: HubFlow | null = null;
    const write = (hub: HubFlow): void => {
      last = clock();
      const save: RunState = { ...next, pc: hub.pc, hub: hub.saveState };
      if (hub.companion) save.companion = hub.companion;
      else delete save.companion;
      writeSave(storage, save);
    };
    const persist = (hub: HubFlow, now = false): void => {
      latest = hub;
      const wait = last + HUB_SAVE_THROTTLE_MS - clock();
      if (wait <= 0 || now) {
        write(hub);
        return;
      }
      if (pending) return;
      pending = true;
      void this.deps.delay(wait).then(() => {
        pending = false;
        if (open && latest) write(latest);
      });
    };
    this.hubSaveNow = () => {
      if (open && latest) write(latest);
    };
    let left: { pc: PlayerCharacter; companion?: CompanionState; quit?: true; route?: readonly ThemeId[] };
    try {
      left = await runHub(ui, this.deps.audio, next.pc, at.cleared, options.autoplay === true && options.headless === true, next.runSeed, next.companion, persist, resumed ? at : undefined, next.route);
    } finally {
      open = false;
      this.hubSaveNow = null;
    }
    if (left.quit) return null;
    const run: RunState = { slot: next.slot, runSeed: next.runSeed, depth: next.depth, pc: left.pc, shortRestsLeft: SHORT_RESTS_PER_FLOOR };
    if (next.help) run.help = next.help;
    if (next.stats) run.stats = next.stats;
    if (next.puzzleSkill) run.puzzleSkill = next.puzzleSkill;
    if (next.tomePity) run.tomePity = next.tomePity;
    if (next.story) run.story = next.story;
    if (left.route) run.route = left.route;
    if (left.companion) run.companion = left.companion;
    return run;
  }
}
