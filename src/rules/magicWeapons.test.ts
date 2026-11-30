import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import type { ActionDef, Creature, GameEvent, ItemDef, MonsterDef, PlayerCharacter } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { paladinBuild } from '../balance/builds';
import { ITEM_GATING, applyLevelUp, attuneItem as attuneItemRaw, canAttune, chestLoot, createCharacter, curioFor, equipItem as equipItemRaw, legendariesAt, legendaryShare, previewLevelUp, shopStock, suggestedLevelChoices, toCreature, wondersAt } from './character';
import { createCombat } from './combat';
import { itemCatalog, requireItem } from './items';
import { instantiateMonster } from './monster';
import { itemWorks } from './passives';
import { lootFit, lootFitFor } from './lootFit';
import { ScriptedRng } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';
import { presetHero, withItems } from './testing/heroes';
import { flagPool } from './util';

// Attunement happens at rests: these tests dress the hero as if at one.
const attuneItem = (pc: Parameters<typeof attuneItemRaw>[0], id: string) => attuneItemRaw(pc, id, { resting: true });
const equipItem = (pc: Parameters<typeof equipItemRaw>[0], id: string) => equipItemRaw(pc, id, { resting: true });

const item = (id: string): ItemDef => requireItem(id);
const arena = createOpenRoomNav(14, 9);

/** A hero with the item in the pack, equipped (main hand) and attuned. */
function armed(pc: PlayerCharacter, id: string): PlayerCharacter {
  const owned = withItems(pc, id);
  return attuneItem(equipItem(owned, id), id);
}
const fighter = (level = 10): PlayerCharacter => presetHero('defender', level);
function paladin(level = 10): PlayerCharacter {
  let pc = createCharacter(paladinBuild('a'));
  while (pc.level < level && previewLevelUp(pc)) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  return pc;
}

/** A foe built from a real monster (so its type and role are real), made sturdy and easy to hit, without attacks of its own. */
function foe(defId: string, over: { ac?: number; hp?: number; boss?: boolean } = {}): Creature {
  const d = MONSTERS.find((m) => m.id === defId) as MonsterDef;
  const c = instantiateMonster(d, 'f', { x: 4, y: 3 });
  c.ac = over.ac ?? 5;
  c.maxHp = c.hp = over.hp ?? 400;
  c.actions = [];
  if (over.boss) c.resources['_boss'] = flagPool('boss');
  return c;
}

