# Balance harnesses

Every balance tool is a Vitest file under `src/balance/` (two live elsewhere) that is skipped unless an environment switch is set. They play the real engine
(`src/rules`, `src/gen`) with the scripted bot hero (`expertPolicy`, kit `a` unless `FIT_KIT` says otherwise, scheduled gear) and, from floor 2, a Blink Dog.
Run one as `SWITCH=1 [KNOBS] npx vitest run <file> --disable-console-intercept` (the older ones say `--disableConsoleIntercept`; both spellings work). Results are
printed, or appended as JSON lines to `$TEMP/<name>` for the sharded ones. All numbers are first-attempt clear rates unless said otherwise; noise is about 5 to 8
points at 40 to 60 runs a cell.

**The difficulty target** (owner): first-try whole-floor clear rate of the expert hero, kits at chance 0.7, falls smoothly from 72% at floor 3 to 50% at floor 19:
`72 - 1.4 x (floor - 3)`, lair floor about 45 to 50%, tolerance 8 per floor. Late boss rooms (10 to 19) should be about 50 to 65% without a bane and a bane worth +15 to
+25 (docs/BOSS_KITS.md, "Gently rising curve").

## Whole-floor and room harnesses

| Switch | File | Measures | Knobs | Run time | Latest |
|---|---|---|---|---|---|
| `KITFLOORS=1` | `kitFloors.test.ts` | Whole-floor clears with boss kits off and on (`measureFloor`, `src/balance/floor.ts`; plays fight objectives, attackable objects and escapes like the game) | `KF_DEPTHS` (3,6,9,12,15,18), `KF_RUNS` (20), `KF_THEME`, `KF_MODES` (off,natural), `KF_CHANCE` (1), `KF_MULT`, `KF_SEED` (4000), `KF_KIT` (a), `KF_KITHP` / `KF_KITDC` / `KF_KITDMG` (JSON over `KIT_TUNING`), `KF_OBJ=off` (no fight objectives), `KF_OBJCHANCE`, `KF_OBJECTS=off` (no attackable objects), `KF_OBJSTATS=1` (placement and use counts per floor), `KF_KILLERS=1` | about 0.07 s a floor: floors 3 to 20 at 60 runs about 2 min | docs/BOSS_KITS.md, "Floor clears" (2 December 2026) |
| `GRIND=1` | `grind.test.ts` | Length and sameness of fights: rounds, long fights, rounds after the hero was last hurt, routs, hero turns a floor | `GR_D` (3,6,9), `GR_RUNS` (12), `GR_POL`, `GR_OLD=1` (without the pace, morale, flanking and push rules), `GR_PACE`, `GR_TUNE`, `GR_LOOK` (JSON), `GR_NOCROWD=1`, `GR_MULT`, `FIT_CLASS` | about 1 min for 3 floors | 26 December 2026: 8.8 rounds a fight before, 5.2 after, same clears; 2.0 enemies a fight with stat-block numbers against 3.3 with scaled ones, same length and clears (docs/DESIGN.md, "Short, sharp fights") |
| `BOSSKITS=1` | `bossKits.test.ts` | Boss room only, per kit, three ways: no kit, kit without bane, kit with bane (`KIT_FLOORS` lists the floors) | `BOSSKIT_N` (40), `BOSSKIT_ONLY`, `BOSSKIT_OUT`, `BOSSKIT_TUNE` / `_KITHP` / `_KITDMG` / `_KITDC` / `_CASTLEVEL` (JSON), `BOSSKIT_BANE` | 13 kits about 2.5 min split over four processes | docs/BOSS_KITS.md, "Measurements" |
| `LAIRACTIONS=1` | `lairActions.test.ts` | Boss room of the lair-action bosses: lair off, lair on with no bane, lair on with the first creature bane | `LAIR_N` (40), `LAIR_ONLY`, `LAIR_CELLS` (`theme:depth,...`), `LAIR_DC`, `LAIR_DMG`, `LAIR_RAMP` (JSON over `LATE_BOSS.perBoss`) | about 80 s | docs/BOSS_KITS.md, "Lair actions" (table of 11 cells) |
| `LAIRSHOT=1` | `lairShot.test.ts` | Not a measurement: plays a few rounds of a real lair fight and writes the marks for a screenshot | `LAIRSHOT_OUT`, `_THEME`, `_DEPTH`, `_BOSS`, `_ACTION`, `_SEED`, `_RNG` | seconds | n/a |
| `LAIRFIT=1` | `lairFit.test.ts` | Floor 20 (or `LAIRFIT_DEPTH=15,16,...`) first-attempt clears per dragon colour | `LAIRFIT_RUNS` (16), `_SEED0` (1000), `_OUT`, `_MULT`, `_BASE=1` (bosses as elites and the escort rule off), `FIT_CLASS`, `FIT_KIT` | a few minutes | docs/STATUS.md, "The Dragon's Lair" (45% overall) |
| `ESCAPEFIT=1` | `lairActions.test.ts` (describe "escapes") | Escapes on vs off: the vampire boss room and the ordinary rooms of caster floors | `ESC_N` (40); `ESCAPES_OFF=1` turns escapes off for any other run in that file | about 40 s at `ESC_N=20` | below |
| `ESCAPECOUNT=1` | `src/game/escapeCount.test.ts` | A planning count (no fights): how many floors from depth 5 to 19 plan an escaper | none (12 seeds x 15 depths) | about 20 s | below |
| `OBJECTFIT=1` | `objectsFit.test.ts` | Boss-room anchors on vs off (lich 17 and 18, mummy lord 14 and 16), with and without the first creature bane | `OBJ_N` (40), `OBJ_ONLY` (a boss id), `OBJ_REGEN` (lich regen per jar), `OBJ_HP` (anchor hit points per floor) | about 40 s at `OBJ_N=20` | below |
| `SUMMONS=1` | `summons.test.ts` | Boss rooms and duels with a summon item in the pack, against none | `SUMMON_N` (25), `SUMMON_DUEL_N`, `SUMMON_ONLY` | about 40 s at `SUMMON_N=16` | docs/SUMMONS.md, "Measurements" |
| `SUMMON_SPELLS=1` | `summonSpells.test.ts` | Room fights of Ranger, Paladin and Wizard Knight with the summon spells on and off | `SPELL_N` (40) | about 4 min at `SPELL_N=30` | docs/SUMMON_SPELLS.md, "Measurements" |
| `SCALEBORN_SIM=1` | `scaleborn.sim.test.ts` | Duel CR sanity of each Scaleborn against an SRD monster of the same CR, with and without the Death Throe | `SCALEBORN_FIGHTS` (50), `SCALEBORN_OFFSET` (hero level shift) | a couple of minutes | docs/SCALEBORN.md, "CR sanity check" |
| `FIT=1` | `floorFit1..4.test.ts` | The floor fit: whole-floor clears at several room budget multipliers, four shards of five floors (1,5,9,13,17 / 2,6,10,14,18 / 3,7,11,15,19 / 4,8,12,16,20) | `FIT_FLOORS`, `FIT_MULTS` (0.3,0.6,1,1.6), `FIT_RUNS` (24), `FIT_SEED0` (30000), `FIT_POLICY`, `FIT_KIT`, `FIT_CLASS`, `FIT_COMPANION`, `FIT_THEME`, `FIT_OUT` | minutes a shard | docs/STATUS.md, "How it is tuned" |
| `REAL=1` | `realFloors.test.ts` | The game's real floors (runSeed 1 to 3) against the fit's sampled floors | `REAL_DEPTHS` (5,6), `REAL_RUNS` (40) | minutes | STATUS.md |
| `ROOMS=1` | `roomFit0..3.test.ts`, `rooms.ts` | Room-level fit: every room of generated floors fought once from a rested party; the attrition model's predictions | `ROOMS_DEPTHS`, `ROOMS_FLOORS`, `ROOMS_SEED0`, `ROOMS_POLICY`, `ROOMS_KIT`, `ROOMS_COMPANION`, `ROOMS_COMP_HP`, `ROOMS_COMP_AC`, `ROOMS_HERO_ATT`, `ROOMS_OUT`, `ROOMS_ALL` | minutes a shard | STATUS.md |
| `ROOM_TUNE=1` | `roomTune0..3.test.ts`, `roomTune.ts` | The tuner: searches each theme-and-floor pairing's room budget and boss scale until a room costs the target share of hit points; rows go into `src/rules/encounterTable.ts` | `ROOM_TUNE_MIN_DEPTH` (2), `_MAX_DEPTH` (20), `_SEED0`, `_POLISH=1`, `_OUT` | about 3 min on four shards | STATUS.md, "How it is tuned" |
| `ROOMS_CAL=1` | `roomsCalibrate.test.ts` | Fits the attrition model's `lossScale` to the real engine's clears of the fixed run | none | minutes | STATUS.md |
| `BALANCE_MODEL=1` | `model.test.ts` | The quick party model's per-floor table (solo or with an ally) | `BALANCE_N` (300), `BALANCE_ALLY` (gap or `none`) | seconds | STATUS.md, "quick party model" |
| `BALANCE_REPORT=1` | `report.test.ts` | Floors 1 to 3 for a resting, shopping player | `BALANCE_RUNS` (300), `BALANCE_ONLY` | minutes | STATUS.md |
| `BALANCE_COMPANIONS=1` | `companion.test.ts` | Each companion on floors 1 to 20 | `BALANCE_RUNS`, `BALANCE_ONLY` | slow | STATUS.md |
| `FIXED_RUN=1` | `fixedRun.test.ts` | The fixed run, floors 1 to N, one chunk a call | `FIXED_POLICY`, `_GEAR`, `_FLOORS`, `_SEED0`, `_KIT`, `_COMPANION`, `_BACKGROUND`, `BALANCE_RUNS` | per chunk | STATUS.md |
| `ABLATION=1` | `ablation.test.ts` | The expert hero with one behaviour switched off at a time, paired against the naive hero | `ABLATION_VARIANTS`, `_SEED0`, `_FLOORS`, `BALANCE_RUNS` | slow | STATUS.md |
| `SKILL_GAP=1` | `skillGap.test.ts` | Expert against naive hero on the same floors (thinking should pay) | `BALANCE_RUNS` | slow | STATUS.md |
| `TERRAIN=1`, `TERRAIN_OPP=1` | `terrainExp0..3.test.ts` | Terrain rule variants, paired naive and expert; the opportunity count | `TERRAIN_FLOORS`, `_VARIANTS`, `_KIT`, `_OUT` | slow | STATUS.md |
| `HAZFIT=1` | `hazardFit.test.ts` | Floor hazards on vs off, floors 11 to 19 | `HAZFIT_FLOORS`, `FIT_RUNS` (12), `FIT_SEED0`, `HAZFIT_OUT` | minutes | STATUS.md, "Floor hazards" |
| `SMITH_FIT=1` | `smith_fit.test.ts` | Scheduled gear against smith-bought gear | `SMITH_FLOORS`, `SMITH_RUNS` (12), `FIT_SMITH=1`, `SMITH_OUT` | minutes | STATUS.md |
| `AUDIT_OUT=<file>` | `src/gen/audit.report.test.ts` | Generator audit of every floor shape | n/a | minutes | n/a |

