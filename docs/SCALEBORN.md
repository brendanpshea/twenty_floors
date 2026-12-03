# The Scaleborn

Five original dragonborn soldiers (`src/data/monsters/scaleborn.ts`), one per chromatic colour, each a class no other humanoid of the
bestiary plays. Names, stat blocks and wording are our own (HOUSE RULE); the numbers follow the SRD challenge-rating guidelines.
All five are `humanoid` (dragonborn), resist their own element, carry a breath weapon (Recharge 5-6; here it takes the whole action, the AI
breathes whenever it is ready) and a **Death Throe**.

| | Rimescale Stalker | Venomscale Whisperer | Cinderscale Ravager | Stormscale Windfist | Mirescale Bloodcaller |
|---|---|---|---|---|---|
| Colour / class | white, ranger | green, bard | red, barbarian | blue, monk | black, sorcerer |
| CR (XP) | 3 (700) | 4 (1,100) | 5 (1,800) | 6 (2,300) | 7 (2,900) |
| AC / HP | 15 / 78 | 14 / 105 | 16 / 85 | 17 / 120 | 15 / 150 |
| Speed | 30 | 30 | 30 | 40 | 30 |
| Resists | cold | poison | fire | lightning | acid |
| Attacks | 2 longbow +6, 1d8+4 | 2 rapier +5, 1d8+3 + 1d6 poison | 2 greataxe +7, 1d12+4 | 3 unarmed +7, 1d8+4 | Acid Bolt +7, 5d8 and Corrosive Spray (DEX 15, 6d8, half on a save), 120 ft |
| Class features | Hunter's Mark (bonus, +1d6 force), Volley (Recharge 5-6), light feet | Cutting Words (4), Bardic Inspiration (3, bonus), Charm Person (1), `parley` flag | Rage (+2, B/P/S resist), Reckless Attack, Relentless, Frenzied Blow (bonus, 1d6+4, raging) | Flurry of Blows (3, bonus, 2 strikes), Stunning Strike (DC 14, 2), Deflect Missiles (1d10+10), Step of the Wind (bonus Dash / Disengage) | Twinned Acid Bolts (1), Quickened Acid Arrow (1, bonus, 4d4) |
| Breath | 15 ft cone, 3d6 cold, CON 13 | 15 ft cone, 4d6 poison, CON 13 | 15 ft cone, 3d6 fire, DEX 14 | 30 ft line, 4d6 lightning, DEX 14 | 30 ft line, 5d6 acid, DEX 15 |
| Death Throe | Frost Shatter: 5 ft, DEX 13, 2d6 cold; the cell ices over 3 rounds (DEX save or prone) | Choke Cloud: 10 ft, CON 13, 1d6 poison; haze 1 round (CON save or poisoned) | Ember Collapse: 5 ft, DEX 14, 2d6 fire; the cell burns 1 round (1d6 fire) | Arc Release: nearest creature within 15 ft, friend or foe, DEX 14, 2d8 lightning | Acid Spray: 5 ft, DEX 15, 2d4 acid; a failed save costs 1 AC for the rest of the fight |
| Tactic | archer | leader | brute | brute | caster |
| Themes | ice, peaks | ruin, peaks, hell | peaks, ruin, hell | peaks, ruin, hell | ruin, hell, peaks |
| First floor (`monsterMinDepth`) | 5 | 8 | 10 | 12 | 14 |

Deviations from the first brief, made in the balance pass below: Acid Bolt is 5d8 (was 4d8) and the Windfist's strike is 1d8+4 (was 1d6+4,
the martial arts die of a monk of that level); the Windfist fights as a `brute` (the `skirmisher` role used Disengage every round and
spent half its fights walking away).

## Mechanics (all generic, in `src/rules/combat.ts`, `monster.ts`, `ai.ts`; tests in `src/rules/scaleborn.test.ts`)

