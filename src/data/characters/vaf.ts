import type { CharacterDef } from './types';

/**
 * Vaf, who came in to read: a giant filling most of a small room. After the Eddic giant Vafthrudnir, who knew everything but the answer to the last
 * question. He believes that every person is a book somebody ought to finish. His story: he has read about everything, and done none of it.
 */
export const VAF: CharacterDef = {
  id: 'vaf',
  name: 'Vaf',
  role: 'Came in to read',
  who: "Vaf. I'm a giant, though I was only a boy when I sat down here with a book. When I looked up, I'd stopped fitting the door.",
  again: "You came back! I'd put a ribbon in to keep our place.",
  seen: 'What you took for the far wall turns a page.',
  portrait: 'stone_giant',
  visual: {
    model: 'hero_mage',
    scale: 2.1,
    skin: 0xaab4a6,
    hair: 0xe4e8dc,
    folk: { kind: 'human', skin: 0xaab4a6, hair: 0xe4e8dc, beard: 'full', style: 'long' },
    robe: { cloth: 0x5a6b4e, second: 0x44523c, trim: 0xc9b98a },
    hide: ['Hat', 'Staff', 'Wand', 'Cape'],
  },
  allyId: 'stone_giant',
  side: {
    label: 'Look at his books',
    line: "Do look. The tall ones are history and the damp ones are poetry. I only ask that you wash your hands, or at least look sorry about them.",
    cross: {
      label: 'Tear out a page',
      hint: 'One of them has a spell on it.',
      warning: "Please put that back. I've never hit anyone. I've read about it a great deal, though, and I believe I'd be good at it.",
      sure: 'Keep the page',
      never: 'Put it back',
      attack: "Chapter one. The feet should be a little apart.",
      spared: "Thank you. I'll tell it you're sorry. You do need to say that to them, or the binding goes.",
      loot: 'scroll',
      fights: [
        { from: 1, defId: 'ogre' },
        { from: 7, defId: 'hill_giant' },
        { from: 12, defId: 'stone_giant' },
      ],
      guards: 0,
    },
  },
  floors: [
    [3, 6],
    [8, 12],
    [14, 18],
  ],
  meetings: [
    {
      greeting: "Come in! Mind my foot. And the other one, it's behind the door.",
      knows: 'stairs',
      floor: {
        all: "I hear it all through the wall. {boss} is by the stairs, {dir} of here, and sings when nobody's about. I'd say baritone.",
        none: "The stairs are {dir} of here. There used to be somebody singing beside them. I'd just got used to the chorus.",
      },
      story: [
        {
          q: "Don't you want to get out?",
          a: "I've read about outside. There's a lot of weather in it, and people keep leaving each other on quaysides. I'm not sure I'm ready.",
        },
      ],
      quest: {
        kind: 'fetch',
        reward: 'scroll',
        met: 'the last page of a book, folded small, with a butter stain',
        tell: 'Is this your last page?',
        goal: "Find the last page of Vaf's book",
        back: 'Take Vaf the last page',
        ask: "This is a murder story, and the last page is gone. Somebody shut it in a chest in {room}, out of spite. I've suspected the butler for ninety years.",
        askCarried: "This is a murder story, and the last page is gone. {holder} in {room} took it to wrap a sandwich. I've suspected the butler for ninety years.",
        accept: "Would you? Don't read it on the way back. Your face will give it away.",
        notYet: "Don't tell me if you've peeked. Is it the butler? Don't tell me. Just nod. No, don't.",
        refused: "That's all right. I've got as far as thinking it might be the vicar.",
        done: "It was the gardener! He brought in some beans in chapter two. And I've been so rude about that butler. Here, have my bookmark. It's got something written on it.",
      },
      chats: [
        { id: 'best', q: "What's the best book you've read?", a: "A manual on drains. The man who wrote it was so worried about everybody. You could tell he'd lie awake if you got the slope wrong." },
        { id: 'lonely', q: 'Do you get lonely?', a: "I don't think so. I know eleven hundred people very well. None of them has met me, but you can't have everything." },
        { id: 'family', q: 'What did your family think?', a: "My mother used to shout down that supper was ready. I'd say, 'When I've finished the chapter.' I've been thinking about that lately." },
      ],
    },
    {
      greeting: "Hello again! The floor gave way. I'd just got to a good part, so I didn't notice until the ceiling was different.",
      knows: 'foes',
      floor: {
        all: "I've been counting footsteps. There are {n} lots of them on this floor, and I've put them on your map. One has a limp. I've called him Gregory.",
        none: "It's gone very quiet. I'd been following their arguments. I shall never know who took the good blanket.",
      },
      story: [
        {
          q: 'Who are you listening to?',
          a: "There's a woman in a cage, Shirin. She tells them a story every night, so that they'll keep her alive to finish it. I've been listening for nine nights.",
        },
      ],
      before: {
        done: { q: 'What are you reading now?', a: "I started the murder again, from the beginning. It's a different book when you're watching the gardener. He's so sad, and nobody asks." },
        failed: { q: 'Did you find out who did it?', a: "No. I wrote an ending myself. They all apologize, and the dead man gets up. It isn't very good, but I felt better." },
        kept: { q: 'About that last page...', a: "You found it. I can see it in your face. Don't say anything. I'm going to go on not knowing, very bravely." },
        refused: { q: 'Did you find out who did it?', a: "I've settled on the horse. It's the only one who never says where it was." },
      },
      quest: {
        kind: 'rescue',
        captive: {
          face: 'hero_human_1',
          visual: { model: 'hero_rogue', scale: 1, skin: 0xd9a27c, folk: { kind: 'human', skin: 0xd9a27c, hair: 0x1c1a22, style: 'long' }, hide: ['Hood', 'Knife', 'Crossbow', 'Throwable'] },
          inside: 'A woman sits inside, moving her lips and counting sailors on her fingers.',
          out: '"I\'d run out of sailors. I was going to have to bring back the fish. Who\'s been knocking on the wall whenever I stopped?"',
        },
        reward: 'rest',
        met: 'Shirin puts her ear to the wall, knocks twice, and goes to see who it is.',
        tell: 'Shirin is out.',
        goal: 'Free Shirin from the cage',
        back: 'Tell Vaf that Shirin is free',
        ask: "Shirin's in {room}, with {foes}. She stopped last night in the middle of a shipwreck. I don't think she's finished. I think they've finished listening.",
        accept: "Oh, good. I'd have gone, but I'd have had to take the wall with me. If she's mid-sentence, do let her get to the end.",
        notYet: "I knocked, to say somebody was coming. She knocked back. I think it was a semicolon.",
        refused: "I see. I'll knock on the wall, so she knows somebody's still up.",
        done: "She says she doesn't know how it ends either, and we're to work it out. Is that allowed? Sit down a while. She's just got to the storm.",
      },
      chats: [
        { id: 'ending', q: 'Does a story need an ending?', a: "I used to say so. But I've read four thousand endings, and mostly people get married or fall off something. I like the middles, where they're having lunch." },
        { id: 'hearing', q: "What's it like to hear a story?", a: "She does the voices! And she stops if I laugh. A book just carries on without you. I've had to start being careful when I laugh." },
      ],
    },
    {
      greeting: "Mind the shavings. I've borrowed a saw. I'm making the door bigger. It turns out you can just do that.",
      knows: 'bane',
      floor: {
        all: "I looked {boss} up. It's page forty. It says to bring {bane}, and somebody's underlined it twice, in a hurry.",
        none: "I looked up who's by the stairs, and then I listened, and there's nobody. I've written 'out of date' in the margin.",
      },
      story: [
        {
          q: 'Why now?',
          a: "A book stays where you put it. I liked that about them. But somebody asked what I'd do next, and nobody had asked me since I was small.",
        },
      ],
      before: {
        done: { q: 'How did the story end?', a: "The ship comes home, and nobody on it can agree what happened. Shirin says that's an ending. We argued until breakfast. It was wonderful." },
        failed: { q: 'What happened to Shirin?', a: "She told them the end was buried in the garden. They're still digging. She came by for a book, and she's kept it far too long. I'm delighted." },
        refused: { q: 'What happened to Shirin?', a: "She told them the end was buried in the garden. They're still digging. She came by for a book, and she's kept it far too long. I'm delighted." },
      },
      quest: {
        kind: 'kill',
        foe: { name: 'The Critic' },
        reward: 'ally',
        met: 'The Critic falls among warm ashes. One book is only singed. Somebody has given it two out of ten.',
        tell: 'No more books will burn.',
        goal: 'Defeat the Critic',
        back: 'Tell Vaf that the Critic is gone',
        ask: "Somebody called the Critic is in {room}, burning books to keep warm. I'd go and speak about it, only I'm still stuck as far as the elbows.",
        accept: "Thank you. If any can be saved, start with the thin ones. They've got the least to say for themselves.",
        notYet: "I can smell it from here. I think that was a cookery book. There's a little rosemary in it.",
        refused: "No, quite. I'll saw faster.",
        done: "I'm through! It's enormous out here. May I come along, just to the stairs? I've read how it's done.",
      },
      chats: [
        { id: 'afraid', q: 'What are you afraid of, outside?', a: "That it won't be as well written. Also geese. I've read some very strong accounts of geese." },
        { id: 'asgood', after: 'afraid', q: "And if it isn't as good as the books?", a: "Then I'll write to the authors. But I'm told you're supposed to be in it, and that it reads differently from there." },
        { id: 'first', q: 'What will you do first?', a: "I'd like to be late for supper and say sorry. She was a giant, and we live a long time. There's a fair chance she's kept it warm." },
      ],
    },
  ],
};