**Skills and real gold (27 December 2026).** `FIT_SKILLS=1` makes the hero's skills and purse count: searches and prices decide the gold, the gold buys the gear
(smith, Rod or Ring) and the one-use wares, and those are carried in. Every hero talks, visits cages and rolls its searches in the harness either way; `FIT_NO_TALK=1`
and `FIT_NO_CAGES=1` turn those off. Use it, not the free gear schedule, for any comparison between classes: `GRIND=1 FIT_SKILLS=1 GR_POL=expert FIT_CLASS=... GR_D=... GR_RUNS=16`.
First-try clears by the expert bot, mean of floors 1 to 19, 12 runs a floor (about 4 points of noise), with floors 5, 10, 11, 13, 16, 18 and 19 eased (`depthScale`,
`PACE.bossDamageAt`): Bound Blade 76, Fighter 71, Paladin 64, Cleric 62, Fiend Warlock 62, Wizard Knight 60, Ranger 47; all builds 63. Weakest floors, all builds: 19 (26),
10 (40), 16 (43), 11 (44), 13 (49). Weak cells: the Ranger on 10, 11, 13, 15, 16 and 19, the Fiend on 1, 10, 16 and 19, the Cleric and Paladin on 19.

Second pass the same day (Ranger, floor 19, the Fiend's first floor; 16 runs a floor): the late-boss ramp `LATE_BOSS.steps` was cut on floors 10 (12 to 8), 11 (12 to 8.5), 13 (15 to 12)
and 19 (11 to 7), and floor 19's `depthScale` from 1.08 to 0.76 (lighter escorts for its boss). Ranger 68 (was 47). All builds together: floors 11 and 13 about 57 and 64, floor 19 about 61
(was 26; Fighter and Bound Blade 87, Cleric and Paladin 31). Fiend on floor 1: 52 over 60 runs (was 25). Floor 10 measured 56 with the Fiend at 25 to 31; its other weak floor is 16.
Third pass (weak spots; 27 December 2026; 16 runs a floor, `FIT_SKILLS=1`): much of the gap was the bot. It now weighs a wand or staff against every beam of its own Eldritch Blast, drinks a
stronger potion before Healing Word, does not turn foes that will probably resist, and swings from inside a grapple. In the rules: Last Stand and the casters' rescue answer petrification (it had ended runs at full
health), and `LATE_BOSS.steps` floor 10 went 8 to 6 and floor 16 10.5 to 9. Means over floors 1 to 19: Fiend 78, Fighter 77, Ranger 76, Bound Blade 75, Cleric 71, Paladin 70, Wizard Knight 67; all 73.
Lowest cells (16 runs, about plus or minus 12): Cleric on 18, Paladin on 17, Ranger on 11 and 13, Fiend on 1, Wizard Knight on 15.