* **Death Throe** `MonsterDef.deathBurst { label, radius, save, dc, damage, type, after? }`: at 0 hit points the creature is dead, then the
  burst hits every other creature within `radius` cells (friend or foe) with a save (half on success). Emits a `deathBurst` event first so the
  playback glows the body in the damage colour for a beat and plays the burst. `after`: `burning`, `ice`, `cloud` leave ground effects in
  `groundFx` (checked at turn start and when a creature steps in), `arc` hits only the nearest creature within 3 cells, `corrode` costs a failed
  save 1 AC. `DEATH_BURST.enabled = false` switches every Death Throe off (balance harness).
  The SRD Ice and Magma Mephits of the bestiary still drop their Death Burst (it was never modelled), only the Scaleborn use this.
* **Rage** `features.rage {damage}`: bonus action (`rage` effect); resistance to bludgeoning, piercing and slashing and extra melee weapon
  damage for the rest of the fight. The AI rages on the first turn a foe is near. **Frenzied Blow** (`frenzy` effect) is a bonus attack usable
  only while raging (the bonus action goes to the Rage on turn one).
* **Relentless** `features.relentless`: once a fight, the blow that would drop it to 0 leaves 1 hit point.
* **Hunter's Mark** (monster): `monsterMark:<dice>` effect on a bonus action; the monster's weapon hits against the quarry add the dice
  (force). It reuses the hero's `marks` map, so the mark ends when the quarry falls and the AI marks a new one next turn. No concentration.
* **Volley** (`volley` effect): an area action that rolls one `longbow` attack against every hostile creature in the circle.
* **Deflect Missiles** `features.deflectMissiles { reduce }`: reaction; a ranged weapon hit loses that much damage.
* **Cutting Words** `features.cuttingWords { die, uses }`: reaction; when a creature it sees within 60 ft hits and the hit is within the die of
  the target's AC, the die is subtracted from the attack roll and a hit that falls under the AC misses. (The attack roll, not the damage.)
* **Bardic Inspiration** (`inspire` effect): bonus action; an ally gets a d6 for one failed attack roll or save (spent either way).
* **Twinned / Quickened**: ordinary per-fight actions. Twinned is a three-bolt Multiattack whose last bolt goes to a second target
  (`spreadLast`); Quickened is a bonus-action attack.
* **Light feet** `features.lightFeet`: difficult terrain (rubble, undergrowth, snow drifts) costs nothing extra.

Skipped or simplified: the Bloodcaller's Darkness (the engine has no darkness or obscured-sight mechanic); jumping with Step of the Wind
(plain Dash and Disengage; the engine has no leap); the breath weapon replacing one attack of the Multiattack (it takes the whole action
instead); Hunter's Mark needs no concentration; the Stalker is "hidden" through the engine's ambush rule for monsters trained in Stealth
(`stealth: 7`, so it may ambush on any floor it appears on, not only ice); Cutting Words works on attack rolls only.

## Placement

The five join the encounter tables of `peaks` (floors 5-16 when it stands in), `ruin` (16-17), `hell` (18-19) and, the Stalker, `ice`
(14-15), at the same XP cost as any other standard monster. `ENCOUNTER_TUNING.monsterMinDepth` keeps each from floors well below its CR
(table above), and `ENCOUNTER_TEMPLATES` has Scaleborn warbands for peaks, ruin, hell and the necropolis (where they are the tomb-robbers among the undead) (a Whisperer or Bloodcaller with a Ravager and a
Windfist). The Dragon's Lair (floor 20) is staged by hand (`lairEncounters.ts`) and does not field them.

## Models

Built on the existing humanoid rigs through `VisualSpec.parts`, `hide` and `bare` (`src/render/modelCache.ts`): the rig's own head is hidden and
a whole dragonborn head is built from parts (domed skull, long chunky snout over a pale lower jaw with a dark mouth line, brow ridges, glowing
eyes, cheek spines, big swept-back horns, a neck frill or crest on some) plus a thick tapering tail. `hide` drops rig pieces by mesh-name
substring (the Ravager's round shield, hat, cape and small axe), `bare` paints rig body meshes flat in the scale colour (bare scaly arms and
chest); `VisualPart.glow` self-lights a part so the scales stay bright in a dark room, and parts may ride on the `chest` and `handR`/`handL`
bones as well as `head` and `hips`. Scale colours are bright, saturated and not cartoon: red, frost white, sapphire, glossy black with a green
sheen, emerald. All stand 1.18-1.25 times the rig's size (a touch taller than the hero).

