# Incoming poly.pizza sources (29 Nov 2026)

Raw downloads for the remote session to build from (assets-src/ is normally
git-ignored; these are force-added on this branch only, not on main).
Licence evidence: fetch_log_2026-11-29.txt (creator, licence, page URL).
Re-fetch with: cd tools/assets && node fetch.mjs <name>:<PublicID> ...

| file | use | clips |
|---|---|---|
| pp_bear_brown, pp_bear_black | bears (CC-BY 3.0 Google Data Arts Team: credit needed) | ONE run cycle, morph targets, no skeleton: no idle/attack/death |
| pp_croc | crocodile / giant crocodile (CC-BY 3.0 Google Data Arts Team) | ONE run cycle, morph targets |
| pp_snake | snake, serpent bodies | Attack, Idle, Jump, Walk |
| pp_dragon_small | wyrmlings / small dragons (flying only) | Attack, Attack2, Death, Flying, Hit |
| pp_demonA | winged demon (flying) | Death, Fast_Flying, Flying_Idle, Headbutt, HitReact, Punch |
| pp_demonB | demon (ground, textured) | Attack, Death, HitRecieve, Idle, Jump, Run, Walk |
| pp_giant | giants (textured) | Attack, Death, HitRecieve, Idle, Jump, Run, Walk |
| pp_yetiA, pp_yetiB | yetis, bear-like brutes | A: Punch, Weapon, Idle, Walk, Run, Death, HitReact; B: Attack, Death, HitRecieve, Idle, Run, Walk |
| pp_tentacle | roper / purple worm stand-in / aboleth tentacle | Attack, Attack2, Idle, Poke |
| pp_squidle | floating squid (flying rig) | as demonA |
| pp_horseA, pp_horse_white, pp_stag, pp_deer | mounts, hippogriff/centaur bases, giant elk | Attack_Headbutt, Attack_Kick, Death, Gallop, Idle, Walk, HitReact |
| pp_horseB, pp_wolf2 | horse / wolf (textured, Ultimate Animals rig) | Death, Headbutt, Idle, Run, Walk, Jump |
| pp_shark, pp_anglerfish | aquatic | shark: Swim, Swim_Fast, Swim_Bite; angler: Attack, Death, Swimming |

Not found on poly.pizza as animated models: worm, lizard, dinosaur (only the
Quaternius Dino T. rex already in use), bat (the one in use, hNO9XvjlKa).
Already-fetched sources used by main (dragon 3rUm1cN3yp, dragonevo LlwD0QNUPj,
yeti S1E7idPFhe, giant-ish Big arm KaVJET0WHx) are listed in tools/assets/README.md.

## Dungeon prop packs (CC0, Kay Lousberg / KayKit; no credit required, we credit anyway)

- `assets-src/kk_kaykit_dungeon_remastered/` — KayKit Dungeon Remastered 1.0,
  https://github.com/KayKit-Game-Assets/KayKit-Dungeon-Remastered-1.0 (gltf folder,
  shared texture, LICENSE.txt, contents.png overview). Clear upgrades over our
  hand-built props: barrel_*, keg*, box_*/crates_stacked (crate), banner_* (banner),
  candle*/candle_triple (candles), torch_mounted/torch_lit (torch), rubble_* (rubble),
  table_*/chair/stool/bed_* (camp/barracks vignettes), shelf_*/shelves (library),
  coin_stack_* (gold_pile), trunk_* , bottle_*, plate*, sword_shield* (weapon_rack),
  keyring_hanging, pillar*/column, floor_tile_big_spikes (spikes), chest/chest_gold.
  Same art family and atlas style as the KayKit heroes we already ship.
- `assets-src/kk_kaykit_halloween_bits/` — KayKit Halloween Bits 1.0 (CC0): crypt
  dressing: coffin*, grave*/gravestone/gravemarker*, skull*/skull_candle (skull_pile),
  bone_*/ribcage (bones), shrine*/plaque_candles (shrine vignettes), lantern_*,
  tree_dead_* (gnarled_tree), arch/fence*, crypt, post_skull. Skip pumpkins and pines.
- Skipped: KayKit Furniture Bits (modern home furniture; only rugs/book_set might fit).

## Second creature batch (poly.pizza, 29-30 Nov)

