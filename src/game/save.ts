import type { SaveSlot, SaveSlotView, CompanionState, HelpMode, PlayerSkill, PlayerCharacter, QualityLevel, RunStats, SaveGame } from '../core/types';
import { getCompanion, getItem, migrateEquipment, parseCollarId, sanitizeCompanionName } from '../rules';
import { THEMES } from '../core/themes';
import { getClass } from '../rules/classes';
import { validStory } from '../rules/characters';
import { validSkill } from '../puzzles/skill';
import { LEGACY_SAVE_KEY, PUZZLE_SKILL_KEY, QUALITY_KEY, SAVE_SLOTS, resumeKey, slotKey, victoriesKey } from './deps';
import { routeAfter, runThemes, validRoute } from './runPlan';
import type { RunState, StorageLike } from './deps';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function finite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function validCharacter(c: unknown): c is PlayerCharacter {
  if (!isRecord(c)) return false;
  const b = c['build'];
  if (!isRecord(b) || typeof b['name'] !== 'string' || typeof b['classId'] !== 'string' || typeof b['speciesId'] !== 'string') {
    return false;
  }
  if (!isRecord(b['baseAbilities']) || !isRecord(b['choices'])) return false;
  return (
    finite(c['level']) &&
    finite(c['maxHp']) &&
    finite(c['hp']) &&
    finite(c['gold']) &&
    isRecord(c['resources']) &&
    Array.isArray(c['inventory']) &&
    isRecord(c['equipped'])
  );
}

/** A saved companion, or undefined when it is missing or not one we know (the save is still good without it). */
function validCompanion(c: unknown): CompanionState | undefined {
  if (!isRecord(c) || typeof c['id'] !== 'string' || !getCompanion(c['id'])) return undefined;
  const stance = c['stance'];
  if (!finite(c['hp']) || !isRecord(c['resources'])) return undefined;
  if (stance !== 'close' && stance !== 'back' && stance !== 'focus' && stance !== 'guard') return undefined;
  // A given name is optional (older saves have none); a damaged one is dropped, the companion kept.
  const name = sanitizeCompanionName(c['name']);
  if (name) c['name'] = name;
  else delete c['name'];
  // Dispersed is optional too (older saves have none: present); anything but `true` counts as present.
  if (c['dispersed'] !== true) delete c['dispersed'];
  // The collar is optional (older saves have none); an unknown id or one that is not a collar is dropped, the companion kept.
  if (typeof c['collar'] !== 'string' || !parseCollarId(c['collar']) || !getItem(c['collar'])) delete c['collar'];
  return c as unknown as CompanionState;
}

/** The run's counters, or undefined when missing or damaged (the save is still good without them). */
function validStats(v: unknown): RunStats | undefined {
  if (!isRecord(v) || !finite(v['deaths']) || !finite(v['playMs']) || !Array.isArray(v['retried'])) return undefined;
  return { deaths: Math.max(0, Math.floor(v['deaths'])), playMs: Math.max(0, v['playMs']), retried: v['retried'].filter((d): d is number => finite(d) && d >= 1 && d <= 20) };
}

