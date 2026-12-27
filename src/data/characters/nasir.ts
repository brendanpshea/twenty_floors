import type { CharacterDef } from './types';

/**
 * Nasir, dealer in previously owned swords: a goblin with a folding table. After Ea-nasir of Ur, whose customers were complaining about his copper in
 * about 1750 BC. He believes that trade is what people do instead of hitting each other. His story is the sons he made up.
 */
export const NASIR: CharacterDef = {
  id: 'nasir',
  name: 'Nasir',
  role: 'Previously owned swords',
  who: "Nasir. There aren't any sons, between ourselves. But people trust a sword more if they think it comes from a family.",
  again: "Back again! I knew you were a person of taste. I say that to everyone, but I've never said it twice.",
  seen: 'Someone small in a saucepan helmet is unfolding a table and straightening a row of swords.',
  portrait: 'goblin_warrior',
  visual: {
    model: 'hero_mage',
    scale: 0.92,
    skin: 0xa8c458,
    hair: 0xa8c458,
    folk: { kind: 'orc', skin: 0xa8c458, style: 'bald' },
    robe: { cloth: 0x3f7fb0, second: 0xd9a441, trim: 0xf0d48a },
    hide: ['Hat', 'Staff', 'Wand', 'Book', 'Cape'],
  },
  side: {
    label: "What's on the table?",
    line: "All previously owned, all wiped down. The cashbox isn't for sale. People do ask.",
    wares: true,
    cross: {
      label: 'Take the cashbox',
      hint: 'He will not like it.',
      warning: "I'd put that down. I've been robbed by professionals, and I'm still here. Have you wondered why?",
      sure: 'Keep the cashbox',
      never: 'Put it back',
      attack: 'Boys! The ones under the tablecloth, please.',
      spared: "There we are. No harm done. I do it myself sometimes, just to feel the weight.",
      loot: 'gold',
      fights: [
        { from: 1, defId: 'goblin_boss' },
        { from: 7, defId: 'bandit_captain' },
        { from: 12, defId: 'assassin' },
      ],
      guards: 2,
    },
  },
  floors: [
    [2, 6],
    [7, 12],
    [13, 18],
  ],
  meetings: [
    {
      greeting: "Evening! Nasir and Sons, previously owned swords. The previous owners don't need them any more. One or two were quite surprised about it.",
      knows: 'bane',
      floor: {
        all: "I sold {boss} a very good suit of armor. I did mention that anybody with {bane} gets the better of it, but customers never listen while they're counting change.",
        none: "There used to be somebody very important by the stairs. Best customer I had. I don't suppose you'd know anything about that?",
      },
      story: [
        {
          q: "Isn't this robbing the dead?",
          a: "They come down here to rob a dragon. I wait until people have finished with a thing. I've thought it over, and I believe I'm the nice one.",
        },
      ],
      quest: {
        kind: 'fetch',
        reward: 'table',
        met: 'an order book, much crossed out, with "SORRY" written at the top of most pages',
        tell: 'Is this your order book?',
        goal: "Find Nasir's order book",
        back: 'Take Nasir his order book',
        ask: "My order book's in a chest in {room}. I hid it there myself, and then I couldn't get back to it. It lists everyone I owe money to.",
        askCarried: "{holder} in {room} has run off with my order book. It lists everyone I owe money to. I'd like it back before anyone learns to read.",
        accept: "You're a gem. I'd offer you something in advance, but I've always found that ruins people.",
        notYet: "No book? Never mind. If anyone asks you what a promissory note is, say it's a kind of bird.",
        refused: 'Very wise. Never do a favor for a man with a folding table. Boots?',
        done: "That's the one! Take something from the table. You didn't read it? You can say if you did. I'd only want to know which page.",
      },
      chats: [
        { id: 'price', q: 'How do you set a price?', a: "I look at the boots. Good boots, full price. If they've been mended by the person wearing them, I say it's the last day of the sale." },
        { id: 'sorry', q: 'Do you ever feel sorry for them?', a: "I keep a list of the names, if there's a name on the thing. I read it through at the end of the year. It takes most of an evening." },
        { id: 'list', after: 'sorry', q: 'Why do you read the list?', a: "Well, they were customers. They'd have been customers. Somebody ought to know they had a sword called Gerald." },
      ],
    },
    {
      greeting: "Oh, it's you! Good. I'm not open. I mean I am, I'm always open, but I'm upset.",
      knows: 'foes',
      floor: {
        all: "I've sold to nearly everybody here. There are {n} lots of them, and I've marked them on your map. Two still owe me, so do ask if it comes up.",
        none: "There's hardly anybody left. I hope you know what that does to a business.",
      },
      story: [
        {
          q: 'What happened?',
          a: "I took on a boy, Pip. He asked which son he was, and I said the eldest. Now he's in a cage, and I find I'm not calm about it.",
        },
      ],
      before: {
        done: { q: 'Did the order book help?', a: "I've paid three of them back. One cried. I had to give him a cushion, and now I'm short a cushion." },
        failed: { q: 'Did you get your order book back?', a: "In the post, with the spelling corrected and a bill for the reading. I've entered it under losses." },
        kept: { q: 'About your order book...', a: "I see. You've still got it. Well, you'll find it's mostly apologies." },
        refused: { q: 'Did you get your order book back?', a: 'Somebody handed it in. They wanted a reward, so I wrote that in the book as well.' },
      },
      quest: {
        kind: 'rescue',
        captive: {
          face: 'hero_halfling_3',
          visual: { model: 'hero_rogue', scale: 0.74, skin: 0xe0a27a, folk: { kind: 'human', skin: 0xe0a27a, hair: 0x6b3d1e, style: 'short' }, hide: ['Cape', 'Hood', 'Knife', 'Crossbow', 'Throwable'] },
          inside: 'A boy in a large hat is reading the lock\'s price tag and shaking his head.',
          out: '"Did Mr. Nasir send you? Did he pay? He offered? Out loud? Are you sure it was him?"',
        },
        reward: 'table',
        met: 'Pip goes off to find his hat a peg, counting the bars as he passes.',
        tell: 'Pip is out.',
        goal: 'Free Pip from the cage',
        back: 'Tell Nasir that Pip is safe',
        ask: "{foes} have him in a cage in {room}. I offered them money. I offered them the right money. I've never done that before, and they laughed.",
        accept: "Tell him the shop's still here. No. Tell him I haven't sold his stool. He'll know what that means.",
        notYet: "I've dusted the stool. I'm not worried. I've dusted it four times.",
        refused: "Of course. It's a lot to ask. I'll think of something. I've got a very good ladle here somewhere.",
        done: "He's eaten six pies and he's asked for wages. I'm so proud. Take anything you like, and don't look at the ticket.",
      },
      chats: [
        { id: 'eldest', q: 'Why did you say he was the eldest?', a: "He'd asked so carefully. He had his hat off. I had 'there aren't any sons' all ready to say, and something else came out." },
        { id: 'father', q: 'What was your own father like?', a: 'He sold turnips. He told every customer which ones had worms. We were extremely poor, and forty people came to the funeral.' },
      ],
    },
    {
      greeting: "Nasir and Son! We've had the sign done. We only had to paint out one letter.",
      knows: 'finds',
      floor: {
        all: "There's a chest nobody's opened in {chest}. I'd normally charge for that, but Pip says it's advertising. Mind the floor in {trap}.",
        some: "There's a chest nobody's opened in {chest}. I'd normally charge for that, but Pip says it's advertising.",
        none: "It's been picked clean. I'm not saying by whom. I'm only saying I admire the work.",
      },
      story: [
        {
          q: 'What have you learned from it all?',
          a: "I always said never sell a thing you'd miss. Then the boy asked what I'd miss, and I had to shut early.",
        },
      ],
      before: {
        done: { q: 'How is Pip?', a: "He gives people the right change. I've stopped him twice. The trouble is, they come back." },
        failed: { q: 'What happened to Pip?', a: "He talked his way out. He sold them the cage. It was theirs already, and he got a deposit. I had to sit down." },
        refused: { q: 'What happened to Pip?', a: "He walked in on the Thursday. He'd sold them the cage. It was theirs already, and he got a deposit. I had to sit down." },
      },
      quest: {
        kind: 'kill',
        foe: { name: 'Auntie Cudgel' },
        reward: 'heirloom',
        met: "Auntie Cudgel's collecting tin rolls away across the floor. It is mostly buttons.",
        tell: "Auntie Cudgel won't be calling again.",
        goal: 'Defeat Auntie Cudgel',
        back: 'Tell Nasir about Auntie Cudgel',
        ask: "Auntie Cudgel in {room} wants protection money. I've paid it for years. But Pip's watching now, and I'd hate him to think that's how it's done.",
        accept: "Good. I'd come with you, but somebody has to stand near the exit and be ready to be pleased.",
        notYet: "She's due at six. I've told Pip she's from the tax office, and now he's asked to see the receipts.",
        refused: "No, that's fair. It's only money. I'll tell him it's a subscription.",
        done: "Here, this one isn't from the table. It was mine. I used to be an adventurer. I was dreadful, and I'd like it to go to someone who isn't.",
      },
      chats: [
        { id: 'adventurer', q: 'What sort of adventurer were you?', a: 'I was the one who held the lantern. There were four of us. I came back up to fetch more oil, and I took too long over it.' },
        { id: 'stayed', after: 'adventurer', q: 'Is that why you stayed?', a: "I came down to look for them. I found the swords. I thought, I'll just mind these until somebody comes. That was thirty years ago." },
        { id: 'teach', q: 'What will you teach Pip?', a: "To count, and to say what's wrong with a thing before they've paid. I know. I don't know where I got it from. Turnips, probably." },
      ],
    },
  ],
};
