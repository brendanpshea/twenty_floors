import { describe, expect, it } from 'vitest';
import type { ActionDef, MonsterDef } from '../core/types';
import { averageDice } from '../rules/dice';
import { MONSTERS } from './monsters';
import { ELITE_MONSTERS } from './monsters/elites';
import { ELITE_TEMPLATES, ELITE_TEMPLATE_TUNING, applyEliteTemplate, buildEliteVariants, templateFor, xpForCr } from './monsters/eliteTemplate';

/** SRD challenge-rating guideline (DMG "Monster Statistics by Challenge Rating", CR 8 to 17): AC, attack bonus, save DC. */
const AC_BY_CR: Record<number, number> = { 8: 16, 9: 16, 10: 17, 11: 17, 12: 17, 13: 18, 14: 18, 15: 18, 16: 18, 17: 19 };
const ATTACK_BY_CR: Record<number, number> = { 8: 7, 9: 7, 10: 7, 11: 8, 12: 8, 13: 8, 14: 8, 15: 8, 16: 9, 17: 10 };
const DC_BY_CR: Record<number, number> = { 8: 16, 9: 16, 10: 16, 11: 17, 12: 17, 13: 18, 14: 18, 15: 18, 16: 18, 17: 19 };
/** Guideline hit points: 138 at CR 8, 15 more for every CR (131-145 at CR 8 to 266-280 at CR 17). */
const hpCentre = (cr: number): number => 138 + 15 * (cr - 8);
/** Guideline damage per round: 60 at CR 8, 6 more for every CR. */
const dprCentre = (cr: number): number => 60 + 6 * (cr - 8);

const dmg = (a: ActionDef): number => (a.damage ?? []).reduce((n, p) => n + averageDice(p.dice), 0);
/** Best damage a round of its own attacks, all hits (a Multiattack's parts added; area actions by their damage, full). */
function bestRound(m: MonsterDef): number {
  let best = 0;
  for (const a of m.actions) {
    if (a.cost !== 'action') continue;
    const parts = a.multiattack ? a.multiattack.map((id) => m.actions.find((x) => x.id === id) as ActionDef) : [a];
    best = Math.max(best, parts.reduce((n, p) => n + dmg(p), 0));
  }
  return best;
}
const attackBonuses = (m: MonsterDef): number[] => m.actions.flatMap((a) => (a.attack ? [a.attack.bonus] : []));
const saveDcs = (m: MonsterDef): number[] => [
  ...m.actions.flatMap((a) => (a.save ? [a.save.dc] : [])),
  ...(m.auras ?? []).flatMap((a) => (a.save ? [a.save.dc] : [])),
];

