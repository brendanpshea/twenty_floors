# Twenty Floors: design

An open-source, turn-based dungeon crawler for the browser. One hero descends
twenty procedurally generated floors, fighting monsters from the D&D SRD 5.2.
Clearing a floor grants a level, so clearing floor 20 means reaching level 20.

## Pillars

1. **Feels like a modern RPG.** Baldur's Gate 3 is the reference: orbit camera,
   click or tap to move, an action bar, visible dice and hit chances, no rules
   knowledge required to start.
2. **Every floor is a place.** Floors are generated, themed and use height and
   space. A crypt, a cave and a chasm should feel like different levels, not
   reskins of one layout.
3. **Runs on a cheap laptop or tablet.** Small download, low draw-call count,
   touch as a first-class input. Phones work but are not the design target.
4. **Open all the way down.** MIT code, CC0/CC-BY assets, SRD-only rules content.

## Decisions

| Topic | Decision |
|---|---|
| Combat | Turn-based on a square grid. 1 cell = 5 ft. Diagonals cost 1. |
| Exploration | Free tap-to-move on the same grid. Entering a room with monsters starts initiative. |
| Camera | Orbit/zoom/pan, top-down three-quarter view. Never first-person. |
| Rules | SRD 5.2, bent where solo play needs it (see "Solo balance"). |
| Death | Restart the current floor from its entrance. The run's save is written on floor entry; a mid-floor snapshot (see "Saves") lets a reload pick a live floor up where it was, never a lost fight. |
| Progression | Clear the floor (defeat its boss) to unlock the stairs. The hub between floors gives the level-up, an apothecary (potions, one curio), a smith (upgrades the gear you own, for gold) and a full rest. |
| Characters | A real creation engine (species, class, background, abilities), with a small content set to start. Two original fur-folk species (Hopling, Whiskerfolk) join the SRD-style seven, with their own traits and fur colour choice. |
| Art | Stylized low-poly. Procedural geometry for architecture, free open glTF models for creatures. |
| Asset licences | CC0 and CC-BY (any version) are both acceptable. Free assets only: no purchased or commissioned packs for now. Creature variety comes from recolouring and kit parts on the rigs we have (see `docs/research/kitbash-findings.md`). |
| Later floors | Floors 4 to 20 follow `docs/research/roster-options.md`. The final boss on floor 20 is the Adult Red Dragon. |
| Rests | Two kinds, as in the tabletop rules. A **long rest** fully heals and restores everything; it is possible only at the safe rest sites found on each floor (two per floor, each usable once: one about midway, one on the approach to the boss) and in the hub. A **short rest** can be taken anywhere while exploring, as long as no enemy is in view: it spends Hit Dice automatically, without waste, and restores short-rest abilities. Neither kind works with a living enemy in line of sight within 12 cells ("Enemies nearby"); a hostile the hero can see within 9 cells walking joins a fight even from another room (`SPOTTED_AGGRO_RANGE`), and one is re-checked right after a victory. One short rest per long rest (so up to three per floor). |
| Hosting | Static site on GitHub Pages. Saves in localStorage. No backend. |

## Solo balance

5e assumes a party of four. We adjust rather than pretend:

- The hero takes maximum hit points per level.
- **Last Stand.** Once per floor, when damage would reduce the hero to 0 HP,
  the hero drops to 1 HP instead. This replaces death saves. It is a visible
  resource that refreshes on entering a floor, not on a short rest. Monsters
  do not have it. It (or a caster's rescue, spent first) also answers petrification,
  which would end the fight at any health. Last Stand, Relentless Endurance and Death Ward come first.
- **Downed, not dead.** With a companion in the fight, a hero at 0 HP (after
  those) falls Unconscious instead of dying and rolls SRD death saves; damage
  while down is a failed save, a critical hit two. Monsters turn on the
  companion, which puts the hero first: it heals the hero, or walks over and
  Rouses it (feeds it a healing potion, else the hero stands at 1 HP, once per
  fight). The fight is lost when the hero dies or when the companion is gone
  with the hero still down. Without a companion the hero dies at 0 HP.
- Each floor has two rest sites, each good for one long rest. The hub is a long rest too.
- Short rests follow the tabletop Hit Dice rules, limited to two between long rests.
- A prone creature stands automatically at the start of its turn for half its
  speed, and a creature held by an indefinite restraint (a spider's web) can
  spend its action on a Strength check to break free.
- A ranged attacker at least two elevation steps above its target gets +1 to hit.
- **Weapon slots.** Every character has a main hand, an off hand and a
  separate ranged weapon slot, all equipped at once, and switches between
  melee and ranged for free. An off-hand shield keeps its AC bonus even while
  a two-handed bow is being shot. This is a deliberate departure from the
  tabletop rules.
- Encounters are budgeted for one hero: one to four monsters per combat room
  (about 1.8, 2.2 and 2.5 on average on floors 1 to 3), with at most one
  monster above the hero's level in CR.
- **Swarm rooms (house rule).** Now and then (about one combat room in six
  from floor 2, never the boss room, at most two a floor) a room holds a crowd
  of 5 to 10 weak monsters of one family instead: a rat swarm, a skeleton
  rank, a goblin war band, a cultist mob, an imp flock. They are far below the
  floor's usual CR but able to hit the hero, and cost about what a normal room
  costs after the SRD crowd multiplier (x2 for 3-6, x2.5 for 7-10). Identical
  monsters in a crowd of four or more share one Initiative count (SRD) and show
  as one tile in the initiative strip. Tuning: `SWARM_TUNING`.
- **Caster screen (house rule).** Casters pair naturally with crowds, which
  block the hero's way to them. Now and then (about one combat room in eight
  from floor 3, never the boss room, at most one a floor) the room's group is a
  support caster (Priest, Druid, Cultist Fanatic, Drider, Spirit Naga: the
  monsters whose tactic is `controller`) standing on the far side of a screen
  of three to eight weaker creatures of the theme. The screen is placed between
  the way in and the caster, and the group is priced like a swarm (the SRD crowd
  multiplier). A controller stays behind its allies and out of the hero's reach,
  casts its best control or support spell first (hold, web or entangle the hero,
  outline it with Faerie Fire, bless its side) and attacks only when no spell is
  worth casting. It keeps one concentration spell at a time, and damage to it
  can break the spell, so reaching the caster is the hero's answer. Tuning:
  `CASTER_SCREEN` in `src/rules/casterScreen.ts`.
- A fight starts when the hero steps into a room with living monsters, or
  comes within 7 cells of walking distance of one with line of sight. All
  living monsters of that room join.
- Bosses for the first three floors: Goblin Boss, Ghoul, Ogre. The Ogre fights
  without an escort; the Bugbear Warrior is an elite.

Numbers are tuned by simulating whole floors headlessly (`src/balance`), not
by feel. Targets for a first attempt by a player who rests and shops
sensibly: 80 to 90% on floor 1, 70 to 80% on floor 2, 60 to 75% on floor 3.
The archer starting kit is well behind on floors 2 and 3 and is the harder
choice.

Weapon Mastery follows each weapon's SRD mastery property. All eight are
implemented: Slow, Vex, Sap, Topple, Push, Graze, Nick and Cleave. The hero has mastery with three weapon kinds,
filled from the starting kit.

Magic weapons, armor and shields (+1 to +3) add their bonus to attack and
damage or to Armor Class. They do not appear on floors 1 to 3; +1 items enter
chests from floor 4, +2 from about floor 9, +3 from about floor 15 (the
higher tiers in boss chests only). Upgrades should be found, not earned:
the apothecary sells potions, oils, special arrows and one rotating curio (a
single magic item, never legendary, never plain +N gear), never weapons, armor
or shields. The smith upgrades the PLAIN gear a hero already owns for gold, at the
gear schedule's levels (armor tier, then +1 to +3; items with magic of their own
cannot be changed), and buys spares at half value. Chests lean toward what the
smith cannot make (runed gear, wondrous items, rings, collars, tomes) and
only occasionally give a plain +N item. See docs/STATUS.md for gates and prices.

## Making it a thinking game

The owner wants intellectual challenge, not hack and slash. Decided so far:

- **Terrain is a weapon.** Any creature can Shove (the SRD's unarmed-strike
  option: push 5 ft or knock prone). A creature forced into a chasm falls,
  takes 1d6 per floor depth for a chasm on floors 1-3 and 2d6 per depth from floor 4 (at most 20d6, reached on floor 10) or 1d6 per depth for lava, and climbs back out at the edge, prone;
  lava does the same as fire damage. This applies to everyone: monsters can
  shove the hero in. Ice makes a pushed creature slide a cell further. Cover
  follows the SRD (+2 or +5 to AC and Dexterity saves). Monsters understand
  hazards: they avoid edges and use them against the hero.
- **Monsters fight in roles and formations.** Each monster has a tactic
  (brute, skirmisher, archer, caster, controller, leader, lurker, guard) and each
  room a formation that places them: a shield wall with archers behind, snipers
  across a gap, an ambush, a camp, a boss with an escort. The player reads the
  room from the doorway and chooses an approach. There is no preview of enemy
  moves.