/** Parse and validate a save. Anything corrupt or from another version counts as no save. */
export function parseSave(raw: string | null): SaveGame | null {
  if (!raw) return null;
  try {
    const data: unknown = JSON.parse(raw);
    if (!isRecord(data) || data['version'] !== 1) return null;
    const depth = data['depth'];
    if (!finite(depth) || !Number.isInteger(depth) || depth < 1 || depth > 20) return null;
    if (!finite(data['runSeed']) || !finite(data['shortRestsLeft'])) return null;
    if (!validCharacter(data['character'])) return null;
    const save = data as unknown as SaveGame;
    if (typeof save.savedAt !== 'string') delete save.savedAt;
    if (save.help !== 'guided' && save.help !== 'standard') delete save.help;
    // An old save has no rating: the run starts a new one. A damaged one is dropped, not fatal.
    const rating = (data as { puzzleSkill?: unknown })['puzzleSkill'];
    if (!validSkill(rating)) delete save.puzzleSkill;
    if (!finite(save.tomePity) || save.tomePity < 0) delete save.tomePity;
    const story = validStory((data as { story?: unknown })['story']);
    if (story) save.story = story;
    else delete save.story;
    // A finished run (victory) is never resumed: it counts as no save at all.
    if ((data as { victory?: unknown })['victory'] === true) return null;
    const stats = validStats((data as { stats?: unknown })['stats']);
    if (stats) save.stats = stats;
    else delete save.stats;
    // A hub save: the cleared floor is the one before `depth`. Anything else about it is damaged: dropped (Continue then enters `depth`).
    const hub = (data as { hub?: unknown })['hub'];
    if (!isRecord(hub) || hub['cleared'] !== save.depth - 1 || typeof hub['levelTaken'] !== 'boolean') delete save.hub;
    if (save.hub && save.hub.fork !== true) delete save.hub.fork;
    if (!validRoute((data as { route?: unknown })['route'])) delete save.route;
    const companion = validCompanion(data['companion']);
    if (companion) save.companion = companion;
    else delete save.companion;
    return save;
  } catch {
    return null;
  }
}

export function loadSave(storage: StorageLike, slot: SaveSlot): SaveGame | null {
  try {
    return parseSave(storage.get(slotKey(slot)));
  } catch {
    return null;
  }
}

/** Write the run to its own slot, and only there. */
export function writeSave(storage: StorageLike, run: RunState): void {
  const save: SaveGame = {
    version: 1,
    savedAt: new Date().toISOString(),
    runSeed: run.runSeed,
    depth: run.depth,
    character: run.pc,
    shortRestsLeft: run.shortRestsLeft,
  };
  if (run.companion) save.companion = run.companion;
  if (run.help) save.help = run.help;
  if (run.puzzleSkill) save.puzzleSkill = run.puzzleSkill;
  if (run.tomePity) save.tomePity = run.tomePity;
  if (run.story) save.story = run.story;
  if (run.stats) save.stats = run.stats;
  if (run.route) save.route = [...run.route];
  if (run.hub) save.hub = { cleared: run.hub.cleared, levelTaken: run.hub.levelTaken, ...(run.hub.fork ? { fork: true } : {}) };
  try {
    storage.set(slotKey(run.slot), JSON.stringify(save));
  } catch (e) {
    console.warn('Could not write save', e);
  }
}

/** Delete a slot: its save and its mid-floor snapshot. */
export function deleteSave(storage: StorageLike, slot: SaveSlot): void {
  try {
    storage.remove(resumeKey(slot));
  } catch {
    /* ignore */
  }
  try {
    storage.remove(slotKey(slot));
  } catch {
    /* ignore */
  }
}

function rawGet(storage: StorageLike, key: string): string | null {
  try {
    return storage.get(key);
  } catch {
    return null;
  }
}

/**
 * Move the single save of older versions into a slot: slot 1 if empty, else the
 * first empty slot. The legacy key is removed only after the copy reads back
 * as a valid save. With no free slot, or on any doubt, it stays untouched.
 */
export function migrateLegacySave(storage: StorageLike): void {
  const raw = rawGet(storage, LEGACY_SAVE_KEY);
  if (raw === null) return;
  if (!parseSave(raw)) {
    console.warn('The old save is damaged: left where it is');
    return;
  }
  const target = SAVE_SLOTS.find((s) => rawGet(storage, slotKey(s)) === null);
  if (!target) {
    console.warn('No free save slot for the old save: left where it is');
    return;
  }
  try {
    storage.set(slotKey(target), raw);
    const back = rawGet(storage, slotKey(target));
    if (back !== raw || !parseSave(back)) {
      console.warn('Could not verify the copied save: the old save is kept');
      return;
    }
    storage.remove(LEGACY_SAVE_KEY);
  } catch (e) {
    console.warn('Could not move the old save: it is kept', e);
  }
}

