/**
 * Training names for the boss name generator (src/rules/bossNames.ts). Every name here is invented for this game from a syllable
 * inventory of its own: no real person, no book, game or film. A family's sound comes from which sounds its names use, not from one
 * real language. The generator never returns a name from these lists (or one a letter away from them).
 */
const words = (s: string): string[] => s.split(/\s+/).filter((w) => w.length > 0);

/** Harsh stops, short, clipped endings: k, g, t, z, r, sk. */
export const GOBLINOID = words(`
Grisk Zukk Vrak Tegg Brikk Gizzik Nokt Skarg Drukk Zekk Kritt Gobbek Rakkit Zagg Vurk Tikk Bragg Snurk Grub Krazz Dregg
Ukkit Zorrk Brokk Gazzik Nibbit Skriv Throgg Rukk Klikk Vazz Gurrk Zitt Mogrik Krakk Dribb Skrag Tuzzik Brug Gnakk Rizzt
Zigrak Krogg Ukk Vekk Spitz Grizzt Bogrut Narkk Skeg Tizzak Drogga Krik Vozz Murk Gutt Skaz Brizk Zukkra Nargit Rekk Dogg
Grakka Hukk Skizz Tregk Zurg Bakk Krugg Vitz Gresk Nuzzik Drak Zogg Kragga Izzik Brekk Skurr Gnuzz Ragg Tukk Vrizz
Zakkit Grunk Bizzk Krekk Ottik Skorg Zagrut Dukk Kizzak Vrogg Grett Nukk Brazz Skit Gorrk Zink Trikk Vugg Kazzik Dregga
Skarrik Grubb Zekkit Brogk Nitt Kruzz Zarg Gikk Throk Vrukk Skaggit Dozz Rikkit Gurz Kritzik Zubb Brakka Snigg Gorb Tazzik
Vrekk Zuk Krunt Bozzik Grakk Nekkit Drizz Skoff Ruzzik Gragg Tikkit Zrak Brukk Kegg Vozzik Gnorr Skubb Trazz Zugga Ikkrit
Grotz Nakkit Drusk Bezzik Krokk Vigg Tarrk Skizzik Gurrg Zekra Brott Krazzik Vukk Dagg Skruk Zotti Grekk Ratz Bizzik Kuzz
Ghazk Nurrk Skeld Zibbik Trugg Vakk Grozz Kitt Dronk Zazzit Brikka Skurk Gedd Rukkit Zagga Knurk Vrazz Gukk Tizz Brogga
Skrukk Zeggit Draz Kobb Grunt Nizzik Vrakk Gorrik Zukka Trekk Skabb Rozz Gnikk Bukk Zigg Krott Dizzak Skarr Ukkra Grozzik
`);

/** Heavy, doubled consonants, open and long: o, a, u, -mm, -ll, -dd, -nn. */
export const GIANT = words(`
Brommod Hoggar Thudd Gorrum Dunmarr Bolldrun Rumbold Haggamm Torrund Mollgar Gruddam Hardonn Brannok Vollthur Dormund Kallum
Thornagg Grumbal Hollmar Bardok Toddrun Mogglar Dunnak Garrumm Holdrim Boldar Thunnor Rolgarr Harrum Gollmok Drummal Barrog
Hundrall Mollok Throdd Gorbann Dallund Brummak Orrumm Hogmar Tollgard Grannum Dunnor Boldrum Marrok Hargull Thollum Bromm
Gormund Dollrak Hulgarr Rummok Ballund Thorrum Nollgar Grommar Haldunn Brogall Dormak Hollund Gunnar Brannoll Thudmar Mollun
Gallum Dorrock Hammund Bolgrum Thrumm Orlund Grannock Rolldun Barrund Hodrum Tumbarr Gollun Dunmok Harrock Brolldar Thorgull
Mundrak Hollgrim Garrund Bouldun Drommal Hargun Tollum Brundal Gorrock Hollmund Thannor Rumgall Baldrock Orrund Dollmar Gruntar
Holgarr Bommund Thurrod Marrund Gollock Dunbrall Hurrmok Bolldar Tarnock Grumdal Horrund Dalbrok Thunmar Gormall Rollund
Bunnok Hargrom Molldrum Dorrun Gulldar Thollmok Branndun Haldrom Orrock Bardull Tomgarr Grundoll Hollok Dumbarr Morrgull
Thrandoll Bolmund Garrock Hundoll Rudgarr Dolmok Thorrock Marlund Gannock Hollbrun Drundal Burrmok Holmund Gorrdun Thalgrum
Bondrak Rummund Harlgull Dunnoll Bollmar Gromund Tarrgoll Hunnor Brodmund Orgull Mollrund Thundak Grannor Dorgall Humbrok
`);

