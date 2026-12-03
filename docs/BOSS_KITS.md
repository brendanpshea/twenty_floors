# Boss kits

HOUSE RULE (original). A floor's boss keeps its stat block and rolls ONE kit from a shared table, seeded from the floor seed (so it is the same on a
resume, a retry and in the balance harness). The kit is a few extra tricks. One consumable found on the same floor (its "bane") counters it.
Code: `src/rules/bossKits.ts` (data, helpers, `KIT_TUNING`), hooks in `src/rules/ai.ts` (`kitCast`), `src/rules/combat.ts` (`whenBloodied`,
`relentlessRage`, `sneakAlways`), `src/rules/encounters.ts` (`floorBossKit`), `src/gen/caches.ts` (bane placement), `src/game/barks.ts` (companion nudge),
`src/rules/sim.ts` (bot). Measurement: `src/balance/bossKits.test.ts`; unit tests `src/rules/bossKits.test.ts`.

A boss that is not eligible for any kit (golems, dragons, the lair, fiends, storm and cloud giants...) has none, but it still gets a **creature bane** (below). Only floors 3 and deeper roll kits, and an eligible boss rolls one on **70% of floors** (`KIT_TUNING.chance` 0.7; the rest keep the plain boss, so kitted floors stand out). Kitted bosses have at least `12 x floor + 36` hit points and a flat damage bonus on low floors (`KIT_TUNING.hpFloor`, `dmgBonus`): a floor 3 boss of 22 hit points died before any trick matters. A kit may multiply the hit points by at most **1.5** (`KIT_TUNING.hpCap`): the difficulty is the trick and the bane, not a pile of hit points (the first pass used up to 2.4 and produced 40-round fights that timed out).

## The kits

| Kit | What the boss gets | When | Bane (any one; the first is strongest) |
|---|---|---|---|
| Berserker | Rage: resists bludgeoning, piercing and slashing, extra damage. Frenzy (bonus attack). Relentless Rage (drops to 1 HP once, Con save). | Turn one | Potion of Stoneskin, Potion of Invulnerability |
| Assassin | Sneak Attack every turn (no advantage needed, but disadvantage stops it) and Uncanny Dodge. | Turn one | Potion of Blur, Mirror Image, Greater Invisibility |
| Grappler | Seize: bonus-action grapple (Strength save) that also restrains, so the held hero is hit with advantage. | Turn one | Potion of Freedom of Movement, Oil of Slipperiness, Potion of Giant Strength (hill) |
| Pack alpha | Pack Tactics, and a Chilling Howl (Wisdom save or frightened) that recharges on 5-6. | Bloodied | Potion of Heroism (now also stops fear) |
| Warlord | Action Surge, Second Wind and Indomitable. | Bloodied | Potion of Speed |
| Dark priest | Hold Person (paralyzes a humanoid), recharges on 5-6. | First turn, then recharge | Potion of Freedom of Movement, Oil of Slipperiness |
| Spirit guardian | Spirit Guardians (SRD ring, radiant, concentration) cast at a higher slot (`castLevel`), so the ring is a real threat. | Turn one | Potion of Speed (burst the boss down: a hit can break its concentration and the ring ends), Potion of Resistance (Radiant) |
| Hexer | Fear (SRD: a cone aimed at the party, Wisdom save or frightened, recharge 5-6), then Bane on the party and two Curse Bolts. | Turn one | Potion of Heroism (immune to fear), Potion of Protection from Evil and Good (fiend, fey, undead bosses only), Potion of Bless (cancels Bane only) |
| Monk master | Stunning Strike (3 a fight, Constitution save or stunned), Flurry of Blows (bonus attack), Deflect Missiles, Light Feet. | Turn one | Potion of Blur, Mirror Image, Heroism |
| Reckless brute | Reckless Attack (advantage to hit while at half hit points or more, and advantage against it), Relentless, extra weapon damage. | Turn one | Potion of Blur (cancels the advantage), Potion of Stoneskin |
| Duelist | Cutting Words (reaction, 4 a fight: spoils an attack roll), Menacing Attack (Wisdom save or frightened), Commander's Strike. | Turn one | Potion of Speed, Potion of Heroism |
| Warded foe | Dread Presence (once: Wisdom save or frightened) and Charm (Wisdom save or charmed, recharge 5-6). | Turn one | Potion of Protection from Evil and Good (fiend, fey, undead bosses only), Potion of Heroism (fear only) |
| Summoner | Summon Aid (monster feature `features.summonAid`, added by `addFeatures` in `src/rules/monster.ts`): at turn one it calls ONE spirit ally of its own kind, held by its concentration (a hit that breaks it sends the spirit away), and a second call once the first is gone (`summonCalls` 2). The spirit follows the boss: undead call a Grave Spirit, hags and spellcasters a Glimmer Spirit (fey), fiends a Cinder Spirit, goblinoids, beasts and bruisers a Wild Spirit. The spirit level is the engine's own depth cap (half the floor depth, `docs/SUMMONS.md`). | Turn one | Potion of Speed, Elemental Gem (Earth), Figurine of Wondrous Power (Onyx Dog) |

Eligibility (boss id, weight) is in `BOSS_KITS[].eligible`. **Owner rule:** humanoid bosses (goblin boss, gladiator, pirate captain, bandit/tough boss, mage, archmage) may roll a wide range of kits (people train in different ways); non-humanoid, monstrous bosses get only the 2-4 kits that fit what they already are. `bugbear_stalker` is listed (assassin, grappler, brute, berserker, pack alpha, warlord, summoner) for when it is placed as a boss; the always-on bugbear summon (`SUMMON_AID.enabled`) stays OFF, summoning comes only through the Summoner roll.

