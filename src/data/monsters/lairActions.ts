import type { LairAction, MonsterDef, ThemeId } from '../../core/types';

/**
 * SRD lair actions as data (docs/BOSS_KITS.md, "Lair actions"; the engine is src/rules/lairActions.ts and `lairTurn` in src/rules/combat.ts). Wording is
 * the game's own. A save DC is about the creature's own (DMG guidance for its challenge rating), damage 2d10 to 3d10 for the dragons and the
 * lich, a little less for the aboleth and the vampire; `LAIR_ACTIONS.dcBonus` and `.damageFactor` tune them all. A boss gets one action a round,
 * never the same one twice in a row, announced one round ahead on the cells it will cover.
 */
const fog = (dc: number, dice: string, label: string): LairAction => ({
  id: 'freezing_fog',
  name: 'Freezing Fog',
  warn: 'Cold fog gathers…',
  lands: 'Freezing fog rolls over the floor!',
  element: 'cold',
  area: { shape: 'burst', radius: 2 },
  save: { ability: 'con', dc, halfOnSave: true },
  damage: { dice, type: 'cold' },
  ground: { rounds: 2, difficult: true, label },
});

const roots = (dc: number, id = 'grasping_roots', name = 'Grasping Roots'): LairAction => ({
  id,
  name,
  warn: 'The floor stirs and cracks…',
  lands: 'Roots burst up and grab!',
  element: 'poison',
  area: { shape: 'burst', radius: 1, count: 2 },
  save: { ability: 'str', dc },
  condition: { condition: 'restrained', rounds: 0, saveEnds: true },
  ground: { rounds: 3, difficult: true, label: 'tangled roots' },
});