- **All treasure is in chests, and chests are locked by puzzles.** Generated
  logic puzzles with one solution, sized to a per-player rating. The timer
  sets the quality of the loot. A puzzle can be skipped for a reduced reward.
  Seven kinds (rune grid, tumblers, conduits, wards, picture-cross, potion
  drop, strongbox packing), each provably solvable, with an adaptive 1..10
  rating per kind and a guided practice lesson. Adaptive means doing well
  brings tougher puzzles sooner: a few fast golds climb 1-2 levels each, a miss
  eases down more gently, depth adds only a small nudge, and the knights (and
  chess) parley games use the same model. The rating is a per-device player
  profile (`twenty-floors.puzzleSkill`): a new run starts from it minus a 0.5
  rust margin, never below the starting rating. Content such as big picture
  boards is gated by the difficulty number, never by depth. The picture-cross lock draws the chest's own reward:
  its filled tiles become the item's painted icon when the lock opens. The
  potion lock is the one turn-based, spatial kind: a fixed queue of two-colour
  capsules is dropped into a flask to clear curse motes (four in a line, chains
  fall out of gravity), with Undo instead of a penalty for thinking.
  The strongbox lock is the packing kind: polyomino treasures (sometimes with a
  few already in the box) must fill a chest's interior exactly; pieces are
  dragged, tapped or keyed into place, turned (and from the middle levels
  flipped), and a hint words where one fits ("the L-shaped piece fits in the
  top-left corner, turned once"). Boxes usually have several fillings: more
  ways to fill them means an easier lock.
- **Gold has to buy more than healing potions.** SRD gear with tactical uses
  (oil, alchemist's fire, holy water, caltrops, nets), spell scrolls, other
  potions, services; limited stock and limited carrying.
- **Parley:** a talking foe can offer a game instead of a fight (see "Parley
  (HOUSE RULE)"). More games (chess problems, word games, riddles, wagers)
  can follow on the same plumbing.
- **Skill should pay.** Balance compares a naive scripted hero with one that
  uses terrain and targets sensibly; thinking should win by a wide margin.

Order: terrain and formations first, then the shop, then chest puzzles, then
NPC games. Encounters are re-tuned after terrain and formations are in.

## Items and effects

Decided with the owner; the engine work is not built yet.

- Items are made from three blocks: **passives** (always on while worn),
  **timed effects** (the same passives for a limited time, from a potion or an
  activated item) and **granted actions** (an ordinary attack, spell or throw
  with limited uses, from a wand, a scroll or a flask).
- **Durations are counted in fights.** One minute is the current fight; one
  hour is the next three fights.
- **Four quick slots** hold consumables for use in a fight, and each slot
  stacks (several Potions of Healing take one slot). Up to three attuned
  items, as in the SRD.
- **Flight is narrow**: a flier can cross chasm and lava cells and cannot
  fall. Nothing else about flight is modelled.
- Chasm falls deal 2d6 per floor depth from floor 4 (1d6 per depth on floors 1-3), capped at 20d6 (owner's decision, 30 November 2026); lava stays at 1d6 per depth and slams at 1d6 per two depths.

## Helping new players without slowing experienced ones

- **Two help levels**, asked once at the start of a new game and changeable
  in the pause menu. **Guided** explains things as they come up and suggests
  moves: the game's scripted adviser picks a good action and the HUD says so.
  **Standard** shows only first-time hints about the controls and never
  suggests a move.
- Hints appear in context, one at a time, at the moment they matter, and go
  away when the player does the thing. Nothing is modal and combat never
  waits for a hint. Each is shown once; tips can be turned off.
- Rules terms (Armor Class, bonus action, advantage, concentration, prone)
  explain themselves on tap. A "How to play" page lives in the pause menu.
- **Resting asks first.** The confirmation says what the rest would restore
  and what it costs, and warns when little would be gained.
- **The smith previews.** An upgrade shows the old and new item, its price,
  the change in Armor Class or to attack and damage, and the gold left, and
  waits for a confirmation (tap, or Enter; Esc cancels). A grey line says why
  not: "Needs level 10", "Not enough gold", "Magic item: cannot be changed".
  The hub is one panel with two tabs, Apothecary and Smith.
- **Animation speed** is a setting (normal, fast, skip enemy animations).

## Companions

From level 2 the hero travels with one companion, chosen (and named) in the hub
before floor 2 and swappable at every hub visit. Floor 1 is the solo floor;
floors 2 to 20 are tuned for a hero plus a companion.

| Companion | Role | Base (SRD 5.2.1 stat block) | Look |
|---|---|---|---|
| Sphinx of Wonder | Healer | Tiny celestial | Small winged cat, gold |
| Pseudodragon | Blaster | Tiny dragon | Cat-sized dragon that grows |
| Blink Dog | Skirmisher | Medium fey that teleports | Recoloured wolf |

- **Level.** Companion level is the hero's level minus two. The creature's
  SRD stat block is what it is at companion level 1; one shared table then
  raises hit points, proficiency and attack bonus, and a role kit unlocks
  something every two or three levels. This table is our own design.
- **Kits** reuse the hero's spells and features where possible. Healer:
  Healing Word, Bless, Cure Wounds, Shield of Faith, then higher-level
  healing and protection. Blaster: Fire Bolt, Magic Missile, Burning Hands,
  Sleep, then higher-level area damage. Skirmisher: rogue abilities. Sneak Attack as in the rogue rules: extra
  damage dice once per turn when the hero is adjacent to the target or when
  the Blink Dog attacks from hiding, which it does on the attack straight
  after it blinks. Later, Cunning Action style mobility, Uncanny Dodge and
  Evasion. Kits run to companion level 18.
- **Tuning waits.** Encounters are re-tuned once Fighter levels 4 to 20,
  spells and companions are all in, not piecemeal before.
- **Control.** The game plays the companion. The player picks a stance at any
  time: stay close, hang back, or focus the hero's target.
- **Dispersing.** At 0 HP the companion disperses (the flavour of the SRD's
  Find Familiar and Find Steed): it vanishes from the board for the rest of
  the fight and stays away until the next long rest (a rest site's, or any
  hub visit), which brings it back at full HP with its uses. There is no
  healing after a fight: its damage carries over to the next one. A short
  rest heals a companion that is present to full, but does not bring back a
  dispersed one. Later classes may call it back early (`canRecall`: a spell
  slot for casters, Find Steed for paladins, a ranger feature); nobody can
  yet.
- **Growth shows.** Its model changes at a few level thresholds.
- **Every companion talks (owner's standing rule).** All companions speak in
  their own voice, beasts included: the Pseudodragon through its telepathy,
  the Blink Dog through the hero's bond. Every new effect, enemy tactic or
  objective that the player should react to gets a short line in EACH
  companion's voice (src/data/companionBarks.ts) saying what to do. Never
  sound words or narrated italics only. A test checks that every companion
  speaks and has its own line for every bark kind.

## Milestone 1 (vertical slice)

- Fighter, levels 1 to 3. Species: Human, Dwarf, Elf. Backgrounds: Soldier, Criminal, Sage, Acolyte.
- Three floors: Goblin Warrens (organic caves), Forgotten Crypt (rooms and
  corridors), Sundered Depths (platforms and bridges over a chasm).
- About twelve SRD monsters across the three themes, each floor ending in a boss.
- Title, character creation, HUD, hub, death and victory screens.
- Playable with mouse and with touch on a tablet.

## Module map

```
src/core     Shared contracts (types.ts), seeded RNG, theme list. No logic beyond that.
src/data     Static content: monsters, items. Data only.
src/rules    Headless rules engine: dice, characters, combat, monster AI, encounters.
src/gen      Headless floor generation and navigation (pathfinding, line of sight).
src/render   three.js view: floor meshes, entities, camera, picking, effects.
src/ui       DOM overlay: screens and HUD.
src/game     The conductor: run state, exploration, event playback, saves. Wires everything together.
src/balance  Dev-only harness: a scripted hero plays generated floors headlessly to tune encounters.
```

Dependency rules:

- Every module may import `src/core`. `src/rules` may also import `src/data`.
- `rules`, `gen`, `render` and `ui` never import each other. They meet only
  through the interfaces in `src/core/types.ts`.
- Only `src/game` imports the other modules (`src/balance` may import `rules`,
  `gen` and `data`; dev preview pages may import what they need to demo).
- `rules` and `gen` are headless: no DOM, no three.js, and all randomness
  through `Rng` (`src/core/rng.ts`). They are covered by Vitest tests.

## How a turn flows

1. The UI reports a `UiIntent` (or the renderer a `PickResult`).
2. `game` turns it into a `Command` and calls `CombatApi.execute`.
3. `rules` returns a list of `GameEvent`s.
4. `game` plays the events back in order: renderer animations and floating
   text, log lines, then a fresh `HudModel` to the UI.

Monster turns are the same loop with the command chosen by the AI in `rules`.

## Floor generation

Generation is graph-first: decide the floor's structure (entrance, a chain of
combat rooms with side branches, treasure, boss, exit), then embed it in space
with a theme-specific generator. Every generator outputs the same `FloorPlan`,
and every plan must pass the same validation: entrance reaches exit on foot,
every room is reachable, spawn slots are walkable.

A floor is fully determined by `(runSeed, depth)`.

### Searchable caches (HOUSE RULE)

A few props hold gold and supplies: 3 to 5 a floor, hidden at DC 10 + floor/3 (a quarter in plain sight, DC 8), noticed by passive Perception (hero or companion) from 6 cells in sight. The hero searches one next to it with an Investigation check: a success finds everything, a failure the gold only. Fallen bosses, elites and one or two gear carriers stay as searchable bodies. About one cache in five (floor 3 on) is trapped, using the small trap kinds and the normal detect and disarm rules. The treasure is moved out of the chests (25% of the gold, one consumable), not added. No magic weapons or armour. See docs/STATUS.md.

### The locked door, the key and the boss door (HOUSE RULE)

Most floors from 2 to 19 have one locked door, and the key is a goal the hero earns in plain sight, not something to hunt for. The lock is either a small dead-end side room (a vault) or, on about half the floors from 3, the boss room's own doorway, so the stairs wait behind it. The key is earned from the floor's ordinary fights: clear a marked guard room and a small key chest appears, or defeat the one foe that visibly carries it (a gold key over its head and a key badge on its portrait). Picking it up is a little moment: the hero holds the key up, a short jingle, "You found the key." A key slot beside the floor label is an empty outline until the key is held, then gold. The locked door says what it needs and, once the hero has seen the place, where to earn it. With no key the hero may still force the door with one Strength (Athletics) check per rest, and a lock that keeps beating the hero wears through after a few tries, so a run never sticks at a door. A vault holds the room's chest and a vault chest: a little gold (paid out of the other chests, not added) and, from floor 4, usually a magic item the shop does not sell, else two potions. See docs/STATUS.md.

### Floor hazards (floors 10+, HOUSE RULES)

Three hazards for the deep floors, all in one tuning table (`HAZARD_TUNING` in
`src/core/hazards.ts`; the switch `HAZARD_TUNING.enabled` turns every one off and
leaves the floors exactly as they were). They are placed at the end of
`finalize()` (`src/gen/hazards.ts`) from their own rng stream, so a seed always
gives the same hazards and nothing else on the floor moves. They live on the plan
(`plan.hazards`); what happens to them (noticed, collapsed, broken) lives in
`FloorHazards`, attached to the nav grid (`nav.hazards`), which also turns a
collapsed tile into a chasm cell and broken ice into water on that grid only.

Placement, for all three: plain Floor cells with no prop; never in the entrance
room, on a door, on or next to the stairs, the entrance, a rest spot or a chest,
nor on a formation slot (vents also keep their blast off every slot and door);
and the validator (`hazardProblems`) requires the floor to stay connected with
every hazard cell closed, so nobody is ever forced onto one, even after every tile
has collapsed. Floors shallower than 10 never get any; a randomized run that puts
`hold`, `peaks`, `lair` or `library` (no entry, or counts of zero) on a deep floor
has none either.

| Hazard | Themes (cells per floor) | Rule |
|---|---|---|
| Erupting vents | foundry, hell (3-6; steam / brimstone, fire) | A vent glows during the round BEFORE it erupts (everyone sees it, no check). It erupts at the start of rounds r >= 2 with (r + phase) mod period = 0, period 2 or 3 with a stagger per vent, only in a fight (outside one it only puffs). Everything on the vent's cell and the 8 around it makes a Dexterity save, DC 13 + floor(depth / 4), and takes floor(depth / 2)d6 fire (cold for a frost vent), half on a save. One damage roll per eruption. |
| Collapsing floor | ruin (4-10), depths (3-6) | A cracked tile gives way when a Large or bigger creature ends a move on it, when any creature is shoved or pushed onto it, or when thunder damage hits it (or its area). It becomes a chasm for the rest of the floor; whoever stood on it falls (the chasm's 2d6 per depth, up to 20d6) and climbs out on a free cell that is not another fragile one. Hidden unless the hero's passive Perception or Investigation reaches 12 + floor(depth / 3) when the tile is within 4 cells in sight (one test per tile); a noticed tile shows cracks and the hero's paths go around it. Monsters know every tile. |
| Thin ice | ice (6-14 in 2-4 patches), marsh as rotten boards (off) | A creature that ends a move on it, or is shoved onto it, breaks through: the tile becomes open water (difficult terrain), the creature is Restrained in freezing water, takes floor(depth / 4)d6 cold at the start of each of its turns (resistance halves it), and climbs out with Break Free (Strength check, DC 12 + floor(depth / 4); it is pulled to the nearest solid cell) or when an ally next to it uses Pull Out (an action, no check). Noticed like a cracked tile. Fliers and hovering creatures never trigger any of it. Out of a fight the hero wades out at once and takes one dose of cold (never taken to 0 from full). |

#### Green slime (floors 2+, HOUSE RULE adapted from the DMG's green slime)

A fourth hazard, in the same table and the same placement step (`HAZARD_TUNING.slime`, `placeSlime` in `src/gen/hazards.ts`), but early and in plain sight: a bright, glossy, wet green patch with a glowing rim (`src/render/hazards.ts`; the hover text names it and gives the numbers). DMG departure: the real slime is a creature that eats metal and clings; here it is a floor patch that only burns. It is difficult terrain (2 movement a cell, `buildCost`) and burns whoever steps onto it, is shoved onto it or starts a turn in it: Dexterity save DC 10 + depth/6, (1 + depth/6)d10 acid (1d10 on floors 2-5, 2d10 6-11, 3d10 12-17, 4d10 from 18), half on a save, once a turn for each creature and cell. Fliers, hoverers, oozes (by id) and acid-immune creatures are untouched. Floors 2+ on sewers, depths, fungal, marsh (1-2 patches of 2-4 cells), warrens and crypt (1 patch of 2-3), never on the dragon's lair; same cell rules as the other hazards (plain floor, no prop, off doors and their neighbours, stairs, entrance, rest spots, chests, formation slots, never the entrance room) and the floor must stay connected with every slime cell closed. Cells next to walls are favoured (damp corners). Monsters and the hero side (bot, companion) never end a move on it (`unsafeToEnd`), and paths go round it when a way round exists (`hazardNav`); the explore walk treats it as a noticed hazard (always known, never rolled for). The companion warns once per patch in its own voice (`spotSlime`). Old stains: the static slime and acid decals (dressing) are drawn with darker, desaturated, matte copies (`*_old.webp`, `staticLook` in `src/core/decals.ts`); only the live hazard and what a fight leaves are bright.

### Attackable objects (floors 2+, HOUSE RULES built on the DMG's object rules)

Kegs and jars, egg sacs and sarcophagi, a boss's soul jars: things in a fight the hero and the companion can attack, and areas damage. One table with a master switch (`OBJECT_KINDS` and `OBJECT_TUNING` in `src/core/objects.ts`; `OBJECT_TUNING.enabled` off and every floor and fight is as it was). An object is a Creature of faction `'object'` (src/rules/objects.ts): Armor Class by material (glass or crystal 13, wood or bone 15, stone 17, iron 19), hit points by size and fragility (small fragile 2, small resilient 5, medium fragile 4, medium resilient 18, large 27; anchors and spawners grow a little with depth), immune to poison and psychic damage and to every condition, no saving throws (an area simply damages it), no turn, not in the initiative, never an enemy for the end of a fight, and monsters never target it. Only the hero's side may (weapon attacks, attack spells, areas). They take a cell (they block walking) and are placed from the floor's seed by `src/gen/objects.ts` once the boss is known (plain floor cells, off doors, stairs, slots and the entrance, floor kept connected); they join the fight of their room, a broken one stays broken (resume snapshot `objects`).

| Kind | Where | What it does |
|---|---|---|
| Volatile: powder keg (fire), alchemist's jar (acid), frost urn (cold), lightning coil (lightning), spore pod (poison) | 2-3 a floor up to floor 4, 3-5 after; in combat rooms (half the rooms), by theme | Bursts when broken: radius 1-2, Dexterity save (DC 12 + depth/6) for half, (1 + depth/2)d6 of its type; chains into other volatile objects; hurts friend and foe; fire sets a keg off at once, lightning a coil. |
| Hatching spawner: egg sac (spiders), summoning idol (fiends) | 1-2 spawners a floor from floor 3 | Breaks open by itself after 3 rounds (a countdown float "Hatches in 2") unless destroyed first; its creatures (a share of a combat room's budget) join the fight, no experience. |
| Sealed spawner: sarcophagus (undead), cage (beasts) | same | Releases its creatures only when broken. The tooltip and the companion say so. |
| Hidden spawner: plain sarcophagus, crate, urn, web bundle | about a third of the spawners | Looks like dressing (just its name and hit points, no warning, no companion word beforehand). Releases when broken, even by a stray area spell; the companion reacts afterwards ("Something was inside!"). The bot treats it as a plain object. |
| Anchors: soul jars (lich), canopic jars (mummy lord) | 2-3 in the boss room | While any stands the lich regains 10 HP per jar at the start of its turn; the mummy lord resists all damage. The boss favours targets next to its anchors. Broken: a log line and a companion word; the last one "unanchored". |

Barks (`objKeg`, `objHatch`, `objSealed`, `objAnchor`, `objAnchorBroken`, `objUnanchored`, `objSurprise`) exist in each companion's voice. The sim bot breaks anchors and hatching spawners in reach, shoots a volatile object from outside its blast when two or more foes (or a boss) stand in it and no friend does, and leaves sealed ones shut (src/rules/objectPolicy.ts; the companion AI uses the same). Looks: where a prop pack has a fit the real model is swapped in (keg, crate, coffin, a stone altar for the sealed sarcophagus, cage, vases; `src/render/objectModels.ts`), the rest are code-built (`src/render/objectProcModels.ts`: jar, coil, pod, egg sac, idol, soul jar, canopic jar, cocoon), and `obj_*` stand-ins in `standins.ts` show first and stay on the low tier. Volatile and hatching objects glow a little by kind. UI (`src/game/objectMarks.ts`): hovering or aiming at a volatile object draws its blast square and names who stands in it (a touch tap on a keg with a friend in the blast only shows it first); the tooltip gives the burst, the dice and the save, a hatch countdown or the sealed note (a hidden spawner shows only its name and hit points); round badges show a hatching countdown, a padlock for a sealed object and a teal gem on an anchor and on the boss while any anchor stands. A broken object plays a sound, floats a word and leaves its own floor mark (`OBJECT_DEBRIS`: the twelve `broken_*` decals of public/assets/decals, a plain dust-rubble mark for the cage and the plain urn), also on a resume. Measurement: `KITFLOORS=1` plays objects like the game (`KF_OBJECTS=off` to switch them off, `KF_OBJSTATS=1` for placement and use counts) and `OBJECTFIT=1` the boss-room anchors (docs/STATUS.md, "Balance harnesses").

Difficult terrain (src/gen/difficult.ts): besides shallow water, floor cells under loose rubble, undergrowth (bush, reeds, vines, roots), snow drifts and floor webs / dust-rubble decals cost 2 movement (`FloorPlan.difficult`, read by `buildCost`). At most 3 clusters of up to 4 cells per room and 8% of its floor; never next to doors, the stairs, the entrance, rest spots, chests, caches, the locked door's gate or the guard room's key chest, never in a boss room's centre, and a path of ordinary ground from the entrance to the stairs always remains. Fliers, hoverers and Hopling Light Feet ignore it; shallow water still slows a Hopling. The mask is regenerated from the seed (not saved). The movement highlight shows a faint dotted mark on difficult cells in range.

What the creatures know (`src/rules/hazardView.ts`): the nav grid a creature plans
on hides what it has not noticed (monsters know all; the hero, the bot and the
companion only the tiles and ice that were noticed). `combat.safeReach` makes
`reachable()` leave out cells a creature should not end on (a vent about to erupt,
thin ice, a cracked tile under a Large creature), the party driver trims AI moves
that would end there, and a creature standing in a glowing vent's blast steps out
first. Shoves are valued by `planPush`/`pushValue` (`plan.fragile`, `plan.vent`), so
monsters shove the hero onto cracks, ice and glowing vents they know about, and the
expert bot does the same with the ones it has noticed.

Rendering (`src/render/hazards.ts`): idle grate with puffs, glowing zone and rim
the round before, eruption column; pale cracked flagstone and glassy cracked ice
only once noticed (and seen through the fog); a tile that shudders and drops, then
a dark ragged pit; ice shards and a splash, then open water. A snapshot stores
what was noticed and what is gone (`FloorBase.hazards`).

### Short, sharp fights (HOUSE RULES)

Measured before (26 December 2026, bot hero): 7 to 11 rounds a fight, over two thirds of the hero's actions the same weapon attack, the last 2 to 4 rounds without a scratch. The rules (`src/rules/encounters.ts`, `lookouts.ts`, `morale.ts`, `terrain.ts`):

- **Fewer, more dangerous enemies.** An ordinary room holds one or two creatures (`maxMonstersPerRoom`, was four to six), drawn from the upper part of what the floor can field (`castFloorFactor`, `castBudgetFactor`), and buys `fewFactor` times the tuned XP budget by depth: strong creatures have fewer hit points and fewer turns for their XP than a group, except against a hero of the first levels. Every ordinary enemy is its stat block. Crowds (swarms, caster screens) are rare: one room in ten, one of each a floor at most, at their old budget.
- **Lookouts** (`LOOKOUTS`, floors 3+, up to two rooms a floor). Two weak foes who can speak, next to an ordinary fight. Both run for the next room from their first turn (an alarm on foot, `src/rules/objectives.ts`): stop them both and the room was easy; let one shout and up to four of that room's fighters come in a round later. They do not rout while they run.
- **Boss pace** (`PACE`, `quicken`). Only the floor's boss is adjusted: 80% of its hit points, 135% of its damage, on top of the boss rules. Without it boss fights ran 10 to 22 rounds on some floors.
- An earlier version (75% hit points and 135% damage for everyone) measured the same length and clears with 3.3 enemies a fight against 2.0; it was dropped because it changed the stat blocks.
- **Morale** (`MORALE`, `breaking`). A group runs when it is down to a quarter of its hit points, or to half once its leader has fallen (a creature with the leader tactic). Undead, constructs, oozes and plants do not run. Nobody runs while the floor's boss stands; when it falls everyone else scatters, the fearless included. Whoever runs counts as defeated (a key is dropped) but leaves no body to search. Switched on by the game with `CombatOptions.morale`; a bare engine fight is to the last.
- **Mercy** (`src/game/mercy.ts`). The first time on a floor that foes who can speak run, the last one begs (never after the boss fight): take its purse, or ask where the others are (every group shows on the map, as if scouted).
- Flanking and the bonus-action Push are no longer rules for everybody: they are gifts of a shrine ("Blessings").

### Fight objectives (floors 3+, HOUSE RULES)

Now and then a fight is more than "drop every enemy to 0 HP". An objective is a small clock on one ordinary combat room: it ticks once a round on the same Initiative count-20 pseudo-turn as a boss's lair actions (a chip on the initiative strip, a one-round telegraph, a banner on the first round and a line from the companion in its own voice), and it has its own ways to end. One table, `OBJECTIVES` in `src/rules/objectives.ts` (`mode: 'off'` plans none: the measurement reference). A floor plans them from its seed (`planObjectives`): a room is eligible when it is a combat room (not the boss's or the entrance) with two or more creatures and nobody boss-marked, from floor 3, never on the dragon's lair; each eligible room rolls `chance` 0.28 and then a kind it can do. The fight takes its spec when it begins (`buildObjective`), so a replay from a snapshot is the same fight. Two kinds:

- **Ritual.** One caster (the chanter: a cultist or priest, else any non-boss thinker with a spell-like or control action or a caster or controller routine; never beasts, oozes, constructs or plants) stands at a focus (a spell circle on the floor with a brazier) and chants instead of acting, for 3 rounds (4 from floor 9). The chant is a concentration: damage forces a Constitution save (DC 10 or half the damage); incapacity or death ends it, and so does the chanter being grappled or restrained or dragged off the focus. A hero-side creature next to the focus can topple it as an action (Strength or Dexterity check, DC 12). A chant broken while the chanter can still act begins again from nothing. When it completes, one consequence lands, chosen by weight: a spirit (by theme: grave in crypts, ruin and necropolis, cinder in hell and foundry, and so on; level 2 + depth/4, up to 5), every living enemy healing 20% of its maximum hit points, or three bursts of radius 1 on the hero's side (2 + depth/5 d8, Dexterity save DC 10 + depth/2, half on a success; element by theme). Rooms with a shrine-like purpose weigh it three times.
- **Alarm.** One fast, low foe (the runner: not a boss, Intelligence 4 or more, 30 ft of speed or more, Large or smaller, never the strongest in the room) Dashes for a gong, which stands 12 to 16 walking steps from it (at least a full Dash, so the heroes have a turn or two; `gongMin`, `gongMax`) in its own room or in the room it rouses. Reaching it and spending an action rings it; a round later up to 4 creatures of the nearest neighbouring combat room pour in at the doors. Kill, bind, hold or block the runner and nothing happens. The gong is a placeholder prop of the theme's (brazier, campfire, urn, standing stone).

The chanter and the runner carry a target-priority weight of 3 for the hero-side AI (`botPriority`: a clear priority, not blindness to the rest). The help screen has a line on both. More kinds (morale, rising water) would be one more case of `ObjectivePlan` / `ObjectiveSpec` and one branch in `lairTurn`.

### Escapes (HOUSE RULES, close to the SRD)

Now and then a foe slips away alive. Rare by construction: at most one escaper a floor, planned from the seed, and only creatures whose stat block carries the feature (`MonsterDef.features`). One table with a master switch, `ESCAPES` in `src/rules/escape.ts`; the game layer is `src/game/escape.ts` (plan, settle, regain, rest; the plan and what has happened ride in the resume snapshot).

- **Key-holder.** The foe that carries the floor's key, when it has Dimension Door (mage, battle mage, guardian and spirit nagas), Teleport (archmage, sphinx of lore, lich) or a like way through space (rakshasa Plane Shift, night hag Etherealness, oni Gaseous Form, priest Word of Recall, druid Tree Stride), drops below 40% of its hit points on its turn and uses it once: it leaves the fight at its current hit points, key and all. When the key opens the **boss door** it runs into the boss room and uses the key there: the door opens behind it (so the hero can follow and nothing is locked off) and it waits at its hit points to join the boss. For a vault key it goes to the room nearest the boss that the hero reaches without the key (never the boss room, the entrance, the sealed room or anything behind a lock) and joins that room's encounter or waits alone. Never in the boss fight; with no such room, no escape. The key glint follows it; a hero short rest while it is away heals it 25% of its maximum. The floor prefers a caster with the feature as the key carrier in the key room. The hero-side AI (the sim bot and the companion) weighs a low key-holder caster 3 as a target.
- **Vampire (SRD Misty Escape).** The floor's vampire boss, dropped to 0 hit points by anything but radiant damage, turns to mist once and goes to its coffin, a prop in a room at least 10 cells from the boss room that the hero reaches without the key (an empty room by preference, one of the best three by the seed). It lies there at 1 hit point and regains 10% of its maximum each time the hero enters a new room, up to 50%. Reaching the coffin room starts the second fight; the boss room's lair actions do not follow it.

Barks exist for the key-holder fleeing, the mist and the coffin in each companion's voice. Harness: `ESCAPEFIT=1`, `ESCAPES_OFF=1` and `ESCAPECOUNT=1` (docs/STATUS.md, "Balance harnesses").

### Lair actions (floors 10-19, HOUSE RULE built on the SRD's lair actions)

A boss with a lair list (white, silver and green adult dragons, aboleth, lich, mummy lord, vampire; `src/data/monsters/lairActions.ts`) takes one lair turn a round on Initiative count 20 while it lives and the fight is in its boss room with a hero-side creature in it: it lands what it announced on the last lair turn, then announces the next (never the same one twice running), its cells marked on the board so the hero always has a turn to step out. A violet "Lair" chip stands on the initiative strip. An action is data (a burst, a line or a boss-centred area; a save, damage, a condition or a shove; difficult ground, slick ice, hurting ground for some rounds; or a summoned spirit). Monsters ignore the marks and are never hurt by them; the sim bot and the companion keep off marked cells. Everything, the numbers, the table of bosses and measurements is in docs/BOSS_KITS.md ("Lair actions"); the engine is `lairTurn` in `src/rules/combat.ts` and the tunables `LAIR_ACTIONS` in `src/rules/lairActions.ts`. The adult red dragon's actions exist only in data: floor 20 keeps its own system (below). The late-boss ramp is reduced on these bosses (`LATE_BOSS.perBoss`) so the lair does the work.

### Parley (floors 3+, HOUSE RULE)

Not in the SRD. On about three floors in ten (`PARLEY_TUNING` in `src/rules/parley.ts`: `chance` 0.3, `minFloor` 3) whose key is carried by a foe, that
carrier is a **talker**: a humanoid, hag, fey, devil, naga, sphinx, vampire, wight or lich (`PARLEY_TALKERS`; never a beast, ooze, mindless undead or
construct). It is the strongest talker already in the key's room, or the strongest foe there is swapped for a talker of about its strength that fits the
floor's theme and depth, and it gets a made-up name and epithet like a boss. Chosen from the floor seed, so the game and the balance harness agree; nothing new is saved.
**No bane** is hidden on a parley floor.

When the fight with the talker would start, an offer card in its voice gives two choices, **Fight** or **Play**. One attempt a floor. The game is
**knights and knaves** (ported from the owner's puzzle pack, `src/puzzles/knights/`): the talker and its guards are the islanders, named by the game's
own name generator (never the pack's names), their sentences rebuilt from the claim trees, the yes/no questions dressed as dungeon facts. The puzzle
shows the worlds table (tap a row to cross it off) and, after a wrong answer, why. The pack's rating (470 to 2400) maps to a 1 to 10 level kept per kind
and nudged up with depth.

**Chess problems** (HOUSE RULE, the second game on the same plumbing; `src/puzzles/chess/`, ported from the owner's puzzle repo with chess.js, BSD-2-Clause,
for the rules and move checks). The game is chosen per floor from the seed and the talker (`parleyGame`): a chess-minded talker (`CHESS_TALKERS`: mages,
liches, vampires, wights, nagas, hags, knights and captains) offers chess `PARLEY_TUNING.chessChance` (0.75) of the time, every other talker plays knights
and knaves. A curated pack of 92 puzzles (24 mate in 1, 24 mate in 2, 22 best move, 22 exact endgames, each checked with chess.js) is drawn by the chess
rating, kept per kind (`RatedKind` 'chess') and nudged up with depth like knights: levels 1 to 3 mate in 1, 4 to 5 add best move, 6 to 7 best move and
mate in 2, 8 to 10 add endgames. The board: tap a piece then a square (or drag), legal-move dots, last move lit, coordinates. **Two tries** (a wrong move is
explained and taken back; the second loses and the answer is played out), a hint nudges (what to look for, then the piece, then the square; each press is
a hint used) in the companion's own voice (`src/data/chessBarks.ts`), and after the game the solution line and a short why. "How pieces move" (the "?"
button and the offer card) is a 14-lesson tutorial for people who have never played. The foe plays the floor's piece set (`src/puzzles/chess/sets.ts`:
drowned, sewers, depths: Tide; forest, marsh, fungal, warrens: Grove; ice, library, peaks: Crystal; hell, lair: Ember; foundry, hold: Clockwork; crypt,
necropolis, ruin: Grave), the hero a contrasting one (Crystal against the warm sets, Clockwork against the cool ones), and every piece wears a gold (hero)
or red (foe) ring and a letter badge so who is who is never in doubt. The win and the loss are exactly the knights ones.

- **Win:** the hero gets the key and the talker **joins the hero** as an AI ally for the rest of the floor. Its guards still fight.
- **Lose:** the fight starts at once and the foes get a free surprise round (they all act before the hero's side in round one).
- **Fight** or backing out: a plain fight, and the game is not offered again.
- Companion barks for the offer, a win and a loss (`parleyOffer`, `parleyWin`, `parleyLose`), at most 28 characters, one voiced line each.
- The bot (autoplay and the balance harness) always plays, and wins with a chance from the puzzle level (`botWinChance`). `PARLEY_CONTROL.mode`
  ('auto', 'on', 'off') forces it for tests; `parleyFloors.test.ts` (`PARLEYFLOORS=1`) compares parley floors with the same floors under a bane.

### Characters (floors 2-19, HOUSE RULE)
Text and intent: `docs/writing/CHARACTERS_DRAFT.md`. Who a character is and every line it says is data (`src/data/characters`): Philon, Nasir, Vaf and Quill. A run draws two of them from its seed.

- **When.** Each character's three meetings fall on floors drawn from the run's seed (`src/rules/characters.ts`), never on a parley floor. The run (and its save) remembers which
  meetings were had and how each quest ended; the next meeting has a question about it. A character walked past turns up again as if for the first time.
- **Where.** `src/game/npcPlan.ts` adds the character and its quest to the finished floor plan: an empty room near the entrance, and a quest that can be reached. A floor with no room for
  them has none.
- **Quests** are always on the same floor, and any order works. *Kill*: the strongest of a group becomes the named foe. *Fetch*: the thing is with a foe that has hands, or in a chest off the
  path. *Rescue*: a cage in a guarded room; the guards' key opens it once they are gone, and the lock and the bars can be tried as on any cage. Taking a quest marks it on the map. It fails
  only when the hero takes the stairs with it undone, and the stairs warn first.
- **Creatures come from the floor.** No line names a kind of monster outright; `{foes}`, `{holder}`, `{boss}` and the rest are filled from what stands there (`src/rules/foeWords.ts`), and a
  test forbids monster names in the data.
- **Talk a while** holds the questions with no use in play. Which have been asked is kept on the device over all runs, and new ones come first.
- **Philon.** (1) His landlord has the key to his chains: fight, pay 0.6 of a chest's gold, or promise to pay, in which case he waits at the stairs with two bailiffs and wants half as much
  again. Freed, Philon can come along until the stairs. (2) A boy in a cage; the reward is a purse. (3) His lamp; the reward is every trap on the floor shown and a consumable, and he leaves.
- **Nasir** sells three things from his table at the apothecary's prices (a curio among them from the second meeting). (1) His order book; the reward is one thing from the table.
  (2) Pip in a cage; the same again. (3) Auntie Cudgel, one of the floor's own under that name; the reward is a magic item that suits the hero.
- **Vaf** (1) wants the last page of his book; the reward is his bookmark, the strongest Spell Scroll of the depth. (2) Shirin in a cage; the reward is full health and one more Short Rest on the floor.
  (3) The Critic, a named foe; freed, he comes along until the stairs.
- **Rewards are said beforehand,** on the button that takes the quest on, and what was given (and what it does) is on the card in gold. Greetings differ by meeting and by how the quest stands.
- **Quill** audits wickedness. (1) Dreadful Norman, a named foe; the reward is a purse. He speaks before the fight: a check with the hero's best word (odds on the button) or a fee of 0.2 of
  a chest's gold sends him and his group away, and the run remembers he was spared. (2) Her stamp; it can be kept, for a chest's gold now and a bad report later. Handed over, the reward is that one group of up to four, out of sight, leaves the floor.
  (3) No quest: her report on the hero (`verdictOf`). It goes against a hero who found her stamp and kept it, or who took gold from begging foes more often than it let them go for nothing
  and did not do both her quests. For the hero, the reward is the bane of the floor's boss (a consumable where it has none). Against, there is a fine of 0.6 of a chest's gold, payable on the
  spot or at the stairs, or a fight with her and two devils.
- **The hero's page.** What was done with foes that begged (src/game/mercy.ts) is counted over the run in `StoryProgress` under `hero`, whichever characters it has. Asking where the others
  are counts as neither. Death and a retry of the floor do not count twice: it is written as the floor is cleared.
- **Crossing one.** Nasir's cashbox and a page of Vaf's books can be taken, after one plain warning whose button says he will fight. The hero keeps the thing; he fights at once (Nasir with two
  of the floor's own creatures), and the run sees no more of him.
- The bot meets nobody, so the balance tables are without characters.
- Try one with `?npc=philon:2&depth=9`.

### Boss kits, names and the intro (HOUSE RULES)

A floor's boss may roll one of thirteen kits (Berserker, Assassin, Grappler, Pack alpha, Warlord, Dark priest, Spirit guardian, Hexer, Monk master, Reckless brute, Duelist, Warded foe, Summoner) on 70% of floors from floor 3, and one consumable on the same floor, its bane, counters it; a boss with no kit has a creature bane. Floors 10 to 19 add a late-boss ramp and, for casters and fiends, a summon spell, a Power Word and Legendary Resistance; the lich has Shield, Counterspell and Misty Step. Every floor boss has a made-up name and an epithet and opens the fight with an intro card. All of it, with the tuning table (`KIT_TUNING`, `LATE_BOSS`), is in docs/BOSS_KITS.md; summons are in docs/SUMMONS.md and docs/SUMMON_SPELLS.md; the Scaleborn in docs/SCALEBORN.md.

### The Dragon's Lair (floor 20, HOUSE RULES)

Floor 20 is the real end of stage 1: a harder, varied, colour-matched lair. One table (`LAIR_TUNING` in
`src/core/lair.ts`; `enabled: false` restores the old floor 20) holds the colours, the effects and their numbers.

- **The colour.** `lairColourFor(floorSeed)` rolls one of the five chromatic adults (red, blue, green, black, white), so a run always
  meets the same dragon. It is on the plan (`plan.lair = { colour, bossRoom, antechamber }`, set in `finalize()` before the hazards) and
  names the floor ("The Blue Dragon's Lair", the banner, the title line and the first log line). Looks are variants of the one lair
  theme (`lookFor` in `src/render/themeLooks.ts`): red volcanic with lava chasms, blue sandy desert ruin, green overgrown, black
  swamp, white glacier (ice water). The chasms are lava only for red; white has an ice-sheet water hazard.
- **Stages.** Approach rooms (kobold war bands, caster screens and swarms, now and then a lone elite), the antechamber (the boss room's
  neighbour on the main path: a colour-matched mini-boss and its kobolds), then the dragon's room: the adult, one or two young dragons of
  its colour (no fleeing, no flying: none of them flies in our data) and its worshippers (a Wyrmcaller and two Trapwrights). The dragon is the wall: the approach is lightened (`approachFactor`, `approachMax`, `anteSupport`, `anteMax`) and in the dragon room, HOUSE RULES: the breath cones of the lair creatures are aimed at the hero (the generic AI never fired a cone from the creature's own cell), the adult takes two legendary actions a round (instead of one), weighs a condition (Command, Frightful Presence) heavily and aims at the hero first, has Frightful Presence as a legendary option in every colour (Wisdom DC 21: the Fighter's weak save, while the Paladin's Aura of Courage turns it), and has 1.15 times its hit points. All in `LAIR_TUNING` and `LAIR_ENCOUNTERS`.
  Mini-bosses (CR 9 to 15): red efreeti or fire giant; blue djinni or storm giant; green treant or guardian naga; black aboleth or behir;
  white remorhaz or ice devil. Built by `src/rules/lairEncounters.ts` (own dice, same seed, same floor).
- **Strength floor of floor 20.** A lone creature is CR 8 or more; a member of a group CR 3 or more and able to hit the hero (the swarm
  rule's hit chance, Pack Tactics counted, or a save-based breath or spell). Kobolds never come alone: only in rooms of four or more with
  a Wyrmcaller. The boss-room escort filler is also gone from floor 15 on (`escortExtraStrongFrom`: extras must be CR 3+), so the CR 1/8
  kobold warrior no longer follows a deep boss.
- **Lair effects**, every round of a fight in the dragon's room (only while a hero-side creature stands in it; round 1 is quiet; reset
  per fight; the fight engine's own dice, so a replayed fight is the same fight). Telegraphed: a strike or zone is MARKED in round r and
  lands (or starts hurting) at the start of round r + 1. Marks are drawn on the floor (`HazardView.kind = 'mark'`, `lairFx` events) and the
  AIs and the bot never end a move on a marked cell (`unsafeToEnd`). Each is a Dexterity or Constitution save, half damage on a success.

  | Colour | Static (placed in the dragon's room) | Dynamic per round |
  |---|---|---|
  | all | | falling stalactites: 4 marked cells, one cell each, 6d10 bludgeoning, Dex DC 20; a tremor now and then (22% a round from round 3, announced a round ahead): Dex DC 20 or Prone, everyone who is not flying |
  | red | magma vents (3-5, fire; the vent hazard) | |
  | blue | sinking sand (6-9; the collapsing-floor hazard: a Large creature, a shove or thunder drops it) | lightning: 3 marked 3x3 areas, 8d10 lightning, Dex DC 20 |
  | green | | poison fog: 2 clouds (3x3) every 2nd round, lasts 3 rounds, 6d8 poison at the start of each round inside, Con DC 20 |
  | black | | acid pools: 2 pools (3x3) every 2nd round, last 4 rounds, 6d8 acid, Dex DC 20 |
  | white | thin ice (8-12 cells in 2-3 patches; the thin-ice hazard) | freezing fog: 2 clouds every 2nd round, lasts 3 rounds, 6d8 cold, Con DC 20 |

  A mark lands on a hero-side creature's own cell with 70% (else within 2 cells of it), so standing still is punished and dodging costs
  movement or an action. Creatures immune to the element (the dragon to its own colour) take nothing.
- **House kobolds** (`src/data/monsters/lairKobolds.ts`, original names and stats, scaled to a level 20 hero, in the five colours; the
  colour sets the element of their magic and their tint): Kobold Scalewarden (CR 7, shield, Pack Tactics and the Shield Wall trait: allies
  next to it have half cover against attackers more than one cell away), Kobold Wyrmcaller (CR 8, controller: Faerie Fire, Bless on its
  allies, two wyrmfire bolts, Dread Word (a Wisdom save that frightens), a small colour breath), Kobold Trapwright (CR 7, acid, fire and sticky tar pots) and the Dragonblessed Kobold
  (CR 10 elite, claw, claw and bite plus the colour breath). Models are the goblin bodies tinted in the colour with horns and goggles
  kit-bashed on (`VisualSpec.parts`); no new assets.
- **Bosses as elites** (`ENCOUNTER_TUNING.bossElites`, all floors): a boss-role monster may stand in an ordinary room as an elite on
  floors from its listed depth in the listed themes (its own or a theme that borrows it), never as that floor's own boss, drawn like any
  elite within the floor's budget and cast window and at weight 0.6. Shield guardian from floor 9, clay golem 13, stone golem and fire
  giant 14, cloud giant 15, vampire 16, iron golem, storm giant, mummy lord and rakshasa 17; the lair borrows golems, fire and storm
  giants and the mummy lord for its lone elites.
- **Victory.** Clearing floor 20 ends the run: the slot's tally (`twenty-floors.victories.<slot>`, apart from the save) goes up and the
  save and the floor snapshot are deleted BEFORE the screen, so a reload there lands on the title and a finished run can never be
  resumed (a save marked `victory: true` is read as no save). The screen shows the dragon that fell, the hoard and the run summary (hero,
  species and class, companion, time on floors, floors cleared on the first try, falls, gold, best item, dragon, victories of the slot);
  "Start a new run" goes straight to the creation screen of the same slot. The counters (`RunStats`: falls, floors retried, time) ride on
  the run and the save.

## Saves

Three slots, each two localStorage keys:

- `twenty-floors.save.<n>`: the run (`SaveGame`, version 1): hero and
  companion as they entered the current floor, depth, run seed, help level,
  puzzle rating, tome pity. Written on floor entry and on gear, stance and
  help changes. Death's Retry restarts the floor from it.
- `twenty-floors.resume.<n>`: the mid-floor snapshot (`src/game/resume.ts`,
  its own version, 1). Android drops a backgrounded tab and reloads it on
  return, so without it a minimised game restarted its floor.

A third key, `twenty-floors.victories.<n>`, holds the slot's tally of won runs
and outlives the save: a won run deletes its save and snapshot first (a
reload on the victory screen lands on the title; a save marked `victory: true`
is read as no save), then shows the summary. The run's counters (`stats`:
falls, floors retried, time on floors) are saved with the run for that summary.

The snapshot does not store the floor: the plan, monsters and traps are
generated again from `(runSeed, depth, attempt)` and checked against a hash
taken when it was written. It stores what changed since entry: the hero
(character plus a diff of the creature's top-level fields against a freshly
built one), the companion the same way, each changed monster as a diff,
opened chests and the boss hoard, used rest sites, trap flags and charges,
the fog (one bit per cell, base64), rests left, tome pity, stairs, prepared
spells, the log tail, and the counters every random stream forks on. All
floor randomness is `floorRng.fork(label)` with a counter in the label, so
those counters plus the attempt number are the complete rng state: what
happens after a resume rolls exactly as it would have.

A fight is stored as the floor at the moment it began plus the player's
commands since (and stance or rider changes). The engine is deterministic,
so a resume begins the same fight and replays the commands, and the turns
in between, without animation: it lands on the hero's turn as it stood (or
after the command just given, if the page went during its animation), roll
for roll. Each command is written at once, unthrottled, so a reload can
never land before a blow already struck. A fingerprint of the fight (round,
turn, every fighter's hit points, cell and conditions) taken at each quiet
hero turn checks the replay. If it does not match, the fight starts over
from its beginning, unless the hero was down in the snapshot: then the
fight is lost and the death flow runs.

When: on `visibilitychange` to hidden and `pagehide`, at once after each
fight command and as a fight begins, and otherwise after things settle
(the HUD refreshed with nothing playing), at most every 2 s. A snapshot is
a few kB (2.5 kB on floor 1 with a chest opened and a fight four rounds
in), well under the localStorage budget.

On load, a slot with a usable snapshot goes straight back into the floor,
past the title (the newest, if several), with "Resumed"; Continue on the
title does the same. A snapshot of another run or depth, a changed floor
generator, or damaged data falls back to the floor entry with a short note.
Dev starts (`?depth=` and the other start parameters) never resume. The
snapshot goes when the floor is cleared (the hub save takes over), when the
hero dies (before the death screen), on abandon and when the slot is deleted
or overwritten by a new floor entry.

The hub saves itself too: as it opens, the slot save becomes a hub save
(`hub: { cleared, levelTaken }`, `depth` the next floor, `character` and
`companion` the hub's, with the cleared floor's long rest and gold already
granted), rewritten after each hub action (level-up, purchase, gear and
attunement, quick slots, tome, companion choice and name; throttled to
500 ms, and at once when the page is hidden). A page loaded on a hub save
goes straight back into that hub (past the title): the cleared floor is not
replayed and its rewards are not granted again (`HubFlow` reopened with
`resumed`). A level-up dialog left half-filled starts over; one confirmed is
not offered again. Leaving the hub writes the next floor's entry save as
before, which drops the hub fields.

A lost WebGL context (common when a phone backgrounds a tab) is not a
reload: the renderer stops drawing until the context is restored and then
carries on; nothing in the game restarts.

## Music

An all-MIDI soundtrack: MIDI files (Public Domain, Mutopia) played through small sample sets, on native Web Audio nodes only, so it costs scheduling work and nothing per sample. Everything is lazy-loaded after the floor is playable; any failure (network, decode, storage) ends in silence and the synthesised ambience carries on. Code: `src/audio/music/`.

- **Assets** (`tools/audio/build-music.mjs`, see `tools/assets/README.md`): Salamander piano (30 notes, two velocity layers, mono 32 kHz MP3, about 0.9 MB), VCSL harp, organ, timpani and kit, FluidR3 subsets for strings, horn, flute, choir and a lighter piano. Manifest: `public/assets/music/manifest.json`. Samples are decoded at their own rate through an `OfflineAudioContext` (decoding in the main context would resample to 48 kHz and cost 1.5x the memory).
- **Memory by tier** (decoded, measured on the preview page): low 5.4 MB (piano soft layer on every second note, timpani, kit; no strings, no reverb, no release samples, 24 voices), medium and high 17.8 MB (both piano layers, key-release samples, timpani, kit, string ensemble; budget 21 MB, so a harp or organ in a custom file loads only if it fits; reverb on; 40 / 48 voices). An instrument that does not fit is skipped and its notes play on the nearest loaded one.
- **Engine**: `sampler.ts` (one source + gain envelope per note, playbackRate between sampled notes, velocity chooses layer and gain, a lowpass for soft notes, sustain pedal, release samples for the piano, loop points baked into the sustained instruments, voice cap with oldest-note stealing), `player.ts` (lookahead timer: notes are scheduled 0.7 s ahead on the audio clock, so frame rate never moves them), one shared convolver reverb, `humanize.ts` (seeded timing and velocity variation, chord-top emphasis, slow phrase swell; automatic pedal at bar lines when the bass changes for piano files without CC64; on by default for the shipped pieces).
- **Director** (`director.ts`, pure, tested with a fake backend): a piece, then 60 to 120 s of ambience only, then the next; no immediate repeats; a new place stops a piece that belongs elsewhere. A fight ducks the piece and fades in a generated layer (timpani, kit and low strings, 92 to 108 bpm, minor, `generated.ts`); boss and finale play their own piece on repeat without the layer; victory and defeat cut to a short generated sting. The music lowers the ambience while it plays and dips briefly under loud effects.
- **Data**: `pieces.ts` holds the piece list and the playlist per place (`ASSIGNMENT`). A new piece is data only: drop the .mid into `assets-src/music/midi/`, run the build script, add a row and list it under its places, add a CREDITS line.
- **Hooks into the game flow** (all one-liners on `GameAudio`): `setAmbience(theme)` and `setCombat(on)` also drive the music; `setMoment('boss' | 'finale' | 'explore' | 'victory' | 'defeat')` is called from `combatController.ts` (boss at the start of a fight, finale at depth 20), `playback.ts` (end of a fight) and `game.ts` (before the victory screen).
- **Settings** (pause menu, Music): on/off, music volume, sound effect volume, humanize, a piece (or Default / Shuffle all) per place, and the player's own .mid files (up to 12, 512 KB each, kept in IndexedDB in this browser only, never uploaded; each can join the shuffle or be assigned to a place). Music is on by default for medium and high graphics quality and off on low.
- **Audition**: `dev/music-preview.html` (play any piece, pick the tier, the piano set, humanize and reverb; live voice count, scheduler timing and decoded memory).

## Performance budget

Target: 30+ fps on an entry-level laptop or tablet with integrated graphics.

- WebGL2 via `WebGLRenderer`. Device pixel ratio capped (2 on high, 1.5 on medium, 1 on low).
- Under 100 draw calls per frame: floor geometry merged or instanced per theme material.
- Vertex colors and one small shared palette texture instead of per-model textures.
- At most a handful of real lights; torches are emissive meshes plus baked vertex light.
- One shadow-casting light at most, off on low quality.
- Fog hides the far edge and lets us cull.
- Initial download under 10 MB; models are loaded per theme.

### Automatic quality tier

Goal: runs well on a standard 2 GB tablet, better on a 16 GB desktop. Logic in `src/game/quality.ts` (pure, tested in `quality.test.ts`); browser hints in `src/render/deviceHints.ts`.

- **Who decides.** A manual choice (pause menu, saved under `twenty-floors.quality`) always wins. `?quality=` wins for that session and saves nothing. Otherwise the tier is automatic ("Auto" in the menu, the default), starting from the last automatic result (`twenty-floors.quality-auto`) or, on a first start, `pickQuality(hints)`.
- **`pickQuality`.** Software renderer (SwiftShader, llvmpipe, ...) gives low. Otherwise the weaker of: `deviceMemory` (at most 2 GB low, at most 4 medium, 8 high) and `hardwareConcurrency` (at most 2 low, at most 4 medium, 8+ high). Unknown signals are skipped; no signal at all gives medium, marked tentative. Touch pointer with a screen short side up to 1100 px (phone or tablet) caps the result at medium.
- **Frame probe.** Once the first floor is on screen, about 2.5 s of frame time is measured after skipping 45 frames; the window restarts while a fight animation, menu or puzzle is running, or after a stall over 2 s. Average under 24 fps: one tier down. Tentative medium with average over 55 fps and the slowest 5% of frames under 25 ms: up to high. One probe per session; no step up after a step down. A step is saved as the automatic result. Choosing Auto in the menu re-arms it.
- **Live vs next floor.** `setQuality` applies at once to pixel ratio (1 / 1.5 / 2 cap), shadows (high only), light pool, particle caps and chest detail. The floor's extra geometry (`rich`) applies from the next floor. Antialiasing is fixed when the renderer is created, so a step down in a session keeps MSAA until the next start.

## Conventions

- TypeScript strict, ES modules, `import type` for type-only imports
  (`verbatimModuleSyntax` is on). Indexed access is checked
  (`noUncheckedIndexedAccess`).
- No runtime dependencies beyond three.js without discussion.
- Tests live beside the code as `*.test.ts`. `npm test` runs them, `npm run typecheck` type-checks.
- Rules content uses only material in SRD 5.2 (CC-BY-4.0). No non-SRD monsters, spells or names.
- Every third-party asset is listed in `CREDITS.md` with its license and source.

## Camera: zoom and framing

All numbers live in `CAMERA_TUNING` (`src/render/cameraTuning.ts`). The default zoom comes from the screen: it is the
distance at which a square of floor (about 5.5 cells on a phone, 9 on a large tablet or desktop, interpolated by
short side 500 to 700 CSS px) fits in the part of the view the HUD leaves clear, kept inside min/max distances and a
minimum pixel size so models stay readable. The player's own zoom is kept for the session as a multiple of that default.
In a fight, every attack, spell, shove or shot (the hero's, the companion's, the enemies') frames the actor and every
target or area: nothing moves if they are already on screen, else the view slides the least it must, and backs off only
when sliding is not enough (`minimalPan`, `planActionFrame`). The camera does not trail the hero in a fight: a walk is
framed once. On the hero's turn the backed-off zoom returns, and the camera recentres only if the hero is off screen. A
view the player has moved by hand is left alone during enemy turns. Skip speed and reduced motion cut instead of easing.
Pause menu: "Reset camera view" restores the default zoom and recentres.

Three rules keep what matters in sight:

- **Treasure.** While exploring, the nearest unopened chest the hero has seen (9 cells, in line of sight) is held on screen
  with the hero, or leaned toward when both do not fit (`src/game/lookAt.ts`, `CameraRig` `look`). Walking away from it, or
  opening it, lets it go. The slide has a top speed (`exploreLookSpeed`), so it is never a jump. A view dragged by hand is
  left alone until the next move.
- **Panels.** "On screen" means the part no panel covers (`OffscreenMarks.safeRect`): the HUD bands, the tip banner and the
  boss's card. On a phone on its side the view stands beside the hero panel rather than above it. A tip that comes up in a
  fight over someone who was in view slides the camera until they are clear of it (`src/render/keepClear.ts`).
- **The boss's card** stands at the left on wide screens, so the boss it names is in view beside it.

## Floor map

A button beside the bag (V, or M outside a fight) opens a map of the ground the hero has seen, turned the way the camera
looks. It marks the hero, the companion, the stairs, unopened chests, unused campfires, a shut lock, noticed caches and
traps, foes in view, and a "?" where seen ground runs on into the dark. Nothing unseen is ever drawn. Picking a place walks
there exactly as a tap on the floor does (and stops for the same reasons).

## A choice of stairs (HOUSE RULE)

Before floors 4 to 19 the hub usually offers two ways down: the floor the run planned, and another theme that fits the
depth and has not been seen this run. Each card names the theme, the two commonest kinds of creature, and what the floor
has (vault or locked boss door, chests, drops or lava, water or ice), read from the real floor, so it never lies. Taking
the side stairs redraws the later floors, so no theme comes back. Both floors use the budgets already tuned for their
theme and depth, and neither pays more. Floors 1 to 3 and the lair have one way down.

## Controls: touch, mouse and keyboard

One game, three ways to play. Touch is unchanged. The keyboard map lives in
one table, `src/input/keymap.ts`; the HUD, the camera and the Controls list in
How to play (also the pause menu's Controls button, or H) are all read from it.
Saved rebinds can later be applied with `setOverrides`.

**Mouse.** Left click walks, attacks or uses what is clicked. Hovering shows
the path and its cost, an enemy's card, and tooltips (with the key). Right
click cancels aiming or clears the target; the canvas has no context menu.
Left or middle drag slides the camera, right drag turns and tilts it, the
wheel zooms. The cursor is a hand over things a click uses, a crosshair when
aiming, not-allowed over an invalid target or an unreachable tile.

**Keyboard.** W A S D or arrows step one tile, relative to the camera (turned
to the nearest quarter, so W is straight ahead); two keys make a diagonal; the
numpad moves all eight ways; holding repeats. Shift+WASD slides the camera;
Q/E turn it, +/- zoom, Home centres on the hero. 1 to 9 and 0 press the
action-bar slots, Shift+1..4 the first four potions. Tab and Shift+Tab cycle
targets (only those the aimed action can hit, when aiming). Space or Enter
uses the aimed action, otherwise ends the turn (same confirm rules as the
button). Esc: cancel aiming, then close a hint, then the pause menu. F uses
what is next to the hero or walks to the nearest chest or campfire; R rests;
I or C inventory; V the floor map (M too, outside a fight); M the More menu in a fight; X Dodge; B or G companion stance; H or ?
help. In menus the arrow keys move focus, Tab also works, Enter activates and
Esc backs out. Keys are ignored in text fields and with Ctrl, Alt or Meta held.

The last-used input (`<html data-input>`) decides hints: key badges and
"Space to use it" hints show for mouse and keyboard players, never for touch.

### Traps out of combat (HOUSE RULE)

Conditions mean nothing when no one has a turn to spend, so out of a fight a trap only deals damage. The Falling Net becomes a weighted net (Dex save or 2d6 / 4d6 / 8d6 / 12d6 bludgeoning by tier); in a fight it still restrains (SRD). The rolling stone's Prone is likewise skipped out of a fight. A few traps rarely leave a short condition on the hero (`TRAP_LINGER` in `src/data/traps.ts`: net 12% Slowed for 5 rounds, poisoned darts 15% Poisoned for 10 rounds). It does not tick while exploring, survives potions and gear changes, runs out in the next fight, and any rest clears it. A failed disarm check always sets the trap off on the disarmer (no retry); this also applies to rigged caches.

### Skills that pay (HOUSE RULE)

The fighter wins with armor and three swings a turn. Every other hero gets some of that back from its skills. The numbers live next to each rule.

- **Talking** (`src/rules/talk.ts`, words in `src/data/talk.ts`, flow in `src/game/disguiseTalk.ts`). A fight simply starts unless the hero has something to try; then a small bar offers Fight and Talk, and only Talk opens the card.
  - *Plain talk*: one group a floor is willing (`markOpenGroup`, from the floor seed; a speech bubble on the map). It takes training in Persuasion, Deception or Intimidation (Insight counts as Persuasion, with Wisdom). The bonus opens the asks (`TALK_GATE`): +5 let me pass, +7 leave, +9 join. One try; a miss by 5 and they strike first. Each family (people, goblins and kobolds, giants, fiends, undead, dragons, others) gives way to one skill more easily (3 off the DC) and may name a price in gold, food or blood, paid only on success.
  - *Disguise*: a Warlock from level 2 may try any group that speaks, without training, twice, and may send it against another group.
  - *Beasts*, and brutes as good as beasts (`BEASTLIKE`), are never talked to. Animal Handling: the group's mood says the one thing that works (hungry: food; wary: back away, they stay put unless the hero comes within 2 cells; nervous: scare them off). Training and +5, or a Ranger, who also has a second try; +9 or Animal Friendship wins one over. Vermin are only fought.
  - The words say only what the game does. No invented officers, quarrels or old names. A talker that offers a parley game is left to its game.
- **Prices** (`src/rules/perks.ts`). 3% off a point of the social skill, at most 35%. A bonus of +6 opens the smith's steps and the caster wares a level early, +9 two levels early.
- **Searching** (`src/rules/search.ts`). The best of Investigation and Perception. Beat the DC by 5 for half as much gold again and a chance of an extra item, by 10 for double gold and a better chance.
- **Parley and cages.** A high social check brings a gift with a win and takes away the surprise round after a loss; the ally has more hit points. Any hero may calm a caged beast.
- **Mind traps** (`src/data/traps.ts`). Dread (Wisdom), maze (Intelligence) and soul (Charisma) glyphs. Disarmed with Arcana, Religion or a casting class.

### Blessings (HOUSE RULE)

The classes keep to the written rules, and what used to bend them is a named gift instead, after the tabletop game's supernatural gifts (names, texts and numbers are our own). `src/data/blessings.ts` (who and what), `src/rules/blessings.ts` (pure rules), `src/game/shrine.ts` (the shrine).

- **Shrines** stand on floors 2, 6, 11 and 16 (`BLESSING_RULE.floors`), in a quiet room, a shrine room first. Each offers three gifts and gives one, for the rest of the run. No attunement. The best fit for the class (`SUITS`) is always among them. An unused one waits until the hero leaves the floor, which asks first.
- **Asclepius**: once per long rest, up again with half the hit points instead of falling (was Divine Intervention and Dark One's Own Luck). **Skadi** (Rangers): Hunter's Mark needs no concentration (was Second Nature). **Brigid**: 1d8 fire once on each of the hero's turns, on a weapon hit or cantrip, 2d8 from 11, 3d8 from 17 (was the bigger Blessed Strikes). **Castor and Pollux**: +2 to hit with an ally opposite, for the hero's side only (was flanking for all). **Heracles**: Push as a bonus action. **Hermes**: 15% off prices, and searches count as 5 better; the hero's own skills still count as before.
- The hero keeps them in `PlayerCharacter.blessings`; they reach a fight as flags. The bot finds no shrines; the balance harness hands out one gift per shrine passed, best fit first (`withScheduledBlessings`; `FIT_NO_BLESSINGS=1` for none).

### Wares for sale (HOUSE RULE)

`src/data/wares.ts`, always on the apothecary's shelf from floor 2 (`staplesAt`), beside the rotating potions:

- **Bottled Rest** (200): the benefits of a short rest at once, between fights. Once until the next long rest.
- **Spell Scrolls** (120 to 1600): two kinds a visit out of the four strongest sold at that depth, seeded by the run. SRD save DC and attack; a casting class or Arcana uses the hero's own when better. Anyone can read one.
- **Potion of Death Ward** from floor 9.
- **Caster wares**: the next Rod of the Pact Keeper for a Fiend Warlock, the next Ring of Protection for a Cleric (`casterWare`), when the smith would open the same +N to a fighter.

### Casters on their own (HOUSE RULES)

- Fiend Warlock: **Infernal Mantle** (level 1: Armor Class 13 + Charisma in no or light armor, plus the armor's magic bonus), **Magical Cunning** (level 2, plays itself after a fight that leaves no Pact slots; both patrons). Dark One's Own Luck (level 6) is the SRD's: 1d10 on a failed save that matters, Charisma modifier uses a long rest, played by itself.
- Fiend, first floor: **Dark One's Blessing** from level 1 (SRD: 3), and Agonizing Blast can be taken at level 1 (SRD: 2; the default pick, Hardy comes at 2).
- Cleric: Blessed Strikes and Divine Intervention are the SRD's, the latter with two spells to choose from (Flame Strike, Mass Cure Wounds).
