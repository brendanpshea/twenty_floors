import type { CompanionDef } from '../core/types';

/**
 * What a companion says: short lines in a speech bubble over its head, and in the log. Edit the pools below to change the wording;
 * no code needs to change. Rules for the lines: 1 to 6 words in the bubble, plain and short, a few variants per kind so a repeat is rare.
 *
 * A line is a string, or `{ say, log }`:
 * - Speaking companions (voice 'speech'): the bubble shows `say`; the log shows `Name: "log"` (or `say` when no `log`).
 * - Beasts (voice 'beast', they never talk): the bubble shows `say`, a sound word like "*growls*" or a "!". The log shows
 *   `Name <log>` (a phrase like "growls. Trap ahead.") or, with a plain string "*growls*", `Name growls.`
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
  | 'bossDown';

export type BarkLine = string | { say: string; log?: string };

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
};

/** The order the one-time lessons come in. */
export const TEACH_ORDER: BarkKind[] = ['teachStance', 'teachAbility', 'teachDisperse', 'teachRest'];

export type BarkPool = Partial<Record<BarkKind, BarkLine[]>>;

/** Fallbacks by voice, for a companion with no pool of its own. */
export const DEFAULT_POOLS: Record<CompanionDef['voice'], BarkPool> = {
  speech: {
    teachStance: [{ say: 'Set my stance below.', log: 'Close, Back, Focus or Guard. Set my stance in the party panel.' }],
    teachAbility: [{ say: 'I have a trick or two.', log: 'Check my abilities in the party panel.' }],
    teachDisperse: [{ say: 'If I fall, I vanish.', log: 'If I drop, I disperse. A long rest brings me back.' }],
    teachRest: [{ say: 'Short rests heal me.', log: 'A short rest heals me to full.' }],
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
  },
  beast: {
    teachStance: [{ say: '*chirp*', log: 'watches you. Set its stance (Close, Back, Focus, Guard) in the party panel.' }],
    teachAbility: [{ say: '*growl*', log: 'growls. Its abilities are in the party panel.' }],
    teachDisperse: [{ say: '*whimper*', log: 'whimpers. If it drops, it vanishes until your next long rest.' }],
    teachRest: [{ say: '*pant*', log: 'pants. A short rest heals it to full.' }],
    spotTrap: [{ say: '!', log: 'growls. Trap ahead.' }],
    spotCrack: [{ say: '!', log: 'paws at the floor. It looks weak.' }],
    spotIce: [{ say: '!', log: 'stops at the ice. It looks thin.' }],
    spotMonsters: [{ say: '!', log: 'freezes and stares ahead.' }],
    spotCache: [{ say: '!', log: 'sniffs at something hidden.' }],
    hurt50: ['*whines*'],
    hurt25: ['*whimper*', '*yelp!*'],
    dispersed: ['*yelp*'],
    returned: ['*chirp!*'],
    heroLow: ['*whine*'],
    bossDown: ['*howl*'],
  },
};

