import { describe, expect, it } from 'vitest';
import { heroBuild } from '../balance/builds';
import { scheduleGear } from '../balance/run';
import { Rng } from '../core/rng';
import type { CombatApi, Creature, GameEvent, ItemDef, MonsterDef, PlayerCharacter } from '../core/types';
import { MAGIC_ITEMS, ORIGINAL_ITEM_IDS } from '../data/magicItems';
import { MONSTERS } from '../data/monsters';
import { applyLevelUp, attuneItem as attuneItemRaw, chestLoot, computeAc, createCharacter, curioFor, effectiveAbilities, equipItem as equipItemRaw, ITEM_GATING, shopStock, suggestedLevelChoices, toCreature, wondersAt } from './character';
import { createCombat } from './combat';
import { gearBuildOf, scheduledGearFor, scheduledWornFor } from './gearBuild';
import { GEAR_SCHEDULE, scheduledGear, scheduledWorn } from './gearSchedule';
import { itemCatalog, requireItem } from './items';
import { lootFit } from './lootFit';
import { instantiateMonster } from './monster';
import { heroStealthProfile } from './stealth';
import { ScriptedRng, mon } from './testing/fixtures';
import { presetHero, withItems } from './testing/heroes';
import { createOpenRoomNav } from './testing/openRoomNav';
import { abilityMod } from './util';

// Attunement happens at rests: these tests dress the hero as if at one.
const attuneItem = (pc: Parameters<typeof attuneItemRaw>[0], id: string) => attuneItemRaw(pc, id, { resting: true });
const equipItem = (pc: Parameters<typeof equipItemRaw>[0], id: string) => equipItemRaw(pc, id, { resting: true });

const levelTo = (pc: PlayerCharacter, level: number): PlayerCharacter => {
  let p = pc;
  while (p.level < level) p = applyLevelUp(p, suggestedLevelChoices(p));
  return p;
};

/** The hero carries the items, wears or wields them and attunes to those that need it. */
function dress(pc: PlayerCharacter, ...ids: string[]): PlayerCharacter {
  let p = withItems(pc, ...ids);
  for (const id of ids) {
    p = equipItem(p, id);
    // Putting a worn item on attunes to it when there is room; a weapon needs the step.
    if (requireItem(id).attunement && !(p.attuned ?? []).includes(id)) p = attuneItem(p, id);
  }
  return p;
}

const abilityOf = (pc: PlayerCharacter, a: 'str' | 'dex'): number => effectiveAbilities(pc)[a];
const attackOf = (c: Creature, id: string): number => c.actions.find((a) => a.id === id)?.attack?.bonus ?? NaN;

