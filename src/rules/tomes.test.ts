import { describe, expect, it } from 'vitest';
import { Rng, hashSeed } from '../core/rng';
import type { Ability, PlayerCharacter } from '../core/types';
import { TOME_DEFS } from '../data/tomes';
import { heroBuild, paladinBuild, rangerBuild, wizardKnightBuild } from '../balance/builds';
import { arriveAt } from '../balance/floorFit.shared';
import { openBossChest } from '../balance/run';
import { lootFor, rewardWords } from '../game/puzzle';
import { itemCatalog } from './items';
import { parseSave, runFromSave, writeSave } from '../game/save';
import {
  CHEST_GRADES,
  TOME_RULE,
  applyLevelUp,
  chestLoot,
  createCharacter,
  effectiveAbilities,
  expectedTomesAt,
  expectedTomesThrough,
  finalAbilities,
  getItem,
  neededTomeAbility,
  readTome,
  shopStock,
  suggestedLevelChoices,
  tomeAbilityOf,
  tomeChance,
  tomeItemId,
  withReadTomes,
  type ChestGrade,
} from './index';

const ABILITY_LIST: Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

function withTome(pc: PlayerCharacter, ability: Ability): PlayerCharacter {
  return { ...pc, inventory: [...pc.inventory, { itemId: tomeItemId(ability), quantity: 1 }] };
}
const hero = (): PlayerCharacter => createCharacter(heroBuild('a', 'human', 'defense'));
const tomesIn = (loot: { items: { itemId: string }[] }): number => loot.items.filter((i) => tomeAbilityOf(i.itemId)).length;

describe('the tome items', () => {
  it('are six single-use books, one per ability, very rare, priced 0 (never sold)', () => {
    const tomes = itemCatalog().filter((i) => i.tome);
    expect(tomes.map((t) => t.tome).sort()).toEqual([...ABILITY_LIST].sort());
    for (const t of tomes) {
      expect(t.kind).toBe('consumable');
      expect(t.rarity).toBe('veryRare');
      expect(t.cost).toBe(0);
      expect(t.consumable).toBeUndefined();
      expect(t.description).toContain('+2');
    }
    expect(TOME_DEFS.map((t) => t.name)).toEqual([
      'Manual of Gainful Exercise',
      'Manual of Quickness of Action',
      'Manual of Bodily Health',
      'Tome of Clear Thought',
      'Tome of Understanding',
      'Tome of Leadership and Influence',
    ]);
  });

  it('are never in a shop', () => {
    for (let depth = 1; depth <= 20; depth++) for (const i of shopStock(depth, hero())) expect(i.tome).toBeUndefined();
  });

  it('are never in an ordinary chest (any depth, any grade), nor in a boss chest without the tome roll', () => {
    const grades: ChestGrade[] = ['gold', 'silver', 'bronze', 'none'];
    for (let depth = 1; depth <= 20; depth++) {
      for (let seed = 1; seed <= 60; seed++) {
        for (const grade of grades) {
          expect(tomesIn(chestLoot(depth, new Rng(seed), { grade }))).toBe(0);
          expect(tomesIn(chestLoot(depth, new Rng(seed), { grade, boss: true }))).toBe(0);
        }
      }
    }
  });
});