/** Wet, whispery, soft: s, sh, w, l, v, trailing -a, -ith, -weth, -wen. */
export const HAG = words(`
Wishmara Sallowen Veshweth Lissabel Maudrin Nimmelwen Hesselith Ashwyn Sulleth Wevrina Moswen Shellamae Vissel Drewsilla
Nessawen Ullaweth Siveth Marrowen Hushmoth Lilleth Gawwen Wesselin Osmerra Sleevith Mirewen Thessaly Wollawyn Ishmera
Fenwisha Dulsabeth Yarrowen Selmaweth Vollith Nuvessa Hasseline Wimmerra Slowen Osseveth Lymmawen Ushbeth Mawthera
Sishwen Wellmara Greveth Alloweth Pessawyn Ewlissa Soweth Murrimoth Shessaly Vevvawen Ollisha Whisselin Nymmeth Dessawyn
Haweth Lummaris Sewelith Gishmera Eswyn Tallowen Vesperith Mowwen Shillawyn Wrenneth Sablowen Ismaweth Dowelith Hollawen
Weshilda Nellowyn Sevrina Wyssamar Orwenna Lushmoth Maresheth Zillowen Fessaweth Gwellith Ulmaweth Shevella Sawwen Brimmeth
Elsewen Wushmara Lowessa Veshilla Ammowen Sleshwyn Hesperwen Mirrowyth Wallisha Ossiweth Yelmawen Shasseth Nuwwisha Dalmeth
Ushawen Fellowith Swisseth Marwisha Illoweth Sewwyn Thalmawen Weshmoss Hellaweth Grisselwen Oweshka Lisseweth Mumbrawen
Wennisha Sowwith Vellamoth Ashmawen Dilleweth Hussaweth Olwesha Marrisweth Shuvelle Wymmoth Sollawen Eshweth Nimmoss Vorrowen
Lethwisha Sallimoth Wowwen Hesswyn Allisweth Bremmawen Sholloweth Wetherwen Yssameth Muwwessa Selloweth Pishwen Dremmoth
`);

/** Long vowels, sibilants, soft stops, trailing -us, -eth, -is, -aar: sepulchral. */
export const UNDEAD = words(`
Mortheus Ashkaar Vesseth Sorrowis Nyxaar Caldrith Morvaas Ixeth Selvaar Umbrasis Tolvaar Esseris Draveth Vaazul Ossuvar
Maleth Sythraas Cavaris Noxeth Iscariel Mazzaris Vorsaith Aluneth Zessaar Tavrius Eldrasis Moriveth Szaraan Lethaas
Ouvrane Ghaseth Isvaar Umareth Corvasis Selaneth Draxaar Vilaith Moraunis Thazeel Asmuris Cyvaneth Ossaris Nethuul
Veluraas Ixmaar Soraveth Vaalis Murreth Eshuaar Calvaris Dusaeth Zovaneth Alvuris Tasseer Orvaneth Siluuth Moxaar
Esmarith Vhaleth Ussaris Noraveth Chasuul Elvaris Mazuneth Israaus Taveth Orsaaris Vulmeth Sanuaar Dracevis Aelmuth
Zelaris Nuvaaus Ossemar Caluveth Iszaneth Morauth Vessuul Alveneth Szuvaris Thovaar Eluneth Mavassis Ixuaris Corsaeth
Vaelmus Oszuneth Sylvaar Nerasis Uldreth Quessaar Marvuneth Ashuveth Zavaris Eluuth Tesmaar Voraneth Isleuth Cassuaris
Dovaaris Meluneth Szeruth Aldaveth Orissaar Vuzaneth Eshmaris Nuthaas Calsuneth Xaveth Maruuth Sovraneth Ilvaaris Tazuul
Esvaneth Mordeuth Aszaris Velthaar Ouneth Sarvaaus Dessuneth Nixuaar Calaveth Zumaris Ovreth Itsaaris Moraasuul Velaneth
`);

