import { Rng, hashSeed } from '../core/rng';
import type { Creature } from '../core/types';
import { CORPORA } from './bossNameCorpora';

/**
 * Boss names (HOUSE RULE, original). A floor's boss gets a made-up name and an epithet, the same on every rebuild of the floor.
 *
 * - The name comes from a small character-level Markov model (order 3, backing off to 2 and 1) trained per creature family on a short
 *   hand-written list of invented names (src/rules/bossNameCorpora.ts). Each family has its own sound.
 * - Candidates are filtered: 4 to 10 letters, no run of three vowels (or, in most families, three consonants), pronounceable, not
 *   a training name or one letter away from one, no rude or real-word substrings.
 * - The epithet is built from the boss's kit ("the Red-Handed" for a Berserker), else from its family.
 * Pure and seeded: no Math.random().
 */

export type BossFamily = keyof typeof CORPORA;
export const BOSS_FAMILIES = Object.keys(CORPORA) as BossFamily[];

const FAMILY_BY_ID: Record<string, BossFamily> = {
  goblin_boss: 'goblinoid',
  ogre: 'giant', hill_giant: 'giant', stone_giant: 'giant', cloud_giant: 'giant', storm_giant: 'giant', oni: 'giant',
  stone_golem: 'giant', clay_golem: 'giant', iron_golem: 'giant', shield_guardian: 'giant',
  green_hag: 'hag', night_hag: 'hag',
  ghoul: 'undead', vampire_spawn: 'undead', aboleth: 'undead',
  werebear: 'beast', otyugh: 'beast', cloaker: 'beast', chuul: 'beast', remorhaz: 'beast', shambling_mound: 'beast', treant: 'beast', ochre_jelly: 'beast',
  balor: 'fiend', marilith: 'fiend', erinyes: 'fiend', rakshasa: 'fiend',
  gladiator: 'humanoid', pirate_captain: 'humanoid', tough_boss: 'humanoid', mage: 'humanoid', archmage: 'humanoid',
};
const FAMILY_BY_TYPE: Record<string, BossFamily> = {
  giant: 'giant', construct: 'giant', fey: 'hag', undead: 'undead', beast: 'beast', monstrosity: 'beast', plant: 'beast', ooze: 'beast',
  elemental: 'beast', dragon: 'dragon', fiend: 'fiend', celestial: 'fiend', aberration: 'undead', humanoid: 'humanoid',
};

/** The family a boss belongs to: its stat block id first, then its creature type, else a generic humanoid. */
export function familyOf(defId: string, type?: string): BossFamily {
  const byId = FAMILY_BY_ID[defId];
  if (byId) return byId;
  if (defId.includes('dragon')) return 'dragon';
  return (type ? FAMILY_BY_TYPE[type] : undefined) ?? 'humanoid';
}

// --------------------------------------------------------------------------- the Markov model

const ORDER = 3;
const START = '^';
const END = '$';

type Counts = Map<string, number>;
interface Model {
  /** tables[o]: context (the last o characters, '^' padded at the start) -> next character counts. */
  tables: Map<string, Counts>[];
  names: Set<string>;
}

const models = new Map<BossFamily, Model>();

function modelFor(family: BossFamily): Model {
  const have = models.get(family);
  if (have) return have;
  const tables: Map<string, Counts>[] = Array.from({ length: ORDER + 1 }, () => new Map());
  const names = new Set<string>();
  for (const raw of CORPORA[family]) {
    const w = raw.toLowerCase();
    names.add(w);
    const s = START.repeat(ORDER) + w + END;
    for (let i = ORDER; i < s.length; i++) {
      const next = s[i] as string;
      for (let o = 1; o <= ORDER; o++) {
        const table = tables[o] as Map<string, Counts>;
        const ctx = s.slice(i - o, i);
        let t = table.get(ctx);
        if (!t) table.set(ctx, (t = new Map()));
        t.set(next, (t.get(next) ?? 0) + 1);
      }
    }
  }
  const m = { tables, names };
  models.set(family, m);
  return m;
}

function pickWeighted(rng: Rng, counts: Counts): string {
  let total = 0;
  for (const n of counts.values()) total += n;
  let roll = rng.next() * total;
  let last = END;
  for (const [ch, n] of counts) {
    last = ch;
    roll -= n;
    if (roll < 0) return ch;
  }
  return last;
}

