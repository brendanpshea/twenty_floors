import type { CharacterDef } from './types';

/**
 * Under-Inspector Quill, of the Audit: a small devil with a clipboard. After the old registers of demons, which list each one's rank, duties and number of
 * legions. She believes that evil is a public service and is being done badly. Her story: she begins to notice that the hero is better at the job than
 * anyone she audits. Her last meeting has no quest: she has read the hero's page (src/rules/characters.ts `verdictOf`) and decides.
 */
export const QUILL: CharacterDef = {
  id: 'quill',
  name: 'Quill',
  role: 'Under-Inspector, of the Audit',
  who: 'Under-Inspector Quill. I make sure that wickedness on these floors is carried out safely, and by qualified persons.',
  chat: "Off the record, then. I'll only write some of it down.",
  more: 'Any other business?',
  seen: 'Someone with horns, a clipboard and very polished shoulders is measuring a doorway, and does not care for the result.',
  face: 'hero_tiefling_1',
  visual: {
    model: 'hero_mage',
    scale: 0.92,
    skin: 0xb8484a,
    hair: 0x1c1720,
    folk: { kind: 'tiefling', skin: 0xb8484a, hair: 0x1c1720, horns: 'back' },
    robe: { cloth: 0x4a2a1c, second: 0xb8842c, trim: 0xf0c050 },
    hide: ['Hat', 'Staff', 'Wand', 'Book', 'Cape'],
  },
  floors: [
    [3, 7],
    [8, 12],
    [14, 18],
  ],
  meetings: [
    {
      greeting: "Stand there, please. No, on the line. Are you a resident, a prisoner or a hero? If it's hero, I need the other form.",
      again: "You again. I'd just filed you. Never mind, I'll take you out.",
      ready: "You've been to see Norman, haven't you? People come back from him standing up very straight.",
      after: "Your payment has gone through all three desks. I'm all three desks, but I did walk between them.",
      knows: 'bane',
      floor: {
        all: '{count} foes, of whom {licensed} are licensed. {boss} is rated for menace, but has nothing in place against {bane}. I found that very disappointing.',
        none: '{count} foes, of whom {licensed} are licensed. As for the one by the stairs, I have a gap in my records, and I suspect that you have been standing in it.',
      },
      story: [
        {
          q: 'Do you like being evil?',
          a: "I don't see that liking comes into it. Somebody has to be the reason people lock their doors. Think of the locksmiths.",
        },
      ],
      quest: {
        kind: 'kill',
        foe: {
          name: 'Dreadful Norman',
          talk: {
            role: 'Looming without a permit',
            greeting: "Halt! I mean, boo. Sorry. Nobody's ever come this close before. What do I do now?",
            urge: 'Tell him to apply for a permit',
            won: "There's a form? Nobody told me there was a form! I'd have filled it in. I've got a pencil and everything.",
            lost: "That's what the last one said, and he was selling brushes. Right. I'm going to loom at you now.",
            fee: 'Pay his permit fee',
            paid: "You'd do that? I'll pay you back. I'll need your address. I won't loom at it.",
          },
        },
        reward: 'purse',
        pays: '{pay} gold',
        given: 'She counts out {gold} gold, and has you sign for it twice.',
        met: "Dreadful Norman's papers were not in order. There is only one of them, and it says 'Norman'.",
        tell: 'Norman has stopped looming.',
        goal: 'Deal with Dreadful Norman',
        peace: {
          met: 'Dreadful Norman goes off to find the right desk, asking the way twice.',
          tell: 'Norman is applying for a permit.',
          done: "He came to the desk? Without being dragged? I lent him a better pencil, and he asked who he should give it back to. Here's your fee. And thank you.",
        },
        back: 'Report to Quill about Norman',
        ask: "Dreadful Norman, in {room}, has been looming over people without a permit. I've written to him twice. You appear to be a sort of strongly worded letter.",
        accept: "Sign here. And here. That one's only so I know what your signature looks like when you're not expecting it.",
        notYet: "He's still looming. I can feel it from here. It isn't even good looming, it's all shoulders.",
        refused: "Noted. I don't mean that as a threat. I write everything down.",
        done: "Very neat. I've put you down as a contractor. That means I have to pay you, so please look as though you expected it.",
      },
      chats: [
        { id: 'job', q: 'How did you get this job?', a: 'My mother was a temptress and my father was a plague. I was good at spelling. It was a great disappointment to them both.' },
        { id: 'wrong', q: "What's wrong with how it's done now?", a: 'Shouting. Any fool can shout. My grandmother ruined a duke with one well-placed compliment. Nobody has the patience for that these days.' },
        { id: 'dayoff', q: 'What do you do on your day off?', a: "I go up and watch a market. All those people, and hardly any of them steal, and nobody is making them. I've never found out who's responsible." },
      ],
    },
    {
      greeting: "Ah. You again. I've had to start a folder.",
      again: "I've had to approve things by nodding. It isn't in the regulations, and my neck hurts.",
      ready: "You've got brass on your fingers. I'm not accusing anybody. I'm holding out my hand.",
      after: "Listen to this. There. Isn't that a lovely noise? I've done the whole table.",
      who: "Under-Inspector Quill, still. I was up for full Inspector. They said I'd become too interested in one of my cases.",
      knows: 'foes',
      floor: {
        all: "There are {n} groups, and I've put them on your map. One is a gathering without a permit, so do please start wherever you like and call it enforcement.",
        none: "Hardly anybody. I shall have to put it down as a staffing problem.",
      },
      story: [
        {
          q: "What's in the folder?",
          a: "You let one go, it says here, and never touched its purse. There's no box for that. I've drawn one in, but I don't know what to call it.",
          sold: "When they beg, you charge them for it. It's all itemized. I ought to be pleased. I've read that page three times, waiting to be.",
          none: "There's a page for what you do when they beg. Nobody has begged yet. I've left it blank, and the folder keeps falling open at it.",
        },
      ],
      before: {
        spared: { q: 'Any more trouble with Norman?', a: "He passed! He looms on Wednesdays, by appointment, and there's a waiting list. He's drawn you a card. It's mostly your knees, but they're very good." },
        done: { q: 'Any more trouble with Norman?', a: "None. His mother sent a card. She says he was always tall for his age. I could have written to him a third time. I keep finding the envelope." },
        failed: { q: 'Any more trouble with Norman?', a: 'He came in about the permit. He was so frightened of the desk that I filled it in for him. He looms on Wednesdays now.' },
        refused: { q: 'Any more trouble with Norman?', a: 'He came in about the permit. He was so frightened of the desk that I filled it in for him. He looms on Wednesdays now.' },
      },
      quest: {
        kind: 'fetch',
        reward: 'suspend',
        pays: 'one group of foes leaves this floor',
        given: 'She stamps a notice and sends it round. Suspended on full pay: {suspended}. They leave the floor, looking puzzled.',
        met: 'a heavy brass stamp that says APPROVED',
        tell: "Here's your stamp.",
        keep: {
          label: 'Keep the stamp',
          hint: 'Approve a payment of {pay} gold to yourself. She will write it down.',
          line: "I see. You've approved yourself. It's all in order, technically. I'll just get the folder.",
          got: 'You stamp a payment to yourself: {pay} gold.',
          again: "I'm not looking at your pocket. I'm writing down that I'm not looking at it.",
        },
        goal: "Find Quill's stamp",
        back: 'Take Quill her stamp',
        ask: "My stamp has been shut in a chest in {room}. Without it, nothing I say is official, and I've been having opinions all morning.",
        askCarried: "{holder} in {room} has my stamp. Without it, nothing I say is official, and I've been having opinions all morning.",
        accept: "Thank you. Anyone holding it could approve anything they liked, so I'd be sorry if you kept it. I'd also have to write it down.",
        notYet: "I approved of a sandwich earlier. Out loud. I've no idea if it counted.",
        refused: "I see. I'll initial things. It isn't the same. It hasn't got the noise.",
        done: "Thank you. I stamped my own hand to see if it worked. It says I'm approved. Nobody has ever said so before.",
      },
      chats: [
        { id: 'rule', q: 'Have you ever broken a rule?', a: "Once. There was an old man due for torment at nine, and he was asleep. I wrote down that I couldn't find him. It was a very small room." },
        { id: 'notice', after: 'rule', q: 'Did anyone notice?', a: "No. That's what bothers me. I filled in the form wrongly, and the sky stayed up. I've checked the other forms since, in case it's true of them." },
        { id: 'heroes', q: 'What do you think of heroes?', a: "Untrained, mostly. You come in with no plan and no paperwork, and you'll walk into a fire for somebody you met that morning. I can't cost it." },
      ],
    },
    {
      greeting: "Sit down, please. There isn't a chair. I've finished the report, and I find I've been putting off reading it to you.",
      again: "I've read it through again while you were gone. I changed a comma.",
      after: "That's the last form. I've nothing for you to sign. It feels very strange, doesn't it?",
      who: "Quill. It says Under-Inspector on the door. I've been wondering lately what it would look like with only the name.",
      knows: 'stairs',
      floor: {
        all: 'The stairs are {dir} of here. {boss} has them, and has filled in the form for it, which is more than most do.',
        none: 'The stairs are {dir} of here, and unattended. I ought to report that. I expect I shall forget.',
      },
      story: [],
      before: {
        done: { q: "How's the stamp?", a: "I stamped a letter to my mother. It only said that I was well. She's written back to ask what I want." },
        failed: { q: 'Did you get your stamp back?', a: "They've sent me a new one. It says 'Approved' in the smaller type. I hadn't realized I'd mind." },
        refused: { q: 'Did you get your stamp back?', a: "They've sent me a new one. It says 'Approved' in the smaller type. I hadn't realized I'd mind." },
        kept: { q: 'About your stamp...', a: "Yes. I've been hearing it. Somebody on the floor above was approving of things all night." },
      },
      quest: { kind: 'audit', reward: 'bane', pays: '', given: 'Pinned to the report is a sample, for reference: {item}.', met: '', tell: '', goal: '', back: '', ask: '', accept: '', notYet: '', refused: '', done: '' },
      audit: {
        question: 'What does the report say?',
        favour: "That you're a menace to this whole establishment. I've recommended that nobody get in your way. It's the nicest thing I've ever written.",
        against: "That when they beg, you charge for it. Most of our staff wouldn't, and they've had the training. There's a fine. Do keep your hands where I can see them.",
        kept: "That you kept my stamp. I said that I'd be sorry, and I am. There's a fine. Do keep your hands where I can see them.",
        due: "The fine's still owing. I'd rather you paid. I've got the receipt made out, and it's a nice one.",
        paid: "Thank you. I'm putting you down as reformed. There's no evidence for it, but there's a box, and I've always wanted to tick it.",
        defy: 'Tear up the report',
        goal: "Quill's fine is due by the stairs",
        stairs: "I thought you might come this way. It's {gold}, or I'm to call the other two. I've been hoping you'd make me put my whistle away.",
        fight: {
          attack: 'I see. I shall need you to sign for the injuries.',
          fights: [
            { from: 1, defId: 'bearded_devil' },
            { from: 10, defId: 'chain_devil' },
          ],
          guards: 2,
          guardId: 'bearded_devil',
        },
      },
      chats: [
        { id: 'change', q: 'Do you believe people can change?', a: "The rules say they can't. It's on page two. But I've had to start a second folder for you, and the rules don't say what a second folder is for." },
        { id: 'else', q: 'What would you do if you could choose?', a: "Keep the register in a school. You call out the names and they say 'Here.' I'd like to see it done where they're glad to be." },
      ],
    },
  ],
};
