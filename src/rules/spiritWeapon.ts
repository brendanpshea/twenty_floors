import type { ActionDef, MonsterDef } from '../core/types';
import type { CasterProfile } from './summon';

/**
 * Spiritual Weapon (cleric level 2 spell, a bonus action, concentration): a floating weapon of force that fights on its own. It is a
 * summon (src/rules/summon.ts): it enters the initiative right after its caster and, on each of the caster's later turns, moves and
 * attacks with the companion AI, so the player never has to spend the bonus action again. It follows the hero's last target when it can
 * and otherwise goes for the nearest foe. HOUSE RULE: it cannot be targeted by enemies (the combat engine skips creatures carrying the
 * `_spiritWeapon` flag), it ends with the caster's concentration, the duration or the caster falling.
 *
 * Numbers (SRD 5.2): melee spell attack with the caster's spell attack bonus, damage 1d8 + spellcasting modifier force; one more d8 for
 * every two slot levels above 2.
 */
export const SPIRIT_WEAPON_FLAG = '_spiritWeapon';

/** The d8 count of the weapon's hit at a slot level. */
export const spiritWeaponDice = (level: number): number => 1 + Math.floor(Math.max(0, level - 2) / 2);

export function spiritWeaponDef(level: number, caster: CasterProfile): MonsterDef {
  const mod = caster.mod ?? 2;
  const attack: ActionDef = {
    id: 'summon_attack',
    name: 'Spectral Strike',
    description: 'The floating weapon strikes a foe for force damage.',
    icon: 'melee',
    cost: 'action',
    targeting: { kind: 'creature', melee: true, range: 1 },
    attack: { bonus: caster.attack },
    damage: [{ dice: `${spiritWeaponDice(level)}d8${mod >= 0 ? '+' : ''}${mod === 0 ? '' : mod}`, type: 'force' }],
  };
  return {
    id: 'summon_spirit_weapon',
    name: 'Spiritual Weapon',
    size: 'small',
    type: 'construct',
    cr: 0.125,
    xp: 0,
    ac: 20,
    hp: 5,
    hpDice: '1d1',
    speedFt: 60,
    abilities: { str: 10, dex: 14, con: 10, int: 1, wis: 10, cha: 1 },
    proficiencyBonus: 2,
    saveProficiencies: [],
    resistances: [],
    vulnerabilities: [],
    immunities: ['poison', 'psychic', 'force'],
    conditionImmunities: ['charmed', 'frightened', 'paralyzed', 'poisoned', 'restrained', 'grappled', 'stunned', 'prone'],
    traits: [],
    actions: [attack],
    visual: { model: 'proc_spirit_weapon', scale: 1 },
    themes: [],
    role: 'standard',
    description: 'A weapon of force that floats and strikes on its own.',
  };
}
