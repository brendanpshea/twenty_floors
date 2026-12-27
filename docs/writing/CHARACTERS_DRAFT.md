# Characters in the dungeon: fifth draft

Built so far: the conversation card, the three quests, Philon, Nasir and Vaf (docs/DESIGN.md, "Characters"). Their lines in the game are
the ones in `src/data/characters`, which have moved on a little from these. Quill is text and design only.

## The idea
A character is a break between fights: half a minute, a laugh, and a decision about where to go next on this floor.
Two or three characters are drawn for each run. Each may turn up as many as three times on the way down, and their story moves on each time.

The dungeon has been open for centuries, and people have got used to it. The humor comes from sensible people being reasonable about
something ridiculous. They are never joking.

## The three quests
A meeting offers one quest at most, and it is always on this floor.

| | Kill | Fetch | Rescue |
|---|---|---|---|
| **Goal** | One named foe in a known room | One item | One prisoner in a cage |
| **Where** | Leads an ordinary group; name over its head | Carried by a foe in plain sight, or in a chest off the main path | A cage with guards in the same room |
| **How** | Defeat it. Some can be paid or talked round | Fight the carrier, or find the chest | Beat the guards, then open the cage: lock, bars, Knock, or the guard's key |
| **Afterwards** | Tell the giver | Hand it over, or keep it | The prisoner walks back alone. No escorting |
| **Choice** | Spare it for a bribe? | Is the item worth more to you? | Go in loud, or sneak past the guards? |

- Taking the quest marks the room on the map.
- **Any order works.** Kill the foe or find the item before you meet the giver, and they thank you for it.
- A quest fails only if you take the stairs, or do the opposite on purpose. A prisoner is never killed by a stray spell.
- Rewards are what the game has now: gold, an item, a fact about the floor, or an ally until the stairs.

## The conversation
Three questions are always there: **Who are you? What do you know about this floor? Can I help?**
Up to two more appear with the character's story, so there are never more than five and a way out. Replies stay within 30 words.

**Talk a while** is a separate button that opens a short list of questions about the character's life and opinions.
- It is always optional. It never holds a quest, a reward or a warning, so a player who skips it misses only the company.
- Two or three questions are open at each meeting. Some open only after another has been asked (marked ↳).
- Questions asked are ticked off, and remembered in later runs, so a returning player sees the new ones first.

**Creatures come from the floor.** No line names a kind of monster outright. `{foes}` and `{boss}` are filled in with what really lives on that floor,
so nobody talks about ogres in a crypt full of skeletons. The exceptions are the character itself, and the dragon at the bottom, which is always there.

The giver's lines also follow the quest: *offered, not done yet, done, refused, failed.*

## When they turn on you
- Only because of something you chose to do, and always after one plain warning.
- The button that starts it says so: **Take the cashbox (he will fight)**.
- A character you kill stays dead for the run, and you get what they carried. Others may mention it.

---

## Nasir, dealer in previously owned swords
*A goblin with a folding table. From Ea-nasir of Ur, whose customers were complaining about his copper in 1750 BC.*
**Believes** that trade is what people do instead of hitting each other, and that this makes him a sort of priest. **His story:** the sons he made up.

### First meeting: fetch
**Greeting.** "Evening! Nasir and Sons, previously owned swords. The previous owners don't need them any more. One or two were quite surprised about it."

**Who are you?** "Nasir. There aren't any sons, between ourselves. But people trust a sword more if they think it comes from a family."

**What do you know about this floor?** "I sold {boss} that armor. I did tell him it won't keep out {bane}, but he was counting his change at the time."

**Isn't this robbing the dead?** "They come down here to rob a dragon. I wait until people have finished with a thing. I've thought it over, and I believe I'm the nice one."

**Can I help?** "{Foes} have run off with my order book. It lists everyone I owe money to. I'd like it back before one of them learns to read."