/** Animal and blunt: short stems, growls and long r, -ak, -ar, -ra, -ruk: beasts and the shapes of beasts. */
export const BEAST = words(`
Rahk Moruk Grawl Thrask Barruk Yarra Kaldrun Vorrak Hurra Venrak Garrum Tarruk Skorra Brannuk Varruk Murrak Grayk
Haruk Torrak Wrenn Barrak Kharuk Dorruk Gharra Ulmark Rorrak Velkar Sarruk Brakka Narruk Thorra Girruk Marrak Hurrak
Kalruk Dwarrak Orrak Sharra Burrak Yorrak Vexra Tarrak Moruga Granruk Kirrak Harrung Sorruk Denra Brorrak Warruk
Ghorra Marruk Dunrak Yarruk Torvak Skarruk Barra Kurrak Narra Harrak Thurak Korvak Wurruk Gannak Morrak Verruk
Hawrak Skarra Gorrak Dharuk Birrak Tamrak Yurrak Korra Hrannuk Murruk Sarrak Throra Garruk Narrak Wolrak Burruk
Skorruk Harra Dirrak Orruk Khorra Ruvrak Torrun Gwarra Vorra Harrow Kenrak Gurrak Skarrun Yarrak Thorruk
Barruga Nurrak Morra Skorrak Varra Hurruk Dorrak Kharra Grurrak Warrak Tarra Brurruk Korrun Yurra Sarra Morvak Garra
Haruga Wennuk Drarrak Burra Kurruk Norrak Ghurruk Skerrak Tharra Orra Marrun Girra Hurrun Dwurrak Vorruk Garrik Narruk
Brannak Skarrok Thurra Wirrak Karrun Dhurrak Morrun Zorrak Tarrun Tenruk Yarrun Ragra Bruk Ushra Garrow Kornak
`);

/** Dragon: broad vowels, rolling r and l, -ax, -ion, -yr, -ath, long stems: grand and old. */
export const DRAGON = words(`
Vorathyr Ildraxis Kharmion Zerathax Aurelyn Syrthalax Dravonyr Ixmerion Orvathis Valdrexa Thaelorax Ulmarion Pyrathex
Kaldoryn Sethiraxa Vyrmaleth Auraxion Dorvalyr Ilmarathe Zhaxorin Tormalyx Eskarion Draymoth Valoryx Syranthe Orlathax
Khaelyr Imbrathex Zorvalyn Aexthyr Malvorion Derathyx Ysmarith Korvalax Thyriondar Elmoryx Vaskaryn Zaldrion Orixaleth
Pyrmalyn Sarkoryx Dhaelion Iravathe Naxorith Velmarax Ostrion Kyrdalex Ashvoryn Draelmax Zephrax Umbrathyr Calvoryx
Thoraxion Elvarith Skyrmalax Iondrex Vymarith Orthalyx Kazmorin Aelvathor Dromaryx Sylthion Ravorax Ixthalyn Morvalyr
Tyrmaxis Ealdoryn Zakrathe Ormalion Vyraxth Khelmoryn Ashkarion Draxthyr Imoralyx Sorvathax Eldrimax Zymarion Valkorix
Orsalyn Thaxorin Mydrathe Kyrmalion Aurvolax Dessalyr Ixoraleth Pharmoryx Valdrion Zyrkathex Omalyxis Draevoryn Ulthraxe
Sarmalyx Eskorith Vornaleth Kharthyx Aldraxion Myrthalyx Ozmarion Tyvorax Ildrakyn Zhorvalex Surmathyn Aexorith Valmyrax
Korthalyn Imzarion Dravaleth Oxmorith Syldrakon Tharmoryx Ezkaryon Vorlathex Aurmaxis Phyrdalyn Zorimax Kelvorath Omrathyr
`);

