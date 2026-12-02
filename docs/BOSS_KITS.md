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
| Spirit guardian | Spirit Guardians (SRD ring, radiant, concentration) cast at a much higher slot (`castLevel`), so the ring is a real threat. | Turn one | Potion of Resistance (Radiant) |
| Hexer | Fear (SRD: Wisdom save or frightened, wide burst, recharge 5-6), then Bane on the party and two Curse Bolts. | Turn one | Potion of Heroism (immune to fear), Potion of Protection from Evil and Good (fiend, fey, undead bosses only), Potion of Bless (cancels Bane only) |
| Monk master | Stunning Strike (3 a fight, Constitution save or stunned), Flurry of Blows (bonus attack), Deflect Missiles, Light Feet. | Turn one | Potion of Blur, Mirror Image, Heroism |
| Reckless brute | Reckless Attack (advantage to hit while at half hit points or more, and advantage against it), Relentless, extra weapon damage. | Turn one | Potion of Blur (cancels the advantage), Potion of Stoneskin |
| Duelist | Cutting Words (reaction, 4 a fight: spoils an attack roll), Menacing Attack (Wisdom save or frightened), Commander's Strike. | Turn one | Potion of Speed, Potion of Heroism |
| Warded foe | Dread Presence (once: Wisdom save or frightened) and Charm (Wisdom save or charmed, recharge 5-6). | Turn one | Potion of Protection from Evil and Good (fiend, fey, undead bosses only), Potion of Heroism (fear only) |

Eligibility (boss id, weight) is in `BOSS_KITS[].eligible`. Warded foe is only for undead, fiend and fey bosses; Hexer favours hags, the rakshasa and the oni; the martial kits (Monk, Brute, Duelist) take gladiators, captains, giants and goblin chiefs.
`banesFor(kit, bossId)` drops Protection from Evil and Good for a boss of another type (a human, a giant): a bane is never a potion that does nothing. Example: an ogre can roll Berserker or Grappler; a goblin boss any of six.

## Banes on the floor