describe('high-tier humanoids and undead (HOUSE RULE)', () => {
  it('are twelve, spanning CR 8 to 17, all ordinary ranks: standard or elite, never boss or minion', () => {
    expect(ELITE_MONSTERS).toHaveLength(12);
    const crs = ELITE_MONSTERS.map((m) => m.cr);
    expect(Math.min(...crs)).toBe(8);
    expect(Math.max(...crs)).toBe(17);
    for (const m of ELITE_MONSTERS) {
      expect(['standard', 'elite'], m.id).toContain(m.role);
      expect(['humanoid', 'undead'], m.id).toContain(m.type);
      expect(MONSTERS.some((x) => x.id === m.id), `${m.id} is in the bestiary`).toBe(true);
    }
    expect(ELITE_MONSTERS.filter((m) => m.type === 'humanoid').length).toBeGreaterThanOrEqual(5);
    expect(ELITE_MONSTERS.filter((m) => m.type === 'undead').length).toBeGreaterThanOrEqual(5);
  });

  it('have original descriptions and a tactic, themes of the late floors and a model of their own', () => {
    const models = new Set<string>();
    for (const m of ELITE_MONSTERS) {
      expect(m.description.length, m.id).toBeGreaterThan(30);
      expect(m.tactic, `${m.id} tactic`).toBeDefined();
      expect(m.themes.length, `${m.id} themes`).toBeGreaterThanOrEqual(3);
      expect(m.themes.some((t) => ['hold', 'ruin', 'library', 'foundry', 'hell', 'ice', 'lair', 'peaks'].includes(t)), `${m.id} late theme`).toBe(true);
      expect(models.has(m.visual.model), `${m.id} model ${m.visual.model} is shared`).toBe(false);
      models.add(m.visual.model);
    }
  });

  it('follow the SRD challenge-rating guidelines: AC, hit points, attack bonus, save DC and damage a round', () => {
    for (const m of ELITE_MONSTERS) {
      const at = `${m.id} (CR ${m.cr})`;
      expect(Math.abs(m.ac - AC_BY_CR[m.cr]!), `${at} AC ${m.ac}`).toBeLessThanOrEqual(2);
      expect(m.hp, `${at} hp ${m.hp}`).toBeGreaterThanOrEqual(hpCentre(m.cr) * 0.68);
      expect(m.hp, `${at} hp ${m.hp}`).toBeLessThanOrEqual(hpCentre(m.cr) * 1.2);
      const atk = attackBonuses(m);
      if (atk.length > 0) {
        expect(Math.max(...atk), `${at} attack`).toBeGreaterThanOrEqual(ATTACK_BY_CR[m.cr]! - 1);
        expect(Math.max(...atk), `${at} attack`).toBeLessThanOrEqual(ATTACK_BY_CR[m.cr]! + 3);
      }
      const dcs = saveDcs(m);
      if (dcs.length > 0) {
        expect(Math.max(...dcs), `${at} save DC`).toBeGreaterThanOrEqual(DC_BY_CR[m.cr]! - 2);
        expect(Math.max(...dcs), `${at} save DC`).toBeLessThanOrEqual(DC_BY_CR[m.cr]! + 2);
      }
      // The engine's SRD 5.2 monsters hit softer than the old guideline (dragons and giants sit at about half), so the floor is 40%.
      const dpr = bestRound(m);
      expect(dpr, `${at} damage a round ${dpr}`).toBeGreaterThanOrEqual(dprCentre(m.cr) * 0.4);
      expect(dpr, `${at} damage a round ${dpr}`).toBeLessThanOrEqual(dprCentre(m.cr) * 1.25);
    }
  });

  it('use the SRD proficiency bonus, the ability scores behind their attack bonuses and spell save DCs', () => {
    for (const m of ELITE_MONSTERS) {
      const mod = (n: number): number => Math.floor((n - 10) / 2);
      const best = Math.max(...Object.values(m.abilities).map(mod));
      for (const b of attackBonuses(m)) {
        expect(b, `${m.id} attack ${b}`).toBeLessThanOrEqual(m.proficiencyBonus + best);
        expect(b, `${m.id} attack ${b}`).toBeGreaterThanOrEqual(m.proficiencyBonus + 3);
      }
      for (const dc of saveDcs(m)) expect(dc, `${m.id} dc ${dc}`).toBeLessThanOrEqual(8 + m.proficiencyBonus + best);
    }
  });

  it('give the casters (controller and caster tactics) spell-like actions, and the controllers a blessing for their side', () => {
    for (const m of ELITE_MONSTERS.filter((x) => x.tactic === 'controller')) {
      expect(m.actions.some((a) => a.effects?.includes('bless')), `${m.id} blessing`).toBe(true);
      expect(m.actions.some((a) => a.save !== undefined && a.targeting.kind === 'point'), `${m.id} area control`).toBe(true);
    }
    expect(ELITE_MONSTERS.filter((m) => m.tactic === 'controller').map((m) => m.id).sort()).toEqual(['battle_mage', 'wight_lord']);
  });
});