/** Fiend: hard clusters with a clipped vowel, x, z, th, -oth, -ax, -ael, -ezzar: cruel, formal. */
export const FIEND = words(`
Malzareth Vexthorn Ozrandrax Korzeth Melmaroth Xarveth Drezzaal Molaxar Zathriel Gorveth Ashvedrax Vaznoth Nezkarel Thaxorim
Malvezzar Dorgroth Izkarael Zormaleth Belzaroth Krathazel Vorxaleth Asmorix Nazgrael Thevarox Mezzoral Dravoleth Xolmareth
Baezreth Karzoth Azgrimel Velzaroth Morgathex Zhavreth Draxomel Ulzgareth Nervaxis Balzorath Kazmoleth Thezzariel Orgrazeth
Vazkorel Malgrixa Zorbaleth Aszoreth Dreveloth Xerzamoth Karvazeth Belgroth Mazrikael Thornazar Ezmoldrax Vexoreth Zargoleth
Orzakeel Malkrazeth Dathrexa Nozgareth Bezmoril Xarkozeth Vorzmael Asgrathex Kelzoroth Ravazzeth Morzadrax Thazgoreth
Ixbaleth Dravexil Zaltharoth Mograzeth Xezzorael Karzmaleth Ulvaxoth Drazkoreth Nexmoriel Vezgrathe Asmazzoth
Gorzoleth Malxarion Zethraxel Bolzareth Krazmoriel Thoxaleth Azrekoth Vulgazeth Dremoxar Zorgathel Mazkoreth Xaldrozeth
Belvarax Kothezzar Orzgrael Vaxmoleth Nazrokeel Drathzeel Malzgorix Ezkoraleth Thazmoroth Xogrimel Vorzaketh Balxorith
Azmorgel Krevaxoth Zaldroneth Morzaleel Dezkarax Xerathoth Gazmoreth Vorthazel Malgoreth Zolvaxeth Bezkrael Axmorith
`);

/** Generic humanoid: plain mixed syllables, so a pirate, a gladiator or a wizard still sounds like a person. All invented. */
export const HUMANOID = words(`
Varnick Dolmer Tessarin Corvane Brenzo Halvish Moreth Silvane Garvo Pellick Dunsel Orvick Wexlin Marvel Caldrin Hespar
Ravick Tormel Brisko Vandrel Keldor Ormand Jessim Talvrick Cobrin Yarvet Fenlock Harlin Durrel Selvick Rimmet Basko
Cormel Telgar Nolven Brannic Aldrev Perrik Gaskin Vessing Lorrim Hadrel Quillan Marvok Tarrel Elvick Dornik Besker
Calvane Redmir Hobrick Sennet Wystin Garrel Lucrane Tamlen Ostrel Dravin Kelloran Merrick Halvane Pryse Yardrick Corvin
Brasko Lenvar Tolver Sarnic Wellor Jarvik Dunmerr Ferrick Gilvane Hartel Orrick Pascor Ridvan Stannic Vickrin Malvory
Eldrik Trevane Collum Bosrick Karrel Dessin Fallick Harrel Ludrik Merrov Nevrick Oswick Pellor Quennel Rorick Savrel
Umbrick Valdis Wolvane Yorrel Brannoch Cadrel Dovrin Edrick Farrel Gannick Holvane Irvel Jorrel Kestrin Lindrick Marsk
Osrek Pellin Rafvane Strandel Tobrik Ullrick Vessel Wardrik Yaxlen Zelvane Arkrel Brindle Chalvane Derrik Eskel Folvane
Hadrik Ingel Jessup Kilvane Lathrick Moncrel Nesvick Oakrel Pennick Radvane Selvrin Tunsel Venrick Wickrel Yarmel Alderic
Bellric Carvane Dunvik Embrel Fairlin Grindal Hobrel Ivrik Kendrel Lovrick Maddrik Nevrel Pargel Rushel Somrick Thorvane
`);

