import type { CompanionDef } from '../core/types';

/**
 * What a companion says: short lines in a speech bubble over its head (never in the log). Edit the pools below to change the wording;
 * no code needs to change. Rules for the lines: plain and short (at most 28 characters per line, 2 lines), a few variants per kind so a
 * repeat is rare. EVERY companion talks, in its own voice (the owner's rule): the Pseudodragon through its telepathy, the Blink Dog
 * through the bond. The 'beast' voice (sound words only) is kept as a fallback for a future companion; none uses it now.
 */
export type BarkKind =
  | 'teachStance'
  | 'teachAbility'
  | 'teachDisperse'
  | 'teachRest'
  | 'spotTrap'
  | 'spotCrack'
  | 'spotIce'
  | 'spotSlime'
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
  /** Fight tactics, in the companion's own voice: an enemy's Shield, Counterspell and Misty Step, a lair action's warning, a ritual, an alarm. */
  | 'foeShield'
  | 'foeCounter'
  | 'foeMistyStep'
  | 'lairTelegraph'
  | 'objRitual'
  | 'objAlarm'
  /** Attackable objects (src/core/objects.ts): a keg next to the foes, an egg sac hatching, a sealed one (a warning), a boss's anchors (present, one broken, all broken) and a hidden spawner that opened (a surprise: said after the fact). */
  | 'objKeg'
  | 'objHatch'
  | 'objSealed'
  | 'objAnchor'
  | 'objAnchorBroken'
  | 'objUnanchored'
  | 'objSurprise'
  /** A trap leaves the hero poisoned or slowed for the next fight (src/data/traps.ts TRAP_LINGER). */
  | 'trapPoison'
  | 'trapSlow'
  /** Escapes (src/rules/escape.ts): the key-holder runs to guard the door; the vampire turns to mist; the hero reaches the coffin. */
  | 'keyholderFlees'
  | 'vampireMist'
  | 'coffinArrive'
  /** Parley (src/rules/parley.ts): a talker offers a game instead of a fight; the hero wins it (the talker joins); the hero loses (the fight begins). */
  | 'parleyOffer'
  | 'parleyWin'
  | 'parleyLose'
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
  spotSlime: { tier: 'core', major: true, teach: false },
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
  foeShield: { tier: 'core', major: false, teach: false },
  foeCounter: { tier: 'core', major: false, teach: false },
  foeMistyStep: { tier: 'core', major: false, teach: false },
  lairTelegraph: { tier: 'core', major: true, teach: false },
  objRitual: { tier: 'core', major: false, teach: false },
  objAlarm: { tier: 'core', major: false, teach: false },
  objKeg: { tier: 'core', major: false, teach: false },
  objHatch: { tier: 'core', major: false, teach: false },
  objSealed: { tier: 'core', major: false, teach: false },
  objAnchor: { tier: 'core', major: false, teach: false },
  objAnchorBroken: { tier: 'core', major: false, teach: false },
  objUnanchored: { tier: 'core', major: false, teach: false },
  objSurprise: { tier: 'core', major: false, teach: false },
  trapPoison: { tier: 'core', major: true, teach: false },
  trapSlow: { tier: 'core', major: true, teach: false },
  keyholderFlees: { tier: 'core', major: true, teach: false },
  vampireMist: { tier: 'core', major: true, teach: false },
  coffinArrive: { tier: 'core', major: true, teach: false },
  parleyOffer: { tier: 'core', major: true, teach: false },
  parleyWin: { tier: 'core', major: true, teach: false },
  parleyLose: { tier: 'core', major: true, teach: false },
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
    spotSlime: ['That green slime burns.'],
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
    foeShield: ['Shield! Try a save spell.', 'It shielded. Strike again.'],
    foeCounter: ['It counters spells! Strike!', 'It counters. Use steel.'],
    foeMistyStep: ['It blinked! Close in!', 'It stepped away. Follow!'],
    lairTelegraph: ['The room stirs. Move!', 'Step off the marks!'],
    objRitual: ['Stop that chanting!', 'Break the chant!'],
    objAlarm: ['Stop that runner!', 'Stop it ringing the gong!'],
    objKeg: ['Shoot the keg near them!', 'That keg will blow. Use it!'],
    objHatch: ['That sac is hatching!', 'Break it before it hatches!'],
    objSealed: ['Leave it sealed. Risky!', 'Something is locked inside.'],
    objAnchor: ['Those jars feed it!', 'Break the jars first!'],
    objAnchorBroken: ['One jar down!', 'Good. Break the rest!'],
    objUnanchored: ['It is unanchored! Strike!', 'Nothing holds it now!'],
    objSurprise: ['Something was inside!', 'It was hiding something!'],
    trapPoison: ['Poisoned. Be careful.'],
    trapSlow: ['You are slowed. Careful.'],
    keyholderFlees: ['It opened the boss door!', 'It ran to its master!'],
    vampireMist: ["It'll lie in its coffin.", 'Finish it at its coffin!'],
    coffinArrive: ['The coffin! End it now!', 'It is weak. Strike!'],
    parleyOffer: ['A game? Careful.', 'Think before you answer.'],
    parleyWin: ['Well reasoned!', 'You outwitted it.'],
    parleyLose: ['Wrong! Draw your steel!', 'Ready yourself!'],
  },
  beast: {
    teachStance: ['*chirp*'],
    teachAbility: ['*growl*'],
    teachDisperse: ['*whimper*'],
    teachRest: ['*pant*'],
    spotTrap: ['!'],
    spotCrack: ['!'],
    spotIce: ['!'],
    spotSlime: ['!'],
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
    foeShield: ['*growl*'],
    foeCounter: ['*growl*'],
    foeMistyStep: ['*growl*'],
    lairTelegraph: ['*growl*'],
    objRitual: ['*growl*'],
    objAlarm: ['*growl*'],
    objKeg: ['*growl*'],
    objHatch: ['*growl*'],
    objSealed: ['*growl*'],
    objAnchor: ['*growl*'],
    objAnchorBroken: ['*growl*'],
    objUnanchored: ['*growl*'],
    objSurprise: ['*yelp!*'],
    trapPoison: ['*hiss*'],
    trapSlow: ['*whine*'],
    keyholderFlees: ['*growl*'],
    vampireMist: ['*growl*'],
    coffinArrive: ['*growl*'],
    parleyOffer: ['*growl*'],
    parleyWin: ['*chirp!*'],
    parleyLose: ['*growl*'],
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
    spotSlime: ['Green slime. It burns.', 'Do not step in that.'],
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
    foeShield: ['Shield! Try a save spell.', 'It shielded. Strike again.', 'Its shield will drop soon.'],
    foeCounter: ['It counters spells! Strike!', 'It counters. Use steel.'],
    foeMistyStep: ['It blinked! Close in!', 'It stepped away. Follow!'],
    lairTelegraph: ['The room stirs. Move!', 'Step off the marks!'],
    objRitual: ['Stop that chanting!', 'Break the chant!'],
    objAlarm: ['Stop that runner!', 'Stop it ringing the gong!'],
    objKeg: ['That keg would burn them.', 'Break it near them.'],
    objHatch: ['The sac will hatch soon.', 'Break it while you can.'],
    objSealed: ['Best leave it sealed.', 'Something sleeps inside.'],
    objAnchor: ['The jars hold it here.', 'Shatter them, quickly.'],
    objAnchorBroken: ['A jar is broken. Well.', 'Fewer bind it now.'],
    objUnanchored: ['Its anchors are gone!', 'Now it can be slain.'],
    objSurprise: ['Something was inside!', 'We woke it. Careful.'],
    trapPoison: ['You are poisoned. Rest soon.', 'The poison will fade.'],
    trapSlow: ['You limp. Stay careful.', 'Mind that leg.'],
    keyholderFlees: ['It opened the boss door!', 'It ran to its master!', 'They will face us together.'],
    vampireMist: ["It'll lie in its coffin.", 'Finish it at its coffin!'],
    coffinArrive: ['The coffin! End it now!', 'It is weak. Strike!'],
    parleyOffer: ['A game? Careful.', 'Think before you play.'],
    parleyWin: ['Well reasoned!', 'You outwitted it.'],
    parleyLose: ['A pity. Draw your steel!', 'Ready yourself!'],
  },
  // Pseudodragon: speaks in your head (its limited telepathy). Proud, quick, a little smug; loves fire.
  pseudodragon: {
    teachStance: ['Tell me where to perch.'],
    teachAbility: ['I burn things. Gladly.'],
    teachDisperse: ['If I fall, I fade away.'],
    teachRest: ['A short nap mends me.'],
    spotTrap: ['Trap. Mind your feet.', 'That tile smells wrong.', 'A trap. Obviously.'],
    spotCrack: ['That floor is rotten.', 'Cracks. Do not step there.'],
    spotIce: ['Thin ice. I fly. You walk.', 'That ice will break.'],
    spotSlime: ['Acid slime. I fly. You walk.', 'That green muck burns.'],
    spotMonsters: ['Company ahead.', 'I sense minds ahead.', 'Foes. Many of them.'],
    spotCache: ['Something shiny there.', 'Ooh. Look there.'],
    hurt50: ['Ow! My scales!', 'That was rude.', 'I am singed.'],
    hurt25: ['Help! I am fading!', 'Too much. Too much!'],
    dispersed: ['I... must go...', 'Fading...'],
    returned: ['Miss me?', 'I am back. Rested.', 'Your dragon returns.'],
    heroLow: ['You look awful. Heal!', 'Heal yourself, quick!'],
    bossDown: ['Ha! Ashes!', 'Well burned!', 'Was there any doubt?'],
    bossBane: ['Use your potion!', 'The potion! Now!'],
    bossDanger: ['This one is strong.', 'Careful. Big one.'],
    foeShield: ['It shielded. Try a spell.', 'A shield! Hit again.'],
    foeCounter: ['It eats spells. Use steel!', 'It counters! Strike!'],
    foeMistyStep: ['It blinked away! Chase!', 'It hopped off. Follow!'],
    lairTelegraph: ['The room wakes. Move!', 'Off the marks, quick!'],
    objRitual: ['Stop that chanting!', 'Break the chant! Now!'],
    objAlarm: ['Stop the runner!', 'It runs for the gong!'],
    objKeg: ['Fire and a keg. Lovely.', 'Let me light that keg!'],
    objHatch: ['It hatches! Smash the sac!', 'Burn the sac. Now!'],
    objSealed: ['Do not crack that. Yet.', 'Locked for a reason.'],
    objAnchor: ['Jars feed it. Smash them!', 'Break the jars, hero!'],
    objAnchorBroken: ['A jar down. More!', 'Crack the next one!'],
    objUnanchored: ['Unbound! Burn it down!', 'Nothing feeds it now!'],
    objSurprise: ['Something was inside!', 'Well. That was rude.'],
    trapPoison: ['Poisoned! Hold still. Rest.', 'Ugh, poison. Rest soon.'],
    trapSlow: ['Slowed? Walk it off.', 'You are limping. Ha.'],
    keyholderFlees: ['It fled to its master!', 'It opened the boss door!'],
    vampireMist: ['Mist! It flees to its coffin.', 'Coffin. Finish it there.'],
    coffinArrive: ['The coffin! Burn it!', 'It is weak. End it!'],
    parleyOffer: ['A game? Beware.', 'Ooh, a puzzle. Careful.'],
    parleyWin: ['Ha! Outsmarted it!', 'Clever, you.'],
    parleyLose: ['Oops. Fight time!', 'Stand ready!'],
  },
  // Blink Dog: a fey hound; you understand it through your bond. Eager, loyal, short bursts, led by its nose.
  blink_dog: {
    teachStance: ['Tell me how to fight!'],
    teachAbility: ['I blink behind them!'],
    teachDisperse: ['If I fall, I go home.'],
    teachRest: ['Short rest? I heal!'],
    spotTrap: ['Trap! I smell it!', 'Stop! Trap here!', 'Bad floor! Trap!'],
    spotCrack: ['Floor is cracked! Careful!', 'That floor will fall!'],
    spotIce: ['Ice is thin! Careful!', 'Cold paws. Thin ice!'],
    spotSlime: ['Green slime! Stinks! Burns!', 'Do not step in it!'],
    spotMonsters: ['I smell foes!', 'Something ahead!', 'Enemies! Lots!'],
    spotCache: ['Sniff! Something there!', 'I found something!'],
    hurt50: ['Ow! I am hurt!', 'That bit me!', 'Still fighting!'],
    hurt25: ['Hurt bad! Help!', 'Cannot last long!'],
    dispersed: ['Going home... sorry...', 'Must go...'],
    returned: ["I'm back! I'm back!", 'Rested! Ready!', 'Missed you!'],
    heroLow: ['You are hurt! Heal!', 'Careful, friend!'],
    bossDown: ['We won! We won!', 'Good hunt!', 'Got it!'],
    bossBane: ['Your potion! Drink it!', 'Use the potion!'],
    bossDanger: ['That one is strong!', 'Big one! Careful!'],
    foeShield: ['It shielded! Bite again!', 'Shield! Try a spell!'],
    foeCounter: ['It stops spells! Bite!', 'No spells! Use steel!'],
    foeMistyStep: ['It blinked! I chase!', 'It jumped away! Get it!'],
    lairTelegraph: ['The room moves! Run!', 'Off the marks! Quick!'],
    objRitual: ['Stop the chanting!', 'Break the song!'],
    objAlarm: ['Catch the runner!', 'It runs for the gong!'],
    objKeg: ['Keg! Pop it! Boom!', 'Bite the keg! Back!'],
    objHatch: ['Eggs! They hatch soon!', 'Smash the eggs!'],
    objSealed: ['Do not open that!', 'Smells bad inside!'],
    objAnchor: ['Jars! Smash the jars!', 'Jars make it strong!'],
    objAnchorBroken: ['One jar gone!', 'More jars! Smash!'],
    objUnanchored: ['No jars! Bite it now!', 'It is weak now!'],
    objSurprise: ['Something was inside!', 'It was in there!'],
    trapPoison: ['You are poisoned! Rest!', 'Poison! Be careful!'],
    trapSlow: ['Your leg! Slow down!', 'You are slowed! Careful!'],
    keyholderFlees: ['It ran to the boss!', 'Boss door is open!'],
    vampireMist: ['It went to its coffin!', 'Find the coffin!'],
    coffinArrive: ['Coffin! It is here!', 'Weak now! Bite it!'],
    parleyOffer: ['A game? Careful.', 'Think hard, friend.'],
    parleyWin: ['You were right! Good!', 'Clever one!'],
    parleyLose: ['It tricked us! Fight!', 'Wrong! Get ready!'],
  },
};

/** A light remark about the hero's species, said once on floor 1 (companion id -> species id -> lines). */
export const SPECIES_BARKS: Record<string, Record<string, BarkLine[]>> = {
  sphinx_of_wonder: {
    hopling: ['Such fine ears you have.', 'Your ears miss nothing.'],
    whiskerfolk: ['You walk so softly, friend.', 'Quiet paws. I like it.'],
  },
  pseudodragon: {
    hopling: ['Big ears. Good for snacks?', 'You twitch a lot.'],
    whiskerfolk: ['Keep those claws away.', 'A cat. Hmm. Truce?'],
  },
  blink_dog: {
    hopling: ['You hop! I blink!', 'You smell like grass!'],
    whiskerfolk: ['A cat friend? Okay!', 'No chasing. I promise.'],
  },
};

/** The pool for a companion and a kind: its own, else its voice's default. */
export function poolFor(companionId: string, voice: CompanionDef['voice'], kind: BarkKind, speciesId?: string): BarkLine[] {
  if (kind === 'meetSpecies') return (speciesId !== undefined ? SPECIES_BARKS[companionId]?.[speciesId] : undefined) ?? [];
  return BARKS[companionId]?.[kind] ?? DEFAULT_POOLS[voice][kind] ?? [];
}
