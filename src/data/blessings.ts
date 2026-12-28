import type { BlessingId } from '../core/types';

/**
 * Blessings (HOUSE RULE, after the supernatural gifts of the tabletop game's Dungeon Master's Guide; every name, text and number here is our own): lasting
 * gifts of old gods and heroes, offered three at a time at a shrine (src/rules/blessings.ts, src/game/shrine.ts). What was a house rule for everybody, or a
 * change to a class, is a named gift here, so the classes can stay with the written rules.
 */
export interface BlessingDef {
  id: BlessingId;
  /** Who gives it, and what they are known for. */
  name: string;
  of: string;
  /** What it does, one or two short sentences. `{dice}` is Brigid's dice at the hero's level. */
  does: string;
  /** What they say as they give it. */
  line: string;
}

export const BLESSINGS: readonly BlessingDef[] = [
  {
    id: 'asclepius',
    name: 'Asclepius',
    of: 'who healed too well',
    does: 'Once per long rest, when a fight would drop you to 0 hit points, you get up with half of them instead.',
    line: "I raised a man from the dead once, and was struck by lightning for it. They've been very clear with me since. So this is not that. You were only resting.",
  },
  {
    id: 'skadi',
    name: 'Skadi',
    of: 'huntress of the snows',
    does: "Your Hunter's Mark needs no concentration, so it can stand beside another spell.",
    line: "I was allowed to choose a husband, but only by looking at his feet. I got the wrong one. Always look at the whole animal.",
  },
  {
    id: 'brigid',
    name: 'Brigid',
    of: 'of the forge and the hearth',
    does: 'Once on each of your turns, a weapon hit or a cantrip of yours deals {dice} more fire damage.',
    line: "It's the same fire that boils the kettle, so do be polite to it. And if you're near a kettle, I take mine with honey.",
  },
  {
    id: 'twins',
    name: 'Castor and Pollux',
    of: 'the twins',
    does: 'With a foe between you and an ally, you both have +2 to hit it in melee.',
    line: "We share everything, even being dead. We take it in turns. If one of you stands behind him, he can only be rude to the other.",
  },
  {
    id: 'heracles',
    name: 'Heracles',
    of: 'of the twelve labours',
    does: 'You can Push as a bonus action, on top of your attacks.',
    line: "Everybody asks about the lion. Mostly I moved things that didn't want to be moved. There was a stable I still don't talk about.",
  },
  {
    id: 'hermes',
    name: 'Hermes',
    of: 'of merchants, thieves and lucky finds',
    does: 'Everything you buy costs 15% less, and your searches count as 5 better when you find something.',
    line: "It fell off a cart. I was driving the cart, so I'm in a position to know.",
  },
];

export const blessingDef = (id: string): BlessingDef | undefined => BLESSINGS.find((b) => b.id === id);