/** The three slots as the title shows them. Nothing is ever deleted here. */
export function describeSlots(storage: StorageLike): SaveSlotView[] {
  return SAVE_SLOTS.map((slot): SaveSlotView => {
    const raw = rawGet(storage, slotKey(slot));
    const wins = loadVictories(storage, slot);
    const won = wins > 0 ? { victories: wins } : {};
    if (raw === null) return { slot, state: 'empty', ...won };
    const save = parseSave(raw);
    if (!save) return { slot, state: 'damaged', ...won };
    const b = save.character.build;
    const view: SaveSlotView = {
      slot,
      state: 'filled',
      hero: b.name,
      className: getClass(b.classId)?.name ?? b.classId,
      level: save.character.level,
      depth: save.depth,
      speciesId: b.speciesId,
      ...won,
    };
    if (typeof b.portrait === 'string') view.portrait = b.portrait;
    const theme = (routeAfter(save.runSeed, save.depth, save.route, save.hub?.fork === true) ?? runThemes(save.runSeed))[save.depth - 1];
    if (theme && THEMES[theme]) {
      view.theme = THEMES[theme].name;
      view.themeId = theme;
    }
    if (save.companion) view.companion = save.companion.name ?? getCompanion(save.companion.id)?.name ?? '';
    if (!view.companion) delete view.companion;
    if (save.savedAt) view.savedAt = save.savedAt;
    return view;
  });
}

export function runFromSave(save: SaveGame, slot: SaveSlot): RunState {
  const out: RunState = {
    slot,
    runSeed: save.runSeed,
    depth: save.depth,
    // Older saves held a bow in the main hand; move it to the ranged slot.
    pc: migrateEquipment(JSON.parse(JSON.stringify(save.character)) as PlayerCharacter),
    shortRestsLeft: save.shortRestsLeft,
  };
  if (save.help) out.help = save.help;
  if (save.tomePity && save.tomePity > 0) out.tomePity = Math.floor(save.tomePity);
  if (save.story) out.story = save.story;
  if (save.route) out.route = [...save.route];
  if (save.hub) out.hub = { cleared: save.hub.cleared, levelTaken: save.hub.levelTaken, ...(save.hub.fork ? { fork: true } : {}) };
  if (save.puzzleSkill) out.puzzleSkill = JSON.parse(JSON.stringify(save.puzzleSkill)) as PlayerSkill;
  if (save.stats) out.stats = { deaths: save.stats.deaths, playMs: save.stats.playMs, retried: [...save.stats.retried] };
  if (save.companion) out.companion = JSON.parse(JSON.stringify(save.companion)) as CompanionState;
  return out;
}

export function loadQuality(storage: StorageLike): QualityLevel | null {
  try {
    const q = storage.get(QUALITY_KEY);
    return q === 'low' || q === 'medium' || q === 'high' ? q : null;
  } catch {
    return null;
  }
}

export function saveQuality(storage: StorageLike, q: QualityLevel): void {
  try {
    storage.set(QUALITY_KEY, q);
  } catch {
    /* ignore */
  }
}

/** The player's puzzle rating profile (per device); null when absent or damaged. */
export function loadPuzzleProfile(storage: StorageLike): PlayerSkill | null {
  try {
    const raw = storage.get(PUZZLE_SKILL_KEY);
    if (!raw) return null;
    const data: unknown = JSON.parse(raw);
    return validSkill(data) ? data : null;
  } catch {
    return null;
  }
}

export function savePuzzleProfile(storage: StorageLike, skill: PlayerSkill): void {
  try {
    storage.set(PUZZLE_SKILL_KEY, JSON.stringify(skill));
  } catch {
    /* ignore */
  }
}

/** Runs of the slot that ended in victory. */
export function loadVictories(storage: StorageLike, slot: SaveSlot): number {
  const n = Number(rawGet(storage, victoriesKey(slot)));
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** One more victory for the slot; returns the new tally. */
export function addVictory(storage: StorageLike, slot: SaveSlot): number {
  const next = loadVictories(storage, slot) + 1;
  try {
    storage.set(victoriesKey(slot), String(next));
  } catch (e) {
    console.warn('Could not write the victory tally', e);
  }
  return next;
}
