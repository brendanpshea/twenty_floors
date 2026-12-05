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
    Q('His eyes are red, his beard greasy and black, his belly huge, his hands clawed; he scratches the spirits, flays and rends them.', 'Dante', 'Inferno', { where: 'VI.16–18', translator: 'ours', original: 'Li occhi ha vermigli, la barba unta e atra, / e \'l ventre largo, e unghiate le mani; / graffia li spirti ed iscoia ed isquatra.', lang: 'it' }),
  ],
  ogre: [
    Q('A house foul with gore and feasting, dark within, vast; himself towering, he strikes the high stars. Hard to look on, none can speak him fair. He feeds on wretches\' flesh and black blood.', 'Virgil', 'Aeneid', { where: 'III.618–622', translator: 'ours', original: 'Domus sanie dapibusque cruentis, / intus opaca, ingens; ipse arduus, altaque pulsat / sidera … nec visu facilis nec dictu adfabilis ulli. / Visceribus miserorum et sanguine vescitur atro.', lang: 'la' }),
    Q('He was a horrid creature, not like a human being at all, but resembling rather some crag that stands out boldly against the sky on the top of a high mountain.', 'Homer', 'Odyssey', { where: 'IX', translator: 'Samuel Butler', year: 1900 }),
    Q("'Neath the cloudy cliffs came from the moor then / Grendel going, God's anger bare he.", undefined, 'Beowulf', { where: 'Fytt XII', translator: 'J. Lesslie Hall', year: 1892 }),
    Q('The grim spirit was called Grendel, the famed march-stepper who held the moors, fen and fastness.', undefined, 'Beowulf', { where: 'll. 102–104', translator: 'ours', original: 'wæs se grimma gæst Grendel hāten, / mǣre mearc-stapa, sē þe mōras hēold, / fen and fæsten', lang: 'ang' }),
  ],
  ochre_jelly: [
    Q('Yea, slimy things did crawl with legs / Upon the slimy sea.', 'Samuel Taylor Coleridge', 'The Rime of the Ancient Mariner', { where: 'Part IV' }),
    Q('…great Cyclopean cities of Titan blocks and sky-flung monoliths, all dripping with green ooze and sinister with latent horror.', 'H. P. Lovecraft', 'The Call of Cthulhu', { where: '§1', year: 1928 }),
  ],
  green_hag: [
    Q('Witches have red eyes and cannot see far, but they have a keen scent, like beasts, and notice when people draw near.', 'Brothers Grimm', 'Hänsel und Grethel (KHM 15)', { year: 1857, translator: 'ours', original: 'Die Hexen haben rothe Augen und können nicht weit sehen, aber sie haben eine feine Witterung, wie die Thiere, und merkens wenn Menschen heran kommen.', lang: 'de' }),
    Q('the mother of Grendel, / Devil-shaped woman, her woe ever minded, / Who was held to inhabit the horrible waters', undefined, 'Beowulf', { where: 'Fytt XX', translator: 'J. Lesslie Hall', year: 1892 }),
    Q('Louhi, hostess of Pohyola, / Ancient, toothless dame of Northland, / Hastens from her door and court-yard, / Through the meadow to the sea-shore', undefined, 'Kalevala', { where: 'Rune VII', translator: 'John Martin Crawford', year: 1888 }),
    Q('Double, double, toil and trouble; / Fire, burn; and cauldron, bubble.', 'Shakespeare', 'Macbeth', { where: 'IV.i' }),
    Q('Grendel\'s mother, a monstrous woman, remembered her misery, she who had to dwell in the dread waters, the cold streams.', undefined, 'Beowulf', { where: 'll. 1259–1262', translator: 'ours', original: 'Grendles mōdor, / ides āglǣc-wīf yrmðe gemunde, / sē þe wæter-egesan wunian scolde, / cealde strēamas', lang: 'ang' }),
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
    Q('Gold and silver dogs stood on either side, which Hephaestus made with skilled mind to guard the great-hearted king\'s house, deathless and ageless for ever.', 'Homer', 'Odyssey', { where: 'VII.91–94', translator: 'ours', original: 'χρύσειοι δ᾽ ἑκάτερθε καὶ ἀργύρεοι κύνες ἦσαν, / οὓς Ἥφαιστος ἔτευξεν ἰδυίῃσι πραπίδεσσι / δῶμα φυλασσέμεναι μεγαλήτορος Ἀλκινόοιο, / ἀθανάτους ὄντας καὶ ἀγήρως ἤματα πάντα.', lang: 'grc' }),
  ],
  stone_giant: [
    Q('We Cyclopes do not care about Jove or any of your blessed gods, for we are ever so much stronger than they.', 'Homer', 'Odyssey', { where: 'IX', translator: 'Samuel Butler', year: 1900 }),
    Q('Himself towering, he strikes the high stars.', 'Virgil', 'Aeneid', { where: 'III.619–620', translator: 'ours', original: 'ipse arduus, altaque pulsat / sidera', lang: 'la' }),
    Q('Stone-cliffs crash, and giantesses stagger.', undefined, 'Völuspá', { where: 'st. 52', translator: 'ours', original: 'grjótbjörg gnata, / en gífr rata', lang: 'non' }),
  ],
  fire_giant: [
    Q('Surt from the south fares / With blazing flames; / From the sword shines / The sun of the war-god.', undefined, 'The Younger (Prose) Edda', { where: 'Gylfaginning, quoting the Völuspá', translator: 'Rasmus B. Anderson', year: 1880 }),
    Q('Surt fares from the south with the bane of branches; from his sword shines the sun of the slain gods.', undefined, 'Völuspá', { where: 'st. 52', translator: 'ours', original: 'Surtr ferr sunnan / með sviga lævi, / skínn af sverði / sól valtíva', lang: 'non' }),
    Q('When they reached the cave, other giants sat by the fire, each with a roast sheep in hand, eating.', 'Brothers Grimm', 'Das tapfere Schneiderlein (KHM 20)', { year: 1857, translator: 'ours', original: 'Als sie in der Höhle anlangten, saßen da noch andere Riesen beim Feuer, und jeder hatte ein gebratenes Schaf in der Hand und aß davon.', lang: 'de' }),
  ],
  clay_golem: [
    Q('I beheld the wretch—the miserable monster whom I had created.', 'Mary Shelley', 'Frankenstein', { where: 'ch. 5' }),
    Q('by the glimmer of the half-extinguished light, I saw the dull yellow eye of the creature open', 'Mary Shelley', 'Frankenstein', { where: 'ch. 5' }),
    Q('There were golden handmaids also who worked for him, and were like real young women, with sense and reason, voice also and strength', 'Homer', 'Iliad', { where: 'XVIII', translator: 'Samuel Butler', year: 1898 }),
  ],
  hill_giant: [
    Q("Fee-fi-fo-fum, / I smell the blood of an Englishman, / Be he alive, or be he dead / I'll have his bones to grind my bread.", undefined, 'Jack and the Beanstalk', { where: 'Joseph Jacobs, English Fairy Tales', year: 1890 }),
    Q('Child Rowland to the dark tower came, / His word was still—Fie, foh, and fum, / I smell the blood of a British man.', 'Shakespeare', 'King Lear', { where: 'III.iv' }),
    Q('The road led him up a mountain, and when he reached the highest peak, a mighty giant sat there looking leisurely about.', 'Brothers Grimm', 'Das tapfere Schneiderlein (KHM 20)', { year: 1857, translator: 'ours', original: 'Der Weg führte ihn auf einen Berg, und als er den höchsten Gipfel erreicht hatte, so saß da ein gewaltiger Riese und schaute sich ganz gemächlich um.', lang: 'de' }),
  ],
  oni: [
    Q('Long, long ago in Kyoto, the people of the city were terrified by accounts of a dreadful ogre, who, it was said, haunted the Gate of Rashomon at twilight and seized whoever passed by.', 'Yei Theodora Ozaki', 'Japanese Fairy Tales', { where: 'The Ogre of Rashomon', year: 1908 }),
    Q('After dusk, everyone, uneasy, would not set foot near it.', 'Akutagawa Ryūnosuke', 'Rashōmon', { year: 1915, translator: 'ours', original: 'そこで、日の目が見えなくなると、誰でも気味を悪るがって、この門の近所へは足ぶみをしない事になってしまったのである。', lang: 'ja' }),
  ],
  cloaker: [
    Q('Black night flies about us in hollow shadow.', 'Virgil', 'Aeneid', { where: 'II.360', translator: 'ours', original: 'nox atra cava circumvolat umbra.', lang: 'la' }),
    Q('Come, thick night, / And pall thee in the dunnest smoke of hell', 'Shakespeare', 'Macbeth', { where: 'I.v' }),
  ],
  behir: [
    Q('Huwawa: his roar is a deluge, his mouth is fire, his breath is death.', undefined, 'Gilgamesh (Old Babylonian, Yale tablet)', { where: 'Col. V', translator: 'ours', original: 'd[Hu-wa]-wa ri-ig-ma-sú a-bu-bu / pi-[sú] dBil-gi-ma / na-pi-is-sú mu-tum', lang: 'akk' }),
    Q('From his shoulders grew an hundred heads of a snake, a fearful dragon, with dark, flickering tongues…', 'Hesiod', 'Theogony', { where: 'on Typhoeus, ll. 820ff.', translator: 'Hugh G. Evelyn-White', year: 1914 }),
    Q('"Behold the beast with the pointed tail, who crosses mountains and shatters walls and weapons."', 'Dante', 'Inferno', { where: 'XVII.1–2', translator: 'ours', original: '«Ecco la fiera con la coda aguzza, / che passa i monti e rompe i muri e l\'armi!»', lang: 'it' }),
  ],
  vampire_spawn: [
    Q('I live in your warm life, and you shall die—die, sweetly die—into mine.', 'J. Sheridan Le Fanu', 'Carmilla', { where: 'ch. IV' }),
    Q("the dead grey eye, which, fixing upon the object's face, did not seem to penetrate … but fell upon the cheek with a leaden ray", 'John Polidori', 'The Vampyre', { year: 1819 }),
    Q('By night they fly and seek boys with no nurse at hand, and defile the bodies they snatch from cradles; they are said to tear the milk-fed flesh with their beaks, and their throats are full of drunk blood.', 'Ovid', 'Fasti', { where: 'VI.135–138', translator: 'ours', original: 'nocte volant puerosque petunt nutricis egentes, / et vitiant cunis corpora rapta suis; / carpere dicuntur lactentia viscera rostris, / et plenum poto sanguine guttur habent.', lang: 'la' }),
  ],
  vampire: [
    Q('Listen to them—the children of the night. What music they make!', 'Bram Stoker', 'Dracula', { where: 'ch. II' }),
    Q('Welcome to my house! Enter freely and of your own will!', 'Bram Stoker', 'Dracula', { where: 'ch. II' }),
    Q('Their throats are full of drunk blood.', 'Ovid', 'Fasti', { where: 'VI.138', translator: 'ours', original: 'et plenum poto sanguine guttur habent', lang: 'la' }),
  ],
  stone_golem: [
    Q("Sat gray-hair'd Saturn, quiet as a stone, / Still as the silence round about his lair", 'John Keats', 'Hyperion: A Fragment', { where: 'Book I', year: 1819 }),
    Q('"Let Medusa come: we\'ll turn him to stone."', 'Dante', 'Inferno', { where: 'IX.52', translator: 'ours', original: '«Vegna Medusa: sì \'l farem di smalto»', lang: 'it' }),
  ],
  archmage: [
    Q("O, what a world of profit and delight, / Of power, of honour, of omnipotence, / Is promis'd to the studious artizan!", 'Christopher Marlowe', 'Doctor Faustus', { where: 'opening soliloquy' }),
  ],
  otyugh: [
    Q('I saw a people smothered in a filth / That out of human privies seemed to flow', 'Dante', 'Inferno', { where: 'XVIII', translator: 'Longfellow', year: 1867 }),
    Q('I saw people plunged in dung that seemed to flow from human privies.', 'Dante', 'Inferno', { where: 'XVIII.113–114', translator: 'ours', original: 'vidi gente attuffata in uno sterco / che da li uman privadi parea mosso.', lang: 'it' }),
  ],
  aboleth: [
    Q('His ancient, dreamless, uninvaded sleep / The Kraken sleepeth', 'Alfred Tennyson', 'The Kraken'),
    Q('a hidden lake unglimpsed by mortal sight, in which dwelt a huge, formless white polypous thing with luminous eyes', 'H. P. Lovecraft', 'The Call of Cthulhu', { where: '§2', year: 1928 }),
    Q('Iku-Turso, son of Äijö, lift your head from the sea, your crown from the waves!', undefined, 'Kalevala', { where: 'Rune 42', translator: 'ours', original: 'Iku-Turso, Äijön poika, / nosta päätäsi merestä, / lakkoasi lainehesta!', lang: 'fi' }),
  ],
  treant: [
    Q('Not foliage green, but of a dusky colour, / Not branches smooth, but gnarled and intertangled, / Not apple-trees were there, but thorns with poison.', 'Dante', 'Inferno', { where: 'XIII', translator: 'Longfellow', year: 1867 }),
    Q('No green leaves, but dusky ones; no smooth boughs, but gnarled and tangled; no fruit, but thorns with poison.', 'Dante', 'Inferno', { where: 'XIII.4–6', translator: 'ours', original: 'Non fronda verde, ma di color fosco; / non rami schietti, ma nodosi e \'nvolti; / non pomi v\'eran, ma stecchi con tòsco.', lang: 'it' }),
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
    Q('Himself towering, he strikes the high stars.', 'Virgil', 'Aeneid', { where: 'III.619–620', translator: 'ours', original: 'ipse arduus, altaque pulsat / sidera', lang: 'la' }),
  ],
  storm_giant: [
    Q('Blow, winds, and crack your cheeks! Rage! blow! / You cataracts and hurricanoes, spout', 'Shakespeare', 'King Lear', { where: 'III.ii' }),
    Q('I wield the flail of the lashing hail, / And whiten the green plains under, / And then again I dissolve it in rain, / And laugh as I pass in thunder.', 'Percy Bysshe Shelley', 'The Cloud', { where: 'st. 1', year: 1820 }),
    Q('Wrathful was Thor then, when he woke and missed his hammer: he shook his beard, he tossed his hair.', undefined, 'Þrymskviða', { where: 'st. 1', translator: 'ours', original: 'Vreiðr var þá Vingþórr / er hann vaknaði / ok síns hamars / of saknaði, / skegg nam at hrista, / skör nam at dýja', lang: 'non' }),
  ],
  adult_green_dragon: [
    Q('His huge long tayle wound up in hundred foldes, / Does overspred his long bras-scaly backe', 'Edmund Spenser', 'The Faerie Queene', { where: 'I.xi.11' }),
  ],
  erinyes: [
    Q('Over the victim, this song: madness, wit-wounding frenzy. The Furies\' hymn, binding the mind, lyreless, a withering for mortals.', 'Aeschylus', 'Eumenides', { where: 'll. 328–333', translator: 'ours', original: 'ἐπὶ δὲ τῷ τεθυμένῳ / τόδε μέλος, παρακοπά, / παραφορὰ φρενοδαλής, / ὕμνος ἐξ Ἐρινύων, / δέσμιος φρενῶν, ἀφόρμικτος, / αὐονὰ βροτοῖς.', lang: 'grc' }),
    Q('Drunken, drunken, and with blood … a revelling rout / Is in the rooms, which no man shall cast out, / Of sister Furies.', 'Aeschylus', 'Agamemnon', { where: 'Cassandra', translator: 'Gilbert Murray', year: 1920 }),
    Q('Women I will not call them, but Gorgons; and not even to Gorgon shapes will I liken them.', 'Aeschylus', 'Eumenides', { where: 'll. 48–49', translator: 'ours', original: 'οὔτοι γυναῖκας, ἀλλὰ Γοργόνας λέγω, / οὐδ᾽ αὖτε Γοργείοισιν εἰκάσω τύποις.', lang: 'grc' }),
  ],
  marilith: [
    Q('The one seemed woman to the waist, and fair, / But ended foul in many a scaly fold, / Voluminous and vast—a serpent armed', 'John Milton', 'Paradise Lost', { where: 'II.650–653' }),
    Q("Halfe like a serpent horribly displaide, / But th'other halfe did womans shape retaine", 'Edmund Spenser', 'The Faerie Queene', { where: 'I.i.14' }),
    Q('Half a bright-eyed, fair-cheeked nymph, half a monstrous serpent, terrible and huge, flickering, flesh-eating, under the holy earth.', 'Hesiod', 'Theogony', { where: 'll. 298–300', translator: 'ours', original: 'ἥμισυ μὲν νύμφην ἑλικώπιδα καλλιπάρῃον, / ἥμισυ δ᾽ αὖτε πέλωρον ὄφιν δεινόν τε μέγαν τε / αἰόλον ὠμηστὴν ζαθέης ὑπὸ κεύθεσι γαίης.', lang: 'grc' }),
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
    Q('Then the spirit began to spew embers and burn bright halls; the flame-glare stood grim for men. The hateful air-flier would leave nothing living.', undefined, 'Beowulf', { where: 'll. 2313–2316', translator: 'ours', original: 'Þā se gæst ongan glēdum spīwan, / beorht hofu bærnan; bryne-lēoma stōd / eldum on andan; nō þǣr āht cwices / lāð lyft-floga lǣfan wolde.', lang: 'ang' }),
    Q('A countenance of terror I bore up before all folk … and on every side did I spout out poison, so that none durst come anigh me', 'Fafnir', 'The Story of the Volsungs', { where: 'ch. XVIII', translator: 'William Morris and Eiríkr Magnússon', year: 1888 }),
    Q('Now crept the worm down to his place of watering, and the earth shook all about him, and he snorted forth venom on all the way before him', undefined, 'The Story of the Volsungs', { where: 'ch. XVIII', translator: 'William Morris and Eiríkr Magnússon', year: 1888 }),
    Q('He who seeks the barrows burning, the naked malice-dragon, flies by night wrapped in fire.', undefined, 'Beowulf', { where: 'll. 2273–2275', translator: 'ours', original: 'sē þe byrnende biorgas sēceð, / nacod nīð-draca, nihtes flēogeð / fȳre befangen', lang: 'ang' }),
    Q('There comes the dark dragon flying, the gleaming serpent, up from Niðafjöll; he bears corpses in his wings, flies over the plain, Níðhöggr.', undefined, 'Völuspá', { where: 'st. 66', translator: 'ours', original: 'Þar kemr inn dimmi / dreki fljúgandi, / naðr fránn, neðan / frá Niðafjöllum; / berr sér í fjöðrum, / flýgr völl yfir, / Niðhöggr nái.', lang: 'non' }),
  ],
  werebear: [
    Q('Mad as dogs or wolves … strong as bears or bulls.', 'Snorri Sturluson', 'Ynglinga saga', { where: 'ch. 6', translator: 'ours', original: 'váru galnir sem hundar eða vargar … sterkir sem birnir eða griðungar', lang: 'non' }),
    Q('Still, her former understanding remains in her, even thus become a bear', 'Ovid', 'Metamorphoses', { where: 'II, Callisto', translator: 'Henry T. Riley' }),
    Q('Or in the night, imagining some fear, / How easy is a bush supposed a bear?', 'Shakespeare', "A Midsummer Night's Dream", { where: 'V.i' }),
  ],
  night_hag: [
    Q('Louhi, mistress of Pohjola, the gap-toothed crone of the North, seizes the sun and catches the moon in her hand. She hides the moon in a stone, sings the sun into a steel mountain.', undefined, 'Kalevala', { where: 'Rune 47', translator: 'ours', original: 'Louhi, Pohjolan emäntä, / Pohjan akka harvahammas, / siitä päivän kiinni saapi, / kuuhuen käsin tavoitti, / … / Kätki kuun kumottamasta / kirjarintahan kivehen, / lauloi päivän paistamasta / vuorehen teräksisehen.', lang: 'fi' }),
    Q('This is the hag, when maids lie on their backs, / That presses them', 'Shakespeare', 'Romeo and Juliet', { where: 'I.iv' }),
    Q('Methought I heard a voice cry, "Sleep no more! / Macbeth does murder sleep"', 'Shakespeare', 'Macbeth', { where: 'II.ii' }),
    Q('Louhi, mistress of Pohjola, the gap-toothed crone of the North, quickly darted out into the yard.', undefined, 'Kalevala', { where: 'Rune 7', translator: 'ours', original: 'Louhi, Pohjolan emäntä, / Pohjan akka harvahammas, / pian pistihe pihalle', lang: 'fi' }),
  ],
  adult_silver_dragon: [
    Q('The moving Moon went up the sky, / And no where did abide: / Softly she was going up, / And a star or two beside', 'Samuel Taylor Coleridge', 'The Rime of the Ancient Mariner', { where: 'Part IV' }),
    Q('As if the gleam of sun or moon lay over the high-roofed house of great-hearted Alcinous.', 'Homer', 'Odyssey', { where: 'VII.84–85', translator: 'ours', original: 'ὥς τε γὰρ ἠελίου αἴγλη πέλεν ἠὲ σελήνης / δῶμα καθ᾽ ὑψερεφὲς μεγαλήτορος Ἀλκινόοιο.', lang: 'grc' }),
  ],
  ancient_white_dragon: [
    Q('First, there is a winter called the Fimbul-winter, when snow drives from all quarters, the frosts are so severe, the winds so keen and piercing, that there is no joy in the sun.', undefined, 'The Younger Edda', { where: 'Gylfaginning §55', translator: 'R. B. Anderson', year: 1880 }),
    Q('There comes the dark dragon flying, the gleaming serpent, up from Niðafjöll; he bears corpses in his wings, flies over the plain, Níðhöggr.', undefined, 'Völuspá', { where: 'st. 66', translator: 'ours', original: 'Þar kemr inn dimmi / dreki fljúgandi, / naðr fránn, neðan / frá Niðafjöllum; / berr sér í fjöðrum, / flýgr völl yfir, / Niðhöggr nái.', lang: 'non' }),
  ],
  rakshasa: [
    Q('I am the rakshasi called Shurpanakha, taking any shape I wish; alone I roam this forest, a terror to all.', 'Valmiki', 'Ramayana', { where: '3.16.18', translator: 'ours', original: 'ahaṃ śūrpaṇakhā nāma rākṣasī kāmarūpiṇī / araṇyaṃ vicarāmīdam ekā sarvabhayaṃkarā', lang: 'sa' }),
    Q('A score of arms, ten necks, had he, / His royal gear was brave to see.', undefined, 'The Rámáyan of Válmíki', { where: 'Book III, Canto XXXII', translator: 'Ralph T. H. Griffith' }),
    Q('Táḍaká, wearing shapes at will, / Whose mighty strength, exceeding vast, / A thousand elephants, surpassed', undefined, 'The Rámáyan of Válmíki', { where: 'Book I, Canto XXVI', translator: 'Ralph T. H. Griffith' }),
  ],
  mummy_lord: [
    Q('My name is Ozymandias, king of kings: / Look on my works, ye mighty, and despair!', 'Percy Bysshe Shelley', 'Ozymandias', { year: 1818 }),
    Q('I have built a monument more lasting than bronze, higher than the kings\' pyramids, which gnawing rain and wild north wind cannot destroy.', 'Horace', 'Odes', { where: 'III.30.1–4', translator: 'ours', original: 'Exegi monumentum aere perennius / regalique situ pyramidum altius, / quod non imber edax, non aquilo impotens / possit diruere', lang: 'la' }),
  ],
  iron_golem: [
    Q('Bronze and unbreakable, all but one bloody vein at the ankle; a thin skin held the bounds of life and death.', 'Apollonius Rhodius', 'Argonautica', { where: 'IV.1645–1648', translator: 'ours', original: 'ἀλλ᾽ ἤτοι τὸ μὲν ἄλλο δέμας καὶ γυῖα τέτυκτο / χάλκεος ἠδ᾽ ἄρρηκτος: ὑπαὶ δέ οἱ ἔσκε τένοντος / σύριγξ αἱματόεσσα κατὰ σφυρόν: αὐτὰρ ὅ τ᾽ ἦγχε / λεπτὸς ὑμὴν ζωῆς ἔχε πείρατα καὶ θανάτοιο.', lang: 'grc' }),
    Q('the son of Cronos gave him to Europa to be the warder of Crete and to stride round the island thrice a day with his feet of bronze', 'Apollonius Rhodius', 'Argonautica', { where: 'IV, Talos', translator: 'R. C. Seaton', year: 1912 }),
    Q('So Talos, for all his frame of bronze, yielded the victory', 'Apollonius Rhodius', 'Argonautica', { where: 'IV, Talos', translator: 'R. C. Seaton', year: 1912 }),
    Q('But bronze Talos, tearing rocks from the sturdy cliff, kept them from fastening their cables to the land.', 'Apollonius Rhodius', 'Argonautica', { where: 'IV.1638–1639', translator: 'ours', original: 'τοὺς δὲ Τάλως χάλκειος, ἀπὸ στιβαροῦ σκοπέλοιο / ῥηγνύμενος πέτρας, εἶργε χθονὶ πείσματ᾽ ἀνάψαι', lang: 'grc' }),
  ],
  pit_fiend: [
    Q('Better to reign in Hell than serve in Heaven.', 'John Milton', 'Paradise Lost', { where: 'I.263' }),
    Q('All hope abandon, ye who enter in!', 'Dante', 'Inferno', { where: 'III', translator: 'Longfellow' }),
    Q('Why, this is hell, nor am I out of it', 'Christopher Marlowe', 'Doctor Faustus'),
    Q('The emperor of the sorrowful kingdom rose from the ice, out to mid-chest.', 'Dante', 'Inferno', { where: 'XXXIV.28–29', translator: 'ours', original: 'Lo \'mperador del doloroso regno / da mezzo \'l petto uscia fuor de la ghiaccia', lang: 'it' }),
  ],
  lich: [
    Q('That is not dead which can eternal lie, / And with strange eons even death may die.', 'H. P. Lovecraft', 'The Call of Cthulhu', { where: '§2, quoting the Necronomicon', year: 1928 }),
    Q('I shall not wholly die; a great part of me will escape the goddess of funerals.', 'Horace', 'Odes', { where: 'III.30.6–7', translator: 'ours', original: 'non omnis moriar multaque pars mei / vitabit Libitinam', lang: 'la' }),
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
  const base = q.author ? `${q.author}, ${q.work}` : q.work;
  return q.translator === 'ours' ? `${base} (trans. ours)` : base;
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
