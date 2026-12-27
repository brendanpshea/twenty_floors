import type { CharacterDef } from './types';

/**
 * Philon, a considerate ghost: an old man in chains who hates to be a bother. After the haunted house in Pliny the Younger's letters
 * (VII.27), where the ghost only wanted somebody to follow him. He believes that most trouble comes from people not liking to ask.
 */
export const PHILON: CharacterDef = {
  id: 'philon',
  name: 'Philon',
  role: 'A considerate ghost',
  who: "Philon. I mended lamps. I fell behind on the rent, so the landlord chained me up until I paid. Then I died, and he said that was no excuse.",
  chat: "Do ask. I've nowhere to be.",
  more: 'Was there anything else?',
  seen: 'An old man you can see through lifts one hand, as if asking permission.',
  face: 'hero_human_6',
  ghost: true,
  allyId: 'specter',
  visual: {
    model: 'hero_mage',
    scale: 1.1,
    tint: 0xb4d2f4,
    skin: 0xd8e2ee,
    hair: 0xe8f0fa,
    folk: { kind: 'human', skin: 0xd8e2ee, hair: 0xe8f0fa, beard: 'full', style: 'long' },
    robe: { cloth: 0x7d93ad, second: 0x5c6f88, trim: 0xb8cce0 },
    hide: ['Hat', 'Staff', 'Wand', 'Book'],
  },
  floors: [
    [2, 5],
    [7, 11],
    [13, 17],
  ],
  meetings: [
    {
      greeting: "Good evening. I'm sorry about the chains. I've tried carrying them, but then I have to tiptoe, and people seem to find that worse.",
      again: "Still here, I'm afraid. I did try the other end of the chain, and that's here as well.",
      ready: "You've been in there! I heard the shouting stop. I didn't like to hope what that meant.",
      after: "I keep looking at my feet. I'd forgotten which was the left.",
      knows: 'finds',
      floor: {
        all: "I've put my head through most of the walls. There's a chest nobody has found in {chest}, and I'd mind my feet in {trap}.",
        some: "I've put my head through most of the walls. There's a chest nobody has found in {chest}.",
        none: "I've put my head through most of the walls. It's mainly wall. I did apologize to a coat somebody had hung up.",
      },
      story: [
        {
          q: "What's it like, being dead?",
          a: "Drafty. And nobody asks you to pass the salt. You wouldn't think you'd miss that, but it was how I knew I was at the table.",
        },
      ],
      quest: {
        kind: 'kill',
        foe: { name: 'The Landlord', undead: true, bargains: true },
        reward: 'ally',
        pays: 'he comes with you to the stairs, and helps you fight',
        met: 'The Landlord had a small key on his belt. It fits no door you have seen. It might fit a chain.',
        tell: 'I have your key.',
        goal: "Get the key from Philon's landlord",
        back: 'Tell Philon he is free',
        ask: "My landlord has the key to these. He's dead as well, but he still collects. He's in {room}{with}, and he'll say I owe him two hundred years.",
        accept: "Would you? Don't mind the shouting. He shouts 'good morning' as well.",
        notYet: "No hurry! I've waited this long. I only mention it because my left foot has gone to sleep, and I don't see how.",
        refused: "No, no, you're busy. I shouldn't have said anything. If you hear rattling later, that's only me, being all right about it.",
        done: "They're off! Could I come with you? I haven't been past the end of this corridor for two hundred years. I believe there's a window.",
        donePaid: "You paid him? With your own money? Then I owe it to you now, and I'd much rather. They're off! Could I come along? I haven't left this corridor since the old king.",
        farewell: "This is as far as I go, I think. I've watched a lot of people leave, but they were generally running. Goodbye! Mind the third step.",
        already: "Is that my key? I hadn't even asked! They're off! Could I come with you? I haven't left this corridor since the old king.",
      },
      chats: [
        { id: 'lamps', q: 'What was it like, mending lamps?', a: "You trim the wick, and clean the glass, and say it was only dust, even if they've dropped it. People were always so relieved about the dust." },
        { id: 'angry', q: 'Are you angry with the landlord?', a: 'I was, for about forty years. But he never comes to shout at me any more, and I found I was having to do both sides of it.' },
        { id: 'rent', q: "Why didn't you ask anyone for the rent?", a: 'I had a brother with money. I wrote him a letter. Then I thought it sounded like begging, so I kept it back to improve the wording.' },
      ],
    },
    {
      greeting: "Oh, how nice! I didn't scream, did you notice? You came round the corner so suddenly. You do rather loom.",
      again: "Hello! I've been practicing coughing, so that people know I'm here. Was that a good one?",
      ready: "He's stopped tapping on the bars. Is that good? Please say it's good.",
      after: "It's very quiet without him. I've gone on sorting the pebbles. By eye, you understand.",
      who: "Philon, still. I don't mend lamps any more, but I do tell people when theirs is about to go out. It alarms them, I'm sorry to say.",
      knows: 'stairs',
      floor: {
        all: 'The stairs are {dir} of here. {boss} sleeps in front of them. I asked very nicely, and was told a word I had to look up.',
        none: "The stairs are {dir} of here. There's nothing in the way now. It's very quiet. I hope nobody minds.",
      },
      story: [
        {
          q: "Why haven't you moved on?",
          a: "I did go and look. There's a light, and somebody holding the door. But there was a queue, and a lady behind me had been waiting since the plague.",
        },
      ],
      before: {
        done: { q: 'How are your ankles?', a: "Very well, thank you. I keep taking small steps out of habit. Yesterday I took a large one, and I went through a cupboard." },
        failed: { q: 'Still in chains?', a: "Yes, but don't fret. He came round on Tuesday for the rent, and I told him I was out. I've never felt so daring." },
        refused: { q: 'Still in chains?', a: "Yes, but it's no trouble. I've learned to rattle quietly. People have said it's almost musical, or one of them did, and he was running." },
      },
      quest: {
        kind: 'rescue',
        captive: {
          face: 'hero_human_5',
          visual: { model: 'hero_rogue', scale: 0.72, skin: 0xe8b48c, folk: { kind: 'human', skin: 0xe8b48c, hair: 0x5a3a22, style: 'short' }, hide: ['Cape', 'Hood', 'Knife', 'Crossbow', 'Throwable'] },
          inside: 'A boy sits inside, sorting pebbles by size.',
          out: 'The boy climbs out and pockets his pebbles. "Thanks! I have to go, or there\'ll be no supper."',
        },
        reward: 'purse',
        pays: '{pay} gold',
        given: 'Behind the brick is a purse: {gold} gold.',
        met: 'The boy runs for the way out, and is very quiet about it.',
        tell: 'The boy is out.',
        goal: 'Free the boy in the cage',
        back: 'Tell Philon the boy is safe',
        ask: "There's a boy in a cage in {room}, guarded by {foes}. I objected. I said it twice. They walked straight through me, and somebody sneezed.",
        accept: "Oh, thank you. The key to the cage is in there with them. I'd have brought it myself, but it goes through my hand.",
        notYet: "I've been keeping him company through the wall. I told him a story about a lamp. He said it needed more sword fights.",
        refused: "Of course. I'll go back and sit with him. He's teaching me a game with stones, and he's very patient about my not being able to lift them.",
        done: "He's gone home. He said, 'Thanks, mister.' Nobody's thanked me since I died. There's a purse behind this brick, and I can't lift it, so do take it.",
      },
      chats: [
        { id: 'brother', after: 'rent', q: 'Did your brother ever find out?', a: "He came to the house that spring. He stood in my room and said, 'He only had to ask.' I was in the corner. I did say sorry." },
        { id: 'sleep', q: 'Do ghosts sleep?', a: 'No, but I lie down at night. It seems polite to the people who are trying to.' },
        { id: 'miss', q: 'Is there anything you miss?', a: "Being in somebody's way. You're in a doorway, and a person says 'Excuse me' and puts a hand on your arm. I used to apologize for that." },
      ],
    },
    {
      greeting: "I shouted at someone! {kicker} was kicking a bucket about at bedtime. I said, 'Stop that!' And it stopped. I had to go and sit in a wall.",
      again: "There you are. I've been rehearsing a goodbye, but I keep putting too many thank-yous in it.",
      ready: "You've clay dust on your sleeve. Is that my clay?",
      after: 'Do you see how the light catches the floor?',
      who: "Philon. I mended lamps, and I shouted at somebody once. I'd like them to put both on the stone.",
      knows: 'foes',
      floor: {
        all: "I've been through every wall to count them. There are {n} lots of them left, and I've put them all on your map. Only two noticed me.",
        none: "I've been through every wall, and there's nobody left. You must be tired. Do sit down, if you can find something that isn't sticky.",
      },
      story: [
        {
          q: 'What will you do now?',
          a: "I think I'll take my turn at the door. But I'd like to bring something. You shouldn't arrive at a place with your hands empty.",
        },
      ],
      before: {
        done: { q: 'How is the boy?', a: 'He came back to see me. He brought a friend, and charged him a penny. I said he ought to have asked for two.' },
        failed: { q: 'What happened to the boy?', a: "I ought to have shouted. I had the breath for it, in a manner of speaking. A cleaning woman let him out in the end. She shouted." },
        refused: { q: 'What happened to the boy?', a: "A cleaning woman let him out. She told everyone they should be ashamed, and they were. I'd been trying to put it more tactfully." },
      },
      quest: {
        kind: 'fetch',
        reward: 'traps',
        pays: 'every trap on this floor shown, and a gift',
        met: 'a plain clay lamp with a thumbprint in the handle',
        tell: "Here's your lamp.",
        goal: "Find Philon's clay lamp",
        back: 'Take Philon his lamp',
        ask: "My lamp is in {room}, if nobody's thrown it out. It's a plain thing. It has my thumbprint in the handle, from when the clay was wet.",
        askCarried: "My lamp is in {room}. {holder} has picked it up, I think for the shine. It's a plain thing, with my thumbprint in the handle.",
        accept: "That's kind. It isn't worth anything, so if anybody offers you something for it, do please take the money.",
        notYet: "There's no rush. I asked at the door, and they told me people turn up when they turn up.",
        refused: "Quite right. It's only a lamp. I'll just stand here a moment and get used to the idea.",
        done: "Look, it still takes a flame. I'll hold it over the bad places on this floor before I go, so you'll see where they are. Mind how you go.",
      },
      chats: [
        { id: 'learned', q: 'What do you hear, through the walls?', a: 'Two sisters, once. Each of them lay awake thinking that the other was cross with her. I did knock, but they blamed the pipes.' },
        { id: 'door', q: 'Are you frightened of the door?', a: "A little. I keep thinking they'll look at the list and there'll have been a mistake. But I've decided that if they say so, I shall argue." },
      ],
    },
  ],
};

/** The landlord of the first meeting: a dead man who still collects. */
export const LANDLORD = {
  name: 'The Landlord',
  role: 'Still collecting',
  greeting: 'Four months, plus two hundred years, plus hire of the chains. Are you paying, or are you the next of kin?',
  paid: "Correct to the penny. Here's his key. Tell him the room's been let, and the new man complains of rattling.",
  promise: "Your word, is it? Nobody's offered me that since I was alive. Here's the key. I'll be at the stairs, with two {bailiffs} to witness it.",
  stairs: "There you are. I was beginning to think badly of you. It's {gold} now. There's been a week's interest since breakfast.",
  settled: "I'd shake hands, but yours are still attached. Good day.",
  never: "They all say that. Gentlemen, if you'd take the legs.",
};
