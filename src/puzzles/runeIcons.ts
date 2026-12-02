/**
 * Painted spell icons for the Rune Lock (src/ui/puzzles/boards.ts). Each floor theme has colour families (fire, cold, lightning, force,
 * necrotic, radiant, poison, nature, illusion); the lists below are the icons of those families in an order that keeps every prefix as
 * visually distinct as possible (farthest-point order on a 12 px thumbnail of each atlas cell), so the first N of a list are the N runes
 * of an N x N grid. Three orders per theme: the floor's seed picks one, so floors of one theme differ. Pure data, no DOM.
 * Generated once from public/assets/spells-atlas.webp; redo the ordering if an icon is repainted.
 */
import type { ThemeId } from '../core/types';

/** Theme -> colour families, for the record (the lists below are already built from them). */
export const RUNE_FAMILIES: Record<ThemeId, readonly string[]> = {
  crypt: ['necrotic', 'radiant'],
  depths: ['lightning', 'force'],
  forest: ['nature', 'radiant'],
  foundry: ['fire', 'lightning'],
  fungal: ['poison', 'nature'],
  hell: ['fire', 'necrotic'],
  hold: ['radiant', 'force'],
  ice: ['cold'],
  lair: ['fire', 'force'],
  library: ['force', 'illusion'],
  marsh: ['poison', 'necrotic'],
  drowned: ['cold', 'poison'],
  peaks: ['cold', 'lightning'],
  ruin: ['force', 'necrotic'],
  necropolis: ['necrotic', 'force'],
  sewers: ['poison', 'illusion'],
  warrens: ['nature', 'fire'],
};

