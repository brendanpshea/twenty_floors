# Status and handoff

Last updated 3 December 2026. A snapshot for whoever picks the work up next,
in a new session or on another machine. `docs/DESIGN.md` has the design and
its decisions; this file only says where things stand.

## What is on `main`

The full game, floors 1 to 20, deployed by GitHub Actions to
https://brendanpshea.github.io/twenty_floors/ on every push to `main`
(the workflow runs type-check, tests and build first, on Node 24).

- Heroes of levels 1 to 20: Fighter (Champion or Wizard Knight), Paladin or
  Ranger, each from play-style presets; nine species (Human, Dwarf, Elf,
  Halfling, Orc, Dragonborn, Tiefling and the original Hopling and
  Whiskerfolk); four backgrounds with origin feats, including Magic Initiate
  (26 cantrips and level 1 spells).
- Twenty generated floors across seventeen themes (the drowned temple and
  the sunken necropolis are the newest). Floors 1 to 3 keep fixed themes; from
  floor 4 the themes vary with the run seed (`THEME_RANGE`).
- Boss floors: a boss may roll a kit and hides its bane on the floor (70% of
  floors from floor 3), has a made-up name and a cinematic intro card, and
  from floor 10 is tougher by a gently rising ramp; dragons, the aboleth, the
  lich, the mummy lord and the vampire have lair actions (docs/BOSS_KITS.md).
- Fights can have an objective (a chanting caster or a gong runner), foes can
  escape (a key-holder caster, the vampire to its coffin), and kegs, egg
  sacs, sarcophagi and soul jars are objects to attack (docs/DESIGN.md).
- Summons (items, spells, monster and boss features) and the Power Word
  spells; the Scaleborn, five original dragonborn soldiers.
- A companion from floor 2 (Sphinx of Wonder, Pseudodragon or Blink Dog) with
  its own level table, kit and player-chosen stance, and short spoken lines
  in its own voice, beasts included (a setting in the pause menu). The lines are speech bubbles over its head
  (one at a time, about 2.5 s, `Renderer3D.say`), never log entries.
- Terrain as a weapon: Shove, falls and lava (1d6 per floor depth), slams into
  fire and spikes, prone in water, ice slides, cover. Every theme places push
  targets near its fights.
- Monsters fight by tactic (brute, skirmisher, archer, caster, controller,
  leader, lurker, guard) and stand in formations.
- Long rests at rest sites, Hit Dice short rests, Last Stand; all SRD weapons
  and armor with +1 to +3 variants; all eight weapon masteries; weapon sets.
- About 190 SRD monsters plus 12 original high-tier ones and the 5 Scaleborn (see "High-tier humanoids and undead"); 107 of the deeper ones have their own model or an
  honest variant, 47 still use a stand-in.
- Synthesized sound, pause menu, saves, an autoplay bot (`?autoplay=1`,
  `?expert=1` for the terrain-aware policy).

Dev URL parameters: `?depth=N`, `?level=N`, `?theme=<id>`, `?seed=N`,
`?preset=`, `?background=`, `?spell=`, `?companion=`, `?stance=`,
`?reveal=1`, `?peace=1`, `?floors=N`.

## Difficult terrain (1 December 2026)

Rubble, undergrowth, snow drifts and floor webs now cost 2 movement (`FloorPlan.difficult`, `src/gen/difficult.ts`, placed last in `post.ts`; cap
3 clusters / 8% of a room; protected cells and an ordinary-ground path kept). Light Feet, fliers and hoverers ignore it. The move / dash highlight
draws a dotted overlay (internal `rough` style in `src/render/highlights.ts`) on difficult cells in range. Regenerated from the seed; no save change.
There is no per-cell hover tooltip in the game yet, so the "costs double movement" line is not shown anywhere beyond the overlay.

## Searchable caches and bodies (1 December 2026)

HOUSE RULE (the SRD has Search and Investigation but no stashes). Rules in `src/rules/search.ts` (`CACHE_RULE`), placement `src/gen/caches.ts` (stored on `FloorPlan.caches`, own rng stream, so same seed = same caches), play `src/game/search.ts`, glint `src/render/searchMarks.ts`.
- 3 to 5 props per floor (crate, barrel, sack, trunk, desk, bookshelf, coffin, sarcophagus, weapon rack, bones, bedroll, pot, ingots...) hold something. Never the entrance room, stairs, rest sites or a spawn cell; a free cell must be beside it. Floors short of props relax spacing.
- Hide DC 10 + floor/3 (a quarter are obvious, DC 8). Noticed from 6 cells in sight when the hero's or the companion's passive Perception (or Investigation, the trap rule) reaches it. Bodies (the boss/elites and at most two foes per fight that carry gear, three a floor) are always noticed.
- Search: out of combat, next to it (F, or tap the glint). Investigation vs the DC: success = gold and a consumable, failure = gold only; then empty. Loot pop-up source 'found'. Saved in the resume snapshot (`FloorBase.caches`, `bodies`).
- Trapped: 1 in 5 from floor 3 (poisoned darts, falling net, collapsing roof). Detected (trap detection rule): "Disarm" or "Leave". Undetected: it springs, then the search goes on. A failed disarm always sets the trap off. Out of a fight traps only deal damage (the net is a weighted net); a rare lingering Slowed or Poisoned (TRAP_LINGER) carries into the next fight.
- Treasure pace: caches and bodies are paid out of the floor, 25% of the floor's chest gold (taken from every chest, boss included) and one consumable (the floor's first ordinary chest holds none). Test: `src/game/search.test.ts` "treasure pace" (within about 7% of the old per-floor gold). The balance harness (`src/balance/floor.ts`) searches every cache and two bodies. Caches are ordinary loot: none holds the floor's key any more (see below).
- Autoplay searches noticed caches that are not trapped-and-detected. Monsters ignore caches.

## Locked door, key sources, boss door and vault chest (2 December 2026, replaces the hidden-cache key of 1 December)

HOUSE RULE. At most one lock per floor (floors 2 to 19, about 9 floors in 10; never floor 1 or the lair). Zelda style: the key is a visible goal the hero earns, never a hidden one. Rules and numbers `src/rules/vault.ts` (`LOCK_RULE`, `VAULT_RULE`), generation `src/gen/lock.ts` (`FloorPlan.lock: LockedRoom`, after the caches, own rng stream), play `src/game/lock.ts`, door model `src/render/gate.ts`, key item `src/data/keys.ts` (`floor_key`, "Iron Key", icon `key`; `itemImg` in `src/ui/keyIcon.ts`).
- Two kinds of lock, one door machinery (`LockedRoom.kind`): a VAULT (a small, at most 80 cells, dead-end treasure room off the route) or, from floor 3 on about half the floors, the BOSS DOOR (`LOCK_RULE.bossDoorChance` 0.5: the boss room's doorway, 1 to 4 cells; the stairs are inside the boss room, so the floor cannot be finished without opening it). Measured over floors 3 to 19 (40 seeds each): 47% boss door, 41% vault, 12% no lock. Both close the doorway cells on the nav grid only (`NavGrid.setGate`: blocked, and blocks sight; the plan is untouched). Generation checks (`src/gen/lock.ts` `sealed`) that a flood from the entrance with the gate shut reaches none of the room (and, for a vault, not the stairs inside) and everything else, that no rest site or the entrance is inside, and (boss door) that the key room and every rest site stay reachable with the door shut.
- Key sources (`LockedRoom.key`, picked at generation, `LOCK_RULE.guardShare` 0.5 each, always in a plain combat room reachable with the door shut AND with the floor's closed chests and campfires in the way): a GUARD ROOM or a KEY-CARRIER. No new fights: both use the floor's ordinary combat rooms. Never the boss, never the lock's own room.
  - Guard room: a marked combat room. When its last foe is down (after any fight, after a walk, or when the floor is entered or resumed, so a room emptied without a fight counts too) a small key chest appears (`chest_key` stand-in: iron-grey, brass bands, a gold key on the front; arrives with the chest's drop-in and gold burst, a shimmer sound, the camera glances at it). Its cell is chosen at generation (free floor, no prop, spawn, cache, hazard or doorway, and it blocks no path); if the hero stands on it the nearest free cell is used. Opening it needs no puzzle and gives only the key. Not an ordinary chest (it does not count for the floor's chest gold, arrows or "chests left" odds).
  - Key-carrier: the strongest non-boss foe (by XP, first on a tie) of the key room wears the key: a gold key glints and bobs over its model (`setEntityState(id, { keyed })`, `src/render/entities.ts`), a gold key badge sits on its initiative tile and a "Key" chip on its target card (`HudInitiativeEntry.key`, `HudModel.target.key`). When it dies the key drops and goes into the pack at once (log "The X drops the key.", loot pop-up "Key found" with the key icon, prompt "You found the key.").
  - Pickup moment (`giveKey`): the 'levelUp' jingle, a gold key rises over the hero's head for about 2 seconds with the cast pose, toast "You found the key." and the log line. The key is used up by the lock; an unused one is dropped at the stairs.
  - If the door is forced open first, neither source gives a key.
- Visible lock: the door has a brass keyhole plate with a glinting star on every face. Hover or tap: "Locked. Needs this floor's key." and, once the hero has seen the key's room, "A guard room holds it." / "One of the foes carries it." HUD key slot beside the floor label (`HudModel.key`): an empty dashed outline while the lock is shut and the key not held, filled gold with a glow once held, hidden when the floor has no lock or the door is open; on phones in a fight it waits (the carrier's badge covers it).
- Use (F, tap the door, or step into it): key = "The lock turns."; no key = the line above and an offer to force it: Strength (Athletics) DC 15 on floors 2 to 4 up to 19 on floors 17 to 19, one try per rest. Never a soft-lock: the key sources are always reachable, and after `LOCK_RULE.wearDownTries` (3) failed forces the worn lock gives way without a roll. Opened stays opened.
- Vault: the room's ordinary chest and a vault chest (gold chest model, no lock puzzle, loot pop-up 'Vault'): 12% of the floor's chest gold (the other chests give up the same, so the floor pays the same gold; a boss-door floor has no vault, so its chests keep the whole share) plus, from floor 4, a magic item 65% of the time (wondrous, runed or named gear of any unlocked rarity below legendary, never plain +N gear, weighted by what the hero can use), else two consumables.
- Saved in the resume snapshot: `FloorBase.lock` = [opened | forceSpent << 1 | key earned << 2, force tries], `FloorBase.keyChest` (where the guard chest stands once it has appeared; whether it was opened is in `opened`), the key in the pack; the carrier is re-derived from the floor. The plan hash covers the lock and its key source. Snapshots made before this change no longer match their floor and start it over.
- Autoplay and the balance harness: the bot earns the key first (opens the key chest, else walks into the key room and fights it), opens the door, empties the vault, and never fights a boss behind a shut door; the harness already fights every room, adds the vault gold and consumables on vault floors only.
- Tests: `src/gen/lock.test.ts` (kinds, boss door share and sealing, key source rooms and chest cells, determinism), `src/game/lock.test.ts` (door, hover text, force and wear-down, guard chest on clear and on a skipped room, carrier drop and badge, key slot, resume of every state, bot on vault and boss-door floors, a 60-seed no-soft-lock sweep of boss-door floors). Preview: `render-preview.html?gen=1&seed=1&depth=5&lock=1` (or `lock=open`).

## The Dragon's Lair: floor 20 as the real end of stage 1 (30 November 2026)

Design and numbers in `docs/DESIGN.md` ("The Dragon's Lair"). All HOUSE RULES, one table (`LAIR_TUNING`, `src/core/lair.ts`; `enabled:
false` brings back the old floor 20). What was built:

- **Colour per run**: `lairColourFor(floorSeed)` (red, blue, green, black or white adult), on `plan.lair`, in the floor title and the first
  log line. The lair theme has five looks (`lookFor`, `src/render/themeLooks.ts`: volcanic, desert ruin, overgrown, swamp, glacier), not
  five themes. Chasms are lava only for red.
- **Lair effects** per colour and the common stalactites and tremors, telegraphed a round ahead (`src/rules/combat.ts` `lairRound`, state
  `LairFx`; renderer: `HazardView.kind = 'mark'`, `lairFx` events in `src/game/playback.ts`). Red reuses the vent hazard (3-5 magma vents),
  white the thin-ice hazard (8-12 cells) plus freezing fog, blue the collapsing floor as sinking sand (6-9) plus lightning, green poison
  fog, black acid pools (both lingering zones, the first zone kind in the game). Static hazards are placed only in the dragon's room.
- **Staged floor** (`src/rules/lairEncounters.ts`): kobold war bands (warband, swarm, blessed, lone elite), the antechamber (mini-boss
  of CR 9 to 15 plus kobolds), the dragon, one or two young dragons of its colour and its worshippers. Strength floor: lone CR 8+,
  group members CR 3+ and able to hit the hero; tested over 120 floors. The escort filler rule: from floor 15 extras must be CR 3+
  (`escortExtraStrongFrom`), so the CR 1/8 kobold warrior and the imp no longer turn up deep (both now in `NEVER_APPEARS`).
- **House kobolds** (20 variants, `src/data/monsters/lairKobolds.ts`; CR 7, 8, 7 and 10, attack bonuses +14/+15 so they can hit an
  expected AC 26 hero) and the new `shieldWall` trait (half cover for allies next to a Scalewarden against attackers 2+ cells away).
  Models: goblin bodies, tint and `headTint` per colour, goggles on the Trapwright; the horn and crest parts are mostly hidden by the
  goblins' helmets (the goblin rigs have bones `Head`/`Hips` at a scale of 100, so `VisualSpec.parts` are written in hero units times
  0.0055 and `modelCache` looks the bone up with a capital too). A better look needs real kobold models.
- **Bosses as elites** (`ENCOUNTER_TUNING.bossElites`, weight 0.6): shield guardian from floor 9, clay golem 13, stone golem and fire giant
  14, cloud giant 15, vampire 16, iron golem, storm giant, mummy lord and rakshasa 17, in the themes listed there (hell borrows none: floors
  18 and 19 are already the hardest). Vampire and mummy lord are no longer in `NEVER_APPEARS`; the reachability test also plays real
  staged lair floors.
- **Victory**: summary screen (hero, species, class, companion, time, first-try floors, falls, gold, best item, dragon, slot victories),
  per-slot tally on its own key, save and snapshot deleted before the screen, "Start a new run" into creation, `victory` saves read as no
  save, `RunStats` ride on the run and the save. Tests: `src/game/victory.test.ts`.
- Tests: `src/rules/lair.test.ts` (colour roll, stages, strength floor, kobold data, bosses as elites, effect timing per colour).
  Opt-in harness: `LAIRFIT=1 LAIRFIT_RUNS=n LAIRFIT_SEED0=s LAIRFIT_DEPTH=20|15,16.. FIT_CLASS=fighter|paladin|ranger|wizard_knight npx vitest run
  src/balance/lairFit.test.ts` (rows to `LAIRFIT_OUT`; `LAIRFIT_BASE=1` switches off bosses as elites and the escort rule for comparisons).