describe('reading a tome', () => {
  it('adds 2 to the ability, uses the book up, and needs the book', () => {
    const pc = hero();
    const before = finalAbilities(pc.build).str;
    const { pc: read, ability } = readTome(withTome(pc, 'str'), tomeItemId('str'));
    expect(ability).toBe('str');
    expect(finalAbilities(read.build).str).toBe(before + 2);
    expect(read.inventory.some((s) => s.itemId === tomeItemId('str'))).toBe(false);
    expect(read.build.tomes).toEqual({ str: 1 });
    expect(() => readTome(pc, tomeItemId('str'))).toThrow();
    expect(() => readTome(withTome(pc, 'str'), 'potion_healing')).toThrow();
  });

  it('raises the cap of 20 by 2, and stacks', () => {
    const pc = hero();
    pc.build.baseAbilities = { ...pc.build.baseAbilities, str: 20 };
    pc.build.abilityIncreases = {};
    expect(finalAbilities(pc.build).str).toBe(20);
    let cur = readTome(withTome(pc, 'str'), tomeItemId('str')).pc;
    expect(finalAbilities(cur.build).str).toBe(22);
    cur = readTome(withTome(cur, 'str'), tomeItemId('str')).pc;
    expect(finalAbilities(cur.build).str).toBe(24);
    expect(cur.build.tomes?.str).toBe(2);
    // another ability is untouched
    expect(finalAbilities(cur.build).dex).toBe(finalAbilities(pc.build).dex);
  });

  it('a Constitution tome that raises the modifier adds hit points for every level taken', () => {
    let pc = createCharacter(heroBuild('a', 'human', 'defense'));
    pc.build.baseAbilities = { ...pc.build.baseAbilities, con: 14 };
    pc.build.abilityIncreases = {};
    while (pc.level < 4) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
    const read = readTome(withTome(pc, 'con'), tomeItemId('con')).pc; // 14 -> 16: modifier +2 -> +3
    expect(read.maxHp - pc.maxHp).toBe(pc.level);
    expect(read.hp - pc.hp).toBe(pc.level);
  });

  it('survives level-ups (including ASIs) and a save', () => {
    let pc = readTome(withTome(hero(), 'str'), tomeItemId('str')).pc;
    const read = finalAbilities(pc.build).str;
    for (let i = 0; i < 6; i++) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
    expect(pc.build.tomes?.str).toBe(1);
    expect(finalAbilities(pc.build).str).toBeGreaterThanOrEqual(read);
    const { pc: after } = { pc };
    // The ASI cap is the ordinary 20, with the book's 2 on top.
    const noTome = { ...after.build, tomes: undefined } as typeof after.build;
    expect(finalAbilities(after.build).str).toBe(finalAbilities(noTome).str + 2);
    // save and load
    const store = new Map<string, string>();
    const storage = { get: (k: string) => store.get(k) ?? null, set: (k: string, v: string) => void store.set(k, v), remove: (k: string) => void store.delete(k) };
    writeSave(storage, { slot: 1, runSeed: 7, depth: 9, pc: after, shortRestsLeft: 1, tomePity: 3 });
    const loaded = parseSave(storage.get('twenty-floors.save.1'));
    expect(loaded).not.toBeNull();
    const run = runFromSave(loaded as NonNullable<typeof loaded>, 1);
    expect(run.pc.build.tomes).toEqual({ str: 1 });
    expect(finalAbilities(run.pc.build)).toEqual(finalAbilities(after.build));
    expect(run.tomePity).toBe(3);
  });

  it('an old save without tomes or pity loads as none read', () => {
    const store = new Map<string, string>();
    const storage = { get: (k: string) => store.get(k) ?? null, set: (k: string, v: string) => void store.set(k, v), remove: (k: string) => void store.delete(k) };
    writeSave(storage, { slot: 1, runSeed: 7, depth: 2, pc: hero(), shortRestsLeft: 1 });
    const run = runFromSave(parseSave(storage.get('twenty-floors.save.1')) as NonNullable<ReturnType<typeof parseSave>>, 1);
    expect(run.pc.build.tomes).toBeUndefined();
    expect(run.tomePity).toBeUndefined();
  });
});

