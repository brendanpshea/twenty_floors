# Floor decal textures (wired into the game)

Forty-eight top-down floor decals, cut from 4 x 4 grids the project owner generated with an image model (first sheet
30 November 2026, second sheet 1 December 2026 on a magenta key instead of the painted checkerboard; a third and a fourth sheet on 2 and 3 December, below). The key was
removed per pixel (background estimate, colour unmixing), then longest side 256 px, WebP.

First sheet: blood_pool, blood_smear, scorch_blast, ember_burn, slime_toxic, slime_trail, ichor_splat, frost_patch,
moss_patch, claw_marks, arcane_circle, coin_spill.

Second sheet: acid_pool, ash_pile, bone_scatter, dust_rubble, gem_scatter, hell_circle, ice_puddle, lava_crack,
lightning_burn, poison_mist, potion_spill, sand_drift, spider_web, straw_scatter, tar_puddle, water_puddle.

The table (pixel size, size in cells, dim) is src/core/decals.ts; placement is src/gen/decals.ts and dressEncounters.

Third sheet (Drowned Temple, Sunken Necropolis): silt_algae, barnacle_crust, kelp_tangle, silt_streak, gilded_seal, beetle_trail, tile_mosaic_broken, sand_spill.

Fourth sheet (broken objects): broken_keg, broken_acid_jar, broken_frost_urn, broken_coil, broken_spore_pod, broken_egg_sac, broken_idol, broken_soul_jar, broken_canopic, broken_crate, broken_sarcophagus, broken_cocoon.

Dried copies (slime_toxic_old, slime_trail_old, acid_pool_old): darker, desaturated, matte versions of the three slime and acid decals, processed from the originals with PIL (luminance squashed to a dull olive-umber, no highlights). Static dressing is drawn with these (`staticLook` in src/core/decals.ts); fight decals (a dying ooze, acid spit) keep the bright originals, so only the live green slime hazard (src/render/hazards.ts) is bright and glossy.
