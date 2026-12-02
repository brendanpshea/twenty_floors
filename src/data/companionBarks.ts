import type { CompanionDef } from '../core/types';

/**
 * What a companion says: short lines in a speech bubble over its head (never in the log). Edit the pools below to change the wording;
 * no code needs to change. Rules for the lines: plain and short (at most 28 characters per line, 2 lines), a few variants per kind so a
 * repeat is rare. Beasts (voice 'beast') never talk: their lines are a sound word like "*growl*" or a "!".
 */
export type BarkKind =
  | 'teachStance'
  | 'teachAbility'
  | 'teachDisperse'
  | 'teachRest'
  | 'spotTrap'
  | 'spotCrack'
  | 'spotIce'
  | 'spotMonsters'
  | 'spotCache'
  | 'hurt50'
  | 'hurt25'
  | 'dispersed'
  | 'returned'
  | 'heroLow'
  | 'bossDown'
  /** A boss kit (src/rules/bossKits.ts): the hero holds its bane (the line names it), or has none (the line names the danger). */
  | 'bossBane'
  | 'bossDanger'
  /** Floor 1, once a run: a remark about the hero's species (SPECIES_BARKS). */
  | 'meetSpecies';

export type BarkLine = string;

export interface BarkKindDef {
  /** 'core' kinds are kept with chatter on "fewer"; 'extra' kinds only with "on". */
  tier: 'core' | 'extra';
  /** 'major' kinds are rare and matter (a faint, a return, a danger spotted): a shorter cooldown. */
  major: boolean;
  /** A "teach once" line: said at most once a run, only at a calm moment, never in a fight. */
  teach: boolean;
}

export const BARK_KINDS: Record<BarkKind, BarkKindDef> = {
  teachStance: { tier: 'extra', major: false, teach: true },
  teachAbility: { tier: 'extra', major: false, teach: true },
  teachDisperse: { tier: 'extra', major: false, teach: true },
  teachRest: { tier: 'extra', major: false, teach: true },
  spotTrap: { tier: 'core', major: true, teach: false },
  spotCrack: { tier: 'core', major: true, teach: false },
  spotIce: { tier: 'core', major: true, teach: false },
  spotMonsters: { tier: 'core', major: true, teach: false },
  spotCache: { tier: 'extra', major: false, teach: false },
  hurt50: { tier: 'extra', major: false, teach: false },
  hurt25: { tier: 'core', major: true, teach: false },
  dispersed: { tier: 'core', major: true, teach: false },
  returned: { tier: 'core', major: true, teach: false },
  heroLow: { tier: 'extra', major: false, teach: false },
  bossDown: { tier: 'extra', major: false, teach: false },
  bossBane: { tier: 'core', major: true, teach: false },
  bossDanger: { tier: 'core', major: true, teach: false },
  meetSpecies: { tier: 'extra', major: false, teach: true },
};

/** The order the one-time lessons come in. */
export const TEACH_ORDER: BarkKind[] = ['teachStance', 'teachAbility', 'teachDisperse', 'teachRest'];

export type BarkPool = Partial<Record<BarkKind, BarkLine[]>>;

/** Fallbacks by voice, for a companion with no pool of its own. */
export const DEFAULT_POOLS: Record<CompanionDef['voice'], BarkPool> = {
  speech: {
    teachStance: ['Set my stance below.'],
    teachAbility: ['I have a trick or two.'],
    teachDisperse: ['If I fall, I vanish.'],
    teachRest: ['Short rests heal me.'],
    spotTrap: ['Trap ahead.', 'Careful. A trap.'],
    spotCrack: ['That floor looks weak.'],
    spotIce: ['That ice looks thin.'],
    spotMonsters: ['Something ahead.', 'We are not alone.'],
    spotCache: ['Look there.', 'Something is hidden there.'],
    hurt50: ['I am hurt.', 'That stung.'],
    hurt25: ['I cannot take much more.', 'Badly hurt!'],
    dispersed: ['I cannot stay...'],
    returned: ['Back again.', 'Rested. Ready.'],
    heroLow: ['You are hurt. Careful!'],
    bossDown: ['Well fought!', 'It is done.'],
    bossBane: ['Use your potion!'],
    bossDanger: ['Careful. This one is dangerous.'],
  },
  beast: {
    teachStance: ['*chirp*'],
    teachAbility: ['*growl*'],
    teachDisperse: ['*whimper*'],
    teachRest: ['*pant*'],
    spotTrap: ['!'],
    spotCrack: ['!'],
    spotIce: ['!'],
    spotMonsters: ['!'],
    spotCache: ['!'],
    hurt50: ['*whines*'],
    hurt25: ['*whimper*', '*yelp!*'],
    dispersed: ['*yelp*'],
    returned: ['*chirp!*'],
    heroLow: ['*whine*'],
    bossDown: ['*howl*'],
    bossBane: ['!'],
    bossDanger: ['*growl*'],
  },
};