describe('boss-chest drops', () => {
  const roll = (depth: number, pity: number, seed: number, grade: ChestGrade = 'silver'): number =>
    tomesIn(chestLoot(depth, new Rng(seed), { boss: true, grade, tome: { pity, ability: 'str' } }));

  it('only from floor 6, only in a boss chest, at most one per chest', () => {
    for (let seed = 1; seed <= 200; seed++) {
      expect(roll(5, 99, seed)).toBe(0);
      expect(roll(1, 99, seed)).toBe(0);
      expect(roll(6, 99, seed)).toBe(1);
      expect(tomesIn(chestLoot(8, new Rng(seed), { grade: 'silver', tome: { pity: 99, ability: 'str' } }))).toBe(0);
    }
  });

  it('chance: 8% on the first boss chest, 5 points more for each since the last tome, scaled by the lock grade', () => {
    expect(tomeChance(5, 10)).toBe(0);
    expect(tomeChance(6, 0)).toBeCloseTo(0.08);
    expect(tomeChance(6, 1)).toBeCloseTo(0.13);
    expect(tomeChance(10, 4)).toBeCloseTo(0.28);
    expect(tomeChance(10, 4, CHEST_GRADES.gold.magic)).toBeCloseTo(0.42);
    expect(tomeChance(10, 4, CHEST_GRADES.bronze.magic)).toBeCloseTo(0.14);
    expect(tomeChance(10, 4, CHEST_GRADES.none.magic)).toBe(0);
    expect(tomeChance(10, 100)).toBe(1);
  });

  it('a forced lock never pays one; gold pays more often than silver, silver more than bronze', () => {
    const count = (grade: ChestGrade): number => {
      let n = 0;
      for (let seed = 1; seed <= 3000; seed++) n += roll(10, 4, seed, grade);
      return n;
    };
    expect(count('none')).toBe(0);
    const [g, s, b] = [count('gold'), count('silver'), count('bronze')];
    expect(g).toBeGreaterThan(s);
    expect(s).toBeGreaterThan(b);
    expect(s / 3000).toBeGreaterThan(0.24);
    expect(s / 3000).toBeLessThan(0.32);
  });

  it('the pity counter moves up by one a chest and resets on a drop', () => {
    let pity = 0;
    let hero0 = hero();
    const seen: number[] = [];
    let dropped = false;
    for (let depth = 6; depth <= 20 && !dropped; depth++) {
      const r = openBossChest(hero0, depth, 123, pity);
      seen.push(r.pity);
      dropped = r.tome !== undefined;
      if (dropped) expect(r.pity).toBe(0);
      else expect(r.pity).toBe(pity + 1);
      pity = r.pity;
      hero0 = r.pc;
    }
    expect(seen.length).toBeGreaterThan(0);
    // With a counter high enough the chance is 1: a drop, and the counter is back to zero.
    const sure = openBossChest(hero(), 12, 5, 40);
    expect(sure.tome).toBeDefined();
    expect(sure.pity).toBe(0);
    expect(sure.pc.build.tomes).toBeDefined();
    expect(openBossChest(hero(), 5, 5, 40).tome).toBeUndefined();
  });

  it('the words promised by the lock are what is paid, and a tome is named in them', () => {
    const rng = (): Rng => new Rng(hashSeed(99, 'chest'));
    const tome = { pity: 40, ability: 'con' as Ability };
    const words = rewardWords(12, rng, true, 3, undefined, tome);
    expect(words.silver).toContain('Manual of Bodily Health');
    expect(words.gold).toContain('Manual of Bodily Health');
    expect(words.skip).not.toContain('Manual');
    const paid = lootFor(12, rng, 'silver', true, 3, undefined, tome);
    expect(paid.items.some((i) => i.itemId === tomeItemId('con'))).toBe(true);
    // an ordinary chest never mentions it
    expect(rewardWords(12, rng, false, 3, undefined, tome).silver).not.toContain('Manual');
  });

  it('yields about 2.9 tomes per 20-floor run at silver (between 2 and 3.5)', () => {
    const runs = 4000;
    let total = 0;
    for (let r = 0; r < runs; r++) {
      let pity = 0;
      for (let depth = 6; depth <= 20; depth++) {
        const n = tomesIn(chestLoot(depth, new Rng(hashSeed(r + 1, `boss:${depth}`)), { boss: true, grade: 'silver', tome: { pity, ability: 'str' } }));
        total += n;
        pity = n > 0 ? 0 : pity + 1;
      }
    }
    const mean = total / runs;
    expect(mean).toBeGreaterThan(2);
    expect(mean).toBeLessThan(3.5);
    // and the exact expectation agrees with the simulation
    expect(Math.abs(mean - expectedTomesThrough(20))).toBeLessThan(0.15);
  });
});

