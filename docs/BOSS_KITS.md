# Boss kits

HOUSE RULE (original). A floor's boss keeps its stat block and rolls ONE kit from a shared table, seeded from the floor seed (so it is the same on a
resume, a retry and in the balance harness). The kit is a few extra tricks. One consumable found on the same floor (its "bane") counters it.
Code: `src/rules/bossKits.ts` (data, helpers, `KIT_TUNING`), hooks in `src/rules/ai.ts` (`kitCast`), `src/rules/combat.ts` (`whenBloodied`,
`relentlessRage`, `sneakAlways`), `src/rules/encounters.ts` (`floorBossKit`), `src/gen/caches.ts` (bane placement), `src/game/barks.ts` (companion nudge),
`src/rules/sim.ts` (bot). Measurement: `src/balance/bossKits.test.ts`; unit tests `src/rules/bossKits.test.ts`.

A boss with no eligible kit (golems, dragons, the lair) has none. Only floors 3 and deeper roll kits, and an eligible boss rolls one on 40% of floors (`KIT_TUNING.chance`): at 100% the whole-floor first-try clear rate fell by about half (floor 6: 30% to 15% in `balance.test.ts`), so the loose bound there was lowered from 0.2 to 0.15. Raise the chance after the floors are re-tuned for kits. Kitted bosses have at least `12 x floor + 36` hit points and a flat damage bonus on low floors
(`KIT_TUNING.hpFloor`, `dmgBonus`): a floor 3 boss of 22 hit points died before any trick mattered.

## The kits

| Kit | What the boss gets | When | Bane (any one; the first is strongest) |
|---|---|---|---|
| Berserker | Rage: resists bludgeoning, piercing and slashing, extra damage. Frenzy (bonus attack). Relentless Rage (drops to 1 HP once, Con save). | Turn one | Potion of Stoneskin, Potion of Invulnerability |
| Assassin | Sneak Attack every turn (no advantage needed, but disadvantage stops it) and Uncanny Dodge. | Turn one | Potion of Blur, Mirror Image, Greater Invisibility |
| Grappler | Seize: bonus-action grapple (Strength save) that also restrains, so the held hero is hit with advantage. | Turn one | Potion of Freedom of Movement, Oil of Slipperiness, Potion of Giant Strength (hill) |
| Pack alpha | Pack Tactics, and a Chilling Howl (Wisdom save or frightened) that recharges on 5-6. | Bloodied | Potion of Heroism (now also stops fear) |
| Warlord | Action Surge, Second Wind and Indomitable. | Bloodied | Potion of Speed |
| Dark priest | Hold Person (paralyzes a humanoid), recharges on 5-6. | First turn, then recharge | Potion of Freedom of Movement, Oil of Slipperiness |
| Spirit guardian | Spirit Guardians (6d8 radiant ring, concentration). | Turn one | Potion of Resistance (Radiant) |
| Hexer | Bane on the party (-1d4 to attacks and saves), then two Curse Bolts (Guiding Bolt). | Turn one | Potion of Bless, Potion of Heroism |

Eligibility (boss id, weight) is in `BOSS_KITS[].eligible`. Example: an ogre can roll Berserker or Grappler; a goblin boss any of six.

## Banes on the floor

