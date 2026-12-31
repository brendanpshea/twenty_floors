import type { Skill } from '../core/types';

/**
 * What a group makes of being talked to, by family (HOUSE RULE, original text; rules in src/rules/talk.ts). The words say only what the game
 * does: what it costs, and that they pass, leave, join or fight. No invented people, places or quarrels.
 */
export type TalkFamily = 'people' | 'warband' | 'giant' | 'fiend' | 'undead' | 'dragon' | 'other';
export type TalkSkillId = Extract<Skill, 'persuasion' | 'deception' | 'intimidation'>;
/** What persuading them costs: gold (a share of it for food), blood (hit points), or nothing. */
export type TalkCurrency = 'gold' | 'food' | 'blood';

export interface FamilyTalk {
  /** The skill they give way to: PLAIN_TALK.likes off the DC. */
  likes?: TalkSkillId;
  /** One line on the card that tells the player so. */
  line: string;
  /** Persuasion has a price here. */
  price?: TalkCurrency;
  /** Button texts for Persuasion, by ask. */
  persuade: { ignore: string; leave: string; join: string };
}

export const FAMILY_TALK: Record<TalkFamily, FamilyTalk> = {
  people: { likes: 'persuasion', line: 'An offer of gold works best on them.', price: 'gold', persuade: { ignore: 'Pay to pass', leave: 'Pay them to leave', join: 'Hire one' } },
  warband: { likes: 'intimidation', line: 'Threats work best on them.', price: 'gold', persuade: { ignore: 'Pay to pass', leave: 'Pay them to leave', join: 'Hire one' } },
  giant: { likes: 'deception', line: 'They are easy to fool.', price: 'food', persuade: { ignore: 'Offer food to pass', leave: 'Offer food if they leave', join: 'Offer food if one joins you' } },
  fiend: { likes: 'persuasion', line: 'They like a bargain, and want blood for it.', price: 'blood', persuade: { ignore: 'Give blood to pass', leave: 'Give blood if they leave', join: 'Give blood for the service of one' } },
  undead: { likes: 'persuasion', line: 'Good manners work best on them.', persuade: { ignore: 'Ask politely to pass', leave: 'Ask them to leave', join: 'Ask one to join you' } },
  dragon: { likes: 'persuasion', line: 'Flattery and gold work best on them.', price: 'gold', persuade: { ignore: 'Offer tribute to pass', leave: 'Offer tribute if they leave', join: 'Offer tribute if one joins you' } },
  other: { line: 'They will hear you out.', persuade: { ignore: 'Ask to pass', leave: 'Ask them to leave', join: 'Ask one to join you' } },
};

/** The other two skills say the same thing to everybody. */
export const SKILL_ASKS: Record<'deception' | 'intimidation', Partial<Record<'ignore' | 'leave', string>>> = {
  deception: { ignore: 'Bluff your way past', leave: 'Trick them into leaving' },
  intimidation: { ignore: 'Threaten them to stand aside', leave: 'Scare them off' },
};

/** The Warlock's false face: they take it for one of their own. */
export const DISGUISE_ASKS = { ignore: 'Pass as one of them', leave: 'Order them to leave', join: 'Order one to follow you', attack: 'Send them against the others' } as const;

/** What a group of beasts is like today, and the one thing that works on it (Animal Handling). */
export type BeastMood = 'hungry' | 'wary' | 'nervous';
export const BEAST_MOODS: Record<BeastMood, { line: string; label: string; hint: string; ask: 'ignore' | 'leave' }> = {
  hungry: { line: 'hungry', label: 'Throw food', hint: 'They let you pass.', ask: 'ignore' },
  wary: { line: 'wary', label: 'Back away slowly', hint: 'They stay put, unless you come right up to them.', ask: 'ignore' },
  nervous: { line: 'nervous', label: 'Drive off', hint: 'They leave this floor.', ask: 'leave' },
};

/** Beasts that only bite: no handling at all. */
export const VERMIN: readonly string[] = ['giant_rat', 'giant_spider', 'giant_frog', 'giant_toad', 'swarm_of_bats', 'swarm_of_venomous_snakes'];
/** Clever enough by the numbers, but nothing you would hold a conversation with. */
export const NO_SPEECH: readonly string[] = [
  'hell_hound', 'worg', 'winter_wolf', 'wyvern', 'remorhaz', 'giant_vulture', 'giant_eagle', 'ettercap', 'chuul', 'otyugh', 'phase_spider', 'roper', 'cloaker', 'grimlock',
];
/** Not beasts by type, but animals to anyone standing in front of one: handled, not talked to. */
export const BEASTLIKE: readonly string[] = [
  'hell_hound', 'worg', 'winter_wolf', 'wyvern', 'remorhaz', 'giant_vulture', 'giant_eagle', 'death_dog', 'owlbear', 'griffon', 'hippogriff', 'basilisk', 'chimera', 'bulette', 'hydra', 'roc',
];
/** Goblins and their kin (fey here) and kobolds (dragons here). */
export const isWarband = (defId: string): boolean => /goblin|bugbear|kobold/.test(defId);