**Difficulty (first-attempt clears, real engine, expert hero plus Blink Dog, kit a; `depthScale[19]` unchanged at 0.69; room budget
multiplier `LAIR_ENCOUNTERS.budgetFactor` 1, retinue per colour).** Before: about 63 to 76%. After, 60 runs per build from seed 3000
(240 runs): **45% overall**; shield Fighter 80%, Paladin 22%, Ranger archer 43%, Wizard Knight 33%. By colour (runs): red 58% (52),
black 50% (60), blue 39% (28), white 38% (60), green 32% (40). Most deaths are in the approach rooms and the antechamber (the war bands and
the Wyrmcaller's Faerie Fire and breath): about 10% of those who reach the dragon die there, so the dragon is a finish more than a wall. The
lair effects mostly tax movement: heroes step off marked cells (the expert bot does), so they cost few hit points; the damage comes from
the brood's breath and the war bands. Next steps: make the dragon room lethal (a bigger retinue costs fight length; legendary pressure),
and re-measure per colour with more seeds (a few percent differences between colours are noise at 30 to 60 runs).

**Dragon as the wall, builds evened out (30 November 2026, second pass).** Why the first version failed: the approach war bands (6 to 9 kobolds of 100 hp) were a damage race the low-damage builds lost, and the dragon room was soft because the generic monster AI **never fired a breath cone** (a range-0 cone is aimed at the creature's own cell and catches no one; only archer/caster/controller tactics aim it): the adult and the young dragons never breathed in any fight, they only rended. Changes (all `LAIR_TUNING` / `LAIR_ENCOUNTERS`, lair creatures flagged `_lair`): (1) cone breath and the legendary cones aimed at the hero for lair creatures (`ai.ts` `bestChoices`, `combat.ts` `legendaryAct`); (2) lair dragons take 2 legendary actions a round, weigh a condition at 40 points (Command and Frightful Presence beat a Rend), aim at the hero first, and have Frightful Presence (Wis DC 21, 8-cell cone) in every colour; adult hp x1.15; (3) approach rooms at 0.55 of the budget and at most 5 bodies, antechamber support 0.3 and at most 4; (4) retinue of the dragon room: Wyrmcaller and two Trapwrights (Dex-save pots hit the Fighter, whose Dex save is +4, hardest), the Wyrmcaller gets Dread Word (Wis save, frightened); (5) stalactites 5 cells of radius 1 and 8d10, blue strikes 2 x 6d10; (6) bug fixed on the way: `evacuate` (hazardView) let a companion walk through a downed hero (crash "Cell is occupied"). Paladin diagnosis: the Paladin (about 20 damage a round with javelins and buffs, Lay on Hands, no smite in the harness) loses a damage race against 6 bodies with 100 hp, and the war bands' pots and bolts hit it for 50 to 60 a round whatever its AC; it was not a save problem (Wis +13, immune to Frightened). Cutting the approach bands fixed most of it; its deaths now come in the dragon room, to pots and breath, like every build. Measured (100 runs per build, seeds 3000 and 4000, first-attempt clears, kit a): final pass 120 runs per build (480 runs, seeds 5000+, `FIT_KIT=a`): **51% overall**; shield Fighter 62%, Paladin 35%, Ranger 67% (17 of its failures are harness timeouts: a hidden archer and kobolds that lose it; counted as failures), Wizard Knight 39%. By colour: red 41, blue 46, green 58, black 57, white 59. Where failed attempts end: approach 14, antechamber 17, **dragon room 204 (87%)**. Before (160 runs, seeds 3000): 43% overall; Fighter 70, Paladin 25, Ranger 45, Wizard Knight 32; approach 45, antechamber 28, dragon 18 (20%). Uncertain: colour samples are 18 to 32 runs per build; the Paladin stays the lowest build (its damage race), the Ranger slightly above 60.

**Floors 15 to 19 with bosses as elites (16 runs per build and floor, seeds 5000 and 6000, vs the same floors with the rule off):** floors 15 / 16 / 17 / 18 / 19: 68 / 70 / 51 / 65 / 84% with the rule, 63 / 68 / 45 / 64 / 85% without (128 runs each); all five floors 67.5% against 65.2% (+2 points). The first pass let hell borrow too: floor 19 fell from 85% to 65%, so hell borrows none.

## Monster cones everywhere, hunting a hidden hero, floors 10-19 retuned (30 November 2026)

- **Cones and lines from the monster itself** (range 0, not a sphere) used to aim at the monster's own cell and hit nobody, except
  for lair creatures. Now every monster aims them at the enemy that catches the most (allies count against), in `bestChoices`
  (ai.ts) and for legendary actions (combat.ts `legendaryAct`); the `_lair` special case is gone. A recharging area that is ready is
  spent before the role logic (a brute no longer prefers its bite to a ready breath unless it is worth under half). A save-ends
  condition with `thenOnFail` (the gorgon's restrained, then petrified) is valued as a turn-ending threat. Newly firing: every
  young/adult/ancient dragon, dragonblessed kobolds, wyrmcallers, dragonsworn knight, hell hound, winter wolf, gorgon, half-dragon,
  iron golem, grave champion, warlord, death knight, dread captain, behir/blue-bronze-silver breath lines.
- **Hunting a hidden hero** (`searchMove`, `closestApproach` in ai.ts; `huntNoise`, `HUNT_NOISE_ROUNDS = 4` in combat.ts): a
  monster that lost track walks to the last known cell, then fans out to the nearest cell no enemy sees (the only places a hidden
  hero can be), claims one per round so searchers spread, ranged ones stop at the first line of sight; with no walkable way (a hero
  on a ledge) any monster closes in by straight-line distance. After 4 rounds of hiding the noise of the fight gives the hero's cell
  to every searcher. No active Search action was added (finding is by sight, as before). Harness timeouts over floors 4-19
  (4 builds, 12 runs): 13 before, 4 after (the rest: gibbering mouther floors, a Ranger hide loop against regenerating trolls).
- **Bosses' specials**: archmage, lich (`caster`) and aboleth (`controller`) get a tactic so they cast their limited spells and
  Dominate Mind. Not expressible and still missing: marilith Parry, balor Death Throes/Teleport, hydra heads.
- **Retune** (`depthScale`, 96 runs a floor, 4 builds, before -> after): 10 78 -> 77 (1.12 -> 0.95), 12 78 -> 80 (0.68 -> 0.40),
  13 76 -> 73 (0.64 -> 0.40), 14 51 -> 59 (0.68 -> 0.39), 15 66 -> 62 (0.76 -> 0.53), 16 73 -> 78 (0.68 -> 0.62), 17 76 -> 83 (0.70 ->
  0.60, not re-measured), 19 80 -> 82 (1.2 -> 1.08); floors 4-9, 11, 18 unchanged scale and within noise; floor 20 (16 runs a build)
  45% -> 41%. One-run noise is about +-6 points even at 96 runs.

## Music (30 November 2026)

An all-MIDI soundtrack is in (design in `docs/DESIGN.md`, "Music"; assets by `tools/audio/build-music.mjs`; audition at `/dev/music-preview.html`). Download 2.4 MB of samples and MIDI, all lazy; nothing is added to the initial bundle (the engine and the MIDI parser are two small lazy chunks of 16 and 32 kB). Decoded memory: low 5.4 MB, medium and high 17.8 MB.

Assignment now: hub Satie 1; crypt Chopin 4 and 6 and Satie Gnossienne 1; fungal and marsh Satie 3; depths and sewers Satie 2, Chopin 20 and Gnossienne 1; library Bach C minor prelude and Träumerei; ice Chopin 15; ruins Chopin 20; warrens and peaks Grieg Mountain King; forest Glückes genug. Boss is Grieg and the finale is Chopin 4: both are placeholders. Nothing was auditioned by ear while building this: the piece-to-place choices and the mix levels (`DEFAULT_LEVELS` in `sampler.ts`, per-piece `gain` in `pieces.ts`) are for the user to judge on the preview page.

Music gaps (pieces still wanted):
- No piece yet: foundry, hell, lair, hold (ambience and the combat layer only), and real boss and finale pieces. The user is writing MIDI files for these; adding one is data only (see DESIGN).
- Not downloaded, suggested by the sources note: Mussorgsky Night on Bald Mountain (CC BY 3.0 on Mutopia), Liszt Consolations 1, 3, 4 (CC BY 3.0), Grieg Aase's Death and March of the Dwarfs, Chopin Prelude Op. 28 No. 7 and Ballade No. 4, Scriabin Op. 11 No. 1, Schumann Kinderszenen 1 to 4 and 6 (Nos. 2 to 4 and 6 CC BY 3.0).
- Share-alike on Mutopia, so not used from there: Chopin Preludes 2, 9, 16, 22, 24, Bach Goldberg, Debussy Préludes, Mussorgsky Pictures.
- Hand-built MIDI (30 November 2026, `assets-src/music/midi_built/`, MIDI_BUILT.md there): only Satie Gnossienne No. 1 is complete (our transcription from the CC BY 3.0 Pierre Gouin / Les Editions Outremontaises edition, credited; open question: the print has a repeat start at bar 28 with no end sign, played once). It is in the crypt, depths and sewers playlists (modal, slow, unsettling: the dark places), via `BUILT` in `tools/audio/build-music.mjs`, which ships only the ids listed there, never the partial files. The Funeral March (Op. 35) is partial; its bars 1 to 2 plus a held B-flat minor chord are built into `midi/chopin_funeral_march_sting.mid` and are the DEFEAT sting (about 14 s at 52 bpm; the generated sting is the fallback if the file fails). The other partial files (Gnossienne 2, Liszt, Mussorgsky, Bach Goldberg, Grieg Elegie) are not shipped; finishing them needs OMR or a stronger model. Not auditioned by ear.
- The FluidR3 author line in CREDITS.md is unverified.
- Mono samples, no stereo image beyond the reverb; MP3 encoder padding is not trimmed offline (browsers read the LAME tag), so the loop seams of the sustained instruments rely on that: listen for clicks on organ or strings held for a long time.

## Wall hangings (1 December 2026)

55 owner-generated hangings (`public/assets/hangings/`; 47 at first, then the drowned temple's and the necropolis's 8) hang flat on wall faces of hold, crypt, library, ruin, hell, necropolis and drowned floors (data: `src/core/hangings.ts`, `HANGINGS` with themes, kind banner/shield/cloth and a style `set`; `HANGING_TUNING`; any ThemeId may be listed, but only the dressed-masonry themes are enabled because jagged, rough and foliage walls wobble; `HANGING_SET_WEIGHT` favours the tidal set in the drowned temple and the ancient set in the necropolis). A floor picks ONE style set by seed (fewer than 2 rows: the theme's whole table). Placement: `src/gen/hangings.ts`, last in `finalize` (after the decals; `plan.hangings`; `validateHangings`); the north and west faces only (the default camera's side), centred on the face in front of a floor cell, none on or beside doors, props, wall-mounted props, entrance, exit, rest spots or hazards, 2 per room (3 in the boss hall), 14 per floor, never two within 2 cells on one wall, wide pieces (tapestries) only with a free neighbouring wall cell. Rendering: `src/render/hangings.ts`, one mesh, one material and an atlas of just the floor's images (lazy: no floor without hangings loads one), quad 2 cm in front of the wall, lit by the baked light, hidden where the occlusion shader lowers the wall; none on the low tier. Plans are regenerated from the seed, so saves need no change. Preview: `render-preview.html?gen=1&theme=hold&depth=8&seed=4&at=hanging&cam=a&dist=11&follow=0`.

## Floor rugs (30 November 2026)

31 rug textures (`public/assets/rugs/`, owner-generated; 13 at first, 14 more on 1 December, 4 for the drowned temple and necropolis on 2 December) are in the game. Data: `src/core/rugs.ts` (`RUGS`: id, file, pixel size, themes, slots boss/landmark/room, purposes, size in cells, tint; `RUG_TUNING`). Adding a rug is a file plus a row (a test fails if a file has no row or the stated size is wrong). Placement: `src/gen/rugs.ts`, last in `finalize` (after dressing, landmark and hazards; stored as `plan.rugs`; checked by `validateRugs`). Rendering: `src/render/rugs.ts`, one mesh and one material per floor, flat quads split per cell (fog of war reveals per cell), atlas packed at load from only the rugs the floor uses (about 512x512, 1.3 MB with mipmaps; low tier half size, rugs kept on low), so one draw call and about 100 triangles.

Rules: only plain Floor cells of one elevation in one room; no door cell, hazard, blocking prop (small clutter may lie on a rug), entrance, exit, rest spot or chasm edge; not on the cells just inside a doorway (except the boss runner); no overlaps; at most 4 per floor, about 2.8 on average; deterministic by seed; every theme may have them (hell has the hellhound hide, the iron mat and the skull rug). Boss hall: a runner (3 to 6 cells; the generator's halls have a central dais, so it is usually 3) from a door toward the boss where the theme has one, else the theme's big rug (4 to 6 cells, down to 3) in the middle; the landmark gets one 70% of the time; ordinary rooms 38% (treasure more), not in wet, broken or overgrown purposes. Cave and crypt halls with stepped daises often fit none (boss rug in about 40% of crypt halls, 25% of ice). Preview: `render-preview.html?gen=1&theme=..&at=bossrug|rug|landmark&herorug=1`.

## Floor decals (30 November 2026)

*2 December 2026: 20 more decals (48 in all): eight for the drowned temple and the necropolis (silt_algae, barnacle_crust, kelp_tangle, silt_streak, gilded_seal, beetle_trail, tile_mosaic_broken, sand_spill, placed by theme in `placeExtraDecals`) and the twelve `broken_*` marks of the attackable objects (`OBJECT_DEBRIS`, `src/core/objects.ts`; drawn where an object is broken, also on a resume).*

*1 December 2026: 16 more decals (28 in all; second sheet): acid_pool, ash_pile, bone_scatter, dust_rubble, gem_scatter, hell_circle (replaces arcane_circle in hell), ice_puddle, lava_crack, lightning_burn, poison_mist, potion_spill, sand_drift, spider_web, straw_scatter, tar_puddle, water_puddle. Placed by `placeExtraDecals` (gen/decals.ts, own rng forks, after the first-sheet rules; themes, room purposes, hazards, lair colour) and, in `dressEncounters`, spider webs (spider rooms) and acid pools (acid oozes). `maxStatic` is now 44 (extras stop 6 short of it, for the encounter dressing). No stable/kennel/apothecary/desert ids exist; straw uses barracks/camp/den/nest, potions study/archive/smithy/sacrifice, sand the ruin theme.*

12 owner-generated decals (`public/assets/decals/`: blood_pool, blood_smear, scorch_blast, ember_burn, slime_toxic, slime_trail, ichor_splat, frost_patch, moss_patch, claw_marks, arcane_circle, coin_spill). A sibling of the rugs, same pattern. Data: `src/core/decals.ts` (`DECALS`: file, pixel size, size in cells, dim, blood flag; `DECAL_TUNING`; `deathDecalFor`). Placement: `src/gen/decals.ts` (`placeDecals`, last in `finalize` after the rugs; `plan.decals`; `validateDecals`), plus `dressEncounters` (gen/dress.ts) for monster-linked ones. Rendering: `src/render/decals.ts`, ONE mesh, material and atlas per floor (one draw call; one rotated quad per decal, fog of war follows the cell of its centre; polygon offset above the rugs, below grime and props). The atlas holds the images the plan uses plus the four death decals (blood_pool, ichor_splat, slime_toxic, scorch_blast), about 1024x1024 (~5 MB with mipmaps) on medium and high; low packs at half size (~1.3 MB) and makes no fight decals.

Uses. The old flat `scorch` and `slime` props are converted to decals at generation (scorch_blast / ember_burn, slime_toxic / slime_trail). Encounter dressing: oozes leave slime_toxic and slime_trail, fire creatures ember_burn and scorch_blast, beasts claw_marks and blood_smear (spiders keep webs and husks). An arcane_circle lies under a controller-tactic monster half the time. Rooms: moss_patch in sewers/marsh/fungal/forest/ruin, frost_patch in ice and round cold vents, arcane_circle in library study/archive and shrine/reliquary rooms, coin_spill in treasure rooms, hoards and the lair's boss hall (by the chests). Rules: centre on plain floor, not a door, the entrance, exit, rest spot or chest; footprint only floor of one elevation and wall; moss, frost, circles and coins keep off rugs, stains may lie over them; at most 36 static per floor.

Fight time (middle and high tiers): a dying monster leaves blood_pool (beast, humanoid, giant, dragon, fey), ichor_splat (fiend, aberration, monstrosity), slime_toxic (ooze) or nothing (undead, construct, elemental, plant, celestial); a fire area (burst, cone, breath, Fireball) leaves one scorch_blast near its middle. At most 40 per floor, oldest removed first. These are NOT stored in the resume snapshot (a reload shows the floor's static decals only). Setting: pause menu "Blood: On / Off" (default On, saved in prefs `blood`); off hides blood_pool, ichor_splat and blood_smear, static and fight ones. Preview: `render-preview.html?gen=1&theme=..&at=decal&decalId=..&herodecal=1`, and `enc=2&fight=1` for a fight aftermath.

## Floor hazards for floors 10+ (30 November 2026)

First slice of terrain that bites back on the deep floors, all HOUSE RULES and
all in one table (`HAZARD_TUNING`, `src/core/hazards.ts`). Rules, numbers and
placement are in `docs/DESIGN.md` ("Floor hazards"). In short:

- **Erupting vents** (foundry and hell, 3-6 a floor): glow the round before,
  erupt at the start of every 2nd or 3rd round (staggered) in a fight, Dex save
  DC 13 + depth/4, depth/2 d6 fire, half on a save, on the vent and the 8 cells
  around it.
- **Collapsing floor** (ruin 4-10, depths 3-6): cracked tiles give way under a
  Large creature or anything shoved onto them (or when thunder hits them) and
  become chasm cells: a fall of up to 20d6. Hidden until passive Perception or
  Investigation reaches 12 + depth/3.
- **Thin ice** (ice 6-14 in 2-4 patches): anyone who stops on it breaks through:
  Restrained in freezing water, depth/4 d6 cold each turn, climb out with a
  Strength check (DC 12 + depth/4) or be pulled out by an ally (Pull Out action).
- Off by default on floors 1-9 and on themes without an entry (library, marsh
  and frost vents are in the table with zero counts). `HAZARD_TUNING.enabled =
  false` leaves every floor as it was.
- Monsters know every hazard and avoid ending on them; the hero side (bot,
  companion) knows only what was noticed; shoves onto cracks, ice and glowing
  vents are valued by the AIs and the expert bot. Fights are replayed
  deterministically; the snapshot keeps what was noticed and what is gone.
- Code: `src/core/hazards.ts` (table, numbers, state), `src/gen/hazards.ts`
  (placement) and `validate.ts` (`hazardProblems`), `nav.hazards` and
  `nav.convertCell` (`src/gen/nav.ts`), rules in `src/rules/combat.ts` (vent
  rounds, collapse, ice, thunder, Pull Out) and `src/rules/hazardView.ts`
  (knowledge, evacuation, move trimming), glue in `src/game/hazards.ts` and
  `playback.ts`, rendering in `src/render/hazards.ts`.
- Tests: `src/rules/hazards.test.ts`, `src/gen/hazards.test.ts`,
  `src/game/hazards.test.ts`. Balance: `HAZFIT=1 FIT_CLASS=... npx vitest run
  src/balance/hazardFit.test.ts` (hazards on vs off per floor, with the
  interaction counters).

Balance (expert bot, `measureFloor` at the shipped `depthScale`, 24 runs a floor
per build, fighter / paladin / ranger / wizard-knight kit a, same seeds on and
off). Clears of 96 runs a floor (4 builds), hazards off to on:

| Floor | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | all |
|---|---|---|---|---|---|---|---|---|---|---|
| Theme | library | foundry | foundry | ice | ice | ruin | ruin | hell | hell | |
| Off | 70 | 67 | 66 | 60 | 72 | 74 | 58 | 64 | 84 | 615 |
| On | 70 | 66 | 67 | 58 | 74 | 74 | 57 | 66 | 82 | 614 |

Per build, all nine floors: fighter -0.5 points, paladin +0.5, ranger +1.9,
wizard-knight -2.3. The bot and the monsters do use them (all builds, floors
12-19, 768 floors with hazards): 541 creatures caught in an eruption, 77 tiles
collapsed (29 falls), 156 ice breaks (110 climbs out), 291 shoves onto a
cracked tile, thin ice or a glowing vent (59 of them by monsters). No tuning of
`depthScale` or of the hazards was needed. Not done: Athletics proficiency for
the ice climb (creatures carry no skills, it is a plain Strength check), frost
vents for the ice floors (one table line away), rotten boards for the marsh
(the table has the entry at zero), hazards in the hub or on floors 1-9.

## Resume after a reload: mid-floor snapshot (30 November 2026)

Minimising the game on Android restarted the floor: Android discards a
backgrounded tab and reloads it, and the slot save only held the run as it
entered the floor (nothing listened for the page being hidden; a lost WebGL
context was already handled without a restart). Each slot now also has a
mid-floor snapshot, `twenty-floors.resume.<n>` (`src/game/resume.ts`, design
in `docs/DESIGN.md`, "Saves"):

- The floor is regenerated from its seed and checked by hash; the snapshot
  holds only what changed (hero, companion and monsters as diffs against
  fresh ones, chests, rest sites, traps, fog bits, counters the rng forks
  on, the attempt, log tail). A few kB.
- Fights are replayed: the floor as the fight began plus the player's
  commands, rerun through the deterministic engine without animation,
  checked against a fingerprint. A reload lands on the hero's turn as it
  stood. A replay that does not match restarts the fight, or loses it if the
  hero was down. Commands are written unthrottled.
- Written on `visibilitychange` hidden and `pagehide` (`src/main.ts`), after
  every fight command, and when things settle (at most every 2 s). Not
  written by the bot.
- A page loaded with a usable snapshot skips the title and resumes
  ("Resumed"). Removed on clear, death (before the death screen), abandon
  and slot delete; replaced on a fresh floor entry. Dev starts never resume.
- Tests: `src/game/resume.test.ts` (round trips mid-exploration and
  mid-fight with the same next rolls, fallback on a damaged or mismatched
  snapshot, a lost fight stays lost, old saves, removal on clear and death,
  auto-resume). Checked in Chromium (swiftshader) with Playwright: walk,
  open a chest, hide, reload; four rounds of a fight, reload; WebGL context
  lost and restored.

Not stored (cosmetic): entity facing, some status marks on a replayed fight
(conditions are re-marked, other spell glows are not), the one-time low-HP
prompts.

The hub is saved as well: opening it turns the slot save into a hub save
(rewards granted once, depth = next floor), rewritten after each hub action
(throttled 500 ms, at once on hide). A reload in the hub returns to the hub
as it stood, never to the cleared floor and never with the reward granted
twice; a half-made level-up restarts its dialog. Tests in
`src/game/resume.test.ts`; checked in Chromium (clear, buy a pike, reload:
hub with 380 gold and the pike, no title). Floor-entry save tests filter out
hub saves (`fullRun`, `game`, `party` tests).

## Set dressing: composed rooms, room purposes (29 November 2026)

Rooms were dressed cell by cell with the same recipe all over a floor. A
dressing pass (`src/gen/dress.ts`, data in `src/gen/dressData.ts`) now runs in
`finalize()` after spawns, rest spots, chests and torches, so it cannot move a
fight:

- **Litter lifted.** Lone rubble, bones, cobwebs, snow drifts, book piles and
  (outside fungal/forest/marsh) mushrooms that the theme scattered over room
  floors are removed first. Litter beside furniture, a drop or water, and every
  passage strip, stays.
- **Purposes.** Every room but the boss hall gets a purpose from a per-theme
  list (storeroom, shrine, barracks, nest, cistern, smithy, ossuary, grove...),
  stored as `Room.purpose` in the plan. A repeated purpose is unlikely on the
  same floor; rooms whose formation is `camp`/`den`/`lair` lean to camp/den
  purposes. The purpose picks the vignettes, scales the budget and tints the
  room's lights (40% colour blend, intensity gain).
- **Budget, focal points, negative space.** Each room gets a level (bare, light,
  normal, dense; at least one dense and, with 4+ combat rooms, one bare combat
  room per floor) and a prop budget from its floor area. Most of it goes to one
  or two focal vignettes (authored clusters such as camp, bedrolls, crate
  stack, bone pile, shrine with rug and candles, fallen shelf with books,
  smithy, sludge corner, snowbank, mushroom ring) at their preferred anchor
  (corner, wall, beside a door, centre, open floor), with parent/child clutter
  scattered round the parent with distance falloff. A second focal spot keeps
  its distance from the first. Built themes (crypt, sewers, hold, library,
  foundry, hell) mirror a focal vignette across the room axis; caves do not.
  The rest touches one or two quiet corners.
- **Walk routes.** Paths between a room's doorways (a dead end: doorway to
  centre), and to the entrance, exit and chests, are kept free of dressing, and
  no blocking dressing stands beside them.
- **No new cover.** Blocking dressing only goes against walls in entrance and
  treasure rooms, and only into inner corners (2 walls) in combat and boss
  rooms without a chest, never a hazardous (`PROP_OBSTACLE`) prop. A refused
  blocking piece falls back to a flat `alt`. If blocking dressing ever cut a
  route or upset the rest spots it is taken back (`settleDressing`), so
  generation attempts are unchanged (same 1.65 average over the 15 themes).
- **Encounter dressing.** Monsters are rolled after generation
  (`buildEncounters`, from the floor seed), so `dressEncounters(plan, monsters)`
  is a hook the floor session (and the render preview with `enc=1`) calls
  before traps are placed: webs and husks for spiders, slime trails for oozes,
  scorch along the walls for fire creatures, gnawed bones and skulls for beasts
  and rats. Flat props only, never on slots, doorways, entrance, exit or rest
  spots. Undead and the rest are not dressed (crypt and similar floors have
  bones anyway).
- **New props** (all common, non-blocking, in `src/render/props.ts`):
  `skull_pile`, `candles` (small light), `bedroll`, `pot`, `sack`, `ashes`
  (dead fire, small light), `scorch`, `slime`, `husk`, `planks`, `rug`.
  `cobweb` is now allowed in every theme.
- Props per floor rise by about 0 to 35 (some 0-25%) depending on theme; still
  instanced per type. Tests: `src/gen/dress.test.ts` (data, determinism,
  purposes, budget, routes clear and connected, no cover in fights, validity,
  encounter dressing). Screenshots: `dress_<theme>_before/after*.png` in the
  session scratchpad.

## Bigger floors: one more fight, one short rest per long rest (29 November 2026)

- `SHORT_RESTS_PER_LONG_REST` is 1: one short rest on entering a floor and after
  each long rest (up to three short and two long rests per floor). The floor
  session no longer sets it to the number of rest sites.
- `buildGraph`: +1 main-path combat room (cap 6, `EARLY_MAIN_COMBAT` is
  5.5/6/6), and a side treasure branch passes through an extra combat room 70%
  of the time (from floor 2). About +1.0 fights on floor 1 and +1.3 to +1.5 on
  deeper floors. Treasure rooms, chests and gold are unchanged.
- Cave floors (`genWarrens` and its re-skins) and platform floors (`genDepths`,
  foundry, peaks) are larger and `placePlatforms` tries more restarts to
  compensate. Encounter budgets are NOT retuned; the balance tests need a pass.

## Chest finds lean toward the hero's build

A chest's magic find (+N gear or a magic item of its own) is drawn with
weights from `lootFit` in `src/rules/lootFit.ts`, not evenly. The weight
starts from the shop's comparison (`compareItem`: upgrade, trade-off,
sidegrade, downgrade, unsuitable, owned) and adds what that does not see:
weapons of a kind the hero holds or has mastered count more, and a worn
item counts only for what its effect does for this hero (Gauntlets of Ogre
Power are nothing at Strength 19). It is a bias, not a filter: every item
keeps a small chance. Whether a chest holds a find, its gold and its potions
are unchanged, and the lock puzzle's promised rewards use the same weights
as the payout. In a sample of gold-grade boss chests on floor 6, finds that
are plain upgrades rose from 32-39% to 82-86% for all three presets.
Weights are in `LOOT_FIT`. The balance harness still draws evenly
(`chestLoot` without `fit`); it only counts gold and potions from chests.

## Apothecary and smith: upgrades are found, not earned (30 November 2026)

The hub's shop is now two places (tabs on the hub screen: "Apothecary" and "Smith").

**Apothecary** (`shopStock`, `src/rules/character.ts`): the two strongest healing
potions unlocked, up to four other potions or oils (Resistance, Giant Strength,
bottled spells...; by rarity unlocked, never legendary), for a bow hero from
floor 5 two Arrows of Slaying (600 gold each, `ARROW_RULE.shopPrice`), and ONE
rotating curio (`curioFor(depth, runSeed)`): a single magic item (wondrous item,
runed or named weapon or armor), uncommon from floor 4, rare from 9, very rare
from 15, never legendary, never plain +N gear, priced at list and at most four
floor rewards, seeded by run and depth so a reload shows the same one. No
standard weapons, armor or shields, no +N gear. There are no ammunition items
(arrows are unlimited) and no scrolls in the game yet.

**Smith** (`src/rules/smith.ts`): upgrades PLAIN gear the hero owns (a mundane
weapon, armor or shield or its plain +N, `plainGearOf` in `plainGear.ts`); gear
with magic of its own (runed, Flame Tongue, Elven Chain, Dwarven Plate, legendary
weapons...) is listed as "Magic item: cannot be changed". Steps are one at a time,
at the gear schedule's levels (read from `GEAR_SCHEDULE`):

| Step | Gate (hero level) | Price |
|---|---|---|
| Armor tier: heavy chain mail, splint, plate; medium scale mail, breastplate, half plate | 3, 5 (light: leather to studded leather 3) | SRD list price difference: splint 125, plate 1300; breastplate 350, half plate 350; studded 35. The armor's +N is kept |
| Weapon +1 / +2 / +3 | 4 / 9 / 15 | 1100 / 3800 / 8800 |
| Armor +1 / +2 / +3 | 5 / 10 / 16 | 1900 / 5000 / 10000 |
| Shield +1 / +2 / +3 | 8 / 13 / 18 (the schedule stops at +2) | 900 / 2800 / 6800 |

Prices sit in the SRD rarity bands scaled to this game's gold (a +1 weapon or
shield is uncommon, +2 rare, +3 very rare; +1 armor rare, +2 very rare, +3
legendary), and Haggling applies. The arithmetic (`src/balance/smithEconomy.ts`):
floor f pays `floorReward(f)` 250 + 125 f plus about one chest 75 + 51 f, so
the hub before floor N has had 325 (N-1) + 88 (N-1) N gold (2031 before floor 4,
3060 before 5, 8936 before 9, 17628 before 13, 25995 before 16), less one potion
a floor (`potionSpend`) = 19545 spendable before floor 16. The whole heavy
schedule costs 18325 (armor) + 13700 (weapon) + 3700 (shield) = 35725, about 1.8
times that: spending everything keeps a hero on the schedule in about two slots of
three at each gate (the armor and the weapon, the shield a step behind), and chest
finds cover the rest. `economy.test.ts` checks it.

Each upgrade is previewed (old, new, price, AC or attack change, gold left) and
confirmed (Enter or tap; Esc cancels). **Selling**: any weapon, armor, shield or
magic item sells for half its list value (spares at once; something worn, wielded
or attuned only after a confirmation, and it is taken off). Potions, tomes and
arrows are not bought. Upgrades and sales are hub intents (`smithUpgrade`, `sell`)
saved at once with the hub save (not after the usual half-second pause), so a
reload cannot repeat them.

**Chests** lean the other way: `ITEM_GATING.chestWonderShare` 0.5 to 0.85 (of the
magic finds, the share that are a wondrous item, runed or named gear) and
`LOOT_FIT.plainShare` 0.25 (plain +N gear weighs a quarter). Measured for a defender
(6000 chests each, at gold): plain +N gear was 51% of a boss chest's magic finds and
50% of an ordinary chest's at floor 6; now 14% and 14%. A found +1 shield is still
possible. Legendary rules are unchanged (boss chests from
floor 11). Boss chests are still the source of the powerful items: 75% hold a
magic find at silver (`bossChestMagicChance`).

**Balance harness.** The default is as before: the hero gets the schedule for free
(`scheduleGear`). `FIT_SMITH=1` instead gives it only the schedule's treasure (worn
magic items, collar, tomes; the Scimitar of Speed) and the plain gear the smith
would sell for all the gold it would have, spent greedily (armor, then the weapon it
fights with, a bow for an archer, then other weapons, then the shield): `withSmithGear`
in `smithEconomy.ts`, used by `arriveAt`; `hubVisit` and `shop` in `run.ts` buy at
the smith too (the old shop test `shopDelivery.test.ts` is gone). Measured with
`SMITH_FIT=1 FIT_CLASS=... FIT_KIT=a [FIT_SMITH=1] npx vitest run src/balance/smith_fit.test.ts`
(12 runs per floor at each floor's tuned `depthScale`, floors 4, 6, 9, 12, 16, 19):

| Class | Schedule (mean first-try clear %) | Smith | Difference |
|---|---|---|---|
| Fighter | 77.8 | 76.4 | -1.4 |
| Paladin | 88.9 | 88.9 | 0 |
| Ranger | 69.4 | 65.3 | -4.1 |
| Wizard Knight | 59.7 | 61.1 | +1.4 |
| Mean | 74.0 | 72.9 | -1.0 |

Inside the noise of 12 runs, so prices and gates stay; `depthScale` is untouched.

## Buff and defense spells: one definition, for potions and for casters

There is no full caster in the party, so common buff and defense spells
come in bottles. Each spell is defined once in `src/data/buffs.ts` (`BUFFS`:
name, level, whether it needs concentration, its effects as passives, how
many fights a potion of it lasts). Two things use an entry:

- **A potion.** `src/data/magicItems.ts` builds the potions from the
  registry. They are timed consumables: no concentration, "10 minutes" is
  one fight, "1 hour" or more is three.
- **A spell cast in combat.** An action with the effect token `buff:<id>`
  puts the same effects on its target (`applyBuff` in
  `src/rules/combat.ts`); a concentration spell's effects come off when the
  caster's concentration ends. So giving a companion or a future caster
  Haste is one spell action carrying `buff:haste`; nothing else is needed.
  No hero or companion spell list has these yet.

| Buff | Effect | Potion |
|---|---|---|
| Bless | +1d4 to attacks and saves | Potion of Bless, 1 fight |
| Shield of Faith | +2 AC | 1 fight |
| False Life | 9 temporary hit points, once | until lost |
| Longstrider | +10 ft speed | 3 fights |
| Protection from Evil and Good | six creature types attack with disadvantage | 1 fight |
| Aid | +5 hit points and maximum | 3 fights |
| Blur | attackers have disadvantage | 1 fight |
| Barkskin | AC at least 17 | 3 fights |
| Enlarge | drawn 1.5 times as big, +1d4 weapon damage, advantage on Strength saves | SRD **Potion of Growth**, 1 fight |
| Haste | speed doubled, +2 AC, advantage on Dexterity saves, one extra weapon attack a turn | SRD **Potion of Speed**, 1 fight |
| Fire Shield | cold resistance; a melee attacker that hits takes 2d8 fire | 1 fight |
| Stoneskin | resistance to bludgeoning, piercing, slashing | 3 fights |
| Mirror Image | three duplicates; a hit lands on one when any rolls 3+ on a d6 | 1 fight |
| Death Ward | the first drop to 0 hit points becomes 1; then it ends | 3 fights, one use |
| Greater Invisibility | your attacks have advantage, attacks on you disadvantage | 1 fight |
| Polymorph | you become a Giant Ape (its AC 12, speed, fists and boulders) with its 168 hit points on top of yours; ends when they are gone | 3 fights |

Also the SRD **Potion of Heroism** (10 temporary hit points once, Bless for
three fights). Potions of Speed, Growth and Heroism are SRD items; the other
fourteen are ORIGINAL items holding SRD spells (family `spell_potion`:
100 gp for spell levels 1 and 2; 375 gp for Fire Shield, Stoneskin, Death
Ward and Greater Invisibility; 1,250 gp for Polymorph).

Not kept: Enlarge's larger space and reach; Haste's lethargy when it ends,
and its extra action is always a weapon attack; Protection's guard against
charm and fear; False Life is a flat 9.

How each one-use or lasting effect is carried between fights: Mirror
Image keeps the duplicates it has left (`_mirror`); Death Ward and Polymorph
end when used up in a fight (the combat engine leaves a `_spent_<type>` flag
and `syncFromCreature` drops the timed effect); Polymorph's remaining
borrowed hit points are the hero's temporary hit points.

Polymorph swaps the creature's Armor Class, speed, ability scores, actions,
traits, resistances, size and model for the form's (`takeForm` in
`src/rules/combat.ts`) and gives them back when the temporary hit points run
out or the spell ends. The hero cannot use weapons, Second Wind or Action
Surge as an ape. Not kept: Greater Invisibility's protection from effects
that need sight; Polymorph's saving throw (it is only cast on the willing).

On screen (`Renderer3D.setEntityState`): `veil` draws an invisible hero
see-through, `images` draws Mirror Image's duplicates as pale figures
circling the creature (plain shapes, not copies of the model), and a
polymorphed creature is respawned with the form's model. `lookOf` and
`shownVisual` in `src/game/floorState.ts` say what a creature should look
like; the playback applies them on the `unseen`, `mirrorImage`, `polymorph`
and `enlarge` combat events.

Enlarge's size is real on screen: `Renderer3D.setEntityState(id, { scale })`
eases a creature to a multiple of its size. The game sets it from the
`enlarge` and `enlargeEnd` combat events and, for the hero, from the
`_enlarged` flag whenever the hero is rebuilt.

The shop sells up to four different potions of this kind per visit: the
100 gp ones from floor 2, the others when their rarity unlocks (Speed from
floor 15). The scripted hero of the balance harness does not buy or drink
them, so the tuning does not count them.

## Chest locks: practice lessons and grading (28 November 2026)

- **Practice locks.** Each of the four lock kinds has a guided, untimed lesson
  on a small hand-made board (`src/puzzles/tutorials/`): coach text with
  inline symbols, the controls to touch lit up (`data-spot` addresses on the
  boards), a goal per step, refused moves with a nudge, and a Show me
  button. Opened from the lock's help card ("Practise first" the first time,
  "Practise" from the ? button; the real lock's clock does not run) and from
  How to play (Chest locks section). `src/puzzles/tutorials.test.ts` plays
  every lesson through with its Show me moves. The view is
  `src/ui/puzzles/tutorial.ts`.
- **Twice the time for every grade** (`GRADE_TIME` in
  `src/puzzles/grading.ts`): gold within 2x par time, silver within 4x. The
  player-skill model still learns from the original pace (`paceGrade` on the
  result), so lock difficulty does not climb because grades got easier.
- **Ward lock feedback:** a sprung trap bursts on its tile and the grid
  flashes red; a mark on a safe tile flashes a struck-out flag over it.
- **Tumbler lock feedback:** a key to the pips above the tries, and each
  try's result in words ("1 in place, 2 misplaced, 1 not in the lock").

## Picture Lock: the fifth chest lock (1 December 2026)

- **What it is.** `picturecross` is a nonogram. Each row and column has a clue of run lengths; tiles are unknown, filled or crossed
  out. The filled tiles are the chest's main reward: the painted icon (`public/assets/icons/*.webp`, gold shows `gold_pile`) as a
  silhouette, and when the lock opens the tiles melt into the real icon (the board is the reveal; the dark silhouette beside the
  timer stays). The kind is picked with the others (`PUZZLE_KINDS`, `pickKind` favours the least played), so it is about as common
  as each of them; `?puzzle=picturecross` forces it.
- **Files.** Logic: `src/puzzles/nonogram.ts` (pure solver), `picturecross.ts` (generator, state, hints), `pictureMasks.ts`
  (GENERATED by `python3 tools/gen_picture_masks.py`: one hex-packed silhouette per icon per board side), `tutorials/picturecross.ts`
  (5 x 5 heart). View: `src/ui/puzzles/pictureBoard.ts`, `screenSpec.ts` (icon and screen cap added to the spec), CSS at the end
  of `puzzles.css`. Re-run the script after adding or repainting an icon; `picturecross.test.ts` fails when the table and the icon
  list disagree.
- **Spec.** `PuzzleSpec` gained `picture` (icon name; absent: picked from the seed) and `maxSide` (the view asks for what the
  screen can show at tiles of 30 px or more: 8 or 9 on a phone, 15 on a desktop). Both are part of the spec, so the same spec is
  still the same board.
- **Solver.** Level 1: overlap logic (leftmost and rightmost place of each run from the crossed tiles, finished lines). Level 2:
  exact line enumeration with propagation. Level 3: what-if contradiction, then a limited backtracking count (budget 6000 nodes)
  that backs the uniqueness check. Every generated board is uniquely solvable.
- **Difficulty 1..10.** Board side 5, 5, 6, 7, 8, 9, 10, 12, 13, 15 (`PICTURE_SIDES`; capped by `maxSide`), and the logic depth asked
  for: 1-3 want level 1, 4-7 want 2, 8-10 want 3 (best effort, picture boards are nudged by at most one tile in twelve; measured
  over 42 icons: d1-3 about 90 % level 1, d4-10 about 70-85 % level 2 or 3, level 3 itself is 5-25 %). Density is held at 40-65 %.
- **Making a picture board.** Stored mask, then density nudged by toggling edge tiles, then made unique by toggling a tile where two
  solutions disagree (usually 0-3 tiles), then tuned toward the wanted level. No stored mask (or none that converges): a mirrored
  abstract pattern; last resort a staircase.
- **Par and grading.** Par seconds `90 + 0.7 x (tiles - 25)` times `1 + 0.06 x (level - 1)`, clamped to 90..240 (5 x 5 about 1.5
  min, 15 x 15 4 min). Grades use the usual 2x and 4x windows. One mistake is allowed for gold. A wrong fill (an empty tile) or a
  wrong cross (a picture tile) costs a mistake and the lock shows the truth on that tile, which is then fixed (red flash). Hints
  name the next provable tile cheapest technique first, fills before crosses, with the reason ("Row 3: the 4-run can only start in
  columns 2 to 3, so column 5 is filled either way."). Moves are not counted.
- **Help for a newcomer** (25 December 2026, after a player found it the least clear lock). A finished row or column has its blank
  tiles crossed out by the lock (`crossFinished`; a line with no number starts crossed out). Up to difficulty 6 the numbers of lines
  with a tile that can be worked out now are green with a bar (`readyLines`; not in colour mode). The numbers of the chosen tile's row
  and column are spelled out under the board ("3 side by side, a gap, then 1", `clueWords`). The how-to card's example shows what
  "2 1" means instead of the overlap rule. Black colour chips have a light edge.
- **Input.** Fill / Cross out toggle under the board (like Open / Mark trap); tap cycles a tile (tap a marked tile again to clear),
  drag paints a line along a row or column (mouse, touch, pen; right click crosses); keyboard: arrows, Space or F fill, X or C cross,
  Backspace clears, M switches mode. A clue goes grey and struck through when its line already matches.
- **Tests.** `src/puzzles/picturecross.test.ts` (solver soundness, uniqueness of every icon at every difficulty, density, determinism,
  mistake model, hints, grading, skill, kind mix, difficulty mapping), `src/ui/puzzles/screenSpec.test.ts`, and the shared contract
  tests in `kinds.test.ts` and `tutorials.test.ts` cover the new kind. Dev preview: `dev/puzzle-preview.html?kind=picturecross`.

### Picture pool, quality filter and colour mode (2 December 2026)

- **Picture pool** (`src/puzzles/picturePool.ts`). The picture is no longer the chest's reward (the reward keeps its own box). With
  no `spec.picture` the generator picks by seed from the pictures the table keeps at the board's side: groups first, by weight, then
  a picture inside the group. Floor-theme monsters 30 (x3 for a monster that can appear on the floor, `PICTURE_FLOORS`), other
  monsters 6, floor-theme decals 18, other decals 4, spell icons 10, chest art 3, wall hangings 3, rugs 2, hero portraits 10 (colour
  mode only), bold silhouettes (`public/assets/silhouettes/sil_*.webp`, the whole folder is read; theme tags in `SIL_THEMES`) about
  40 % of the picks at 5-7, 25 % at 8, 8 % above; item icons are capped at 14 % of the weight and potions plus swords at 4.7 %
  (measured over 3000 seeds per size: items 14 %, potions and swords 4 %). A group with only a few survivors weighs less (`(n/12)^1.5`).
  `spec.theme` and `spec.floor` (set by explore.ts; the view fills the theme from the dressing) lean the pick. Item icons keep their
  bare names as keys, every other source is `folder/name` (`monsters/aboleth`, `decals/moss_patch`, `silhouettes/sil_owl`).
- **Reveal.** The solved board fades into the picture's own painting (`pictureUrl`, `skin.pictureUrl`); a silhouette has no painting,
  so it is drawn in a gilded gradient through a CSS mask (`.tf-pz-pc-art.is-gilded`).
- **Masks** (`tools/gen_picture_masks.py`, GENERATED `src/puzzles/pictureMasks.ts`, about 192 KB in one file, so no lazy split).
  Subject map per source: alpha for cut-outs; for full-bleed paintings (spell icons) the colour contrast (Lab) against the border
  colour, kept only when it is one clean blob clear of the frame (51 of 80 spells). Tile score = coverage + darkness + edge strength
  (three weights tried), best cut-off inside 40-65 % by IoU, despeckle (isolated tiles out, single holes in). Kept at a size only if
  the silhouette is informative (not a rectangle, not most of the frame, not a bust cut by the frame), IoU of the smoothly upscaled
  mask against the silhouette is above a size threshold (0.62 at 5 up to 0.80 at 15), it beats the best generic shape (ellipse,
  box, diamond) by a margin, and it is not a plain blob (perimeter / 4 sqrt(area), runs per line). Silhouettes only need the IoU.
  Pool after filtering at sizes 5/6/7/8/9/10/12/13/15 (every extracted source has a mask before filtering: 576): items
  10/16/30/34/42/45/51/49/59, monsters 3/4/7/8/13/12/14/14/14, heroes 1-3, decals 0/0/1/2/6/6/5/4/9, spells 3/0/3/4/6/7/12/9/11,
  hangings 2/1/5/7/9/10/6/10/12, rugs 0/0/0/1/4/4/3/3/5, chests 0, silhouettes (48 now) 38/41/43/45/41/41/42/45/45.
- **Colour mode** (Color Picross). Difficulty 8-10 on a board of at least 10 x 10 (a screen that can show 9 gets 10 x 10, tiles
  down to 24 px; one that can show less keeps one colour). Colour maps are precomputed for 10/12/13/15 (`PICTURE_COLORS`: palette
  of 2-3 colours from k-means in Lab on the subject pixels, 2 bits a tile; 379 pictures including about 140 monster and 87 hero
  portraits the one-colour filter rejects). Display colours are stretched apart in lightness and lifted in chroma so a muted painting
  stays readable. Data: `PictureCrossData.palette / rowColors / colColors`, `PictureCrossInstance.colors`. Tile marks: 0 unknown,
  2 cross, fill of colour 1 is 1 and of colours 2 and 3 is 3 and 4 (`pcFillValue`, `pcColorOf`).
  `src/puzzles/colornonogram.ts`: dynamic-programming line solver over tile bit sets (empty, colour 1-3; same-colour runs need a gap,
  different colours may touch), board propagation, solution counting. The runtime only nudges a stored map until it is unique
  (a tile where two solutions disagree takes the other value; the density window holds). Mistakes: a wrong colour, paint on an empty
  tile or a cross on a painted tile is corrected to the truth and fixed. Hints: line first, then several lines together, in words
  with the colour name (`colourName`). UI: a swatch per colour replaces Fill (keys 1-3), Cross unchanged; chips in the clue with
  the colour and a small glyph (circle, triangle, square) which also marks the tiles, so colour-blind players can tell them apart.
- **Speed.** Generation averages 0.3-2 ms (one-colour d1-7 about 0.3-1 ms, colour d8-10 1-2 ms); every board of every difficulty and
  both modes is unique (checked with an independent solution count over 150 seeds per difficulty).
- **Tests.** `picturePool.test.ts` (item and potion/sword shares, theme bias, floor bias, silhouette share, pools), `colornonogram.test.ts`
  (line solver, brute force over all 3 x 3 two-colour boards, uniqueness at d8-10, mistakes, hints, lineDoneColor),
  `picturecross.test.ts` (table consistent with the asset files, colour maps, both modes unique over seeds, determinism).
  Dev preview: `dev/puzzle-preview.html?kind=picturecross&difficulty=9&picture=monsters/knight`.

## Potion Lock: the sixth chest lock (1 December 2026)

- **What it is.** `potiondrop` is a turn-based, Dr. Mario-like puzzle. A flask 6 columns wide (10 to 13 tall) holds fixed **curse
  motes** (dark glossy blobs ringed in their colour). A **queue** of two-colour capsules is shown in full beside the flask (the current
  one big, the rest small, a count underneath). Each turn the player picks a column and one of four rotations and drops the capsule.
  No randomness during play. Goal: clear every mote before the queue runs out.
- **Rules as built** (`src/puzzles/potion.ts`, pure). Cells: empty, a potion half (colour 1..5) or a mote (8 + colour). A capsule falls
  as a unit until one half rests on the floor, a mote or a half (it must fit: an upright capsule needs two free rows, a flat one a
  free cell over each of its two columns). Then, in this order and repeated: any horizontal or vertical line of four or more cells of one
  colour (motes and halves alike) clears together; every loose half falls straight down on its own (no glue between the halves of a
  capsule once landed); a flat capsule hanging over a lower column falls in that column. Each clear step is a **chain** link
  ("Chain x2" shows). Motes never fall and support what rests on them. Rotations: 0 flat A left, 1 upright A on top, 2 flat B left,
  3 upright B on top; `x` is the left column.
- **Solver.** `solvePotion`: depth-first over (x, rotation) for each capsule in queue order, a memo of boards proved dead, a per-colour
  supply check (motes + halves of a colour in the flask and the rest of the queue must reach four, and at least one half), moves
  ordered by motes cleared then by lines that hold a mote. A returned plan is a proof of solvability. It takes a node budget and says
  `solved`, `unsolvable` (proved) or `unknown` (budget out); `noChains` forbids multi-step clears (used to prove a chain is needed).
- **Generator** (`src/puzzles/potiondrop.ts`). Builds from the solution backwards: it lays out *groups* of motes that one planned
  capsule clears (3 in a line or column and a half to finish; a pair and a same-colour capsule, or later two capsules each leaving
  its other half; two adjacent stacks and one flat two-colour capsule; a chain: three reds on the floor, three blues beside them,
  one blue-over-red capsule). Groups are dropped rigidly onto what is already there (stacking grows with difficulty, so the order of
  the queue matters), each checked for a landing pocket and for no accidental line. The planned capsules go in the queue top-down with
  a few neighbours swapped, spare capsules are added (decoy colours, a 5th colour at d6+), and the solver must prove the whole queue
  (budget 300 nodes, else the candidate is thrown away). The stored solution is the shortest winning prefix; `slack` is what is left.
  d8+ must also fail with `noChains`. Last resort: a two-mote board. Same spec, same board.
- **Difficulty 1..10.** Height 10, 10, 10, 11, 11, 12, 12, 13, 13, 13. Motes 2, 3, 4, 5, 6, 6, 7, 8, 9, 10. Colours 3, 3, 3, 3, 4 x 6
  (a decoy 5th only in capsules from d6). Slack capsules asked for 5, 4, 4, 3, 3, 2, 2, 1, 1, 0. Chain required from d8. In practice
  the top levels are tight (3 to 5 capsules) and win by reading the stacks and the order, not by breadth of search.
- **Par and grading.** Par seconds `70 + 10 x motes + 30 (chain) + 2 x (queue - 5)`, clamped to 90..240 (d1 about 1.5 min, d10 about
  3.5 min). One mistake is allowed for gold. Moves are not counted. A **mistake** is a drop after which the solver proves the board can
  no longer be won (or the potions ran out with motes left); it is counted once, only when the board turns from winnable to dead, and
  the lock says so (red flask, "No way to win from here. Undo the last potion", the companion reacts). **Undo** takes back the last
  drop and is free, but a counted mistake stays counted. The check uses a small node budget; when it runs out the drop is given the
  benefit of the doubt. The state remembers a known winning plan so following it costs no search. **Hint** re-solves from the
  current board and words the next drop plainly ("Drop the next potion upright in column 3, red on top and blue below."); on a dead
  board it says to Undo (and applying it undoes).
- **Art and input** (`potionArt.ts`, `potionBoard.ts`, CSS at the end of `puzzles.css`). Halves are glossy pills in the potion palette
  (red, blue, green, gold, purple) and every colour has its own glyph (circle, drop, leaf, diamond, square); motes are dark blobs with
  the glyph in a coloured ring. A dashed ghost shows where the capsule will rest (a hanging half already fallen). Pieces fall in and
  clearing cells pop (reduced motion: instant). Mouse: hover aims, click drops; touch: tap a column to aim, tap it again (or Drop) to
  drop; Turn button or tap the capsule to rotate; keyboard: arrows left and right move, up or X rotate, Z rotates back, down, Space
  or Enter drop, Backspace undoes.
- **Practice and help.** `tutorials/potiondrop.ts`: three steps on a 6 x 9 flask (a one-mote clear that needs a turn, a vertical
  clear, a chain). Explainer card, companion lines for all three companions, `?puzzle=potiondrop` forces the kind, the dev preview is
  `dev/puzzle-preview.html?kind=potiondrop`.
- **Tests.** `src/puzzles/potiondrop.test.ts` (landing, walls, gravity, clearing, chains, solver soundness and unsolvability proofs,
  generator solvable at all 10 levels over 12 seeds, determinism, table, hints along a valid path, mistakes, undo, grading, skill),
  plus the shared contract tests in `kinds.test.ts` and `tutorials.test.ts`.

## Strongbox Lock: the seventh chest lock (2 December 2026)

- **What it is.** `strongbox` is a Katamino-style packing puzzle. A rectangular **strongbox** (5 x 4 up to 6 x 10 cells, drawn as the dark
  planked inside of a chest) must be filled **exactly** by a set of polyomino treasures (3 to 5 cells each) shown in a tray. Some
  boxes start with 1 or 2 **anchors**: pieces already in the box (a sword, a shield, a helm, drawn iron-grey with the painted item)
  that stay put. No randomness during play. Win: the box is full (the tray is empty).
- **Rules as built** (`src/puzzles/packing.ts`, pure). A piece is a list of cells; a placement flips it left to right (optional), turns
  it `rot` quarter turns clockwise and puts its top-left corner at (r, c). Orientations are de-duplicated (a square has 1, an L has 4,
  8 with flips), so symmetric pieces never count twice. Flips are allowed from difficulty 4 and the rules text says so (the Flip
  button only exists then). Pieces cannot overlap, leave the box or move if fixed. A placed piece can be moved by placing it again.
  Plain shape names for hints: short bar, corner, bar, square, T-, S-, L-shaped, long bar, big L, big T, plus, U-, V-, W-, Z-, F-, N-,
  P-, Y-shaped (`shapeName`, mirror images share a name).
- **Solver** (`solvePacking`). Exact cover by backtracking: the empty cell with the fewest ways to be covered among the first six in
  reading order is covered next; every empty region must stay at least as big as the smallest piece left; pieces of the same shape
  are interchangeable (it counts distinct fillings, not relabellings); bitmask occupancy. It takes a node budget and a solution
  limit and says `solved`, `unsolvable` (proved) or `unknown` (budget out). It also takes a shuffle for varied first fillings.
- **Generator** (`src/puzzles/strongbox.ts`). Cuts the box into pieces by a seeded random tiling: pieces are grown from the top-left
  empty cell, regions no piece could fill are refused (sizes must stay a sum of allowed sizes), dead ends backtrack; from difficulty
  5 no two pieces are the same shape (and long bars are refused in the middle levels). Boxes of 54+ cells use a second method: draw a
  set of different shapes that adds up to the box and let the solver tile it with shuffled candidates. Anchors are chosen far apart.
  Each piece is shown turned at random in the tray, wearing one of 12 looks (distinct materials). The solver then counts the
  distinct fillings of the rest (budgeted); the generator keeps the first attempt inside the level's band, else the closest. The cut is
  a filling, so a box is never unsolvable.
- **Difficulty 1..10.** Box 5x4, 5x5, 6x5, 6x5, 6x6, 6x6, 6x7, 6x8, 6x9, 6x10. Piece sizes 3-4, 4-5 (5 from d3 mostly), tromino sizes
  returning at d9 and d10 so a distinct set can tile. Flips from d4. Anchors 2, 2, 2, 2, 2, 1, 1, 1, 1, 0. All pieces different from
  d5. Solution-count band (distinct fillings of the free pieces): at least 6, 4, 3, 3, 2 for d1 to d5, then at most 24, 16, 10, 8, 12
  for d6 to d10 (a measure of "more ways = easier"; the count is a lower bound when the search budget ends first). Tray pieces to
  place run from 3 (d1) to 13 (d10).
- **Par and grading.** Par seconds `62 + 11 x free pieces + 18 (flips) + 18 (box of 42+ cells)`, clamped to 90..240 (d1 about 1.5 min,
  d10 4 min). One mistake is allowed for gold. Moves are not counted. A **mistake** is a placement after which the solver proves the
  box can no longer be filled; it is counted once, only when the box turns from fillable to dead (further placements while dead cost
  nothing; taking a piece out re-checks). The lock says so (red frame, "These pieces cannot all fit. Take one out, or press Undo",
  the companion reacts). **Undo** (and Remove) are free, but a counted mistake stays counted. The check has a node budget; when it
  runs out the placement gets the benefit of the doubt. The state remembers a known filling (`plan`) so following it costs no search.
- **Hints** (`hintStrongbox`). The solver finds a filling consistent with the pieces already placed; the hint places the planned
  piece that covers the first empty cell: "The L-shaped piece fits in the top-left corner, turned once." (the material is named when
  two pieces share a shape: "The ruby L-shaped piece ..."). If the pieces in the box cannot all stay it says so and names the latest
  piece whose removal makes the box fillable ("These pieces cannot all fit together. Take the ruby L-shaped piece out of the box.").
  Applying the hint plays the move, and the board shows the piece turned and flashes its cells.
- **Art and input** (`strongboxArt.ts`, `strongboxBoard.ts`, CSS at the end of `puzzles.css`). Twelve looks (gold coins, ruby, emerald,
  sapphire, amethyst, oak, leather, silver, jade, pearl, copper, rose quartz), each with its own **pattern** over the colour and its
  own **glyph** in one cell, so the pieces read without their colours; a thin outline follows only the piece's outer edge. Anchors
  are iron with rivets and a painted item icon. The box is planked dark wood in a wooden frame; the rug and hanging frame are the
  floor's usual dressing, and the chest header and the lid-pop on solving are the shared ones. Mouse: drag a piece onto the box (a
  ghost shows fit in the piece's colour or no-fit hatched red; a near miss snaps to the closest fit), drag a placed piece back out
  to the tray to take it out, hover shows the ghost for a picked piece, right-click turns. Touch: tap a piece, tap a spot (a tap
  on the picked piece turns it); a finger drag lifts the loose copy above the finger; tapping a piece in the box chooses it and Remove
  takes it out; the Turn, Flip, Remove and Undo buttons are 44 px. Keyboard: Tab or arrows choose a piece in the tray, Enter moves
  to the box, arrows aim, R turns (Shift+R back), F flips, Enter places, Backspace takes out, [ and ] or Page Up and Page Down cycle
  pieces, U undoes. Placed pieces leave a dimmed outline in the tray so nothing shifts.
- **Companion bubble fix (shared).** On tall layouts (phones) the companion no longer sticks to the bottom of the panel and covers the
  board: it is in the flow between the board and the controls (the board shrinks to leave room), and a hint or a mistake scrolls it
  into view. This fixes the Picture Lock and Potion Lock boards too. The strongbox board keeps cells at 46 px or more (38 px for
  boxes 8+ tall) and lets the panel scroll rather than shrink below a fingertip.
- **Practice and help.** `tutorials/strongbox.ts`: three steps on a 4 x 4 box with a sword already along the bottom (place the gold
  square; turn the ruby L to fit; flip the emerald, the mirror L, to fit). Explainer card with a worked example, companion lines
  for all three companions, "Strongbox Lock" in How to play, `?puzzle=strongbox` forces the kind, dev preview
  `dev/puzzle-preview.html?kind=strongbox` (also `difficulty`, `seed`, `mid`, `solved`, `hint`, `mistake`, `explain`).
- **Tests.** `src/puzzles/strongbox.test.ts` (turning and flipping, orientation counts, names, the solver on known boxes and a
  12-pentomino 6 x 10 tiling, generator bands over 10 levels x 12 seeds, anchors, distinct shapes, determinism, difficulty trends,
  placement validity, win, moving, undo, mistakes once, hints finishing the box from any solvable position and after a different
  placement, the dead-box hint, words, grading and skill) plus the shared contract tests in `kinds.test.ts` (including generation
  speed) and `tutorials.test.ts`. The skill-picker variety test in `progress.test.ts` now runs 36 picks for seven kinds.

## Monster conditions the engine gained (27 November 2026)

- **Several conditions from one hit.** `ActionDef.alsoApplies` lists further
  conditions put on the same target by the same hit or failed save;
  `endsWith: true` ties one to the main condition ("Restrained until the
  grapple ends"). Used by the Roper, Behir, Crocodile, Giant Crocodile, Water
  Elemental, Salamander, Remorhaz, Shambling Mound, Harpy, Rakshasa and Lamia.
- **Passive auras.** `MonsterDef.auras`: a hostile creature that starts its
  turn within the radius saves or takes the effect; a success can make it
  immune for the fight. Ghast and Hezrou (Stench), Pit Fiend (Fear Aura),
  Gibbering Mouther (Gibbering, as Incapacitated for the turn), Sea Hag (Vile
  Appearance). Auras are not shown anywhere in the UI except as floating text
  when they trigger: there is no monster inspect panel.
- **Slowed**: half speed, no reactions, one attack per Attack action, and an
  action or a bonus action but not both. Stone Golem (Slow) and Young Copper
  Dragon (Slowing Breath).
- **Petrified**, in two stages (`applies.thenOnFail`): a failed save
  restrains, a second failed save at the end of the next turn turns the
  target to stone. HOUSE RULE: it lasts until the fight ends (the game has no
  cure) and a petrified creature counts as out, so a petrified hero loses the
  fight; petrified allies are restored after a win. Basilisk, Medusa, Gorgon.
  A restrained hero can still Break Free, which ends the first stage.

- **Regeneration** (`MonsterDef.regeneration`): hit points back at the start
  of the monster's turn; damage of a `stoppedBy` type switches it off for a
  turn. Troll (15; acid or fire), Oni and Shield Guardian (10). HOUSE RULE: a
  regenerating monster dies at 0 like any other. Guided help explains the
  troll's weakness when one is targeted.
- **Fire auras and hurt-when-hit.** Auras gained `trigger: 'ownerTurnEnd'`
  and an optional save: Remorhaz, Balor, Azer Sentinel, Fire Elemental and
  Salamander burn every enemy next to them at the end of their turn.
  `MonsterDef.retaliate` damages whatever hits the monster in melee (Black
  Pudding), through the Fire Shield code.
- **Damage each turn while a condition lasts** (`applies.ongoing`, also on
  `alsoApplies` entries), at the holder's or the source's turn start:
  Shambling Mound, Water Elemental, Gelatinous Cube (Engulf is back, as a
  single-target attack), Pit Fiend, Bearded and Horned Devil (their wounds
  are Poisoned carrying necrotic damage, ended by a Constitution save),
  Vrock, Invisible Stalker, Rug of Smothering. New condition **burning**
  (Fire Elemental): 1d4 fire a turn, ended by a Dexterity save (HOUSE RULE:
  the SRD needs an action to put it out).

- **Legendary actions and Legendary Resistance** (`MonsterDef.legendary`;
  `legendaryAct` and `rollSave` in `src/rules/combat.ts`). HOUSE RULE: ONE
  legendary action a round (the SRD's three assume four or five
  adventurers), taken straight after an enemy's turn; the creature picks the
  option worth most at that moment (expected damage, plus
  `LEGENDARY.conditionValue` for each condition a target lacks). Legendary
  Resistance turns a failed save into a success, kept for saves that would
  put a condition on the creature or cost a tenth of its hit points; the
  screen names it with the uses left. Options that only exist as legendary
  actions (Frightful Presence, Disrupt Life, Freezing Burst...) live in
  `legendary.actions`. Eight adult and ancient dragons, the Lich, Vampire,
  Aboleth, Mummy Lord and Sphinx of Lore have them; the Balor and Pit Fiend
  have Legendary Resistance only. Frightful Presence is back on the Adult
  Black, Adult White and Ancient White dragons (the only dragons whose SRD
  stat block has it). Dropped: moves before an attack (Pounce keeps the
  attack), teleports, invisible flight, and the in-lair extra uses.
- **Boss momentum is gone** (the house rule that gave every boss from floor
  6 a free attack each turn). Every other boss was audited against its stat
  block instead and given what the engine can now express: Swallow for the
  Behir and Remorhaz (HOUSE RULE: no grapple needed first, so a little
  stronger than the SRD), Hold Monster and Wall of Fire for the Pit Fiend,
  Charm Person for the Oni, bonus Dash and Disengage for the Assassin and
  Vampire Spawn, the Chuul's poison-then-paralysis, the Marilith's grapple,
  2/Day spells for the Mage, Archmage and Night Hag, a ranged Multiattack
  for the Goblin Boss, and petrification immunity for the golems.

Still not expressible: swallowing for the frogs and toads and the Purple
Worm (the frogs' bite must grapple first), charge and trample attacks,
maximum hit point drain (Wight, Mummy, Otyugh), effects triggered at 0 hit
points, monster reactions (Parry, Riposte), Magic Resistance on monsters,
and the absorption traits (a golem healed by fire). The Slow spell
in the spell data is not wired to `slowed` yet. The quick party model
(`src/balance/model.ts`) does not know the two new conditions.

## Magic shields

Besides Shield +1 to +3, the Sentinel Shield and the Shield of the Cavalier,
four SRD shields with effects of their own (all need attunement; found in
chests from the floor their rarity unlocks, never sold):

- **Arrow-Catching Shield** (rare): +2 Armor Class against ranged attack
  rolls; a ranged attack aimed at an ally within 5 ft is aimed at the bearer
  instead, using its reaction. House rule: the reaction is taken
  automatically unless the bearer is below a third of its hit points.
- **Shield of Missile Attraction** (rare, cursed): half damage from ranged
  weapon attacks; ranged weapon attacks aimed at an ally within 10 ft always
  go to the bearer. Not kept: the curse's hold (it can simply be taken off).
- **Spellguard Shield** (very rare): advantage on saves against magic; spell
  attack rolls against the bearer have disadvantage.
- **Animated Shield** (very rare): floats, so it goes with a two-handed
  weapon and lets a versatile weapon use both hands. Not kept: the bonus
  action to animate it and its one-minute limit (it is always animate). It
  still takes the off-hand slot, so it does not combine with a second weapon.

The effects are the passives `rangedAcBonus`, `interceptRanged`,
`rangedWeaponResistance`, `spellWard` and `handsFree`; combat reads them in
`attackSetup`, `rollAttack`, `interceptor` and the hit-damage loop of
`src/rules/combat.ts`. "Magic" means an action tagged `spell` or `magic`.
Monster spells and spell attacks get the `magic` tag by action name from
`MAGIC_ACTION_NAMES` in `src/data/monsters.ts` (63 actions; breath weapons,
venom, webs and thrown rocks are not magic). Add a name there when a new
monster brings a new spell. The tag also switches on Magic Resistance for a
companion that has it.

## How it is tuned (27 November 2026)

**Companions level at half the hero's pace** (`COMPANION_LEVEL_PACE` in
`src/rules/companion.ts`): level 2 when they join at hero level 4, level 10
beside a level 20 hero (it was hero level minus two, so 18). Their level
tables still run to 18; levels above 10 are not reached in play.

**The tuning hero is fully equipped for its level** (`scheduleGear` in
`src/balance/run.ts`, from `GEAR_SCHEDULE`): the +N weapon, armor and shield
as before, and now the worn magic items a player would have found in boss
chests: Cloak of Protection from 5, Stone of Good Luck from 7, Ring of
Protection from 10, Belt of Hill Giant Strength from 13 (in place of the
Stone), Belt of Fire Giant Strength from 16.

**Floors 4 to 20 are tuned by health lost per fight**, with
`src/balance/roomTune.ts`. For each of the 99 theme-and-floor pairings it
fights every room of a few generated floors once, from a rested party (the
expert scripted hero with a Blink Dog), and searches:

1. the room budget, until an ordinary room costs the hero about 21% of its
   hit points on average (24% from floor 11);
2. the boss-room scale, until the boss room costs about 42% (47% from floor
   11, 54% on floor 20); another boss of the theme is tried only when the
   current one cannot get within 12 points.

It is built to be fast: one pass, about 25 ordinary fights and 12 boss fights
per measurement, 819 measurements in all, **2 minutes 36 seconds** on four
shards:

    ROOM_TUNE=1 npx vitest run src/balance/roomTune --disableConsoleIntercept

Each shard appends rows to `$TEMP/roomTune.jsonl`; write their `budget`,
`boss` and `bossScale` into `src/rules/encounterTable.ts`. Floors 1 to 3 are
not touched (no companion there; they were fitted on the real engine).

It was last run after legendary actions went in (3 minutes 1 second, 854
measurements). The per-fight targets read about 12 points harder on real
whole floors than intended, so after the pass every tuned budget is
multiplied by 0.88 before it is written to the table: keep doing that until
the loss targets in `ROOM_TUNE` are themselves corrected.

One real whole-floor check of the fixed run followed (24 runs a floor, about
20 seconds): 4: 58%, 5: 42%, 6: 42%, 7: 83%, 8: 33%, 9: 71%, 10: 92%,
11: 54%, 12: 88%, 13: 71%, 14: 75%, 15: 54%, 16: 71%, 17: 54%, 18: 63%,
19: 88%, 20: 88% (average 66%; targets 75% to floor 10, 67% to 19, 58% on
20). Deaths split evenly between bosses and ordinary rooms (69 each), where
before nearly every death was in an ordinary room. At 24 runs a floor's rate
moves by 10 to 20 points between seed sets, so single floors are not known
better than that; floor 8 (the hold's boss caused 12 of its 16 deaths) is
the one to look at in play. The off-run pairings were not checked on whole
floors.

Known limits:

- Budgets act in steps: a small change can drop a tier of monsters from the
  cast, so some pairings cannot land near their target.
- The companion still goes down in about seven fights out of ten at these
  settings.
- `predictClear` in `src/balance/rooms.ts` (the attrition model) reads about
  10 points easier than real floors now; its `lossScale` was calibrated with
  the stronger companion and has not been redone.
- The slower, more exact tools are still there but are not part of the
  normal pass: `ROOM_TUNE_POLISH=1` (budget against a pooled clear rate) and
  the whole-floor fit (`FIT=1 ... src/balance/floorFit`).

## Floors 4 to 20: the themes

Every floor now has a theme. Nine themes beyond the first three exist end to end except for play:

- **Flooded Sewers, floors 4 and 5.** Generator `src/gen/themes/sewers.ts`
  (channel tunnels, wet and dry chambers; set pieces sluice, flooded hall,
  grand cistern), look, grate and pipe props, ambience, eight SRD monsters.
  Bosses: Ochre Jelly, Green Hag.
- **Fungal Caverns, floors 6 and 7.** Generator `src/gen/themes/fungal.ts`
  (the warrens cave recipe with its own dressing and a grove set piece),
  look, giant mushroom prop, ambience, seven SRD monsters. Bosses: Chuul,
  Shambling Mound.
- **Bandit Hold, floors 8 and 9.** Generator `src/gen/themes/hold.ts` (a fort
  of furnished rooms: barracks, mess, stores, armoury; set pieces training
  yard, great hall, stockade), look, six props (bunk, table, weapon rack,
  banner, palisade, dummy), ambience, seven SRD humanoids on tinted hero
  rigs. Bosses: Tough Boss, Gladiator.
- **Sunken Library, floors 10 and 11.** Generator `src/gen/themes/library.ts`
  (bookshelf rows that make aisles and block sight, flooded rooms; set
  pieces rotunda, grand stacks, drowned wing), look, five props (bookshelf,
  desk, lectern, book pile, candelabra), ambience, eight SRD monsters.
  Bosses: Mage, Shield Guardian.
- **Foundry, floors 12 and 13.** Generator `src/gen/themes/foundry.ts` (the
  depths' platforms and bridges with workshop dressing), look with a lava
  surface in place of the chasm, four props (forge, anvil, crucible,
  ingots), ambience, thirteen SRD monsters from CR 1/2 to CR 9. Bosses:
  Fire Giant, Clay Golem.
- **Ice Caves, floors 14 and 15.** Generator `src/gen/themes/ice.ts` (the
  cave recipe, frozen: water is drawn as ice), look, ice spike and snow
  drift props, ambience, ten SRD monsters from CR 1/2 to CR 13 in
  `src/data/monsters/ice.ts`. Bosses: Remorhaz, Adult White Dragon.
- **Overgrown Ruin, floors 16 and 17.** Generator `src/gen/themes/ruin.ts`
  (crumbled rooms stepping up a hillside; set pieces sunken garden, grove,
  broken hall), an outdoor moonlit look, four props (gnarled tree, bush,
  vines, fallen column), ambience, fourteen SRD monsters from CR 1 to CR 15
  in `src/data/monsters/ruin.ts`. Bosses: Storm Giant, Adult Green Dragon.
- **Hell-touched Vault, floors 18 and 19.** Generator
  `src/gen/themes/hell.ts` (a descending prison over lava: barred cells,
  shrines, pits; set pieces chain pit, trench, summoning hall), look with
  lava, three props (altar, iron bars, sigil), ambience, thirteen SRD
  fiends from CR 1 to CR 19 in `src/data/monsters/hell.ts`. Bosses:
  Marilith, Balor.
- **Dragon's Lair, floor 20.** Generator `src/gen/themes/lair.ts` (the cave
  recipe, scorched, with a hoard that thickens toward the boss), look with
  lava cracks, gold pile and dragon bones props, ambience, nine SRD
  monsters from CR 1/8 to CR 24 in `src/data/monsters/lair.ts`. Boss: the
  Adult Red Dragon (CR 17). `docs/DESIGN.md` still says Young Red Dragon
  (CR 10), which is in the data as a tough regular; the Ancient Red Dragon
  (CR 24) is there too. Which one ends the game is the owner's call.

Per-floor casts and bosses are in `ENCOUNTER_TUNING`. See the floors at
`/dev/render-preview.html?gen=1&theme=sewers&depth=4`, `...theme=fungal&depth=6`
`...theme=hold&depth=8`, `...theme=library&depth=10`,
`...theme=foundry&depth=12`, `...theme=ice&depth=14`,
`...theme=ruin&depth=16`, `...theme=hell&depth=18` and `...theme=lair&depth=20`.

Three **outdoor themes** are not on the fixed run. Each can stand in for a
floor in a depth range (`ALTERNATE_THEMES` and `themesForDepth` in
`src/core/themes.ts`) once runs are randomized, and each has monsters and
bosses across that range. Generators are in `src/gen/themes/outdoor.ts`;
the renderer draws their walls as vegetation (`wallStyle: 'foliage'`) or
their chasm as open sky (`look.sky`).

- **The Wildwood** (`forest`, floors 1 to 10): clearings joined by paths,
  with trees, logs and standing stones. `...theme=forest&depth=3`.
- **The Drowned Fen** (`marsh`, floors 3 to 14): islands in standing water,
  half of every channel flooded, reeds on every shore. `...theme=marsh&depth=6`.
- **The Windswept Heights** (`peaks`, floors 5 to 18): the platform recipe
  as mountain ledges over open air. `...theme=peaks&depth=9`.

What is missing before `MILESTONE_FLOORS` can go past 3:

- **Fighter levels 4 to 20** (in `src/rules`, after the spell-engine branch).
- **Models.** The sewer, cavern and library monsters use tinted stand-ins from rigs we
  already ship (each has a `TODO model:` comment in `src/data/monsters.ts`
  naming the intended free model). Fetching needs `tools/assets/fetch.mjs`
  on a machine that can reach poly.pizza. The hold's humanoids are tinted
  hero rigs as planned; three still want a weapon or shield prop.
- **Balance.** Encounter budgets from level 4 are the untuned SRD figures and
  rooms on floors 5 to 13 come out over them. Tune with `src/balance` once the
  hero can reach those levels.
- **Casts follow the hero's level.** Nothing is listed per floor. A floor
  fields up to four kinds (`maxCastSize`, sampled per floor) of its theme's
  ordinary monsters that it can afford (XP at most `castBudgetFactor` times
  the level's room budget) and has not outgrown (CR at least
  floor(depth / 4), `minCrPerDepth`). Its boss is a boss-role monster of
  the theme whose CR fits the depth (`bossCrBand`); `bossByDepth` scripts
  the fixed run's order. All in `ENCOUNTER_TUNING`.
- **Every theme has monsters for other depths.** 42 tougher SRD monsters
  for the first seven themes live in `src/data/monsters/tough*.ts`, and
  each newer theme is given a wide CR range from the start. On the fixed
  run most of them are never placed; they are there for randomized runs.
- Monster features the engine cannot express yet were dropped or simplified
  (grapple and swallow, Split, Engulf, shape-shifting, auras, flying, Parry
  and other reactions, most spell lists); each is noted in a comment above the monster.

The monster AI never takes bonus actions, so the Priest's healing word is in
the data but will not be used until it does.

Stat blocks were transcribed from the SRD 5.2.1 text; a clean plain-text copy
is in the owner's `dnd_combat` repository (`SRD_CC_v5.2.1.txt`).

## How floors 4 to 20 are going: the quick party model

`src/balance/model.ts` estimates every floor before the real hero can reach
it. The floors and monsters are the real ones; the party is a model (a basic
sword-and-shield Champion Fighter at the floor's level, optionally with a
Fighter ally some levels lower) and combat has no grid. Run the table with:

    BALANCE_MODEL=1 BALANCE_ALLY=2 npx vitest run src/balance/model.test.ts --disableConsoleIntercept

The Fighter's progression from level 1 to 20 (proficiency bonus, attacks,
feature uses, critical range, feature names and summaries, engine flags) is
data in `src/data/fighter.ts`, checked against the SRD class table. The model
reads it, and it is written to be what `src/rules/classes.ts` extends its
Fighter from when levels 4 to 20 are built: `features` maps to
`ClassDef.features`, the uses columns to `resourcesAt`, `flags` to `flagsAt`.
The model's own assumptions (ability scores, gear by level) are in
`fighterAt` in `src/balance/model.ts`, not in the data.

Calibration against the real engine's solo hero on floors 1 to 3 (90 / 75 /
70% first-attempt clears): the model gives about 65 / 84 / 93%, so read it
for trends, not exact rates.

The owner has said the game will eventually give the hero an ally. Nothing in
the rules engine has one yet, and floors 1 to 3 are tuned for a solo hero;
treat "hero plus an ally about two levels lower" as the target when choosing
casts and tuning floors 4 and deeper.

Floors 4 to 20 were re-tuned on 26 November 2026 for a hero with an ally two
levels lower (they had been 93 to 100% clears even solo). In
`ENCOUNTER_TUNING` (`src/rules/encounters.ts`), from floor 4 on:

- rooms hold up to 5 monsters (6 from floor 10) and at least 3;
- a theme's lesser bosses join the regular cast as elites
  (`eliteBossFromDepth`, `eliteBossCr`);
- monsters worth under 12% of the floor's budget drop out of the cast
  (`castFloorFactor`);
- bosses bring escorts (always, and up to 3, from floor 6; 4 from floor 10);
- the room budget and the boss come from a generated table, per theme and
  per floor (next section).

Twenty more SRD monsters (CR 4 to 21: metallic dragons, genies, golems,
devils, Lich, Mummy Lord, Rakshasa and others, in
`src/data/monsters/deepDragons.ts` and `deepRegulars.ts`) and wider theme
tags on existing ones give the thin themes (hold, library, foundry, ice,
fungal) regular monsters near the hero's level.

Floors 1 to 3 are untouched: same casts, same real-engine clear rates.

Model table for the fixed run, hero plus ally, 300 runs per floor
(first-attempt clears): 4: 75%, 5: 64%, 6: 73%, 7: 73%, 8: 70%, 9: 72%,
10: 76%, 11: 61%, 12: 65%, 13: 74%, 14: 64%, 15: 83%, 16: 68%, 17: 62%,
18: 88%, 19: 65%, 20: 77%.

Read these with care:

- The model is rough (see the calibration above), and the rates move in
  steps, not smoothly: a small budget change can drop a whole CR tier from
  the cast and swing a floor by 30 to 50 points. Re-tune against the real
  engine once the Fighter can reach these floors.
- Deaths come mostly from the rooms, not the boss: two fighters arriving
  rested kill a single boss in about three rounds, escorts or not. Making
  bosses the main danger needs boss mechanics (legendary actions, lair
  effects), which the engine does not have.
- These floors assume the ally; they were not measured for a solo hero.

## Randomized runs: in use

The owner wants runs to vary: not the same themes on the same floors every
time. The game now takes each floor's theme from `planRunThemes(runSeed)`
(`src/game/runPlan.ts`); floors 1 to 3 keep their fixed themes. Dev URL
parameters reach any floor: `?depth=1..20`, `?theme=<id>`, `?peace=1`
(monsters never start a fight) and `?reveal=1`.

- **Which theme goes where.** `planRunThemes(runSeed, { fixedFloors })` in
  `src/core/themes.ts` returns the 20 themes of a run. A theme stays one or
  two floors, is never used twice, only lands on floors inside its
  `THEME_RANGE`, and floor 20 is always the lair. `fixedFloors` (default 3)
  keeps the first floors on the fixed themes, because floors 1 to 3 are
  tuned against the real engine on those themes.
- **How a theme populates at any depth.** `THEME_TUNING` in
  `src/rules/encounterTable.ts` holds a room budget and a boss for all 109
  theme-and-floor pairings a run can produce. `buildEncounters` uses the
  entry for the plan's theme and depth, and falls back to `budgetByLevel`
  and `bossByDepth` only where there is none (floors 1 to 3 on their fixed
  themes). From floor 4 on those two fallbacks are no longer used.
- **Where the table comes from.** `src/balance/tune.ts` picks each boss by
  rule (`bossFor`: the theme's strongest boss with CR at most the floor,
  taking turns with the runner-up on even floors so two floors of a theme
  differ) and searches budgets with the party model for about 68% clears
  (75% solo on floors 1 to 3). Regenerate after changing monsters or
  encounter rules; it prints the table to paste into `encounterTable.ts`:

      BALANCE_TUNE=1 npx vitest run src/balance/tune.test.ts --disableConsoleIntercept

  (`BALANCE_TUNE=hold,ice` re-tunes only those themes. The whole table takes
  about 20 minutes on four cores when split into four runs by theme.)
  95 of the 109 entries land between 55% and 82% in the model; each entry
  records its figure as `modelClear`. The outliers are where rates jump in
  steps.
- **Seeing one.** The preview takes `?run=<seed>`: `,` and `.` then walk
  that run's floors.
- **To switch the game over** (in `src/game`, the laptop's territory):
  replace `themeForDepth(depth)` in `floorSession.ts` and `hubFlow.ts` with
  `planRunThemes(run.runSeed)[depth - 1]`. Nothing else needs to change;
  saves keep working because the plan is a pure function of the run seed.
- Alternates on floors 1 to 3 (forest on 1 to 3, sewers or marsh on 3, and
  the fixed themes swapped around, all only with `fixedFloors: 0`) are tuned
  with the model's solo hero, which is the model at its least reliable.
  Check them on the real engine before letting runs randomize those floors.

## The Drowned Temple (`drowned`, 2 December 2026)

The sixteenth theme, for randomized runs (`THEME_RANGE` 10 to 16, home floor 13 for the audit and the preview; the fixed run is unchanged). Half-flooded
temple halls: water is a walkable, slow Water cell (cost 2) and every room keeps a dry way through.

- **Generator** `src/gen/themes/drowned.ts`: the crypt lattice like the library. Rooms: narthex (entrance), nave (a channel down the long axis, pillars
  along both banks), cloister (ring of pillars round a tide pool), flooded hall, vault (treasure), sanctum (boss: raised dais, moat, dry cross-walk). One set
  piece a floor: tide hall, sunken court, colonnade. `...theme=drowned&depth=13`.
- **Look** `LOOKS.drowned`: teal-grey limestone, dark water, cyan accents; liquid kind `tide` (new in `liquid.ts`: caustics and a faint glow); dressed walls,
  so the hangings work (the tidal set, weighted double: kraken pearl, sunken colonnade, wave shield, scales and bell; and the eldritch set: jellyfish, tentacle moon, eyes, loop stair, lone door, inverted city); decals: moss patch (algae), dust rubble, silt algae, barnacle crust, kelp tangle, silt streak and a broken mosaic (heavier in the boss hall); rugs: wave mosaic (boss, landmark, room), reed mat, round reed mat and the seaweed net. Music: Debussy Arabesque 1, Chopin Prelude 15, Schubert Impromptu D 899 No. 3. Ambience: a swell, hollow stone, drips, a deep bell.
- **Props** (`src/render/propsTheme/drowned.ts`, code-built, no models): `coral`, `kelp`, `shell_pile`, `anchor`, `sunken_altar`, `drowned_statue`,
  `giant_clam` (glows), `glow_anemone` (a light), `sunken_chest`, and the landmark `lm_drowned_shrine` (glowing orb above a ring of pillars). Shell piles and
  kelp are dropped first under the tablet triangle cap (`PROP_DROP_ORDER`). Vignettes: reef, wreckage, tidepool, drownedshrine; purposes reef, wreck,
  sanctuary, tidepools.
- **Cast** (existing monsters that gained the theme): merrow, sea hag, crocodile, giant crocodile, water elemental, chuul, wraith, ghost, specter,
  hydra, young bronze dragon, dread captain, aboleth. Escort extras: crocodile, merrow, sea hag, specter. Bosses (`THEME_TUNING.drowned`): 10 dread
  captain, 11 aboleth, 12 dread captain, 13 aboleth, 14 aboleth, 15 dread captain, 16 aboleth. The aboleth also stays the marsh 10 boss. The dread captain, new as a floor boss, got a creature bane (`CREATURE_BANES`: Potion of Resistance (Force) for the broadside, Heroism for the rally).
- **Balance** (kit a, expert hero + Blink Dog, boss kits natural, `measureFloor` with `theme: 'drowned'`): budgets scanned at several multipliers on
  seeds 4000 + depth, then checked on seeds 9000 and 12000 (40 runs a cell). The quick model's first guesses were far too hard for the water cast on
  floors 10-13 and far too easy on 14-16 (CR 5 monsters against a level 14 hero), which is why hydra and young bronze dragon joined the cast.

## Floor detail: in use

Every theme has a `detail` block in `src/render/themeLooks.ts` (`FloorDetail`), drawn by `src/render/floorBuilder.ts`:
- **Slabs:** tiles split into slabs with joints; `joint` tints them (moss in the sewers, frost in ice). Earth, cave and outdoor themes have no slabs.
- **Cracks:** a dark core and a chipped rim, more likely near walls and heavy props, scaled by `crackRate`. `glow` draws the core unlit: magma in hell, heat in the foundry, a faint teal in the fungal caves.
- **Grime and shadows:** wall-foot grime and prop contact shadows go on one multiply-blended decal mesh.
- **Clutter:** with detail on, rubble and bones are flat, dulled and offset, so they don't read as interactable.
- **Organic cracks:** each crack is a random walk that tapers to a hairline, with forks and a jagged rim. Sizes: about 55% hairlines, 33% medium, 12% long double-forked fissures. Cracks stay inside their tile; letting fissures cross into the next floor tile is a possible next step.

## Stealth and surprise

Automatic, once per encounter, before Initiative (`src/rules/stealth.ts`,
wired in `CombatController.begin`; `CombatApi.begin` takes the result so the
engine stays headless). The hero rolls Stealth (Dex + proficiency if trained;
Disadvantage in armor with the Stealth property) against each monster's
passive Perception (`MonsterDef.passivePerception`, else 10 + Wis). Every
monster it equals or beats is Surprised (Disadvantage on Initiative); beating
all of them opens the fight unseen: Advantage on the hero's first attack, which
ends it (as does casting a spell). If every fresh monster is an ambush type (a
lurker, or a printed `stealth` bonus), they roll Stealth and the lowest roll
counts against the hero's passive Perception (one clumsy member gives the
group away); on a success the hero and the companion are Surprised (and the
hero is not unseen). Bosses are always alert: a boss encounter has no contest
at all. The balance harnesses (`src/balance/rooms.ts`, `floor.ts`) roll the
same contest via `contestBeginOptions`. Measured: a Dex archer with the
criminal background opens unseen in about 58% of non-boss fights and a heavy-armor
fighter in about 19%; ambushes are tried in about 15% of fights and succeed in
about 3% (trained Perception). The 24-run real-floor check moved from 66% to
70% average clears (floors 4 to 20), on target, so no retune. Only the hero rolls; monsters that have
already fought the hero on the floor are not contested again. This replaced
the old lurker house rule (advantage on a lurker's first attack when it started
out of sight). The initiative strip marks Surprised creatures through round 1.
The balance harness calls `begin()` without options: no contest there yet.
No Expertise or Observant exists in the rules, so neither feeds the numbers.

## Chest items: every chest holds one

`chestLoot` (`src/rules/character.ts`):
- **One item per ordinary chest:** always at silver or gold, 60% at bronze, none when forced. Gold is still split across the floor's chests; items are not.
- **Magic finds:** from floor 4, each chest rolls its own (12% at silver).
- **Consumables otherwise:** 40% (`CHEST_RULE.healingShare`) a healing potion of the depth's strongest kind; otherwise another potion or oil, one family drawn evenly (`elixirsAt`). The cheap bottled spells appear from floor 1 in chests (floor 2 in shops).
- **Boss chest:** may hold magic from floor 3 (`ITEM_GATING.bossChestMagicMinDepth`), so the run's first +1 weapon or shield comes from the third boss.
- **Measured per ordinary chest:** floors 1–3 about 0.65 healing potions and 0.6 other potions, no empty chests (before, 55–64% held only coins).
- **Tuning harness:** it still treats every chest item as a healing potion, so it doesn't see the extra items in multi-chest rooms or floor 4+ finds. The real game is a little more generous than the tuning model there.

## Companion from floor 2, with a name

- **Join level:** `COMPANION_JOIN_LEVEL` is 2. The companion is chosen in the hub after floor 1 (with a short intro line), at companion level 1; levels run half the hero's as before. Floor 1 is the solo floor.
- **Names:** `CompanionState.name`, sanitised to 20 characters. It is set in the hub picker, used as the creature's name in combat, logs and the HUD, shown as "Name (Species)" in the inspect panel, and kept through saves, rests and level-ups.
- **Floors 2-3 retune:** retuned for hero plus companion with the fight-based tuner (`ROOM_TUNE_MAX_DEPTH=3`, polished, about 30 s per pass). Changes:
  - Boss candidates on floors 2-3 are capped at CR (depth - 1); the CR 3 Green Hag swung between trivial and fatal.
  - The boss escort chance on floors 2-3 is now 0.8 (was 0.5 and 0.2), so the boss room stays the floor's peak.
  - Kit a with a Blink Dog clears floors 1-3 on the first try about 84%, 87% and 77% of the time (target 85%).
- **Tests:** the solo floors 2-3 balance tests now bring a companion.
- **Unchanged:** floors 4-20 tuning.

## Companions disperse at 0 HP

- **At 0 HP** the companion disperses: log line "<Name> is dispersed.", a "Dispersed" float, the `companionDown` sound and a fade, and it leaves the board (no death saves, not targetable, out of the initiative). The old stand-up-at-1-HP rule is gone.
- **No heal after a fight:** `syncCompanion` stores its HP as it is; a dispersed one keeps 0 HP and `CompanionState.dispersed: true` (saved; old saves load as present).
- **Away until a long rest:** not placed on the floor, not in fights, not following the hero. A rest site's long rest and every hub visit bring it back at full HP with its uses ("<Name> returns"). A short rest heals a present companion to full (and no longer spends its hidden Hit Dice) but never brings one back.
- **Rest preview / adviser:** a long rest shows "<Name> returns" and is never "wasteful" while it is away; a short rest shows the heal to full. The HUD shows "Dispersed — returns on a long rest".
- **Floor retry:** unchanged; the floor-entry save holds the companion as it entered.
- **Recall hook:** `canRecall(pc)` in `src/rules/companion.ts` returns false. Casters (spell slot, Find Familiar), paladins (Find Steed) and rangers will use it later.
- **Balance harness** follows the same rules (`src/balance/floor.ts`, `rooms.ts`; `run.ts` hub rests). A dispersed companion also makes the scripted hero take a rest site. Companion durability has not been retuned for this.

## Early floors: variety, pacing and the floor 1-3 retune

- **Monster pools:** existing monsters were added to themes they fit (depths, library, ruin, hold, foundry, ice, peaks). Six new SRD monsters: Bandit, Guard, Cultist, Swarm of Bats, Animated Flying Sword (uses a bat stand-in model) and Grimlock. Non-boss CR 2 or lower: depths 3 to 13, ruin 2 to 10, library 2 to 8, hold 5 to 11.
- **Mixed groups** (`pickGroup`, `GROUP_TUNING`, `src/rules/encounterTemplates.ts`):
  - A leader plus followers of other kinds, with a ranged unit behind a melee screen when possible.
  - Per-theme templates.
  - Kinds already used on a floor are weighted down.
  - Weights are tilted so XP per room stays as before.
- **Pacing:**
  - Floors 1-3 have 4-5 fight rooms (`EARLY_MAIN_COMBAT` in `src/gen/graph.ts`), with smaller combat budgets (`combatFactorByDepth`).
  - Rest sites follow at least 2 fights each (`src/gen/rest.ts`).
  - Total floor XP is about the same.
  - Passage patrols were not built: passages are not rooms, and fights trigger per room.
- **Swarm rooms (HOUSE RULE, `src/rules/swarm.ts`, `SWARM_TUNING`):** about one ordinary combat room in six, from floor 2, never the boss or entrance room, at most two a floor, holds 5 to 10 weak monsters instead of one to four.
  - Members: of one kind (a second related kind may take up to a third of the places), CR from 1/8 up to half the floor's strongest cast monster, XP not above the allowance, a type that comes in crowds (humanoid, beast, undead, fiend, monstrosity, fey, dragon; no lone fey, oozes, constructs; never Large), and able to hit the hero's expected AC (`expectedAc`, 19 on floors 1-2 up to 26) on at least 20 percent of rolls. Examples: warrens goblin minions and giant rats, crypt and depths skeleton ranks and cultists, sewers and marsh giant rat swarms, depths stirges, library imps, hold and sewers pirate crews. Themes with no weak kind (hell, lair, foundry, ice, peaks at most depths) get none; floors above 9 hardly ever qualify (their weak monsters cannot hit AC 23+).
  - Budget: the ordinary room's budget x the SRD crowd multiplier (3-6 monsters x2, 7-10 x2.5; reference x1.5 for a normal room), times `budgetByDepth` ([1, 0.5, 0, 1]: half on floor 2, no swarms on floor 3 where the balance test's "boss is the deadliest room" check has no spare room), and a swarm must spend at least half its allowance (`minFill`). The ordinary group is still rolled and then replaced, so every other room of the floor is the same with swarms on or off; the swarm uses its own dice (`fork('swarm:<room>')`), so it is deterministic by seed.
  - Room: a formation has only 3-6 monster slots, so the crowd stands on `extraSwarmCells`: free floor cells of the room nearest the formation (no props, spawns, doors, stairs, rest sites; elevation within one step), at most one member per two free cells of the room. `PlacedMonster.swarm` marks them; `dressEncounters` now also treats real monster cells as taken.
  - Switch: `SWARM_TUNING.enabled = false` (or `chance: 0`) restores the old floors exactly.
  - **Pack Tactics counts in the hit check** (`swarmHitChance`): a kind with the `packTactics` trait uses `1 - (1 - p)^2` against `minHitChance` (a crowd always has an ally next to the target). SRD 5.2.1 audit of the bestiary found Pack Tactics and the Prone bite already right (wolf, dire wolf, winter wolf, hell hound, giant rat, kobold warrior, hobgoblin warrior, giant vulture); no monster data changed. Absent from the bestiary though SRD 5.2.1 has Pack Tactics: jackal, hyena, lion, blood hawk. Effect (20 seeds per theme and depth, combat rooms that are swarms): forest 1.6 to 4.3 percent (giant vultures), peaks 0 to 4.5 percent (vultures); depths 4-6 5.0 to 7.5 percent, 7-9 4.3 to 5.2 percent, all else unchanged (floors 10+ still none: hell, lair, foundry, ice, ruin, hold, fungal stay at 0). Balance (12 runs, kit a, four classes, floors 4, 6, 9): identical to before; 12, 16, 19 unchanged by construction. Balance test passes.
  - **Group initiative** (`GROUP_INITIATIVE_MIN` = 4 in `src/rules/combat.ts`): four or more enemies of one kind roll one Initiative d20 and act as a block (SRD allows it). The HUD strip (`collapseCrowds` in `hudModel.ts`) shows such a run as one tile with a count badge (`HudInitiativeEntry.count`).
  - **Pacing:** the enemy round was already capped (`ENEMY_ROUND_BUDGET_MS` 5500, animations overlap in a crowd). Measured in the browser at normal speed with 7-8 rats on a phone-width and a 1920x1080 screen: one enemy round 3.2-4.4 s. The log still has one line per attack (it does not group lines).
  - **Balance** (first-attempt clear rates, kit a, 40 runs per floor, shield Fighter / Paladin / Ranger / Wizard Knight, off to on): floor 2 83/83, 83/83, 48/53, 83/85; floor 4 55/60, 60/65, 85/83, 50/53; floor 5 53/55, 55/60, 85/83, 33/38; floors 3, 6, 7, 9, 12, 16, 19 identical (no swarm in the sampled runs or none that bites). Overall mean change under 1 point. Floors 2-3 first showed a drop with a full budget (floor 3 Fighter 88 to 69), hence `budgetByDepth`. Scratch scripts: `swarm_fit.ts` (measureFloor off/on), `swarm_bal.ts` in the session scratchpad, not in the repo. Not done: elite plus minions and pairs of heavies.
- **Heavies:** on floors 1-3 a monster at the floor's CR also counts against `maxOverLevel` (`heavyAtLevelUpTo`). This allows one heavy per group: two CR 2s on floor 2 had killed the hero about half the time.
- **Retune:** floors 2-3 were retuned with everything in, including companion dispersal and the level 1 AC fix. Crypt 2 and depths 3 were hand-set against the run harness.
- **Measured:**
  - Floors 1-3 (kit a with a Blink Dog), first-try clear rates over two seed sets: 0.82-0.86, 0.87-0.90 and 0.81-0.85. The boss is deadlier than ordinary rooms on each floor.
  - Floors 4-20, real-floor check: 66.2% average.

## Collars of Protection (28 November 2026)

Our own homebrew item (not SRD): a wondrous item only the travelling companion wears. Collar of Protection +1 (uncommon), +2 (rare) and +3 (very rare) give +N Armor Class and +N to saving throws, like a Ring of Protection; the +2 and +3 collars also give resistance to one damage type (acid, cold, fire, lightning, necrotic, poison, radiant, thunder, force or psychic), drawn at random when the collar is found. Item ids are generated: `collar_of_protection_1`, `collar_of_protection_2_<type>`, `collar_of_protection_3_<type>` (`companionOnly: true` on the item).

- **Slot.** `CompanionState.collar` (an item id). `createCompanion` adds the AC, the save bonus and the resistance. The collar stays through rests, level-ups, dispersal and sync. The hero cannot wear one (`canEquip` refuses; its passives never apply from the pack), and shops never sell one.
- **Hub.** The Companion section shows the worn collar with Take off, and the collars in the pack with Equip on companion (`equipCollar` / `removeCollar` intents; equipping over a collar returns the old one to the pack). Choosing a different companion returns the collar to the pack. In the pack a collar reads "Worn by your companion". The HUD companion panel and the inspect panel name the collar.
- **Saves.** `collar` is optional and checked on load (it must be a real collar id; otherwise it is dropped and the companion kept).
- **Finds.** Collars are part of the wonder pools, so they come from ordinary chest finds and boss chests by rarity (uncommon from floor 4, rare from 9, very rare from 15). The draw counts a collar once per tier and then picks the resistance with the seeded rng, so ten resistances do not crowd the pool. With a hero fit, a collar weighs high (8) when the companion's (and the pack's) best collar is lower or there is none, and about zero (0.02) when equal or better; `lootFitFor(pc, companion)` takes the companion for this.
- **Balance harness.** `GEAR_SCHEDULE.collar`: the companion wears a +1 collar from floor 6, +2 from 11, +3 from 16 (`scheduledCollar`, `withScheduledCollar`; the +2 and +3 use a fire collar as representative). Applied in `arriveAt` (floor fit and room fit), `balance/run.ts` and the default party of `simulateFloor`. Companion hit points have not been retuned for it yet.

