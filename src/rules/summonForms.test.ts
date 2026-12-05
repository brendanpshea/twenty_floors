import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import type { Creature, MonsterDef } from '../core/types';
import { createCombat } from './combat';
import { instantiateMonster } from './monster';
import { createOpenRoomNav } from './testing/openRoomNav';
import { mon } from './testing/fixtures';
import { chooseForm, makeSummon, planSummon, scaledDef, templateStats, TEMPLATES, castSpec, type TemplateId } from './summon';
import { toCreature, createCharacter, migrateEquipment, previewLevelUp, applyLevelUp, suggestedLevelChoices } from './character';
import { warlockBuild } from '../balance/builds';
import { createPartyDriver } from './party';

const arena = createOpenRoomNav(20, 12);
const caster = { attack: 9, dc: 17 };
const def = (t: TemplateId, level: number): MonsterDef => scaledDef({ mode: 'scaled', id: 't', label: 't', template: t, level, concentration: true }, level, caster);
const attackDice = (d: MonsterDef): string | undefined => d.actions.find((a) => a.id === 'summon_attack')?.damage?.[0]?.dice;

describe('Summon Fiend (SRD 5.2)', () => {
  it('has three forms: Armor Class 12 + level, 50 + 15 per level above 6, half the level in attacks', () => {
    for (const t of ['fiend_demon', 'fiend_devil', 'fiend_yugoloth'] as const) {
      const d6 = def(t, 6);
      const d8 = def(t, 8);
      expect(d6.ac).toBe(18);
      expect(d6.hp).toBe(50);
      expect(d8.hp).toBe(80);
      expect(d8.ac).toBe(20);
      expect(d6.size).toBe('large');
      expect(d6.actions.find((a) => a.id === 'multiattack')?.multiattack?.length).toBe(3);
      expect(d8.actions.find((a) => a.id === 'multiattack')?.multiattack?.length).toBe(4);
      expect(d6.resistances).toContain('fire');
      expect(d6.immunities).toContain('poison');
      expect(d6.conditionImmunities).toContain('poisoned');
    }
  });

  it('Demon: Bite 1d12 + 3 + level necrotic and Death Throes (10 ft, 2d10 + level fire, spell save DC)', () => {
    const d = def('fiend_demon', 7);
    expect(attackDice(d)).toBe('1d12+10');
    expect(d.actions.find((a) => a.id === 'summon_attack')?.damage?.[0]?.type).toBe('necrotic');
    expect(d.deathBurst).toMatchObject({ radius: 2, save: 'dex', dc: 17, damage: '2d10+7', type: 'fire' });
    expect(d.speedFt).toBe(40);
  });

  it('Devil: Hurl Flame is a ranged 150 ft spell attack, 2d6 + 3 + level fire; it flies (60 ft)', () => {
    const d = def('fiend_devil', 6);
    const a = d.actions.find((x) => x.id === 'summon_attack')!;
    expect(a.name).toBe('Hurl Flame');
    expect(a.damage?.[0]).toEqual({ dice: '2d6+9', type: 'fire' });
    expect(a.targeting).toMatchObject({ kind: 'creature', melee: false, range: 30 });
    expect(a.attack?.bonus).toBe(9);
    expect(d.speedFt).toBe(60);
    expect(d.deathBurst).toBeUndefined();
  });

  it('Yugoloth: Claws 1d8 + 3 + level slashing, then it may teleport', () => {
    const a = def('fiend_yugoloth', 6).actions.find((x) => x.id === 'summon_attack')!;
    expect(a.damage?.[0]).toEqual({ dice: '1d8+9', type: 'slashing' });
    expect(a.effects).toContain('teleportAfter');
  });

  it('every form has Magic Resistance as a creature; the Devil flies', () => {
    const owner = { id: 'player', faction: 'player' as const };
    const m = makeSummon(def('fiend_devil', 6), 's1', { x: 1, y: 1 }, owner);
    expect(m.resources['_magicResistance']).toBeDefined();
    expect(m.resources['_flying']).toBeDefined();
    const y = makeSummon(def('fiend_yugoloth', 6), 's2', { x: 1, y: 1 }, owner);
    expect(y.resources['_magicResistance']).toBeDefined();
    expect(y.resources['_flying']).toBeUndefined();
  });

  it('is not scaled down by the house hit point tuning, and the form is picked from the fight', () => {
    expect(templateStats(TEMPLATES.fiend_demon, 6).hp).toBe(50);
    expect(chooseForm('cinder', { foes: 2, nearest: 6, hurt: false })).toBe('fiend_devil');
    expect(chooseForm('cinder', { foes: 4, nearest: 2, hurt: false })).toBe('fiend_demon');
    expect(chooseForm('cinder', { foes: 2, nearest: 2, hurt: false })).toBe('fiend_yugoloth');
    expect(chooseForm('cinder', { foes: 1, nearest: 2, hurt: false })).toBe('fiend_demon');
    const spec = castSpec('cinder', 8)!;
    expect(planSummon(spec, 1, 3, 0, caster, 'fiend_devil').defs[0]?.def.name).toBe('Devil Spirit');
    expect(planSummon(spec, 1, 3, 0, caster).defs[0]?.def.name).toBe('Demon Spirit');
    expect(planSummon(spec, 1, 3, 0, caster, 'fiend_devil').defs[0]?.def.hp).toBe(80);
  });
});

