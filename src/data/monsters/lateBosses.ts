import type { ActionDef, MonsterDef, MonsterLegendary } from '../../core/types';
import { monsterSpellAction } from '../../rules/monsterSpells';

/**
 * Extra toughness for the floor 10-19 bosses (docs/BOSS_KITS.md, "Gently rising curve"): casters and fiends get the monster-usable summon
 * spells and Power Words of docs/SUMMON_SPELLS.md (one use a fight, the monster AI plays them in the first rounds), the archmage and the
 * fiends a Legendary Resistance. The stat blocks themselves stay as they are; this only adds to them.
 */
const SPELLS: Record<string, () => ActionDef[]> = {
  archmage: () => [monsterSpellAction('call_clockwork_spirit', { level: 5 }), monsterSpellAction('power_word_stun', { dc: 19 })],
  erinyes: () => [monsterSpellAction('call_cinder_spirit', { level: 6 })],
  marilith: () => [monsterSpellAction('call_cinder_spirit', { level: 7 })],
  balor: () => [monsterSpellAction('call_cinder_spirit', { level: 8 }), monsterSpellAction('power_word_kill')],
  rakshasa: () => [monsterSpellAction('call_cinder_spirit', { level: 6 }), monsterSpellAction('power_word_stun', { dc: 19 })],
};
const LEGENDARY: Record<string, MonsterLegendary> = {
  archmage: { options: [], resistance: 2 },
  marilith: { options: [], resistance: 2 },
  erinyes: { options: [], resistance: 1 },
};

/** Caster-boss defences (MonsterDef.features: Shield, Counterspell, Misty Step; SRD 5e spell slots become uses a fight), and the escape features (Dimension Door or its like, Misty Escape; src/rules/escape.ts). */
const FEATURES: Record<string, NonNullable<MonsterDef['features']>> = {
  lich: { shield: { uses: 2 }, counterspell: { uses: 1 }, mistyStep: { uses: 2 }, dimensionDoor: { uses: 1, name: 'Teleport' } },
  // Escapes (src/rules/escape.ts): the mage's Dimension Door (4th level, once), the archmage's Teleport (SRD, once), the vampire's Misty Escape (SRD).
  mage: { dimensionDoor: { uses: 1 } },
  archmage: { dimensionDoor: { uses: 1, name: 'Teleport' } },
  // Other SRD casters with a way through space (Plane Shift, Etherealness, Teleport), or a 4th level slot (the elite battle mage).
  battle_mage: { dimensionDoor: { uses: 1 } },
  rakshasa: { dimensionDoor: { uses: 1, name: 'Plane Shift' } },
  sphinx_of_lore: { dimensionDoor: { uses: 1, name: 'Teleport' } },
  night_hag: { dimensionDoor: { uses: 1, name: 'Etherealness' } },
  oni: { dimensionDoor: { uses: 1, name: 'Gaseous Form' } },
  guardian_naga: { dimensionDoor: { uses: 1 } },
  spirit_naga: { dimensionDoor: { uses: 1 } },
  priest: { dimensionDoor: { uses: 1, name: 'Word of Recall' } },
  druid: { dimensionDoor: { uses: 1, name: 'Tree Stride' } },
  vampire: { mistyEscape: true },
};

export function addLateBossToughness(defs: MonsterDef[]): MonsterDef[] {
  return defs.map((m) => {
    const spells = SPELLS[m.id];
    const legendary = LEGENDARY[m.id];
    const features = FEATURES[m.id];
    if (!spells && !legendary && !features) return m;
    return { ...m, ...(features ? { features: { ...m.features, ...features } } : {}), ...(spells ? { actions: [...m.actions, ...spells()] } : {}), ...(legendary && !m.legendary ? { legendary } : {}) };
  });
}
