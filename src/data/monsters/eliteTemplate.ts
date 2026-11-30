import type { ActionDef, MonsterDef, MonsterAura } from '../../core/types';

/**
 * HOUSE RULE elite templates: a Veteran, Champion or Dread variant of an ordinary monster, for variety on deep floors where the cast of a
 * theme runs thin. `applyEliteTemplate` is a pure function from one MonsterDef to a new one (more hit points, better attack bonus, save DCs
 * and damage, a small extra ability, a higher challenge rating and XP); nothing here touches the rules engine, so the result is an ordinary
 * monster that the encounter builder, the AI and the renderer already understand.
 *
 * OFF BY DEFAULT (ELITE_TEMPLATE_TUNING.enabled = false): src/data/monsters.ts adds the variants to MONSTERS only when it is on, so the
 * bestiary, the encounter tables and the tuned floor budgets are exactly as they were. Switch it on only together with a balance pass
 * (src/balance: the variants cost more XP than their bases, so rooms that field them are smaller).
 */

export type EliteTemplateId = 'veteran' | 'champion' | 'dread';

export interface EliteTemplate {
  id: EliteTemplateId;
  namePrefix: string;
  /** Challenge rating added to the base's. */
  crUp: number;
  /** Hit point multiplier. */
  hpMul: number;
  acUp: number;
  /** Added to every attack bonus. */
  attackUp: number;
  /** Added to every save DC the monster sets (actions, save-ends and auras). */
  dcUp: number;
  /** Flat damage added to the first damage part of every attack-roll action. */
  damageUp: number;
  /** Legendary Resistance uses the variant gets if it has none (a failed save becomes a success). */
  legendaryResistance: number;
  /** Fear aura: radius in cells; 0 for none. Only added when the base has no aura of that name. */
  fearAuraRadius: number;
  /** Draw size multiplier and a colour multiplied into the base's tint, so the variant reads as a bigger, grimmer cousin. */
  scale: number;
  tint: number;
  description: string;
}

export const ELITE_TEMPLATES: Record<EliteTemplateId, EliteTemplate> = {
  veteran: { id: 'veteran', namePrefix: 'Veteran', crUp: 2, hpMul: 1.3, acUp: 1, attackUp: 1, dcUp: 1, damageUp: 2, legendaryResistance: 0, fearAuraRadius: 0, scale: 1.06, tint: 0xfff0d8, description: 'A battle-scarred veteran of its kind.' },
  champion: { id: 'champion', namePrefix: 'Champion', crUp: 3, hpMul: 1.5, acUp: 1, attackUp: 2, dcUp: 2, damageUp: 4, legendaryResistance: 1, fearAuraRadius: 0, scale: 1.12, tint: 0xffe2a0, description: 'A champion among its kind, picked to lead.' },
  dread: { id: 'dread', namePrefix: 'Dread', crUp: 3, hpMul: 1.4, acUp: 1, attackUp: 2, dcUp: 2, damageUp: 3, legendaryResistance: 1, fearAuraRadius: 2, scale: 1.14, tint: 0xb8a0ff, description: 'A dread version of its kind, wreathed in a cold, fearsome presence.' },
};

/** XP by challenge rating (SRD 5.2). */
export const XP_BY_CR: Record<number, number> = {
  0.125: 25, 0.25: 50, 0.5: 100, 1: 200, 2: 450, 3: 700, 4: 1100, 5: 1800, 6: 2300, 7: 2900, 8: 3900, 9: 5000, 10: 5900, 11: 7200, 12: 8400, 13: 10000,
  14: 11500, 15: 13000, 16: 15000, 17: 18000, 18: 20000, 19: 22000, 20: 25000, 21: 33000, 22: 41000, 23: 50000, 24: 62000,
};

/** Which monsters become variants, and which template each gets, when the mechanism is on. */
export const ELITE_TEMPLATE_TUNING = {
  /** OFF: the variants are not part of MONSTERS (see the file comment). */
  enabled: false,
  /** Bases are ordinary (non-boss) monsters of these creature types, with a CR in this range; role `minion` is never used. */
  types: ['humanoid', 'undead', 'fiend'] as string[],
  minCr: 4,
  maxCr: 10,
  /** The template by the base's CR: below `champion` it is a Veteran, from `champion` a Champion, and undead and fiends of CR `dread` and up a Dread one. */
  championFromCr: 7,
  dreadFromCr: 7,
  /** Monsters never turned into variants (already legendary, or not worth a copy). */
  never: ['gladiator'] as string[],
};

const proficiencyFor = (cr: number): number => (cr < 5 ? 2 : 2 + Math.floor((cr - 1) / 4));

/** The XP of a challenge rating: the table entry, or the next one up when the CR is between entries. */
export function xpForCr(cr: number): number {
  const exact = XP_BY_CR[cr];
  if (exact !== undefined) return exact;
  const next = Object.keys(XP_BY_CR).map(Number).sort((a, b) => a - b).find((k) => k >= cr);
  return XP_BY_CR[next ?? 24] as number;
}

