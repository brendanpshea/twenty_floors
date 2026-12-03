# Summon spells and Power Words

Player spells and monster actions built on the spirit templates of `docs/SUMMONS.md`, plus the high-level finishers Power Word Kill, Stun and Heal. Code: `src/rules/summon.ts` (templates, `castSpec`), `src/data/spells.ts` (the spells), `src/rules/combat.ts` (`castSummon`, `castPowerWordKill/Stun/Heal`), `src/rules/castPolicy.ts` (bot and monster choices), `src/rules/monsterSpells.ts` (monster actions). Tests: `src/rules/summonSpells.test.ts`. Measurement: `src/balance/summonSpells.test.ts` (opt-in, `SUMMON_SPELLS=1`).

## How a summon spell works

- A spell has the effect `summon:cast:<template>:<level>` (and `concentration:10`). The spirit is built at the level of the SLOT: `Call Wild Spirit` is level 2 and a 3rd-level slot (used when no 2nd-level slot is left, the engine's upcast rule) makes a level 3 spirit (`upcast: { summon: 1 }` in `upcastAction`).
- Same numbers as the items: AC base + L, hit points (base + per level) x 0.7, `floor(L / 2)` attacks, damage die + L, the caster's own spell attack and save DC, one special. Not capped by the floor depth (items are: a slot is its own cap).
- Concentration, caps (three per side), "vanishes with the fight / when it falls / when concentration breaks / when the caster falls" are the engine's existing rules. Cast with `Call Elemental Spirit` the element (air, earth, fire, water) is drawn by the fight's dice.
- Names, texts and spirits are original. The SRD has its own "Summon" spells; these cover the same families at the same levels and lists with different names (an SRD name is never used).

## New templates

| Template | Type | Base level | AC base | HP | Hit | Special |
|---|---|---|---|---|---|---|
| Celestial Spirit | celestial | 5 | 11 | 40 + 10/lvl | 1d8 radiant | Healing Light: bonus action, 3 times a fight, touch heal 1d8 + L (the ally AI heals the hero below 60%) |
| Drake Spirit | dragon | 5 | 12 | 50 + 10/lvl | 1d8 piercing | Fire Breath: cone, recharge 5-6, `max(2,L)`d6 fire, Dex save for half; immune to fire |
| Thicket Spirit | plant | 3 | 11 | 40 + 10/lvl | 1d8 bludgeoning | a hit holds the target Restrained until the end of its next turn |
| Aberrant Spirit | aberration | 4 | 11 | 40 + 10/lvl | 1d8 slashing | each hit adds `floor(L/2)`d6 psychic |
| Shadow Spirit | undead | 3 | 12 | 30 + 10/lvl | 1d8 necrotic | Dark Step: bonus action teleport 30 ft (the ally AI uses it); resists necrotic |

The earlier templates stay as they are: Wild (beast 2), Grave (undead 3), Glimmer (fey 3), Cinder (fiend 4), Clockwork (construct 4), the four Elemental spirits (4). Cinder is the fiend: a second fiend flavour was skipped (the one special per template leaves no cheap different one).

## Spells

All: 1 action, concentration (10 rounds), upcast by slot level. Cast as spirits for `L` = slot level.

| Spell | Level | Lists (2024 shape) | Template |
|---|---|---|---|
| Call Wild Spirit | 2 | druid, ranger | Wild (beast) |
| Call Glimmer Spirit | 3 | druid, ranger, warlock, wizard | Glimmer (fey) |
| Call Grave Spirit | 3 | warlock, wizard | Grave (undead) |
| Call Shadow Spirit | 3 | warlock, wizard (original) | Shadow |
| Call Thicket Spirit | 3 | druid, ranger (original) | Thicket (plant) |
| Call Elemental Spirit | 4 | druid, ranger, wizard | Air / Earth / Fire / Water |
| Call Aberrant Spirit | 4 | warlock, wizard | Aberrant |
| Call Clockwork Spirit | 4 | wizard | Clockwork (construct) |
| Call Celestial Spirit | 5 | cleric, paladin | Celestial |
| Call Drake Spirit | 5 | wizard | Drake (dragon) |
| Call Cinder Spirit | 6 | warlock, wizard | Cinder (fiend) |

The spell lists are data (`SpellDef.lists`, now also `sorcerer`, `warlock`, `bard`, `paladin`, `ranger`). The game has three playable classes (Fighter with the Wizard Knight subclass, Paladin, Ranger); Cleric, Druid, Wizard spells come in through Magic Initiate (levels 0-1) and the companions, so the class lists matter for the heroes that follow the half-caster slot table (`HALF_CASTER_SLOTS`, `THIRD_CASTER_SLOTS`):

| Hero | Gets | At class level (slot) |
|---|---|---|
| Ranger | Call Wild Spirit | 5 (2nd-level slot) |
| Ranger | Call Glimmer Spirit, Call Thicket Spirit | 9 (3rd) |
| Ranger | Call Elemental Spirit | 13 (4th) |
| Paladin | Call Celestial Spirit (on the bar) | 17 (5th) |
| Wizard Knight | Glimmer, Grave, Shadow | 13 (3rd) |
| Wizard Knight | Elemental, Aberrant, Clockwork | 19 (4th) |

Rangers and paladins can also prepare them before a fight (`prep`: the Prepared Hunter / Vigil houserule: cast out of combat, the spirit appears as the fight starts at no action cost). Spells of 6th level and up (Drake, Cinder) and the lists of warlock / sorcerer / bard are in the data for casters that do not exist as heroes yet. Icons reuse existing painted spell icons (`SPELL_ICON_ALIASES` in `src/ui/spellIcons.ts`).

### The bot

`castPolicy.ts` (`summonSpellCommand`): in the first two rounds of a fight worth a big spell (two or more foes, a boss, an elite or a leveled foe), as the action, when it holds no concentration (Hunter's Mark does not count) and none of its own spirits stands; the highest spell level it has a slot for, ties by a preference (celestial, drake, cinder, aberrant, clockwork, elemental, glimmer, thicket, shadow, grave, wild). Where it sits in `spellPolicy.ts`:

- Ranger: the existing conjurations (Elemental 17, Woodland Beings 13, Animals 9) stay first; a spirit is cast when none of them can be (ranger 5-8: Call Wild Spirit; later when the conjuration slot is spent). Hunter's Mark stands aside while the spirit holds the concentration, as it does for a conjuration.
- Others (paladin, knight): after Haste, Greater Invisibility and Stoneskin, when none of them can be cast. A Wizard Knight that cast the spirit BEFORE Haste lost 18 points (the spell takes its whole Attack action and a 4th-level spirit is weaker than Haste), so Haste stays first.
- Precast (`smartPrep`): a ranger's one concentration spell is the first of Elemental / Woodland Beings / Animals, then the spirits (best first). A paladin 17 prepares Call Celestial Spirit instead of Bless or Protection from Evil and Good (the Smite reserve stays).

## Monster-usable versions (on five late bosses)

`monsterSpellAction(spellId, { uses, level, dc })` in `src/rules/monsterSpells.ts` returns an `ActionDef` a `MonsterDef` can list in `actions`: no slot, `uses` times a floor, `level` (summons) the level of the spirit (default the spell's own), `dc` Power Word Stun's save (default 17). A summon takes the caster's numbers from its own abilities and proficiency bonus (`casterProfile`: proficiency + best of Int, Wis, Cha). `MONSTER_CASTABLE_SPELLS` lists the ids.

```ts
actions: [..., monsterSpellAction('call_shadow_spirit', { level: 5 }), monsterSpellAction('power_word_stun', { dc: 19 })]
```

The monster AI (`ai.ts`, through `castPolicy.ts`) plays them before the role logic: a Power Word first (only on a target under its line, see below), then a summon in rounds 1-4 of a fight with a hostile worth it, never while the caster holds another concentration or has a spirit standing. Five late bosses carry them (`src/data/monsters/lateBosses.ts`, "Gently rising curve" in docs/BOSS_KITS.md): archmage (Call Clockwork Spirit L5, Power Word Stun DC 19), erinyes (Call Cinder Spirit L6), marilith (Cinder L7), balor (Cinder L8, Power Word Kill) and rakshasa (Cinder L6, Power Word Stun DC 19), one use each a fight; a test (`summonSpells.test.ts`) lists exactly these five.

### Suggested future attachments (archmage, rakshasa, balor, marilith and erinyes are done, above)

| Monster | Gives |
|---|---|
| Lich | Call Shadow Spirit (L5), Call Grave Spirit (L5), Power Word Stun |
| Archmage | Call Clockwork Spirit (L4), Call Elemental Spirit (L5), Power Word Stun for the hero |
| Rakshasa | Power Word Stun, Call Cinder Spirit |
| Cult leader (cult fanatic, cultist boss) | Call Cinder Spirit (L4), Call Aberrant Spirit |
| Mind flayer, aboleth, beholder-kin | Call Aberrant Spirit (L5), Power Word Stun |
| Angel, deva, couatl | Call Celestial Spirit, Power Word Heal on itself or a friend |
| Dragon wyrmling or young dragon (mage kit) | Call Drake Spirit |
| Druid or archdruid NPC | Call Wild Spirit, Call Thicket Spirit, Call Elemental Spirit |
| Vampire, wraith lord | Call Shadow Spirit, Power Word Kill against a hero under 100 hit points |
| Demon lords, arch devils | Call Cinder Spirit (L6), Power Word Kill |

The heroes have Last Stand and the downed rules: Power Word Kill takes a hero to 0 hit points and the usual rules decide (a Power Word Kill on a hero with 100 hit points or fewer is a very dangerous trick for a monster: give it one use, keep it for deep floors).

## Power Word spells

Rules from the 2024 SRD, text original. No attack roll, no save against the word itself. Range 60 ft.

| Spell | Level | Lists | Effect |
|---|---|---|---|
| Power Word Stun | 8 | bard, sorcerer, warlock, wizard | A creature with 150 hit points or fewer is Stunned; at the end of each of its turns it makes a Constitution save (the caster's DC) and the stun ends on a success. With more hit points: its speed is 0 until its next turn is over |
| Power Word Kill | 9 | bard, sorcerer, warlock, wizard | A creature with 100 hit points or fewer dies (resistances and immunities do not count, temporary hit points are lost, Death Ward and Last Stand still apply). With more: 12d12 psychic |
| Power Word Heal | 9 | bard, cleric | A touched creature regains all its hit points and ends Charmed, Frightened, Paralyzed, Poisoned and Stunned |

Power Word Fortify (7th) was skipped: it is not in the SRD 5.2.1 spell list as far as I could tell without the document at hand (the repo has no SRD source), and no creature can use it yet. Power Word Heal is on the SRD list; it was added because it is cheap.

No playable class reaches an 8th- or 9th-level slot (the highest is the Ranger / Paladin 5th and the Knight 4th), so no hero has them yet: they are in the data, the engine, the bot's `powerWordCommand` and for monsters. The policy:

- Kill: only a target at or under 100 hit points that is a boss, an elite, a leveled foe or has at least 30 hit points (it is a top-level spell). Highest hit points under the line first, a big foe before the rest, Kill before Stun.
- Stun: a target at or under 150 hit points that is not already stunned or paralyzed; a big foe first. A word spent on a larger target would do less.

## Measurements

`SUMMON_SPELLS=1 SPELL_N=30 npx vitest run src/balance/summonSpells.test.ts --disable-console-intercept` (about 4 minutes). A room fight: six groups of three standard monsters (four for the knight) from a challenge band, 30 seeded fights each, the scripted hero alone from 6 cells, the floor depth equal to the hero's level; the spells played by the bot versus switched off (`CAST_POLICY.summons = false`: the slots go to the other spells). Noise about +-4 points.

| Hero | Foes (CR) | Without | With | Rounds without / with |
|---|---|---|---|---|
| Ranger 5, archer, Call Wild Spirit | 3 x 1-2 | 79% | 84% | 6.7 / 7.8 |
| Ranger 5, blades, Call Wild Spirit | 3 x 1-2 | 89% | 94% | 5.6 / 6.4 |
| Ranger 9, blades | 3 x 2-4 | 27% | 27% | 10.1 / 10.1 |
| Ranger 13, archer | 3 x 3-6 | 10% | 10% | 12.6 / 12.6 |
| Paladin 17, Call Celestial Spirit | 3 x 4-8 | 19% | 21% | 11.6 / 11.5 |
| Wizard Knight 19 | 4 x 8-13 | 48% | 48% | 8.1 / 8.1 |

Reading it: Call Wild Spirit is +5 points for a ranger 5-8 (a second body with a 2nd-level slot; fights take about a round longer because Hunter's Mark is not cast). At 9 and above the rangers' conjurations already take the concentration, so the new spirits add nothing there (no harm, they fill the gap when the conjuration slot is spent); the paladin's one 5th-level slot is a small gain; the knight keeps Haste. Nothing is near the +30 limit. One outlier pass: the Wizard Knight with the spirit cast before Haste measured 48% -> 30% (-18), so the order was changed (spirit last) and the number above is after it.

## Skipped

- A second fiend flavour (Cinder is the fiend); a dragon "frightful presence" (the breath is the one special).
- Power Word Fortify (see above).
- Sorcerer, warlock, bard and cleric heroes do not exist, so their spells have no one to cast them; the monster API covers them.
- No screenshot or UI work (the summon spells are in the spell lists, the "More" menu and the prepare buttons like every other class spell).