**Talk behind skill gates (31 December 2026).** Same quick check as the blessings below. Mean before / after: Warlock 88 / 91, Cleric 75 / 75, Ranger 88 / 88, Fighter 88 / 88, Paladin 79 / 84, Wizard Knight 80 / 80. Groups a
hero is offered a talk with, a floor (of about 8): 3.4 for everybody before; now Warlock 3.0, Paladin 0.7, Fighter 0.5, Cleric 0.4, Ranger 0.4 (0.3 of it beasts), Wizard Knight 0.1. (Measured before `BEASTLIKE` was added.)

**Blessings (28 December 2026).** Quick check only: floors 4, 8, 12, 15 and 18, 24 runs each (a class mean is about plus or minus 4, a single floor plus or minus 9), `FIT_SMITH=1 FIT_SKILLS=1`. Mean before / written rules
without blessings / with them: Fiend 81 / 72 / 88, Cleric 67 / 61 / 75, Ranger 83 / 62 / 88, Fighter 81 / 73 / 88, Paladin 73 / 68 / 79, Wizard Knight 74 / 73 / 80. The Cleric on 18 stays weak (12 before, 25 after).
`GR_STEPS` (JSON) tries other late-boss steps in `grind.test.ts`.

Other switches: `COMPOSE_OFF` (set dressing off for a comparison), `TACTIC_REPORT`, `SWEEP`, `SPELL_N`, `TEMP` (where shards write).