`placeCaches` (`src/gen/caches.ts`) turns one searchable cache into the bane cache: never in the boss room or the entrance, the one farthest from the boss
room, plain to see (DC 8), never rigged. The bane item (one of the kit's, rolled from the seed) is always found, with a note: "A note is tied to it: <hint>".
Stored as `CachePlacement.bane`, so it is deterministic per seed and needs no save change. The balance floor sim carries the item into the boss fight.

## Companion nudge

When the fight opens (and again when the kit's trick comes in at Bloodied) the companion says "Drink the <item>! <what it does>." through the bark system
(`bossBane`, `bossDanger`; both "core" kinds, so they respect Chatter off and Fewer). With no bane in the pack it names the danger at the start. Nothing is said when the bane is already working.
A companion that cannot talk (the Blink Dog, the Pseudodragon) shows a short narrated line in italics in its own bubble instead of "!":
"*Riddle nudges your Potion of Speed.*" and "*Riddle growls. It stops the howl...*" (the danger line). A line in stars that contains spaces is drawn in italics
without the stars (`src/render/floatText.ts`). Chosen over the hero speaking because the bubble stays on the animal the hint comes from; the line stays under 60 characters.

## Bot

`heroUpkeep` (`src/rules/sim.ts`) drinks the kit's bane first in the boss fight's first two rounds (a bonus action, once), before any other timed potion. The
threat-potion logic (Freedom, Warding, Dust) still runs first and its potions are never double-drunk (`_used_` guard).

## Tuning knobs

Spells and abilities a boss casts may be set to any strength per kit (`KIT_TUNING`): `kitDc[kit]` and `kitDcPerDepth[kit]` (extra save DC, flat and per floor of depth),
`castLevel[kit]` (extra slot levels for the kit's damaging spells; Spirit Guardians has no upcast rule of its own, so each level adds one die), `kitHp[kit]`, `dmgBonus`.
The measurement test reads `BOSSKIT_KITDC`, `BOSSKIT_CASTLEVEL`, `BOSSKIT_KITHP` (JSON) and `BOSSKIT_BANE` (index into the kit's bane list).

## Measurements

Boss room only, from a fresh, rested standard bot hero (kit `a`, gear schedule) with a Blink Dog, same seeds in every column, 40 fights per cell
(about plus or minus 8 points of noise). "No kit" is the old boss. "With bane" has the first bane in the pack. Run: `BOSSKITS=1 BOSSKIT_N=40 npx vitest run src/balance/bossKits.test.ts`
(about 2 minutes per three kits; `BOSSKIT_ONLY=hexer,warlord`, `BOSSKIT_OUT=file.jsonl`). One tuning pass per kit. The first eight kits were measured in the earlier pass.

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
| spiritguard | crypt 3 | 40 | 100% | 38% | 57% | 20 pts |
| spiritguard | crypt 5 | 40 | 100% | 75% | 75% | 0 pts |
| spiritguard | marsh 5 | 40 | 90% | 48% | 60% | 12 pts |
| hexer | forest 4 | 40 | 72% | 22% | 90% | 68 pts |
| hexer | marsh 8 | 40 | 95% | 95% | 100% | 5 pts |
| hexer | library 8 | 40 | 95% | 90% | 95% | 5 pts |
| monk | hold 6 | 40 | 95% | 10% | 78% | 68 pts |
| monk | hold 9 | 40 | 100% | 82% | 95% | 12 pts |
| monk | warrens 3 | 40 | 100% | 25% | 85% | 60 pts |
| brute | depths 4 | 40 | 100% | 98% | 95% | -3 pts |
| brute | depths 6 | 40 | 100% | 90% | 100% | 10 pts |
| brute | peaks 7 | 40 | 95% | 12% | 55% | 43 pts |
| duelist | hold 6 | 40 | 95% | 50% | 92% | 43 pts |
| duelist | hold 9 | 40 | 100% | 90% | 95% | 5 pts |
| duelist | warrens 3 | 40 | 100% | 48% | 92% | 45 pts |
| warded | crypt 5 | 40 | 100% | 100% | 100% | 0 pts |
| warded | crypt 7 | 40 | 92% | 72% | 90% | 18 pts |
| warded | hold 8 | 40 | 80% | 20% | 50% | 30 pts |

| Kit | Mean no kit | Mean no bane | Mean with bane | Mean gain |
|---|---|---|---|---|
| berserker | 98% | 49% | 86% | 37 pts |
| assassin | 97% | 46% | 87% | 41 pts |
| grappler | 90% | 51% | 93% | 42 pts |
| packalpha | 99% | 48% | 83% | 34 pts |
| warlord | 98% | 57% | 93% | 36 pts |
| darkpriest | 93% | 43% | 81% | 38 pts |
| spiritguard | 97% | 53% | 64% | 11 pts |
| hexer | 88% | 69% | 95% | 26 pts |
| monk | 98% | 39% | 86% | 47 pts |
| brute | 98% | 67% | 83% | 17 pts |
| duelist | 98% | 62% | 93% | 31 pts |
| warded | 91% | 64% | 80% | 16 pts |

Target: kit without bane roughly 40-60%, bane at least +25 points. Read honestly:

- Met on average: Berserker, Assassin, Grappler, Pack alpha, Warlord, Dark priest (no-bane 43-57%, gain 34-42 points).
- Met: Berserker, Assassin, Grappler, Pack alpha, Warlord, Dark priest (earlier pass), Monk master (no bane 39%, gain 47) and Duelist (no bane 62%, gain 31).
- Redone and still short, by design of the owner's direction (a bigger ring, Fear, stronger DCs; nothing fancier):
  - Spirit guardian: ring at +5 slot levels, DC +2 and +0.2 a depth. No bane 53% (in target), but gain only 11 points: a Potion of Resistance halves the ring, and the ring is only part of the fight.
    Higher `castLevel` (7) pushed no-bane to 34% and the gain stayed 12, so it was backed off. Protection from Evil and Good does not stop a ring, so it is not a bane here.
  - Hexer: Fear plus Bane. Gain 26 (met on average) but no bane 69% (target 40-60%): lethal on the forest floor 4 hag (22%, heroism lifts it to 90%) and harmless on the deep floors 8 (95%, 90%).
    The deep bosses' Fear rarely lands on a level 8 hero's saves even at +3; a bigger DC would make forest 4 hopeless, so a per-boss DC is the next step.
  - Reckless brute: no bane 67%, gain 17. Mean hides a split: ogre floors 4 and 6 stay 90-98% even with +damage and 2.4x hit points, the floor 7 werebear/giant is 12% (bane 55%). Misses.
  - Warded foe: no bane 64%, gain 16: crypt 5 is 100% (the spawn never lands Dread Presence or Charm on that hero), hold 8 (oni) is 20% (Protection lifts it to 50%). Misses; needs a per-boss tune.
- By floor the spread is wide: the same kit is lethal on one floor and harmless on another (Berserker on the floor 5 ogre: 100% either way; Warlord floor 9: 83% / 95%).
  Floors 3-5 bosses and the 100 percent cells show where a kit still adds too little. Only floors measured are claimed.
- The Dark priest and Grappler banes were re-measured with the Potion of Freedom of Movement (the first bane in their list).

## TODO

- Assassin bane: Dust of Appearance reveals the unseen but does not stop a sneak attack; kept Blur / Mirror Image / Greater Invisibility.
- Re-tune the floors (THEME_TUNING) with kits on, then raise `KIT_TUNING.chance` toward 1.
- Retune Spirit guardian, Hexer, Reckless brute and Warded foe per boss (`kitDc`, `castLevel`, `kitHp` are per kit, not per boss); more floors per kit; nudge text for more languages of companion.