| | |
|---|---|
| Not done yet | "No book? Never mind. If anyone asks you what a promissory note is, say it's a kind of bird." |
| Done | "That's the one! Take something from the table. You didn't read it? You can say if you did. I'd only want to know which page." |
| Refused | "Very wise. Never do a favor for a man with a folding table. Boots?" |
| You kept the book | "I see. Well, you'll find it's mostly apologies." *(prices go up)* |

### Second meeting: rescue
**Greeting.** "Oh, it's you! Good. I'm not open. I mean I am, I'm always open, but I'm upset."

**What happened?** "I took on a boy, Pip. He asked which son he was, and I said the eldest. Now {foes} have got him, and I find I'm not calm about it."

**Can I help?** "He's in a cage in {room}. I offered them money. I offered them the *right* money. I've never done that before, and they laughed."

| | |
|---|---|
| Pip, when freed | "Did Mr. Nasir send you? Did he pay? He *offered*? Out loud? Are you sure it was him?" |
| Done | "He's eaten six pies and he's asked for wages. I'm so proud. Take anything you like, and don't look at the ticket." |
| Failed | "He'd have been good at it. He gave a man the right change once, by accident, and he was so ashamed." |

### Third meeting: kill
**Greeting.** "Nasir and Son! We've had the sign done. We only had to paint out one letter."

**What have you learned from it all?** "I always said never sell a thing you'd miss. Then the boy asked what I'd miss, and I had to shut early."

**Can I help?** "{Name} in {room} wants protection money. I've paid it for years. But Pip's watching now, and I'd hate him to think that's how it's done."

**Done.** "Here, this one isn't from the table. It was mine. I used to be an adventurer. I was dreadful, and I'd like it to go to someone who isn't."

### Talk a while
| Meeting | You ask | Answer |
|---|---|---|
| 1 | How do you set a price? | "I look at the boots. Good boots, full price. If they've been mended by the person wearing them, I say it's the last day of the sale." |
| 1 | Do you ever feel sorry for them? | "I keep a list of the names, if there's a name on the thing. I read it through at the end of the year. It takes most of an evening." |
| 1 ↳ | Why do you read the list? | "Well, they were customers. They'd have been customers. Somebody ought to know they had a sword called Gerald." |
| 2 | Why did you say he was the eldest? | "He'd asked so carefully. He had his hat off. I had 'there aren't any sons' all ready to say, and something else came out." |
| 2 | What was your own father like? | "He sold turnips. He told every customer which ones had worms. We were extremely poor, and forty people came to the funeral." |
| 3 | What sort of adventurer were you? | "I was the one who held the lantern. There were four of us. I came back up to fetch more oil, and I took too long over it." |
| 3 ↳ | Is that why you stayed? | "I came down to look for them. I found the swords. I thought, I'll just mind these until somebody comes. That was thirty years ago." |
| 3 | What will you teach Pip? | "To count, and to say what's wrong with a thing before they've paid. I know. I don't know where I got it from. Turnips, probably." |

### If you rob him
**Take the cashbox.** *Warning:* "I'd put that down. I've been robbed by professionals, and I'm still here. Have you wondered why?" *Then he and two {foes} from under the tablecloth fight you.*

---

## Vaf, who came in to read
*A giant filling most of a small room. From the Eddic giant Vafthrudnir, who knew everything but the answer to the last question.*
**Believes** that every person is a book somebody ought to finish. **His story:** he has read about everything and done none of it.

### First meeting: fetch
**Greeting.** "Come in! Mind my foot. And the other one, it's behind the door."

**Who are you?** "Vaf. I'm a giant, though I was only a boy when I sat down here with a book. When I looked up, I'd stopped fitting the door."

**What do you know about this floor?** "I hear it all through the wall. {Boss} is in {room}. He sings when he thinks he's alone, and I'd call him a baritone."

**Don't you want to get out?** "I've read about outside. There's a lot of weather in it, and people keep leaving each other on quaysides. I'm not sure I'm ready."