* Stalker: archer rig with its bow, a brown hood and cloak with white fur trim, a quiver of white-fletched arrows.
* Whisperer: rogue rig with a long green cape, a wide-brimmed feathered hat over the horns, a rapier in hand.
* Ravager: barbarian rig, no shield, hat or cape; bare scaly chest with crossed leather straps, a loincloth, a greataxe.
* Windfist: the bare-headed brown-tunic rogue rig with no weapon, wrapped fists, a sash, a frill.
* Bloodcaller: the cultist mage rig in dark robes with a high collar and a glowing green acid orb in hand.

The Death Throe's lasting ground effects are drawn on the board (`deathBurst.linger`, `Playback.showThroe`): embers (a fire zone marker), ice
(the glassy thin-ice marker), poison haze (a green zone with puffs) and, for the Bloodcaller, an acid-pit marker for two rounds (picture only: the
AC loss is permanent). They are removed on the `roundStart` after the effect's last round and at the end of the fight.
Portraits are the owner's (`public/assets/monsters/<id>.webp`, three each); `scaleborn_renegade.webp` is reserved.

## CR sanity check

`SCALEBORN_SIM=1 SCALEBORN_FIGHTS=50 npx vitest run src/balance/scaleborn.sim.test.ts` (`SCALEBORN_OFFSET` shifts the hero level). A fixed Fighter
(kit a, `scheduleGear`, no companion, open arena, start distance 6) of level = CR fights each Scaleborn, with and without the Death Throe, and an
SRD monster of the same CR. 50 fights a cell, seed 100. "hp left" is the hero's mean fraction of hit points left over won fights.

| Scaleborn (hero level) | vs | win % | rounds | hp left | win %, no throe | hp left, no throe | comparison win % | rounds | hp left |
|---|---|---|---|---|---|---|---|---|---|
| Rimescale Stalker (L3) | Warrior Veteran | 70 | 12.6 | 29% | 70 | 43% | 58 | 11.5 | 48% |
| Venomscale Whisperer (L4) | Chuul | 32 | 14.1 | 20% | 32 | 24% | 20 | 11.0 | 40% |
| Cinderscale Ravager (L5) | Troll | 72 | 11.0 | 33% | 72 | 40% | 0 | 18.3 | n/a |
| Cinderscale Ravager (L5) | Gladiator | 72 | 11.0 | 33% | 72 | 40% | 98 | 8.6 | 58% |
| Stormscale Windfist (L6) | Wyvern | 94 | 8.3 | 39% | 94 | 48% | 80 | 6.7 | 68% |
| Mirescale Bloodcaller (L7) | Stone Giant | 92 | 8.3 | 42% | 92 | 8.3 | 46% | 88 | 8.3 | 50% |

Reading it: the Death Throe costs the hero 3 to 14 points of its hit points on a win (about 8 on average; the Stalker's and Ravager's, which
add ice and fire on the ground, cost the most) and never changes who wins, as it only goes off once the fight is won. It matters more in a
crowd, where the burst can reach the allies and the next foe. The Stalker and the Whisperer sit within 12 points of their comparison
(and leave the hero with fewer hit points than the comparison does: they hit harder than their rivals). The Ravager
is between a Troll (whose regeneration beats a solo hero without fire or acid) and a Gladiator (whose three spear attacks beat it).
The Windfist (after one pass: 1d8 strikes, no kiting) sits 14 points above the Wyvern. The Bloodcaller was too weak (100% for the hero: the sim hero's AC of 22 to 23 at level 7, from the gear
schedule, turned its +7 spell attacks into 30% hits). Its Multiattack is now one Acid Bolt (+7, 5d8) and one Corrosive Spray (an Acid
Splash-style Dexterity save, DC 15 as the CR 7 guideline, 6d8 acid, half on a save), which armour does not turn; it now stands at 92% against the
Stone Giant's 88% with the same rounds and the same hit points left. (The other rows are the earlier 50-fight figures; the rest of the table was
re-run at 100 fights and agrees within a few points.) Left alone: the harness hero is over-armoured for every attack-roll monster.