/** A second batch per family (same sounds, different words), so the model has more to learn from. */
const MORE = {
  goblinoid: words(`
Zurrik Grakkit Bruzz Nikkra Skogg Trizzak Vokk Gunnik Krazzuk Dribbit Skonk Zeggra Ruggit Tazz Brinkk Gotz Vukkit Skarz Nogg
Krizzik Zubbik Grossk Dekk Skiv Tarrg Brukkit Izzuk Gaskk Vrunk Nazzik Krubb Skrett Zokkra Dugg Rizzik Throkk Gabb Zirk Kukkit
Snagg Vorrk Bekkit Skurrit Ghuzz Tukkra Brazzik Orrk Grekkit Zogga
`),
  giant: words(`
Brandoll Hurgunn Tholmar Gorrdal Dunbolt Mogrund Halloc Bruntar Orgrum Gallomar Thundrak Rodmund Harbolt Grumlock Dollgar
Brommok Hunthal Morgunn Tollbrak Dumgarr Haldoc Grollun Bardrum Thollgar Ommund Hargoll Brunmok Dorbal Gummarr Throllum
Orbrund Mallgor Hundrum Bollock Dargull Thumbarr Gorndal
`),
  hag: words(`
Wessamoth Lisshavel Nuweshka Maudelith Sollavesh Hishmoreth Weyellen Bessamere Ulshaweth Mirrabeth Selwishka Vammereth
Oswissa Yllowyn Shemmaloth Dawwesh Nissaleth Mowelline Pallisweth Wrisselmoth Sullaween Hevvasha Ommelwyn Teshawen
Lissoweth Wyshmere Nomelisha Dessimoth Haweshka Ullimere Sevvawyn Mishweth Allowesh Fernesha Wovvelith Eshmoreth
`),
  undead: words(`
Ozmaneth Virasuul Cassaneth Uldraaus Mevoreth Ixaluris Sozareth Nuveraas Taluneth Esmaruus Corvaneth Aszuul Vheleris
Mosuraan Dazreth Illaveth Orsuneth Szaveth Calmuuris Xelaneth Uvaraas Neszaris Vorlaneth Tasmuul Ashvaneth Quoreth
Meszuaris Elduneth Soruvaas Vaszuneth Ixaruul Domareth Chesuvaar Alzuneth Ovaraas Sethuuris Zimaaneth
`),
  beast: words(`
Gharruk Tornak Burrask Vennuk Harrask Skurra Dorrunk Wharrak Mornuk Kalrak Torrask Hurrugg Narrask Girrak Sorrunk Thurrak
Brurra Vorrak Kharruk Marrask Dunrask Yarraka Grorruk Tarruka Skorra Burrunk Haruk Wirruk Orruka Fenrask Garrunk
Nurruk Karrask Thorrun Sarrunk Wurrak Dagrask Vurruk Hoorruk
`),
  dragon: words(`
Aurmalyx Thessaryn Vyrdathe Ilxorith Kaldraxon Ozmaryx Syrakoth Dethalyn Valmorex Eskarythe Zhorimax Ildorath Kharvalyn
Ormaxion Thyrdalex Auriloth Vexmaryn Dramorith Selakyr Ixvorion Maldrathe Ulkaryx Pyrdoleth Aszarath Korimyx Valthorex
Syldarion Imarax Draskoryn Orvalyx Thazimar Ezmaryth Keldaroth Aurvalyr Nyxorath Zeldrakyn Ormalyth Valkarion Thoxmyr
`),
  fiend: words(`
Karzgrael Malthezzar Orvaxeth Zolkrath Dremazel Xarbozeth Vaskoreth Mazgroth Thorvazel Nezmoldrax Balgrazeth Korzmael
Ezvokar Draxzoleth Vulmazeth Azkorrax Thezmoreth Gorvaxil Maldrozeth Xezmaroth Bezgorax Krozaleth Ulmazgrael Dorvaxeth
Zelmokar Thazgrixa Orkazeth Vexmoroth Malzkarel Draxzael
`),
  humanoid: words(`
Corbane Tevrick Haldrin Marwick Selvane Dornel Pelrick Gannel Wystrel Brayne Tolbrin Kesrik Hadvane Ormrel Lanvick Dessrik
Varrel Quenrick Yelvane Brasel Cornick Meldrik Tarvane Ostrik Perlane Fennick Raldrik Gostrel Hulvane Jarnick Mervane
Nolrick Sabrel Tennick Ulvrick Wenrick Karvane Dovrick Elmrik Barnick
`),
};

export const CORPORA = {
  goblinoid: [...GOBLINOID, ...MORE.goblinoid],
  giant: [...GIANT, ...MORE.giant],
  hag: [...HAG, ...MORE.hag],
  undead: [...UNDEAD, ...MORE.undead],
  beast: [...BEAST, ...MORE.beast],
  dragon: [...DRAGON, ...MORE.dragon],
  fiend: [...FIEND, ...MORE.fiend],
  humanoid: [...HUMANOID, ...MORE.humanoid],
} as const;