## Escapes, objectives and objects (3 December 2026)

Measured the day the features landed, the harness defaults except the fight counts, seeds 700 and up (20 fights a cell is about plus or minus 11 points: read these as
"no large effect", not as tuning targets).

**Escapes** (`ESCAPEFIT=1 ESC_N=20`; "off" is `ESCAPES.enabled = false`, same seeds; a cell is the share of fights the hero wins):

| Cell | Escapes off | Escapes on |
|---|---|---|
| vampire boss room, ruin 13 | 10% | 5% (2 escapes in 20) |
| ruin 15 (a green dragon floor: no vampire, so no escape; a control) | 30% | 30% |
| ordinary rooms, library 8 (141 fights) | 99% | 99% (0 escapes) |
| ordinary rooms, library 13 (137 fights) | 100% | 100% (33 escapes) |
| ordinary rooms, ruin 10 (140 fights) | 89% | 88% (8 escapes) |

`ESCAPECOUNT=1`: of 180 floors (12 seeds, floors 5 to 19) 158 have a lock, 96 a key carrier and 16 plan a key-holder escape; no vampire floor came up. About one floor in eleven
has an escaper.

**Anchors** (`OBJECTFIT=1 OBJ_N=20`; boss room only; objects off / anchors on, each without and with the boss's first creature bane):

| Boss | Floor | Off | Anchors on | Off, with bane | Anchors on, with bane | Bane |
|---|---|---|---|---|---|---|
| Mummy lord | necropolis 14 | 25% | 25% | 85% | 55% | Heroism |
| Mummy lord | necropolis 16 | 45% | 20% | 75% | 65% | Heroism |
| Lich | necropolis 17 | 25% | 20% | 85% | 40% | Speed |
| Lich | necropolis 18 | 60% | 60% | 85% | 85% | Speed |

The anchors cost the hero up to 45 points where the bane is in the pack (the lich 17 room), and little without it. This is one pass at 20 fights a cell; the objects
have not been re-tuned since. **Whole floors with objectives and objects** (`KITFLOORS=1 KF_RUNS=40 KF_MODES=natural KF_CHANCE=0.7`, expert hero + Blink Dog, seeds 4000 + depth, 3 December 2026, about 3 min a sweep; "all on" is the game as it stands, "off" is `KF_OBJ=off KF_OBJECTS=off`; one pass, noise about plus or minus 8):

| Floor | 3 | 6 | 9 | 12 | 15 | 18 |
|---|---|---|---|---|---|---|
| target | 72 | 68 | 64 | 59 | 55 | 51 |
| objectives and objects off | 78 | 65 | 70 | 58 | 55 | 55 |
| all on | 70 | 78 | 63 | 40 | 50 | 48 |

Only floor 12 stands out (19 under target with everything on, 18 under the "off" column; the clay golem floor, boss deaths 11 of 40): it is the one place the new features may need a retune, and it is a single pass.
Fight objectives (ritual, alarm) and the volatile and spawner objects have no dedicated harness: they run inside `KITFLOORS=1` (`KF_OBJ`, `KF_OBJCHANCE`, `KF_OBJECTS`, `KF_OBJSTATS`). The floor clears in docs/BOSS_KITS.md predate them.
