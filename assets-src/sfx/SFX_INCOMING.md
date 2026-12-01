# Incoming sound effects (1 Dec 2026)

Curated candidate samples for replacing or layering the synthesised recipes in
`src/audio/recipes.ts`. Nothing here is wired into the game yet; main is untouched.
Like the rest of `assets-src/`, this folder is git-ignored on main and force-added
on this branch only.

Picked for a kid-friendly fantasy game with a classical score: soft and tonal UI
sounds, plain foley, no gore, and orchestral, piano or pizzicato jingles rather
than chiptune. Gaps are noted at the end.

## Sources and licences

All files came from OpenGameArt. CC0 means no credit is required (credit anyway).
CC-BY means **a CREDITS.md entry is required if the file ships.**

| folder | source page | author | licence |
|---|---|---|---|
| rubberduck_80_cc0_rpg | https://opengameart.org/content/80-cc0-rpg-sfx | rubberduck | CC0 |
| kenney_rpg_audio | https://opengameart.org/content/50-rpg-sound-effects | Kenney | CC0 |
| kenney_interface (subset) | https://opengameart.org/content/interface-sounds | Kenney | CC0 |
| kenney_casino_dice (dice only) | https://opengameart.org/content/54-casino-sound-effects-cards-dice-chips | Kenney | CC0 |
| kenney_jingles_pizzicato (PIZZA set) | https://opengameart.org/content/85-short-music-jingles | Kenney | CC0 |
| mousebyte_chimeyui | https://opengameart.org/content/chimey-ui-sounds | mousebyte | CC0 |
| rpg_dice_rolls (6 of 29) | https://opengameart.org/content/2-dice-roll-29-throws | rpg | CC0 |
| vehicle_accessory (subset) | https://opengameart.org/content/fantasy-accessory-sfx-library | vehicle | CC0 |
| starninjas_sword | https://opengameart.org/content/20-sword-sound-effects-attacks-and-clashes | StarNinjas | CC0 |
| artisticdude_rpg (subset) | https://opengameart.org/content/rpg-sound-pack | artisticdude | CC0 |
| someoneman_cure (3 of 8) | https://opengameart.org/content/cure-magic | someoneman | CC0 |
| fantozzi_footsteps: Fantozzi-Stone* | https://opengameart.org/content/fantozzis-footsteps-grasssand-stone | Fantozzi (posted by qubodup) | CC0 |
| fantozzi_footsteps: step_cloth*, step_lth* | https://opengameart.org/content/footsteps-leather-cloth-armor | haeldb | CC0 (also OGA-BY 3.0) |
| qubodup_spells: qubodup-PowerDrain.ogg | https://opengameart.org/content/energy-drain | qubodup | CC0 |
| qubodup_spells: qubodupIce*/qubodupElectricity* | https://opengameart.org/content/ice-electricity-magic | qubodup | **CC-BY 3.0** |
| qubodup_spells: Fire.aif, Spell1.aif | https://opengameart.org/content/fire-evil-spell | qubodup | **CC-BY 3.0** |
| lrsf_fantasy (subset, mp3) | https://opengameart.org/content/fantasy-sound-effects-library | Little Robot Sound Factory | **CC-BY 3.0** |
| lrsf_coins (subset, mp3) | https://opengameart.org/content/coins-sound-effects-library | Little Robot Sound Factory | **CC-BY 3.0** |
| copyc4t_archers | https://opengameart.org/content/archers-shooting | copyc4t | **CC-BY 3.0** |
| jingles/bart_levelup_* | https://opengameart.org/content/level-up-sound-effects | Bart Kelsey (bart) | **CC-BY 3.0** |
| jingles/spuispuin_won_orchestral.wav | https://opengameart.org/content/won-orchestral-winning-jingle | spuispuin | **CC-BY 4.0** |
| jingles/vircon32_*_arranged.wav | https://opengameart.org/content/win-and-lose-melodies | Vircon32 | **CC-BY 4.0** |
| jingles/tcarisland_orchestral_stinger.wav | https://opengameart.org/content/orchestral-stinger-dramatic-entrance | tcarisland | **CC-BY 4.0** |
| jingles/cynicmusic_victory1.mp3 | https://opengameart.org/content/victory-theme-for-rpg | cynicmusic | CC0 |
| jingles/sterlingray_success_stinger.mp3 | https://opengameart.org/content/success-stinger | sterlingray | CC0 |

Rejected: Kenney's own site (downloads need its signed-link flow; the same CC0 packs
are mirrored on OGA and used above), the medieval weapon-impacts pack (155 MB),
dorkster's bow shot and qubodup's arrow hits (CC-BY-SA/GPL), the LGPL dice set,
Open Surge fanfares (CC-BY-SA), and chiptune or sax jingles (the wrong style).

## Suggested mapping to SfxId (src/audio/types.ts)

