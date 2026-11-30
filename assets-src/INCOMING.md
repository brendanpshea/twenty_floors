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