`placeCaches` (`src/gen/caches.ts`) turns one searchable cache into the bane cache: never in the boss room or the entrance, the one farthest from the boss
room, plain to see (DC 8), never rigged. The bane item (one of the kit's, rolled from the seed) is always found, with a note: "A note is tied to it: <hint>".
Stored as `CachePlacement.bane`, so it is deterministic per seed and needs no save change. The balance floor sim carries the item into the boss fight.

## Companion nudge

When the fight opens (and again when the kit's trick comes in at Bloodied) the companion says "Drink the <item>! <what it does>." through the bark system
(`bossBane`, `bossDanger`; both "core" kinds, so they respect Chatter off and Fewer). With no bane in the pack it names the danger at the start. A companion that only makes sounds
(the Blink Dog and Pseudodragon) shows its sound and the log names the item. Nothing is said when the bane is already working.

## Bot

`heroUpkeep` (`src/rules/sim.ts`) drinks the kit's bane first in the boss fight's first two rounds (a bonus action, once), before any other timed potion. The
threat-potion logic (Freedom, Warding, Dust) still runs first and its potions are never double-drunk (`_used_` guard).

## Measurements

Boss room only, from a fresh, rested standard bot hero (kit `a`, gear schedule) with a Blink Dog, same seeds in every column, 40 fights per cell
(about plus or minus 8 points of noise). "No kit" is the old boss. "With bane" has the first bane in the pack. Run: `BOSSKITS=1 BOSSKIT_N=40 npx vitest run src/balance/bossKits.test.ts`
(about 2 minutes; `BOSSKIT_ONLY=hexer,warlord`, `BOSSKIT_OUT=file.jsonl`). One tuning pass of several tries: boss hit points, flat damage on low floors, DCs, Spirit Guardians' slot.

| Kit | Floor | Boss fights | No kit | Kit, no bane | Kit, with bane | Bane gain |
|---|---|---|---|---|---|---|
| berserker | depths 5 | 40 | 100% | 100% | 100% | 0 pts |
| berserker | peaks 7 | 40 | 100% | 28% | 75% | 48 pts |
| berserker | hold 6 | 40 | 95% | 20% | 83% | 63 pts |
| assassin | hold 6 | 40 | 95% | 30% | 85% | 55 pts |
| assassin | depths 8 | 40 | 95% | 78% | 98% | 20 pts |
| assassin | warrens 3 | 40 | 100% | 30% | 78% | 48 pts |
| grappler | depths 4 | 40 | 100% | 85% | 100% | 15 pts |
| grappler | sewers 6 | 40 | 93% | 48% | 83% | 35 pts |
| grappler | fungal 6 | 40 | 78% | 20% | 95% | 75 pts |
| packalpha | warrens 3 | 40 | 100% | 20% | 83% | 63 pts |
| packalpha | crypt 3 | 40 | 100% | 70% | 88% | 18 pts |
| packalpha | forest 7 | 40 | 98% | 55% | 78% | 22 pts |
| warlord | hold 6 | 40 | 95% | 18% | 88% | 70 pts |
| warlord | hold 7 | 40 | 98% | 70% | 95% | 25 pts |
| warlord | hold 9 | 40 | 100% | 83% | 95% | 13 pts |
| darkpriest | warrens 3 | 40 | 100% | 48% | 83% | 35 pts |
| darkpriest | crypt 5 | 40 | 100% | 73% | 98% | 25 pts |
| darkpriest | hold 8 | 40 | 80% | 8% | 63% | 55 pts |
| spiritguard | crypt 3 | 40 | 100% | 65% | 70% | 5 pts |
| spiritguard | crypt 5 | 40 | 100% | 78% | 75% | -3 pts |
| spiritguard | marsh 5 | 40 | 90% | 65% | 85% | 20 pts |
| hexer | forest 4 | 40 | 73% | 45% | 60% | 15 pts |
| hexer | marsh 8 | 40 | 95% | 93% | 100% | 7 pts |
| hexer | library 8 | 40 | 95% | 88% | 93% | 5 pts |

| Kit | Mean no kit | Mean no bane | Mean with bane | Mean gain |
|---|---|---|---|---|
| berserker | 98% | 49% | 86% | 37 pts |
| assassin | 97% | 46% | 87% | 41 pts |
| grappler | 90% | 51% | 93% | 42 pts |
| packalpha | 99% | 48% | 83% | 34 pts |
| warlord | 98% | 57% | 93% | 36 pts |
| darkpriest | 93% | 43% | 81% | 38 pts |
| spiritguard | 97% | 69% | 77% | 7 pts |
| hexer | 88% | 75% | 84% | 9 pts |

Target: kit without bane roughly 40-60%, bane at least +25 points. Read honestly:

- Met on average: Berserker, Assassin, Grappler, Pack alpha, Warlord, Dark priest (no-bane 43-57%, gain 34-42 points).
- Missed: Spirit guardian (no bane 69%, gain only 7 points) and Hexer (no bane 75%, gain 9 points). The ring and the -1d4 curse are mild next to the boss's own attacks,
  and the bane halves only the ring or cancels only the curse. They stay in the table as small pressure kits with a low weight; they need a stronger trick
  (Hexer: a second curse the bless cancels; Spirit guardian: a bigger ring) before they meet the target.
- By floor the spread is wide: the same kit is lethal on one floor and harmless on another (Berserker on the floor 5 ogre: 100% either way; Warlord floor 9: 83% / 95%).
  Floors 3-5 bosses and the 100 percent cells show where a kit still adds too little. Only floors measured are claimed.
- The Dark priest and Grappler banes were re-measured with the Potion of Freedom of Movement (the first bane in their list).

## TODO

- Assassin bane: Dust of Appearance reveals the unseen but does not stop a sneak attack; kept Blur / Mirror Image / Greater Invisibility.
- Kits that need new mechanics: Stunning Strike (monk), Reckless Attack (barbarian: `MonsterDef.features` now exists), Menacing Attack and Commander's Strike
  (battle master: `features.superiority`), a Warding Draught kit for the undead.
- Re-tune the floors (THEME_TUNING) with kits on, then raise `KIT_TUNING.chance` toward 1.
- Retune Spirit guardian and Hexer; more floors per kit; nudge text for more languages of companion.