These are starting points to audition, not final choices. Several ids are best as a
sample layered with the existing synth recipe, or picked at random from a few variants.

| SfxId | candidates |
|---|---|
| uiClick, uiHover | kenney_interface/click_00*, tick_00*, select_00* |
| uiConfirm | mousebyte_chimeyui/Chime_Confirm, kenney_interface/confirmation_00*, glass_00* |
| uiCancel | mousebyte_chimeyui/Chime_Cancel, kenney_interface/back_00* |
| uiError | kenney_interface/error_00* (soft), pluck_00* |
| step | kenney_rpg_audio/footstep0*, fantozzi_footsteps/Fantozzi-Stone*, lrsf_fantasy/Footstep_Dirt_* |
| stepWater | lrsf_fantasy/Footstep_Water_* |
| swing, miss | artisticdude_rpg/swing*, starninjas_sword/sword.* |
| hitBlade | starninjas_sword/sword_clash.*, rubberduck_80_cc0_rpg/blade_0*, kenney_rpg_audio/knifeSlice* |
| hitBlunt | rubberduck_80_cc0_rpg/wood_0*, item_stone_0*, kenney_rpg_audio/chop |
| hitPierce, arrowHit | kenney_rpg_audio/knifeSlice*, rubberduck blade_0* (pitched up) |
| bowShot | copyc4t_archers/Archers-shooting.ogg (several shots; slice one out) |
| bite, claw | artisticdude_rpg/bite-small*, rubberduck creature_misc_0* |
| crit, sneakAttack | starninjas sword_clash.* layered with the synth crit |
| hurtMonster | rubberduck creature_hurt_0*, artisticdude mnstr*, lrsf Goblin_* |
| deathMonster | rubberduck creature_die_01, creature_slime_0* (for oozes) |
| hurtHero, deathHero | kenney_rpg_audio/cloth*, dropLeather (soft foley; keep the existing synth tone) |
| heal, healSpell | someoneman_cure/Cure*, mousebyte Chime_Save |
| potion | vehicle_accessory/bottle-glass-uncork-*, vial-glass-round-uncork-*, artisticdude bubble* |
| buff, shield, stanceChange | kenney_rpg_audio/clothBelt*, beltHandle*, artisticdude magic1 |
| debuff, necroticHit | qubodup_spells/qubodup-PowerDrain.ogg, artisticdude shade1 |
| dash, teleport | lrsf_fantasy/Spell_0*, rubberduck spell_0* |
| spellCast | lrsf_fantasy/Spell_0*, artisticdude spell/magic1, qubodup Spell1.aif |
| fireHit | rubberduck spell_fire_0*, qubodup Fire.aif |
| coldHit | qubodup_spells/qubodupIceDamage* |
| lightningHit, thunderHit | qubodup_spells/qubodupElectricityDamage* |
| acidHit, poisonHit | rubberduck creature_slime_0*, artisticdude slime* |
| diceRoll | kenney_casino_dice/die-throw-*, dice-throw-*, rpg_dice_rolls/*, vehicle_accessory/die-one-roll-* |
| chestOpen | kenney_rpg_audio/creak*, doorOpen_*, lrsf Inventory_Open_00 |
| coins | lrsf_coins/*, rubberduck item_coins_0*, kenney_rpg_audio/handleCoins* |
| stairsUnlock | vehicle_accessory/keyhole-lockbox-unlock-*, rubberduck lock_0*, kenney metalLatch |
| descend | kenney_rpg_audio/doorClose_*, plus a short pizzicato jingle |
| levelUp | jingles/bart_levelup_orchestra.wav, bart_levelup_piano.wav, bart_levelup_glassbell.wav, mousebyte Chime_LevelUp, lrsf Jingle_Achievement_00 |
| rest | mousebyte_chimeyui/Chime_Sleep |
| combatStart | jingles/tcarisland_orchestral_stinger.wav (trim to the opening hit) |
| victory | jingles/spuispuin_won_orchestral.wav, vircon32_win_arranged.wav, sterlingray_success_stinger.mp3, cynicmusic_victory1.mp3 (longer), kenney_jingles_pizzicato/* |
| defeat | jingles/vircon32_lose_arranged.wav, lrsf_fantasy/Jingle_Lose_00 |
| turnStart, companionUp, companionDown | kenney_jingles_pizzicato/* (short), kenney_interface/glass_00* |
| concentrationStart/Break | kenney_interface/glass_00* / pluck_00* layered with the synth |

Gaps: no CC0 or CC-BY arrow impact found; no gentle "hero hurt" vocalisation
(kept out deliberately; the synth tone is kinder for a kids' game); forceHit and
radiantHit have no specific samples (Spell_0* and the chimes are the nearest).

Formats are mixed (ogg/mp3/wav/flac/aif). Before shipping, convert the chosen files
to .ogg or .m4a, trim silence, normalise loudness to match the recipe peakDb values,
and add the CC-BY credits to CREDITS.md.
