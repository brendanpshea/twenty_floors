# Audio map

Everything is Web Audio, built at the first user gesture (`createAudio().unlock()` in `src/audio/index.ts`). No SFX files:
every effect is a procedural recipe (`src/audio/recipes.ts`); music is MIDI scores played through sampled instruments
(`public/assets/music`), plus a generated combat layer and stings.

## Graph

```
 SFX voice (recipe layers -> voice gain = CAL[id] x opts.volume -> [pan]) --+--> sfx bus (gain = sfxSlider^2) --+
                                                                            +--> reverbIn -> convolver 2.4 s -> x0.5 -+
 Ambience bed (per theme -> out gain, 2 s crossfade; AMB_LEVEL) ------------> amb bus (1, or 0.5 under music) --+--> bus comp
 Music engine:                                                                                                 |  (-18 dB, 2.5:1,
   layer: Sampler -> layer bus (fade) -> layer duck (director) -> busIn -> sfx duck -> volume (musicSlider^2)  |   knee 12, 12 ms/250 ms)
                         \-> reverb send -> convolver 1.5-2.2 s -> x0.45 -> busIn                            |
   layers: floor piece | combat layer (generated, loops) | sting (victory/defeat)  ---------> music bus -------+
 bus comp -> limiter (-3 dB, 20:1, 1 ms) -> trim 0.6 -> master gain (user volume^2, mute = 0) -> destination
```

Source: `buildGraph` in `src/audio/synth.ts`; music side in `src/audio/music/engine.ts`; glue in `src/audio/music/controller.ts`;
mix constants and pure rules in `src/audio/mix.ts`.

## Who plays what, when

| Source | Started by | Level |
|---|---|---|
| Floor piece | Director (`director.ts`): 6-16 s after entering a place, then every 60-120 s of silence between pieces; one at a time; a piece never starts during a fight | layer bus 1.0, x `PieceDef.gain` velocity trim |
| Combat layer | `setCombat(true)`: 8-bar timpani/kit/low-strings loop, rooted on the floor piece's key (`combatRoot(estimateKey(piece))`) | layer bus 1.0 |
| Floor piece during a fight | ducked by the director | `MIX.pieceUnderCombat` (0.12, -18 dB) over 1.2 s, back to 1.0 over 3 s after |
| Boss / finale | own piece on repeat; no combat layer | 1.0 |
| Stings | victory/defeat; old music is cut in `STING_CUT_FADE` (0.35 s) | 1.0 |
| Ambience bed | `setAmbience(theme)` | `AMB_LEVEL[theme]`; amb bus 0.5 while any music plays, 1 otherwise |
| SFX | `audio.play(id)`; voice cap 12 (16 hard); per-id retrigger gate | `CAL[id]` targets `recipe.peakDb` at master volume 1 |

## Sliders (settings panel + `tf-music-prefs`)

| Slider | Default | Gain |
|---|---|---|
| Master volume | prefs (1) | `master.gain = v^2`, mute = 0 |
| Music | `MIX.musicVolume` 0.55 | engine `volumeNode = v^2` (0.30) |
| Sound effects | `MIX.sfxVolume` 1 | `sfx.gain = v^2` |

## Ducking

* Music under SFX (sidechain-style, `SFX_DUCK` in `mix.ts`): hits, hurts, crits, deaths, spells, level-up dip the music 3-6 dB
  (15 ms attack, 80-400 ms hold, 0.3-0.6 s release) at the music engine's `sfxDuck` node, so piece, combat layer and reverb all move together.
* Floor piece under combat layer: see table above.
* Ambience under music: amb bus gain, 1.5 s time constant.
* The bus compressor adds a few dB of automatic gain riding when many effects stack.

## Measuring

Dev server running (`npx vite --port 5192`), then:

```
AU_OUT=<dir> node tools/audio/measure.mjs <tag> 5192 150     # headless Chromium: bot floor (A) + controlled SFX pass (B)
node tools/audio/summarize.mjs <dir>/au2_<tag>_timeline.csv <dir>/au2_<tag>_events.json
node tools/audio/chart.mjs <dir>/au2_<tag>_timeline.csv <dir>/au2_<tag>_events.json out.png "title"
node tools/audio/sfx-report.mjs 5192 > report.txt              # offline per-recipe peak/RMS/DC/clip/attack table
node tools/audio/recal.mjs report.txt --write                  # re-derive CAL from the recipes' peakDb targets
```

`src/audio/probe.ts` is the only hook the game carries for this (a no-op unless the page defines `__tfAudioProbe`).

## Recorded layers

`src/audio/samples.ts` + `src/audio/sfxSamples.json`: 40 CC0 clips (203 KB total, mono Opus 56 kbps, peak -1 dBFS, 2 ms fade in, fade out)
played under the synth recipe of 29 ids (the recipe stays as fallback and is scaled by `proc`). Groups load lazily: `ui` and `world`
1.2 s after the first gesture, `combat` on the first fight (or first use). If a browser cannot decode Ogg Opus the synth plays alone.
Rebuild: `node tools/audio/build-sfx.mjs` (needs ffmpeg and `assets-src/sfx` from the incoming branch). CC-BY candidates were left out.

Ids still without a recording, in order of need: `arrowHit`, `claw`, `hurtHero` / `deathHero` (deliberately synth, kinder),
`lightningHit` / `thunderHit` / `coldHit` (only CC-BY qubodup clips exist; add with credit if wanted), `forceHit`, `radiantHit`,
`necroticHit`, `buff`, `debuff`, `dash`, `teleport`, `bowShot` (only CC-BY archers), `combatStart`, `victory`, `defeat` (jingles are
CC-BY or large), `descend` jingle, `turnStart`.

## Before / after (headless bot floor, pre-trim buses, piece forced on)

| | before | after |
|---|---|---|
| Music bus RMS, exploring / fighting | -15.8 / -19.4 dBFS | -19.7 / -23.9 dBFS |
| SFX peak per hit, median fighting | -6.2 dBFS | -4.5 dBFS |
| SFX peak over music RMS, fighting | +14.8 dB | +20.2 dB |
| SFX 100 ms RMS over music RMS, fighting | +2.4 dB | +7.6 dB |
| Overlap incidents (two musical layers within 9 dB), 104 s of fights | 25 (55.8 s) | 12 (19.2 s) |