## Half-caster foundation (28 November 2026)

Shared machinery for Paladin and Ranger; no class uses it yet (tests use a test-only class, `src/rules/testing/halfCasterClass.ts`). Everything is declared on the `ClassDef` (src/rules/classes.ts), never in the engine.

- **Spell slots.** `spellSlots: HALF_CASTER_SLOTS` (src/data/spellSlots.ts; row `level - 1` is `[level 1 slots, level 2 slots, ...]`). They become the resource pools `slot1`..`slot9` (long rest), filled by `classResources(def, level)`, spent with `src/rules/slots.ts`. The HUD shows them as pips ("I ●●○ II ●") and keeps them out of the plain resource list. A spell action with `slot: { level }` spends the lowest unspent slot of at least that level (a higher one only when the lower ones are gone). Magic Initiate spells still use their own once-per-long-rest pools.
- **Fixed prepared spells.** `castingAbility: 'cha'` and `preparedSpells: [{ level, spellId, bar? }]`. The spell must be in `IMPLEMENTED_SPELL_IDS` (src/rules/spells.ts). Level 1+ spells are cast with slots; `bar: true` puts the action on the bar, otherwise `menu: 'more'` puts it under the "More" menu. Save DC and attack come from `casterFor(castingAbility)`. The creation screen lists them in the class bullets, the level-up preview names new ones.
- **Auto riders.** A feature carries `rider: RiderDef` (src/core/types.ts): `{ id, name, spell?, trigger, cost: 'bonus', slot?: 'lowest' | 'highestOnCritBoss', slotLevel?, freeUses?: pool id, effect }` with `effect` either `{ kind: 'smiteDice', dice, perSlotLevel, damageType, versus?, versusDice? }` (Divine Smite: dice now, after a melee weapon hit) or `{ kind: 'mark', dice, damageType, unbreakable? }` (Hunter's Mark: bonus action, concentration, extra dice on every weapon hit against the quarry, the mark moves when it dies). A later feature with the same `id` replaces the rider (a bigger die). `freeUses` names a pool from `resourcesAt` that is spent before any slot. The decisions are pure (src/rules/riders.ts: `smiteCast`, `markCast`, `trivialFight`); the engine plays them (combat.ts, `riders` on the hero creature), so the balance harness and the bot get them for free. The hook `markUnbreakable` (a `flagsAt` flag, or `unbreakable: true`) stops damage from breaking the mark.
- **Policy.** `PlayerCharacter.riderPolicy[riderId]` is `'smart' | 'always' | 'off'` (default smart), saved with the hero. The HUD shows one chip per rider ("Smite: Smart"); a click cycles it (`setRiderPolicy` intent). Smart smite: crit, boss, elite, a `versus` type, or a likely kill of a non-minion; keeps the last slot unless crit or boss; free use first, lowest slot, highest on a crit against a boss. Smart mark: skips a fight of minions (or one the hero ends in about a round) and never breaks another concentration. There is no manual Smite or Mark button: Off means never.
- **Expertise.** `expertise: [skills]` on a feature doubles the proficiency in those skills the hero is trained in (src/rules/expertise.ts): Stealth, passive Perception and Investigation, the disarm bonus, Haggling, the Intimidation DC.
- **Companion recall.** `recall: { slotLevel?, usesPool? }` on a feature. Between fights the party panel shows "Recall <name>" for a dispersed companion; it costs one use of `usesPool` while there is one, else the lowest slot of at least `slotLevel`, and brings the companion back beside the hero at full health (spent uses stay spent). `canRecall(pc)` and `recallCompanion` are in src/rules/companion.ts.
- **Effects.** New events `smite` and `mark` (set, move, hit, end); effects `smite` and `tether`, a `marked` entity state (the rotating rune, which follows the creature), the `hunt` colour, a `smite` float-text style. The render preview has `fx=smite`, `smite-crit`, `tether`, `mark-on`.

## Wizard Knight (fighter subclass, 29 November 2026)

An original subclass (not the SRD's) picked in `build.choices['subclass']` (`champion` default, `wizard_knight`; `?subclass=wizard_knight` on a dev start). `classFor(build)` (src/rules/classes.ts) returns the class resolved for the subclass: other subclasses' features and level choices dropped, `flagsAt(level, subclass)`, and `ClassDef.subclassCasting[subclassId]` (`castingAbility`, `spellSlots`, `preparedSpells`) in place of the class-level fields; `classCasting(def, subclass)` gives just the casting. Features: Spell Training (3, Intelligence, `THIRD_CASTER_SLOTS`, fixed list), Bonded Blade (3, flavour), Battle Magic (7, a cantrip replaces one attack: combat.ts `poolWeight`), Unbalancing Strike (10, disadvantage on the next save against the hero's spell until the end of the hero's next turn), Surge Step (15, free `surge_step` teleport of 6 cells after Action Surge, before the extra action; the HUD offers it right after the surge), Greater Battle Magic (18, a level 1 or 2 spell replaces two attacks). Spells are the implemented ones (see the section on level 2 to 5 spells). Shield is cast from a slot as a reaction.

## Level 2 to 5 spells for the casting heroes (29 November 2026)

Fixed prepared lists (all on the SRD 5.2.1 class lists; see `PALADIN_PREPARED`, `rangerClass.ts`, `WIZARD_KNIGHT_CASTING`). Paladin: level 5 Aid, Lesser Restoration, Prayer of Healing (out of combat only, `OUT_OF_COMBAT_ONLY_SPELLS`); 13 Death Ward, Aura of Life; 17 Greater Restoration (the SRD Paladin list has no playable level 3 spell, and no Aura of Vitality, Destructive Wave or Circle of Power). Ranger: 1 Longstrider; 5 Barkskin, Aid, Lesser Restoration; 9 Protection from Energy; 13 Stoneskin; 17 Greater Restoration (the SRD Ranger list has no Conjure Barrage, Lightning Arrow, Swift Quiver or Conjure Volley; Entangle, Spike Growth, Pass without Trace and Freedom of Movement are not in the engine). Wizard Knight: 7 Mirror Image, Misty Step; 10 Blur; 13 Haste; 16 Protection from Energy; 19 Greater Invisibility, Stoneskin, Fire Shield (plus the old damage spells). Buff spells carry `buff:<id>` (src/data/buffs.ts; `buffAllies:N` applies it to allies in range: Aura of Life); Misty Step is the `teleport` effect; Lesser and Greater Restoration end a condition (`castRestoration`); Protection from Energy picks acid, cold, fire, lightning or thunder from what hurt the hero or what the enemies deal. Upcasting: `ActionDef.upcast` (from `SpellDef.upcast`) scales dice, darts, rays and Aid only when the spell's own slot level is spent out (`upcastAction`). Between fights: `src/rules/partyHeal.ts` (Cure Wounds, Prayer of Healing, Lay on Hands on hero or companion; HUD actions `cast_heal:<spell>:<target>`), `topUpParty` (hero below 60%, companion below 50%, reserve of slots: Paladin 1 or 2, Ranger 1 unless free marks remain, dropped when a rest site is ahead) and `recallBetweenFights` are what the balance harness (floor.ts) does between fights. The bot (`spellPolicy.ts` `preBuffCommand`) buffs rounds 1 and 2 of a hard fight (boss, elite, leveled monster or 3+ enemies). Not modelled: Aura of Life's 1 HP for fallen allies, Prayer of Healing's short rest and once-per-long-rest limit, rooms.ts (an abstract hit-fraction model with no slots).

## Stage 1 classes and the late-floor retune (29 November 2026)

- **Stage 1 scope:** classes are Fighter (Champion), Fighter (Wizard Knight, our own subclass), Paladin (Devotion) and Ranger (Hunter). Species are Human, Dwarf, Elf, Halfling, Orc, Dragonborn, Tiefling, and the original fur folk Hopling (rabbit) and Whiskerfolk (cat).
- **Floors 11-20 eased:** `ENCOUNTER_TUNING.depthScale` is 0.7 there. Those floors had been tuned against the plate-and-shield Champion alone.
- **Clear rates on floors 11/14/17/20** (12 runs a floor; expect about 70% difficulty to land between the two columns):

  | Build | At 80% | At 65% |
  |---|---|---|
  | Shield Fighter | 79% | 81% |
  | Wizard Knight | 75% | 81% |
  | Paladin | 54% | 65% |
  | Fighter archer | 29% | 50% |
  | Ranger archer | 17% | 19% |
  | Ranger two blades | 6% | 12% |

- **Open:** the Ranger is still far behind. Its deaths are now mostly in boss fights, where it cannot ambush.
- **Harness switches** (`src/balance/floorFit.shared.ts`): `FIT_CLASS`, `FIT_KIT`, `FIT_POLICY`, `FIT_AC`.

## Runed weapons: druid runes and split rarity (29 November 2026)

- New runes (src/data/runedWeapons.ts): Thorn Whip (cantrip, no pull), Flame Blade (level 2, melee weapons only, one 3d6 fire strike), Moonbeam (level 2, one 2d10 radiant flash), Call Lightning (level 3, one 3d10 bolt) and Confusion (level 4, control rune, Wisdom save, repeat save each turn).
- Confusion is a new `confused` condition, handled in `startTurn` for every creature: d10 each turn, 1 wanders, 2-6 does nothing, 7-8 strikes a random creature in reach with its first melee attack (friend or foe), 9-10 acts normally.
- HOUSE RULE: spell and +N are rated apart (spell: cantrip/1 uncommon, 2-3 rare, 4-5 very rare, 6+ legendary; bonus: +1/+2/+3 uncommon/rare/very rare). Item rarity is the higher, one step up when both are equal and at least rare. DC and attack follow the spell. Each spell comes in its default bonus and one higher (ids add `_p<bonus>`), so the family is 450 items and the loot weight `runedShare` was halved.
- Measuring: the harness Ranger takes ice_knife, call_lightning, confusion (default bonuses).

## Runed armor, and runed charges are fights (29 November 2026)

- HOUSE RULE, runed armor (src/data/runedArmor.ts, "Runed <Armor> of <Spell>", 174 items, family `runed_armor`, ids `runedarmor_<base>_<buff>_p<bonus>`): the armor's one abjuration or illusion spell switches on by itself as each fight starts (combat.ts `runArmorRune`, after the precast and before initiative), for that fight only, with no action, concentration or button. One charge; 4 a floor (`RUNE_ARMOR_CHARGES`), refilled on entering a floor, 1d4 back on a long rest (`RUNE_REST_DIE`, cap 4). The pool shows in the HUD and the rest preview like a weapon's; the log says "Runed armor: Blur".
- Spells (all through the buff registry, src/data/buffs.ts): uncommon Blade Ward (-1d4 on attack rolls against you), Shield of Faith, Protection from Evil and Good, Armor of Agathys (5 temp HP, 5 cold to a melee attacker); rare Blur, Mirror Image, Aid (+5 max and current HP), Protection from Energy (the energy type the enemies deal most, else fire), Armor of Agathys at level 3 (15 and 15); very rare Greater Invisibility, Death Ward, Freedom of Movement (cannot be paralyzed or restrained). Added to spells.ts: Blade Ward, Armor of Agathys, Freedom of Movement (hidden from creation).
- Dropped: Stoneskin (transmutation in spells.ts, not abjuration), Globe of Invulnerability (every enemy spell would need a level check), and by request Shield, Invisibility, Sanctuary. Simplified: Armor of Agathys retaliates whether or not the temp HP last; Blur and Greater Invisibility ignore the "unless the attacker has blindsight or truesight" clause (the engine has no senses).
- +1/+2/+3 is an `acBonus` passive (not `magicBonus`, so the item stays a wonder in chests); rarity by `runeItemRarity`; priced by rarity alone. Each spell in its default bonus and one higher. Heavy armor (chain mail, splint, plate) exists only as +1 with uncommon spells; medium (hide, chain shirt, scale, breastplate, half plate) up to +2 and rare spells; light (padded, leather, studded leather) the whole range. Loot weight `runedArmorShare` times `armorLootWeight` (light and hide and chain shirt 1, scale/breastplate/half plate 0.4, heavy 0.15). Never sold.
- Runed WEAPONS now fire on the first hit with that weapon in a FIGHT (not each turn), 1 charge, 4 charges per floor (`RUNE_CHARGES`, `RUNE_AREA_CHARGES`), 1d4 back on a long rest. A held area rune (ally in the blast) spends nothing and can fire on a later hit. The preview says "already fired this fight".
- Tests: src/rules/runedArmor.test.ts (including the `confused` d10 outcomes).

## Caster screens and support casters (30 November 2026)

"Casters are a natural pairing with swarms, who block the hero's access to them." A support caster now hangs back behind a pack of weaker creatures.

- **Controller tactic** (`MonsterTactic` `'controller'`, `controllerCommand` in `src/rules/tacticAi.ts`; set in the data, nothing infers it): stands where its allies are between it and the hero and out of the reach of any enemy not screened from it (`controllerCell`, built on the leader's cell score; alone it positions like a caster), then each turn casts its best control or support spell before it attacks at all: single-target holds and commands and areas (`controlArea`: aimed to catch the most enemies and never a cell with an ally in it), Bane on up to three enemies, Bless on three allies, a free bonus-action attack (Spiritual Weapon). One concentration spell at a time (`_concentration`: a controller concentrating casts no second one, Spirit Guardians included). Spells are worth casting from 2 expected-damage units up (`CONTROL_MIN`); below that it shoots (ranged attacks only unless cornered) or, with nothing in range, holds its ground. Cornered it steps away when that provokes nothing (or after a free Disengage), else casts or strikes where it stands. The generic bonus-action pass skips controllers (they pick their own bonus spells).
- **Hero side:** the expert bot's target priority gives a controller +9 (caster +8) and any enemy that is concentrating +5 (a hit can break the spell); the companion's priority gives either +7. HUD badge "Controller" and a teaching hint.
- **Monster spells on shared engine code:** Bane and Bless (`castBane`, `applyBuffSpell`; a monster blesses itself and the two nearest friends), Command and Hold Person as before, plus: Faerie Fire (new condition `outlined`: advantage on attacks against it, and it ignores the target's invisibility; applies to every creature in the area, a hidden hero is revealed), a general rule that a monster action tagged `concentration:N` that applies a condition makes its caster concentrate and ends the conditions when the concentration ends (`holdSpell` in `combat.ts`: damage and a failed Constitution save, incapacity, death or the 10 rounds), `humanoidOnly` (Hold Person works on humanoids only: the hero yes, a Blink Dog no; enforced for the Cultist Fanatic and Spirit Naga), and `rechargeGroup:<name>` (several actions share one Recharge: one die for the group). Visuals: `faerie_fire`, `bane`, `bless`, `web`, `entangle` in `SPELL_FX` (a monster plays the look of an action whose id is in `MONSTER_SPELL_FX`), a violet lattice status mark for Outlined, and Restrained now shows the same shackle rings as Held.
- **Restored:** the Drider's Faerie Fire (bonus action, Recharge 5-6 shared with Web as printed, concentration; DC 14). Not restored: Darkness (no magical darkness in the engine; also dropped by the Imp, Night Hag and devils' at-will lists), Moonbeam (Druid; a lingering area the engine has no object for), Sanctuary, Lesser Restoration, Dispel Magic. Scanned every "Simplified ... dropped" comment: no other support or control spell that the engine can express was missing (Command, Hold Person, Entangle, Sleep, Charm and Hypnotic Pattern were already in).
- **New or changed SRD 5.2.1 casters** (stat blocks transcribed from the SRD text; `src/data/monsters/casters.ts`): **Priest Acolyte** (CR 1/4; Mace +4, Radiant Flame +4 at 60 ft, Divine Aid 1/Day as Bless or Healing Word; crypt, hell, hold; standard), **Druid** (CR 2; Vine Staff and Verdant Wisp +5 at 90 ft, Entangle 2/Day, Thunderwave 2/Day; forest, marsh, fungal; elite; Moonbeam, Longstrider, Animal Messenger and the utility spells dropped), and the existing **Priest** (CR 2) gets Bless back (Divine Aid 3/Day now shared by Bless and Healing Word, as printed) and the themes crypt and hell as well as hold. Controllers by data: Priest Acolyte, Priest, Druid, Cultist Fanatic, Drider and Spirit Naga. Models: the Priest's `mage_priest` (tinted, smaller) for the Acolyte and the Dryad's `mage_green` (tinted) for the Druid. All numbers are from the SRD 5.2.1 text (the session had it); the only ones not printed in the stat block are Healing Word's dice (2d4 from the spell plus the Wisdom modifier, +2 for the Acolyte) and the spell-area approximations (Entangle's 20-ft square as a 2-cell-radius sphere, Thunderwave's 15-ft cube as a 3-cell cone). Not added: the SRD Mage (already a floor boss in the data), Cultist (no spells in 5.2.1), Bandit Captain (no buff), Illusionist and Warlock (not in the SRD 5.2.1 stat blocks).
- **Template** (`src/rules/casterScreen.ts`, `CASTER_SCREEN`): about one ordinary combat room in eight (`chance` 1/8) from floor 3, never the boss or a swarm room, at most one a floor. The group is one controller (not a boss, CR no higher than the floor, worth at least `castFloorFactor` of the floor's budget) and 3 to 8 weaker creatures of the theme (minion or standard, a swarm family type, up to Medium, XP at most 60 percent of the caster's, able to hit the hero's expected AC on at least 10 percent of rolls). Priced like a swarm: caster XP + screen XP within the swarm XP cap for that many creatures (`swarmXpCap`, the SRD crowd multiplier), at least half spent, times `budgetFactor` (1) and `budgetByDepth` ([1]). Placement (`placeScreen`): walking distance from the floor entrance decides: the caster takes the formation place farthest from the way in (a back or high post among equals), the screen takes the places nearest the caster that are nearer the way in first (extra free cells next to the caster when the formation has too few). Own dice (`fork('screen:<room>')`) after the swarm roll, and the usual group is still rolled and counted for the floor's variety, so every other room is identical with the template on or off (a unit test pins this). `PlacedMonster.screen` marks the caster and the screen. Switch: `CASTER_SCREEN.enabled = false` (or `chance: 0`).
  - Where it can happen (survey, 12 seeds per tuned theme and floor): forest and marsh with the Druid (floors 5-8), crypt and hold with the Priest and the Fanatic (floors 5-9), library with the Spirit Naga (floors 11-15), ruin with the Drider (12-15). Measured at floors where the theme can field one (30 seeds a floor, about 6.5 combat rooms a floor): 43 to 55 percent of the floors have a screen room (forest 44, crypt 50, marsh 43, hold 52, library 43, ruin 55), the one-in-eight roll per combat room with the cap of one a floor. Floors 3 and 4 never qualify (the room budget cannot buy a caster and a screen); sewers, depths, fungal, foundry, ice, peaks, hell and lair get none (no controller that fits the budget with a screen that can hit AC 22+).
  - **Balance** (first-attempt clear rates in percent, kit a, expert policy, mean of the shield Fighter, Paladin, Ranger and Wizard Knight; scratch scripts `caster_fit` and `caster_table` in the session scratchpad, not in the repo). Default fixed-run floors 3, 5, 8, 11, 14, 17, 20, 60 runs per build and floor, template off to on: 85/85, 61/61, 65/68, 76/76, 61/61, 62/62, 78/78 (overall 69.6 to 70.1; only floor 8, the hold, has a controller that fits a screen). Against the parent commit (no new casters, no controller tactic) the same floors are within one point everywhere but floor 8, which is about 4 points lower with the new casters and AI (the hold's Priest, Fanatic and Acolyte cast before they strike, and the Priest blesses). Stress test, a screen forced on every floor of a caster theme (`chance` 1; 40 runs per build; forest 5 and 7, crypt 5 and 7, marsh 6 and 8, hold 6 and 9, library 12 and 15, ruin 13 and 15; final code), off to on: overall 55.1 to 56.9, each theme within 6 points (forest 5: 53 to 59, hold 6: 49 to 56, crypt 7: 34 to 31). A screen room is a little easier than the ordinary room it replaces (the crowd multiplier prices it at 0.66 to 0.83 of a normal room's XP): about 1 point at the real frequency, so `budgetFactor` stays 1. `src/balance/balance.test.ts` passes.
  - **A find from that test:** adding the crypt and hell themes to the Priest put a lone CR 2 Priest into ordinary floor 2 crypt rooms, and a third of those rooms killed the level 2 hero (rooms 12 percent deadly, boss rooms 1 percent: the "boss is the deadliest room" check failed). `ENCOUNTER_TUNING.monsterMinDepth` now keeps the Priest off floors 1-3. Floors 1-3 are identical to the parent commit again (first-attempt 80, 77, 82 percent).
  - **Known gaps:** the harness hero is a bot: against a real player the screen is as easy or hard as the player's route to the caster; Darkness is not modelled; the Mage stays a floor boss and the other casters (Archmage, Lich, Rakshasa) keep their own tactics. A boss-room escort of a controller (a Priest with the Ogre) and a controller at floors 3-4 (the budget cannot buy a caster and a screen there) are not done.

## Companion picker and chatter (30 November 2026)

- **Picker:** each hub card shows the name, a role icon, chips (role, HP, AC, one signature ability of 2 to 4 words) and one short sentence (`CompanionDef.card`). Everything else (description, abilities, the next unlock) is behind a "Details" button on the card (`aria-expanded`; Esc closes it; the card's tooltip also lists the abilities). The card itself is the radio button, so Enter or Space picks it.
- **Barks:** short lines in a speech bubble over the companion (float style `bark`, about 2.5 s) and in the log, with the companion's chosen name. Data: `src/data/companionBarks.ts` (pools per companion and kind, edit the wording there); rules: `src/rules/barks.ts`; glue: `src/game/barks.ts` (`BarkDirector`), `src/game/companionSenses.ts`.
- **Kinds:** lessons (stance, signature ability, dispersal, short rest), spotting (trap, cracked floor, thin ice, a monster group by Scout), hurt (half and a quarter of its HP), dispersed, returned, hero low (a quarter), boss down. Every companion talks in its own voice: the Sphinx, the Pseudodragon (telepathy) and the Blink Dog (through the bond). The 'beast' voice of sound words is kept only as an unused fallback.
- **Senses:** the companion's passive Perception (Sphinx 11, Pseudodragon and Blink Dog 15; `base.passivePerception`) against the same DCs as the hero (trap detect DC, hazard notice DC), once per trap and per hazard, in line of sight within the hero's range. What it spots is shown to the hero too. Scout: a group within the companion's scout range (its passive Perception, same formula) is announced when the hero's own range is too short. No hidden searchables exist yet, so there is no bark for them.
- **Anti-grind:** at least 20 s between barks (40 s on "fewer"; 6 s for spotting, a quarter hurt, dispersed and returned), no repeat within the last 4 lines, once per fight for the hurt and hero-low lines, one bark per room or trap event, lessons only when calm (never in a fight), 12 s after arriving and 45 s apart, each once per run. The lessons are saved with the run (`CompanionState.taught`, in the run save and the floor snapshot). Chatter setting in the pause menu: On, Fewer (drops lessons, the half-HP line, hero low and boss down), Off (silent, no bubble and no log); per device (`prefs.chatter`).
- **Fog of war:** no bubble when the companion is not in view (the log line is still written).

## Work in order from here

Agreed with the owner, to make the game reward thinking (see
`docs/DESIGN.md`, "Making it a thinking game"). Terrain, tactics and
formations are done. Remaining, in order:

1. Tuning by health lost per fight; bosses as the peak; companion durability;
   the Archer preset.
2. Shop items beyond potions (SRD gear with tactical uses, scrolls, other
   potions), limited stock and carrying.
3. Chests locked by generated puzzles (timer sets loot quality; skippable for
   less), built as a general minigame system.
4. NPC and monster encounters that offer a game instead of a fight.
5. Interactive props: attackable objects (kegs, egg sacs, sarcophagi, soul jars) are in, see "Attackable objects" below; toppling bookshelves and kicking over braziers are not.

## Known problems

- **Crypt rooms are barer than their code intends** (found by the bug sweep of
  26 November, not fixed because floor 2 is tuned around it): treasure vaults
  never get their urns and sarcophagi, the grand nave never gets its statues
  or end braziers, and about 58% of crypt combat rooms have no blocking prop
  at all. Cause: symmetric groups are placed all-or-nothing, and one cell of
  the group is almost always in a doorway's reserved zone or diagonal to
  another blocker (`PropLayer.can` refuses a blocker that splits its ring of
  open neighbours). The depths' combat colonnade is lopsided for a related
  reason. Fixing these changes floors 2 and 3, so re-run the balance tests.
- **Players who rarely rest do badly** on floors 2 and 3 in the simulation.
- **Never checked on real hardware**: frame rate, touch on a real tablet, and
  how the sound actually sounds. All visual checks used a headless browser
  with software rendering.
- Magic item prices and the floors at which they appear are placeholders.
- The bugbear model is a recoloured orc and reads as a hairy brute.

## Next steps after the branch

1. Floors 4 to 20 following `docs/research/roster-options.md` (free assets,
   CC0 and CC-BY; floor 20 boss is the Adult Red Dragon).
2. More generator set pieces. The whole-floor overview camera exists in the
   renderer preview (`/dev/render-preview.html?gen=1`, key `O` or `&overview=1`;
   `&piece=moat` steps the seed to the next floor with that set piece) but not
   in the game itself, where it would need a fog-of-war-aware map view.
3. More classes (Paladin and Ranger are in; Wizard Knight is a Fighter subclass).

## How the work has been organised

One lead session owns `docs/DESIGN.md` and `src/core/types.ts` (the contracts
between modules) and delegates each module to a sub-agent with a written
brief; modules never import each other (see the module map in the design
doc). Commit and push to `main` only when `npm run typecheck`, `npm test` and
`npm run build` all pass. On Windows, run them from PowerShell: Vitest fails
under Git Bash.

## Paladin (Oath of Devotion)

`src/data/paladin.ts` (`buildPaladin`, registered as `PALADIN` in src/rules/classes.ts). Half-caster foundation plus: Lay on Hands (pool `layOnHands`, actions `lay_on_hands` / `lay_on_hands_ally`, poison cure, Restoring Touch at 14), Divine Smite rider (free use `freeSmite`), Channel Divinity pool with Sacred Weapon (`sacredWeapon:N`, +Cha to melee attack rolls for the fight) and Abjure Foes (Frightened + Slowed, 10 rounds), auras read from `flagsAt` flags (`auraProtection` save bonus, `auraDevotion` Charmed immunity, `auraCourage` Frightened immunity, `auraWide` 30 ft) with the companion evaluated at save/condition time (combat.ts `auraHolders`, `immuneTo`), Radiant Strikes, Smite of Protection (+2 AC until the paladin's next turn), Holy Nimbus. Simplified or skipped: Holy Nimbus slot refresh and Holy Ward advantage, Sacred Weapon radiant option and light, Abjure Foes "ends on damage", Divine Sense. Fighting Style at level 1 is a house rule. The bot logic is `paladinUpkeep` in sim.ts; `paladinBuild` is in src/balance/builds.ts.

- **Two-Weapon Fighting buffs (HOUSE RULE, 29 Nov 2026)**: the style also gives +1 AC while a melee weapon is held in each
  hand (stacks with the Twin Blades feat) and makes the off-hand weapon's damage die one size larger (d4>d6>d8>d10). Floor
  fit after (12 runs, floors 5/8/11/14/17/20): Fighter d 33/50/75/50/50/83%, Ranger b 42/67/42/58/58/50%.

## Attunement only at rests (house rule)

Attuning and ending attunement happen only during a short or long rest (the rest screen opens the pack as "Rest: Attunement") or in the hub. `attuneItem`/`unattuneItem`/`equipItem`/`canEquip` take `{ resting: true }`; without it attune throws "Attune during a rest." and equip does not auto-attune ("Attune it at your next rest."). Taking an item off keeps it attuned. The dungeon pack disables the buttons outside a rest (`GearModel.attuneNow`); the bot skips the step; the balance harness passes `resting: true`.

## All-build retune (29 November 2026)

After two-weapon fixes, runed weapons and armor, and attunement at rests, every floor from 4 to 20 was re-measured with all
eight stage-1 builds (12 runs a floor each) and `ENCOUNTER_TUNING.depthScale` set per floor:
`[1, 1, 1, 0.9, 0.9, 0.93, 0.96, 1, 0.95, 1.34, 0.7, 0.7, 0.7, 0.7, 0.75, 0.8, 0.7, 1.1, 0.9, 0.86]`.
Average first-attempt clear per floor now sits at about 63-76%. Weakest build: Ranger two blades (about 50-60%, 17% on
floor 18). Strongest early: Ranger archer (92% on floors 4-8). No upgrade was scaled back. The harness hero does not
carry runed items unless `FIT_RUNES=1`.

## Rune spell effects (29 November 2026)

Every spell a runed weapon or runed armor casts has its own look, from one data table, `SPELL_FX` in src/render/spellFx.ts (spell id for weapons, buff id for armor; a test pins that every rune spell has an entry). An entry names how the spell travels (`orb`, `bolt`, `ray`, `dart`, `spray`, `touch`, `whip`, `volley`, `sky`, `line`, `chain`, `lob`, `none`), what it does on arrival (`burst`, `sphere`, `column`, `shards`, `ring`, `rise`, `sink`, `flames`, `cloud`, `veil`, `chains`, `swirl`, `claw`, `slash`, `zap`, `frost`, `implode`, `dust`, `ward`, `fade`), an element or tint, and an optional lasting marker.

- **Effect.** New `VisualEffect` kind `spell` ({ id, from, on, cells?, hops?, element? }), one pooled slot kind in src/render/effects.ts (`startSpell`, `updateSpell`): only the existing pools (sparks, glows, ground flashes, line segments, rings, shells), so nothing is allocated per frame, `?quality=low` thins the particles and drops rings and shells, and a slot always frees its ring and shell when it ends (src/render/spellEffects.test.ts plays every entry at low and high quality and checks nothing is left visible).
- **Events.** The rune `smite` event now carries `spellId` and, for an area rune, `cells`; the playback plays the `spell` effect instead of the generic smite (Chain Lightning hops to the targets of the damage events that follow). The `feature` event has an optional `detail` (Protection from Energy sends its damage type, which tints the flash).
- **Armor.** `buff:<id>` features play the armor spell flash on the wearer; Agathys answers a melee hit with a cold burst (`armor_of_agathys_hit`), Death Ward with a column of light (`death_ward_save`).
- **Lasting markers.** `setEntityState(id, { statuses })` (src/render/statusMarks.ts, drawn on the entity root, shared geometry): held (shackle rings, from the `paralyzed` condition), blinded (dark veil), confused (coloured motes), Shield of Faith (gold ring), Agathys (icy wireframe shell), wards, and Blur (pulsing see-through figure) and Greater Invisibility (a third solid). The playback keeps them per creature and clears all of them at `combatEnd`. Bestow Curse and Command have a cast effect only (the engine has no condition event for them).
- **Preview.** `dev/render-preview.html?fx=spell-fireball`, `armor-blur`, `mark-held` ... (every table entry is in the gallery; `&at=0.4` steps the effect clock to a frame).

## Binding spells on the floor (26 December 2026)

Entangle, Web and Binding Glyph now show where they are and whom they hold.

- **Cast.** New impacts in `SPELL_FX`: `roots` (Entangle: tendrils and earth burst from every cell, middle outward), `webbing` (Web), `motes` (Sleep, Hypnotic Pattern, Faerie Fire, Binding Glyph: drifting lights over the area). Enemy area spells used to play with no cells, because the engine answers `areaCells` for the *current* turn and a monster's turn is already over when it is played back; `Playback.castCells` works them out from where the caster stands on the board. Hero and item area spells with their own look (`areaSpellFx`) play it instead of the plain flash.
- **Floor.** `SpellGround` (src/render/spellGround.ts, `renderer.setSpellGround`): instanced vine clumps, a web clipped to its cells, a rune circle. They grow from the middle and wither when removed; no sway with reduced motion.
- **Who is held.** `BindCovers` (src/game/bindCovers.ts) gives a creature that becomes Restrained right after the cast the vines or webbing (`vines`, `webbed` in statusMarks.ts, geometry in wraps.ts); any other Restrained keeps the shackles. The cover stands while it holds someone, or for two turns if it caught nobody: in the rules the ground itself does nothing after the cast (Entangle's difficult terrain, `entangleTerrain`, is not implemented).
- **Spirit Guardians** circle their caster on the edge of the 15 feet they guard until concentration ends.
- **Preview.** `dev/render-preview.html?fx=spell-entangle&at=2`, `spell-web`, `spell-binding_glyph`, `mark-guardians`.

## Enemy visibility (29 November 2026)

Living enemies get a faint red ring at their feet (hidden while the red target ring shows, and once dead) and are drawn
45% brighter in their own colours (`ENEMY_LIFT` in `src/render/entities.ts`), so dark creatures in dark themes (rats in
the warrens, black spiders in the fungal caves) no longer vanish into the floor.

## Longer floors retune (29 November 2026)

With one short rest per long rest and 1-2 more fights per floor, the hero arrives at fights worn down, so every floor got
easier per fight: `depthScale` `[1, 1, 1, 0.6, 0.62, 0.74, 0.9, 0.85, 0.82, 1.12, 0.68, 0.68, 0.64, 0.68, 0.76, 0.68, 0.7, 1.1, 1.2, 0.69]`
and floor 3 rooms smaller (`combatFactorByDepth[2]` 0.47) so its boss stays the dangerous fight. Quick passes (12 runs a
floor, shield Fighter, Paladin, Ranger archer, Wizard Knight): floors 4-18 and 20 average about 60-80%; floors 15 and 19
about 85%. Wizard Knight is the weakest on floors 5-6 (about 40%); Ranger archer the strongest on floor 5 (100%).

## Floor surface variety (29 November 2026)

Floors looked alike because every tile got the same detail recipe. `src/render/floorWear.ts` (pure, seeded by `plan.seed`, no three.js) now adds three things, all in the existing merged chunk geometry and configured per theme by `FloorDetail.wear` in `themeLooks.ts`:

- **Wear fields** (per-cell maps, computed once per floor): `worn` (door-to-door routes inside each room via a small shortest-path search, whole corridors), `edge` (distance to walls, corners a little more), `damp` (distance to water, plus optional ambient patches), `soot` (distance to lights and brazier/torch/forge/campfire props). They tint floor vertices by bilinear sampling, so the stain is smooth across tile boundaries and costs no triangles. They also bias cracking (`crackMultiplier`: fewer cracks on worn cells, more at edges) and grime depth/strength at wall feet. Weights are per theme (ice: low soot, frost-tinted damp; sewers: strong damp; crypt: strong edge; foundry/hell: strong soot).
- **One macro feature per room** (chance per theme, some rooms none): fissure, roots, dried channel, glow vein (glow themes), frost crack, drag trail. A single random walk (plus a few forks) in cell units that stays on the room's floor cells, away from doors and their neighbours, carpet and heavy props, drawn as one chain of tapering strips (the drag trail is a soft multiplied decal). Each segment is attributed to the cell under its midpoint, so fog of war reveals it tile by tile.
- **Tile layouts per room**: classic slabs, running bond (world-aligned courses so joints carry across tiles), irregular flags (joint endpoints hashed per tile edge so joints continue into the neighbour), radial (spokes through the room centre and ring segments), border course (different tone along walls) and cave `plates`. Picked per room by theme weights, leaning away from a neighbouring room's layout. Implemented as cut lines over the same square (`tileCuts`, `splitPoly`, `chordOf`).

`?quality=low` (`buildFloor(..., { rich: false })`, passed from `Renderer3D.loadFloor`) drops the macro features and layouts; the wear tint and crack bias stay (they add no geometry). The setting is read when a floor is built, so changing quality mid-floor shows the extras from the next floor.

Triangles per floor (floor meshes, rich vs before): +5% to +20% across warrens, crypt, depths, sewers, fungal, hold, library, foundry, ice, ruin, hell, lair at seeds 1 and 2 (worst: depths seed 1, +19.8%). Tests: `src/render/floorWear.test.ts`.

## Bestiary audit: reachability and models (29 November 2026)

194 monsters. Tests: `src/rules/reachability.test.ts` (rolls `buildEncounters` on a stand-in floor for every (theme, depth) pairing that
`planRunThemes` produces, both for the default run, whose floors 1-3 are fixed, and for `fixedFloors: 0`, 150 seeds each, and records
every id that comes out as room monster, boss or boss escort) and `src/render/monsterModels.test.ts`.

**Never appeared (before: 40 in the default run, 27 fully randomized; after: 6 in both).** Causes: (1) CR below `floor(depth x
minCrPerDepth)` or cheaper than `castFloorFactor` x the floor's budget on every floor the theme can take (31 monsters, CR 1/8 to 2 and
the peaks flyers); (2) a theme that never meets a fitting depth (crypt only on floor 2 in the default run, so vampire_spawn, swarm of
crawling claws, bugbear stalker in the warrens, purple worm, cloaker, behir); (3) a tuned boss always forced (vampire_spawn, cloaker, behir).

Fixed without touching `depthScale`, budget rows or bosses:
- New `ENCOUNTER_TUNING.escortExtras` (+ `escortExtraChance` 0.2): weak monsters of a theme that sit below its cast window serve as boss-room
  escorts (own dice stream, so existing floors are unchanged apart from a fifth of escorts being swapped for a retainer). Crypt: skeleton,
  zombie, cultist, swarm of bats. Depths: stirge, animated flying sword. Sewers: giant frog. Marsh: crocodile, stirge. Fungal: violet fungus.
  Forest: satyr. Hold: scout, bandit, guard, hobgoblin warrior, worg. Foundry: magma mephit, animated flying sword, azer sentinel. Ice: ice mephit,
  white dragon wyrmling, polar bear, saber-toothed tiger. Hell: cultist, imp, bearded devil. Peaks: giant goat, giant
  eagle, harpy, hippogriff, giant vulture.
- Added a theme: bugbear stalker +hold, swarm of crawling claws +library, vampire spawn +library (as an elite), cloaker +library (elite),
  purple worm +foundry, behir +ruin (elite).

**Still never appear (design decisions, listed in `NEVER_APPEARS` in the test):** (vampire and mummy lord reach the deep ruin floors since the
bosses-as-elites rule, 30 November); lich (CR 21); pit fiend (CR 20; hell ends on the balor, CR 19);
ancient white dragon (CR 20; ice ends by floor 18); ancient red dragon (CR 24; the lair boss is the adult red, CR 17). Options: a boss-variant
table per theme and depth, a hard mode, or a final-floor alternative. None is forced, because each would change a tuned boss floor.

**Model audit.** All 194 monsters name an authored model in `public/assets/manifest.json` (no generic stand-in is reached; the stand-in
regex in `standins.ts` is now `standInKind`, tested). Problems found: 12 look-alike clusters and about 30 body-plan mismatches (a model of
the wrong shape reused). The preview has `render-preview.html?bestiary=1&overview=1&n=24&from=0` (contact sheets, 24 per sheet, CR order;
`ids=a,b,c` picks monsters; `focus=x,y&dist=14&pitch=0.7&follow=0` for a closer look).
Fixed (19, remap or tint/scale): giant goat and giant boar (rat/wolf to bull), griffon (wolf to the bird), sphinx of lore (companion sphinx),
harpy (rogue to the bird), wererat (was identical to the scout), flesh golem (zombie), iron golem (dark knight), shield guardian (gold knight),
xorn (crab), otyugh (frog), cloud and storm giants told apart from frost, vampire vs erinyes, bandit captain vs bandit, barbed vs bearded devil,
bronze vs brass dragon, veteran vs guard. Tried and rejected after looking at them: dino for crocodiles (it is a biped T. rex), yeti for bears
(a dome-faced abomination), companion sphinx for the manticore (a cat ball), bluedemon for fiends (a club-wielding goblin).
Needs a new model, most common first (nothing in the code builds monsters procedurally apart from the stand-ins, so these are art tasks):
1. Giant/colossus variants (ogre body reused for ~22: hill/stone/frost/fire/cloud/storm giants, ettin, troll, golems, earth elemental,
   roper, nalfeshnee, ogre zombie); they differ by tint and scale only.
2. Quadruped predators and mounts (the wolf body for 17: bears, owlbear, manticore, lamia, griffon-like and hippogriff, giant crocodile, boar).
3. Winged devils and demons (pit fiend, glabrezu, efreeti, marilith, vrock, chain, bone and ice devil all stand on other bodies).
4. Reptile and crocodilian (crocodile, giant crocodile, bulette, hydra, basilisk).
5. Serpent-bodied (marilith, lamia, naga, medusa, behir/remorhaz/purple worm use a scaled snake; a worm model would fit better).
6. Half-horse, goat-legged, fish-tailed people (centaur trooper, satyr, merrow), tentacled or finned aquatics (aboleth, merrow).
7. Dragon variety (white/silver and gold/brass/bronze/copper share one body per colour).

**Kit-bash pass (items 1, 3 and 7 above, partly).** Built with `tools/assets` (`build-parts.mjs` cuts static parts out of the shipped skinned
models: dragon wings, horns and a spare ogre head, baked in the rest pose; `variants-kit.mjs` lists the variants; `build-variants.mjs` can use the
shipped `.glb` files as bases when `assets-src/base` is absent, so this runs without the original downloads; needs only the two KayKit repos).
New models (all keep their base's animations; wings, horns, weapons and hats are parented to bones):
- Ogre body, recoloured: `giant_hill` (brown, bear-fur hat, axe), `giant_stone` (grey, sword), `giant_frost` (ice-blue, horned helm, axe),
  `giant_fire` (soot red, visored helm, sword), `giant_cloud` (white, red cape), `giant_storm` (violet, wizard hat, staff), `giant_ettin` (second
  head), `giant_troll` (green, lanky via `widthScale`), `golem_stone` (slate), `golem_clay`, `elemental_earth`, `ogre_zombie`.
- Winged / horned fiends: `fiend_pit` (red ogre body, dragon wings, horns), `fiend_glabrezu`, `fiend_nalfeshnee` (small wings), `fiend_efreeti`
  (orange, scimitar), `fiend_erinyes` (dark knight + wings + horns), `fiend_bone`, `fiend_ice`, `fiend_chain` (skeleton bodies, wings on bone and ice,
  horns on all). Wings are static (they follow the torso, they do not flap).
- Dragons: `dragon_brass`, `dragon_bronze`, `dragon_copper`, `dragon_silver` new, `dragon_white` and `dragon_gold` recoloured; every dragon colour
  now has its own file (no tints needed), size by scale as before.
Still open: mammoth, hydra and roper stay on tinted ogres; marilith, vrock, quadrupeds, reptiles, serpents, centaurs and aquatics (items 2, 4-6).
`monsterModels.test.ts` has a new test that the giant, golem, devil and dragon-colour groups never share a model.

## Automatic graphics quality

The quality tier now picks itself when the player has not chosen one. `src/game/quality.ts`: `pickQuality(hints)` (device memory, cores, touch + small screen caps at medium, software renderer gives low), `QualityProbe` (frame-time window, fake-clock friendly) and `QualityController` (manual / url / auto, saves the automatic result under `twenty-floors.quality-auto`). `src/render/deviceHints.ts` reads the browser hints; `Renderer3D.onFrame` (optional) feeds frame times; `Game` arms the probe after the first floor enters (`FloorSession.probeBusy` pauses it during fights, menus and puzzles). The pause menu has Auto / Low / Medium / High ("Auto (Medium)" shows the tier in use); picking a level turns auto off and saves it as before. Live on a step: pixel ratio, shadows, lights, particles; from the next floor: rich floor geometry; MSAA only at start-up. Rules and numbers are in docs/DESIGN.md "Automatic quality tier". Tests: `src/game/quality.test.ts`. Not verified on real devices; thresholds (24 / 55 fps, 45 skipped frames) are first guesses.

**Incoming creature pass (29 Nov 2026; Quaternius CC0, Google Data Arts Team CC-BY 3.0).** Sources are `assets-src/pp_*` (git-ignored), built by
`tools/assets` (`build-models.mjs` bases, `variants-pp.mjs` recolours; see the README section "Incoming creature batch"). Lazy-loaded per floor like
all models; textures at most 128 px, every file 40-100 KB.
- Bears: `bear_brown` (brown_bear), `bear_polar` (polar_bear), `bear_owl` (owlbear); croc: `croc_green` (crocodile, giant_crocodile), `croc_grey`
  (bulette), `croc_basilisk` (basilisk). CC-BY Google models: morph targets, no skeleton, one run cycle shipped as `walk` only (no idle clip: the pose
  rests; attack is the procedural lunge, death the topple). Credit rows in `CREDITS.md`.
- Demons: `fiend_vrock` (winged, flying rig). The voxel-style pp_demonB recolours (`fiend_glabrezu2`, `fiend_efreeti2`) were removed (see the third pass below).
- `wolf_dire` (dire_wolf, death_dog, werewolf with tints), `wolf_worg`, `wolf_winter`, `wolf_hell`; `snake_teal/gold/blue/ice/violet` (spirit naga,
  guardian naga, behir, remorhaz, purple worm); `roper_stone` (roper: a single tentacle); `squid_dark` (darkmantle), `squid_aboleth` (aboleth);
  `wyrmling_red/black/white`; `horseB` (hippogriff stand-in: a horse without wings).
- Second/third batch: `eagle_brown` (giant_eagle, roc; Google morph, CC-BY), `lion_tawny` (saber_toothed_tiger) and `tiger_orange` (tiger) (Google morph,
  CC-BY; since the third pass they rest on a standing keyframe), `hydra_green` (hydra, Quaternius apatosaurus, long-necked sauropod at scale 2.2), `beast_mammoth` (triceratops).
  Tried and dropped: the Google vulture (a tiny dark blob; birb_grey stays) and Quaternius cactoro (comes with a sombrero; mushking stays for the shambling mound).
  Not looked at (no monster fits or no time): wasp, armabee, skeletons, king, slimes, zombiehalf, raptor, stegosaurus, goleling, glub, tribal, orcEnemy, ninja.
- Checked and not shipped: pp_giant (voxel giant), the shark and anglerfish (no monster is aquatic-bodied),
  deer, stag, horseA and white horse (no monster; 1 MB each), yetiA (same family as the shipped yeti).
- Still on ill-fitting bodies: marilith (rogue; a serpent tail kit-bash was tried and looked like a cape), centaur trooper (knight), werebears, weretiger and wereboar (barbarian/rogue), hezrou and otyugh (frog: the toad body suits them better than anything incoming).


## KayKit prop models (30 November 2026)

Procedural props are replaced by KayKit Dungeon Remastered and Halloween Bits models (CC0) where they are a clear upgrade. Pipeline: `tools/assets/build-props.mjs` (see `tools/assets/README.md`) writes `public/assets/props/kk_dungeon.glb`, `kk_halloween.glb` and `manifest.json`; the runtime side is `src/render/propModels.ts` (per-type variant table `MODEL_PROPS`, theme tints, loader) and `buildProps` in `src/render/props.ts`.

- **Swapped** (prop type, models): `barrel` (large, small; high: small stack), `keg` (new), `crate` (box, crate stack; high: decorated box), `banner` (cream cloth dyed per theme, 2 shapes; high: patterned), `table` (2), `bunk` (bed frame; high: floor bed), `gold_pile` (coin stacks; procedural glints kept), `skull_pile` (baked skull heap), `bones` (baked bone scatter), and new `trunk`, `coffin` (high: skeleton coffin), `gravestone`, `lantern`.
- **New prop types** (procedural stand-ins in `props.ts`, rules in `gen/validate.ts`): `keg`, `trunk`, `coffin`, `gravestone` block like the furniture they sit with (blocking, refused in fight rooms away from corners, falling back to `sack`, `bones` or `rubble`); `lantern` is flat floor clutter. Vignettes: kegs replace some barrels (barrels, flotsam, mess), a trunk replaces a crate in `crates`, lanterns join `shrine` and `study`, new `tombs` and `graves` vignettes in the crypt `tomb` purpose and the ruin `overgrown` purpose. Same piece counts; only the type of a few pieces changed (floor layouts that depend on dressing draws shift for crypt, ruin and some others).
- **Kenney gap fillers** (CC0; own colour map each, so two more material groups at medium/high, 43 KB together): Survival Kit `bedroll`, `campfire` (pit; procedural flame kept), `anvil`; Graveyard Kit `urn` (round; high adds square), `altar`, `standing_stone` (obelisk). KayKit stays first choice where both have a piece. Tried and dropped: Kenney log and planks (flat orange, worse than the procedural ones with moss and splinters). Not used: Nature, Castle, Fantasy Town, Mini Dungeon kits and the Quaternius `pp_qd_*` dungeon props (nothing there that beat or filled a gap in the dressing tables within this pass; pedestal and horse statue would need new landmark prop types).
- **Stayed procedural**: torch (the KayKit wall torch is a tiny static ring with no flicker; ours has the animated flame), candles (animated flames), pillar (KayKit's is thinner and darker than ours), rubble (the pack's rubble is 3.5 high mounds), weapon rack (the pack has wall shields only), chest (open/boss chest logic, left alone), bookshelf (the pack's shelves are bare planks), all cave, ice, mushroom, crystal, lava and nature props.
- **Tiers**: `quality=low` uses procedural props only and never downloads the packs (lightest in memory and draw calls). Medium and high load the packs after the hero model, once the floor is playable; procedural props draw first and are rebuilt once when the files arrive (`Renderer3D.rebuildProps`). Medium uses the base variants, high adds the `high: true` variants and extra pieces. A failed load leaves procedural props.
- **Rendering**: one `InstancedMesh` per model variant, one `MeshLambertMaterial` per pack (atlas 256 px, fog-of-war patched like the other props). The instance colour carries baked light times the theme tint (`MODEL_TINT`) or the banner dye, so tinting costs nothing extra.
- **Size**: `kk_dungeon.glb` 247 KB, `kk_halloween.glb` 113 KB, `kn_survival.glb` 20 KB, `kn_graveyard.glb` 23 KB, manifest 1 KB (about 405 KB total, one 256 px atlas each; nothing added to the initial download, loaded lazily at medium/high).
- **Cost per floor** (props only, preview seed 7 depth 4, procedural to model at high): meshes (draw calls, shadows draw them again) crypt 15 to 14, hold 27 to 34, library 16 to 15, sewers 18 to 19, foundry 17 to 16; triangles crypt 30k to 67k, hold 34k to 66k, library 75k to 83k, sewers 33k to 71k, foundry 38k to 41k. Low is the procedural column (no change from before).
- Preview: `propmodels=0` (A/B), `gallery=1&only=models` (the swapped types, each four times), `window.__renderer.propStats()`. Tests: `src/render/propModels.test.ts`.

## Landmarks and richer dressing (30 November 2026)

- **Landmarks.** `dress.ts` places at most ONE per floor, one type per theme (`LANDMARKS` in `dressData.ts`): warrens tent camp, crypt mausoleum, depths obelisk ring, sewers fountain, fungal giant glowing mushroom (procedural only), hold siege engine, library reading nook (bookcase island), foundry works (anvil, bench, cauldron), ice ice spire (procedural only), forest great tree, marsh dead tree, peaks cairn, hell cauldron, lair dragon hoard, ruin horse monument. It goes in the largest non-boss room (30% the second largest) that has a free 3x3 of one level, off every walk route and one cell from it, at least 2 cells from spawn slots, chests, rest spots, entrance and exit. Blocking on its own cell only; the ring around it takes no other dressing. `validate.ts` fails a floor with two. Tests: `src/gen/landmark.test.ts` (one per floor, type per theme, routes/slots clear, ring clear, deterministic, over 60% of floors have one). Not done: a smaller boss-room landmark; chandelier (no ceiling to hang from).
- **Denser rooms.** Base density 0.12 to 0.15, dense multiplier 1.45 to 1.9, budget cap 14 to 22, dense rooms get 3 focal vignettes. Vignettes gained pieces and new ones (`warehouse`, `stacks`, `brew`; cage, workbench, pallet, sword mount, cauldron, trees in thickets). New prop types: `cauldron`, `cage`, `workbench`, `pallet`, `sword_mount`, plus the 15 `lm_*`.
- **Models.** New packs (`q_fantasy`, `pp_qd`, `kk_forest`, `kk_resource`, `kn_castle`, `kn_town`) swap `bookshelf`, `book_pile`, `weapon_rack`, `ingots`, `planks`, `gnarled_tree`, `bush`, `boulder` and add the new types. KayKit forest trees and bushes replace the procedural ones in forest, marsh, peaks and ruin; our mushrooms and crystals stay. Variants can be theme-limited. Heavy source models are simplified at build time.
- **Cost** (seed 7, props only, before to after; high / medium meshes and triangles): see the report in the commit message; load size of all packs about 1.4 MB, lazily, medium and high only.

## Creature third pass (30 November 2026)

- **Rule: no voxel-style models.** `tools/assets/variants-pp.mjs` lost the pp_demonB recolours and the yetiB ape; `monsterModels.test.ts` fails if `fiend_glabrezu2`, `fiend_efreeti2`, `ape_dark`, `pp_giant` or demonB/yetiB bodies come back.
- **Demons back on the kit-bash:** `efreeti` (`fiend_efreeti`, scimitar), `glabrezu` (`fiend_glabrezu`, small wings) and `oni` (new `fiend_oni`: blue Big arm body, spiked club); all three have large ivory horns (0.65 to 0.7 of the dragon horns, set on the crown of the head).
- **Cats:** the Google lion mesh (`lion_tawny` saber-toothed tiger x1.4, `tiger_orange` x1.25) has an `idle` clip holding keyframe 11 of its run cycle (legs under the body) instead of resting mid-leap; `beast_manticore` (rust, bat wings), `beast_chimera` (gold, red wings and horns), `beast_lamia` (violet) are recolours of the same mesh. Bears and crocodiles keep their first pose (an ordinary walking or sprawling stance).
- **Other swaps:** `giant_ape` -> `ape_giant` (Quaternius monkroose in brown), `assassin` -> `assassin_ninja`, `stirge` -> `wasp_stirge`, `salamander` -> `raptor_salamander` (replaces the T. rex `dino`, now deleted), `gorgon` -> `beast_gorgon` (the bull in steel; the mammoth keeps the triceratops, the gorgon no longer shares it), `incubus` -> `fiend_incubus`. Unused files `yeti`, `birb_crimson`, `dino` removed.
- **Skipped:** marilith (a snake-tail kit-bash read as a cape), centaur (needs a rig merge), werebear/weretiger/wereboar (no beast-headed humanoid), hezrou and otyugh (frog bodies are the best fit), mammoth (stays on the triceratops).
- **KayKit animation library** (`tools/assets/add-clips.mjs`): same bone names as our heroes, straight clip copy. `hero_barbarian` attacks with `2H_Melee_Attack_Chop` (two-handed builds, see `heroBody`), `hero_rogue` shoots with `Ranged_Bow_Release` (archers); dual-wield slice stays the rogue's melee. Each adds about 28 KB. No game code changed (the manifest names the clip per slot). Not done: a bow-less archer pose reads as drawing an invisible bow; casting and block clips need a per-class body, which the game does not have.
- **OpenGameArt batch:** headless Blender via `pip install bpy` works (see `tools/assets/README.md`), but only the minotaur, chained demon and vampire bat have animations and they are thin realistic bodies; nothing shipped.
- Sheets: scratchpad `c2_1` (fiends), `c2_2` (cats, gorgon, mammoth, hydra), `c2_3` (ape, assassin, stirge, salamander), `c2_h2`/`c2_h3` (hero attack and shoot frames).

## Keyboard and mouse (30 November 2026)

The game is playable on a desktop with keyboard and mouse; touch is unchanged.
Design is in `docs/DESIGN.md` ("Controls"). Code: `src/input/` (keymap table,
input-device detection, held-key stepper), key routing in `FloorSession`
(`handleKeyDown`, `stepScreen`, `escape`, `confirm`), keyboard steps and aiming
in `Explore` and `CombatController`, arrow-key focus in `src/ui/focusNav.ts`.
Changes to old behaviour: WASD/arrows now step the hero (the camera moved to
Shift+WASD); Dodge is X (D is a step); C is inventory, stance is B or G.
Not done: key rebinding screen (the table supports it); the hub/shop screens
and the other lock kinds rely on their existing keyboard handling and were not
re-driven in a browser (see the report in the commit).

## Tablet tier for props, landmarks and tints (30 November 2026)

- **Per-floor triangle cap.** Prop triangles per floor at seed 7 were up to 113k (library) and 161k (hell) at medium. Causes, by triangles times instances: hell `bone_scatter` (2074 each, 36 of them) and `skull_heap` (1232 each), library bookcases (91 at 750), hell chains and sigils (procedural, 336 and 732 each). Fixes: the baked bone scatter and skull heap are simplified (ribcage, skull, bones, `simplifyErr` in `build-props.mjs`) and the scatter is `high` only (medium keeps the 116-triangle procedural bones); a `med` variant flag and a 255-triangle `Bookcase_2_lo` (a `lods` entry in the pack build) for medium, high keeps the 550 and 900 triangle bookcases; leaner procedural bookshelf, chain and sigil; and `PROP_TRI_CAP` (60k, low and medium) in `props.ts`: when a floor exceeds it, instances of non-blocking clutter are left out in `PROP_DROP_ORDER` (bones, skull piles, book piles, pots, sacks, planks, rubble, candles, cobwebs, chains, sigils, vines, mushrooms, drifts, reeds, bushes, rugs), a deterministic share of each type. Blocking props, torches, lanterns, hazards, chests, rest sites and landmarks are never dropped. High is uncapped.
- **Per-theme pack loading** is in: `packsFor(types, quality, theme)` lists the packs a floor's prop types need, `Renderer3D.fetchPropModels` loads only those (`loadPropModels(base, ids)`, one fetch per pack, manifest fetched once) and rebuilds props when a batch arrives. Low loads nothing.
- **Prop triangles per floor, before to after (seed 7, all themes):** final pass 120 runs per build (480 runs, seeds 5000+, `FIT_KIT=a`): **51% overall**; shield Fighter 62%, Paladin 35%, Ranger 67% (17 of its failures are harness timeouts: a hidden archer and kobolds that lose it; counted as failures), Wizard Knight 39%. By colour: red 41, blue 46, green 58, black 57, white 59. Where failed attempts end: approach 14, antechamber 17, **dragon room 204 (87%)**. Before (160 runs, seeds 3000): 43% overall; Fighter 70, Paladin 25, Ranger 45, Wizard Knight 32; approach 45, antechamber 28, dragon 18 (20%). Uncertain: colour samples are 18 to 32 runs per build; the Paladin stays the lowest build (its damage race), the Ranger slightly above 60. Draw-call groups (instanced meshes) changed by at most 3 (hold 32 to 29 at medium). `window.__renderer.propStats()` now also returns `groups` (label, count, triangles per mesh).
- **Landmarks.** Crypt: the KayKit crypt read as a chest; replaced by a Kenney graveyard composite (`mausoleum`: crypt-large, roof, door, two pillars). Ruin horse monument: new `boost` field on `ModelVariant` (instance colour multiplier) lifts the dark atlas to pale stone, scale 0.85 to 0.7. Sewers fountain and depths obelisk ring get a small boost. Preview: `herolm=1&at=landmark` puts the hero near the landmark.
- **Tints** retuned for crypt, sewers, fungal, depths, library, ruin, hell, lair, forest, marsh, peaks and warrens (less orange wood and trunks, cooler stone). Judged on a few dense-room shots per theme, not a full sweep.
- **UV bleed (`q_fantasy`).** Tiling UVs outside 0..1 were clamped per vertex; the pack build now shifts each triangle by whole repeats first (vertices duplicated). Remaining out-of-range vertices (triangles straddling a repeat; cage 496, book stack 128) are still clamped.
- (Fixed in the landmark pass below: warrens tent, depths obelisk ring, marsh dead tree, ruin horse.)

Prop triangles, before > after (instances and draw groups at medium):

| theme | low before>after | medium before>after (instances, draw groups) | high before>after |
|---|---|---|---|
| warrens | 21k > 21k | 73k > 26k (182>182i, 21>21m) | 77k > 44k |
| crypt | 29k > 29k | 78k > 33k (183>183i, 17>17m) | 78k > 45k |
| depths | 26k > 23k | 64k > 24k (176>176i, 10>10m) | 64k > 35k |
| sewers | 34k > 34k | 71k > 52k (257>257i, 22>22m) | 85k > 72k |
| fungal | 46k > 46k | 78k > 47k (260>260i, 15>15m) | 78k > 57k |
| hold | 37k > 37k | 67k > 56k (246>225i, 32>29m) | 86k > 81k |
| library | 102k > 60k | 113k > 59k (304>283i, 18>17m) | 121k > 108k |
| foundry | 42k > 39k | 60k > 57k (198>196i, 19>17m) | 60k > 58k |
| ice | 22k > 22k | 65k > 22k (224>224i, 15>15m) | 65k > 35k |
| ruin | 40k > 40k | 48k > 43k (224>224i, 29>29m) | 48k > 43k |
| hell | 69k > 59k | 160k > 59k (306>258i, 19>18m) | 160k > 94k |
| lair | 42k > 42k | 103k > 41k (168>168i, 13>13m) | 98k > 55k |
| forest | 46k > 46k | 64k > 41k (249>249i, 17>17m) | 63k > 47k |
| marsh | 44k > 44k | 62k > 42k (224>224i, 16>16m) | 62k > 47k |
| peaks | 21k > 21k | 52k > 31k (173>173i, 19>19m) | 49k > 34k |

## Horns, devils, archer bow, input wording (30 November 2026)

- **Horn bases fixed.** The dragon's `Dragon_Horn` material also holds a grey knob under each horn (the horn floated above it) and two ear spikes. `build-parts.mjs` now drops both (`keepTri`) and stretches the lower part of each horn down (`xform`, `HORN_ROOT`) so the root sinks into the skull; the part keeps the two main horns and the two small nose tusks. Rebuilt `fiend_pit`, `fiend_glabrezu`, `fiend_oni`, `fiend_nalfeshnee`, `fiend_efreeti`, `fiend_erinyes`, `fiend_bone`, `fiend_ice`, `fiend_chain`, `fiend_incubus` and `beast_chimera` (needs `node build-models.mjs lionB` first for its base). Efreeti, glabrezu and oni horns are 0.5 of the dragon's, offset [0, 0.3, 0] on the Head bone; skeleton devils 0.5 at [0, 0.72, 0.04]. All horns are one colour per model (ivory on the ogre demons, dark on the others).
- **Incubus** is the rogue body recoloured (near-black violet clothes, ashen mauve skin, dark hair), visual scale 1.3, wings 1.05 (was 0.7), ivory horns 0.42. Lamia left as is.
- **Bone / ice / chain devils**: visual scale 2.0 / 2.1 / 1.8 (was 1.5 / 1.7 / 1.1). Sizes in the monster data are unchanged (chain devil stays Medium by its stat block); only the drawn size is bigger.
- **Archer bow**: `hero_rogue_bow` = `hero_rogue` plus KayKit Fantasy Weapons Bits `bow_B_withString` on the left hand bone (second knife removed), 354 KB. `heroLook` returns it when the ranged slot holds a bow (`hasBow`: an item id ending in `bow`, not a crossbow); the shoot clip is the existing `Ranged_Bow_Release`. The bow is held vertically at the side; it does not animate a draw.
- **Input wording.** `inputText()` in `src/input/device.ts` turns touch wording ("Tap", "taps") into "Click" for mouse and keyboard, and is applied to the puzzle explainers and tutorials, the help text, the hub companion hint, the gear aria labels and the puzzle buttons. The aiming prompts are built by function and re-shown when the player switches device mid-aim (`CombatController.aimPrompt`). Test: `src/input/device.test.ts`.


## Ambush scaled back to one free attack (30 November 2026)

`AMBUSH` in `src/rules/combat.ts` now holds the Ambush turn's tunables. Default: one attack with Advantage (no Extra
Attack, no second bow volley) — `{ secondVolley: false, advantage: 'all', oneAttack: true }`. The hero still moves and may
use a bonus action in that turn. Measured for the Ranger archer on floors 3-9 (16 runs a floor): 76% with the old
two-volley ambush, 74% with one attack, so the harness bot's clear rate hardly depends on it; the change mostly limits
burst in human play. `FIT_NO_SHIELD=1` measures an archer without the shield (76%: no difference for the bot).

## Landmark set pieces and placement (30 November 2026)

- **Eight landmarks redone** (bigger, contrasting, with a glow where it fits; each has a procedural stand-in in `propsLandmarks.ts` of the same silhouette, which is what `quality=low` draws):
  - warrens `lm_tent`: war camp, a big dark-red tent with a cream band, a smaller tent, a bone totem with red cloth, a pennant, fire pit (model: Kenney fire pit, barrel, box, bedroll, sign) with a flame and a light.
  - depths `lm_obelisk`: dark monolith on a stone base between four short pillars (model darkened by `boost 0.55`), crystal and pillar orbs and rune strips glowing, cyan light.
  - library `lm_reading`: rotunda, seven tall bookcases (Quaternius, the 365-triangle simplified copy) in a ring round a reading stand, open toward the camera, glowing orb over the stand, light.
  - foundry `lm_works`: a procedural brick furnace with a 6-unit chimney and a pot of molten metal (glow disc and flames, light), model adds anvil log, barrels, chain and workbench.
  - ice `lm_ice_spire`: procedural, dark blue crystals round a glowing cyan core on a blue plinth, cyan light (the old pale spire vanished on the pale floor).
  - ruin `lm_statue`: pale horse (the pp_qd model flattened to one stone colour at build time: its atlas was dark navy, which was the "dark horse"), stepped plinth (pedestal and bricks, also flat stone colour), two broken columns.
  - forest `lm_great_tree`: ring of five standing stones (KayKit rocks) round a procedural great tree: flared trunk, six root buttresses, canopy raised so the trunk shows from the camera.
  - marsh `lm_dead_tree`: pale thick gnarled trunk (procedural accent) with the KayKit dead tree (brightened) and three hanging lanterns and wisps glowing, green light.
- **New renderer feature:** `PropGeo.accent` (lit procedural parts drawn on top of a model variant) and `PlacedProp.scale`. Model composites are now authored in game units (variant `s` 1). New `flat` option in `build-props.mjs` (one plain colour for a model). Landmark lights: `lm_tent`, `lm_obelisk`, `lm_reading`, `lm_works`, `lm_ice_spire`, `lm_dead_tree`, `lm_great_tree` joined `LIGHT_TYPES`, `LIGHT_DEFS` and the "major" pool in `post.ts`; one landmark per floor, so at most one extra light, and lights still come from the four-light pool.
- **Placement.** Rate (share of floors with a landmark, 12 seeds per depth over each theme's `THEME_RANGE`, before to after): warrens 31 to 100 percent, forest 8 to 100, crypt 98 to 100, depths 100, sewers 89 to 100, marsh 7 to 99, fungal 10 to 100, hold 85 to 100, peaks 92 to 100, library 93 to 100, foundry 100, ice 6 to 100, ruin 97 to 100, hell 93 to 100, lair 8 to 100. Cause of the misses: cave and clearing rooms are small and crowded with slots, so no clear 3x3 was left. `dress.ts` now tries four tiers: 0 full size (clear 3x3, as before, and the order of tries is unchanged so existing floors do not move), 1 compact (scale 0.7, the cell and its four neighbours clear), 2 micro (scale 0.55, own cell only, slots and chests at least 2 cells away), 3 micro in the boss hall (4 cells from every slot and the exit). `PropLayer.can()` still refuses a cell whose ring it would cut, and the room middle stays reserved (a landmark on it was dropped by `settleDressing`, which tests reachability of room centres). Footprint is still one blocking cell; no nav or validate change was needed. `PropPlacement.scale` is set only for tiers 1 to 3.
- **Crypt tombs.** The `tomb` purpose listed `webs` first, so the first focal vignette was always `webs`, and `tombs` was only a random pick among later foci that often found no budget; the vignette itself anchored on a wall, where a blocking coffin is refused in fight rooms (only inner corners are allowed). Now `tombs` and `graves` come first and `tombs` anchors on a corner. Crypt floors with a coffin or a gravestone: about 1 in 12 before, over half now (`landmark.test.ts`). The weight was kept at 1 (1.2 tipped the loose balance test, floor 3 boss vs room).
- **Cost.** Pack sizes (before to after): `kk_forest` 98 to 125 KB, `kk_halloween` 90 to 105 KB, `kn_graveyard` 63 to 59 KB, `kn_survival` 40 to 37 KB, `pp_qd` 76 to 91 KB, `q_fantasy` 495 to 513 KB, about +60 KB in all (lazy, medium and high only). Landmark triangles (model + glow + accent; medium and high are the same): tent 1.2k, obelisk 0.7k, rotunda 5.0k, works 5.4k, statue 5.1k, great tree 3.3k, fen tree 2.6k, ice spire 0.1k (stand-ins at low: all under 0.5k). Rotunda, works and statue are above the 4k target (bookcases, anvil log, horse); the floors stay at or under the 60k medium cap (library 60.0k, foundry 58k, ruin 55.7k), landmarks are never dropped by the cap.
- Tests: `landmark.test.ts` (per-theme rate at least 90 percent, tiers, boss hall rule, every type has a stand-in, crypt tombs). Not done: boss-room secondary landmark.

## SRD rings that matter here (27 November 2026)

Four new worn rings, all attunement, found in chests by rarity (no code in the loot: the catalog drives it), never sold. Numbers are from my memory of the SRD 5.2.1 (the text is not in the repo).

- **Ring of Evasion** (rare). Passive `evasion` (3 charges, SRD). A failed Dexterity save succeeds instead, for a charge and the reaction (`rollSave` in combat.ts, pool `charge:evasion`, kept between fights). A long rest gives back 1d3 (`longRest`). Automatic, but kept for saves that matter, like Luck Blade: a save that would put a condition on the hero or deal at least 8 percent of its maximum (8 at least).
- **Ring of Regeneration** (very rare). SRD: 1d6 hit points every 10 minutes while above 0. Translation: a fight is ten minutes (DESIGN.md), so passive `fightRegen` heals 1d6 after each fight won (`applyFightRegen`, called in `combatController.ts`; log line, never above max, never from 0). Out of combat nothing ticks, so rests still matter. The SRD's regrowing body parts are dropped.
- **Ring of Warmth** (uncommon). Cold resistance (the SRD comfort in cold weather is dropped).
- **Ring of Shooting Stars** (very rare). `castSpell` passives: Faerie Fire (2), Shooting Stars (3, 5d4 fire, 15-ft square, DC 15 Dex half) and Ball Lightning (1, 4d12 lightning, DC 15 Dex half, a burst, not a lingering sphere). HOUSE RULE: the SRD shares six charges (regain 1d6 at dawn); here each power has its own pool, back in full after a long rest. Uncertain from memory: DC 15, 5d4 and 4d12, and the charge costs. Light and Dancing Lights dropped. The two new spells live in `src/data/itemSpells.ts` (`ITEM_ONLY_SPELLS`, found by `getSpell`, in no class list); FX entries at the end of `SPELL_FX`.
- **Skipped.** Mind Shielding (thoughts, lie detection, alignment: nothing in a dungeon crawl) and Jumping (no jump or obstacle-hop in the engine).
- **Not done (batch 2).** Invisibility, Spell Storing, Elemental Command and Djinni Summoning.
- Tests: `src/rules/ringsSrd.test.ts`; `magicItems.test.ts` counts and SRD names updated.

## High-tier humanoids and undead: rank and file for floors 10 to 20 (30 November 2026)

Only 34 of 196 monsters were CR 10 or more and every one was an elite or a boss, so floors 12 to 20 repeated the same few creatures.
`src/data/monsters/elites.ts` adds twelve (HOUSE RULE: generic archetype names, original stat blocks, abilities and wording, built from
what the engine already has: Multiattack, weapon attacks, save effects, conditions, auras, Bless, Legendary Resistance, recharge, the
controller and caster tactics). 208 monsters now. All `standard` or `elite`, never boss, so they join a floor's ordinary cast.

| id | CR | role / tactic | themes | concept |
|---|---|---|---|---|
| blackguard | 8 | standard, brute | hold, ruin, hell | dark-sworn knight: three cursed cuts, a ranged Withering Curse that frightens |
| grave_champion | 9 | standard, brute | crypt, ruin, library | tomb-guard skeleton, two-handed axe, Rattling Sweep cone that knocks prone |
| battle_mage | 9 | elite, controller | library, hold, peaks, foundry | Arc Bolts, Binding Glyph (restrain), Thunder Surge, Battle Ward (Bless); a caster-screen candidate |
| arena_champion | 10 | elite, brute | hold, foundry, peaks | gladiator: blade, blade, shield slam (prone), Weighted Net (restrain) |
| dread_captain | 10 | elite, leader | hold, ice, marsh | undead sea captain: cutlasses, hurled anchor, Ghostly Broadside cone, Rally the Drowned (Bless) |
| nightblade | 11 | elite, lurker | library, ice, hold | poisoner: three dirks or two darts, Smoke Burst (blind), cunning dash and disengage |
| wight_lord | 11 | elite, controller | library, ice, hell | crowned wight: Grave Bolts, Dread Command (frighten), Tomb Frost, Grave Oath (Bless); a caster-screen candidate |
| dragonsworn_knight | 12 | elite, brute | lair, peaks, foundry | dragon-cult knight: reach glaive, shield bash, Dragonfire Breath cone, fire resistance |
| bone_colossus | 12 | elite, brute, huge | crypt, ruin, ice | tower of lashed bones: two slams, thrown ribs, Bone Shrapnel burst |
| warlord | 13 | elite, leader | hold, peaks, lair, ruin | general: three heavy blows, Cleaving Sweep, Break Their Nerve (frighten), Rallying Cry (Bless), Legendary Resistance 1 |
| banshee_queen | 14 | elite, caster | library, hell, ruin | Chill of Grief aura, touches, Keening Bolts, Death Wail burst, Mournful Gaze, Legendary Resistance 1 |
| death_knight | 17 | elite, brute | hell, ruin, lair | Dread Presence aura, three Soulreaver blows, Pall of Ruin cone, Dread Decree, Dark Oath (Bless), Legendary Resistance 2 |

Crypt only counts for flavour (the crypt ends at floor 7, where none of them is affordable). Numbers follow the SRD challenge-rating
guideline (AC, hit points 138 + 15 per CR above 8, attack bonus, save DC, damage a round at 40 to 125 percent of 60 + 6 per CR, because
the engine's SRD 5.2 monsters hit softer than the old guideline): `src/data/elites.test.ts`. Reachability: `reachability.test.ts` (all
twelve turn up, none needs a `NEVER_APPEARS` entry; death knight only on floors 18 to 20).

**Balance.** First pass of numbers (guideline centre) cost 10 to 15 points of first-attempt clears on floors 15 to 19 (a wight lord, a
controller with a frightening spell and a slowing frost, was the top killer), so hit points were cut about 10 percent, the wight lord
lost its slow and some damage, the battle mage some control and a die, and DCs came down a point. Final check, expert bot, kit a, 24
runs per class and floor (96 per floor), before/after: floor 11 73 to 80 percent, 13 69 to 77, 15 75 to 76, 17 60 to 65, 19 88 to 83;
overall 72.9 to 76.2. Differences are inside the noise (a class row moves up to 30 points between two identical 24-run passes); the new
creatures kill about 10 of 95 failed floors, ahead of nothing but the old top killers (guardian naga, remorhaz, salamander). `depthScale`
was not touched. Cast crowding: with 3 to 4 themes each, the new creatures are 5 percent of monsters on floor 10, about 10 percent on
11 to 16, 19 percent on 17 and 28 to 31 percent on floors 18 to 20 (where the cast of a theme is small and rooms hold up to six);
72 percent of floors 10 to 20 hold at least one (floor 10: 45 percent, 18 to 20: 85 to 95). Per creature, share of floors 10 to 20 that
hold it: battle mage 20, wight lord 11, blackguard 11, warlord 10.5, death knight 9, arena champion 8, dragonsworn knight 7.7, banshee
queen 7.3, nightblade 6.5, dread captain 6.8, bone colossus 6.6, grave champion 4.6. If late floors feel too full of them, drop a
theme or two per creature before touching the numbers.

**Models** (`tools/assets/variants-elite.mjs`, no new downloads; textures 256 px; the shipped clips only, 70 to 300 kB each): `knight_black`
(Knight in black plate, red-black mantle, horns, two-handed sword, spiked shield), `skel_champion` (Skeleton Warrior, grey-green bone,
two-handed axe, skull pauldrons), `mage_battle` (Mage in battle blue, Knight helm, staff), `barb_gladiator` (bronze Barbarian, Knight helm,
short sword, round shield), `skel_captain` (Skeleton Rogue, sea-bleached bone, teal cloak, wide hat), `rogue_shade` (hooded Rogue in
violet-black, two daggers), `skel_lord` (Skeleton Mage, pale-green bone, gold horn crown, violet mantle), `knight_dragonsworn` (Knight in
bronze-red scale, horns, glaive), `skel_colossus` (Skeleton Warrior, ivory bone, ribs, skull shoulders, bone club; drawn 1.6 times
larger), `knight_warlord` (gold Knight, blue mantle, gold crest, great axe), `ghost_queen` (the Ghost, pale blue, bone crown),
`knight_death` (charcoal Skeleton Warrior, big horns, cape, black greatsword; 1.2 times larger). New in the pipeline: `kb.mount` takes
`local:{T,R,S}` (a transform in the bone's own frame; weapons in a hand slot point along +Y), the bases are the shipped models, so
`assets-src/base` is not needed for these. Tried and dropped after looking: a banner on the warlord's back (the banner mesh is
single-sided and vanishes), a dragon tail on the dragonsworn knight (hidden by the cape). In the preview the heroes' camera hides weapon
detail; the figures read by silhouette and colour. Test groups added to `monsterModels.test.ts` (`eliteTier`, `skeletonsAndKnights`).

**Elite templates** (`src/data/monsters/eliteTemplate.ts`, OFF by default: `ELITE_TEMPLATE_TUNING.enabled = false`, so nothing in the
bestiary or any tuned floor changes). `applyEliteTemplate(def, 'veteran' | 'champion' | 'dread')` returns an ordinary MonsterDef
`<template>_<id>`: Veteran CR +2 (hit points x1.3, AC +1, attack and DC +1, damage +2), Champion CR +3 (x1.5, +1 AC, +2, +2, damage +4,
Legendary Resistance 1), Dread CR +3 (x1.4, AC +1, +2, +2, damage +3, a Dread Aura fear emanation, frightened immunity, Legendary
Resistance 1); XP and proficiency bonus of the new CR, a bigger tinted model, themes and tactic kept, role at least elite, a boss is
refused. `buildEliteVariants(MONSTERS)` makes a variant of every non-boss, non-minion humanoid, undead or fiend of CR 4 to 10 (Veteran
below CR 7, else Champion, or Dread for undead and fiends). To use it: set `enabled` to true (src/data/monsters.ts then appends the
variants) and run a balance pass; the variants cost more XP than their bases, so rooms that field them are smaller. Tests in
`elites.test.ts` (CR, XP, dice, DC and attack bonuses, the base left untouched, bosses refused, unique ids).


**Item icons** (`src/ui/itemIcons.ts`, art in `public/assets/icons/`, 124 painted WebPs: gear, potions, wands, staves, tomes, misc): `itemIconFor(item)` picks an icon by magic item id, then runed weapon element (flame, storm, void, sun swords; crystal bow), then base weapon or armour, then worn slot; potions by id (resistance and giant strength by element); only the companion's collars have none and keep their SVG glyph. Shown as `<img>` (lazy, sized) in pack rows, equipped, worn and quick slots (gear view, hub and in-dungeon inventory), and shop and smith lists via `itemGlyph` in `gearView.ts`. Unused icons (no item in the data fits yet): amulet_tear, bolts, bone_armor, bone_harness, boots_shadow, boots_vine, frost_spear, greaves, helm_great, helm_winged, ice_shard, key, mantle_arcane, potion_flame_bomb, scroll, shield_round, venom_glaive. Tests: `itemIcons.test.ts`.

**Loot pop-up** (`src/ui/lootToast.ts`, `GameUi.loot(LootEvent)`): `explore.openChest` emits one `{ source: 'chest' | 'boss' | 'found', gold, items }` per opened chest (the boss hoard is source `boss`), next to the unchanged log line; chests are the only place the floor grants loot (no bodies, props, keys or scrolls exist yet; the hub's floor reward stays on the hub screen). A top-centre card (below the HUD's top row, taps only on the card) titled Chest, Boss hoard or Found, listing gold (`gold_pile`, or `coin_pouch` from 100) and each item through `itemGlyph` with the rarity colour of magic items. It never takes focus; a tap or Esc (unless a dialog is open) closes it, else 3.5 s (+0.6 s per line past three); pickups arriving meanwhile are merged into one waiting card; reduced motion drops the fade. Dev: `dev/ui-preview.html?screen=loot|loot-boss|loot-queue`. Tests: `lootToast.test.ts` (stub DOM, no jsdom in the repo), `game/lootEvent.test.ts`.

**In-dungeon HUD declutter** (`src/ui/hud.ts`, `hud.css`, `hudPrefs.ts`, `game/hudModel.ts`): the hero panel is compact by default (AC, name with "Lv 2", HP bar, one row of small pips for slots and features) and opens on tap to a "Slots" row plus features grouped by source (Class, Species, Feat, House rule; `HudModel.player.resources[].source`), choice kept per device in localStorage; potions and Hit Dice are no longer in it (Hit Dice are in the Short Rest tooltip); the empty red bar was the hidden "Down" chip overriding `[hidden]` (fixed). The log is a one-line ticker by default, tap or `L` to open (also per device). The companion box is a name and thin HP bar inside the hero panel, with one stance chip whose menu lists the four stances and the spells cast on the companion (`HudAction.forCompanion`). Quick-bar potions use the painted icons (`HudAction.itemId`); rider chips read "Hunter's Mark: auto / always / off". Dev: `?screen=hud-ranger|hud-ranger-combat`. Tests: `ui/hudPrefs.test.ts`, `game/hudFeatures.test.ts`.

**Portraits** (`src/ui/portraits.ts`, `portraitManifest.ts` generated by `tools/assets/build-portraits.py`, art in `public/assets/portraits/`, 72 painted 256 px WebPs): small views cut a 96 px cell from one of two atlases with CSS background (`thumbs-core.webp` 16 portraits ~60 KB, `thumbs-heroes.webp` 56 faces ~188 KB), over a species- or companion-coloured gradient in a fixed box (no shift, no blank flash). `warmPortraits()` (main.ts) fetches core, then heroes, at low priority when idle after the first paint; creation also asks for the hero atlas. 256 px originals only in the creation summary, and the victory screen (dragon tinted to the run's colour via a masked colour overlay, plus the hero). `CharacterBuild.portrait` (older saves: species sample). Shown: creation species step (sample on each card, faces under the chosen one), hero panel (40 px round), companion strip (30 px; `_alarmed` below half HP), companion picker, smith and apothecary headers. `public/sw.js` (registered by `src/sw.ts`, production only, cache name `tf-assets-<build id>`, old caches deleted on activate) keeps `/assets/` data files cache-first; pages and scripts stay on the network. Tests: `ui/portraits.test.ts`, `sw.test.ts`.

**Spell icons** (`src/ui/spellIcons.ts`, `spellIconManifest.ts` generated by `tools/assets/build-spell-icons.py`, art in `public/assets/spells/`, 80 painted 128 px WebPs): one 640x512 atlas of 64 px cells (63 KB), shown as percentage-sized CSS backgrounds on the action bar, More menu, companion spell menu, tooltip headers, and spell choices in the level-up and creation screens; atlas idle-loaded after first paint (`warmSpellIcons`) and requested as soon as a spell box is built. Seven spells borrow an icon (alias table in spellIcons.ts); every spell id resolves (test). Anything without a painting keeps its SVG glyph. Preview: `?screen=hud-caster-combat`, `?screen=hub-levelup&level=9`.

**Monster portraits** (`src/ui/monsterPortraits.ts`, `monsterPortraitManifest.ts` generated by `tools/assets/build-monster-portraits.py`, art in `public/assets/monsters/`, 108 woodcut 256 px WebPs): three 96 px-cell atlases split by depth band (floors 1-7, 8-14, 15-20; a portrait is packed into every band whose floors can field that monster, from `tools/assets/monster-floors.json`, which `GEN_MONSTER_FLOORS=1 npx vitest run src/ui/monsterFloors.gen.test.ts` regenerates from the encounter tables), about 190, 225 and 210 KB. The HUD warms the floor's atlas when idle at low priority (`warmMonsterAtlas`) and fetches it at normal priority when a fight starts; boxes are fixed-size dark squares until it decodes. Shown on the target card (56 px phone, 76 px desktop, square, dark frame) and the enemy tiles of the initiative strip (28 px). The variant is picked by hashing the creature id (stable through a fight and a resume). 160 of 228 monster ids have a portrait (aliases in the script for the goblin minion, kobold war bands, werecreatures, golems and so on); dragons, bears, crocodiles and a few others keep the letter tile. Tests: `ui/monsterPortraits.test.ts`.
**Hub sections** (`src/ui/hub.ts`, `hubTabs.ts`, `screens.css`): "A Moment of Rest" opens on a tab bar (Level up while one is waiting, Apothecary, Smith, Gear, Companion once offered) instead of one long page; default Apothecary, last tab remembered per device (localStorage `tf-hub-tab`, try/catch). A compact summary (name, species class, level, HP, AC, gold) sits in the header; the equipment, quick slots and pack are under Gear (painted icons through `itemGlyph`). A dot on Gear marks pack items not yet looked at this session, on Companion an unchosen one. At 1100x640 and up the shops show the Gear pane beside them; phones show one section at a time. Keys: 1 to 9 pick a section, arrows/Home/End on the bar. Descend stays fixed in the footer. Tests: `ui/hubTabs.test.ts`. Dev: `?screen=hub|hub-pack|hub-smith|hub-companion`.

**Prop detail pass** (`src/render/crystals.ts`, `props.ts`, `propsLandmarks.ts`): crystals are a procedural druse (seeded, 8-11 flat-shaded hex-prism shards with off-axis pyramid tips fanned over a displaced rock base; shards unlit and tinted per instance by the theme crystal colour); the depths obelisk landmark is code-built again (stepped plinth, trim bands, rune faces; the Kenney monolith read as a dark navy box); chain, rubble, crucible and candelabra got real silhouettes and lighter iron/brass; the depths prop palette is lighter. `buildPropGeo(type, look)` is exported and `propBudget.test.ts` caps every code-built prop at a per-type triangle budget.

**Fur folk species** (`src/rules/species.ts`, `src/core/fur.ts`, `src/render/furFolk.ts`, `src/game/heroLook.ts`): two original species with ears and tails. Whiskerfolk: Claws (unarmed 1d6 slashing, shown as "Claws"), Soft Landing (half damage from a fall via `enterHazard`; lava is not a fall), Quiet Paws (Stealth proficiency through `speciesSkills`), Pounce (bonus action, once per short rest, +4 cells of movement). Hopling (Small, or Medium by the `hoplingSize` choice): Long Ears (+5 passive Perception, also trap sense), Hard to Surprise (a successful monster ambush does not Surprise the hero: no Initiative disadvantage), Spring Away (automatic reaction, once per short rest: a melee hit leaving the hero below half HP hops it up to 2 cells away, no opportunity attacks), Light Feet (`lightFeet` flag: cost-2 terrain that is not shallow water costs 1; today only shallow water is difficult terrain, so this is dormant until rubble or undergrowth cells exist). Darkvision is not modelled (no species has it). Fur is a species choice (`fur`: cats ginger, tabby, black, cream, calico; rabbits brown, white, grey, black-and-white "patched", sandy); picking a painted face suggests its coat (`coatForFace`). Look: the hero GLB is dressed at load (`dressFur`): skin-swatch triangles get a position-mapped 32 px fur texture (stripes, calico or patches) through a second material group, lighter lower face by vertex colour, ears (pointed with warm inner tone, or long rabbit ears, one floppy for some faces), a short muzzle with nose, whiskers or front tooth, and a swaying tail (tapered tube, vertex-shader sway) or round puff; under 450 triangles, no texture files. Portraits `hero_hopling_1..8`, `hero_whiskerfolk_1..8` are in the hero atlas (about 240 KB). Companions say one line about the species on floor 1 (`SPECIES_BARKS`, kind `meetSpecies`). Dev: `?species=hopling&fur=white&face=hero_hopling_4`, `dev/hero-looks.html?looks=whiskerfolk:archer:tabby`. Balance (floor fit, kits a and Ranger, floors 5/9/13 at x0.6 and x1, 60 runs each): Fighter clear rate human 57%, orc 56%, dwarf 59%, hopling 52%, whiskerfolk 52%; Ranger human 56%, orc 54%, dwarf 56%, hopling 54%, whiskerfolk 52%: no outlier (the bot does not use Pounce). Tests: `rules/furFolk.test.ts`, `render/furFolk.test.ts`.

## The Sunken Necropolis (2 December 2026)

The seventeenth theme, `necropolis` (the drowned temple is the sixteenth), a buried desert tomb city: sand-choked halls of sandstone and blue-black basalt, gilded burial goods, braziers, beetle husks and trapped corridors.
Home floor 17 (`HOME_DEPTH`), `THEME_RANGE` 14 to 19, so randomized runs place it on one or two of those floors (the fixed run is unchanged).

- **Layout** (`src/gen/themes/necropolis.ts`): the crypt's lattice of mirror-symmetric halls and straight 2-wide corridors (`genCrypt` with a `necropolis` option: no moat, fewer cross rooms, a new
  sand-choked `dunes` hall, set pieces ambulatory / grand nave / collapsed floor / pit hall), then its own dressing pass: crypt pillars become reed pillars, urns burial jars, rubble half sand; drifts along
  walls (nine to fourteen in a dunes hall, where they are difficult ground: `sand_drift` joins `DIFFICULT.props`), husks in corners, steles on the walls of long halls, burial goods in vaults, jars in tomb halls,
  corridor drifts, warm braziers with one in five faded turquoise. Crypt floors are byte-for-byte unchanged (the option only changes weights when set).
- **Props** (`src/render/propsTheme/`, nine, all under the default budgets): `canopic_jar` (4 lids), `sand_drift` (seeded heightfield), `bundle_pillar` (4), `burial_case` (upright, leaning, fallen, split), `stele` (3),
  `burial_goods`, `scarab_cluster`, `bier`, and the landmark `lm_tomb_gate` (a sealed gate with glowing invented glyphs; light `LIGHT_DEFS`). Glyphs are invented bars and ticks, no real script or symbol.
  Reused: sarcophagus, statue, brazier, fallen and broken columns. Droppable under the triangle cap: `scarab_cluster`, `sand_drift`, `burial_goods`.
- **Dressing** (`dressData.ts`): purposes burial, embalming, frieze, sanded, reliquary; vignettes jars, cases, stelae, biers, sarcophagi, offerings, sandfall, beetles. `sanded` takes no rug or hanging.
  Decals: sand drift, dust rubble, bone scatter, sand spill, beetle trail, gilded seal (boss hall and reliquary) and broken mosaic. Rugs: crimson medallion and runner, candle, grey, reed mat, round reed mat, and the glyph runner. Hangings: the ancient set (plaque beast plus frieze procession, scarab banner, stone lion plaque and gilded lozenge, weighted double) or the machine set (deco sun, chevrons, golem, shapes).
- **Look and sound**: warm ochre floor, dark basalt walls, brazier gold with faded turquoise accents (`themeLooks.ts`); ambience bed of dry draught, drone, falling sand, beetle ticks and a far bell; music Satie
  Gnossiennes 1 to 3 and the Death of Aase.
- **Traps** (`gen/traps.ts`): the necropolis gets one more trap than its depth gives and puts nearly all in corridors; the pit is a Sand Pit, the statue casts necrotic.
- **Cast** (`data/monsters/necropolisCast.ts`, existing monsters only): mummies, wights, wraiths, specters, shadows, skeletons, zombies, crawling claws, grave champions, bone colossi, banshee queens, the death knight, flesh golems,
  animated armour, sphinx of lore, nagas, basilisks, lamias, cultists and the Scaleborn tomb-robbers (warband templates in `encounterTemplates.ts`); shield guardian, stone golem, clay golem and vampire spawn as elites (`bossElites`).
- **Bosses**: mummy lord 14 to 16, lich 17 to 19 (`THEME_TUNING.necropolis`). The ruin keeps only the vampire (13) and has its giants back (14 cloud giant, 16 and 18 storm giant).
  Boss kits, banes and lair actions are the boss's, so they carry over (docs/BOSS_KITS.md).
- Preview: `/dev/render-preview.html?gen=1&theme=necropolis&depth=17&enc=2` (new `traps=1&at=trap&trapN=0` shows a floor's traps). Tests: `src/gen/necropolis.test.ts`; `KF_THEME=necropolis` for `kitFloors.test.ts`.

## Boss kits, banes, names and the intro (1 to 3 December 2026)

Detail, tables and measurements: `docs/BOSS_KITS.md`. A floor's boss may roll ONE of thirteen kits (Berserker, Assassin, Grappler, Pack alpha, Warlord, Dark priest, Spirit guardian, Hexer, Monk master, Reckless brute, Duelist, Warded foe, Summoner; `src/rules/bossKits.ts`, `BOSS_KITS`) on 70% of floors from floor 3 (`KIT_TUNING.chance`), seeded from the floor seed. A kit is a few extra tricks (monster Rage, Sneak Attack, Seize, Hold Person, Spirit Guardians, Fear, Stunning Strike, Reckless Attack, Cutting Words, Dread Presence and Charm, Summon Aid...). One consumable on the same floor, its **bane**, counters it: a cache the hero can find (never in the boss room, DC 8, a note tied to it). A boss with no kit has a **creature bane** for its own signature threat (dragons: the breath's Resistance, Heroism, Speed). The companion says "Drink the ..." when the fight opens; the bot drinks it. Kitted bosses have at least 12 x floor + 36 hit points, at most 1.5 times from a kit; all tuning is in `KIT_TUNING` with `kit@boss@lo-hi` keys.

- **Names and intro.** Every floor boss has a made-up name and an epithet (a Markov model per creature family, `src/rules/bossNames.ts`; samples in `docs/BOSS_NAMES_SAMPLE.md`). The fight opens with a cinematic intro card (portrait, name, one spoken line, the bane in the pack or the floor's note; 3 s, 1.2 s for a family seen before in the run; any key skips; the Talk chip is off).
- **Floor clears** (expert hero + Blink Dog, kits at 0.7, 60 runs a cell, seeds 4000 + depth, 2 December): floors 3 to 20 reached 72, 68, 67, 68, 65, 67, 72, 63, 58, 58, 58, 57, 57, 52, 58, 52, 55, 42% against the target 72 - 1.4 x (floor - 3) (72 down to 47); floor 9 stays 8 high (its room budget jumps in chunks) and floor 20 is 5 low. The necropolis floors 14 to 19: 63, 50, 50, 53, 53, 50.
- **Late-boss toughness** (the gently rising curve, floors 10 to 19): archmage, erinyes, marilith, balor and rakshasa carry summon spells, Power Words and Legendary Resistance (`src/data/monsters/lateBosses.ts`); non-iconic late bosses (fire, cloud and storm giant, marilith, erinyes) got kits; `LATE_BOSS` raises boss hit points, damage, DC and attack by a per-floor step table (cut on the lair bosses, `perBoss`). Floors 3 to 9 are smoothed with `hpEase` and `depthScale`.
- **The lich casts like a 5e lich:** Misty Step out of melee, Shield and Counterspell reactions (`MonsterDef.features`, generic; `casterDefences.test.ts`).
- Not done: the intro's "Talk" parley, a second boss phase; the assassin bane (Dust of Appearance reveals but does not stop a sneak attack).

## Lair actions and the undead lair floors (3 December 2026)

Detail: `docs/BOSS_KITS.md`, "Lair actions". A boss with a lair list (adult white, silver and green dragons, the aboleth, the lich, the mummy lord, the vampire; the adult red dragon's list is data only, floor 20 keeps `src/core/lair.ts`) takes one lair turn a round on Initiative count 20 while the fight is in its boss room. It lands what it announced the turn before and announces a new, different action, its cells marked on the board, with a violet "Lair" chip on the initiative strip. Actions are data (`src/data/monsters/lairActions.ts`: bursts, lines, saves, difficult or slick or hurting ground, a summoned spirit). Hero and companion step off marked cells. The lich and the mummy lord moved from the ruin to the necropolis (mummy lord 14 to 16, lich 17 to 19); the ruin kept the vampire (13) and got its cloud and storm giants back.

Boss-room win rates, lair off / on with no bane / with the bane (40 fights a cell): white dragon ice 12 70 / 40 / 70, ice 16 63 / 55 / 63; silver ice 17 93 / 75 / 83; green ruin 15 78 / 35 / 53, ruin 17 75 / 53 / 68; aboleth marsh 10 75 / 38 / 73; vampire ruin 13 68 / 23 / 50; mummy lord necropolis 14 80 / 25 / 85 and 16 75 / 45 / 75; lich necropolis 17 65 / 30 / 85 and 18 90 / 75 / 85 (the necropolis rows at 20 fights). The lair costs the hero 10 to 40 points. The ramp is reduced on these bosses so the lair does the work.

## Summons, summon spells and Power Words (2 December 2026)

Detail: `docs/SUMMONS.md`, `docs/SUMMON_SPELLS.md`. A summon is a creature that joins the fight on its summoner's initiative and plays on its own (monster AI, or the companion AI on the hero's side): at most 3 a side, gone with no loot when the fight ends, it drops, the summoner's concentration breaks or the summoner dies. Spirit templates (fire, earth, air, water, and the new celestial, drake, thicket, aberrant, shadow) scale with the cast level and are capped at half the floor depth. Sources: summon items (Elemental Gem, Bag of Tricks, Figurine of Wondrous Power, Horn of Valhalla; a pool refreshed by taking the stairs), the Summon Aid monster feature and the Summoner boss kit, eleven "Call ... Spirit" spells (Ranger 5/9/13, Paladin 17, Wizard Knight 13/19) that the bot plays, boss lair actions, and the summon spells and Power Words of the five late bosses. Power Word Stun, Kill and Heal are in the engine; no playable class reaches an 8th or 9th level slot, so only monsters cast them today. Measured: items lift a floor 4 boss room from 25% to 31 to 50%, a floor 7 one from 63% to 69 to 88%, and the stone golem duel (floor 10) from 18% to 58 to 80%; Call Wild Spirit adds about 5 points for a Ranger of level 5 to 8 and nothing above (tables in the two docs).

## The Scaleborn (2 December 2026)

Detail: `docs/SCALEBORN.md`. Five original dragonborn soldiers of CR 3 to 7 (Rimescale Stalker, Venomscale Whisperer, Cinderscale Ravager, Stormscale Windfist, Mirescale Bloodcaller; `src/data/monsters/scaleborn.ts`), one per chromatic colour and a class no other humanoid plays, each with a breath weapon and a **Death Throe** (a burst when it dies, with ground effects drawn on the board). They use generic engine pieces (monster Rage, Relentless, Hunter's Mark, Volley, Cutting Words, Bardic Inspiration, Deflect Missiles, Twinned and Quickened spells), appear in peaks, ruin, hell, ice and, as tomb-robbers, the necropolis, from floor 5 (Stalker) to 14 (Bloodcaller) by CR (`monsterMinDepth`), have whole dragonborn heads built from parts on the existing rigs, and were checked against SRD monsters of the same CR (`SCALEBORN_SIM=1`).

## Fight objectives (3 December 2026)

Rules: `docs/DESIGN.md`, "Fight objectives". On about 28% of the eligible ordinary combat rooms from floor 3 (`OBJECTIVES.chance`, `src/rules/objectives.ts`) the fight has a clock beside "kill everything", ticking on the same count-20 turn as lair actions, shown as a chip on the initiative strip, with a banner and a bark in each companion's voice.

- **Ritual:** a caster chants for 3 rounds (4 from floor 9) at a focus. Damage forces a concentration save; grappling it, dragging it off, or knocking over the focus (Strength or Dexterity, DC 12) stops it. If it finishes, a spirit comes, the enemies heal 20% or three bursts hit the hero's side.
- **Alarm:** a fast low foe dashes for a gong 12 to 16 walking steps away (at least a full Dash, in its own room or the room it rouses; the first commit put it 4 to 6 steps off); ringing it brings up to 4 creatures from the next room a round later.

Planned from the seed, stored per floor; the sim bot and the companion go for the chanter and the runner first (weight 3). Tests: `src/rules/objectives.test.ts`, `src/game/objectives.test.ts`. Measurement: inside `KITFLOORS=1` (`KF_OBJ=off`, `KF_OBJCHANCE`). Whole-floor clears with objectives and objects on, floors 3, 6, 9, 12, 15, 18 (40 runs, 3 December): 70, 78, 63, 40, 50, 48% against 78, 65, 70, 58, 55, 55% with both off; floor 12 (the clay golem floor) is the one that may need a retune (docs/BALANCE.md).

## Parley with sub-bosses (4 December 2026)

Rules: `docs/DESIGN.md`, "Parley". On about 30% of floors 3+ with a foe-carried key, that foe is a talker (`src/rules/parley.ts`, `src/game/parley.ts`) and offers knights and knaves (`src/puzzles/knights/`, 100 puzzles trimmed from the owner's pack by `tools/trimKnights.mjs`; `src/ui/parley.ts`) before the fight. Win: the key and the talker as an ally for the floor. Lose: the foes get a surprise round. No bane on those floors. State is in `FloorState.parley` and the resume snapshot (`FloorBase.parley`). Tests: `src/rules/parley.test.ts`, `src/game/parley.test.ts`. Harness: `PARLEYFLOORS=1 npx vitest run src/balance/parleyFloors.test.ts` (numbers below). Balance (`PARLEYFLOORS=1`, expert hero + Blink Dog, floors 3 to 18, 12 parley floors each, 192 in all, one pass, noise about plus or minus 8): first-try clear on parley floors **89.6%**, the same floors with a bane (kit forced on) 58.9%, the same floors plain 73.4%; the bot won the game 76.6% of the time. A nearly dead ally (`PF_ALLYHP=0.05`) gave 81.3%, half hit points plus leaving at half 89.1%, leaving at half alone 89.6%: so most of the swing (about 8 of 16 points over plain) is the talker leaving the fight and the missing bane, not the ally's blows. Weakening the ally does not move it, so `allyHp` 1 and `allyLeavesAt` 0 stay; if parley floors prove too soft, lower `PARLEY_TUNING.chance` or make a won game cost the guards' first strike. Preview: `dev/parley-preview.html`. Not done: a practice lesson for knights, mid-puzzle reload may re-offer.

## Escapes (3 December 2026)

Rules: `docs/DESIGN.md`, "Escapes". At most one escaper a floor, planned from the seed (`ESCAPES`, `src/rules/escape.ts`, `src/game/escape.ts`). The **key-holder** (a mage, archmage or another caster with Dimension Door, Teleport, Plane Shift, Etherealness...) below 40% hit points leaves the fight with the key. The boss-door key-holder runs into the boss room and opens the door behind it, then waits to join the boss, so nothing is locked off; a vault key goes to the room nearest the boss that the hero reaches without the key. The **vampire** (SRD Misty Escape) turns to mist at 0 hit points (not radiant) and lies at 1 hit point in a coffin in another room, regaining 10% per room the hero enters (up to 50%); the second fight is at the coffin. A planning count over 12 seeds and floors 5 to 19 gave 16 key-holder escapers in 180 floors. Escapes on vs off in rooms: no large effect (docs/BALANCE.md).

## Attackable objects (3 December 2026)

Rules and table: `docs/DESIGN.md`, "Attackable objects". Fifteen kinds in `src/core/objects.ts` (`OBJECT_KINDS`, `OBJECT_TUNING`):

- volatile: powder keg, alchemist's jar, frost urn, lightning coil, spore pod (they burst when broken, and chain);
- hatching and sealed spawners: egg sac and summoning idol; sarcophagus and cage;
- hidden spawners: plain sarcophagus, crate, urn, web bundle (they look like dressing);
- boss anchors: the lich's soul jars (10 HP a turn each) and the mummy lord's canopic jars (resistance to all damage).

An object is a Creature of faction `object` (`src/rules/objects.ts`): DMG armor class by material and hit points by size, no turn, never in the initiative, attacked only by the hero's side. Placement `src/gen/objects.ts` (floor 2 on; spawners floor 3 on), bot and companion policy `src/rules/objectPolicy.ts`, badges `src/game/objectMarks.ts`. In the UI: a blast square preview on hover or aim, tooltips, round badges (hatch countdown, padlock, anchor gem), a break sound and a floor decal (the twelve `broken_*` decals). Models: pack models for keg, crate, coffin, altar, cage and vases (`src/render/objectModels.ts`), code-built models for jar, coil, pod, egg sac, idol, soul jar, canopic jar and cocoon (`src/render/objectProcModels.ts`). Switches: `OBJECT_TUNING.enabled`; harness knobs `KF_OBJECTS=off`, `KF_OBJSTATS=1`, `OBJECTFIT=1` (anchors: up to 45 points harder in the lich 17 room with its bane in the pack, little else; docs/BALANCE.md).

## Review fixes (23 December 2026)

- **Input is held during a rest, a cast or a chest lid** (`Explore.resting`): a tap could walk the hero into a fight, or drink a potion, before the rest or the loot was applied. A chest counts as opened only when its loot is handed over (`Explore.openLid`), so a snapshot in between never loses the loot or the key.
- **The stairs are taken only by a walk to them.** A path that crosses them goes on, open or sealed.
- **The turn no longer ends by itself while the action can still Dash or Dodge** (`CombatController.hasUsefulOptions`).
- **Saves:** a value that does not fit in localStorage is read back from memory instead of the stale stored one; deaths and time played are saved at the death screen and on save and quit.
- **Phone landscape:** the rider chips stand over End Turn, and the prompt stacks above the suggestion.
- **Wording:** no article before named bosses, prompts and one-off hints say "Click" to a mouse player, the chest pop-up names the item.

Tests: `src/game/flowGuards.test.ts`. Decided by the owner: Banishment on a lone boss still wins the fight at once (house rule, `settleHolds`).

## Brighter rooms, floor map and two stairs (23 December 2026)

Rules: `docs/DESIGN.md`, "Floor map" and "A choice of stairs".

- **Hero and rooms.** The hero and companion are lifted and rim-lit (`PARTY_LOOK`, `src/render/creatureLook.ts`), the hero's light follows the hero and not the camera, indoor rooms are baked 20% brighter (`ROOM_LIFT`), the camera sits closer (`coverageCellsLarge`) and frames the first room on arrival (`frameArrival`).
- **Beyond the walls.** `src/render/backdrop.ts`: one dim faceted rock sheet instead of an empty colour. The forest and the fen get undergrowth (`ThemeLook.under`); ice, peaks and ruin keep their sky.
- **Tips** wait while a boss, parley or cage card or the map is up (CSS, `src/ui/hud.css`).
- **Map.** Model `src/game/floorMap.ts`, screen `src/ui/floorMap.ts`, `GameUi.showMap`. On a phone the map button carries the floor's number in place of the floor label.
- **Stairs.** `forkThemes` (`src/core/themes.ts`) redraws the run from the side floor; `RunState.route` and `SaveGame.route` hold the themes once a side stair was taken (absent: the seed's plan), `HubSave.fork` the pick in the hub. `src/game/stairs.ts` reads the cards' facts from the generated floors. The autoplay bot always takes the main stairs, so the balance numbers are unchanged.

Tests: `src/core/forkThemes.test.ts`, `src/game/stairs.test.ts`, `src/game/floorMap.test.ts`.

## New bodies for ten monsters (23 December 2026)

- **Built in code** (`src/render/beastBodies.ts`, keys `BEAST_KEYS`): marilith (coiled tail, six sword arms), centaur trooper, lamia, griffon, hippogriff, harpy, giant vulture, hydra (five necks that weave and strike out of step), animated flying sword. They share one upper body, one set of legs, one feathered wing and one jointed chain (tails, necks). Sizes come from the visual's `scale` alone (`fixedScale`). `outline: true` gives them the dark outline of the loaded models. The Bronze Griffon figurine wears the griffon too.
- **Kit-bashed on a hero rig:** medusa (green skin, `snake_hair` accessory), rakshasa (tiger coat in `MONSTER_COATS`, never offered to a hero; short ears, fangs, bars).
- **Shared kit:** `src/render/bodyKit.ts` (colours, `Kit`, `Drive`), moved out of `sphinxBody.ts` and `procBodies.ts`.
- **Fixed:** `dressFur` furred the outline hull as well, so Whiskerfolk and Hopling heroes had a black head at medium and high quality.

Second round (`src/render/wildBodies.ts`, keys `WILD_KEYS`, dressed after the monsters' portraits):

- **One hunched two-legged beast** (`brute`) with different heads, coats and dress: werewolf, wererat, wereboar, weretiger, werebear, owlbear; the ettercap adds a paunch and four spider legs on its back.
- **On their own:** mummy (wrapped limb by limb), drider (eight stepping legs under the shared upper body), satyr (goat legs, horns, panpipes that come up when it casts), djinni (spinning whirlwind, cloud hair, lightning; it blows away when it dies), treant (the awakened tree is the same body, smaller, with autumn leaves).

Third round:

- **The last five weak models** (`src/render/oddBodies.ts`): merrow, vampire spawn, half-dragon, azer sentinel, shambling mound.
- **Enemy casters** (`src/render/casterBodies.ts`): mage, archmage, battle mage, cultist fanatic, priest, priest acolyte, druid, dryad. One tall robed body with grown-up proportions, dressed eight ways, in place of the small big-headed mage rig; skin, hair and beard vary with the seed.
- **Deleted model files:** `beast_lamia`, `hydra_green`, `horseB`, `birb_vulture`, `birb_gold`, `bear_owl` (older sections of this file still name them). `mage_battle` lost its last user in this round and is still shipped.

## Heroes that look like their portrait (23 December 2026)

- **Face to mini.** `src/core/heroFace.ts` lists hair colour and style, beard and horns for each painted hero face; `folkOf` (`src/game/heroLook.ts`) turns that into `VisualSpec.folk` and `src/render/heroFolk.ts` builds it: a whole dragon head and tail in the scale colour, tiefling horns and spade tail, elf, orc and tiefling ears, tusks, beards, braids, long hair, curls. **A new hero portrait needs a row in `heroFace.ts`** (`heroLook.test.ts` fails without one).
- **Robes.** A hero on the mage rig is drawn 17% taller with a smaller head (`headScale`) and a long robe and mantle (`robe`), trimmed by class.
- **Class colours.** `src/core/livery.ts` gives each class a cloth colour and a badge (fighter red, swords; paladin blue, sun; ranger green, arrow; cleric white, star; warlock violet, eye). `src/render/liveryMesh.ts` draws them on cape, breast, shield, tabard and helmet plume. **A new class needs a row there.**
- **Show helmet.** A switch on the gear screen (hub and pack) sets `CharacterBuild.hideHelm`; looks only, saved with the hero, absent when what they wear has no headgear.

## Balance harnesses

Every harness, its switch, what it measures, its run time and the latest numbers are in `docs/BALANCE.md`. The difficulty target is a first-try whole-floor clear of 72 - 1.4 x (floor - 3) percent (plus or minus 8) for the expert hero with a Blink Dog.