/** Spell icon file names (see spellIconManifest.ts): the first N of an order are the runes of an N-symbol grid. */
export const RUNE_ICON_ORDERS: Record<ThemeId, readonly (readonly string[])[]> = {
  crypt: [
    ['inflict_wounds', 'shield_of_faith', 'ray_of_sickness', 'bestow_curse', 'beacon_of_hope', 'chill_touch', 'disintegrate', 'aid', 'death_ward'],
    ['chill_touch', 'aid', 'inflict_wounds', 'ray_of_sickness', 'beacon_of_hope', 'disintegrate', 'bestow_curse', 'spirit_guardians', 'death_ward'],
    ['death_ward', 'aid', 'inflict_wounds', 'bestow_curse', 'beacon_of_hope', 'ray_of_sickness', 'chill_touch', 'spirit_guardians', 'disintegrate'],
  ],
  depths: [
    ['thunderwave', 'hold_person', 'haste', 'lightning_bolt', 'spiritual_weapon', 'ball_lightning', 'shocking_grasp', 'magic_missile', 'call_lightning'],
    ['ball_lightning', 'hold_person', 'haste', 'thunderwave', 'spiritual_weapon', 'call_lightning', 'lightning_bolt', 'magic_missile', 'shocking_grasp'],
    ['call_lightning', 'hold_person', 'thunderwave', 'ball_lightning', 'misty_step', 'haste', 'lightning_bolt', 'magic_missile', 'shocking_grasp'],
  ],
  forest: [
    ['barkskin', 'aid', 'conjure_animals', 'entangle', 'moonbeam', 'shillelagh', 'conjure_woodland_beings', 'shield_of_faith', 'web'],
    ['shillelagh', 'aid', 'barkskin', 'entangle', 'moonbeam', 'conjure_animals', 'conjure_woodland_beings', 'shield_of_faith', 'web'],
    ['conjure_woodland_beings', 'aid', 'barkskin', 'entangle', 'moonbeam', 'conjure_animals', 'shillelagh', 'shield_of_faith', 'web'],
  ],
  foundry: [
    ['shooting_stars', 'thunderwave', 'wall_of_fire', 'scorching_ray', 'lightning_bolt', 'fireball', 'flame_strike', 'haste', 'fire_shield'],
    ['fireball', 'haste', 'shooting_stars', 'scorching_ray', 'thunderwave', 'wall_of_fire', 'flame_strike', 'lightning_bolt', 'fire_shield'],
    ['flame_strike', 'thunderwave', 'shooting_stars', 'wall_of_fire', 'lightning_bolt', 'flame_blade', 'fire_shield', 'haste', 'fireball'],
  ],
  fungal: [
    ['web', 'barkskin', 'poison_spray', 'ray_of_sickness', 'conjure_animals', 'acid_splash', 'shillelagh', 'conjure_woodland_beings', 'entangle'],
    ['poison_spray', 'conjure_animals', 'web', 'ray_of_sickness', 'barkskin', 'acid_splash', 'shillelagh', 'conjure_woodland_beings', 'entangle'],
    ['ray_of_sickness', 'conjure_animals', 'web', 'poison_spray', 'barkskin', 'acid_splash', 'shillelagh', 'conjure_woodland_beings', 'entangle'],
  ],
  hell: [
    ['shooting_stars', 'inflict_wounds', 'wall_of_fire', 'scorching_ray', 'chill_touch', 'fireball', 'flame_strike', 'death_ward', 'fire_shield'],
    ['fireball', 'inflict_wounds', 'shooting_stars', 'scorching_ray', 'chill_touch', 'wall_of_fire', 'flame_strike', 'death_ward', 'fire_shield'],
    ['flame_strike', 'inflict_wounds', 'shooting_stars', 'wall_of_fire', 'blight', 'flame_blade', 'fire_shield', 'disintegrate', 'fireball'],
  ],
  hold: [
    ['aid', 'magic_missile', 'beacon_of_hope', 'spirit_guardians', 'spiritual_weapon', 'guardian_of_faith', 'shield_of_faith', 'hold_person', 'revivify'],
    ['bless', 'magic_missile', 'beacon_of_hope', 'spirit_guardians', 'spiritual_weapon', 'guardian_of_faith', 'shield_of_faith', 'hold_person', 'revivify'],
    ['revivify', 'hold_person', 'spirit_guardians', 'beacon_of_hope', 'true_strike', 'shield_of_faith', 'guardian_of_faith', 'spiritual_weapon', 'bless'],
  ],
  ice: [
    ['chill_touch', 'cone_of_cold', 'armor_of_agathys', 'ice_storm', 'ice_knife', 'ray_of_frost', 'shatter'],
    ['ray_of_frost', 'chill_touch', 'armor_of_agathys', 'ice_knife', 'cone_of_cold', 'ice_storm', 'shatter'],
    ['armor_of_agathys', 'cone_of_cold', 'chill_touch', 'ice_storm', 'ice_knife', 'ray_of_frost', 'shatter'],
  ],
  lair: [
    ['shooting_stars', 'hold_person', 'wall_of_fire', 'scorching_ray', 'shield', 'fireball', 'flame_strike', 'magic_missile', 'fire_shield'],
    ['fireball', 'magic_missile', 'shooting_stars', 'scorching_ray', 'shield', 'wall_of_fire', 'flame_strike', 'hold_person', 'fire_shield'],
    ['flame_strike', 'true_strike', 'shooting_stars', 'wall_of_fire', 'hold_person', 'flame_blade', 'fire_shield', 'shield', 'fireball'],
  ],
  library: [
    ['hold_person', 'hypnotic_pattern', 'spiritual_weapon', 'magic_missile', 'command', 'shield', 'true_strike', 'confusion', 'misty_step'],
    ['true_strike', 'hypnotic_pattern', 'hold_person', 'shield', 'command', 'spiritual_weapon', 'mage_armor', 'confusion', 'misty_step'],
    ['magic_missile', 'hypnotic_pattern', 'spiritual_weapon', 'hold_person', 'command', 'shield', 'true_strike', 'confusion', 'misty_step'],
  ],
  drowned: [
    ['chill_touch', 'ray_of_frost', 'hold_person', 'cone_of_cold', 'armor_of_agathys', 'ice_storm', 'acid_splash', 'web', 'ice_knife'],
    ['ray_of_frost', 'web', 'chill_touch', 'ice_storm', 'hold_person', 'ice_knife', 'cone_of_cold', 'acid_splash', 'armor_of_agathys'],
    ['ice_knife', 'cone_of_cold', 'web', 'chill_touch', 'acid_splash', 'ray_of_frost', 'hold_person', 'ice_storm', 'armor_of_agathys'],
  ],
  marsh: [
    ['web', 'disintegrate', 'poison_spray', 'ray_of_sickness', 'inflict_wounds', 'acid_splash', 'blight', 'death_ward', 'bestow_curse'],
    ['poison_spray', 'inflict_wounds', 'web', 'ray_of_sickness', 'disintegrate', 'acid_splash', 'blight', 'death_ward', 'bestow_curse'],
    ['ray_of_sickness', 'inflict_wounds', 'web', 'poison_spray', 'disintegrate', 'acid_splash', 'blight', 'death_ward', 'bestow_curse'],
  ],
  peaks: [
    ['chill_touch', 'thunderwave', 'cone_of_cold', 'armor_of_agathys', 'call_lightning', 'ice_storm', 'ray_of_frost', 'ball_lightning', 'ice_knife'],
    ['ray_of_frost', 'lightning_bolt', 'chill_touch', 'armor_of_agathys', 'thunderwave', 'ice_knife', 'cone_of_cold', 'ball_lightning', 'ice_storm'],
    ['armor_of_agathys', 'thunderwave', 'cone_of_cold', 'chill_touch', 'call_lightning', 'ice_storm', 'ray_of_frost', 'ball_lightning', 'ice_knife'],
  ],
  ruin: [
    ['hold_person', 'inflict_wounds', 'spiritual_weapon', 'magic_missile', 'ray_of_sickness', 'shield', 'true_strike', 'chill_touch', 'misty_step'],
    ['true_strike', 'inflict_wounds', 'hold_person', 'shield', 'ray_of_sickness', 'spiritual_weapon', 'mage_armor', 'chill_touch', 'misty_step'],
    ['magic_missile', 'inflict_wounds', 'spiritual_weapon', 'hold_person', 'ray_of_sickness', 'shield', 'true_strike', 'chill_touch', 'misty_step'],
  ],
  necropolis: [
    ['hold_person', 'inflict_wounds', 'spiritual_weapon', 'magic_missile', 'ray_of_sickness', 'shield', 'true_strike', 'chill_touch', 'misty_step'],
    ['true_strike', 'inflict_wounds', 'hold_person', 'shield', 'ray_of_sickness', 'spiritual_weapon', 'mage_armor', 'chill_touch', 'misty_step'],
    ['magic_missile', 'inflict_wounds', 'spiritual_weapon', 'hold_person', 'ray_of_sickness', 'shield', 'true_strike', 'chill_touch', 'misty_step'],
  ],
  sewers: [
    ['web', 'faerie_fire', 'poison_spray', 'ray_of_sickness', 'command', 'acid_splash', 'hypnotic_pattern', 'blur', 'confusion'],
    ['poison_spray', 'hypnotic_pattern', 'web', 'ray_of_sickness', 'blur', 'acid_splash', 'command', 'faerie_fire', 'confusion'],
    ['ray_of_sickness', 'hypnotic_pattern', 'web', 'poison_spray', 'blur', 'acid_splash', 'command', 'faerie_fire', 'confusion'],
  ],
  warrens: [
    ['barkskin', 'shooting_stars', 'conjure_animals', 'entangle', 'wall_of_fire', 'shillelagh', 'conjure_woodland_beings', 'flame_strike', 'web'],
    ['shillelagh', 'shooting_stars', 'barkskin', 'entangle', 'wall_of_fire', 'conjure_animals', 'conjure_woodland_beings', 'flame_strike', 'web'],
    ['conjure_woodland_beings', 'scorching_ray', 'barkskin', 'entangle', 'shooting_stars', 'conjure_animals', 'shillelagh', 'wall_of_fire', 'web'],
  ],
};