| file | use | licence |
|---|---|---|
| pp_wasp, pp_armabee | giant wasp / giant insects (flying, Quaternius) | CC0 |
| pp_panther, pp_mountainlion | panther, lion, displacer-beast base (one run cycle, morph targets) | CC-BY 3.0 Google Data Arts Team |
| pp_vulture, pp_owl, pp_eagle | giant vulture, giant owl, giant eagle (flying cycle only, morph targets) | CC-BY 3.0 Google Data Arts Team |
| pp_monkroose | ape / gorilla (Quaternius) | CC0 |
| pp_skeletonQ, pp_skeletonQ2 | Quaternius skeletons (alternatives to KayKit) | CC0 |
| pp_king | noble / lord NPC (Quaternius) | CC0 |
| pp_pinkslime, pp_greenblob | oozes (Quaternius) | CC0 |
| pp_zombiehalf | crawling zombie (Quaternius) | CC-BY 3.0: credit needed |

Searched with nothing new animated: tiger, gorilla, rhino, elephant, mammoth, griffin,
golem, elemental, mummy, vampire, mimic, beholder/eye, plant, treant, scorpion, ant,
beetle, hydra, serpent, naga, mermaid, centaur, minotaur, cyclops, troll, ogre.
Raw results: tools/assets `node pp.mjs <term>`.

## Kenney kits (CC0, kenney.nl; GLB folders + License.txt + Preview.png)

- kenney_graveyard-kit: crypt and graveyard: gravestones, crypts, coffins, altars,
  iron fences, urns, lanterns, candles, fire basket, pillars/obelisk, dead pines,
  rocks, debris, plus five small animated-free characters (ghost, skeleton, vampire, zombie, keeper).
- kenney_mini-dungeon: barrel, chest, coin, pot, potion, rocks, stones, trap, banner, table, chair, weapons, shields.
- kenney_survival-kit: bedrolls, tents, campfire pit/stand, barrels, boxes, rocks, logs, trees, workbench/anvil (camp vignettes).
- kenney_nature-kit: trees, rocks, cliffs, campfires, mushrooms, plants, bridges (forest, marsh, peaks themes).
- kenney_castle-kit: banners, flags, rocks, siege engines, towers (hold theme).
- kenney_fantasy-town-kit: fountains, carts, stalls, lanterns, hedges, rocks, trees.
Kenney and KayKit share a similar chunky low-poly style; KayKit matches our heroes most closely.

## Third batch: Quaternius bundles the keyword search missed (all CC0)

poly.pizza lists the dinosaur bundle as "not animated", but every file has a
skeleton and six clips (Attack, Death, Idle, Jump, Run, Walk). Full bundle
listings: poly_pizza_bundles.txt.

