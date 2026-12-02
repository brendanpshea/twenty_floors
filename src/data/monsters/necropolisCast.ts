import type { MonsterDef } from '../../core/types';

/**
 * The cast of the Sunken Necropolis (floors 14 to 19): which existing monsters count it among their themes. The
 * necropolis has no monsters of its own. Its bosses, the mummy lord and the lich, get the theme in lairActions.ts
 * (EXTRA_THEMES) together with their lair actions.
 *
 *   the dead      mummies, wights, wraiths, specters, shadows, skeletons and zombies, crawling claws, grave champions,
 *                 bone colossi, banshee queens, the death knight
 *   guardians     flesh golems, animated armour, the sphinx of lore, guardian and spirit nagas, basilisks, lamias
 *   the living    cultists and the Scaleborn tomb-robbers (their warbands are in rules/encounterTemplates.ts)
 *
 * Constructs that are bosses elsewhere (shield guardian, stone golem, clay golem) stand here as elites through
 * ENCOUNTER_TUNING.bossElites.
 */
export const NECROPOLIS_CAST: readonly string[] = [
  'mummy', 'wight', 'wight_lord', 'wraith', 'specter', 'shadow', 'skeleton', 'zombie', 'swarm_of_crawling_claws', 'grave_champion', 'bone_colossus', 'banshee_queen', 'death_knight',
  'minotaur_skeleton', 'ogre_zombie', 'ghast', 'ghost',
  'flesh_golem', 'animated_armor', 'sphinx_of_lore', 'guardian_naga', 'spirit_naga', 'basilisk', 'lamia',
  'cultist', 'cultist_fanatic', 'venomscale_whisperer', 'cinderscale_ravager', 'stormscale_windfist', 'mirescale_bloodcaller',
];

export function addNecropolis(defs: MonsterDef[]): MonsterDef[] {
  const cast = new Set(NECROPOLIS_CAST);
  return defs.map((m) => (cast.has(m.id) && !m.themes.includes('necropolis') ? { ...m, themes: [...m.themes, 'necropolis'] } : m));
}