function sample(m: Model, rng: Rng): string {
  let out = START.repeat(ORDER);
  for (let guard = 0; guard < 16; guard++) {
    // Mostly order 3, sometimes order 2 so the names do not simply replay the training list; back off when a context is new.
    let counts: Counts | undefined;
    for (let o = rng.chance(0.4) ? ORDER : 2; o >= 1; o--) {
      counts = (m.tables[o] as Map<string, Counts>).get(out.slice(out.length - o));
      if (counts) break;
    }
    if (!counts) break;
    const ch = pickWeighted(rng, counts);
    if (ch === END) break;
    out += ch;
  }
  return out.slice(ORDER);
}

// --------------------------------------------------------------------------- filters

const VOWELS = 'aeiouy';
const isV = (c: string): boolean => VOWELS.includes(c);

/** Families whose sound wants a heavy cluster (Thr-, Skr-, -rkk-). */
const MAX_CONSONANTS: Record<BossFamily, number> = { goblinoid: 3, giant: 3, hag: 2, undead: 2, beast: 3, dragon: 2, fiend: 3, humanoid: 2 };
const MAX_VOWELS = 2;
/** Name length by family (inside the overall 4 to 10): a goblin is short, a dragon long. */
const LENGTH: Record<BossFamily, [number, number]> = { goblinoid: [5, 8], giant: [6, 10], hag: [6, 10], undead: [6, 10], beast: [5, 8], dragon: [7, 10], fiend: [6, 10], humanoid: [5, 9] };

/** Rude, crude or hurtful fragments that must not turn up anywhere in a name. */
const BLOCK_SUBSTRINGS = [
  'arse', 'fuc', 'fuk', 'shit', 'cunt', 'dick', 'cock', 'piss', 'twat', 'fag', 'nig', 'coon', 'kike', 'spic', 'chink', 'paki', 'rape', 'sex',
  'anus', 'turd', 'slut', 'whor', 'cum', 'dyke', 'gook', 'tard', 'homo', 'bitch', 'crap', 'fart', 'nazi', 'hitler', 'porn', 'penis', 'vagin',
  'boob', 'prick', 'wank', 'jizz', 'queer', 'negro', 'rectum', 'orgy', 'pimp', 'poop', 'puke', 'vomit', 'moron', 'idiot', 'cretin', 'bastard',
  'butt', 'dung', 'christ', 'jesus', 'satan', 'allah', 'smeg', 'tits', 'titt', 'nutsack', 'balls', 'hore', 'dumb', 'damn', 'hell', 'kill', 'dead', 'death',
];
/** Fragments that only matter at the start or end of a name ("ass", "bum", "gay", "pee"). */
const BLOCK_EDGES = ['ass', 'bum', 'gay', 'pee', 'poo', 'tit', 'sob', 'wop', 'jew', 'god', 'die', 'pig', 'fat', 'rat', 'cat', 'dog', 'bat', 'pus', 'gob', 'wee', 'sin'];
/** Whole-word matches: real words and well-known names. */
const BLOCK_WORDS = new Set([
  'dark', 'bone', 'gore', 'king', 'lord', 'goth', 'grim', 'hunt', 'boar', 'bear', 'wolf', 'wyrm', 'drake', 'skull', 'blood', 'ghoul', 'witch', 'troll',
  'giant', 'ogre', 'mage', 'tomb', 'doom', 'rage', 'fang', 'claw', 'thud', 'murk', 'skeg', 'brute', 'grunt', 'spitz', 'brock', 'rogue', 'knight',
  'baron', 'duke', 'earl', 'warden', 'bishop', 'mortal', 'vesper', 'marsh', 'strand', 'umber', 'nettle', 'harrow', 'garrow', 'burrow', 'grub', 'brogg',
  'kobold', 'orcus', 'wrenn', 'tarrant', 'moloch', 'drogg', 'gnarl', 'snark', 'gnash', 'grit', 'brisk', 'thrust',
]);