| Boss | Kits (weight) |
|---|---|
| goblin boss | pack alpha 3, assassin 2, berserker 2, duelist 2, warlord 2, summoner 2, dark priest 1, spirit guardian 1, hexer 1, brute 1, monk 1 |
| gladiator | duelist 3, warlord 3, monk 2, assassin 1, berserker 1, brute 1, grappler 1 |
| pirate captain | duelist 3, warlord 3, assassin 2, berserker 1, brute 1 |
| tough boss (bandit chief) | berserker 3, warlord 3, assassin 2, brute 2, duelist 2, monk 2, grappler 1, pack alpha 1, summoner 1 |
| mage / archmage | hexer 3, summoner 3, dark priest 2, spirit guardian 1, warlord 1 (mage also assassin 1) |
| ogre, hill giant | berserker 3, brute 3, grappler 2 |
| stone giant | brute 2, grappler 2, berserker 1 |
| werebear | berserker 3, pack alpha 3, brute 1 |
| ghoul | pack alpha 3, dark priest 2, summoner 2 (grave), spirit guardian 1 (an undead priest) |
| green hag, night hag | hexer 3, dark priest 2, spirit guardian 2, warded 2, summoner 2 (glimmer) |
| vampire spawn | warded 3, assassin 2, summoner 1 (grave) |
| oni | warded 3, hexer 2, spirit guardian 2 |
| rakshasa | warded 3, hexer 3, summoner 1 (cinder) |
| otyugh, shambling mound, chuul, treant | grappler |
| cloaker | assassin |

Removed as misfits: Monk on the werebear, Pack alpha on the hill giant, Warded foe on the ghoul, Grappler on the werebear, Dark priest on the oni and vampire spawn.
`banesFor(kit, bossId)` drops Protection from Evil and Good for a boss of another type (a human, a giant): a bane is never a potion that does nothing. Example: an ogre can roll Berserker or Grappler; a goblin boss any of six.

## Creature banes (bosses with no kit)

A boss with no kit of its own keeps its stat block as it is, but a bane is still hidden on its floor (same cache, same note, same intro card line "You have: ...", same companion nudge, same bot) and chosen from the boss's own signature threat. Code: `CREATURE_BANES` / `creatureKit(defId)` in `src/rules/bossKits.ts` (a passive `BossKit`, `passive: true`, id `foe:<defId>`; nothing about the fight changes, the cache and the intro read it), `bossKitFor` (kit, else creature bane), `floorBossKit` in `src/rules/encounters.ts` (the lair dragon uses its colour's adult).

| Boss | Bane |
|---|---|
| adult red dragon (lair) | Potion of Resistance (Fire) |
| adult blue / green / black / white / silver dragon | Resistance (Lightning / Poison / Acid / Cold / Cold) |
| iron golem (poison breath), remorhaz, balor, ochre jelly, storm giant | Resistance (Poison / Fire / Fire, then Protection / Acid / Lightning) |
| aboleth | Protection from Evil and Good, Heroism |
| erinyes | Freedom of Movement, Protection from Evil and Good |
| marilith, stone golem | Speed, Stoneskin |
| clay golem, shield guardian, cloud giant | Stoneskin, Speed |

Measured (whole floor, first-try clears, 100 runs per cell, expert hero + Blink Dog, bane not placed vs placed): floor 10 92 to 93, 11 83 to 84, 12 89 to 89, 14 81 to 83, 16 89 to 89, 17 68 to 71, 18 84 to 86, 19 97 to 99, **floor 20 (lair dragon) 51 to 58**. The bane helps by a few points at most: these floors are won most of the time already, and the lair dragon is mostly beaten by its war bands before it. Noise is about 5 points.

## Banes on the floor

