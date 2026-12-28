import type { Ability, AbilityScores, ActionDef, PlayerCharacter, ResourcePool } from '../core/types';
import { INTERVENTION_POOL, sparkDice } from '../data/cleric';
import { withModifier } from './dice';
import { casterFor, getSpell, isSpellAction, spellToAction } from './spells';
import { abilityMod } from './util';

/**
 * Cleric class actions (src/data/cleric.ts): the Channel Divinity options Divine Spark (heal or harm), Turn Undead (with Sear Undead) and,
 * for the Dawnfire Domain, Dawnfire Burst; the Thaumaturge's extra cantrip; Potent Spellcasting (Blessed Strikes) on cantrip damage.
 * The combat engine plays `turnUndead` (combat.ts); the others are plain heal, save and area actions it already knows.
 */

/** Class actions, thaumaturge cantrip and Potent Spellcasting. Call after the prepared spells are in `actions`. */
export function addClericActions(pc: PlayerCharacter, abilities: AbilityScores, flags: readonly string[], resources: Record<string, ResourcePool>, actions: ActionDef[]): void {
  if (!flags.includes('cleric')) return;
  const wis = Math.max(1, abilityMod(abilities.wis));
  const caster = casterFor('wis' as Ability, abilities, pc.level);
  // HOUSE RULE: every Cleric knows Fire Bolt from level 1 (it is not on the SRD Cleric list), cast with Wisdom.
  const fire = getSpell('fire_bolt');
  if (fire && !actions.some((x) => x.id === 'spell_fire_bolt')) actions.push(spellToAction(fire, caster));
  // Divine Order: Thaumaturge. HOUSE RULE: the extra cantrip is Ray of Frost (Fire Bolt now comes with the class).
  if (pc.build.choices['fightingStyle'] === 'thaumaturge') {
    const frost = getSpell('ray_of_frost');
    if (frost && !actions.some((x) => x.id === 'spell_ray_of_frost')) actions.push(spellToAction(frost, caster));
  }
  // HOUSE RULE: Wisdom modifier added to the damage of every Cleric cantrip from level 1 (the SRD gives this at level 7, Potent Spellcasting).
  if (flags.includes('potentCantrips')) {
    for (const a of actions) {
      if (!isSpellAction(a) || !a.damage || a.damage.length === 0 || a.uses !== undefined || a.slot !== undefined) continue;
      a.damage = a.damage.map((d, i) => (i === 0 ? { ...d, dice: withModifier(d.dice, wis) } : d));
      a.description += ` HOUSE RULE: +${wis} damage from your Wisdom.`;
    }
  }
  // Divine Intervention (SRD, level 10): a Cleric spell of level 5 or lower with no slot, once per long rest. Two of them have a button.
  if (resources[INTERVENTION_POOL]) {
    for (const id of ['flame_strike', 'mass_cure_wounds']) {
      const spell = getSpell(id);
      const a = spell && actions.some((x) => x.id === `spell_${id}`) ? spellToAction(spell, caster) : null;
      if (!spell || !a) continue;
      delete a.slot;
      actions.push({ ...a, id: `intervene_${id}`, name: `Intervention: ${spell.name}`, description: `Divine Intervention, once per long rest, no spell slot. ${a.description.replace(' Uses a spell slot.', '')}`, uses: { resource: INTERVENTION_POOL, amount: 1 }, menu: 'more' });
    }
  }
  if (!resources['channelDivinity']) return;
  const dice = sparkDice(pc.level);
  const sparkMod = abilityMod(abilities.wis);
  const spark = `${dice}d8${sparkMod === 0 ? '' : sparkMod > 0 ? `+${sparkMod}` : String(sparkMod)}`;
  actions.push({
    id: 'divine_spark_heal',
    name: 'Divine Spark (heal)',
    description: `Channel Divinity: an ally within 30 ft regains ${spark} hit points.`,
    icon: 'heal',
    cost: 'action',
    targeting: { kind: 'creature', melee: false, range: 6, friendly: true },
    heal: spark,
    uses: { resource: 'channelDivinity', amount: 1 },
    effects: ['divineSpark'],
    menu: 'more',
  });
  actions.push({
    id: 'divine_spark_harm',
    name: 'Divine Spark (burn)',
    description: `Channel Divinity: a foe within 30 ft makes a Constitution save (DC ${caster.dc}) or takes ${spark} radiant damage (half on a success).`,
    icon: 'surge',
    cost: 'action',
    targeting: { kind: 'creature', melee: false, range: 6 },
    save: { ability: 'con', dc: caster.dc, halfOnSave: true },
    damage: [{ dice: spark, type: 'radiant' }],
    uses: { resource: 'channelDivinity', amount: 1 },
    effects: ['divineSpark', 'magic'],
    menu: 'more',
  });
  const sear = flags.includes('searUndead') ? `, and the undead that fail take ${wis}d8 radiant damage` : '';
  actions.push({
    id: 'turn_undead',
    name: 'Turn Undead',
    description: `Channel Divinity, action: undead and fiends within 30 ft make a Wisdom save (DC ${caster.dc}) or are Frightened for a minute${sear}.`,
    icon: 'surge',
    cost: 'action',
    targeting: { kind: 'self' },
    save: { ability: 'wis', dc: caster.dc, halfOnSave: false },
    uses: { resource: 'channelDivinity', amount: 1 },
    effects: ['turnUndead', 'magic', ...(flags.includes('searUndead') ? [`sear:${wis}`] : [])],
    menu: 'more',
  });
  if (flags.includes('dawnfire')) {
    const dmg = `2d10+${pc.level}`;
    actions.push({
      id: 'dawn_burst',
      name: 'Dawnfire Burst',
      description: `Channel Divinity (Dawnfire): flame and light burst around you. Foes within 30 ft make a Constitution save (DC ${caster.dc}) or take ${dmg} fire damage (half on a success).`,
      icon: 'breath',
      cost: 'action',
      targeting: { kind: 'point', range: 0, area: { shape: 'sphere', size: 6 } },
      save: { ability: 'con', dc: caster.dc, halfOnSave: true },
      damage: [{ dice: dmg, type: 'fire' }],
      uses: { resource: 'channelDivinity', amount: 1 },
      effects: ['dawnBurst', 'hostileOnly', 'magic'],
    });
  }
  // Corona of Light (17, HOUSE RULE): fire and radiant save spells and the burst are harder to resist.
  if (flags.includes('corona')) {
    for (const a of actions) if (a.save && a.damage?.some((d) => d.type === 'fire' || d.type === 'radiant')) a.save = { ...a.save, dc: a.save.dc + 2 };
  }
}
