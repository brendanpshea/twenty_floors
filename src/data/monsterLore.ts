import { Rng, hashSeed } from '../core/rng';

/**
 * Monster lore: short public-domain literary quotes per monster (HOUSE RULE: shown as the floor epitaph, on the boss intro card and in
 * the inspect panel). Every quote is verbatim from the checked source text; `…` marks a trim and ` / ` a verse line break. The top pick is
 * listed first for each monster.
 *
 * Adding more later: append to a monster's list. For a quote in another language, give the translation as `text` (what the epitaph
 * shows), the source wording as `original` with its `lang` code ("la", "ja", ...), and `translator: 'ours'` when we made the translation.
 * The epitaph shows `text`; the inspect panel also shows `original`.
 */
export interface LoreQuote {
  /** The quote as shown (a translation when `original` is set). */
  text: string;
  /** "Milton". Absent for anonymous works (Beowulf, the Eddas). */
  author?: string;
  /** "Paradise Lost". */
  work: string;
  /** Place in the work: "II.650–653", "ch. 5". */
  where?: string;
  /** Translator's name, or 'ours' for a translation made for this game. */
  translator?: string;
  year?: number;
  /** The source-language wording, shown only in the inspect panel. */
  original?: string;
  /** Language code of `original`. */
  lang?: string;
}

const Q = (text: string, author: string | undefined, work: string, extra: Partial<LoreQuote> = {}): LoreQuote => ({
  text,
  ...(author ? { author } : {}),
  work,
  ...extra,
});