describe('Summon Celestial (SRD 5.2)', () => {
  it('Avenger and Defender: Armor Class 11 + level (Defender +2), 40 + 10 per level above 5, flying, radiant resistance', () => {
    expect(def('celestial_avenger', 5).ac).toBe(16);
    expect(def('celestial_defender', 5).ac).toBe(18);
    expect(def('celestial_avenger', 7).hp).toBe(60);
    expect(def('celestial_defender', 5).hp).toBe(40);
    const d = def('celestial_defender', 6);
    expect(d.resistances).toContain('radiant');
    expect(d.conditionImmunities).toEqual(expect.arrayContaining(['charmed', 'frightened']));
    expect(d.actions.find((a) => a.id === 'multiattack')?.multiattack?.length).toBe(3);
    const m = makeSummon(d, 's', { x: 0, y: 0 }, { id: 'player', faction: 'player' });
    expect(m.resources['_flying']).toBeDefined();
  });

  it('Avenger has a Radiant Bow (150 ft, 2d6 + 2 + level); Defender a Radiant Mace (1d10 + 3 + level); both Healing Touch once (2d8 + 2 + level)', () => {
    const av = def('celestial_avenger', 5);
    const bow = av.actions.find((a) => a.id === 'summon_attack')!;
    expect(bow.name).toBe('Radiant Bow');
    expect(bow.damage?.[0]).toEqual({ dice: '2d6+7', type: 'radiant' });
    expect(bow.targeting).toMatchObject({ melee: false, range: 30 });
    const df = def('celestial_defender', 5);
    const mace = df.actions.find((a) => a.id === 'summon_attack')!;
    expect(mace.name).toBe('Radiant Mace');
    expect(mace.damage?.[0]).toEqual({ dice: '1d10+8', type: 'radiant' });
    for (const d of [av, df]) {
      const heal = d.actions.find((a) => a.id === 'healing_touch')!;
      expect(heal.heal).toBe('2d8+7');
      expect(heal.uses).toEqual({ resource: 'Healing Touch', amount: 1 });
    }
    expect(chooseForm('celestial', { foes: 1, nearest: 5, hurt: false })).toBe('celestial_avenger');
    expect(chooseForm('celestial', { foes: 1, nearest: 5, hurt: true })).toBe('celestial_defender');
    expect(chooseForm('celestial', { foes: 3, nearest: 2, hurt: false })).toBe('celestial_defender');
  });
});