describe('which tome', () => {
  const cands = (pc: PlayerCharacter): Record<Ability, number> => effectiveAbilities(pc);

  it('is the lowest of the abilities the class needs (main, casting, Constitution), never an unused one', () => {
    const cases: { name: string; pc: PlayerCharacter; allowed: Ability[] }[] = [
      { name: 'shield Fighter', pc: createCharacter(heroBuild('a', 'human', 'defense')), allowed: ['str', 'con'] },
      { name: 'Ranger archer', pc: createCharacter(rangerBuild('a')), allowed: ['dex', 'wis', 'con'] },
      { name: 'Paladin', pc: createCharacter(paladinBuild('a')), allowed: ['str', 'cha', 'con'] },
      { name: 'Wizard Knight', pc: createCharacter(wizardKnightBuild('a')), allowed: ['str', 'int', 'con'] },
    ];
    for (const c of cases) {
      let cur = c.pc;
      const seen = new Set<Ability>();
      for (let i = 0; i < 12; i++) {
        const a = neededTomeAbility(cur);
        expect(c.allowed, `${c.name} read ${a}`).toContain(a);
        // it is the lowest of the allowed
        const s = cands(cur);
        expect(s[a]).toBe(Math.min(...c.allowed.map((x) => s[x])));
        seen.add(a);
        cur = readTome(withTome(cur, a), tomeItemId(a)).pc;
      }
      // twelve books spread over the needed abilities (the lowest rises first)
      expect(seen.size, c.name).toBeGreaterThanOrEqual(2);
    }
  });

  it('breaks ties toward the main ability, then the casting ability, then Constitution', () => {
    const pc = createCharacter(wizardKnightBuild('a'));
    pc.build.baseAbilities = { str: 14, dex: 10, con: 14, int: 14, wis: 10, cha: 10 };
    pc.build.abilityIncreases = {};
    expect(neededTomeAbility(pc)).toBe('str');
    pc.build.baseAbilities = { ...pc.build.baseAbilities, str: 16 };
    expect(neededTomeAbility(pc)).toBe('int');
    pc.build.baseAbilities = { ...pc.build.baseAbilities, int: 16 };
    expect(neededTomeAbility(pc)).toBe('con');
  });

  it('a Dexterity archer counts Dexterity as the main ability', () => {
    const pc = createCharacter(rangerBuild('a'));
    pc.build.baseAbilities = { str: 8, dex: 12, con: 16, int: 8, wis: 16, cha: 8 };
    pc.build.abilityIncreases = {};
    expect(neededTomeAbility(pc)).toBe('dex');
  });
});

describe('the harness hero', () => {
  it('carries the expected tomes for its depth: none to floor 9, 1 from 10, 2 from 15, 3 on floor 20', () => {
    expect([1, 6, 9, 10, 14, 15, 19, 20].map(expectedTomesAt)).toEqual([0, 0, 0, 1, 1, 2, 2, 3]);
    const count = (pc: PlayerCharacter): number => Object.values(pc.build.tomes ?? {}).reduce((n, x) => n + (x ?? 0), 0);
    expect(count(arriveAt(9).pc)).toBe(0);
    expect(count(arriveAt(10).pc)).toBe(1);
    expect(count(arriveAt(15).pc)).toBe(2);
    expect(count(arriveAt(20).pc)).toBe(3);
  });

  it('reads its books by the same rule as a drop (the lowest needed ability first)', () => {
    const pc = withReadTomes(createCharacter(heroBuild('a', 'human', 'defense')), 3);
    const tomes = pc.build.tomes ?? {};
    for (const a of Object.keys(tomes)) expect(['str', 'con']).toContain(a);
    expect(getItem(tomeItemId('str'))?.tome).toBe('str');
  });
});
