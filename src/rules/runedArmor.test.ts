import { describe, expect, it } from 'vitest';
import type { Creature, GameEvent, GridPos, PlayerCharacter } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { MAGIC_ITEMS, ORIGINAL_ITEM_IDS } from '../data/magicItems';
import { SPELLS } from '../data/spells';
import { RUNE_ARMOR_BASES, RUNE_ARMOR_CHARGES, RUNE_ARMOR_SPELLS, armorLootWeight, runeArmorBonuses, runeArmorPoolKey, runedArmorId, type RuneArmorSpell } from '../data/runedArmor';
import { Rng } from '../core/rng';
import { buildFromPreset, createCharacter, computeAc, enterFloor, longRest, shopStock, syncFromCreature, toCreature, wondersAt } from './character';
import { FIGHTER } from './classes';
import { runAiTurn } from './ai';
import { createCombat } from './combat';
import { getItem } from './items';
import { instantiateMonster } from './monster';
import { makeCondition } from './conditions';
import { previewRest } from './restPreview';
import { ScriptedRng } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

const arena = createOpenRoomNav(16, 9);
const HERO_AT: GridPos = { x: 3, y: 4 };
const beast = MONSTERS.find((m) => m.type === 'beast')!.id;

const fighter = (): PlayerCharacter => createCharacter(buildFromPreset(FIGHTER.presets[0]!, 'criminal'));
const armored = (pc: PlayerCharacter, id: string): PlayerCharacter => ({ ...pc, inventory: [...pc.inventory, { itemId: id, quantity: 1 }], equipped: { ...pc.equipped, armor: id }, attuned: [id] });
const spell = (buff: string, level?: number): RuneArmorSpell => RUNE_ARMOR_SPELLS.find((r) => r.buff === buff && (level === undefined || r.level === level))!;
const idOf = (base: string, buff: string, bonus: number): string => runedArmorId(base, spell(buff), bonus);

function begin(pc: PlayerCharacter, foes = 1): { h: Creature; foes: Creature[]; events: GameEvent[]; log: string[] } {
  const h = toCreature(pc, HERO_AT);
  h.maxHp = h.hp = 100;
  const fs = Array.from({ length: foes }, (_, i) => {
    const c = instantiateMonster(MONSTERS.find((m) => m.id === beast)!, `f${i}`, { x: 9, y: 3 + i });
    return c;
  });
  const combat = createCombat([h, ...fs], arena, new ScriptedRng(5), {});
  const events = combat.begin();
  const log = events.filter((e) => e.type === 'log').map((e) => (e as { text: string }).text);
  return { h, foes: fs, events, log };
}

describe('runed armor items', () => {
  const runed = MAGIC_ITEMS.filter((i) => i.id.startsWith('runedarmor_'));

  it('has only abjuration and illusion spells, none of the dropped ones', () => {
    for (const r of RUNE_ARMOR_SPELLS) expect(['abjuration', 'illusion'], r.spellId).toContain(SPELLS.find((s) => s.id === r.spellId)!.school);
    const ids = RUNE_ARMOR_SPELLS.map((r) => r.spellId);
    for (const dropped of ['shield', 'invisibility', 'sanctuary', 'stoneskin', 'globe_of_invulnerability']) expect(ids).not.toContain(dropped);
  });

  it('builds every base x spell x bonus within the weight caps, as ORIGINAL attunement items with the table of tiers', () => {
    let n = 0;
    for (const r of RUNE_ARMOR_SPELLS) for (const { id, weight } of RUNE_ARMOR_BASES) for (const bonus of runeArmorBonuses(r, weight)) {
      const item = getItem(runedArmorId(id, r, bonus))!;
      expect(item, runedArmorId(id, r, bonus)).toBeDefined();
      expect(item.attunement).toBe(true);
      expect(ORIGINAL_ITEM_IDS.has(item.id)).toBe(true);
      expect(item.armor).toEqual(getItem(id)!.armor);
      expect(item.passives).toContainEqual({ type: 'acBonus', amount: bonus });
      n++;
    }
    expect(runed).toHaveLength(n);
    expect(n).toBe(174);
    expect(getItem(idOf('studded_leather', 'blur', 1))!.name).toBe('+1 Runed Studded Leather Armor of Blur');
    expect(getItem(idOf('studded_leather', 'blur', 1))!.description).toBe('Each fight, casts Blur on you. 4 charges per floor.');
    expect(getItem(idOf('leather', 'armor_of_agathys_3', 2))!.name).toBe('+2 Runed Leather Armor of Armor of Agathys (level 3)');
  });

  it('keeps heavy armor weak: +1 and an uncommon spell only; medium up to +2 and a rare spell', () => {
    const rank = ['common', 'uncommon', 'rare', 'veryRare', 'legendary'];
    for (const base of ['chain_mail', 'splint', 'plate']) {
      const items = runed.filter((i) => i.baseId === base);
      expect(items.length).toBeGreaterThan(0);
      for (const i of items) {
        expect(i.rarity, i.id).toBe('uncommon');
        expect(i.passives).toContainEqual({ type: 'acBonus', amount: 1 });
      }
    }
    for (const base of ['hide', 'chain_shirt', 'scale_mail', 'breastplate', 'half_plate']) {
      for (const i of runed.filter((x) => x.baseId === base)) {
        expect(rank.indexOf(i.rarity!), i.id).toBeLessThanOrEqual(rank.indexOf('veryRare'));
        const bonus = (i.passives!.find((p) => p.type === 'acBonus') as { amount: number }).amount;
        const r = i.passives!.find((p) => p.type === 'runedArmor') as { buff: string };
        expect(bonus, i.id).toBeLessThanOrEqual(2);
        expect(['uncommon', 'rare'], i.id).toContain(spell(r.buff).rarity);
      }
    }
    expect(runed.some((i) => i.baseId === 'padded' && i.rarity === 'veryRare')).toBe(true);
    expect(runed.filter((i) => i.rarity === 'legendary').every((i) => ['padded', 'leather', 'studded_leather'].includes(i.baseId!))).toBe(true);
  });

  it('is found in chests by rarity and never sold; lighter armor is drawn more often', () => {
    expect(wondersAt(4).some((i) => i.id.startsWith('runedarmor_'))).toBe(true);
    for (const d of [1, 4, 9, 15, 20]) expect(shopStock(d).some((i) => i.id.startsWith('runedarmor_'))).toBe(false);
    expect(armorLootWeight('leather')).toBeGreaterThan(armorLootWeight('scale_mail'));
    expect(armorLootWeight('scale_mail')).toBeGreaterThan(armorLootWeight('plate'));
    expect(armorLootWeight('hide')).toBe(armorLootWeight('leather'));
    expect(armorLootWeight('chain_shirt')).toBe(armorLootWeight('padded'));
  });
});