export const LAIR_ACTION_LISTS: Record<string, LairAction[]> = {
  adult_white_dragon: [
    fog(19, '3d8', 'freezing fog'),
    { id: 'ice_shards', name: 'Falling Ice', warn: 'Ice cracks overhead…', lands: 'Ice shards rain down!', element: 'piercing', area: { shape: 'burst', radius: 1, count: 3 }, save: { ability: 'dex', dc: 19, halfOnSave: true }, damage: { dice: '2d10', type: 'piercing' } },
    { id: 'slick_ice', name: 'Slick Ice', warn: 'The floor frosts over…', lands: 'The floor turns to slick ice!', element: 'cold', area: { shape: 'burst', radius: 2, count: 2 }, ground: { rounds: 3, difficult: true, slick: true, save: { ability: 'dex', dc: 19 }, label: 'slick ice' } },
  ],
  adult_silver_dragon: [
    fog(20, '3d8', 'freezing fog'),
    { id: 'icy_wind', name: 'Icy Wind', warn: 'A bitter wind gathers…', lands: 'An icy wind blasts through!', element: 'cold', area: { shape: 'line', length: 8 }, save: { ability: 'str', dc: 20 }, damage: { dice: '2d10', type: 'cold' }, shove: 3, condition: { condition: 'prone', rounds: 0 } },
  ],
  adult_green_dragon: [
    roots(18),
    { id: 'wall_of_thorns', name: 'Wall of Thorns', warn: 'Thorny vines coil up…', lands: 'A hedge of thorns erupts!', element: 'piercing', area: { shape: 'line', length: 6 }, save: { ability: 'dex', dc: 18, halfOnSave: true }, damage: { dice: '2d10', type: 'piercing' }, ground: { rounds: 3, difficult: true, save: { ability: 'dex', dc: 18, halfOnSave: true }, damage: { dice: '1d8', type: 'piercing' }, label: 'thorns' } },
    { id: 'luring_mist', name: 'Luring Mist', warn: 'A sweet green mist drifts in…', lands: 'The mist drags you toward the dragon!', element: 'poison', area: { shape: 'burst', radius: 3 }, save: { ability: 'wis', dc: 18 }, shove: -4 },
  ],
  adult_red_dragon: [
    { id: 'magma_eruption', name: 'Magma Eruption', warn: 'The floor glows red…', lands: 'Magma bursts from the floor!', element: 'fire', area: { shape: 'burst', radius: 1, count: 3 }, save: { ability: 'dex', dc: 21, halfOnSave: true }, damage: { dice: '3d10', type: 'fire' }, ground: { rounds: 2, save: { ability: 'dex', dc: 21, halfOnSave: true }, damage: { dice: '2d6', type: 'fire' }, label: 'burning magma' } },
    { id: 'tremor', name: 'Tremor', warn: 'The ground trembles…', lands: 'The ground bucks!', element: 'bludgeoning', area: { shape: 'burst', radius: 2, count: 2 }, save: { ability: 'dex', dc: 21 }, condition: { condition: 'prone', rounds: 0 } },
    { id: 'volcanic_gas', name: 'Volcanic Gas', warn: 'Foul gas seeps up…', lands: 'Volcanic gas billows out!', element: 'poison', area: { shape: 'burst', radius: 2, count: 2 }, save: { ability: 'con', dc: 21 }, condition: { condition: 'poisoned', rounds: 2 }, ground: { rounds: 2, save: { ability: 'con', dc: 21 }, condition: { condition: 'poisoned', rounds: 1 }, label: 'volcanic gas' } },
  ],
  aboleth: [
    { ...roots(16, 'grasping_slime', 'Grasping Slime'), warn: 'Slime wells up from the water…', lands: 'Slime grabs at your legs!' },
    { id: 'tentacle_lash', name: 'Tentacle Lash', warn: 'Water ripples toward you…', lands: 'A tentacle of water lashes out!', element: 'bludgeoning', area: { shape: 'line', length: 5 }, save: { ability: 'str', dc: 16, halfOnSave: true }, damage: { dice: '3d8', type: 'bludgeoning' } },
    { id: 'psychic_drain', name: 'Psychic Drain', warn: 'Your thoughts begin to blur…', lands: 'Your mind is drained!', element: 'psychic', area: { shape: 'burst', radius: 2 }, save: { ability: 'wis', dc: 16, halfOnSave: true }, damage: { dice: '3d8', type: 'psychic' } },
    { id: 'slime_spirit', name: 'Slime Spirit', warn: 'Slime churns near the aboleth…', lands: 'A slime spirit rises!', element: 'acid', summon: { template: 'aberrant', level: 4, name: 'Slime Spirit' } },
  ],
  lich: [
    { id: 'life_drain', name: 'Life Drain', warn: 'The air goes cold and grey…', lands: 'Life is torn from you!', element: 'necrotic', area: { shape: 'burst', radius: 2, count: 2 }, save: { ability: 'con', dc: 20, halfOnSave: true }, damage: { dice: '3d10', type: 'necrotic' } },
    { id: 'spectral_hand', name: 'Spectral Hand', warn: 'Pale hands reach from the dark…', lands: 'Spectral hands seize you!', element: 'force', area: { shape: 'burst', radius: 1, count: 2 }, save: { ability: 'str', dc: 20 }, damage: { dice: '2d8', type: 'force' }, condition: { condition: 'restrained', rounds: 0, saveEnds: true } },
    { id: 'stilled_air', name: 'Stilled Air', warn: 'The air stops moving…', lands: 'Time drags and the air goes dead!', element: 'psychic', area: { shape: 'burst', radius: 3 }, save: { ability: 'wis', dc: 20 }, condition: { condition: 'slowed', rounds: 2 } },
  ],
  mummy_lord: [
    { id: 'whirling_sand', name: 'Whirling Sand', warn: 'Sand begins to swirl…', lands: 'Sand whips into your eyes!', element: 'bludgeoning', area: { shape: 'burst', radius: 2, count: 2 }, save: { ability: 'con', dc: 17 }, damage: { dice: '2d8', type: 'bludgeoning' }, condition: { condition: 'blinded', rounds: 2 } },
    { id: 'tomb_dread', name: 'Dread of the Tomb', warn: 'A cold dread creeps in…', lands: 'Dread of the tomb grips you!', element: 'necrotic', area: { shape: 'burst', radius: 3 }, save: { ability: 'wis', dc: 17 }, condition: { condition: 'frightened', rounds: 2, saveEnds: true } },
    { ...roots(17, 'grasping_hands', 'Grasping Hands'), element: 'necrotic', warn: 'Dead hands push up through the floor…', lands: 'Dead hands claw at you!', ground: { rounds: 2, difficult: true, label: 'grasping hands' } },
  ],
  vampire: [
    { ...roots(17, 'grasping_shadows', 'Grasping Shadows'), element: 'necrotic', warn: 'The shadows stretch…', lands: 'Shadows wrap around you!', ground: { rounds: 2, difficult: true, label: 'grasping shadows' } },
    { id: 'chill_mist', name: 'Chill Mist', warn: 'Mist pours in…', lands: 'A grave-cold mist rolls over!', element: 'necrotic', area: { shape: 'burst', radius: 2, count: 2 }, ground: { rounds: 3, difficult: true, save: { ability: 'con', dc: 17, halfOnSave: true }, damage: { dice: '2d6', type: 'necrotic' }, label: 'chill mist' } },
    { id: 'bat_swarm', name: 'Bat Swarm', warn: 'Wings flutter in the dark…', lands: 'A swarm of bats pours in!', element: 'necrotic', summon: { template: 'wild', level: 3, name: 'Bat Swarm' } },
  ],
};

/** Crypt bosses that also haunt the late floors: the vampire the ruin, the mummy lord and the lich the necropolis. They need the theme to be picked as a floor's boss. */
const EXTRA_THEMES: Record<string, ThemeId[]> = { lich: ['necropolis'], mummy_lord: ['necropolis'], vampire: ['ruin'] };

export function addLairActions(defs: MonsterDef[]): MonsterDef[] {
  return defs.map((m) => {
    const actions = LAIR_ACTION_LISTS[m.id];
    const themes = EXTRA_THEMES[m.id];
    if (!actions && !themes) return m;
    return { ...m, ...(actions ? { lair: { actions } } : {}), ...(themes ? { themes: [...new Set([...m.themes, ...themes])] } : {}) };
  });
}
