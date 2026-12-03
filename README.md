# Twenty Floors

An open-source, turn-based dungeon crawler for the browser. Create a hero,
descend twenty procedurally generated floors, and fight monsters from the
D&D System Reference Document 5.2. Each floor you clear is a level gained.

Built with [three.js](https://threejs.org/) and TypeScript. Runs as a static
site, on laptops and tablets.

**Status:** stage 1 is playable end to end: twenty floors, from the first room
to a dragon's lair, with levels 1 to 20.

- Heroes: Fighter (Champion or Wizard Knight), Paladin and Ranger; nine species;
  a companion from floor 2 (Sphinx of Wonder, Pseudodragon or Blink Dog) who
  talks in its own voice.
- Twenty generated floors over seventeen themes (the first three fixed, the rest
  varying with the run seed), with terrain as a weapon, floor hazards, chest
  locks and puzzles, hidden caches, a locked boss door and its key.
- Bosses with kits, banes, made-up names, an intro card, late-floor toughness
  and lair actions; fight objectives (a chanting caster, an alarm gong), foes
  that escape, attackable kegs, egg sacs and soul jars; summons and the
  Scaleborn.
- An autoplay bot and a set of balance harnesses that measure the difficulty
  target (docs/BALANCE.md).

## Development

Requires Node 20 or newer.

```sh
npm install
npm run dev        # start the dev server
npm test           # run the unit tests
npm run typecheck  # type-check the project
npm run build      # production build into dist/
```

Preview pages for working on one module in isolation (with the dev server running):

- `/dev/render-preview.html`: the 3D renderer on fixture floors
- `/dev/ui-preview.html`: every UI screen with mock data

## How it is organised

See [docs/DESIGN.md](docs/DESIGN.md) for the design, the module map and the
conventions. The short version: `src/rules` (headless rules engine) and
`src/gen` (headless floor generation) know nothing about the browser;
`src/render` (three.js) and `src/ui` (DOM) know nothing about rules; `src/game`
wires them together through the contracts in `src/core/types.ts`.

## Documentation

- [docs/DESIGN.md](docs/DESIGN.md): the design, rules (HOUSE RULES marked where the game departs from the SRD), module map, conventions.
- [docs/STATUS.md](docs/STATUS.md): what is built, how it was tuned, measurements with dates, known problems.
- [docs/BALANCE.md](docs/BALANCE.md): every balance harness, its environment switch, run time and latest numbers.
- [docs/BOSS_KITS.md](docs/BOSS_KITS.md): boss kits, banes, names and intro, late-boss curve, lair actions.
- [docs/SUMMONS.md](docs/SUMMONS.md), [docs/SUMMON_SPELLS.md](docs/SUMMON_SPELLS.md): summons, summon spells and Power Words.
- [docs/SCALEBORN.md](docs/SCALEBORN.md): the five original dragonborn soldiers.
- [docs/BOSS_NAMES_SAMPLE.md](docs/BOSS_NAMES_SAMPLE.md): generated boss names for review.
- [docs/AUDIO.md](docs/AUDIO.md), [docs/MUSIC_POOL.md](docs/MUSIC_POOL.md): sound design and the music pieces.
- [docs/MESHY_PROMPTS.md](docs/MESHY_PROMPTS.md): prompts for creature models (blocked on the free plan).
- Asset notes: `public/assets/decals`, `hangings`, `rugs` and `icons` each have a README that lists every file.

## Licenses

- Code: MIT, see [LICENSE](LICENSE).
- Rules content: includes material from the System Reference Document 5.2.1 by
  Wizards of the Coast LLC, licensed under CC-BY-4.0.
- Art: CC0 and CC-BY assets. Every asset is listed with its author and license
  in [CREDITS.md](CREDITS.md).

Twenty Floors is not affiliated with, endorsed, sponsored, or approved by
Wizards of the Coast.