export const MONSTER_LORE: Record<string, LoreQuote[]> = {
  goblin_boss: [
    Q("One had a cat's face, / One whisked a tail, / One tramped at a rat's pace, / One crawled like a snail", 'Christina Rossetti', 'Goblin Market', { where: 'll. 71–74', year: 1862 }),
    Q('Lord, what fools these mortals be!', 'Shakespeare', "A Midsummer Night's Dream", { where: 'III.ii' }),
  ],
  ghoul: [
    Q('They are neither man nor woman— / They are neither brute nor human— / They are Ghouls', 'Edgar Allan Poe', 'The Bells', { year: 1849 }),
    Q('In the ghoul-haunted woodland of Weir.', 'Edgar Allan Poe', 'Ulalume', { year: 1847 }),
  ],
  ogre: [
    Q('He was a horrid creature, not like a human being at all, but resembling rather some crag that stands out boldly against the sky on the top of a high mountain.', 'Homer', 'Odyssey', { where: 'IX', translator: 'Samuel Butler', year: 1900 }),
    Q("'Neath the cloudy cliffs came from the moor then / Grendel going, God's anger bare he.", undefined, 'Beowulf', { where: 'Fytt XII', translator: 'J. Lesslie Hall', year: 1892 }),
  ],
  ochre_jelly: [
    Q('Yea, slimy things did crawl with legs / Upon the slimy sea.', 'Samuel Taylor Coleridge', 'The Rime of the Ancient Mariner', { where: 'Part IV' }),
    Q('…great Cyclopean cities of Titan blocks and sky-flung monoliths, all dripping with green ooze and sinister with latent horror.', 'H. P. Lovecraft', 'The Call of Cthulhu', { where: '§1', year: 1928 }),
  ],
  green_hag: [
    Q('the mother of Grendel, / Devil-shaped woman, her woe ever minded, / Who was held to inhabit the horrible waters', undefined, 'Beowulf', { where: 'Fytt XX', translator: 'J. Lesslie Hall', year: 1892 }),
    Q('Louhi, hostess of Pohyola, / Ancient, toothless dame of Northland, / Hastens from her door and court-yard, / Through the meadow to the sea-shore', undefined, 'Kalevala', { where: 'Rune VII', translator: 'John Martin Crawford', year: 1888 }),
    Q('Double, double, toil and trouble; / Fire, burn; and cauldron, bubble.', 'Shakespeare', 'Macbeth', { where: 'IV.i' }),
  ],
  chuul: [
    Q('a monster of vaguely anthropoid outline, but with an octopuslike head whose face was a mass of feelers, a scaly, rubbery-looking body, prodigious claws on hind and fore feet', 'H. P. Lovecraft', 'The Call of Cthulhu', { where: '§1, The Horror in Clay', year: 1928 }),
  ],
  shambling_mound: [
    Q("Macbeth shall never vanquish'd be, until / Great Birnam wood to high Dunsinane hill / Shall come against him.", 'Shakespeare', 'Macbeth', { where: 'IV.i' }),
  ],
  tough_boss: [
    Q('it is much safer to be feared than loved, when, of the two, either must be dispensed with.', 'Machiavelli', 'The Prince', { where: 'ch. XVII', translator: 'W. K. Marriott', year: 1908 }),
  ],
  gladiator: [
    Q('I see before me the Gladiator lie: / He leans upon his hand—his manly brow / Consents to death, but conquers agony', 'Lord Byron', "Childe Harold's Pilgrimage", { where: 'Canto IV, st. CXL' }),
    Q('Hold out baits to entice the enemy. Feign disorder, and crush him.', 'Sun Tzu', 'The Art of War', { where: 'ch. I §20', translator: 'Lionel Giles', year: 1910 }),
  ],
  mage: [
    Q("But this rough magic / I here abjure; and, when I have required / Some heavenly music … I'll break my staff", 'Shakespeare', 'The Tempest', { where: 'V.i' }),
  ],
  shield_guardian: [
    Q('On either side there stood gold and silver mastiffs which Vulcan, with his consummate skill, had fashioned expressly to keep watch over the palace of king Alcinous', 'Homer', 'Odyssey', { where: 'VII', translator: 'Samuel Butler', year: 1900 }),
  ],
  stone_giant: [
    Q('We Cyclopes do not care about Jove or any of your blessed gods, for we are ever so much stronger than they.', 'Homer', 'Odyssey', { where: 'IX', translator: 'Samuel Butler', year: 1900 }),
  ],
  fire_giant: [
    Q('Surt from the south fares / With blazing flames; / From the sword shines / The sun of the war-god.', undefined, 'The Younger (Prose) Edda', { where: 'Gylfaginning, quoting the Völuspá', translator: 'Rasmus B. Anderson', year: 1880 }),
  ],
  clay_golem: [
    Q('I beheld the wretch—the miserable monster whom I had created.', 'Mary Shelley', 'Frankenstein', { where: 'ch. 5' }),
    Q('by the glimmer of the half-extinguished light, I saw the dull yellow eye of the creature open', 'Mary Shelley', 'Frankenstein', { where: 'ch. 5' }),
    Q('There were golden handmaids also who worked for him, and were like real young women, with sense and reason, voice also and strength', 'Homer', 'Iliad', { where: 'XVIII', translator: 'Samuel Butler', year: 1898 }),
  ],
  hill_giant: [
    Q("Fee-fi-fo-fum, / I smell the blood of an Englishman, / Be he alive, or be he dead / I'll have his bones to grind my bread.", undefined, 'Jack and the Beanstalk', { where: 'Joseph Jacobs, English Fairy Tales', year: 1890 }),
    Q('Child Rowland to the dark tower came, / His word was still—Fie, foh, and fum, / I smell the blood of a British man.', 'Shakespeare', 'King Lear', { where: 'III.iv' }),
  ],
  oni: [
    Q('Long, long ago in Kyoto, the people of the city were terrified by accounts of a dreadful ogre, who, it was said, haunted the Gate of Rashomon at twilight and seized whoever passed by.', 'Yei Theodora Ozaki', 'Japanese Fairy Tales', { where: 'The Ogre of Rashomon', year: 1908 }),
  ],
  cloaker: [
    Q('Come, thick night, / And pall thee in the dunnest smoke of hell', 'Shakespeare', 'Macbeth', { where: 'I.v' }),
  ],
  behir: [
    Q('From his shoulders grew an hundred heads of a snake, a fearful dragon, with dark, flickering tongues…', 'Hesiod', 'Theogony', { where: 'on Typhoeus, ll. 820ff.', translator: 'Hugh G. Evelyn-White', year: 1914 }),
  ],
  vampire_spawn: [
    Q('I live in your warm life, and you shall die—die, sweetly die—into mine.', 'J. Sheridan Le Fanu', 'Carmilla', { where: 'ch. IV' }),
    Q("the dead grey eye, which, fixing upon the object's face, did not seem to penetrate … but fell upon the cheek with a leaden ray", 'John Polidori', 'The Vampyre', { year: 1819 }),
  ],
  vampire: [
    Q('Listen to them—the children of the night. What music they make!', 'Bram Stoker', 'Dracula', { where: 'ch. II' }),
    Q('Welcome to my house! Enter freely and of your own will!', 'Bram Stoker', 'Dracula', { where: 'ch. II' }),
  ],
  stone_golem: [
    Q("Sat gray-hair'd Saturn, quiet as a stone, / Still as the silence round about his lair", 'John Keats', 'Hyperion: A Fragment', { where: 'Book I', year: 1819 }),
  ],
  archmage: [
    Q("O, what a world of profit and delight, / Of power, of honour, of omnipotence, / Is promis'd to the studious artizan!", 'Christopher Marlowe', 'Doctor Faustus', { where: 'opening soliloquy' }),
  ],
  otyugh: [
    Q('I saw a people smothered in a filth / That out of human privies seemed to flow', 'Dante', 'Inferno', { where: 'XVIII', translator: 'Longfellow', year: 1867 }),
  ],
  aboleth: [
    Q('His ancient, dreamless, uninvaded sleep / The Kraken sleepeth', 'Alfred Tennyson', 'The Kraken'),
    Q('a hidden lake unglimpsed by mortal sight, in which dwelt a huge, formless white polypous thing with luminous eyes', 'H. P. Lovecraft', 'The Call of Cthulhu', { where: '§2', year: 1928 }),
  ],
  treant: [
    Q('Not foliage green, but of a dusky colour, / Not branches smooth, but gnarled and intertangled, / Not apple-trees were there, but thorns with poison.', 'Dante', 'Inferno', { where: 'XIII', translator: 'Longfellow', year: 1867 }),
  ],
  pirate_captain: [
    Q("Fifteen men on the dead man's chest— / Yo-ho-ho, and a bottle of rum!", 'Robert Louis Stevenson', 'Treasure Island', { where: 'ch. 1' }),
  ],
  assassin: [
    Q('Appear at points which the enemy must hasten to defend; march swiftly to places where you are not expected.', 'Sun Tzu', 'The Art of War', { where: 'ch. VI §5', translator: 'Lionel Giles', year: 1910 }),
    Q('Is this a dagger which I see before me, / The handle toward my hand?', 'Shakespeare', 'Macbeth', { where: 'II.i' }),
  ],
  remorhaz: [
    Q('The ice was here, the ice was there, / The ice was all around: / It cracked and growled, and roared and howled, / Like noises in a swound!', 'Samuel Taylor Coleridge', 'The Rime of the Ancient Mariner', { where: 'Part I' }),
  ],
  adult_white_dragon: [
    Q('there arose in our pathway a shrouded human figure, very far larger in its proportions than any dweller among men…', 'Edgar Allan Poe', 'The Narrative of Arthur Gordon Pym', { where: 'ch. 25' }),
  ],
  cloud_giant: [
    Q("The cloud-capp'd towers, the gorgeous palaces, / The solemn temples, the great globe itself", 'Shakespeare', 'The Tempest', { where: 'IV.i' }),
  ],
  storm_giant: [
    Q('Blow, winds, and crack your cheeks! Rage! blow! / You cataracts and hurricanoes, spout', 'Shakespeare', 'King Lear', { where: 'III.ii' }),
    Q('I wield the flail of the lashing hail, / And whiten the green plains under, / And then again I dissolve it in rain, / And laugh as I pass in thunder.', 'Percy Bysshe Shelley', 'The Cloud', { where: 'st. 1', year: 1820 }),
  ],
  adult_green_dragon: [
    Q('His huge long tayle wound up in hundred foldes, / Does overspred his long bras-scaly backe', 'Edmund Spenser', 'The Faerie Queene', { where: 'I.xi.11' }),
  ],
  erinyes: [
    Q('Drunken, drunken, and with blood … a revelling rout / Is in the rooms, which no man shall cast out, / Of sister Furies.', 'Aeschylus', 'Agamemnon', { where: 'Cassandra', translator: 'Gilbert Murray', year: 1920 }),
  ],
  marilith: [
    Q('The one seemed woman to the waist, and fair, / But ended foul in many a scaly fold, / Voluminous and vast—a serpent armed', 'John Milton', 'Paradise Lost', { where: 'II.650–653' }),
    Q("Halfe like a serpent horribly displaide, / But th'other halfe did womans shape retaine", 'Edmund Spenser', 'The Faerie Queene', { where: 'I.i.14' }),
  ],
  balor: [
    Q('No light; but rather darkness visible', 'John Milton', 'Paradise Lost', { where: 'I.63' }),
    Q("Him the Almighty Power / Hurled headlong flaming from th' ethereal sky", 'John Milton', 'Paradise Lost', { where: 'I.44–45' }),
    Q('Moloch, horrid king, besmeared with blood', 'John Milton', 'Paradise Lost', { where: 'I.392' }),
  ],
  adult_red_dragon: [
    Q('Naked war-dragon, nightly escapeth / Encompassed with fire', undefined, 'Beowulf', { where: 'Fytt XXXII', translator: 'J. Lesslie Hall', year: 1892 }),
    Q('Out of his mouth go burning lamps, and sparks of fire leap out. … His breath kindleth coals, and a flame goeth out of his mouth.', undefined, 'Book of Job', { where: '41:19, 21', translator: 'King James Version', year: 1611 }),
  ],
  ancient_red_dragon: [
    Q('A countenance of terror I bore up before all folk … and on every side did I spout out poison, so that none durst come anigh me', 'Fafnir', 'The Story of the Volsungs', { where: 'ch. XVIII', translator: 'William Morris and Eiríkr Magnússon', year: 1888 }),
    Q('Now crept the worm down to his place of watering, and the earth shook all about him, and he snorted forth venom on all the way before him', undefined, 'The Story of the Volsungs', { where: 'ch. XVIII', translator: 'William Morris and Eiríkr Magnússon', year: 1888 }),
  ],
  werebear: [
    Q('Still, her former understanding remains in her, even thus become a bear', 'Ovid', 'Metamorphoses', { where: 'II, Callisto', translator: 'Henry T. Riley' }),
    Q('Or in the night, imagining some fear, / How easy is a bush supposed a bear?', 'Shakespeare', "A Midsummer Night's Dream", { where: 'V.i' }),
  ],
  night_hag: [
    Q('This is the hag, when maids lie on their backs, / That presses them', 'Shakespeare', 'Romeo and Juliet', { where: 'I.iv' }),
    Q('Methought I heard a voice cry, "Sleep no more! / Macbeth does murder sleep"', 'Shakespeare', 'Macbeth', { where: 'II.ii' }),
  ],
  adult_silver_dragon: [
    Q('The moving Moon went up the sky, / And no where did abide: / Softly she was going up, / And a star or two beside', 'Samuel Taylor Coleridge', 'The Rime of the Ancient Mariner', { where: 'Part IV' }),
  ],
  ancient_white_dragon: [
    Q('First, there is a winter called the Fimbul-winter, when snow drives from all quarters, the frosts are so severe, the winds so keen and piercing, that there is no joy in the sun.', undefined, 'The Younger Edda', { where: 'Gylfaginning §55', translator: 'R. B. Anderson', year: 1880 }),
  ],
  rakshasa: [
    Q('A score of arms, ten necks, had he, / His royal gear was brave to see.', undefined, 'The Rámáyan of Válmíki', { where: 'Book III, Canto XXXII', translator: 'Ralph T. H. Griffith' }),
    Q('Táḍaká, wearing shapes at will, / Whose mighty strength, exceeding vast, / A thousand elephants, surpassed', undefined, 'The Rámáyan of Válmíki', { where: 'Book I, Canto XXVI', translator: 'Ralph T. H. Griffith' }),
  ],
  mummy_lord: [
    Q('My name is Ozymandias, king of kings: / Look on my works, ye mighty, and despair!', 'Percy Bysshe Shelley', 'Ozymandias', { year: 1818 }),
  ],
  iron_golem: [
    Q('the son of Cronos gave him to Europa to be the warder of Crete and to stride round the island thrice a day with his feet of bronze', 'Apollonius Rhodius', 'Argonautica', { where: 'IV, Talos', translator: 'R. C. Seaton', year: 1912 }),
    Q('So Talos, for all his frame of bronze, yielded the victory', 'Apollonius Rhodius', 'Argonautica', { where: 'IV, Talos', translator: 'R. C. Seaton', year: 1912 }),
  ],
  pit_fiend: [
    Q('Better to reign in Hell than serve in Heaven.', 'John Milton', 'Paradise Lost', { where: 'I.263' }),
    Q('All hope abandon, ye who enter in!', 'Dante', 'Inferno', { where: 'III', translator: 'Longfellow' }),
    Q('Why, this is hell, nor am I out of it', 'Christopher Marlowe', 'Doctor Faustus'),
  ],
  lich: [
    Q('That is not dead which can eternal lie, / And with strange eons even death may die.', 'H. P. Lovecraft', 'The Call of Cthulhu', { where: '§2, quoting the Necronomicon', year: 1928 }),
  ],
};