**Can I help?** "This is a murder story, and the last page is gone. {Foes} took it to wrap a sandwich. I've suspected the butler for ninety years."

| | |
|---|---|
| Not done yet | "Don't tell me if you've peeked. Is it the butler? Don't tell me. Just nod. No, don't." |
| Done | "It was the gardener! He was only in one chapter. He brought in some beans. And I've been so rude about that butler." |
| Refused | "That's all right. I've got as far as thinking it might be the vicar." |

### Second meeting: rescue
**Greeting.** "Hello again! The floor gave way. I'd just got to a good part, so I didn't notice until the ceiling was different."

**What do you know about this floor?** "There's a woman in {room} telling the {foes} a story, so that they'll let her go. It's very good. I've been listening for nine nights."

**Can I help?** "She stopped last night, in the middle of a shipwreck. I don't think she's finished the story. I think they've finished listening."

| | |
|---|---|
| Shirin, when freed | "I'd run out of sailors. I was going to have to bring back the fish. Who's been knocking on the wall whenever I stopped?" |
| Done | "She's going to tell me how it ends. She says she doesn't know either, and we're to work it out. Is that allowed?" |
| Failed | "It's very quiet through the wall now. I've been trying to finish it for her, but I keep saving everyone." |

### Third meeting: kill
**Greeting.** "Mind the shavings. Shirin's lent me a saw. I'm making the door bigger. It turns out you can just do that."

**Why now?** "A book stays where you put it. I liked that about them. But Shirin asked what I'd do next, and nobody had asked me since I was small."

**Can I help?** "{Name} in {room} is burning books to keep warm. I'd speak to him myself, only I'm still stuck as far as the elbows."

**Done.** "I'm through! It's enormous out here. May I come along, just to the stairs? I've read how it's done." *(He joins you for the rest of the floor.)*

### Talk a while
| Meeting | You ask | Answer |
|---|---|---|
| 1 | What's the best book you've read? | "A manual on drains. The man who wrote it was so worried about everybody. You could tell he'd lie awake if you got the slope wrong." |
| 1 | Do you get lonely? | "I don't think so. I know eleven hundred people very well. None of them has met me, but you can't have everything." |
| 1 | What did your family think? | "My mother used to shout down that supper was ready. I'd say, 'When I've finished the chapter.' I've been thinking about that lately." |
| 2 | Does a story need an ending? | "I used to say so. But I've read four thousand endings, and mostly people get married or fall off something. I like the middles, where they're having lunch." |
| 2 | What's it like to hear a story, not read it? | "She does the voices! And she stops if I laugh. A book just carries on without you. I've had to start being careful when I laugh." |
| 3 | What are you afraid of, outside? | "That it won't be as well written. Also geese. I've read some very strong accounts of geese." |
| 3 ↳ | And if it isn't as good as the books? | "Then I'll write to the authors. But Shirin says you're supposed to be in it, and that it reads differently from there." |
| 3 | What will you do first? | "I'd like to be late for supper and say sorry. She was a giant, and we live a long time. I think there's a fair chance she's kept it warm." |

### If you harm the books
**Tear out a page for kindling.** *Warning:* "Please put that back. I've never hit anyone. I've read about it a great deal, though, and I believe I'd be good at it." *Then he fights you.*

---

## Philon, a considerate ghost
*An old man in chains who hates to be a bother. From the haunted house in Pliny's letters, where the ghost only wanted someone to follow him.*
**Believes** that most trouble comes from people not liking to ask. **His story:** learning to say no to somebody.

### First meeting: kill
**Greeting.** "Good evening. I'm sorry about the chains. I've tried carrying them, but then I have to tiptoe, and people seem to find that worse."

**Who are you?** "Philon. I mended lamps. I fell behind on the rent, so the landlord chained me up until I paid. Then I died, and he said that was no excuse."

**What do you know about this floor?** "I've put my head through most of the walls. There's a chest nobody has found in {room}, and I'd walk round the middle of {room}."