/** Per-companion pools, by companion id. */
export const BARKS: Record<string, BarkPool> = {
  // Sphinx of Wonder: a small, kind, slightly formal talker.
  sphinx_of_wonder: {
    teachStance: [{ say: 'Set my stance below.', log: 'Close, Back, Focus or Guard. Set my stance in the party panel.' }],
    teachAbility: [{ say: 'I sing wounds closed.', log: 'Healing Word: I heal you from 60 ft, as a bonus action.' }],
    teachDisperse: [{ say: 'If I fall, I vanish.', log: 'If I drop, I disperse. A long rest brings me back.' }],
    teachRest: [{ say: 'Short rests heal me fully.', log: 'A short rest heals me to full.' }],
    spotTrap: ['Trap ahead.', 'Careful. A trap.', 'Wait. Something is rigged.'],
    spotCrack: ['Something is off about that floor.', 'That floor looks weak.'],
    spotIce: ['That ice looks thin.', 'Thin ice. Careful.'],
    spotMonsters: ['Something ahead.', 'I hear movement.', 'We are not alone.'],
    hurt50: ['I am hurt.', 'That stung.', 'Half my strength is gone.'],
    hurt25: ['I cannot take much more.', 'Badly hurt!', 'Help me!'],
    dispersed: ['I... cannot stay.', 'Fading...'],
    returned: ['I am back.', 'Rested. Ready.', 'Here again.'],
    heroLow: ['You are hurt. Careful!', 'Your health, friend!', 'Heal up!'],
    bossDown: ['Well fought!', 'It is done.', 'We did it.'],
  },
  // Pseudodragon: understands speech but cannot talk. Chirps, hisses, puffs smoke.
  pseudodragon: {
    teachStance: [{ say: '*chirp*', log: 'chirps. Set its stance (Close, Back, Focus, Guard) in the party panel.' }],
    teachAbility: [{ say: '*hiss*', log: 'hisses. Fire Bolt burns from range, so it stays back.' }],
    teachDisperse: [{ say: '*whimper*', log: 'whimpers. If it drops, it vanishes until your next long rest.' }],
    teachRest: [{ say: '*puff*', log: 'puffs smoke. A short rest heals it to full.' }],
    spotTrap: [
      { say: '!', log: 'hisses. Trap ahead.' },
      { say: '! *hiss*', log: 'flares its tail at a trap.' },
      { say: '!', log: 'chirps and points its snout at a trap.' },
    ],
    spotCrack: [
      { say: '!', log: 'hovers over the floor. It looks weak.' },
      { say: '! *chirp*', log: 'circles a weak patch of floor.' },
    ],
    spotIce: [
      { say: '!', log: 'hovers over the ice. It looks thin.' },
      { say: '! *hiss*', log: 'snorts at the thin ice.' },
    ],
    spotMonsters: [
      { say: '!', log: 'hisses and stares ahead.' },
      { say: '! *hiss*', log: 'puffs smoke at something ahead.' },
      { say: '!', log: 'goes still, eyes narrowed.' },
    ],
    hurt50: ['*hiss*', '*chirp!*', '*puff*'],
    hurt25: ['*whimper*', '*shriek!*', '*whine*'],
    dispersed: ['*shriek*', '*yelp*'],
    returned: ['*chirp!*', '*puff*', '*purr*'],
    heroLow: ['*chirp?*', '*whine*'],
    bossDown: ['*chirp!*', '*puff!*'],
  },
  // Blink Dog: a fey hound. Barks, yips and whines.
  blink_dog: {
    teachStance: [{ say: '*woof*', log: 'woofs. Set its stance (Close, Back, Focus, Guard) in the party panel.' }],
    teachAbility: [{ say: '*yip!*', log: 'yips. It blinks beside foes and bites for extra damage.' }],
    teachDisperse: [{ say: '*whimper*', log: 'whimpers. If it drops, it vanishes until your next long rest.' }],
    teachRest: [{ say: '*pant*', log: 'pants. A short rest heals it to full.' }],
    spotTrap: [
      { say: '!', log: 'growls. Trap ahead.' },
      { say: '! *woof*', log: 'barks once at a trap.' },
      { say: '!', log: 'sniffs the floor and backs away. A trap.' },
    ],
    spotCrack: [
      { say: '!', log: 'sniffs the floor and stops. It looks weak.' },
      { say: '! *whine*', log: 'whines at a weak patch of floor.' },
    ],
    spotIce: [
      { say: '!', log: 'stops at the ice. It looks thin.' },
      { say: '! *whine*', log: 'whines at the thin ice.' },
    ],
    spotMonsters: [
      { say: '!', log: 'growls low, ears up.' },
      { say: '! *growl*', log: 'freezes and stares ahead.' },
      { say: '!', log: 'sniffs the air. Something ahead.' },
    ],
    hurt50: ['*whines*', '*yip!*', '*huff*'],
    hurt25: ['*whimper*', '*yelp!*', '*whines*'],
    dispersed: ['*yelp*', '*howl*'],
    returned: ['*woof!*', '*yip!*', '*pant*'],
    heroLow: ['*whine*', '*bark!*'],
    bossDown: ['*howl*', '*woof!*', '*yip!*'],
  },
};

/** The pool for a companion and a kind: its own, else its voice's default. */
export function poolFor(companionId: string, voice: CompanionDef['voice'], kind: BarkKind): BarkLine[] {
  return BARKS[companionId]?.[kind] ?? DEFAULT_POOLS[voice][kind] ?? [];
}