describe('Gloves of Dexterity (the Cat, the Lynx, the Panther)', () => {
  const gloves = [19, 21, 23].map((s) => requireItem(`gloves_of_dexterity_${s}`));

  it('are three original, attuned items for the hands: rare, very rare, very rare', () => {
    expect(gloves.map((g) => g.name)).toEqual(['Gloves of the Cat', 'Gloves of the Lynx', 'Gloves of the Panther']);
    expect(gloves.map((g) => g.rarity)).toEqual(['rare', 'veryRare', 'veryRare']);
    for (const g of gloves) {
      expect(g.slot).toBe('hands');
      expect(g.attunement).toBe(true);
      expect(ORIGINAL_ITEM_IDS.has(g.id)).toBe(true);
    }
    expect(gloves.map((g) => g.description)).toEqual(['Dexterity becomes 19 if lower.', 'Dexterity becomes 21 if lower.', 'Dexterity becomes 23 if lower.']);
    // One step below the giant belts' 21, 23 and 25.
    const belts = [21, 25].map((s) => requireItem(s === 21 ? 'belt_of_giant_strength_hill' : 'belt_of_giant_strength_fire').passives?.[0]);
    expect(belts).toEqual([{ type: 'setAbility', ability: 'str', score: 21 }, { type: 'setAbility', ability: 'str', score: 25 }]);
  });

  it('set Dexterity if it is lower, never lower it, and only while attuned', () => {
    const base = presetHero('archer');
    const dex = abilityOf(base, 'dex');
    expect(dex).toBeLessThan(19);
    expect(abilityOf(dress(base, 'gloves_of_dexterity_19'), 'dex')).toBe(19);
    expect(abilityOf(dress(base, 'gloves_of_dexterity_23'), 'dex')).toBe(23);
    const loose = { ...equipItem(withItems(base, 'gloves_of_dexterity_21'), 'gloves_of_dexterity_21'), attuned: [] };
    expect(abilityOf(loose, 'dex')).toBe(dex);
    const high = JSON.parse(JSON.stringify(base)) as PlayerCharacter;
    high.build.baseAbilities = { ...high.build.baseAbilities, dex: 20 };
    expect(abilityOf(dress(high, 'gloves_of_dexterity_19'), 'dex')).toBe(abilityOf(high, 'dex'));
  });

  it('flow through Armor Class, attack and damage, initiative, Stealth and Dexterity saves', () => {
    // Light armor is uncapped: Dexterity 23 (+6) against the hero's own.
    const light = JSON.parse(JSON.stringify(presetHero('archer'))) as PlayerCharacter;
    light.inventory.push({ itemId: 'studded_leather', quantity: 1 });
    light.equipped.armor = 'studded_leather';
    const wearing = dress(light, 'gloves_of_dexterity_23');
    expect(computeAc(wearing) - computeAc(light)).toBe(abilityMod(23) - abilityMod(abilityOf(light, 'dex')));
    // Medium armor caps the bonus at +2: Dexterity 23 adds nothing over a hero already at +2.
    const medium = presetHero('archer');
    expect(requireItem(medium.equipped.armor as string).armor?.dexCap).toBe(2);
    expect(computeAc(dress(medium, 'gloves_of_dexterity_23'))).toBe(computeAc(medium) + Math.max(0, Math.min(2, abilityMod(23)) - Math.min(2, abilityMod(abilityOf(medium, 'dex')))));
    // Attack and damage with a ranged weapon use the new modifier.
    const before = toCreature(medium, { x: 0, y: 0 });
    const after = toCreature(dress(medium, 'gloves_of_dexterity_23'), { x: 0, y: 0 });
    const gain = abilityMod(23) - abilityMod(before.abilities.dex);
    expect(gain).toBeGreaterThan(0);
    expect(attackOf(after, 'atk_longbow') - attackOf(before, 'atk_longbow')).toBe(gain);
    const dmg = (c: Creature): number => Number(/([+-]\d+)$/.exec(c.actions.find((a) => a.id === 'atk_longbow')?.damage?.[0]?.dice ?? '')?.[1] ?? 0);
    expect(dmg(after) - dmg(before)).toBe(gain);
    // Initiative and Dexterity saves read the creature's score; Stealth reads the hero's.
    expect(after.abilities.dex).toBe(23);
    expect(heroStealthProfile(dress(medium, 'gloves_of_dexterity_23')).stealthBonus - heroStealthProfile(medium).stealthBonus).toBe(gain);
  });

  it('a finesse weapon takes the higher of the two modifiers', () => {
    const d = createCharacter(heroBuild('d', 'human'));
    const c = toCreature(dress(d, 'gloves_of_dexterity_23'), { x: 0, y: 0 });
    expect(attackOf(c, 'atk_shortsword')).toBe(abilityMod(23) + c.proficiencyBonus + 0);
  });
});

describe('Bracers of Archery', () => {
  const bracers = requireItem('bracers_of_archery');
  it('are an uncommon attuned item for the wrists', () => {
    expect([bracers.rarity, bracers.slot, bracers.attunement, bracers.kind]).toEqual(['uncommon', 'wrists', true, 'wondrous']);
  });
  it('add 2 damage to longbow and shortbow attacks only', () => {
    const archer = presetHero('archer');
    const dmg = (pc: PlayerCharacter, id: string): string => toCreature(pc, { x: 0, y: 0 }).actions.find((a) => a.id === id)?.damage?.[0]?.dice ?? '';
    const bonus = (s: string): number => Number(/([+-]\d+)$/.exec(s)?.[1] ?? 0);
    const on = dress(archer, 'bracers_of_archery');
    expect(bonus(dmg(on, 'atk_longbow')) - bonus(dmg(archer, 'atk_longbow'))).toBe(2);
    // Melee weapons, and the attack roll, are untouched.
    expect(dmg(on, 'atk_shortsword')).toBe(dmg(archer, 'atk_shortsword'));
    expect(attackOf(toCreature(on, { x: 0, y: 0 }), 'atk_longbow')).toBe(attackOf(toCreature(archer, { x: 0, y: 0 }), 'atk_longbow'));
    // A shortbow counts, a magic longbow too; unattuned they do nothing.
    const short = dress(withItems(archer, 'shortbow'), 'shortbow', 'bracers_of_archery');
    expect(short.equipped.ranged).toBe('shortbow');
    expect(bonus(dmg(short, 'atk_shortbow'))).toBe(bonus(dmg(equipItem(withItems(archer, 'shortbow'), 'shortbow'), 'atk_shortbow')) + 2);
    expect(bonus(dmg(dress(archer, 'longbow_plus1', 'bracers_of_archery'), 'atk_longbow_plus1'))).toBe(bonus(dmg(dress(archer, 'longbow_plus1'), 'atk_longbow_plus1')) + 2);
    const loose = { ...equipItem(withItems(archer, 'bracers_of_archery'), 'bracers_of_archery'), attuned: [] };
    expect(dmg(loose, 'atk_longbow')).toBe(dmg(archer, 'atk_longbow'));
  });
});