**What's it like, being dead?** "Drafty. And nobody asks you to pass the salt. You wouldn't think you'd miss that, but it was how I knew I was at the table."

**Can I help?** "My landlord has the key to these. He's dead as well, but he still collects. He's in {room}, and he'll say I owe him two hundred years."

| | |
|---|---|
| The landlord | "Four months, plus two hundred years, plus hire of the chains. Are you paying, or are you the next of kin?" **Fight** or **pay {gold}** |
| Not done yet | "No hurry! I've waited this long. I only mention it because my left foot has gone to sleep, and I don't see how." |
| Done | "They're off! Could I come with you? I haven't been past the end of this corridor since the old king. Either old king." |
| Refused | "No, no, you're busy. I shouldn't have said anything. If you hear rattling later, that's only me, being all right about it." |

### Second meeting: rescue
**Greeting.** "Oh, how nice! I didn't scream, did you notice? You came round the corner so suddenly. You do rather loom."

**Why haven't you moved on?** "I did go and look. There's a light, and somebody holding the door. But there was a queue, and a lady behind me had been waiting since the plague."

**Can I help?** "There's a boy in a cage in {room}. I told the {foes} I objected. I said it twice. They walked through me, and somebody sneezed."

| | |
|---|---|
| Done | "He's gone home. He said, 'Thanks, mister.' I've been haunting for two hundred years, and that's the first review." |
| Failed | "I ought to have shouted. I had the breath for it, in a manner of speaking. Next time I'll shout." |

### Third meeting: fetch
**Greeting.** "I shouted at someone! One of the {foes} was kicking a bucket about at bedtime. I said, 'Stop that!' And it *stopped*. I had to go and sit in a wall."

**What will you do now?** "I think I'll take my turn at the door. But I'd like to bring something. You shouldn't arrive at a place with your hands empty."

**Can I help?** "My lamp is in {room}, if nobody's thrown it out. It's a plain thing. It has my thumbprint in the handle, from before it was fired."

**Done.** "Look, it still takes a flame. There's a dark patch on those stairs, by the way. I'll see to that before I go. Mind how you go."

### Talk a while
| Meeting | You ask | Answer |
|---|---|---|
| 1 | What was it like, mending lamps? | "People bring you a lamp when it's dark, so they're always pleased to see you. I don't believe a tax collector ever gets that." |
| 1 | Are you angry with the landlord? | "I was, for about forty years. But he never comes to shout at me any more, and I found I was having to do both sides of it." |
| 1 | Why didn't you ask anyone for the rent? | "I had a brother with money. I wrote him a letter. Then I thought it sounded like begging, so I kept it back to improve the wording." |
| 2 ↳ | Did your brother ever find out? | "He came to the house that spring. He stood in my room and said, 'He only had to ask.' I was in the corner. I did say sorry." |
| 2 | Do ghosts sleep? | "No, but I lie down at night. It seems polite to the people who are trying to. I go over the day, and think of what I should have said." |
| 2 | Is there anything you miss? | "Being in somebody's way. You're in a doorway, and a person says 'Excuse me' and puts a hand on your arm. I used to apologize for that." |
| 3 | What have you learned, being dead? | "That people would nearly always rather be asked. I've listened to them through walls for two hundred years. They lie there hoping somebody will need something." |
| 3 | Are you frightened of the door? | "A little. I keep thinking they'll look at the list and there'll have been a mistake. But I've decided that if they say so, I shall argue." |

### He never attacks
Hit him, and he says, "Yes, I expect that was my fault." His landlord does the fighting: refuse to pay after agreeing a price, and he follows you to the next room with two bailiffs.

---

## Under-Inspector Quill, of the Audit
*A small devil with a clipboard. From the old registers of demons, which list each one's rank, duties and number of legions.*
**Believes** that evil is a public service and is being done badly. **Her story:** she has begun to notice that you are better at your job than anyone she audits.
**She is the one most likely to turn on you.**

