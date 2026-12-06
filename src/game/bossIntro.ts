import type { BossIntroInfo } from '../core/types';
import { Rng, hashSeed } from '../core/rng';
import { getItem, kitOf, heldBane } from '../rules';
import { familyOf, shortName, type BossFamily } from '../rules/bossNames';
import { floorEpitaph } from '../data/monsterLore';
import type { FloorState, MonsterState } from './floorState';

/**
 * The boss's spoken line as the fight opens (HOUSE RULE, original): a few per kit, a few per family when there is no kit. Short, a
 * little menacing, nothing gory. `{you}` is the hero's name.
 */
const KIT_LINES: Record<string, string[]> = {
  berserker: ['Come closer. I am already angry.', 'Hold still. This will be loud.', 'I never learned to stop.'],
  assassin: ['You did not hear me arrive.', 'Do not turn around.', 'I was behind you a while ago.'],
  grappler: ['Come here. I do not let go.', 'You will fit in my arms.', 'Hold still, little one.'],
  packalpha: ['Listen. They are coming.', 'My pack is hungry. So am I.', 'One howl, and you are surrounded.'],
  warlord: ['Form up. Make it quick.', 'I have beaten better than you.', 'No one leaves my hall.'],
  darkpriest: ['Kneel. It is a quiet end.', 'The dead are listening.', 'Be still. Be silent.'],
  spiritguard: ['Step into the light, if you dare.', 'This ground is guarded.', 'The ring will not break for you.'],
  summoner: ['I did not come alone.', 'Friends, we have a guest.', 'Come. Meet my companions.'],
  hexer: ['Bad luck follows you in here.', 'I have already cursed your name.', 'Everything you try will sour.'],
};

const FAMILY_LINES: Record<BossFamily, string[]> = {
  goblinoid: ['You walk into my place, you pay.', 'Shiny things. Give them here.', 'Get them! Get them all!'],
  giant: ['Small thing. Go home.', 'You are in my way.', 'The floor shakes when I stand.'],
  hag: ['Come in, dearie. Warm yourself.', 'I smelled you on the stairs.', 'Such a lovely little spirit.'],
  undead: ['The dark has waited for you.', 'Rest. Rest is all that is left.', 'I remember being warm.'],
  beast: ['A low growl is all the warning you get.', 'This den is mine.', 'You smell of fear.'],
  dragon: ['Little thief. Look upon what you wish to steal.', 'I have slept on gold longer than your kind has had names.', 'Speak quickly. I tire of guests.'],
  fiend: ['A bargain, then. Your life for mine.', 'Everything has a price.', 'I have been expecting you. Read the terms.'],
  humanoid: ['You made it this far. Pity.', 'Last chance to turn back.', 'Let us settle this.'],
};

/** The line for a boss, picked by the floor seed (stable on a resume, so the same boss always says the same thing). */
export function bossLine(seed: number, family: BossFamily, kitId?: string): string {
  const rng = new Rng(hashSeed(seed, 'bossline'));
  const kitLines = kitId ? KIT_LINES[kitId] : undefined;
  // A kit's lines first; a family line now and then so the same kit does not always speak the same way.
  const pool = kitLines && rng.chance(0.4) ? kitLines : FAMILY_LINES[family];
  return rng.pick(pool);
}

/** A family's name for the creature kind in the small type line ("Goblin Boss"): the stat block's own name. */
function typeLabel(m: MonsterState): string {
  return m.def?.name ?? m.creature.name;
}

const CR_FRACTIONS: Record<string, string> = { '0.125': '1/8', '0.25': '1/4', '0.5': '1/2' };

/** The line D&D players look for under a name: "Large Dragon, CR 10" (size, creature type, challenge rating). Empty when there is no stat block. */
export function creatureLine(def: { size: string; type: string; cr?: number } | undefined): string {
  if (!def) return '';
  const cap = (w: string): string => w.charAt(0).toUpperCase() + w.slice(1);
  const base = `${cap(def.size)} ${cap(def.type)}`;
  if (typeof def.cr !== 'number') return base;
  return `${base}, CR ${CR_FRACTIONS[String(def.cr)] ?? def.cr}`;
}

/** Everything the intro banner shows, from the floor as it stands. */
export function buildBossIntro(state: FloorState, boss: MonsterState): BossIntroInfo {
  const c = boss.creature;
  const kit = kitOf(c);
  const family = familyOf(c.defId, boss.def?.type);
  const info: BossIntroInfo = {
    defId: c.defId,
    key: c.id,
    depth: state.depth,
    name: shortName(c),
    epithet: c.epithet ?? '',
    typeLabel: typeLabel(boss),
    kindLine: creatureLine(boss.def),
    family,
    line: bossLine(state.plan.seed, family, kit?.id),
    talk: boss.def?.parley === true,
  };
  const epitaph = floorEpitaph(c.defId, state.plan.seed);
  if (epitaph) info.epitaph = { text: epitaph.text, attribution: epitaph.attribution };
  if (kit) {
    const held = heldBane(kit, state.pc.inventory.filter((q) => q.quantity > 0).map((q) => q.itemId), boss.def?.id);
    if (held) {
      const item = getItem(held);
      info.bane = { itemId: held, name: item?.name ?? held };
    } else if (state.caches.some((k) => k.bane && k.searched)) {
      info.hint = kit.hint;
    }
  }
  return info;
}

/** Families whose intro the hero has seen, per run (a repeat is shortened). Kept in memory: a reload shows the long one again, which is fine. */
const seen = new Map<number, Set<BossFamily>>();

/** Mark the family seen for this run; true when it already was (the short intro). */
export function introSeenBefore(runSeed: number, family: BossFamily): boolean {
  let s = seen.get(runSeed);
  if (!s) seen.set(runSeed, (s = new Set()));
  const had = s.has(family);
  s.add(family);
  return had;
}

/** Timing of the intro in ms: the whole thing, and how long it waits before the camera pans (the pan fits inside the whole). */
export const INTRO_MS = { full: 3000, short: 1200, panDelay: 250 } as const;