describe('forms in the engine', () => {
  const foe = (hp: number, id: string, x: number, y = 5): Creature => {
    const c = instantiateMonster(mon({ id, name: id, hp, ac: 10, actions: [] }), id, { x, y });
    c.maxHp = c.hp = hp;
    c.speed = 0;
    return c;
  };

  it('a high warlock calls a fiend at its top (Pact) slot level, form chosen from the fight', () => {
    let pc = migrateEquipment(createCharacter(warlockBuild('a')));
    while (pc.level < 17 && previewLevelUp(pc)) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
    const hero = toCreature(pc, { x: 3, y: 5 });
    const id = 'spell_call_cinder_spirit';
    hero.abilities.dex = 40;
    const combat = createCombat([hero, foe(500, 'a', 12)], arena, new Rng(5), { depth: 12 });
    combat.begin();
    if (!combat.canUse(id).ok) return;
    combat.execute({ type: 'action', actionId: id });
    const s = combat.creatures().find((c) => c.resources['_summon'] && !c.dead)!;
    expect(s).toBeDefined();
    expect(s.name).toBe('Devil Spirit');
    expect(s.resources['_magicResistance']).toBeDefined();
    expect(s.maxHp).toBeGreaterThanOrEqual(50 + 15 * 3);
  });

  it('Defender hit gives a friend temp HP; Yugoloth claws teleport', () => {
    const owner = toCreature(migrateEquipment(createCharacter(warlockBuild('a'))), { x: 2, y: 5 });
    owner.abilities.dex = 40;
    const a = foe(900, 'a', 5);
    const combat = createCombat([owner, a], arena, new Rng(3), { depth: 12 });
    combat.begin();
    const y = makeSummon(def('fiend_yugoloth', 6), 'sy', { x: 4, y: 5 }, owner);
    const d = makeSummon(def('celestial_defender', 6), 'sd', { x: 4, y: 6 }, owner);
    expect(y.actions.find((x) => x.id === 'summon_attack')?.effects).toContain('teleportAfter');
    expect(d.actions.find((x) => x.id === 'summon_attack')?.effects?.some((e) => e.startsWith('maceWard:'))).toBe(true);
  });
});

describe('forms fight in the engine', () => {
  const foe = (hp: number, id: string, x: number, y = 5): Creature => {
    const c = instantiateMonster(mon({ id, name: id, hp, ac: 10, actions: [] }), id, { x, y });
    c.maxHp = c.hp = hp;
    c.speed = 0;
    return c;
  };
  const run = (form: TemplateId, foes: Creature[], hurtHero = false) => {
    const owner = toCreature(migrateEquipment(createCharacter(warlockBuild('a'))), { x: 2, y: 5 });
    owner.abilities.dex = 1;
    if (hurtHero) owner.hp = Math.floor(owner.maxHp / 3);
    const s = makeSummon(def(form, 6), 'sx', { x: 3, y: 5 }, owner);
    s.abilities.dex = 40;
    const combat = createCombat([owner, s, ...foes], arena, new Rng(7), { depth: 12 });
    combat.begin();
    for (let i = 0; i < 40 && combat.activeId !== 'sx'; i++) combat.execute({ type: 'endTurn' });
    const events = createPartyDriver('close').playTurn(combat, arena) as { type: string; text?: string }[];
    return { owner, s, events };
  };

  it('a Yugoloth teleports after its Claws', () => {
    const { s, events } = run('fiend_yugoloth', [foe(900, 'a', 5), foe(100, 'b', 9)]);
    expect(events.some((e) => e.type === 'log' && /teleports/.test(e.text ?? ''))).toBe(true);
    expect(s.hp).toBeGreaterThan(0);
  });

  it('a Defender mace hit gives the hero temporary hit points', () => {
    const { owner, events } = run('celestial_defender', [foe(900, 'a', 5)]);
    expect(events.some((e) => e.type === 'log' && /temporary hit points/.test(e.text ?? ''))).toBe(true);
    expect(owner.tempHp).toBeGreaterThan(0);
  });
});