### First meeting: kill
**Greeting.** "Stand there, please. No, on the line. Are you a resident, a prisoner or a hero? If it's hero, I need the other form."

**Who are you?** "Under-Inspector Quill. I make sure that wickedness on these floors is carried out safely, and by qualified persons."

**What do you know about this floor?** "{Number} foes, of whom {number} are licensed. {Boss} is rated for menace, but he has let his {bane} certificate lapse."

**Do you like being evil?** "I don't see that liking comes into it. Somebody has to be the reason people lock their doors. Think of the locksmiths."

**Can I help?** "{Name} in {room} has been looming without a permit. I've written to him twice. You appear to be a sort of strongly worded letter."

| | |
|---|---|
| Done | "Very neat. I've put you down as a contractor. That means I have to pay you, so please look as though you expected it." |
| Refused | "Noted. I don't mean that as a threat. I write everything down." |

### Second meeting: fetch
**Greeting.** "Ah. You again. I've had to start a folder."

**What's in the folder?** "You let some of them go, it says here. When they begged. There's no box for that. I've drawn one in, but I don't know what to call it." *(If you never have: "You've never let one go. It's very consistent. I ought to be pleased.")*

**Can I help?** "{Foes} have my stamp. Without it, nothing I say is official, and I've been having opinions all morning."

**Done.** "Thank you. I stamped my own hand to see if it worked. It says I'm approved. Nobody has ever said so before."

### Third meeting: she decides about you
She has the folder open. What she does depends on what is in it.

- **You have spared foes, or done both her quests.** "My report says you are a menace to this whole establishment. I've recommended that nobody get in your way. It's the nicest thing I've written." *(She tells you the next boss's bane, and leaves.)*
- **You took her stamp, or killed someone who begged.** "You're worse than most of our staff, and you're not on the payroll. That's unfair competition. Kindly put your weapon where I can see it." **Pay the fine** or **fight her** with two licensed devils.

### Talk a while
| Meeting | You ask | Answer |
|---|---|---|
| 1 | How did you get this job? | "My mother was a temptress and my father was a plague. I was good at spelling. It was a great disappointment to them both." |
| 1 | What's wrong with how it's done now? | "Shouting. Any fool can shout. My grandmother ruined a duke with one well-placed compliment. Nobody has the patience for that these days." |
| 1 | What do you do on your day off? | "I go up and watch a market. All those people, and hardly any of them steal, and nobody is making them. I've never found out who's responsible." |
| 2 | Have you ever broken a rule? | "Once. There was an old man due for torment at nine, and he was asleep. I wrote down that I couldn't find him. It was a very small room." |
| 2 ↳ | Did anyone notice? | "No. That's what bothers me. I filled in the form wrongly, and the sky stayed up. I've checked the other forms since, in case it's true of them." |
| 2 | What do you think of heroes? | "Untrained, mostly. You come in with no plan and no paperwork, and you'll walk into a fire for somebody you met that morning. I can't cost it." |
| 3 | Do you believe people can change? | "The rules say they can't. It's on page two. But I've had to start a second folder for you, and the rules don't say what a second folder is for." |
| 3 | What would you do if you weren't a devil? | "Keep the register in a school. You call out the names and they say 'Here.' I'd like to see it done where they're glad to be." |

If she has decided against you, her third-meeting questions are closed.

---

## What to build, in order
1. **The conversation card (with Talk a while) and the three quests,** with a marker on the map and a line in the floor's goals.
2. **Philon,** all three meetings. He covers kill, rescue and fetch, and he is the safest because he never attacks.
3. **Nasir and Vaf,** which adds characters who fight back.
4. **Quill,** last: she needs the game to remember how you have treated others.

Already in the game: cages with prisoners, locks and bars; foes who visibly carry something; chests off the main path; foes who beg for mercy;
wares for sale; an ally until the stairs. New: named quest foes, quest tracking, the card, remembering a character from one floor to the next, and which questions a player has asked.