/** The lore quotes for a monster id (top pick first); empty when it has none. */
export function loreFor(monsterId: string): readonly LoreQuote[] {
  return MONSTER_LORE[monsterId] ?? [];
}

/** The floor epitaph: one of the monster's quotes picked by the floor seed (same floor, same quote, also after a resume). */
export function pickEpitaph(monsterId: string, floorSeed: number): LoreQuote | undefined {
  const pool = loreFor(monsterId);
  if (pool.length === 0) return undefined;
  if (pool.length === 1) return pool[0];
  return new Rng(hashSeed(floorSeed, 'epitaph')).pick([...pool]);
}

/** "Milton, Paradise Lost" (no author: just the work; a translator is not part of the short line). */
export function attribution(q: LoreQuote): string {
  return q.author ? `${q.author}, ${q.work}` : q.work;
}

/** What the UI shows for a quote: the translation as the text, the attribution line, and the original (inspect panel only). */
export interface EpitaphInfo {
  text: string;
  attribution: string;
  original?: string;
  lang?: string;
}

export function epitaphInfo(q: LoreQuote | undefined): EpitaphInfo | undefined {
  if (!q) return undefined;
  return { text: q.text, attribution: attribution(q), ...(q.original ? { original: q.original, lang: q.lang } : {}) };
}

/** The epitaph for a floor's boss, or undefined when the boss has no lore. */
export function floorEpitaph(bossDefId: string | undefined, floorSeed: number): EpitaphInfo | undefined {
  return bossDefId ? epitaphInfo(pickEpitaph(bossDefId, floorSeed)) : undefined;
}
