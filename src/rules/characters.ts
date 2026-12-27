import { Rng, hashSeed } from '../core/rng';
import type { CharacterStory, FloorPlan, StoryProgress } from '../core/types';
import { CHARACTERS, type CharacterDef, type QuestEnd } from '../data/characters';

/**
 * Characters of the run (HOUSE RULE, docs/DESIGN.md): who turns up on which floor, and what the run remembers of them. Pure and seeded.
 * A meeting falls due on a floor drawn from the run's seed; a floor with no room for it (a parley floor, the lair) passes it on to the next.
 * A character the hero walked past without a word turns up again as if for the first time.
 */
export const CHARACTER_RULE = {
  /** Master switch (tests and measurement). */
  enabled: true,
  minFloor: 2,
  maxFloor: 19,
  /** How many of the characters a run draws. */
  perRun: 2,
  /** The landlord's price, as a share of the floor's chest gold, and what it grows to when the hero promised to pay later. */
  payShare: 0.6,
  lateFee: 1.5,
  /** The purse behind Philon's brick. */
  purseShare: 0.4,
  /** A named foe's hit points over the creature it stands in for. */
  foeHp: 1.25,
  /** What it costs to buy off a named foe that can be talked round (Dreadful Norman), as a share of the floor's chest gold. */
  feeShare: 0.2,
  /** Nasir's cashbox, and what Quill's stamp can approve, as a share of the floor's chest gold. */
  cashShare: 1,
};

const newStory = (): CharacterStory => ({ met: 0, shown: 0, ends: [] });
export const storyOf = (p: StoryProgress | undefined, id: string): CharacterStory => p?.[id] ?? newStory();

/** The characters of a run: some of them, drawn from its seed, and any its story has already begun with. */
export function castOf(runSeed: number, story?: StoryProgress): CharacterDef[] {
  const drawn = new Rng(hashSeed(runSeed, 'characters')).shuffle([...CHARACTERS]).slice(0, CHARACTER_RULE.perRun);
  return CHARACTERS.filter((c) => drawn.includes(c) || story?.[c.id] !== undefined);
}

/** The floors on which a character's meetings fall due in this run. */
export function dueFloors(runSeed: number, def: CharacterDef): number[] {
  const rng = new Rng(hashSeed(runSeed, `character:${def.id}`));
  return def.floors.map(([a, b]) => rng.int(a, b));
}

/** The character this floor has, and which meeting it is (1 to 3), or null. `plan` is the generated floor. */
export function characterFor(runSeed: number, plan: Pick<FloorPlan, 'depth' | 'theme' | 'lair' | 'parley'>, story: StoryProgress | undefined): { def: CharacterDef; meeting: number } | null {
  if (!CHARACTER_RULE.enabled || plan.depth < CHARACTER_RULE.minFloor || plan.depth > CHARACTER_RULE.maxFloor) return null;
  if (plan.lair || plan.theme === 'lair' || plan.parley) return null;
  // Two due at once: the one that has waited longest, and the other on the next floor.
  const waiting = castOf(runSeed, story).flatMap((def) => {
    const s = storyOf(story, def.id);
    const since = dueFloors(runSeed, def)[s.shown];
    return since !== undefined && since <= plan.depth && s.met < def.meetings.length && !s.ends.includes('crossed') ? [{ def, meeting: s.met + 1, since }] : [];
  });
  waiting.sort((a, b) => a.since - b.since);
  if (waiting[0]) return { def: waiting[0].def, meeting: waiting[0].meeting };
  return null;
}

/** The run's memory after a floor the character was on. `talked`: the hero spoke to it; else the meeting still lies ahead. */
export function rememberMeeting(p: StoryProgress | undefined, id: string, talked: boolean, end: QuestEnd): StoryProgress {
  const s = storyOf(p, id);
  const next: CharacterStory = { met: s.met + (talked ? 1 : 0), shown: s.shown + 1, ends: talked ? [...s.ends, end] : [...s.ends] };
  return { ...(p ?? {}), [id]: next };
}

/** What the hero did with foes that begged for their lives (src/game/mercy.ts): let go for nothing, or for their purse. Asking them questions is neither. */
export interface Deeds {
  free: number;
  sold: number;
}
const HERO_PAGE = 'hero';
export const deedsOf = (p: StoryProgress | undefined): Deeds => ({ free: p?.[HERO_PAGE]?.free ?? 0, sold: p?.[HERO_PAGE]?.sold ?? 0 });

export function rememberDeeds(p: StoryProgress | undefined, more: Deeds): StoryProgress | undefined {
  if (more.free + more.sold === 0) return p;
  const d = deedsOf(p);
  return { ...(p ?? {}), [HERO_PAGE]: { ...newStory(), free: d.free + more.free, sold: d.sold + more.sold } };
}

/**
 * Quill's report. Against the hero: it kept her stamp; or it took gold for mercy more often than it gave it, and did not do both her quests. For it otherwise.
 */
export function verdictOf(ends: readonly QuestEnd[], deeds: Deeds): 'favour' | 'against' {
  if (ends.includes('kept')) return 'against';
  return deeds.sold > deeds.free && ends.filter((e) => e === 'done' || e === 'spared').length < 2 ? 'against' : 'favour';
}

const ENDS: readonly string[] = ['none', 'done', 'refused', 'failed', 'crossed', 'kept', 'spared'];

/** The story of a save, or undefined when it is absent or damaged (the characters then start afresh). */
export function validStory(v: unknown): StoryProgress | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined;
  const out: StoryProgress = {};
  const count = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 20;
  for (const [id, s] of Object.entries(v as Record<string, unknown>)) {
    const c = s as Partial<CharacterStory> | null;
    if (!c || !count(c.met) || !count(c.shown) || !Array.isArray(c.ends) || !c.ends.every((e) => ENDS.includes(e))) return undefined;
    out[id] = { met: c.met, shown: c.shown, ends: [...c.ends], ...(count(c.free) ? { free: c.free } : {}), ...(count(c.sold) ? { sold: c.sold } : {}) };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