| file | use |
|---|---|
| pp_trex | big biped predator (already used as "dino"; this is the bundle's own file) |
| pp_raptor | giant lizard, lizardfolk mount, small reptile predators |
| pp_stegosaurus, pp_triceratops | bulette, behemoth-type quadrupeds, giant crocodile body (recolour) |
| pp_apatosaurus | hydra base (long neck), purple-worm alternative; its death clip is named Stegosaurus_Death |
| pp_parasaurolophus | large herbivore / beast of burden |
| pp_golelingEvo | golems, earth elemental (flying rig clips: Punch, Headbutt, Death, HitReact) |
| pp_glub, pp_glubEvo | swamp/aquatic monsters, merrow-like (flying rig) |
| pp_tribal | tribal mask creature (flying rig) |
| pp_cactoro | plant creature: shambling mound / myconid / twig blight base (full humanoid clips) |
| pp_armabeeEvo, pp_mushnubEvo | giant insect, myconid sovereign |
| pp_orcEnemy, pp_ninja | orc grunt, assassin/monk-type humanoid |

Static props from the Quaternius Modular Dungeons pack (pp_qd_*): pedestal x2,
torch, tables, chair, banner, wall banner, bucket, bricks, trap door, barrel,
columns x2, cobweb, skull, coin piles, coin bag, sword wall mount, crate,
horse statue, chest, chest with gold.

## Fourth batch: Quaternius CC0 MegaKits from itch.io (free "Standard" editions)

Licence: each folder's License_Standard.txt says CC0 1.0. NOTE: Quaternius packs
released from August 2026 (Bestiary - Dungeon Monsters Kit, Characters - Fantasy
Races) use the new "Quaternius Asset License" (QAL), which forbids redistributing
the files; those were NOT downloaded and must not be used in this open repo.

The originals use 2048 px PBR trim sheets (colour, normal, ORM). They were packed
with tools/assets/slimkit.mjs: one .glb each, colour texture only, 256 px (JPEG for
props and village, PNG for nature because of leaf alpha), normal/ORM maps dropped.
So they will look flatter than preview.jpg. Re-run slimkit with a larger size if needed.

- quaternius_megakits/q_fantasy_props (94, 7 MB): barrels, crates, chests, coin piles,
  bookcases, book stacks, candles, candlesticks, chandelier, cauldron, potions, scrolls,
  shelves, lantern, cage, anvil, chains, rope, banners, weapons, shields, beds, tables.
  Library and camp vignettes; chest and gold-pile replacements.
- quaternius_megakits/q_stylized_nature (68, 18 MB): common, dead, twisted and pine trees,
  bushes, ferns, flowers, grass, mushrooms, pebbles, rocks, rock paths. Forest/marsh/peaks.
  Trees are 5-6k triangles each: use sparingly or decimate.
- quaternius_megakits/q_medieval_village (176, 9 MB): wall, roof, door, window, fence,
  stair and prop pieces of a timber village; useful for the hub and ruins.
- quaternius_ual (CC0): Universal Animation Library, 43 humanoid clips on Quaternius's
  universal rig (Sword_Attack, Punch_Jab/Cross, Spell_Simple_*, Hit_Chest/Head, Death01,
  Idle, Walk, Jog, Sprint, Roll, Crouch, Jump, Interact, PickUp...). Retarget onto
  humanoid models that lack attack clips.

Tools added on this branch: tools/assets/itchdl.mjs (downloads a free itch.io upload by
driving the real download page in headless Edge) and tools/assets/slimkit.mjs.

## Fifth batch: KayKit free tiers from itch.io (all CC0, Kay Lousberg)

Downloaded with tools/assets/itchdl.mjs (free "Free" uploads). glTF parts only.

- kki_kaykit-character-animations (1.1): animation-only glTFs for the KayKit Medium
  rig (our heroes' family) and a Large rig (+ mannequins). Medium: CombatMelee (1H
  chop/slice/stab/jump-chop, 2H chop/slice/spin/stab, dual-wield, block, block-attack,
  block-hit), CombatRanged (bow draw/release/aim, 1H/2H shoot, magic raise/shoot/
  spellcasting/summon), General (2 deaths, 2 hits, idles, throw, use item, spawn),
  MovementAdvanced (dodges, sneaking, crawling, strafes), Special (skeleton awaken/
  rise from floor, taunt, death-resurrect). Large: 1H/2H melee, slam, block, unarmed
  punch/kick/smash, death, hit, run, walk. This is the answer to "better attack
  animations" for heroes and skeletons, and the Large rig suits brutes.
- kki_kaykit-adventurers (2.0) and kki_kaykit-skeletons (1.1): newer versions of the
  packs we ship, on the new split rig (animations in Rig_Medium_*.glb).
- kki_kaykit-forest: KayKit-style trees, bushes, grass and rocks (forest/marsh/peaks).
- kki_fantasy-weapons-bits: swords, axes, hammers, halberd, spear, daggers, bows,
  staffs, wand, shields, fist weapons, arrows (hand props for heroes and monsters).
- kki_rpg-tools-bits: anvil, grindstone, lantern, torch, maps, journals, rope, tools.
- kki_resource-bits: gold/silver/iron/copper bars and nuggets, stone bricks, logs,
  planks, pallets, textiles (treasure piles, smithy and storeroom dressing).

## Sixth batch: OpenGameArt (CC0 / CC-BY; dual-licensed GPL items are used under their CC-BY option)

Licence note (30 Nov): the game is non-commercial, so CC-BY-NC sources are also
acceptable from now on. QAL (new Quaternius) is still out: it forbids redistribution.
CC-BY-SA-only and GPL-only items were skipped (GrubCrawler, Beetle Golem, goblin shamans).

Formats: mostly .blend / .obj / .fbx / .7z, not glTF. No Blender or 7-Zip on this
machine, so nothing was converted or looked at; the remote session needs Blender
(blender -b file.blend --python-expr "import bpy; bpy.ops.export_scene.gltf(filepath='x.glb')")
and 7-Zip for the .7z ones. Only treasure-chest-mimic ships .glb. The 50 Monsters pack
is static OBJ (no rigs): usable for statues, stand-ins or rigging later.

| folder | author | licence | files | status | page |
|---|---|---|---|---|---|
| oga_low-poly-bear | Mathilde_Lea | CC-BY 4.0 | bear_0.zip  | pushed | https://opengameart.org/content/low-poly-bear |
| oga_crocodile | Micket | CC0 | croc2.zip  | pushed | https://opengameart.org/content/crocodile |
| oga_crocodile-0 | br-n518 | CC0 | crocodile.7z crocodile_textures.xcf.7z  | pushed | https://opengameart.org/content/crocodile-0 |
| oga_charging-minotaur | Danimal | CC-BY 3.0/CC-BY 4.0 | ChargerTaur.7z  | pushed | https://opengameart.org/content/charging-minotaur |
| oga_demon | Grefuntor | CC-BY 3.0 | Demon_-_Blend.zip Demon_-_Obj.zip  | pushed | https://opengameart.org/content/demon |
| oga_demon-0 | Mophs | CC-BY 3.0/GPL 3.0 | Demon.zip  | pushed | https://opengameart.org/content/demon-0 |
| oga_elemental-golem | Grefuntor | CC-BY 3.0 | ElementalGolem_-_Blend_0.zip ElementalGolem_-_obj_0.zip  | pushed | https://opengameart.org/content/elemental-golem |
| oga_mimic | Curlystraw | CC-BY 3.0 | mimic.blend  | pushed | https://opengameart.org/content/mimic |
| oga_treasure-chest-mimic | Arrangemonk | CC-BY 4.0/CC0/OGA-BY 4.0 | treasure_chest_2.zip  | pushed | https://opengameart.org/content/treasure-chest-mimic |
| oga_lich | davzone | CC-BY 3.0 | lich_knight_0.zip  | pushed | https://opengameart.org/content/lich |
| oga_vampire-bat-animated | rubberduck | CC0 | animated_vampire_bat.zip  | pushed | https://opengameart.org/content/vampire-bat-animated |
| oga_bone-golem | Mophs | CC-BY 3.0/GPL 3.0 | Bone_Club.zip Bone_Golem_Blend.zip Bone_Golem_OBJ.zip bone_golem_2021.blend  | pushed | https://opengameart.org/content/bone-golem |
| oga_castle-golem | Mophs | CC-BY 3.0/GPL 3.0/OGA-BY 3.0 | Golem.zip  | pushed | https://opengameart.org/content/castle-golem |
| oga_50-monsters-pack-3d | isaiah658 | CC0 | 50_monsters_pack_3d_version_1.0.zip  | pushed | https://opengameart.org/content/50-monsters-pack-3d |
| oga_chained-demon | Mophs | CC-BY 3.0/GPL 3.0/OGA-BY 3.0 | Chained_Demon_0.zip  | pushed | https://opengameart.org/content/chained-demon |
| oga_undead-male | TiZeta | CC-BY 3.0/GPL 2.1/GPL 3.0 | undead.zip  | pushed | https://opengameart.org/content/undead-male |
| oga_skinny-troll | piacenti | CC-BY 3.0 | troll_game.zip  | NOT pushed (39 MB), fetch from page | https://opengameart.org/content/skinny-troll |
| oga_troll-mauler | piacenti | CC-BY 3.0 | troll.blend  | NOT pushed (54 MB), fetch from page | https://opengameart.org/content/troll-mauler |
| oga_earth-elemental-golem | piacenti | CC-BY 3.0 | earth_elemental_1.1.zip  | NOT pushed (48 MB), fetch from page | https://opengameart.org/content/earth-elemental-golem |
| oga_antlion-demon | sunburn | CC-BY 3.0 | antlion_demon.7z  | NOT pushed (45 MB), fetch from page | https://opengameart.org/content/antlion-demon |
| oga_imp | piacenti | CC-BY 3.0 | imp.blend  | NOT pushed (84 MB), fetch from page | https://opengameart.org/content/imp |

## Not yet fetched (retry later)

- Older CC0 Quaternius packs hosted on public Google Drive folders (Drive answered
  "Quota exceeded" on 30 Nov). Retry with tools/assets/gdrive.mjs <folderId> <outDir>:
  - Cute Animated Monsters (21: Cyclops, Cthulhu, Yellow Dragon, Demon, Green Demon, Yeti,
    Skull, Ghost, Bat, Bee, Crab, Mushroom, Tree, Cactus, Alien...): 1zLLO_7ZoWgUsS4uooYnVSErQYRu1VdS0
  - Animated Monster Pack (4): 102H-oyUM8SGYi1mW0GOgkjEu7xSdaORA
  - Easy Enemy Pack (5): 1VbJIslXPWK-1KybQN6yezZrfJcw608qe
  - Ultimate Animated Animals (12): 1uJ3N5HfB7jKTseJUNQr3N4YaN0UuEtHk
- itch.io browse/search pages sit behind a Cloudflare check; individual creator
  pages work (tools/assets/itchdl.mjs). Sketchfab needs an account/API token.
- Big OpenGameArt files listed above as "NOT pushed" (trolls, earth elemental, antlion demon, imp).

## Sound effects (1 Dec 2026)

Curated SFX candidates with sources, licences and a suggested SfxId mapping: `assets-src/sfx/SFX_INCOMING.md` (about 21 MB, CC0 and CC-BY only).