/** Levenshtein distance, bailing out above `max` (the model only needs "within 1"). */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min((prev[j] as number) + 1, (cur[j - 1] as number) + 1, (prev[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length] as number;
}

const GOOD_ONSET = /^(?:br|cr|dr|fr|gr|kr|pr|tr|th|sh|ch|wh|sk|sl|sm|sn|sp|st|sw|bl|cl|fl|gl|pl|kn|gn|gh|kh|ph|sc|dh|vr|zh|zr|ts|sz|vh|wr|hr|qu|thr|skr|shr|spr|str|spl|squ)/;

/** Why a candidate fails, or null when it is fine. `training` is the family's own list (lowercase). Exported for the tests. */
export function rejectReason(family: BossFamily, w: string, training: ReadonlySet<string> | Iterable<string> = modelFor(family).names): string | null {
  if (!/^[a-z]+$/.test(w)) return 'letters';
  if (w.length < 4 || w.length > 10) return 'length';
  if (w.length < LENGTH[family][0] || w.length > LENGTH[family][1]) return 'length';
  if (/(.{3,}).*\1/.test(w)) return 'repeat';
  let cons = 0;
  let vows = 0;
  let hasVowel = false;
  for (const c of w) {
    if (isV(c)) {
      vows++;
      cons = 0;
      hasVowel = true;
    } else {
      cons++;
      vows = 0;
    }
    if (vows > MAX_VOWELS) return 'vowels';
    if (cons > MAX_CONSONANTS[family]) return 'consonants';
  }
  if (!hasVowel) return 'novowel';
  if (/(.)\1\1/.test(w)) return 'triple';
  // Pronounceable: an opening pair must be a known onset, and a name may not end in two different stranded consonants unless it is a plain stop cluster.
  if (/^[bcdfghjklmnpqrstvwxz]{2}/.test(w) && !GOOD_ONSET.test(w)) return 'onset';
  if (/[bcdfghjklmnpqrstvwxz]{3}$/.test(w)) return 'coda';
  if (/[bcdfghjklmnpqrstvwxz]{2}$/.test(w) && !/(?:rk|sk|st|rt|rg|rd|nd|nk|ng|th|sh|ck|kk|gg|tt|zz|ll|rr|mm|nn|dd|ss|ff|lk|lt|ld|rn|rm|rl|rs|sp|xt|rx|zk|kt|nt)$/.test(w)) return 'coda2';
  for (const s of BLOCK_SUBSTRINGS) if (w.includes(s)) return `block:${s}`;
  for (const s of BLOCK_EDGES) if (w.startsWith(s) || w.endsWith(s)) return `edge:${s}`;
  if (BLOCK_WORDS.has(w)) return 'word';
  const list = training instanceof Set ? training : new Set(training);
  if (list.has(w)) return 'training';
  for (const t of list) {
    if (Math.abs(t.length - w.length) <= 1 && editDistance(t, w, 1) <= 1) return 'near';
    // A chopped or extended training name is no new name either.
    if (t.length >= 4 && (w.includes(t) || t.includes(w))) return 'piece';
  }
  return null;
}

/** One name for a family from the rng: sampled until a candidate passes (always returns something). */
export function generateName(family: BossFamily, rng: Rng): string {
  const m = modelFor(family);
  for (let i = 0; i < 400; i++) {
    const w = sample(m, rng);
    if (rejectReason(family, w, m.names) === null) return (w[0] as string).toUpperCase() + w.slice(1);
  }
  // Not reached in practice; a fixed safe name keeps the call total.
  return 'Varrow';
}

/** The family's training names, lowercase (for the tests). */
export function trainingNames(family: BossFamily): ReadonlySet<string> {
  return modelFor(family).names;
}

// --------------------------------------------------------------------------- epithets

/** Epithets by kit id: appended after the name ("Grisk the Red-Handed", "Brakka Skullsplitter"). Plain English, original. */
const KIT_EPITHETS: Record<string, string[]> = {
  berserker: ['the Red-Handed', 'Skullsplitter', 'the Unchained', 'the Roaring', 'Wall-Breaker', 'the Fury-Ridden', 'Rage-Born', 'the Blind Swing', 'Door-Smasher'],
  assassin: ['the Quiet Knife', 'the Unseen', 'Softstep', 'the Last Look', 'Thin-Blade', 'the Whisper-Blade', 'the Hand in the Dark', 'Shadow-at-Your-Back'],
  grappler: ['Bonecrusher', 'the Gripper', 'Iron-Hug', 'the Vise', 'Hold-Fast', 'the Long Reach', 'Breath-Taker', 'the Tight Embrace'],
  packalpha: ['Howl-Mother', 'Howl-Father', 'the Pack-Caller', 'the Loud One', 'Packbreaker', 'the Gnasher', 'Lead-Throat', 'the First Howl'],
  warlord: ['the Iron Voice', 'the Banner-Bearer', 'the Drillmaster', 'War-Caller', 'the Hard Captain', 'the Unbroken', 'of the Long March', 'the Second Wind'],
  darkpriest: ['the Gravecaller', 'the Hollow Prayer', 'Dusk-Speaker', 'the Black Psalm', 'Stillhand', 'the Cold Blessing', 'the Hush-Maker', 'the Candle-Snuffer'],
  spiritguard: ['of the Pale Ring', 'of the Bright Ward', 'the Ring-Warden', 'Lightkeeper', 'of the Burning Circle', 'the Halo-Bound', 'Keeper of the Glow'],
  summoner: ['the Caller', 'Spirit-Binder', 'the Many-Handed', 'Door-Opener', 'the Beckoner', 'of the Second Shadow', 'the Unseen Host'],
  hexer: ['the Sour Tongue', 'the Hex-Eyed', 'Curse-Weaver', 'the Ill-Wisher', 'the Bitter Word', 'the Bad-Luck Bringer', 'the Evil Whisper', 'the Spoiler'],
};

/** Epithets by family, for a boss with no kit (and a share of those with one). */
const FAMILY_EPITHETS: Record<BossFamily, string[]> = {
  goblinoid: ['the Sly', 'Tooth-Gatherer', 'the Sharp-Eared', 'the Pot-Stirrer', 'the Mean', 'the Knife-Lover', 'Loot-Hoarder', 'the Cheat', 'Rat-Chaser'],
  giant: ['the Heavy', 'Mountain-Walker', 'the Door-Filler', 'Stone-Fist', 'the Long Shadow', 'Ground-Shaker', 'the Slow Thunder', 'the Big Quiet'],
  hag: ['the Whisperer', 'of the Wet Hearth', 'Mother-of-Mist', 'the Kettle-Keeper', 'the Soft Cackle', 'of the Black Pond', 'the Sleepless', 'Old Wishmouth'],
  undead: ['the Unburied', 'the Long Dead', 'Cold-Breath', 'the Hungry Dark', 'the Still One', 'of the Empty Hall', 'the Pale Warden', 'Grave-Cold'],
  beast: ['the Hunter', 'the Wild', 'Claw-and-Fang', 'the Restless', 'of the Deep Den', 'the Gaunt', 'Night-Prowler', 'the Hungry'],
  dragon: ['the Ancient', 'the Hoard-Lord', 'of the Burning Skies', 'the Patient Flame', 'Scale-Mantled', 'the Last Wyrm', 'the Old Fire', 'Wing-of-Ruin'],
  fiend: ['the Bound', 'the Contract-Keeper', 'of the Ninth Door', 'the Smiling Debt', 'the Ash-Tongued', 'Soul-Counter', 'the Burning Oath', 'the Cruel Clause'],
  humanoid: ['the Hardened', 'the Unlucky', 'Blade-for-Hire', 'the Grey Captain', 'the Scarred', 'of Ten Fights', 'the Patient', 'the Bold'],
};

// --------------------------------------------------------------------------- identity

export interface BossIdentity {
  family: BossFamily;
  /** "Grisk". */
  name: string;
  /** "the Red-Handed". */
  epithet: string;
  /** "Grisk the Red-Handed". */
  full: string;
}

/** Share of kitted bosses whose epithet comes from the kit (the rest take a family one: the creature's own epithet is the default). */
const KIT_EPITHET_SHARE = 0.4;

/**
 * The boss's name and epithet, from the floor seed alone (so a resumed floor, a retry and the balance harness agree).
 * `type` is the stat block's creature type, used when the stat block id has no family of its own.
 */
export function bossIdentity(floorSeed: number, defId: string, kitId?: string, type?: string): BossIdentity {
  const family = familyOf(defId, type);
  const rng = new Rng(hashSeed(floorSeed, `bossname:${defId}`));
  const name = generateName(family, rng);
  const kitBank = kitId ? KIT_EPITHETS[kitId] : undefined;
  const bank = kitBank && rng.chance(KIT_EPITHET_SHARE) ? kitBank : FAMILY_EPITHETS[family];
  const epithet = rng.pick(bank);
  return { family, name, epithet, full: `${name} ${epithet}` };
}

export const EPITHET_BANKS = { kit: KIT_EPITHETS, family: FAMILY_EPITHETS };

/** Give the floor's boss its name: `name` becomes "Grisk the Red-Handed" (shown everywhere) and `epithet` keeps the second half. */
export function nameBoss(boss: Creature, floorSeed: number, kitId: string | undefined, type: string | undefined): BossIdentity {
  const id = bossIdentity(floorSeed, boss.defId, kitId, type);
  boss.name = id.full;
  boss.epithet = id.epithet;
  return id;
}

/** "Grisk" from a named boss ("Grisk the Red-Handed"), else the creature's name. */
export function shortName(c: Pick<Creature, 'name' | 'epithet'>): string {
  return c.epithet && c.name.endsWith(` ${c.epithet}`) ? c.name.slice(0, -c.epithet.length - 1) : c.name;
}

/** "the Goblin Boss" for a plain creature, "Grisk the Red-Handed" for a named boss (for lines that read "The ... drops its hoard"). */
export function theName(c: Pick<Creature, 'name' | 'epithet'>): string {
  return c.epithet ? c.name : `the ${c.name}`;
}