`placeCaches` (`src/gen/caches.ts`) turns one searchable cache into the bane cache: never in the boss room or the entrance, the one farthest from the boss
room, plain to see (DC 8), never rigged. The bane item (one of the kit's, rolled from the seed) is always found, with a note: "A note is tied to it: <hint>".
Stored as `CachePlacement.bane`, so it is deterministic per seed and needs no save change. The balance floor sim carries the item into the boss fight.

## Companion nudge

When the fight opens (and again when the kit's trick comes in at Bloodied) the companion says "Drink the <item>! <what it does>." through the bark system
(`bossBane`, `bossDanger`; both "core" kinds, so they respect Chatter off and Fewer). With no bane in the pack it names the danger at the start. Nothing is said when the bane is already working.
Every companion now says the bane line in its own words. (Formerly the Blink Dog and the Pseudodragon showed a short narrated line in italics instead of "!":)
"*Riddle nudges your Potion of Speed.*" and "*Riddle growls. It stops the howl...*" (the danger line). A line in stars that contains spaces is drawn in italics
without the stars (`src/render/floatText.ts`). Chosen over the hero speaking because the bubble stays on the animal the hint comes from; the line stays under 60 characters.

## Bot

`heroUpkeep` (`src/rules/sim.ts`) drinks the kit's bane first in the boss fight's first two rounds (a bonus action, once), before any other timed potion. Note: a spare Potion of Freedom of Movement is also used on the first web the bot meets (`threatUse`), which is why the harness hands over the bane only at the boss room. The
threat-potion logic (Freedom, Warding, Dust) still runs first and its potions are never double-drunk (`_used_` guard).

## Tuning knobs

All in `KIT_TUNING` (`src/rules/bossKits.ts`). Every per-kit table takes keys `kit`, `kit@bossId` (one boss) and `kit@lo-hi` / `kit@bossId@lo-hi` (a depth band); the most specific match wins (`tuned()`).
`kitHp` (capped by `hpCap` 1.5), `kitDc` and `kitDcPerDepth` (extra save DC, flat and per floor of depth), `castLevel` (extra slot levels for the kit's damaging spells; Spirit Guardians has no upcast rule of its own, so each level adds one die), `kitDmg` (flat weapon damage on top of `dmgBonus`), `summonLevel`, `summonTrigger`, `summonCalls`, `chance`.
Per-boss overrides now in the code: grappler on the chuul (hp 1, DC -2), on the otyugh (hp 0.8, DC -3) and the shambling mound (hp 0.9, DC -2); berserker on the ogre (damage -3 on floor 3, +6 from floor 4) and the hill giant (-4); assassin on the goblin boss (-2) and the vampire spawn (+8); brute on the ogre (+8); pack alpha on the ghoul and the werebear (DC +6, damage +6) and the goblin boss (DC +1, no extra damage), DC +3 elsewhere; warlord on the pirate captain (-2) and floors 7-9 (+8 damage); dark priest on the night hag (DC -2); hexer on the mage (DC +4); monk on the goblin boss (DC -2, damage -2) and floors 7-9 (DC +5, damage +4); duelist on floor 9 (DC +6, damage +6); warded on the vampire spawn and night hag (DC +6, damage +6), DC +3 elsewhere; spirit guardian (DC -3, slot +3, the green hag +1); summoner (damage +3, the ghoul +6).
The measurement tests read `BOSSKIT_KITDC`, `BOSSKIT_CASTLEVEL`, `BOSSKIT_KITHP`, `BOSSKIT_KITDMG` (JSON), `BOSSKIT_TUNE` (JSON merged into `KIT_TUNING`) and `BOSSKIT_BANE` (index into the kit's bane list).

## Measurements

**How long a run takes:** the whole-floor sweep (`src/balance/kitFloors.test.ts`, `KITFLOORS=1`, knobs in its header comment) runs 100 floors a cell at about 0.07 s a floor (floors 3-9, kits off and on: about 100 s). The boss-room table (`BOSSKITS=1`, 40 fights a cell) is split in four processes (`BOSSKIT_ONLY=...`): all 13 kits in about 2.5 minutes. One main pass and one short check were enough.

**Harness bug found on the way (important):** the whole-floor harness (`src/balance/floor.ts`) never made the bane work. (1) Its floor cache was keyed on seed and depth only, so the first run mode (kits off) fixed the plan with no bane cache for every later mode; (2) the bane was never in a quick slot, and a potion is a fight action only from a quick slot; (3) the bot drank or threw the bane in the first room it could (a web, a boss-role monster). Every earlier whole-floor number with kits ("floor 6: 30% to 15%") was a floor with the kit and no bane. The cache key now includes the kit mode and chance, and the harness hands the bane over and slots it on reaching the boss room (the cache is off the way to the boss). The bot itself is unchanged; a real player picks the item up in its cache and slots it after the companion's nudge.

Boss room only, from a fresh, rested standard bot hero (kit `a`, gear schedule) with a Blink Dog, same seeds in every column, 40 fights per cell (about plus or minus 8 points of noise). "No kit" is the old boss. "With bane" has the first bane in the pack. Floors listed are the home floors of the eligible boss (`KIT_FLOORS` in `src/balance/bossKits.test.ts`).

| Kit | Floor | Boss fights | No kit | Kit, no bane | Kit, with bane | Bane gain |
|---|---|---|---|---|---|---|
| berserker | depths 4 | 40 | 100% | 68% | 95% | +27 pts |
| berserker | forest 7 | 40 | 98% | 50% | 85% | +35 pts |
| berserker | peaks 7 | 40 | 95% | 35% | 75% | +40 pts |
| assassin | warrens 3 | 40 | 100% | 42% | 70% | +27 pts |
| assassin | crypt 5 | 40 | 100% | 88% | 100% | +12 pts |
| assassin | depths 8 | 40 | 95% | 78% | 98% | +20 pts |
| grappler | depths 4 | 40 | 100% | 85% | 100% | +15 pts |
| grappler | fungal 4 | 40 | 65% | 15% | 72% | +57 pts |
| grappler | sewers 6 | 40 | 92% | 82% | 100% | +18 pts |
| packalpha | crypt 3 | 40 | 100% | 78% | 92% | +15 pts |
| packalpha | warrens 3 | 40 | 100% | 78% | 100% | +22 pts |
| packalpha | forest 7 | 40 | 98% | 78% | 92% | +15 pts |
| warlord | hold 6 | 40 | 95% | 57% | 90% | +33 pts |
| warlord | hold 7 | 40 | 98% | 72% | 98% | +25 pts |
| warlord | hold 9 | 40 | 100% | 88% | 95% | +7 pts |
| darkpriest | crypt 3 | 40 | 100% | 68% | 98% | +30 pts |
| darkpriest | marsh 5 | 40 | 90% | 52% | 92% | +40 pts |
| darkpriest | library 8 | 40 | 95% | 38% | 92% | +55 pts |
| spiritguard | forest 4 | 40 | 72% | 15% | 85% | +70 pts |
| spiritguard | marsh 5 | 40 | 90% | 82% | 92% | +10 pts |
| spiritguard | hold 8 | 40 | 80% | 22% | 70% | +48 pts |
| hexer | forest 4 | 40 | 72% | 57% | 95% | +38 pts |
| hexer | hold 8 | 40 | 80% | 38% | 92% | +55 pts |
| hexer | library 8 | 40 | 95% | 92% | 100% | +7 pts |
| monk | warrens 3 | 40 | 100% | 42% | 82% | +40 pts |
| monk | hold 7 | 40 | 98% | 62% | 88% | +25 pts |
| monk | hold 9 | 40 | 100% | 72% | 92% | +20 pts |
| brute | depths 4 | 40 | 100% | 98% | 95% | -3 pts |
| brute | depths 6 | 40 | 100% | 98% | 100% | +3 pts |
| brute | peaks 7 | 40 | 95% | 45% | 78% | +32 pts |
| duelist | warrens 3 | 40 | 100% | 52% | 95% | +42 pts |
| duelist | hold 6 | 40 | 95% | 50% | 92% | +43 pts |
| duelist | hold 9 | 40 | 100% | 78% | 95% | +17 pts |
| warded | crypt 5 | 40 | 100% | 100% | 100% | +0 pts |
| warded | marsh 5 | 40 | 90% | 90% | 100% | +10 pts |
| warded | hold 8 | 40 | 80% | 35% | 85% | +50 pts |
| summoner | crypt 3 | 40 | 100% | 98% | 100% | +3 pts |
| summoner | forest 4 | 40 | 72% | 52% | 95% | +42 pts |
| summoner | library 8 | 40 | 95% | 90% | 98% | +7 pts |

| Kit | Mean no kit | Mean no bane | Mean with bane | Mean gain |
|---|---|---|---|---|
| berserker | 98% | 51% | 85% | +34 pts |
| assassin | 98% | 69% | 89% | +20 pts |
| grappler | 86% | 61% | 91% | +30 pts |
| packalpha | 99% | 78% | 95% | +18 pts |
| warlord | 98% | 72% | 94% | +22 pts |
| darkpriest | 95% | 52% | 94% | +42 pts |
| spiritguard | 81% | 40% | 82% | +43 pts |
| hexer | 82% | 62% | 96% | +33 pts |
| monk | 99% | 59% | 88% | +28 pts |
| brute | 98% | 80% | 91% | +11 pts |
| duelist | 98% | 60% | 94% | +34 pts |
| warded | 90% | 75% | 95% | +20 pts |
| summoner | 89% | 80% | 98% | +18 pts |

Target: kit without bane roughly 40-60%, bane at least +25 points. Read honestly:

- Met on average (no bane 40-62, gain 28 or more): Berserker (51 / +34), Dark priest (52 / +42), Duelist (60 / +34), Monk master (59 / +28), Hexer (62 / +33, but its mage cell is 92% and +7), Spirit guardian (40 / +42, with Potion of Speed as the bane), Grappler (61 / +30).
- Short on the bane gain or soft without it: Assassin (69 / +20; the floor 5 vampire spawn 88 / +12), Warlord (72 / +22; floors 7 and 9 are 72 and 88 without a bane), Pack alpha (78 / +18), Warded foe (75 / +20; the crypt 5 vampire spawn is 100% either way), Summoner (80 / +18; the floor 3 ghoul calls a level 1 spirit, 98% without a bane), Reckless brute (80 / +11: the ogre floors 4 and 6 are 98%, only the floor 7 giant bites at 45 / +32).
- Why they miss: the owner cap of 1.5 on hit points. An ogre or a vampire spawn at floors 4 to 6 against the fresh level 5 hero dies in three rounds, whatever it deals (the ogre brute at +12 damage a hit was still 93%), and the mage, a glass cannon, is dead before its trick matters (Fear as a cone, DC +4 to +9 and a slot +8 did not move it off 93%). A stronger trick, not more hit points, would be needed there (a second Reckless Attack round, an area Dread Presence at range, a bigger summon); left as it is.
- Spirit guardian: Resistance (Radiant) alone halves only the ring (gain 0 to +13 in two passes). Potion of Speed (the SRD potion, an extra action each turn: the hero reaches the boss, hits it, and a hit that breaks concentration ends the ring) gives +35 to +70 and is now the first bane (Resistance stays as the second). Cells above: forest 4 15 to 85, hold 8 22 to 70, marsh 5 82 to 92.

## Whole-floor first-try clears, before and after

Expert hero + Blink Dog, kit a, tuned room budgets (`ENCOUNTER_TUNING.depthScale`), harness fixed (bane works). Kits off = the pre-kit target. Floors 3-9 are the default themes (3 depths: ogre, 4 sewers: green hag, 5 sewers: otyugh, 6 and 7 fungal: shambling mound and otyugh, 8 hold: oni, 9 hold). At chance 0.7, seeds 4000+depth, 80 runs a cell:

| Floor | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 14 | 16 | 17 | 18 | 19 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| kits off (target) | 78 | 60 | 53 | 54 | 71 | 56 | 51 | 91 | 83 | 91 | 79 | 89 | 66 | 83 | 100 |
| kits on, chance 0.7 | 74 | 58 | 48 | 56 | 73 | 58 | 48 | 93 | 83 | 91 | 80 | 89 | 69 | 85 | 100 |

At chance 1.0 (every eligible boss kitted), 100 runs: 70, 58, 50, 56, 72, 61, 49 on floors 3-9 against 80, 56, 55, 54, 72, 61, 54 off: within about 10 points of the target everywhere, 2 to 3 points under on average. A second seed set at chance 0.7 (seeds 8000+, 100 runs): 76, 50, 49, 65, 59, 59, 51 against 84, 51, 54, 68, 57, 59, 58. So the floors could carry chance 1.0, but the owner chose 0.7 (kitted floors stand out), and 0.7 is the setting.
Before the re-tune (first pass, harness bane fixed, old eligibility, hit points up to 2.4, chance 0.7): floor 3 53, 4 42, 5 25, 6 27, 7 40, 8 33, 9 40 (floors 5 to 8 lost 20 to 25 points; the 2.4x hit points, which timed out fights, were most of it). The balance test (`balance.test.ts`, floors 6, 12, 20 at a budget multiplier of 1, 20 runs): floor 6 is 30% off and 35% on, so its bound is back at 0.2.

## Names and the boss intro card

HOUSE RULE (original). Every floor boss has a made-up name and an epithet, the same on every rebuild of the floor (`src/rules/bossNames.ts`, pure and seeded).
The name comes from a character-level Markov model (order 3, backing off to 2 and 1) trained per creature family (goblinoid, giant, hag, undead, beast, dragon, fiend, humanoid; `familyOf`, `FAMILY_BY_ID` / `FAMILY_BY_TYPE`) on the invented lists in `src/rules/bossNameCorpora.ts`; candidates are 4 to 10 letters, pronounceable, not a training name or one letter off one, with no rude or real-word substrings. `docs/BOSS_NAMES_SAMPLE.md` is thirty generated names per family, for review. The alert line and the log read "Krizzakk the Red-Handed" and the short name after that.
When a boss fight opens the game shows a **boss intro card** (`src/game/bossIntro.ts` builds `BossIntroInfo`, `src/ui/bossIntro.ts` draws it, `combatController.ts` times it): portrait, name and epithet, the creature kind in small type, one spoken line, what the hero holds against the boss's trick (the bane's name, or the floor's note when the cache was searched but the bane is not in the pack), and Fight / Talk chips. It runs 3 s (`INTRO_MS.full`), 1.2 s for a family already seen this run (`introSeenBefore`, kept in memory), and a tap, click or key skips it. Talk is a parley hook that is off for every boss. Epithets and lines: see "Intro and AI" below.

## Lich defences

The lich casts like a 5e lich (`src/data/monsters/lateBosses.ts`, `MonsterDef.features`, added by `addFeatures` in `src/rules/monster.ts`): **Shield** (reaction, 2 a fight, the engine's Shield rule), **Counterspell** (reaction, 1 a fight: a hero-side spell of level 3 or less is countered; a higher one needs d20 + Intelligence modifier against DC 10 + the spell's level) and **Misty Step** (bonus action, 2 a fight: teleport up to 30 ft; the AI uses it to leave melee for a cell with a line of sight). SRD spell slots are "uses a fight". Tests: `src/rules/casterDefences.test.ts`. The same table gives the escape features (Dimension Door, Teleport, Misty Escape) to the mage, archmage and others; see "Escapes" in docs/DESIGN.md.

## Intro and AI

- Epithet: the creature's own family epithet is the default; the kit epithet only on about 40% of kitted bosses (`KIT_EPITHET_SHARE` 0.4, `src/rules/bossNames.ts`), and the kit's spoken line on 40% (`src/game/bossIntro.ts`). The danger line still names the trick. A bane-only (creature) boss has the family epithet and line.
- AI: `kitCommand` (`src/rules/ai.ts`) uses a kit action the moment `canUse` allows it, before the role logic; every kit action is bounded (once a fight, a recharge, a Bloodied trigger, a resource pool), so a boss opens with its trick and then plays its own stat block. Reviewed, not changed. The exception is the two bonus-action blows (Frenzy, Flurry), which are meant to come every turn.

## TODO

- Assassin bane: Dust of Appearance reveals the unseen but does not stop a sneak attack; kept Blur / Mirror Image / Greater Invisibility.
- The misses above (ogre brutes, vampire spawn warded foe, mage kits, pack alpha) need a stronger trick than a number; more floors per kit; nudge text for more languages of companion.

## Gently rising curve (late bosses, floors 3-20)

**Target (owner):** first-try whole-floor clear rate, expert hero + Blink Dog, kits at chance 0.7, falling smoothly from 72% at floor 3 to 50% at floor 19 (72 - 1.4 x (floor - 3)), lair floor about 45-50%, tolerance 8 per floor. Late boss rooms (10-19) should matter: about 50-65% without a bane, a bane worth +15-25 or more.

**What was added (in order of preference):**
1. D&D-native toughness. `src/data/monsters/lateBosses.ts` (applied to the bestiary in `src/data/monsters.ts`): archmage = Call Clockwork Spirit (level 5) + Power Word Stun (DC 19) + Legendary Resistance 2; erinyes = Call Cinder Spirit (6) + LR 1; marilith = Call Cinder Spirit (7) + LR 2; balor = Call Cinder Spirit (8) + Power Word Kill (it already had LR 3); rakshasa = Call Cinder Spirit (6) + Power Word Stun. One use each a fight (`monsterSpellAction`, docs/SUMMON_SPELLS.md). The dragons (white, green, red) already had Legendary Actions and Resistance; the lair mechanism for floors 10-19 came right after ("Lair actions" below; floor 20 keeps `src/core/lair.ts`). No second phase (nothing generic and cheap exists). The stock-monster test in `summonSpells.test.ts` now lists exactly these five.
2. Kits for non-iconic late bosses (`BOSS_KITS[].eligible`): fire, cloud and storm giant (berserker, brute, grappler, warlord; storm giant also duelist), marilith (duelist, warded), erinyes (warded). Archmage and rakshasa already had kits. Banes: the kit's own, else the creature bane. New creature banes: archmage (Resistance Force, Speed), fire giant (bruiser), rakshasa (fiendish). **Dragons** now list Heroism (Frightful Presence), Speed and the breath Resistance (Resistance alone added -5 to +5 points on floors 15 and 17; Speed +32 and +23, Heroism +30 and +13); storm giant Resistance (Lightning) or Speed.
3. A generic late-boss ramp, `LATE_BOSS` / `toughenLateBoss` (`src/rules/bossKits.ts`, called in `src/rules/encounters.ts` for floors 10-19, never the lair, not in the 'off' measurement mode): hit points +10% x steps, weapon damage +1.2 x steps, save DC +0.4 x steps, attack +0.3 x steps, with `steps` a per-floor table (about 8 on floor 15; the golem floors 10-13 needed 10-17 because a golem dies fast to a rested hero). This is a raw-number lever; the D&D-native additions alone moved floors 10-19 by 0 to 3 points (bosses were already dying before they cast).
4. Floors 3-9: `KIT_TUNING.hpEase` (kitted boss hit points x 0.65 floor 4, 0.6 floor 5, 0.9 floors 6 and 8) and `ENCOUNTER_TUNING.depthScale` floors 4-9: 0.55, 0.5, 0.68, 0.95, 0.83, 0.73 (was 0.6, 0.62, 0.74, 0.9, 0.85, 0.82).

**Floor clears** (60 runs a cell, seeds 4000 + depth, kits at 0.7; one 2 minute sweep of floors 3-20):

| Floor | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| target | 72 | 71 | 69 | 67 | 66 | 64 | 63 | 62 | 60 | 59 | 58 | 57 | 55 | 53 | 52 | 50 | 50 | 47 |
| before | 72 | 60 | 47 | 57 | 78 | 53 | 45 | 93 | 85 | 92 | 97 | 83 | 87 | 90 | 75 | 83 | 100 | 57 |
| after | 72 | 68 | 67 | 68 | 65 | 67 | 52 | 70 | 58 | 77 | 70 | 57 | 57 | 55 | 50 | 52 | 55 | 57 |

Misses: floor 9 (-11, the room budget jumps in chunks), floor 10 (+8), 12 (+18, the clay golem floor) and 13 (+12), floor 20 (+10, the lair dragon is outside the late-boss ramp; its boss deaths are 26 of 60 and the room budget cannot move it). Noise is about 6 points at 60 runs.

**Boss room only** (plain boss, no kit, fresh rested hero, 40 fights, seeds 700+; the bane is the creature bane in the pack, the first one tried): library 10 shield guardian 55 to 100 with Speed; library 11 stone golem 48 to 88 (Speed); foundry 12 clay golem 58 to 90 (Stoneskin); foundry 13 stone golem 40 to 75 (Speed); ice 14 remorhaz 58 to 88 (Resistance Fire); ice 15 white dragon 58 to 90 (Speed), 88 (Heroism), 53 (Resistance Cold); ruin 16 storm giant 78 to 83 (Resistance Lightning), 88 (Speed); ruin 17 green dragon 55 to 78 (Speed), 68 (Heroism), 58 (Resistance Poison); hell 18 balor 48 to 73 (Resistance Fire); hell 19 marilith 63 to 88 (Speed). The numbers were taken before the dragon bane list was changed (the dragon rows with Speed or Heroism are the new list's values). Floor 16 (storm giant) is still soft without a bane (78).

**The necropolis floors** (2 December 2026; `KITFLOORS=1 KF_THEME=necropolis KF_CHANCE=0.7 KF_MODES=natural`, 30 to 40 runs a floor, a pass of five floors about 4 minutes): first-attempt clears
14: 63, 15: 50, 16: 50, 17: 53, 18: 53, 19: 50 (targets 57, 55, 54, 52, 51, 50). The first guess, the ruin's old budgets and escort scales, gave 30, 27, 40, 53, 40, 37: the mummy lord floors were walls (boss deaths 21 of 30) with the
necropolis's undead escorts, the lich floors 18 and 19 lost their rooms. Escort scales were cut to 0.75, 0.65 and 0.62 (floors 14 to 16), the mummy lord's ramp zeroed on 15 (`mummy_lord@15`), and the 18 and 19 budgets lowered
(14500 and 13000 then 16500 and 14800 after an over-correction to 67 and 63). The ruin's restored floors: 14 (cloud giant) 77 at its old numbers, so budget 8543 to 10200 and scale 1.84 to 2.4 (65), 16 (storm giant) 57, 18 (storm giant) 50.

**Run times:** one whole-floor sweep of floors 3-20 at 60 runs took about 2 minutes (four passes in all: baseline, first ramp, one re-tune, one confirmation); a boss-room check of ten cells at 40 fights about 45 seconds.

**Tests changed deliberately:** `balance.test.ts` measures floor 12 at its tuned depthScale (at a multiplier of 1 the clay golem floor with the ramp gave 15%, bound 0.2; the real game never plays it untuned); a second spirit of one kind in a fight is lettered ("Grave Spirit B", `combat.ts`) after the smoke test caught two spirits with one name on the initiative strip; `bossKits.test.ts` no longer requires creature-bane bosses to be kit-free; `data.test.ts` skips the spell effects of `monster_call_*` / `monster_power_word*` actions.

## Lair actions (floors 10-19)

SRD lair actions, as data, for the bosses that have them. While such a boss lives and the fight is in its boss room (the boss in the room, a hero-side
creature in it too), the lair takes **one turn a round on Initiative count 20**, losing ties: after every creature that rolled 20 or more, so
usually first in the round. It shows on the initiative strip as a small violet **Lair** chip (its tooltip names what it has announced). On its
turn it **lands what it announced on the last lair turn, then announces the next**: a different action each time (the 5e rule, never the same one
twice running), its cells **marked on the board** (the lair hazard marks of `src/render/hazards.ts`, bright squares with a core) and a line logged and
floated ("Ice cracks overhead..."). So the hero always has a full turn to step out. Monsters ignore it and are never hurt by it; the hero bot and the
companion keep off the marked cells (and off ground that bites) with the hazard avoidance of `src/rules/hazardView.ts` (`combat.unsafeCell`, `evacuate`).
The boss does not stand in its own marks' way: it is never a victim.

Code: `MonsterDef.lair` and `LairAction` in `src/core/types.ts`; the tunables, `pickLairAction` in `src/rules/lairActions.ts` (`LAIR_ACTIONS`: `mode`
'on'/'off', `dcBonus`, `damageFactor`, `aimChance`, `scatter`); the engine `lairTurn` / `lairTurnIfDue` / `lairLand` / `lairGroundHit` in `src/rules/combat.ts`
(the pseudo-turn is placed in `nextLiving` and the begin loop by the count-20 slot, `combat.lairAt`); the data in `src/data/monsters/lairActions.ts`
(`LAIR_ACTION_LISTS`, attached to the bestiary in `src/data/monsters.ts`); `NavGrid.bossRoomCells` and `NavGrid.setSlow` (difficult ground) in `src/gen/nav.ts`;
chip in `src/game/hudModel.ts`, `src/ui/hud.ts`; playback in `src/game/playback.ts` (`lairFx`, reused from the floor-20 lair: `show` marks, `strike` effect).
Tests: `src/rules/lairActions.test.ts`. Measurement: `src/balance/lairActions.test.ts` (opt-in, below), `src/balance/lairShot.test.ts` (screenshot data).

**An action is data** (`LairAction`): where it falls (`area`: a burst of radius r around the hero's side, `count` bursts; a line from the boss; a burst around
the boss), what it does to those in the cells (`save`, `damage`, a `condition`, a `shove` toward or away from the boss) and what it leaves
(`ground`: difficult terrain for N rounds, slick ice that trips on a failed Dex save, a hurt or a condition for whoever starts a turn there or steps in,
once a turn for each patch), or a `summon` (a scaled spirit from the summon system, `docs/SUMMONS.md`: no cells, only the warning, the spirit rises on the next lair
turn; none is called when the boss already has `SUMMON_CAP` spirits). DC about the creature's own (DMG guidance), damage 2d10 to 3d10 for dragons and the lich,
2d8 to 3d8 for the aboleth and the vampire.

| Boss | Floors it holds (themes) | Lair actions (DC) |
|---|---|---|
| Adult white dragon | ice 12, 13, 16 | Freezing Fog (CON 19, 3d8 cold, slows the ground 2 rounds), Falling Ice (3 bursts, DEX 19, 2d10 piercing), Slick Ice (2 patches, trips on a failed DEX save, 3 rounds) |
| Adult silver dragon | ice 17 | Freezing Fog (CON 20), Icy Wind (a line of 8, STR 20, 2d10 cold, pushed 3 and prone) |
| Adult green dragon | ruin 15, 17, 19 | Grasping Roots (2 bursts, STR 18 or restrained, slows ground 3 rounds), Wall of Thorns (a line of 6, DEX 18, 2d10 piercing, thorny ground 1d8), Luring Mist (WIS 18 or pulled 4 cells toward the dragon) |
| Adult red dragon | lair 20 (not used, see below) | Magma Eruption (3 bursts, DEX 21, 3d10 fire, burning ground 2d6), Tremor (DEX 21 or prone), Volcanic Gas (CON 21 or poisoned, lingering gas) |
| Aboleth | marsh 10, drowned 11, 13, 14, 16 | Grasping Slime (STR 16 or restrained, slows ground), Tentacle Lash (a line of 5, STR 16, 3d8), Psychic Drain (WIS 16, 3d8 psychic), Slime Spirit (summons an aberrant spirit) |
| Lich | necropolis 17, 18, 19 | Life Drain (2 bursts, CON 20, 3d10 necrotic), Spectral Hand (STR 20 or restrained, 2d8 force), Stilled Air (WIS 20 or slowed) |
| Mummy lord | necropolis 14, 15, 16 | Whirling Sand (CON 17, 2d8, blinded), Dread of the Tomb (WIS 17 or frightened), Grasping Hands (STR 17 or restrained, slows ground) |
| Vampire | ruin 13 | Grasping Shadows (STR 17 or restrained, slows ground), Chill Mist (slows ground, 2d6 necrotic a turn, CON 17 half), Bat Swarm (summons a Wild spirit as a bat swarm) |

Not done: **wall cells** (blocked cells for N rounds; the thorns and ice are difficult, damaging ground instead of a wall), a real **silence** for the lich
(there is no silence condition; Stilled Air slows), the **floor-20 dragons** (the lair floor keeps its own system, `src/core/lair.ts`, `lairRound`: five
strikes a round plus colour effects, a different shape from one action a round; `lairBoss` returns nothing when the plan has `hazards.lair`, so a floor-20
dragon never gets both. The adult red dragon's actions are therefore only in the data and the unit tests until a red dragon is a floor boss elsewhere).
The undead now also list late themes (`EXTRA_THEMES` in the data file) so they can be floor bosses there: the vampire the `ruin`, the lich and the mummy lord the
`necropolis` (the Sunken Necropolis, home floor 17, floors 14 to 19; see "The Sunken Necropolis" in docs/STATUS.md).

**Floors changed** (`src/rules/encounterTable.ts`): ruin 13 treant to vampire (the only swap the ruin keeps). The mummy lord and the lich first replaced the ruin's cloud giant (14),
storm giants (16, 18); they now belong to the new necropolis theme (mummy lord 14, 15, 16; lich 17, 18, 19, with the budgets and escort scales the ruin floors 14, 16 and 18 had
been tuned with), and the ruin has its giants back (14 cloud giant, 16 and 18 storm giant). The vampire floor stays on the ruin, so the ruin keeps variety:
treant, vampire, cloud giant, green dragon, storm giant. Randomized runs only show the necropolis in 14 to 19.
Escort scales for the mummy lord floors were cut (14: 1.84 to 1.0, 16: 1.31 to 0.8): a CR 15 undead with legendary actions is its own wall.
New creature banes (`CREATURE_BANES`): lich Potion of Speed, then Protection from Evil and Good; mummy lord Heroism, then Resistance (Necrotic); vampire Protection
from Evil and Good, then Heroism. (Mummies are vulnerable to fire, but there is no fire consumable to hand the hero: Alchemist's Fire and a radiant weapon do not exist as items.)

**Ramp replaced** (`LATE_BOSS.perBoss`, a key `id@depth` beats `id`): the raw late-boss ramp (hit points, flat damage, DC, attack) is cut on these bosses so the lair does the work:
white dragon 0.5 (0.25 at 12, 0.3 at 13, 0.6 at 16), silver 0.9, green 0.8, aboleth 0.7, vampire 0.5, mummy lord 0.15 (0 at 14, 0.1 at 16), lich 0.6. The steps table was
re-tuned for floors 10 (14 to 12), 12 (17 to 18) and 13 (13 to 15) and `depthScale` for floors 9 (0.73 to 0.7), 12 (0.4 to 0.45) and 13 (0.4 to 0.5).
The floor-20 lair got its own lift: adult hit points 1.15 to 1.4, stalactites 5 to 7 a round, brood 1-2 to 1-3 young dragons.

**Floor clears** (expert hero + Blink Dog, kits at 0.7, seeds 4000 + depth, 60 runs a cell, one sweep of floors 3-20 about 2 minutes; "before" is the state at the start of this
pass, measured the same way; the target is 72 - 1.4 x (floor - 3)):

| Floor | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| target | 72 | 71 | 69 | 68 | 66 | 65 | 64 | 62 | 61 | 59 | 58 | 57 | 55 | 54 | 52 | 51 | 50 | 47 |
| before | 72 | 68 | 67 | 68 | 65 | 67 | 52 | 70 | 58 | 77 | 70 | 57 | 57 | 55 | 57 | 52 | 55 | 62 |
| after | 72 | 68 | 67 | 68 | 65 | 67 | 72 | 63 | 58 | 58 | 58 | 57 | 57 | 52 | 58 | 52 | 55 | 42 |

Floor 9 stays 8 high: its room budget jumps in chunks (0.715 and 0.72 give 72, 0.725 gives 52), so no `depthScale` lands in between. Floor 20 is 5 low (45 at 100 runs); it needed the brood and the stalactites, boss hit points alone moved it only 63 to 55 at twice the hit points.

**Boss room only** (fresh, rested hero, 40 fights, seeds 700+, `LAIRACTIONS=1 npx vitest run src/balance/lairActions.test.ts`, about 80 s; "lair off" is the same
boss with the reduced ramp but no lair actions; the bane is the first creature bane in the pack):

| Boss | Floor | Lair off | Lair, no bane | With bane | First bane |
|---|---|---|---|---|---|
| Adult white dragon | ice 12 | 70% | 40% | 70% | Heroism |
| Adult white dragon | ice 16 | 63% | 55% | 63% | Heroism (Speed: 80%) |
| Adult silver dragon | ice 17 | 93% | 75% | 83% | Heroism (Speed: 93%) |
| Adult green dragon | ruin 15 | 78% | 35% | 53% | Heroism (Speed: 73%) |
| Adult green dragon | ruin 17 | 75% | 53% | 68% | Heroism (Speed: 80%) |
| Aboleth | marsh 10 | 75% | 38% | 73% | Protection from Evil and Good |
| Vampire | ruin 13 | 68% | 23% | 50% | Protection from Evil and Good |
| Mummy lord | necropolis 14 | 80% | 25% | 85% | Heroism |
| Mummy lord | necropolis 16 | 75% | 45% | 75% | Heroism |
| Lich | necropolis 17 | 65% | 30% | 85% | Speed |
| Lich | necropolis 18 | 90% | 75% | 85% | Speed |

(The mummy lord and lich rows moved from the ruin to the necropolis on 2 December 2026: 20 fights a cell, same seeds, necropolis cast and escorts; the ruin 14 and 16 rows were 43/35/78 and 83/70/78, the ruin 18 lich 80/65/83.)

The lair costs the hero 10 to 40 points (it spends its turns stepping out). The dragons' Heroism bane (a fear answer) is weaker than Speed against the lair; the lists put Heroism first for
the Frightful Presence, which the lair does not change. Silver 17 and the white 16 / mummy 16 / lich 18 rooms are soft without a bane (55 to 75%), within noise of the 50-65% aim.

**Run times:** the main pass (three boss-room runs of 10 cells at 40 fights, five whole-floor sweeps at 60 runs of 7 to 18 floors, a handful of floor 20 runs at 100) about 25 minutes of
compute in all; each boss-room run about 80 s, a full sweep about 2.3 minutes.