/** Pairs of icons that look alike at cell size (thumbnail distance under 20): no rune set may hold both. */
export const SPELL_LOOKALIKES: readonly (readonly [string, string])[] = [
  ['fire_bolt', 'flame_blade'],
  ['bless', 'healing_word'],
  ['fire_bolt', 'produce_flame'],
  ['shillelagh', 'thorn_whip'],
  ['conjure_woodland_beings', 'thorn_whip'],
  ['entangle', 'web'],
  ['produce_flame', 'scorching_ray'],
  ['fire_bolt', 'scorching_ray'],
  ['flame_blade', 'scorching_ray'],
  ['cure_wounds', 'greater_restoration'],
  ['flame_blade', 'produce_flame'],
  ['conjure_woodland_beings', 'shillelagh'],
  ['aura_of_life', 'healing_word'],
  ['bane', 'scorching_ray'],
  ['conjure_woodland_beings', 'web'],
  ['flame_strike', 'produce_flame'],
  ['healing_word', 'mass_cure_wounds'],
  ['bane', 'greater_invisibility'],
  ['chain_lightning', 'shocking_grasp'],
  ['blur', 'mirror_image'],
  ['aura_of_life', 'prayer_of_healing'],
  ['aid', 'mass_cure_wounds'],
  ['thorn_whip', 'web'],
];
