# Asset pipeline (offline tools)

These scripts build the 3D models in `public/assets/models/` and `public/assets/manifest.json` from free, open-licensed source packs. They are **not** part of the game build and run on your machine only. The downloaded packs live in `assets-src/`, which is git-ignored; only the resulting `.glb` files are committed.

Everything the game ships is CC0 or CC-BY; the sources and licenses are listed in `CREDITS.md`. Do not add anything from a source whose license you cannot confirm on the source page.

## Setup

Needs Node 20+ and git. The tools have their own dependencies (they are deliberately not in the game's `package.json`):

```
cd tools/assets
npm install        # @gltf-transform/{core,extensions,functions}, meshoptimizer, sharp, gl-matrix, gltf-validator, puppeteer-core
```

Rendering checks need Microsoft Edge or Chrome. Set `EDGE_PATH` to the executable if it is not at the default Windows location.

## Source packs to download into `assets-src/`

Download each into its own new folder; treat the files as untrusted data (the scripts only read them as glTF, nothing in them is executed).

| Folder | What | How |
|---|---|---|
| `assets-src/kaykit_adv/repo` | KayKit Character Pack: Adventurers 1.0 (CC0) | `git clone --depth 1 https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0 assets-src/kaykit_adv/repo` |
| `assets-src/kaykit_skel/repo` | KayKit Character Pack: Skeletons 1.0 (CC0) | `git clone --depth 1 https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0 assets-src/kaykit_skel/repo` |
| `assets-src/pp_<name>/<name>.glb` | Quaternius models via poly.pizza (CC0 or CC-BY 3.0) | `node fetch.mjs zombieB:VlXjG0N8Eg zombieD:22K0aSZkHV zombieC:jkrEvQZb8J bigarm:KaVJET0WHx wolfA:P1gU3Qkr9r ghost:Iip30bDHmu orc:5vO2YJsPEf rat:iltq5bVNaV spider:yRYJiAJyiM` |

`fetch.mjs` prints each model's creator and license as listed on its poly.pizza page (`https://poly.pizza/m/<id>`); check it matches `CREDITS.md`. `pp.mjs <search terms>` searches poly.pizza and lists animated models with their license when you are looking for new candidates.

## Rebuilding the shipped models

```
cd tools/assets
node build-models.mjs        # base models and ready-to-ship single models -> public/assets/models/ (bases -> assets-src/base/)
node build-variants.mjs      # variants (goblin minion/warrior/boss, bugbear, ...) -> public/assets/models/
node manifest.mjs            # writes public/assets/manifest.json
node validate.mjs            # parses every model, checks clip names, sizes, triangle counts, runs gltf-validator
```

`build-variants.mjs` is the one entry point for variants. Run it with variant names to rebuild only those (`node build-variants.mjs goblin_boss`).

## What each script does

| File | Purpose |
|---|---|
| `paths.mjs` | Repository paths used by all scripts (relative to this folder, so the repo can live anywhere). |
| `kb.mjs` | Helper library (gltf-transform): load/save with meshopt compression, `mount()` (attach a part from another model to a bone of this one), texture recolouring and shrinking, material colour edits, clip copying between models that share a rig. |
| `build-models.mjs` | Turns downloaded models into trimmed game models: keeps only the clips we use and renames them, removes unused weapons, attaches KayKit weapons to hand slots, quantizes and meshopt-compresses. The list of models and clip mappings is at the top of the file. Models marked `base:true` are intermediate bases for variants. |
| `variants.mjs` | **The declarative variant list.** One entry per variant: base model, colour edits, attached parts (with bone, position, scale, direction). Documented at the top of the file. |
| `build-variants.mjs` | Reads `variants.mjs` and builds each variant. |
| `variants-kit.mjs`, `variants-pp.mjs`, `variants-elite.mjs` | Further variant lists called from `variants.mjs`: giants, golems and winged fiends; the poly.pizza creatures; the twelve high-tier humanoids and undead (`src/data/monsters/elites.ts`). In `variants-elite.mjs` a weapon in a hand uses `local:{T,R,S}` (a transform in the hand slot's own frame, blade along +Y) instead of a world-placed `at`; its sources are the shipped models plus the KayKit weapon, Halloween and Adventurers 2.0 bits. |
| `meta.json` | Per-model scale (calibrated so a Medium creature is about 1.8 units tall) and the animation-name mapping; read by `manifest.mjs`. |
| `manifest.mjs` | Maps game model keys (monster ids etc.) to files and writes `public/assets/manifest.json`. Add a key here when you add a model. |
| `calib.mjs` | Re-measures each model in the viewer (needs the viewer server) and updates the `scale` entries in `meta.json`. |
| `validate.mjs` | Checks every model referenced by the manifest (clips exist, sizes, triangles, textures, glTF validity) and prints the total size. Uses the viewer to measure true heights. |
| `viewer/`, `shot.mjs`, `stage-manifest.mjs` | A small three.js viewer and headless screenshot tool for checking models. |
| `gameshot.mjs` | Screenshots from the real game (see below). |
| `atlas.mjs` | Prints which atlas colours each mesh of a KayKit model uses (helps writing recolour rules). |

## Adding a variant

1. Add an entry to `variants.mjs` (copy an existing one). Place parts with `at` (a bone name or coordinates in the base's rest pose), `s` (scale) and `aim` (the direction the part points in the rest pose).
2. Build into a scratch folder and look at it:
   ```
   VARIANT_OUT=assets-src/kitbash/out node build-variants.mjs my_variant
   node viewer/server.mjs &                 # serves the viewer on http://localhost:8123
   node stage-manifest.mjs
   node shot.mjs ../../assets-src/shots/my.png "man=/src/kitbash/manifest.json&cam=iso&pitch=50&d=8&ly=0.6&anim=attack&keys=my_variant@0.1,my_variant@0.3,my_variant@0.5,my_variant@0.7"
   ```
   `keys=name@time@anim` renders a model at a fraction of a clip. Use `cam=iso` (the game's angle) and `cam=side` with `axis=z`. Check at least six frames of attack and walk from both cameras.
3. Weapon direction: a blade must point away from the elbow. `chk=PartName:HandBone:ElbowBone` in the viewer prints, per clip, how far the part's centre and tip lie beyond the fist along the forearm; both must be positive. `aim:{fromForearm:{hand,elbow,k}}` in `variants.mjs` computes a good direction automatically.
4. Build for real (`node build-variants.mjs my_variant`), add the key to `manifest.mjs`, run `node manifest.mjs` and `node validate.mjs`, and add a row to `CREDITS.md` naming every source asset combined and stating that it was modified.

## Checking in the real game

```
npx vite --port 5186            # from the repository root
node tools/assets/gameshot.mjs out.png "depth=1&seed=2&reveal=1" goblin_boss     # focus the camera on a monster id
WHEEL=6 node tools/assets/gameshot.mjs ...                                      # zoom in
```

Recolours are baked into the files, but the game also multiplies each model by a colour 35% toward the monster's `tint`, so judge colours in the game, not only in the viewer.

## Notes and gotchas

- gltf-transform: disposing an animation does not dispose its channels and samplers (do that first), and merged source models leave their meshes behind unless their nodes are disposed; `kb.mjs` handles both.
- Variant textures are downscaled to 256 px with nearest-neighbour sampling; the KayKit atlas is flat blocks and ramps, so this shows no banding.
- Models use `EXT_meshopt_compression` (the game sets `MeshoptDecoder`); Draco is not used.
- `getBounds()` from gltf-transform is wrong for skinned models; real heights are measured in the viewer.

## Floors 4-20 creature models (added later)

Sources (all fetched with `fetch.mjs`, which also appends the licence line it read on the poly.pizza page to `assets-src/fetch_log.txt`):

```
cd tools/assets
node fetch.mjs frog:37wofOCOzG slime:LyjSUKHKnh snake:x9x0viZs8V mushnub:LWKmS30Xxl blob:IoWG5F9WUc crab:Gs3yfsV5lB bat:hNO9XvjlKa mushking2:grnFTziU8u bluedemon2:S7jYW6Amye imp:LnfIziKv4o birb:gZ2ExU9OAB hywirl:zjr7CmWGER dino2:wuerCFCWNR yeti:S1E7idPFhe dragon:3rUm1cN3yp dragonevo:LlwD0QNUPj cat:2f54vbV0In bull:a8PIIYwF7r witch:QBEOV9ZUT8
node build-models.mjs frog slime snake mushnub blob crab bat mushking imp bluedemon birb hywirl dino yeti cat bull witch dragon dragonevo rogue_hooded
node build-variants.mjs        # all variants (colour variants of the above and of the KayKit heroes, companions)
node calib2.mjs <keys>         # sets meta scale for NEW models (per-vertex skinned bounding box); do not run calib.mjs on them
node manifest.mjs && node validate.mjs
```

- Models flagged `base:true` in `build-models.mjs` (slime, crab, mushnub, mushking, witch, dragonevo, hywirl, birb, rogue_hooded) are only bases: they go to `assets-src/base/` and the game ships their colour variants from `variants.mjs` (material colour edits via `materials:`, KayKit atlas recolours via `recolor` with the hue rules at the bottom of `variants.mjs`, `remove:[nodes]`, `nodes:'*'`). `manifest.mjs` publishes every variant and every file that exists in `public/assets/models/`.
- `calib.mjs` uses a cheap Box3 that is wrong for skinned models whose armature carries a scale (all Quaternius "CharacterArmature" files); `calib2.mjs` (viewer logs `H2`, a per-vertex box) is right for them. Rendering a model in the viewer prints both `h` and `H2`; trust `H2`.
- Flying-only models (dragons, mephits) map `Flying_Idle` to idle and `Fast_Flying` to walk. The Quaternius Pig (voxel look) and the Goleling were rejected and are not shipped.
- Quality checks: `viewer/` renders (use `cam=iso&pitch=50`), `previewshot.mjs` (renderer preview page) and `gamesweep.mjs` (loads several real floors and shoots each wanted monster id) need `npx vite --port 5192` and `PORT=5192`.

## Incoming creature batch (29 Nov 2026)

Sources (`node fetch.mjs name:id`; fetch log lines with creator and licence are kept in `assets-src/fetch_log_2026-11-29.txt`):

```
cd tools/assets
node fetch.mjs bear_brown:Coppphok4P bear_black:aWX3f5Oj9J croc:152velOiyX demonA:Mo2ky6vkf8 demonB:IkB63XOPvr yetiB:xtMYEVzyw0 tentacle:BR1vpIvvvv squidle:54QyRcsogk horseB:D3hAeqeDBE wolf2:XU7oNeKShV dragon_small:VBvzjFIYws eagle:Ug45M2A4Vv mountainlion:MKOuVluVBe snake:x9x0viZs8V
node build-models.mjs eagleB lionB apatosaurus triceratops bearBrownB bearBlackB crocB demonA demonB yetiB tentacle squidle horseB wolf2 dragon_small   # bases -> assets-src/base (horseB ships directly)
node build-variants.mjs eagle_brown lion_tawny tiger_orange hydra_green beast_mammoth beast_gorgon fiend_glabrezu2 fiend_efreeti2 fiend_oni fiend_vrock ape_dark wolf_dire wolf_worg wolf_winter wolf_hell roper_stone squid_dark squid_aboleth wyrmling_red wyrmling_black wyrmling_white snake_violet snake_blue snake_ice snake_teal snake_gold bear_brown bear_polar bear_owl croc_green croc_grey croc_basilisk
node manifest.mjs
```

- The Google Data Arts Team bears and alligator (**CC-BY 3.0, credit required**, see `CREDITS.md`) are morph-target models without a skeleton and with one run cycle. It is shipped as the `walk` clip; there is no `idle` clip (the model rests in its first pose when standing) and the game does its procedural lunge for attacks and topple for death. `variants.mjs` entries use `vcolor: [[fromLinearRGB, toLinearRGB], ...]` to recolour their vertex colours.
- `variants-pp.mjs` holds the variants of this batch: palette swaps for the Quaternius 32 px palette atlases (`recolor` rules), material colours for the rest. Textures are at most 128 px.
- `build-models.mjs` entries flagged `measure:true` take their scale from a per-vertex rest-pose box (`restBox` in `kb.mjs`), no viewer needed.
- Clip names that carry an extra `|<armature>` suffix (tentacle) are matched by prefix.
- apatosaurus and triceratops come from the Quaternius dinosaur bundle (listed in `assets-src/poly_pizza_bundles.txt`, not fetched with `fetch.mjs`).

## Prop packs (KayKit Dungeon Remastered and Halloween Bits, Kenney Survival and Graveyard kits)

Sources (CC0): Kenney kits `assets-src/kenney_survival-kit/` and `kenney_graveyard-kit/` (kenney.nl), and, from Kay Lousberg / KayKit: `assets-src/kk_kaykit_dungeon_remastered/` and `assets-src/kk_kaykit_halloween_bits/` (see `assets-src/INCOMING.md`; the user pushes them on the `assets/incoming` branch, `assets-src/` stays git-ignored).

```
cd tools/assets
node build-props.mjs      # -> public/assets/props/kk_dungeon.glb, kk_halloween.glb, manifest.json
node tips.mjs kk_dungeon <model> [n]   # highest vertices of a shipped model (to place flame glows by hand)
node szk.mjs <folder in assets-src> <model...>   # native size of source models (to pick scales)
```

- `build-props.mjs` has the model list per pack at the top. Each pack becomes ONE glb with one node per model (world transforms baked, several mesh parts merged), one shared material and one 256 px nearest-neighbour palette PNG atlas, quantized and meshopt-compressed. `composites:` bakes several source models into one (the skull heap and bone scatter), so a prop is still one instanced mesh.
- Native pack units are about twice the game's; the per-variant scale, yaw, wall offset and the `high`-only variants live in `src/render/propModels.ts` (`MODEL_PROPS`), not in the files, so tuning needs no rebuild. Add a model to the pack list here AND a variant there; `src/render/propModels.test.ts` checks that every variant has a node in a shipped file.
- Per-theme colour: `MODEL_TINT` multiplies the instance colour (the same attribute that carries the baked light); banners are cream cloth dyed per instance from `BANNER_COLORS`.
- The game never blocks on these files: procedural props (`props.ts`) draw first, the packs load after the floor is playable and the props are rebuilt once. `quality=low` never loads them (procedural props only); medium uses the base variants, high adds the `high: true` ones.
- Preview: `dev/render-preview.html?...&propmodels=0` draws every prop procedurally at any quality (A/B shots); `window.__renderer.propStats()` gives the draw calls (meshes), instances and triangles of the floor's props.

## Richer props and landmarks (Nov 2026, second pass)

`build-props.mjs` now builds ten packs (`node build-props.mjs [pack...]`): the four first-pass packs plus `kn_castle`, `kn_town`, `kk_forest`, `kk_resource`, `q_fantasy` (Quaternius megakit: several 256 px colour maps stacked into one atlas, `atlas:true`) and `pp_qd` (flat material colours baked into a palette atlas, `center:true`). New pack fields: `composites` (several models baked into one landmark mesh; `spread` scales x/z offsets), `simplify` (`{model: share of triangles}`, meshoptimizer, borders locked, unused vertices dropped), `files` (loose files). `szk.mjs` reads `.gltf` too; `node p2_bbox.mjs <pack>` prints the real size of shipped nodes.

Landmarks are prop types `lm_*` (one per theme, `LANDMARKS` in `src/gen/dressData.ts`); their variants in `src/render/propModels.ts` are scaled so a landmark is 2.5 to 5 units. Variants can be limited to themes (`themes`): living trees for forest and ruin, bare ones for marsh and peaks.

## Third pass (30 Nov 2026): reverts, idle frames, new bodies, borrowed clips

- **No voxel-style models.** pp_demonB (`fiend_glabrezu2`, `fiend_efreeti2`, `fiend_oni` as palette recolours), pp_giant and the dark ape (pp_yetiB) clashed with every other body and are gone (files, base entries, variants). Efreeti, glabrezu and the new oni are on the Big arm body again (`variants-kit.mjs`): ivory horns at 0.65 to 0.7 of the dragon's (the old 0.3 hid in the face), glabrezu also gets small wings, efreeti a scimitar and oni a spiked club taken from KayKit Fantasy Weapons Bits (`variants.mjs` sources `wSwordC`, `wHammerC`; `kb.mount` takes the anchor name `'origin'` for sources that have no anchor node, which is what those static bits need).
- **Idle frame for the cats.** The Google morph-target cats have one run cycle, so the model rested in the first (mid-leap) pose. `idleFrame: k` on a variant (`build-variants.mjs`) adds an `idle` clip of two keys holding keyframe k of the cycle (one-hot morph weights). Frame 11 of the lion cycle is the one with the legs under the body; it is used by `lion_tawny`, `tiger_orange`, `beast_manticore`, `beast_chimera`, `beast_lamia`. Bears and crocodiles were checked: their first pose is an ordinary walking/sprawling stance, so they keep walk only. To pick a frame for a new cat, list the pose of each key (base positions plus the one-hot target) and look for the one whose feet are on the ground with the shortest body length, then build variants with different k and compare side views.
- **New bodies** (`variants-pp.mjs`, bases in `build-models.mjs`): `wasp_stirge` (pp_wasp), `ape_giant` (pp_monkroose, a goblin-ape that reads better than the voxel yeti), `assassin_ninja` (pp_ninja, `Weapon` clip as attack), `raptor_salamander` (pp_raptor), `beast_gorgon` (the shipped bull in steel), `beast_manticore` / `beast_chimera` (lion body plus dragon wings, the chimera also horns; static, they follow the body), `beast_lamia` (lion body, pale violet), `fiend_incubus` (rogue with small wings and horns; `variants-kit.mjs`). A static part can be mounted on a morph-target model: use the mesh node's name as `bone`; positions and scales are in the model's raw units (lion: 91 high, manifest scale 0.0131).
- `add-clips.mjs`: copies clips from the KayKit Character Animations library (Rig_Medium files; same bone names as our KayKit heroes, so `kb.copyClips` is a straight copy) into shipped models and points a manifest slot at them. Now: `2H_Melee_Attack_Chop` as the attack of `hero_barbarian` (heroLook uses it for two-handed builds) and `Ranged_Bow_Release` as the shoot clip of `hero_rogue` (archers). The game needs no code change: the manifest names the clip per slot. The newer packs (Adventurers 2.0, Skeletons 1.1 on the "split rig", `Rig_Medium_*.glb` animation files) use the same bone names for the clips we take, but their meshes are not used.
- `build-parts.mjs` also cuts `snake_body.glb` (serpent without head) for tail experiments; a marilith with it looked like a cape and was dropped.
- Looked at and not shipped (no monster they clearly improve): pp_armabee, armabeeEvo, glub, glubEvo, tribal, golelingEvo (cartoon flyers), pinkslime, greenblob, orcEnemy, mushnubEvo (blobs; the shipped Quaternius slime and mushnub are the same style), zombiehalf, stegosaurus, skeletonQ/Q2 (KayKit skeletons fit better), owl and panther (same mesh as the lion), king (NPC only).
- OpenGameArt batch: Blender is available as a pip wheel (`python3 -m venv v; v/bin/pip install bpy py7zr`, 400 MB, Python 3.13). `bpy.ops.export_scene.gltf(export_animation_mode='NLA_TRACKS')` after stashing every action as an NLA strip exports all actions. Result: only the minotaur (2 actions, 23 bones), chained demon (one 175-frame action, 73 bones) and vampire bat (4 actions, 7.7k triangles, 2048 px textures) are animated; the Mophs demon, the three golems and the lich are rigged or static with NO actions, the crocodiles and treasure chest bear are static meshes. The minotaur and chained demon exported untextured (image paths from Blender were not packed) and are thin, realistic bodies that do not sit with the chunky Quaternius/KayKit look, so nothing from this batch is shipped.

## Music pipeline (`tools/audio/build-music.mjs`)

Offline, run on your machine: `node tools/audio/build-music.mjs`. Needs Node 20+ and `ffmpeg` with `libmp3lame` on the PATH (no npm packages; it shells out to ffmpeg). Reads the git-ignored `assets-src/music/` (the raw packs from the `assets/incoming` branch: `piano_salamander/`, `vcsl/`, `fluidr3/`, `midi/`, see `MUSIC_INCOMING.md` there for licences) and writes `public/assets/music/`:

- per instrument folders of small mono MP3s (piano 32 kHz at 56 kbps, trimmed to 3.2 / 2.8 / 2.0 / 1.2 s by pitch with a cosine fade at the end and the attack untouched; harp 32 kHz; organ, timpani, kit and the FluidR3 sets at 22 to 24 kHz, 40 kbps; sustained instruments get an equal-power crossfaded loop baked in and `loopStart`/`loopEnd` in the manifest);
- `manifest.json` (note to file, layer, duration, loop points, decoded MB per instrument; timpani pitches are measured by autocorrelation);
- `midi/*.mid`: every `.mid` found in `assets-src/music/midi/` (add a file there and re-run; then add one row to `src/audio/music/pieces.ts` and a line to `CREDITS.md`).

Sizes of the last build: about 1.9 MB of MP3 in total (piano with both layers and release samples 0.87 MB) plus 84 KB of MIDI. Decoded memory is `seconds x rate x 4 bytes` per sample; the build prints it per instrument and the game enforces a per-tier budget. Never commit `assets-src/`.