describe('runed armor in a fight', () => {
  it('switches its spell on as the fight starts, spends a charge, logs it and gives +N AC', () => {
    const id = idOf('studded_leather', 'blur', 1);
    const pc = armored(fighter(), id);
    const key = runeArmorPoolKey(id);
    const { h, log } = begin(pc);
    expect(h.resources[key]).toMatchObject({ current: RUNE_ARMOR_CHARGES - 1, max: 4, refresh: 'floor' });
    expect(h.resources['_blur']).toBeDefined();
    expect(h.resources['_concentration']).toBeUndefined();
    expect(log).toContain('Runed armor: Blur');
    expect(h.actions.some((a) => a.name.includes('Blur'))).toBe(false);
    expect(computeAc(pc)).toBe(computeAc({ ...pc, equipped: { ...pc.equipped, armor: 'studded_leather' } }) + 1);
  });

  it('does nothing with no charges left, or when the armor is not attuned', () => {
    const id = idOf('leather', 'blur', 1);
    const pc = armored(fighter(), id);
    const empty = { ...pc, resources: { ...pc.resources, [runeArmorPoolKey(id)]: { name: 'x', current: 0, max: 4, refresh: 'floor' as const } } };
    const a = begin(empty);
    expect(a.h.resources['_blur']).toBeUndefined();
    expect(a.log.some((t) => t.startsWith('Runed armor'))).toBe(false);
    const b = begin({ ...pc, attuned: [] });
    expect(b.h.resources['_blur']).toBeUndefined();
  });

  it('puts each spell on the hero', () => {
    const run = (buff: string, base = 'padded', bonus = 1): ReturnType<typeof begin> => begin(armored(fighter(), idOf(base, buff, bonus)));
    expect(run('blade_ward').h.resources['_bladeWard']).toBeDefined();
    const faith = run('shield_of_faith');
    expect(faith.h.ac).toBe(computeAc(armored(fighter(), idOf('padded', 'shield_of_faith', 1))) + 2);
    expect(run('protection').h.resources['_ward_undead']).toBeDefined();
    const ag = run('armor_of_agathys');
    expect(ag.h.tempHp).toBe(5);
    expect(ag.h.resources['_retaliate']!.name).toBe('5:cold:Armor of Agathys');
    const ag3 = begin(armored(fighter(), runedArmorId('leather', spell('armor_of_agathys_3'), 1)));
    expect(ag3.h.tempHp).toBe(15);
    expect(ag3.h.resources['_retaliate']!.name).toBe('15:cold:Armor of Agathys');
    expect(run('mirror_image').h.resources['_mirror']!.current).toBe(3);
    const aid = run('aid');
    expect(aid.h.maxHp).toBe(105);
    expect(aid.h.hp).toBe(105);
    const pe = run('protection_from_energy');
    expect(pe.h.resistances.some((t) => ['acid', 'cold', 'fire', 'lightning', 'thunder'].includes(t))).toBe(true);
    const gi = run('greater_invisibility', 'padded', 2);
    expect(gi.h.resources['_attackAdv']).toBeDefined();
    expect(gi.h.resources['_blur']).toBeDefined();
    expect(gi.h.resources['_unseen']).toBeDefined();
    expect(run('death_ward', 'padded', 2).h.resources['_deathWard']).toBeDefined();
    const fm = run('freedom_of_movement', 'padded', 2);
    expect(fm.h.conditionImmunities).toEqual(expect.arrayContaining(['paralyzed', 'restrained']));
  });

  it('lasts the fight only: the spell is not kept by the hero afterwards, the charge is', () => {
    const id = idOf('padded', 'aid', 1);
    const pc = armored(fighter(), id);
    const { h } = begin(pc);
    const after = syncFromCreature(pc, h);
    expect(after.resources[runeArmorPoolKey(id)]!.current).toBe(3);
    expect(after.resources['_armorRune']).toBeUndefined();
    expect(after.hp).toBeLessThanOrEqual(after.maxHp);
  });

  it('Blade Ward takes a d4 from attack rolls against the hero (a 4 turns a hit into a miss)', () => {
    const bonus = (ward: boolean): { hit: boolean; log: string[] } => {
      const pc = ward ? armored(fighter(), idOf('padded', 'blade_ward', 1)) : fighter();
      const h = toCreature(pc, HERO_AT);
      const foe = instantiateMonster(MONSTERS.find((m) => m.id === beast)!, 'f0', { x: 4, y: 4 });
      const atk = foe.actions.find((a) => a.attack && a.targeting.kind === 'creature')!;
      h.ac = 15 + atk.attack!.bonus;
      h.maxHp = h.hp = 300;
      const rng = new ScriptedRng(3);
      const combat = createCombat([h, foe], arena, rng, {});
      combat.begin();
      for (let i = 0; i < 40 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
      combat.execute({ type: 'endTurn' });
      rng.queue = [15, 4];
      const ev = runAiTurn(combat, arena);
      const roll = ev.find((e) => e.type === 'attackRoll') as { outcome: string } | undefined;
      return { hit: roll?.outcome === 'hit', log: [] };
    };
    expect(bonus(false).hit).toBe(true);
    expect(bonus(true).hit).toBe(false);
  });
});

describe('runed armor charges', () => {
  it('refill on a new floor; a long rest gives 1d4 (capped); the rest preview says so', () => {
    const id = idOf('leather', 'blur', 1);
    const key = runeArmorPoolKey(id);
    const pc = armored(fighter(), id);
    const { h } = begin(pc);
    const after = syncFromCreature(pc, h);
    const spent = { ...after, resources: { ...after.resources, [key]: { ...after.resources[key]!, current: 1 } } };
    for (const seed of [1, 2, 3, 4, 5]) {
      const roll = new Rng(seed).int(1, 4);
      expect(longRest(spent, new Rng(seed)).resources[key]!.current).toBe(Math.min(4, 1 + roll));
    }
    expect(longRest({ ...spent, resources: { ...spent.resources, [key]: { ...spent.resources[key]!, current: 3 } } }, new Rng(3)).resources[key]!.current).toBeLessThanOrEqual(4);
    expect(enterFloor(spent).resources[key]!.current).toBe(4);
    expect(previewRest(spent, null, 'long', { shortRestsLeft: 3 }).gains.some((g) => g.includes('Runed armor: Blur') && g.includes('+1d4 charges'))).toBe(true);
  });
});

describe('Confusion at the start of a turn (startTurn d10)', () => {
  /** A confused beast next to the hero; the d10 is scripted. Returns the log of the beast's turn. */
  function confused(roll: number): { log: string[]; heroHp: number; moved: boolean } {
    const h = toCreature(fighter(), HERO_AT);
    h.maxHp = h.hp = 300;
    const foe = instantiateMonster(MONSTERS.find((m) => m.id === beast)!, 'f0', { x: 4, y: 4 });
    foe.conditions.push(makeCondition('confused', null));
    foe.abilities = { ...foe.abilities };
    const rng = new ScriptedRng(9);
    const combat = createCombat([h, foe], arena, rng, {});
    combat.begin();
    for (let i = 0; i < 40 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
    const from = { ...foe.pos };
    rng.queue = [roll];
    const events = combat.execute({ type: 'endTurn' });
    return { log: events.filter((e) => e.type === 'log').map((e) => (e as { text: string }).text), heroHp: h.hp, moved: foe.pos.x !== from.x || foe.pos.y !== from.y };
  }

  it('9 and 10 act normally', () => {
    for (const r of [9, 10]) expect(confused(r).log.some((t) => t.includes('shakes it off'))).toBe(true);
  });
  it('2 to 6 does nothing', () => {
    for (const r of [2, 6]) {
      const o = confused(r);
      expect(o.log.some((t) => t.includes('confused and does nothing'))).toBe(true);
      expect(o.heroHp).toBe(300);
    }
  });
  it('7 and 8 strike a creature in reach', () => {
    for (const r of [7, 8]) expect(confused(r).log.some((t) => t.includes('lashes out'))).toBe(true);
  });
  it('1 stumbles off in a random direction', () => {
    expect(confused(1).log.some((t) => t.includes('stumbles off'))).toBe(true);
  });
});