/** Per-companion pools, by companion id. */
export const BARKS: Record<string, BarkPool> = {
  // Sphinx of Wonder: a small, kind, slightly formal talker.
  sphinx_of_wonder: {
    teachStance: ['Set my stance below.'],
    teachAbility: ['I sing wounds closed.'],
    teachDisperse: ['If I fall, I vanish.'],
    teachRest: ['Short rests heal me fully.'],
    spotTrap: ['Trap ahead.', 'Careful. A trap.', 'Wait. Something is rigged.'],
    spotCrack: ['Something is off about that floor.', 'That floor looks weak.'],
    spotIce: ['That ice looks thin.', 'Thin ice. Careful.'],
    spotMonsters: ['Something ahead.', 'I hear movement.', 'We are not alone.'],
    spotCache: ['Look there.', 'Something is hidden.'],
    hurt50: ['I am hurt.', 'That stung.', 'Half my strength is gone.'],
    hurt25: ['I cannot take much more.', 'Badly hurt!', 'Help me!'],
    dispersed: ['I... cannot stay.', 'Fading...'],
    returned: ['I am back.', 'Rested. Ready.', 'Here again.'],
    heroLow: ['You are hurt. Careful!', 'Your health, friend!', 'Heal up!'],
    bossDown: ['Well fought!', 'It is done.', 'We did it.'],
    bossBane: ['Use your potion!', 'Drink it now!'],
    bossDanger: ['Careful. This one is dangerous.', 'Be wary of this one.'],
  },
  // Pseudodragon: understands speech but cannot talk. Chirps, hisses, puffs smoke.
  pseudodragon: {
    teachStance: ['*chirp*'],
    teachAbility: ['*hiss*'],
    teachDisperse: ['*whimper*'],
    teachRest: ['*puff*'],
    spotTrap: [
      '!',
      '! *hiss*',
      '!',
    ],
    spotCrack: [
      '!',
      '! *chirp*',
    ],
    spotIce: [
      '!',
      '! *hiss*',
    ],
    spotMonsters: [
      '!',
      '! *hiss*',
      '!',
    ],
    spotCache: ['!'],
    hurt50: ['*hiss*', '*chirp!*', '*puff*'],
    hurt25: ['*whimper*', '*shriek!*', '*whine*'],
    dispersed: ['*shriek*', '*yelp*'],
    returned: ['*chirp!*', '*puff*', '*purr*'],
    heroLow: ['*chirp?*', '*whine*'],
    bossDown: ['*chirp!*', '*puff!*'],
    bossBane: ['!', '! *hiss*'],
    bossDanger: ['*hiss*', '! *hiss*'],
  },
  // Blink Dog: a fey hound. Barks, yips and whines.
  blink_dog: {
    teachStance: ['*woof*'],
    teachAbility: ['*yip!*'],
    teachDisperse: ['*whimper*'],
    teachRest: ['*pant*'],
    spotTrap: [
      '!',
      '! *woof*',
      '!',
    ],
    spotCrack: [
      '!',
      '! *whine*',
    ],
    spotIce: [
      '!',
      '! *whine*',
    ],
    spotMonsters: [
      '!',
      '! *growl*',
      '!',
    ],
    spotCache: ['!'],
    hurt50: ['*whines*', '*yip!*', '*huff*'],
    hurt25: ['*whimper*', '*yelp!*', '*whines*'],
    dispersed: ['*yelp*', '*howl*'],
    returned: ['*woof!*', '*yip!*', '*pant*'],
    heroLow: ['*whine*', '*bark!*'],
    bossDown: ['*howl*', '*woof!*', '*yip!*'],
    bossBane: ['!', '! *woof*'],
    bossDanger: ['*growl*', '! *growl*'],
  },
};

/** A light remark about the hero's species, said once on floor 1 (companion id -> species id -> lines). */
export const SPECIES_BARKS: Record<string, Record<string, BarkLine[]>> = {
  sphinx_of_wonder: {
    hopling: ['Such fine ears you have.', 'Your ears miss nothing.'],
    whiskerfolk: ['You walk so softly, friend.', 'Quiet paws. I like it.'],
  },
  pseudodragon: {
    hopling: ['*chirp?* *sniff*', '*puff* *tilts head*'],
    whiskerfolk: ['*hiss?* *sniff*', '*puff* *wary chirp*'],
  },
  blink_dog: {
    hopling: ['*yip!* *sniff sniff*', '*woof?* *tail wag*'],
    whiskerfolk: ['*woof?* *eyes the tail*', '*huff* *sniff*'],
  },
};

/** The pool for a companion and a kind: its own, else its voice's default. */
export function poolFor(companionId: string, voice: CompanionDef['voice'], kind: BarkKind, speciesId?: string): BarkLine[] {
  if (kind === 'meetSpecies') return (speciesId !== undefined ? SPECIES_BARKS[companionId]?.[speciesId] : undefined) ?? [];
  return BARKS[companionId]?.[kind] ?? DEFAULT_POOLS[voice][kind] ?? [];
}