function addFlat(dice: string, bonus: number): string {
  const m = /^(\d+)d(\d+)([+-]\d+)?$/.exec(dice);
  if (!m) return String(Number(dice) + bonus);
  const k = (m[3] ? Number(m[3]) : 0) + bonus;
  return `${m[1]}d${m[2]}${k === 0 ? '' : k > 0 ? `+${k}` : String(k)}`;
}

/** Hit dice that average out to `hp`: the base's dice count and size, with the constant moved to fit. */
function hpDiceFor(base: string, hp: number): string {
  const m = /^(\d+)d(\d+)/.exec(base);
  if (!m) return `${hp}`;
  const k = Math.round(hp - (Number(m[1]) * (Number(m[2]) + 1)) / 2);
  return `${m[1]}d${m[2]}${k === 0 ? '' : k > 0 ? `+${k}` : String(k)}`;
}

const mulTint = (a: number | undefined, b: number): number => {
  if (a === undefined) return b;
  const ch = (shift: number): number => Math.round((((a >> shift) & 255) * ((b >> shift) & 255)) / 255);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
};

function upgradeAction(a: ActionDef, t: EliteTemplate): ActionDef {
  const out: ActionDef = { ...a };
  if (a.attack) {
    out.attack = { bonus: a.attack.bonus + t.attackUp };
    if (a.damage && a.damage.length > 0) out.damage = a.damage.map((p, i) => (i === 0 ? { ...p, dice: addFlat(p.dice, t.damageUp) } : p));
  }
  if (a.save) out.save = { ...a.save, dc: a.save.dc + t.dcUp };
  if (a.applies?.saveEnds) out.applies = { ...a.applies, saveEnds: { ...a.applies.saveEnds, dc: a.applies.saveEnds.dc + t.dcUp } };
  return out;
}

/**
 * The variant of `def` under template `id`. The id is `<template>_<base id>`, the model is the base's (bigger and tinted), the themes, the
 * tactic and the type are the base's, and the role is at least `elite`. Bosses are not a sensible base: asking for one throws.
 */
export function applyEliteTemplate(def: MonsterDef, id: EliteTemplateId): MonsterDef {
  if (def.role === 'boss') throw new Error(`${def.id} is a boss: elite templates are for ordinary monsters`);
  const t = ELITE_TEMPLATES[id];
  const cr = def.cr + t.crUp;
  const hp = Math.round(def.hp * t.hpMul);
  const auras: MonsterAura[] = [...(def.auras ?? [])];
  if (t.fearAuraRadius > 0 && !auras.some((a) => a.id === 'dread_aura')) {
    const dc = 8 + proficiencyFor(cr) + 3;
    auras.push({
      id: 'dread_aura',
      name: 'Dread Aura',
      description: 'A cold, fearsome presence presses on everyone near it.',
      radius: t.fearAuraRadius,
      save: { ability: 'wis', dc },
      applies: { condition: 'frightened', rounds: 1 },
      immuneOnSuccess: true,
      magical: true,
    });
  }
  const legendary = def.legendary ?? (t.legendaryResistance > 0 ? { options: [], resistance: t.legendaryResistance } : undefined);
  const out: MonsterDef = {
    ...def,
    id: `${id}_${def.id}`,
    name: `${t.namePrefix} ${def.name}`,
    cr,
    xp: xpForCr(cr),
    ac: def.ac + t.acUp,
    hp,
    hpDice: hpDiceFor(def.hpDice, hp),
    proficiencyBonus: proficiencyFor(cr),
    saveProficiencies: [...def.saveProficiencies],
    resistances: [...def.resistances],
    vulnerabilities: [...def.vulnerabilities],
    immunities: [...def.immunities],
    conditionImmunities: id === 'dread' && !def.conditionImmunities.includes('frightened') ? [...def.conditionImmunities, 'frightened'] : [...def.conditionImmunities],
    traits: [...def.traits],
    actions: def.actions.map((a) => upgradeAction(a, t)),
    visual: { ...def.visual, scale: (def.visual.scale ?? 1) * t.scale, tint: mulTint(def.visual.tint, t.tint) },
    themes: [...def.themes],
    role: 'elite',
    description: `${t.description} ${def.description}`,
  };
  if (auras.length > 0) out.auras = auras;
  if (legendary) out.legendary = legendary;
  return out;
}

/** The template a base gets under the tuning, or undefined when it is not eligible. */
export function templateFor(def: MonsterDef, tuning = ELITE_TEMPLATE_TUNING): EliteTemplateId | undefined {
  if (def.role === 'boss' || def.role === 'minion' || tuning.never.includes(def.id)) return undefined;
  if (!tuning.types.includes(def.type) || def.cr < tuning.minCr || def.cr > tuning.maxCr) return undefined;
  if (def.cr >= tuning.dreadFromCr && (def.type === 'undead' || def.type === 'fiend')) return 'dread';
  if (def.cr >= tuning.championFromCr) return 'champion';
  return 'veteran';
}

/** The variants of every eligible monster of `monsters`. */
export function buildEliteVariants(monsters: readonly MonsterDef[], tuning = ELITE_TEMPLATE_TUNING): MonsterDef[] {
  const out: MonsterDef[] = [];
  for (const m of monsters) {
    const id = templateFor(m, tuning);
    if (id) out.push(applyEliteTemplate(m, id));
  }
  return out;
}