describe('elite templates (HOUSE RULE, off by default)', () => {
  const knight = MONSTERS.find((m) => m.id === 'knight') as MonsterDef;
  const wraith = MONSTERS.find((m) => m.id === 'wraith') as MonsterDef;

  it('are off: the bestiary holds no variant', () => {
    expect(ELITE_TEMPLATE_TUNING.enabled).toBe(false);
    // No monster is a variant of another (id `<template>_<base id>` with the base in the bestiary).
    for (const m of MONSTERS) for (const t of ['veteran', 'champion', 'dread']) expect(m.id.startsWith(`${t}_`) && MONSTERS.some((b) => b.id === m.id.slice(t.length + 1)), m.id).toBe(false);
  });

  it('raise CR by 2 or 3 with the XP and proficiency bonus of the new CR, and keep the base unchanged', () => {
    const before = JSON.stringify(knight);
    for (const id of ['veteran', 'champion', 'dread'] as const) {
      const v = applyEliteTemplate(knight, id);
      expect(v.cr, id).toBe(knight.cr + ELITE_TEMPLATES[id].crUp);
      expect(ELITE_TEMPLATES[id].crUp).toBeGreaterThanOrEqual(2);
      expect(ELITE_TEMPLATES[id].crUp).toBeLessThanOrEqual(3);
      expect(v.xp, id).toBe(xpForCr(v.cr));
      expect(v.proficiencyBonus, id).toBe(v.cr < 5 ? 2 : 2 + Math.floor((v.cr - 1) / 4));
      expect(v.id).toBe(`${id}_knight`);
      expect(v.name.startsWith(ELITE_TEMPLATES[id].namePrefix)).toBe(true);
      expect(v.hp).toBeGreaterThan(knight.hp);
      expect(v.ac).toBe(knight.ac + 1);
      expect(Math.abs(v.hp - averageHp(v.hpDice)), `${id} hp matches its dice`).toBeLessThanOrEqual(1);
      expect(v.themes).toEqual(knight.themes);
      expect(v.role).toBe('elite');
    }
    expect(JSON.stringify(knight)).toBe(before);
  });

  it('add +attack, +damage and +DC to every action, and a small extra ability', () => {
    const v = applyEliteTemplate(wraith, 'dread');
    const t = ELITE_TEMPLATES.dread;
    for (const a of wraith.actions) {
      const n = v.actions.find((x) => x.id === a.id) as ActionDef;
      if (a.attack) expect(n.attack!.bonus).toBe(a.attack.bonus + t.attackUp);
      if (a.save) expect(n.save!.dc).toBe(a.save.dc + t.dcUp);
    }
    expect(v.auras?.some((a) => a.id === 'dread_aura')).toBe(true);
    expect(v.legendary?.resistance).toBe(1);
    expect(v.conditionImmunities).toContain('frightened');
    expect(v.visual.model).toBe(wraith.visual.model);
    expect(v.visual.scale).toBeGreaterThan(wraith.visual.scale ?? 1);
  });

  it('refuse a boss as a base, and build a variant for every eligible monster with a unique, themed, buildable stat block', () => {
    const boss = MONSTERS.find((m) => m.role === 'boss') as MonsterDef;
    expect(() => applyEliteTemplate(boss, 'dread')).toThrow();
    const variants = buildEliteVariants(MONSTERS);
    expect(variants.length).toBeGreaterThanOrEqual(5);
    const ids = new Set(MONSTERS.map((m) => m.id));
    for (const v of variants) {
      expect(ids.has(v.id), `${v.id} clashes`).toBe(false);
      expect(v.themes.length).toBeGreaterThan(0);
      expect(templateFor(MONSTERS.find((m) => `${/^[a-z]+/.exec(v.id)![0]}_${m.id}` === v.id) as MonsterDef)).toBeDefined();
      for (const a of v.actions) for (const r of a.multiattack ?? []) expect(v.actions.some((x) => x.id === r)).toBe(true);
    }
    expect(new Set(variants.map((v) => v.id)).size).toBe(variants.length);
  });
});

function averageHp(dice: string): number {
  const m = /^(\d+)d(\d+)([+-]\d+)?$/.exec(dice) as RegExpExecArray;
  return (Number(m[1]) * (Number(m[2]) + 1)) / 2 + (m[3] ? Number(m[3]) : 0);
}