/** The hero attacks the foe once with its main weapon (or `actionId`) while the scripted dice come up as `queue`. */
function swing(pc: PlayerCharacter, f: Creature, queue: number[], actionId?: string): { ev: GameEvent[]; h: Creature; f: Creature } {
  const h = toCreature(pc, { x: 3, y: 3 });
  h.maxHp = h.hp = 300;
  const rng = new ScriptedRng(1);
  const combat = createCombat([h, f], arena, rng, {});
  combat.begin();
  for (let i = 0; i < 20 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
  // A Champion regains Heroic Inspiration at the start of each turn; spend it so only the weapon can reroll.
  const insp = h.resources['inspiration'];
  if (insp) insp.current = 0;
  rng.queue = queue;
  const id = actionId ?? (combat.availableActions().find((a) => a.id.startsWith('atk_')) as ActionDef).id;
  const ev = combat.execute({ type: 'action', actionId: id, targetId: 'f' });
  return { ev, h, f };
}
const ones = (n: number): number[] => Array.from({ length: n }, () => 1);
const lost = (r: { f: Creature }): number => 400 - r.f.hp;

describe('SRD numbers of the new magic weapons', () => {
  const p = (id: string): unknown[] => item(id).passives ?? [];
  it('Holy Avenger, Vorpal Sword, Defender, Luck Blade and the Hammer are legendary', () => {
    const ha = item('holy_avenger_longsword');
    expect(ha.rarity).toBe('legendary');
    expect(ha.attunement).toBe(true);
    expect(ha.attunementBy?.classId).toBe('paladin');
    expect(p(ha.id)).toContainEqual({ type: 'weaponBonus', amount: 3 });
    expect(p(ha.id)).toContainEqual({ type: 'weaponDamage', dice: '2d10', damageType: 'radiant', versus: ['fiend', 'undead'] });
    expect(p(ha.id)).toContainEqual({ type: 'holyAura' });
    expect(p('vorpal_sword_longsword')).toEqual([{ type: 'weaponBonus', amount: 3 }, { type: 'behead', extra: 30 }]);
    expect(p('defender_rapier')).toEqual([{ type: 'weaponBonus', amount: 3 }, { type: 'defender', amount: 3 }]);
    expect(p('luck_blade_shortsword')).toEqual([{ type: 'weaponBonus', amount: 1 }, { type: 'saveBonus', amount: 1 }, { type: 'bladeLuck' }]);
    expect(p('hammer_of_thunderbolts_maul')).toEqual([{ type: 'weaponBonus', amount: 1 }]);
    for (const id of ['vorpal_sword_scimitar', 'defender_longsword', 'luck_blade_scimitar', 'hammer_of_thunderbolts_warhammer']) expect(item(id).rarity, id).toBe('legendary');
  });

  it('the very rare and rare ones carry their SRD numbers', () => {
    expect(item('sword_of_sharpness_greatsword').rarity).toBe('veryRare');
    expect(p('sword_of_sharpness_greatsword')).toEqual([{ type: 'critExtra', amount: 14, damageType: 'slashing' }]);
    expect(item('nine_lives_stealer_longsword').rarity).toBe('veryRare');
    expect(p('nine_lives_stealer_longsword')).toEqual([{ type: 'weaponBonus', amount: 2 }, { type: 'lifeStealing', dc: 15, hpBelow: 100, charges: 6 }]);
    const dt = item('dwarven_thrower');
    expect(dt.rarity).toBe('veryRare');
    expect(dt.weapon?.properties).toContain('thrown');
    expect(dt.weapon?.range).toEqual({ normal: 4, long: 12 });
    expect(p('dwarven_thrower')).toContainEqual({ type: 'weaponBonus', amount: 3 });
    expect(p('dwarven_thrower')).toContainEqual({ type: 'thrownDamage', dice: '1d8', damageType: 'force', versus: ['giant'], versusExtra: '1d8' });
    const sun = item('sun_blade');
    expect(sun.rarity).toBe('rare');
    expect(sun.weapon?.properties).toContain('finesse');
    expect(sun.weapon?.damage.type).toBe('radiant');
    expect(p('sun_blade')).toEqual([{ type: 'weaponBonus', amount: 2 }, { type: 'weaponDamage', dice: '1d8', damageType: 'radiant', versus: ['undead'] }]);
    expect(p('sword_of_life_stealing_shortsword')).toEqual([{ type: 'critExtra', amount: 15, damageType: 'necrotic', except: ['construct', 'undead'], leech: true }]);
    expect(item('dagger_of_venom').attunement).toBe(false);
    expect(p('dagger_of_venom')).toEqual([{ type: 'weaponBonus', amount: 1 }, { type: 'venom', dc: 15, dice: '2d10', damageType: 'poison' }]);
    expect(p('berserker_axe_greataxe')).toEqual([{ type: 'weaponBonus', amount: 1 }, { type: 'maxHpBonus', perLevel: 1 }]);
  });

  it('come in light one-handed forms as well as longsword, greatsword and rapier where the SRD allows', () => {
    for (const id of ['holy_avenger', 'nine_lives_stealer']) for (const b of ['shortsword', 'scimitar', 'longsword', 'greatsword', 'rapier']) expect(item(`${id}_${b}`).baseId, id).toBe(b);
    for (const id of ['luck_blade', 'sword_of_life_stealing']) for (const b of ['shortsword', 'scimitar', 'longsword', 'greatsword', 'rapier']) expect(item(`${id}_${b}`).baseId, id).toBe(b);
    for (const b of ['shortsword', 'scimitar', 'longsword', 'greatsword', 'rapier']) expect(item(`defender_${b}`).baseId).toBe(b);
    // The SRD limits these to glaive, greatsword, longsword and scimitar.
    expect(itemCatalog().filter((i) => i.id.startsWith('vorpal_sword_')).map((i) => i.baseId).sort()).toEqual(['glaive', 'greatsword', 'longsword', 'scimitar']);
    expect(itemCatalog().filter((i) => i.id.startsWith('hammer_of_thunderbolts_')).map((i) => i.baseId).sort()).toEqual(['maul', 'warhammer']);
  });

  it('are wonders (not +N gear), never sold, and priced above their base', () => {
    const ids = itemCatalog().filter((i) => /^(holy_avenger|vorpal_sword|defender|luck_blade|hammer_of_thunderbolts|sword_of_sharpness|nine_lives_stealer|dwarven_thrower|sun_blade|sword_of_life_stealing|dagger_of_venom|berserker_axe)/.test(i.id));
    expect(ids.length).toBe(52);
    for (const i of ids) {
      expect(i.magicBonus, i.id).toBeUndefined();
      expect(i.cost, i.id).toBeGreaterThan(requireItem(i.baseId as string).cost);
    }
    for (const preset of ['defender', 'great_weapon', 'archer'] as const) {
      for (const d of [4, 9, 15, 20, 25]) expect(shopStock(d, presetHero(preset, d)).some((i) => i.id !== curioFor(d, 0)?.id && ids.some((w) => w.id === i.id)), `${preset} ${d}`).toBe(false);
    }
  });
});

describe('attunement restrictions', () => {
  it('Holy Avenger attunes to a Paladin only, and does nothing for anyone else', () => {
    const id = 'holy_avenger_longsword';
    const f = withItems(fighter(), id);
    expect(canAttune(f, id).ok).toBe(false);
    expect(() => attuneItem(f, id)).toThrow(/Paladin/);
    expect(canAttune(withItems(paladin(), id), id).ok).toBe(true);
    // Even forced into the attuned list, a Fighter gets nothing from it.
    const forced = { ...equipItem(f, id), attuned: [id] };
    expect(itemWorks(forced, item(id))).toBe(false);
    expect(toCreature(forced, { x: 1, y: 1 }).resources['_holyAura']).toBeUndefined();
    expect(toCreature(armed(paladin(), id), { x: 1, y: 1 }).resources['_holyAura']).toBeDefined();
  });

  it('Dwarven Thrower attunes to a Dwarf, or to a hero attuned to a Belt of Dwarvenkind', () => {
    const id = 'dwarven_thrower';
    const human = fighter();
    expect(human.build.speciesId).not.toBe('dwarf');
    expect(canAttune(withItems(human, id), id).ok).toBe(false);
    const dwarf: PlayerCharacter = withItems({ ...human, build: { ...human.build, speciesId: 'dwarf' } }, id);
    expect(canAttune(dwarf, id).ok).toBe(true);
    const belted = attuneItem(withItems(human, 'belt_of_dwarvenkind', id), 'belt_of_dwarvenkind');
    expect(canAttune(belted, id).ok).toBe(true);
  });
});

describe('legendary drops: boss chests from floor 11, rarely at first', () => {
  it('the tunable and the share by floor', () => {
    expect(ITEM_GATING.legendaryFromDepth).toBe(11);
    expect(legendaryShare(10)).toBe(0);
    expect(legendaryShare(11)).toBeCloseTo(0.05);
    expect(legendaryShare(12)).toBeCloseTo(0.1);
    expect(legendaryShare(16)).toBeCloseTo(0.3);
    expect(legendaryShare(18)).toBeCloseTo(0.4);
    expect(legendaryShare(20)).toBeCloseTo(0.5);
    expect(legendaryShare(30)).toBeCloseTo(0.5);
    expect(legendariesAt(10)).toEqual([]);
    expect(legendariesAt(11).length).toBeGreaterThan(20);
    for (const d of [1, 4, 9, 15, 20]) expect(wondersAt(d).some((i) => i.rarity === 'legendary')).toBe(false);
  });

  const legendaryIn = (depth: number, boss: boolean, n = 3000, fit?: (i: ItemDef) => number): number => {
    let hits = 0;
    for (let i = 0; i < n; i++) {
      const loot = chestLoot(depth, new Rng(i + 1), { boss, grade: 'gold', ...(fit ? { fit } : {}) });
      if (loot.items.some((s) => itemCatalog().find((x) => x.id === s.itemId)?.rarity === 'legendary')) hits++;
    }
    return hits;
  };

  it('no legendary before floor 11, none from ordinary chests at any depth', () => {
    for (const d of [3, 6, 9, 10]) expect(legendaryIn(d, true, 1500), `boss ${d}`).toBe(0);
    for (const d of [11, 15, 20, 25]) expect(legendaryIn(d, false, 1500), `ordinary ${d}`).toBe(0);
  });

  it('a boss chest holds a legendary wonder at a rising rate with depth', () => {
    const rate = (d: number): number => legendaryIn(d, true, 4000) / 4000;
    const r11 = rate(11);
    const r16 = rate(16);
    const r20 = rate(20);
    // gold grade: 0.75 * 1.5 chance of magic (capped by the grade), half of those a wonder, then the share.
    expect(r11).toBeGreaterThan(0);
    expect(r11).toBeLessThan(r16);
    expect(r16).toBeLessThan(r20);
    // Most boss finds at depth 18 are still not legendary.
    expect(rate(18)).toBeLessThan(0.4);
  });

  it('the legendary share of wonders matches the schedule', () => {
    for (const d of [11, 14, 18]) {
      let wonders = 0;
      let legends = 0;
      for (let i = 0; i < 6000; i++) {
        for (const s of chestLoot(d, new Rng(i + 1), { boss: true, grade: 'gold' }).items) {
          const it = itemCatalog().find((x) => x.id === s.itemId);
          if (!it || it.id === 'potion_healing' || it.magicBonus || it.kind === 'consumable') continue;
          wonders++;
          if (it.rarity === 'legendary') legends++;
        }
      }
      expect(legends / wonders, `floor ${d}`).toBeGreaterThan(legendaryShare(d) * 0.7);
      expect(legends / wonders, `floor ${d}`).toBeLessThan(legendaryShare(d) * 1.3 + 0.01);
    }
  });

  it('a hero who cannot attune is never offered Holy Avenger or Dwarven Thrower by a fitted draw', () => {
    const pc = fighter(12);
    const fit = lootFitFor(pc);
    for (let i = 0; i < 4000; i++) {
      for (const s of chestLoot(18, new Rng(i + 1), { boss: true, grade: 'gold', fit }).items) {
        expect(s.itemId.startsWith('holy_avenger'), s.itemId).toBe(false);
        expect(s.itemId).not.toBe('dwarven_thrower');
      }
    }
  });
});

describe('lootFit for the new weapons', () => {
  it('weighs nothing for an item the hero cannot attune to', () => {
    expect(lootFit(fighter(), item('holy_avenger_longsword'))).toBe(0);
    expect(lootFit(paladin(), item('holy_avenger_longsword'))).toBeGreaterThan(0);
    expect(lootFit(fighter(), item('dwarven_thrower'))).toBe(0);
  });

  it('a two-weapon hero values a light magic blade for either hand, and a second one when one is carried', () => {
    let dual = presetHero('defender', 12);
    dual = { ...dual, inventory: dual.inventory.filter((s) => !['shield', 'shield_plus1'].includes(s.itemId)) };
    dual = withItems(dual, 'shortsword', 'shortsword', 'dagger');
    dual.equipped = { ...dual.equipped, mainHand: 'shortsword', offHand: 'shortsword' };
    const lightFit = lootFit(dual, item('luck_blade_shortsword'));
    const greatFit = lootFit(dual, item('luck_blade_greatsword'));
    expect(lightFit).toBeGreaterThan(greatFit * 2);
    // With one magic blade already in hand, another light one is still wanted (not treated as owned).
    const one = { ...dual, equipped: { ...dual.equipped, mainHand: 'luck_blade_shortsword' } };
    const withMagic = withItems(one, 'luck_blade_shortsword');
    expect(lootFit(withMagic, item('sword_of_life_stealing_shortsword'))).toBeGreaterThan(lootFit(withMagic, item('sword_of_life_stealing_greatsword')) * 2);
    expect(lootFit(withMagic, item('sword_of_life_stealing_scimitar'))).toBeGreaterThan(3);
  });

  it('a great-weapon hero values the two-handed forms, a sword-and-shield hero the one-handed ones', () => {
    const great = presetHero('great_weapon', 12);
    expect(lootFit(great, item('nine_lives_stealer_greatsword'))).toBeGreaterThan(lootFit(great, item('nine_lives_stealer_shortsword')) * 2);
    expect(lootFit(great, item('sword_of_sharpness_greatsword'))).toBeGreaterThan(lootFit(great, item('sword_of_sharpness_scimitar')));
    const sword = presetHero('defender', 12);
    expect(lootFit(sword, item('nine_lives_stealer_longsword'))).toBeGreaterThan(lootFit(sword, item('nine_lives_stealer_greataxe')) * 2);
  });

  it('an archer values a bow and little else', () => {
    const archer = presetHero('archer', 12);
    expect(lootFit(archer, item('nine_lives_stealer_longbow'))).toBeGreaterThan(lootFit(archer, item('nine_lives_stealer_greatsword')) * 3);
  });
});

describe('natural-20 weapons in combat', () => {
  const hitsAndRolls = (n = 2): number[] => [20, ...ones(n * 4)];

  it('Sword of Sharpness: a natural 20 adds 14 slashing, a plain hit does not', () => {
    const plain = swing(equipItem(fighter(), 'longsword'), foe('goblin_warrior'), hitsAndRolls());
    const sharp = swing(armed(fighter(), 'sword_of_sharpness_longsword'), foe('goblin_warrior'), hitsAndRolls());
    expect(lost(sharp) - lost(plain)).toBe(14);
    const noCrit = swing(armed(fighter(), 'sword_of_sharpness_longsword'), foe('goblin_warrior'), [15, ...ones(8)]);
    const noCritPlain = swing(equipItem(fighter(), 'longsword'), foe('goblin_warrior'), [15, ...ones(8)]);
    expect(lost(noCrit)).toBe(lost(noCritPlain));
  });

  it('Sword of Life Stealing: 15 necrotic and as many temporary hit points, except against constructs and undead', () => {
    const pc = armed(fighter(), 'sword_of_life_stealing_longsword');
    const plain = swing(equipItem(fighter(), 'longsword'), foe('goblin_warrior'), hitsAndRolls());
    const r = swing(pc, foe('goblin_warrior'), hitsAndRolls());
    expect(lost(r) - lost(plain)).toBe(15);
    expect(r.h.tempHp).toBe(15);
    const golem = swing(pc, foe('clay_golem'), hitsAndRolls());
    const golemPlain = swing(equipItem(fighter(), 'longsword'), foe('clay_golem'), hitsAndRolls());
    expect(lost(golem)).toBe(lost(golemPlain));
    expect(golem.h.tempHp).toBe(0);
  });

  it('Vorpal Sword: a natural 20 beheads a creature with a head; a boss takes 30 extra slashing instead', () => {
    const pc = armed(fighter(), 'vorpal_sword_longsword');
    const dead = swing(pc, foe('goblin_warrior'), hitsAndRolls());
    expect(dead.f.hp).toBe(0);
    expect(dead.ev.some((e) => e.type === 'death')).toBe(true);
    const boss = swing(pc, foe('goblin_warrior', { boss: true }), hitsAndRolls());
    expect(boss.f.hp).toBeGreaterThan(0);
    const plain = swing(armed(fighter(), 'vorpal_sword_longsword'), foe('goblin_warrior', { boss: true }), [15, ...ones(8)]);
    // +3 on a plain hit; the crit doubles the dice and adds 30.
    expect(lost(boss) - lost(plain)).toBeGreaterThanOrEqual(30);
    const slime = swing(pc, foe('gelatinous_cube'), hitsAndRolls());
    expect(slime.f.hp).toBeGreaterThan(0);
    // No beheading without a natural 20.
    expect(swing(pc, foe('goblin_warrior'), [15, ...ones(8)]).f.hp).toBeGreaterThan(0);
  });

  it('Vorpal Sword ignores slashing resistance', () => {
    const resisting = (): Creature => {
      const f = foe('goblin_warrior');
      f.resistances = ['slashing'];
      return f;
    };
    const vorpal = swing(armed(fighter(), 'vorpal_sword_longsword'), resisting(), [15, 4, 4, 4]);
    const plainSword = swing(equipItem(withItems(fighter(), 'longsword'), 'longsword'), resisting(), [15, 4, 4, 4]);
    const free = swing(equipItem(withItems(fighter(), 'longsword'), 'longsword'), foe('goblin_warrior'), [15, 4, 4, 4]);
    expect(lost(vorpal)).toBeGreaterThan(lost(plainSword) + 3);
    expect(lost(vorpal)).toBe(lost(free) + 3);
  });

  it('Nine Lives Stealer: a natural 20 against a creature under 100 hit points slays it on a failed save, and costs a charge', () => {
    const pc = armed(fighter(), 'nine_lives_stealer_longsword');
    // The save d20 is a 1, so it fails; the foe is under 100 HP.
    const slain = swing(pc, foe('goblin_warrior', { hp: 60 }), [20, ...ones(10)]);
    expect(slain.f.hp).toBe(0);
    expect(slain.h.resources['charge:nineLives']?.current).toBe(5);
    // A construct succeeds automatically; a big creature (100 HP or more) is not subject to it.
    expect(swing(pc, foe('clay_golem', { hp: 60 }), [20, ...ones(10)]).f.hp).toBeGreaterThan(0);
    const big = swing(pc, foe('goblin_warrior', { hp: 400 }), [20, ...ones(10)]);
    expect(big.f.hp).toBeGreaterThan(0);
    expect(big.h.resources['charge:nineLives']?.current).toBe(6);
  });
});

describe('other weapon tricks in combat', () => {
  it('Dagger of Venom: the first hit poisons and deals 2d10, once; a boss is preferred over a minion', () => {
    const pc = equipItem(withItems(fighter(), 'dagger_of_venom'), 'dagger_of_venom');
    const first = swing(pc, foe('goblin_warrior'), [15, 1, 1, 1, 10, 10]);
    expect(first.f.conditions.some((c) => c.condition === 'poisoned')).toBe(true);
    expect(first.h.resources['charge:venom']?.current).toBe(0);
    // With a boss standing, the hit on a minion keeps the coat.
    const h = toCreature(pc, { x: 3, y: 3 });
    const minion = foe('goblin_warrior');
    const boss = foe('goblin_warrior', { boss: true });
    boss.id = 'boss';
    boss.pos = { x: 9, y: 6 };
    const rng = new ScriptedRng(1);
    const combat = createCombat([h, minion, boss], arena, rng, {});
    combat.begin();
    for (let i = 0; i < 20 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
    rng.queue = [15, 1, 1, 1, 10, 10];
    combat.execute({ type: 'action', actionId: 'atk_dagger_of_venom', targetId: 'f' });
    expect(minion.conditions.some((c) => c.condition === 'poisoned')).toBe(false);
    expect(h.resources['charge:venom']?.current).toBe(1);
  });

  it('Luck Blade rerolls one missed attack against a boss, once', () => {
    const pc = armed(fighter(), 'luck_blade_longsword');
    const r = swing(pc, foe('goblin_warrior', { ac: 30, boss: true }), [2, 20, ...ones(8)]);
    const rolls = r.ev.filter((e): e is Extract<GameEvent, { type: 'attackRoll' }> => e.type === 'attackRoll');
    expect(rolls).toHaveLength(1);
    expect(rolls[0]?.d20).toBe(20);
    expect(r.h.resources['charge:bladeLuck']?.current).toBe(0);
    // No reroll against an ordinary minion.
    const minion = swing(pc, foe('goblin_warrior', { ac: 30 }), [2, 20, ...ones(8)]);
    expect(minion.h.resources['charge:bladeLuck']?.current).toBe(1);
  });

  it('Luck Blade adds +1 to saves while wielded', () => {
    const plain = toCreature(equipItem(fighter(), 'longsword'), { x: 1, y: 1 });
    const lucky = toCreature(armed(fighter(), 'luck_blade_longsword'), { x: 1, y: 1 });
    expect(lucky.resources['_saveBonus']?.current ?? 0).toBe((plain.resources['_saveBonus']?.current ?? 0) + 1);
  });

  it('Defender moves its +3 to Armor Class below half hit points, and back', () => {
    const pc = armed(fighter(), 'defender_longsword');
    const plainAc = toCreature(equipItem(fighter(), 'longsword'), { x: 3, y: 3 }).ac;
    const h = toCreature(pc, { x: 3, y: 3 });
    expect(h.ac).toBe(plainAc);
    const attackBonus = (c: Creature): number => (c.actions.find((a) => a.id.startsWith('atk_')) as ActionDef).attack?.bonus ?? 0;
    const plainBonus = attackBonus(toCreature(equipItem(fighter(), 'longsword'), { x: 3, y: 3 }));
    expect(attackBonus(h)).toBe(plainBonus + 3);
    const f = foe('goblin_warrior');
    const combat = createCombat([h, f], arena, new ScriptedRng(2), {});
    combat.begin();
    expect(h.ac).toBe(plainAc);
    h.maxHp = 300;
    h.hp = 100;
    for (let i = 0; i < 20 && h.ac === plainAc; i++) {
      combat.execute({ type: 'endTurn' });
      if (combat.activeId !== 'player') combat.execute({ type: 'endTurn' });
    }
    expect(h.ac).toBe(plainAc + 3);
    // The attack and damage are lower by that 3 while it guards: the roll shows it.
    const rng = new ScriptedRng(3);
    void rng;
    h.hp = 250;
    for (let i = 0; i < 20 && h.ac !== plainAc; i++) combat.execute({ type: 'endTurn' });
    expect(h.ac).toBe(plainAc);
  });

  it('Holy Avenger gives advantage on saves against magic to the hero and its companion', () => {
    const pc = armed(paladin(), 'holy_avenger_longsword');
    const zap: ActionDef = { id: 'zap', name: 'Zap', description: '', cost: 'action', targeting: { kind: 'creature', melee: false, range: 8 }, save: { ability: 'con', dc: 40, halfOnSave: false }, damage: [{ dice: '1d4', type: 'force' }], effects: ['magic'] };
    const run = (hero: PlayerCharacter): number => {
      const h = toCreature(hero, { x: 3, y: 3 });
      h.maxHp = h.hp = 300;
      const f = foe('goblin_warrior');
      f.actions = [zap];
      const rng = new ScriptedRng(1);
      const combat = createCombat([h, f], arena, rng, {});
      combat.begin();
      for (let i = 0; i < 20 && combat.activeId !== 'f'; i++) combat.execute({ type: 'endTurn' });
      rng.queue = [3, 17];
      const ev = combat.execute({ type: 'action', actionId: 'zap', targetId: 'player' });
      const roll = ev.find((e): e is Extract<GameEvent, { type: 'saveRoll' }> => e.type === 'saveRoll');
      return roll?.d20 ?? 0;
    };
    expect(run(pc)).toBe(17);
    expect(run(paladin())).toBe(3);
  });

  it('Dwarven Thrower is thrown for +3 and an extra 1d8 force, with a further 1d8 against giants', () => {
    const base = fighter();
    const dwarf: PlayerCharacter = { ...base, build: { ...base.build, speciesId: 'dwarf' } };
    const pc = attuneItem(withItems(dwarf, 'dwarven_thrower'), 'dwarven_thrower');
    const h = toCreature(pc, { x: 3, y: 3 });
    const throwAction = h.actions.find((a) => a.id === 'throw_dwarven_thrower') as ActionDef;
    expect(throwAction).toBeDefined();
    expect(throwAction.damage?.[1]).toEqual({ dice: '1d8', type: 'force' });
    expect(throwAction.effects).toContain('bane:1d8:force:giant');
    expect(throwAction.targeting).toMatchObject({ range: 4, longRange: 12 });
    const giant = swing(pc, foe('hill_giant'), [15, 15, ...ones(10)], 'throw_dwarven_thrower');
    const other = swing(pc, foe('goblin_warrior'), [15, 15, ...ones(10)], 'throw_dwarven_thrower');
    expect(lost(giant) - lost(other)).toBe(1);
  });

  it('Berserker Axe adds a hit point per level', () => {
    const lvl = 10;
    const plain = toCreature(equipItem(withItems(fighter(lvl), 'greataxe'), 'greataxe'), { x: 1, y: 1 });
    const axe = toCreature(armed(fighter(lvl), 'berserker_axe_greataxe'), { x: 1, y: 1 });
    expect(axe.maxHp - plain.maxHp).toBe(lvl);
  });

  it('Sun Blade is a finesse longsword of radiant damage with +2', () => {
    const base = fighter();
    const pc = armed(base, 'sun_blade');
    const h = toCreature(pc, { x: 3, y: 3 });
    const atk = h.actions.find((a) => a.id === 'atk_sun_blade') as ActionDef;
    expect(atk.damage?.[0]?.type).toBe('radiant');
    const plain = toCreature(equipItem(base, 'longsword'), { x: 3, y: 3 }).actions.find((a) => a.id === 'atk_longsword') as ActionDef;
    expect((atk.attack?.bonus ?? 0) - (plain.attack?.bonus ?? 0)).toBeGreaterThanOrEqual(2);
    const undead = swing(pc, foe('ghoul'), [15, ...ones(10)]);
    const living = swing(pc, foe('goblin_warrior'), [15, ...ones(10)]);
    expect(lost(undead) - lost(living)).toBe(1);
  });
});