// ---------------------------------------------------------------------------------------------------- Oathbow

const nav = createOpenRoomNav(20, 9);
const wolf = MONSTERS.find((m) => m.id === 'wolf') as MonsterDef;
const monsterDef = (id: string): MonsterDef => MONSTERS.find((m) => m.id === id) as MonsterDef;
const bossDef = monsterDef('goblin_boss');
const eliteDef = monsterDef('shadow');
const minionDef = monsterDef('giant_rat');
const ALL = 20;

function foe(def: MonsterDef, id: string, x: number, y = 4, ac = 1): Creature {
  const c = instantiateMonster(def, id, { x, y });
  c.ac = ac;
  c.maxHp = c.hp = 400;
  c.actions = [];
  c.speed = 0;
  return c;
}

function begin(pc: PlayerCharacter, foes: Creature[], queue: number[] = []): { combat: CombatApi; hero: Creature; rng: ScriptedRng; log: () => string[] } {
  const hero = toCreature(pc, { x: 3, y: 4 });
  hero.maxHp = hero.hp = 400;
  const rng = new ScriptedRng(1);
  const combat = createCombat([hero, ...foes], nav, rng, {});
  combat.begin();
  for (let i = 0; i < 40 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
  rng.queue = queue;
  return { combat, hero, rng, log: () => [] };
}

/** End the hero's turn and pass the others' until it is the hero's again. */
function nextTurn(combat: CombatApi): void {
  combat.execute({ type: 'endTurn' });
  for (let i = 0; i < 40 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
}

const logs = (ev: GameEvent[]): string[] => ev.flatMap((e) => (e.type === 'log' ? [e.text] : []));

describe('Oathbow', () => {
  const bow = requireItem('oathbow');
  // The Oathbow's own no-penalty rule is the point here, so the archer takes plain ability scores, not Deadeye.
  const plain = (pc: PlayerCharacter): PlayerCharacter => ({ ...pc, build: { ...pc.build, choices: { ...pc.build.choices, asi4: 'dex+2', asi4_ability: 'dex' } } });
  const archer = dress(plain(levelTo(presetHero('archer'), 15)), 'oathbow');

  it('is a very rare attuned longbow with its own text', () => {
    expect([bow.rarity, bow.attunement, bow.kind, bow.baseId]).toEqual(['veryRare', true, 'weapon', 'longbow']);
    expect(bow.magicBonus).toBeUndefined();
    expect(archer.equipped.ranged).toBe('oathbow');
  });

  it('the first creature hit becomes the sworn enemy, with a log line, and takes 3d6 more piercing', () => {
    const f = foe(minionDef, 'f0', 10);
    const { combat, hero } = begin(archer, [f], [10, ...Array(12).fill(20)]);
    const action = hero.actions.find((a) => a.id === 'atk_oathbow') as NonNullable<Creature['actions'][number]>;
    const flat = Number(/([+-]\d+)$/.exec(action.damage?.[0]?.dice ?? '')?.[1] ?? 0);
    const ev = combat.execute({ type: 'action', actionId: 'atk_oathbow', targetId: 'f0' });
    expect(logs(ev)).toContain('Sworn enemy: Giant Rat.');
    // The d20 is a 10; every die after it rolls its maximum: 1d8 and the 3d6 (the Savage Attacker roll is the same).
    expect(f.maxHp - f.hp).toBe(8 + flat + 18);
  });

  it('prefers a boss or an elite: a minion hit while one stands is not chosen, the boss is', () => {
    for (const big of [bossDef, eliteDef]) {
      const minion = foe(minionDef, 'f0', 10);
      const boss = foe(big, 'f1', 11, 5);
      const { combat, rng } = begin(archer, [minion, boss], [10, ...Array(12).fill(20)]);
      const first = combat.execute({ type: 'action', actionId: 'atk_oathbow', targetId: 'f0' });
      expect(logs(first).some((l) => l.startsWith('Sworn enemy'))).toBe(false);
      expect(minion.maxHp - minion.hp).toBeLessThan(8 + 18);
      nextTurn(combat);
      rng.queue = [10, ...Array(12).fill(20)];
      const second = combat.execute({ type: 'action', actionId: 'atk_oathbow', targetId: 'f1' });
      expect(logs(second)).toContain(`Sworn enemy: ${big.name}.`);
    }
  });

  it('only one sworn enemy at a time: later hits on others carry no extra dice', () => {
    const a = foe(minionDef, 'f0', 10);
    const b = foe(minionDef, 'f1', 11, 5);
    const { combat, rng } = begin(archer, [a, b], [10, ...Array(12).fill(20)]);
    combat.execute({ type: 'action', actionId: 'atk_oathbow', targetId: 'f0' });
    nextTurn(combat);
    rng.queue = [10, ...Array(12).fill(20)];
    const ev = combat.execute({ type: 'action', actionId: 'atk_oathbow', targetId: 'f1' });
    expect(logs(ev).some((l) => l.startsWith('Sworn enemy'))).toBe(false);
    expect(b.maxHp - b.hp).toBeLessThan(8 + 18);
  });

  it('gives advantage with the bow against the sworn enemy, ignores its cover and the long-range penalty', () => {
    const near = foe(minionDef, 'f0', 10, 4, 18);
    const far = foe(minionDef, 'f1', 3 + 35, 4, 18);
    const wide = createOpenRoomNav(50, 9);
    const hero = toCreature(archer, { x: 3, y: 4 });
    hero.maxHp = hero.hp = 400;
    const rng = new ScriptedRng(1);
    const combat = createCombat([hero, near, far], wide, rng, {});
    combat.begin();
    for (let i = 0; i < 40 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
    const before = { near: combat.hitChance('atk_oathbow', 'f0') as number, far: combat.hitChance('atk_oathbow', 'f1') as number };
    // Far: beyond normal range, so disadvantage.
    expect(before.far).toBeLessThan(before.near);
    rng.queue = [15, ...Array(12).fill(20)];
    combat.execute({ type: 'action', actionId: 'atk_oathbow', targetId: 'f1' });
    // The far creature is sworn: no long-range disadvantage, advantage on top, so well above the same shot at the other.
    const after = { near: combat.hitChance('atk_oathbow', 'f0') as number, far: combat.hitChance('atk_oathbow', 'f1') as number };
    expect(after.far).toBeGreaterThan(after.near);
    expect(after.far).toBeGreaterThan(before.far);
    expect(after.near).toBeCloseTo(before.near, 5);
  });

  it('gives disadvantage with every other weapon while the sworn enemy lives, and not after it dies', () => {
    const hero0 = dress(withItems(archer, 'shortsword'), 'shortsword');
    const a = foe(minionDef, 'f0', 4, 4, 15);
    const b = foe(minionDef, 'f1', 4, 5, 15);
    const { combat, hero } = begin(hero0, [a, b], [15, ...Array(12).fill(20)]);
    const melee = hero.actions.find((x) => x.id.startsWith('atk_') && x.targeting.kind === 'creature' && x.targeting.melee) as NonNullable<Creature['actions'][number]>;
    const base = combat.hitChance(melee.id, 'f1') as number;
    // The bow at an adjacent target is shot with disadvantage already; pick the swing for the comparison after the oath.
    combat.execute({ type: 'action', actionId: 'atk_oathbow', targetId: 'f0' });
    expect(combat.hitChance(melee.id, 'f1') as number).toBeLessThan(base);
    const disadvantaged = combat.hitChance(melee.id, 'f1') as number;
    // Kill the sworn enemy: the penalty goes with it.
    a.hp = 0;
    a.dead = true;
    expect(combat.hitChance(melee.id, 'f1') as number).toBeCloseTo(base, 5);
    expect(disadvantaged).toBeLessThan(base);
  });
});

// ------------------------------------------------------------------------------------------ Scimitar of Speed

describe('Scimitar of Speed', () => {
  const item = requireItem('scimitar_of_speed');
  const twoBlades = (level = 16): PlayerCharacter => levelTo(createCharacter(heroBuild('d', 'human')), level);
  /** The Scimitar of Speed in the off hand of the two-blade hero (as the gear schedule gives it), attuned. */
  const inOffHand = (pc: PlayerCharacter): PlayerCharacter => {
    const p = withItems(pc, 'scimitar_of_speed');
    p.equipped = { ...p.equipped, offHand: 'scimitar_of_speed' };
    return attuneItem(p, 'scimitar_of_speed');
  };

  it('is a very rare attuned scimitar with +2 that is not a +N item', () => {
    expect([item.rarity, item.attunement, item.baseId, item.magicBonus]).toEqual(['veryRare', true, 'scimitar', undefined]);
    expect(item.description).toBe('+2 to attack and damage. One extra attack with it as a bonus action each turn.');
  });

  it('adds +2 to attack and damage and a bonus action attack with the full modifier', () => {
    const plain = toCreature(twoBlades(), { x: 0, y: 0 });
    const speed = inOffHand(twoBlades());
    expect(speed.equipped.offHand).toBe('scimitar_of_speed');
    const c = toCreature(speed, { x: 0, y: 0 });
    const bonus = c.actions.find((a) => a.id === 'speed_scimitar_of_speed') as NonNullable<Creature['actions'][number]>;
    expect(bonus.cost).toBe('bonus');
    const mod = abilityMod(c.abilities.dex);
    expect(bonus.attack?.bonus).toBe(mod + c.proficiencyBonus + 2);
    expect(bonus.damage?.[0]?.dice).toBe(`1d6+${mod + 2}`);
    // The plain hero has no such action; the Nick attack with the scimitar stays a free one in the hands.
    expect(plain.actions.some((a) => a.id.startsWith('speed_'))).toBe(false);
    const nick = c.actions.find((a) => a.id === 'offhand_scimitar_of_speed');
    expect(nick?.cost).toBe('free');
    // Not attuned: nothing.
    const loose = { ...inOffHand(twoBlades()), attuned: [] };
    const lc = toCreature(loose, { x: 0, y: 0 });
    expect(lc.actions.some((a) => a.id.startsWith('speed_'))).toBe(false);
    expect(lc.actions.find((a) => a.id === 'offhand_scimitar_of_speed')?.attack?.bonus).toBe(mod + c.proficiencyBonus);
  });

  it('is one bonus action a turn: once used, the off-hand attack and a second bonus attack are refused until the next turn', () => {
    const hero0 = inOffHand(twoBlades());
    const f = foe(minionDef, 'f0', 4, 4, 10);
    const { combat, hero } = begin(hero0, [f], [12, ...Array(12).fill(3)]);
    expect(combat.canUse('speed_scimitar_of_speed').ok).toBe(true);
    const ev = combat.execute({ type: 'action', actionId: 'speed_scimitar_of_speed', targetId: 'f0' });
    expect(ev.some((e) => e.type === 'attackRoll')).toBe(true);
    expect(f.hp).toBeLessThan(f.maxHp);
    expect(combat.canUse('speed_scimitar_of_speed').ok).toBe(false);
    expect(combat.turn.bonusUsed).toBe(true);
    expect(combat.canUse('offhand_scimitar_of_speed').ok).toBe(false);
    nextTurn(combat);
    expect(combat.canUse('speed_scimitar_of_speed').ok).toBe(true);
    expect(hero.actions.filter((a) => a.cost === 'bonus' && a.attack).length).toBe(1);
  });

  it('works from the main hand too, with no other weapon needed first', () => {
    const solo = dress(withItems(presetHero('defender', 16), 'scimitar_of_speed'), 'scimitar_of_speed');
    expect(solo.equipped.mainHand).toBe('scimitar_of_speed');
    const c = toCreature(solo, { x: 0, y: 0 });
    expect(c.actions.some((a) => a.id === 'speed_scimitar_of_speed' && a.cost === 'bonus')).toBe(true);
  });
});

// ------------------------------------------------------------------------------------------------ catalog

describe('chest pools and the shop', () => {
  const ids = ['gloves_of_dexterity_19', 'gloves_of_dexterity_21', 'gloves_of_dexterity_23', 'bracers_of_archery', 'oathbow', 'scimitar_of_speed'];
  const rarityOf = (id: string): 'uncommon' | 'rare' | 'veryRare' => requireItem(id).rarity as 'uncommon' | 'rare' | 'veryRare';

  it('are wonders from the depth of their rarity: uncommon from 4, rare from 9, very rare from 15', () => {
    for (const id of ids) {
      const min = ITEM_GATING.wonderMinDepth[rarityOf(id)] as number;
      expect(wondersAt(min - 1).some((i) => i.id === id), `${id} before ${min}`).toBe(false);
      expect(wondersAt(min).some((i) => i.id === id), `${id} at ${min}`).toBe(true);
    }
    expect(ids.map(rarityOf).filter((r, i, a) => a.indexOf(r) === i).map((r) => ITEM_GATING.wonderMinDepth[r]).sort((x, y) => (x ?? 0) - (y ?? 0))).toEqual([4, 9, 15]);
  });

  it('turn up in chests by rarity and never before it', () => {
    const seen = new Map<string, number>();
    for (let depth = 1; depth <= 20; depth++) {
      for (let i = 0; i < 1200; i++) {
        const r = chestLoot(depth, new Rng(depth * 100000 + i), { boss: i % 2 === 0, grade: 'gold' });
        for (const s of r.items) {
          if (!ids.includes(s.itemId)) continue;
          expect(depth, s.itemId).toBeGreaterThanOrEqual(ITEM_GATING.wonderMinDepth[rarityOf(s.itemId)] as number);
          seen.set(s.itemId, Math.min(seen.get(s.itemId) ?? 99, depth));
        }
      }
    }
    for (const id of ids) expect(seen.has(id), `${id} is found in chests`).toBe(true);
  });

  it('are never in the shop, and not for the schedule either', () => {
    for (let depth = 1; depth <= 20; depth++) {
      for (const pc of [undefined, levelTo(createCharacter(heroBuild('d', 'human')), Math.min(20, depth)), levelTo(presetHero('archer'), Math.min(20, depth))]) {
        // (The apothecary's one curio per visit may be any non-legendary magic item: the draw is seeded, not these.)
        const stock = shopStock(depth, pc).map((i) => i.id).filter((id) => id !== curioFor(depth, 0)?.id);
        for (const id of ids) expect(stock, `${id} at ${depth}`).not.toContain(id);
      }
    }
    for (const i of MAGIC_ITEMS.filter((m) => ids.includes(m.id))) expect(i.cost).toBeGreaterThan(0);
    // The shop's own schedule never names them.
    for (let level = 1; level <= 20; level++) for (const kit of ['a', 'b', 'c', 'd']) {
      const eq = createCharacter(heroBuild(kit, 'human')).equipped;
      for (const id of Object.values(scheduledGear(level, eq))) expect(ids).not.toContain(id);
    }
  });
});

// ----------------------------------------------------------------------------------------------- lootFit

describe('lootFit by build', () => {
  const str = presetHero('defender');
  const dexHero = createCharacter(heroBuild('d', 'human'));
  // Level 1: the archer's Dexterity is not yet at 20 (gloves of 21 would add nothing at 20).
  const archer = presetHero('archer');
  const fit = (pc: PlayerCharacter, id: string): number => lootFit(pc, requireItem(id));

  it('gloves suit a Dexterity hero and weigh almost nothing for a Strength one; belts the other way round', () => {
    for (const id of ['gloves_of_dexterity_19', 'gloves_of_dexterity_21', 'gloves_of_dexterity_23']) {
      expect(fit(archer, id), id).toBeGreaterThan(fit(str, id) * 20);
      expect(fit(dexHero, id), id).toBeGreaterThan(fit(str, id) * 20);
      expect(fit(str, id), id).toBeLessThan(0.1);
    }
    for (const id of ['belt_of_giant_strength_hill', 'belt_of_giant_strength_fire']) {
      expect(fit(str, id), id).toBeGreaterThan(fit(archer, id) * 20);
      expect(fit(archer, id), id).toBeLessThan(0.1);
      expect(fit(dexHero, id), id).toBeLessThan(0.1);
    }
  });

  it('bow items are for heroes who shoot', () => {
    for (const id of ['bracers_of_archery', 'oathbow']) {
      expect(fit(archer, id), id).toBeGreaterThan(fit(str, id) * 20);
      expect(fit(archer, id), id).toBeGreaterThan(fit(dexHero, id) * 20);
      expect(fit(str, id), id).toBeLessThan(0.2);
    }
    expect(fit(archer, 'bracers_of_archery')).toBeGreaterThan(5);
  });

  it('shields (magic ones too) are finds for a bow build that carries one, but not for two-weapon or two-handed builds', () => {
    const great = presetHero('great_weapon', 10);
    for (const id of ['shield_plus1', 'shield_plus2']) {
      expect(fit(archer, id), id).toBeGreaterThan(fit(dexHero, id) * 2);
      expect(fit(archer, id), id).toBeGreaterThan(fit(great, id) * 2);
    }
  });

  it('the Scimitar of Speed is for scimitar, light finesse blade and two-weapon heroes', () => {
    expect(fit(dexHero, 'scimitar_of_speed')).toBeGreaterThan(fit(str, 'scimitar_of_speed') * 20);
    expect(fit(archer, 'scimitar_of_speed')).toBeGreaterThan(fit(presetHero('great_weapon', 10), 'scimitar_of_speed') * 10);
    expect(fit(str, 'scimitar_of_speed')).toBeLessThan(0.3);
    expect(fit(dexHero, 'scimitar_of_speed')).toBeGreaterThan(5);
  });
});

// ----------------------------------------------------------------------------------- the gear schedule

describe('the gear schedule follows the build', () => {
  const fighterA = (level: number): PlayerCharacter => levelTo(createCharacter(heroBuild('a', 'human', 'defense')), level);
  const kit = (k: string, level: number): PlayerCharacter => levelTo(createCharacter(heroBuild(k, 'human', k === 'c' ? undefined : 'defense')), level);
  const gear = (pc: PlayerCharacter): { equipped: PlayerCharacter['equipped']; worn: string[]; attuned: string[] } => {
    const s = scheduleGear(pc);
    return { equipped: s.equipped, worn: Object.values(s.worn ?? {}) as string[], attuned: s.attuned ?? [] };
  };

  it('derives the build from the equipment and the scores', () => {
    expect(gearBuildOf(fighterA(5))).toEqual({ dex: false, style: 'none' });
    expect(gearBuildOf(kit('b', 5))).toEqual({ dex: false, style: 'none' });
    expect(gearBuildOf(kit('c', 5))).toEqual({ dex: true, style: 'bow' });
    expect(gearBuildOf(kit('d', 5))).toEqual({ dex: true, style: 'twoWeapon' });
  });

  it('the sword-and-shield Fighter (kit a) is exactly as before at 5, 13, 16 and 20', () => {
    const expected: Record<number, { equipped: PlayerCharacter['equipped']; worn: string[] }> = {
      5: { equipped: { armor: 'plate_plus1', mainHand: 'longsword_plus1', offHand: 'shield' }, worn: ['cloak_of_protection'] },
      13: { equipped: { armor: 'plate_plus2', mainHand: 'longsword_plus2', offHand: 'shield_plus2' }, worn: ['cloak_of_protection', 'ring_of_protection', 'belt_of_giant_strength_hill'] },
      16: { equipped: { armor: 'plate_plus3', mainHand: 'longsword_plus3', offHand: 'shield_plus2' }, worn: ['cloak_of_protection', 'ring_of_protection', 'belt_of_giant_strength_fire'] },
      20: { equipped: { armor: 'plate_plus3', mainHand: 'longsword_plus3', offHand: 'shield_plus2' }, worn: ['cloak_of_protection', 'ring_of_protection', 'belt_of_giant_strength_fire'] },
    };
    for (const level of [5, 13, 16, 20]) {
      const pc = fighterA(level);
      const g = gear(pc);
      expect(g.equipped, `level ${level}`).toEqual(expected[level]?.equipped);
      expect([...g.worn].sort(), `level ${level}`).toEqual([...(expected[level]?.worn ?? [])].sort());
      // Gear and worn list identical to the plain, build-less schedule.
      expect(scheduledGearFor(pc)).toEqual(scheduledGear(level, pc.equipped));
      expect(scheduledWornFor(pc)).toEqual(scheduledWorn(level));
      expect(g.attuned.length).toBeLessThanOrEqual(3);
    }
  });

  it('the Strength list is untouched by the build argument', () => {
    for (let level = 1; level <= 20; level++) expect(scheduledWorn(level, { dex: false, style: 'none' })).toEqual(scheduledWorn(level));
    expect(GEAR_SCHEDULE.worn.map(([l]) => l)).toEqual([5, 7, 10, 13, 16]);
  });

  it('a Dexterity hero wears the gloves where a Strength hero wears the belts: the Lynx at 13, the Panther at 16', () => {
    expect(scheduledWorn(12, { dex: true, style: 'none' })).toEqual(scheduledWorn(12));
    expect(scheduledWorn(13, { dex: true, style: 'none' })).toEqual(['cloak_of_protection', 'ring_of_protection', 'gloves_of_dexterity_21']);
    expect(scheduledWorn(16, { dex: true, style: 'none' })).toEqual(['cloak_of_protection', 'ring_of_protection', 'gloves_of_dexterity_23']);
    expect(abilityOf(scheduleGear(kit('d', 13)), 'dex')).toBeGreaterThanOrEqual(21);
  });

  it('a bow hero gets Bracers of Archery from 5 and a +N longbow, and keeps three attunements', () => {
    expect(scheduledWorn(4, { dex: true, style: 'bow' })).toEqual([]);
    expect(scheduledWorn(5, { dex: true, style: 'bow' })).toEqual(['cloak_of_protection', 'bracers_of_archery']);
    expect(scheduledWorn(7, { dex: true, style: 'bow' })).toEqual(['cloak_of_protection', 'stone_of_good_luck', 'bracers_of_archery']);
    expect([...scheduledWorn(10, { dex: true, style: 'bow' })].sort()).toEqual(['bracers_of_archery', 'cloak_of_protection', 'ring_of_protection']);
    expect([...scheduledWorn(13, { dex: true, style: 'bow' })].sort()).toEqual(['bracers_of_archery', 'cloak_of_protection', 'gloves_of_dexterity_21']);
    expect([...scheduledWorn(16, { dex: true, style: 'bow' })].sort()).toEqual(['bracers_of_archery', 'cloak_of_protection', 'gloves_of_dexterity_23']);
    for (let level = 1; level <= 20; level++) {
      for (const build of [{ dex: true, style: 'bow' }, { dex: true, style: 'twoWeapon' }, { dex: false, style: 'twoWeapon' }, { dex: false, style: 'bow' }] as const) {
        expect(scheduledWorn(level, build).filter((id) => requireItem(id).attunement).length, `${level} ${build.style}`).toBeLessThanOrEqual(3);
      }
    }
    const g = gear(kit('c', 16));
    expect(g.equipped.ranged).toBe('longbow_plus3');
    expect(g.worn).toContain('bracers_of_archery');
    expect(g.equipped.ranged).not.toBe('oathbow');
    expect(g.attuned).toContain('bracers_of_archery');
  });

  it('a bow hero carries a shield, which gets the scheduled +N exactly like the sword-and-shield build, on top of bracers and gloves', () => {
    const at = (level: number) => gear(kit('c', level));
    expect(kit('c', 5).equipped.offHand).toBe('shield');
    expect(at(5).equipped).toEqual({ armor: 'half_plate_plus1', mainHand: 'shortsword_plus1', offHand: 'shield', ranged: 'longbow_plus1' });
    expect(at(8).equipped.offHand).toBe('shield_plus1');
    expect(at(13).equipped.offHand).toBe('shield_plus2');
    expect(at(16).equipped.offHand).toBe('shield_plus2');
    // The same shield steps as the sword-and-shield build at every level.
    for (const level of [1, 7, 8, 12, 13, 20]) expect(scheduledGearFor(kit('c', level)).offHand).toBe(scheduledGearFor(fighterA(level)).offHand);
    expect(at(5).worn).toEqual(['cloak_of_protection', 'bracers_of_archery']);
    expect([...at(13).worn].sort()).toEqual(['bracers_of_archery', 'cloak_of_protection', 'gloves_of_dexterity_21']);
    expect([...at(16).worn].sort()).toEqual(['bracers_of_archery', 'cloak_of_protection', 'gloves_of_dexterity_23']);
    // A shield is not attuned: the three attunements are the same with it.
    expect(requireItem('shield_plus2').attunement).toBeFalsy();
    for (const level of [5, 8, 13, 16]) expect(at(level).attuned.length).toBeLessThanOrEqual(3);
    // Two-weapon builds carry no shield.
    expect(gear(kit('d', 8)).equipped.offHand).toBe('scimitar_plus1');
  });

  it('a two-weapon hero gets the Scimitar of Speed in the off hand at 16 and the +N weapons before', () => {
    expect(scheduledGearFor(kit('d', 15)).offHand).toBe('scimitar_plus3');
    expect(scheduledGearFor(kit('d', 16)).offHand).toBe('scimitar_of_speed');
    const g = gear(kit('d', 16));
    expect(g.equipped.offHand).toBe('scimitar_of_speed');
    expect(g.equipped.mainHand).toBe('shortsword_plus3');
    expect(g.attuned).toContain('scimitar_of_speed');
    expect(g.attuned.length).toBeLessThanOrEqual(3);
    expect(scheduledWorn(16, { dex: true, style: 'twoWeapon' })).toEqual(['cloak_of_protection', 'gloves_of_dexterity_23', 'scimitar_of_speed']);
    const c = toCreature(scheduleGear(kit('d', 16)), { x: 0, y: 0 });
    expect(c.actions.some((a) => a.id === 'speed_scimitar_of_speed')).toBe(true);
  });
});

describe('catalog sanity', () => {
  it('the new items are in the catalog under their ids', () => {
    for (const id of ['gloves_of_dexterity_19', 'bracers_of_archery', 'oathbow', 'scimitar_of_speed']) expect(itemCatalog().some((i: ItemDef) => i.id === id)).toBe(true);
  });
});
