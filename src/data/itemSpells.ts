import type { SpellDef } from '../core/types';

/**
 * Spells only items grant (the Ring of Shooting Stars). They are in no class list and not in SPELLS, so no hero can learn or prepare them;
 * `getSpell` finds them for the `castSpell` passive.
 */
export const ITEM_ONLY_SPELLS: SpellDef[] = [
  {
    id: 'shooting_stars',
    name: 'Shooting Stars',
    level: 3,
    school: 'evocation',
    lists: [],
    castingTime: 'action',
    concentration: false,
    description: 'Stars fall on a 15-foot square within 60 ft. Dexterity save: 5d4 fire, or half on a success.',
    icon: 'spell',
    targeting: { kind: 'point', range: 12, area: { shape: 'sphere', size: 1 } },
    resolution: 'save',
    save: { ability: 'dex', halfOnSave: true },
    damage: [{ dice: '5d4', type: 'fire' }],
  },
  {
    id: 'ball_lightning',
    name: 'Ball Lightning',
    level: 4,
    school: 'evocation',
    lists: [],
    castingTime: 'action',
    concentration: false,
    description: 'A sphere of lightning bursts within 120 ft, hitting everything within 5 ft of it. Dexterity save: 4d12 lightning, or half on a success.',
    icon: 'spell',
    targeting: { kind: 'point', range: 24, area: { shape: 'sphere', size: 1 } },
    resolution: 'save',
    save: { ability: 'dex', halfOnSave: true },
    damage: [{ dice: '4d12', type: 'lightning' }],
  },
];
