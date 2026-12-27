import { SHORT_RESTS_PER_LONG_REST } from '../core/types';
import type { QualityController } from './quality';
import type { GameAudio } from '../audio';
import type { SaveSlot, PlayerSkill, PuzzleKind, AnimationSpeed, CompanionStance, CompanionState, GameUi, HelpMode, HubSave, PlayerCharacter, QualityLevel, RunStats, Renderer3D, StoryProgress, ThemeId } from '../core/types';

/** The slice of localStorage the game uses. */
export interface StorageLike {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export interface GameOptions {
  /** Dev: on entering, pull the floor's boss (else a monster) to about this many cells from the hero and start a fight (?fightat=). */
  fightAt?: number;
  /** Fixed run seed (?seed=). */
  seed?: number;
  /** Start a quick-built Fighter directly on this floor, 1 to 20, whatever the milestone (?depth=). */
  depth?: number;
  quality?: QualityLevel;
  /** A bot plays (?autoplay=1). Implies a quick-built hero when nothing else is given. */
  autoplay?: boolean;
  /** With autoplay: resolve the hub headlessly instead of showing it. */
  headless?: boolean;
  /** No fog of war (?reveal=1). */
  reveal?: boolean;
  /** Force this theme on the dev start floor (?theme=). */
  theme?: ThemeId;
  /** Hero level of a dev start, independent of ?depth (?level=). */
  level?: number;
  /** Companion of a dev start (?companion=sphinx_of_wonder|pseudodragon|blink_dog). */
  companion?: string;
  /** Starting stance of the dev-start companion (?stance=). */
  stance?: CompanionStance;
  /** End a normal run on this floor, 1 to 20 (?floors=): to shorten a run for testing. Dev only. */
  floors?: number;
  /** The autoplay bot plays with the expert policy (?expert=1), for watching smart play. */
  expert?: boolean;
  /** Build preset for a dev-start hero (?preset=defender|greatweapon|archer). */
  preset?: string;
  /** Background for a dev-start hero (?background=soldier|criminal|sage|acolyte). */
  background?: string;
  /** Fighter subclass for a dev-start hero (?subclass=champion|wizard_knight). */
  subclass?: string;
  /** Class and fighting style for a dev-start hero (?cls=paladin&style=dueling). */
  cls?: string;
  style?: string;
  /** Species, fur coat and painted face of a dev-start hero (?species=hopling&fur=white&face=hero_hopling_4). */
  species?: string;
  fur?: string;
  /** Skin tone id of the species (src/core/skin.ts). */
  skin?: string;
  face?: string;
  /** Dev start: the hero already wears a Shapechange form (?form=shapechange_death_knight|shapechange_balor|shapechange_pit_fiend|dawn_wyrm_form). */
  form?: string;
  /** Magic Initiate level-1 spell for a dev-start hero (?spell=). */
  spell?: string;
  /** Help level of a dev start (?help=guided|standard); autoplay always plays without hints. */
  help?: HelpMode;
  /** Animation speed (?speed=normal|fast|skip). */
  speed?: AnimationSpeed;
  /** Force the lock puzzle kind of every chest (?puzzle=runes|tumblers|conduits|wards|picturecross|potiondrop|strongbox). */
  puzzle?: PuzzleKind;
  /** Force the lock puzzle difficulty, 1 to 10 (?puzzlelevel=). */
  puzzleLevel?: number;
  /** Monsters are spawned but never start a fight (?peace=1). For walking and looking at a floor. */
  peace?: boolean;
  /** Force this meeting with a character on the dev start floor (?npc=philon:2). */
  npc?: { id: string; meeting: number };
  /** Save slot of a dev or autoplay start (?slot=1|2|3); default 1. */
  slot?: SaveSlot;
}

export interface GameDeps {
  renderer: Renderer3D;
  ui: GameUi;
  audio: GameAudio;
  storage: StorageLike;
  /** Resolves after `ms` milliseconds. Tests pass an instant version. */
  delay(ms: number): Promise<void>;
  /** The only non-seeded randomness: a seed for a brand new run. */
  newSeed(): number;
  /** Milliseconds on a clock (hints keep a gap between them). Default Date.now; tests pass a fake. */
  now?(): number;
  options: GameOptions;
  /** Quality tier logic (manual / auto / probe). Made on demand when absent. */
  quality?: QualityController;
}

/** A run in progress: what the save game holds, plus the current character. */
export interface RunState {
  /** The save slot this run lives in: every save write and delete goes to it and nowhere else. */
  slot: SaveSlot;
  runSeed: number;
  depth: number;
  pc: PlayerCharacter;
  shortRestsLeft: number;
  /** The companion travelling with the hero (from level 4), as of the last hub. */
  companion?: CompanionState;
  /** How much the game helps this run (asked at the start of a new game, changeable in the menu). */
  help?: HelpMode;
  /** The player's puzzle rating: theirs, not the floor's, so it survives a floor retry and is saved with the run. */
  puzzleSkill?: PlayerSkill;
  /** Boss chests opened since the last stat tome dropped: the pity counter of the run (absent: 0). It moves when a floor is cleared. */
  tomePity?: number;
  /** The characters met so far (src/rules/characters.ts). */
  story?: StoryProgress;
  /** What the run keeps count of for its victory screen (deaths, floors retried, time). */
  stats?: RunStats;
  /** The themes of all floors, once a side stair was taken (absent: the seed's plan). */
  route?: readonly ThemeId[];
  /** In the hub after clearing floor `hub.cleared` (`depth` is the next floor): Continue reopens the hub. */
  hub?: HubSave;
}

export type FloorOutcome =
  | { type: 'cleared'; pc: PlayerCharacter; companion?: CompanionState; tomePity?: number; story?: StoryProgress }
  | { type: 'dead'; killedBy: string }
  | { type: 'saveQuit' }
  | { type: 'abandon' };

/** The single save of older versions: only read, to move it into a slot. */
export const LEGACY_SAVE_KEY = 'twenty-floors.save';
export const SAVE_SLOTS: readonly SaveSlot[] = [1, 2, 3];
export function slotKey(slot: SaveSlot): string {
  return `twenty-floors.save.${slot}`;
}
/** The mid-floor snapshot of a slot (src/game/resume.ts): where a reload picks the floor up again. */
export function resumeKey(slot: SaveSlot): string {
  return `twenty-floors.resume.${slot}`;
}
/** How many runs of a slot ended in victory: kept apart from the save, which a finished run deletes. */
export function victoriesKey(slot: SaveSlot): string {
  return `twenty-floors.victories.${slot}`;
}
export const QUALITY_KEY = 'twenty-floors.quality';
/** The "Talk a while" questions the player has asked, in any run (src/game/npc.ts): new ones are offered first. */
export const ASKED_KEY = 'twenty-floors.asked';
/** The player's puzzle rating, kept per device (it is the player's skill, not a hero's): a new run in any slot starts from it. */
export const PUZZLE_SKILL_KEY = 'twenty-floors.puzzleSkill';
export const SHORT_RESTS_PER_FLOOR = SHORT_RESTS_PER_LONG_REST;
