# Summons

Real summoning: an effect that puts creatures into the current fight. Used by items and by a monster feature today; written so a player spell can call it later.

Code: `src/rules/summon.ts` (templates, specs, caps, placement), `combat.ts` (`castSummon`, dismissal), `src/rules/monster.ts` + `src/data/summonAid.ts` (monster feature), `src/rules/character.ts` (`grantItemSummons`), `src/data/magicItems.ts` (the items). Tests: `src/rules/summon.test.ts`. Measurement: `src/balance/summons.test.ts` (opt-in, `SUMMONS=1`).

## Rules

- An action with the effect `summon:<specId>` spawns the creature(s) on free cells near the summoner (walkable, no hazard, no trap, reachable on foot within 6 steps; nearest first, then toward the foes).
- A summon acts on its summoner's initiative, straight after it (after the summoner's earlier summons). It plays without orders: a monster's summon with the monster AI, a player-side summon with the companion AI (stance "close"). It is a creature of the fight (`combat.creatures()`), flagged by the hidden pool `_summon` (its name is the summoner's id).
- At most **3** summoned creatures per side alive at once. An action that would summon with the side full cannot be used.
- At most **one summoning item** per fight per hero.
- A summon is gone, with no body, loot or experience, when: the fight ends; it drops to 0 hit points; its summoner's concentration breaks (concentration specs only); its summoner dies. Events: `summon` and `dismiss` (`reason`: `slain`, `concentration`, `summoner`, `fight`).
- Player-side summons do not keep a downed hero in the fight (they are not the companion).
- Fights are replayed on a reload (`resume.ts`); summons come out of the replay like everything else (deterministic placement and rolls).

## Spirit templates (one scaled creature per cast)

For casting level `L`, a caster with spell attack `A` and spell save DC `D`:

| | |
|---|---|
| Armor Class | template base + L |
| Hit points | base + per-level x (L - template base level), at least 10 |
| Attacks | Multiattack of `floor(L / 2)` (at least 1) |
| To hit / DC | `A` / `D` (the caster's own: proficiency + best of Int, Wis, Cha (at least +2); DC = 8 + A). An item uses a fixed caster profile: uncommon +6 / DC 14, rare +7 / 15, very rare +9 / 17 |
| Damage per hit | template die + L |
| Special | exactly one per template |

| Template (spell name for later) | Type | Base level | AC base | HP | Hit die | Special |
|---|---|---|---|---|---|---|
| Wild Spirit (Call Wild Spirit) | beast | 2 | 11 | 30 + 5/lvl | 1d8 piercing | Pack Tactics |
| Grave Spirit | undead | 3 | 11 | 30 + 10/lvl | 1d8 necrotic | a hit frightens until the end of its next turn |
| Glimmer Spirit | fey | 3 | 12 | 30 + 10/lvl | 1d6 force | Fey Step: bonus action teleport 30 ft (the ally AI uses it) |
| Cinder Spirit | fiend | 4 | 12 | 40 + 10/lvl | 1d8 fire | Cinder burst on death (Dex save DC D, `max(2,L)`d4 fire, radius 1) |
| Clockwork Spirit | construct | 4 | 13 | 40 + 15/lvl | 1d8 bludgeoning | resists bludgeoning, piercing, slashing |
| Air / Earth / Fire / Water Spirit (Call Elemental Spirit) | elemental | 4 | 11 | 50 + 10/lvl | 1d10 (lightning / bludgeoning / fire / cold) | element aura: foes next to it take `floor(L/2)`d4 at the end of its turn (Con save DC D, half) |

Names and text are original. A player spell needs only `planSummon(spec, depth, room, roll, casterProfile)` and an action with `effects: ['summon:<id>', 'concentration:10']`; `aidSpec(template, level, concentration)` builds an inline spec (`summon:aid:<template>:<level>:<0|1>[:<name>]`). No player spell entries were added (skipped to keep the change small).

## Depth cap

- Scaled specs: level = **min(item or feature level, 1 + floor(depth / 2), max 9)**. Floors 1-2: 1; 4-5: 3; 10: 6; 16+: 9. Below a template's own base level the formulas simply continue down.
- Monster-list specs (Bag of Tricks, Horn, Golden Lions, Ivory Goats): the challenge rating of each creature is capped at **max(1/2, floor(depth / 2))**; a creature over it is swapped for the strongest of its list that fits (the weakest when none does). The Bag's random beast is swapped inside its own table.

## Monster feature: Summon Aid

`MonsterDef.features.summonAid = { trigger: 'bloodied' | 'start', template, level, concentration, name? }`. `instantiateMonster` adds the action `summon_aid` (once a fight) and the AI (`ai.ts summonAidCommand`) uses it as its action when the trigger is met. One scaled spirit, held by the monster's concentration; it goes when the monster falls.

Test case, behind a switch: `SUMMON_AID.enabled` in `src/data/summonAid.ts` (off by default) gives `bugbear_stalker` (a Glimmer Spirit at level 4 "Fey Hound": AC 16, 40 hp, two force strikes) and `bugbear_warrior` (level 3) the feature. **Not added to `bossKits.ts`**: a later "Summoner" kit can set `features.summonAid` on its boss, or turn the switch on for `bugbear_stalker`.

## Items (all `wondrous`, no slot, work from the pack, no attunement)

| Item | Ids | Rarity | Use | Calls |
|---|---|---|---|---|
| Elemental Gem | `elemental_gem_air`, `_earth`, `_fire`, `_water` | uncommon | consumed | one elemental spirit, level 5 |
| Bag of Tricks | `bag_of_tricks_gray`, `_rust`, `_tan` | uncommon | once per floor | one random beast from the SRD d8 table of the colour |
| Figurine of Wondrous Power | `figurine_onyx_dog` (rare), `_silver_raven` (uncommon), `_ivory_goats` (rare), `_bronze_griffon` (rare), `_golden_lions` (rare), `_marble_elephant` (very rare) | see ids | once per floor | Onyx Dog: wild spirit L3; Silver Raven: wild L2; Bronze Griffon: wild L4; Marble Elephant: clockwork L6 (huge); Ivory Goats: three goats; Golden Lions: two big cats |
| Horn of Valhalla | `horn_of_valhalla_silver` (2, rare), `_brass` (3, rare), `_bronze` (4, very rare), `_iron` (5, legendary) | see ids | consumed | spirit warriors (berserker; warrior veteran for bronze and iron). Only three can stand: each spirit over the cap gives every warrior +10 temporary hit points |

"Once per floor" is a hero pool `summon:<item>` (refresh `floor`): a rest never refills it, taking the stairs does (`enterFloor`). A consumed item is used up after the fight it was used in (`syncFromCreature`). Rarity gates the depth as for every wonder (uncommon 4+, rare 9+, very rare 15+, legendary from a deep boss chest), so the Horn and the Elephant are deep only. The bot (`sim.ts summonUse`, inside `heroUpkeep`) uses a ready item in the first three rounds of a hard fight (a boss, elite or kit foe present, or three or more foes against the party): once-a-floor items before the used-up ones.

## Measurements

MEASUREMENTS

## Skipped

- Player spell entries (Call ... Spirit): template and API only.
- Conjure Animals / Conjure Woodland Beings / Conjure Elemental still work as before (area effects).
- No screenshot.
