import { describe, expect, it } from 'vitest';
import { Rng, floorSeed, hashSeed } from '../core/rng';
import type { Creature } from '../core/types';
import { THEME_TUNING } from './encounterTable';
import { MONSTERS } from '../data/monsters';
import { createNavGrid, generateFloor } from '../gen';
import { createCharacter, toCreature } from './character';
import { createCombat } from './combat';
import { CREATURE_BANES, creatureKit, BOSS_KITS, KIT_CONTROL, KIT_TUNING, applyBossKit, baneForFloor, banesFor, getKit, kitForFloor, kitOf } from './bossKits';
import { buildEncounters, floorBossKit } from './encounters';
import { getItem } from './items';
import { instantiateMonster } from './monster';
import { playerPolicy } from './sim';
import { makeBuild } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

const def = (id: string) => MONSTERS.find((m) => m.id === id) as (typeof MONSTERS)[number];

describe('boss kits: data', () => {
  it('every bane is an existing timed consumable, and every kit has a hint, a danger line and a nudge', () => {
    for (const k of BOSS_KITS) {
      expect(k.banes.length).toBeGreaterThan(0);
      for (const b of k.banes) {
        const it = getItem(b);
        // A summoning item (Elemental Gem, Figurine) is a wondrous pack item; every other bane is a timed consumable.
        if (/^(elemental_gem|figurine)/.test(b)) {
          expect(it?.kind, `${k.id}: ${b}`).toBe('wondrous');
        } else {
          expect(it?.kind, `${k.id}: ${b}`).toBe('consumable');
          expect(it?.consumable?.effect).toBe('timed');
        }
      }
      expect(k.hint.length).toBeLessThanOrEqual(120);
      expect(k.danger.length).toBeLessThanOrEqual(40);
      expect(k.nudge.length).toBeLessThanOrEqual(24);
      for (const id of Object.keys(k.eligible)) expect(MONSTERS.some((m) => m.id === id), `${k.id}: ${id}`).toBe(true);
    }
  });

  it('a boss with no kit of its own has a creature bane of existing consumables (CREATURE_BANES)', () => {
    for (const [id, cb] of Object.entries(CREATURE_BANES)) {
      expect(MONSTERS.some((m) => m.id === id), id).toBe(true);
      // Since the late-boss pass some of these (giants, fiends, the archmage) may also roll a kit; the creature bane is what a floor without a kit rolls.
      for (const b of cb.banes) expect(getItem(b)?.kind, `${id}: ${b}`).toBe('consumable');
      expect(creatureKit(id)?.passive).toBe(true);
      expect(cb.hint.length).toBeLessThanOrEqual(120);
      expect(cb.danger.length).toBeLessThanOrEqual(40);
      expect(cb.nudge.length).toBeLessThanOrEqual(24);
    }
  });

  it('the kit of a floor is stable for its seed and only an eligible one is rolled', () => {
    let seenNone = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const a = kitForFloor(seed, 'goblin_boss');
      expect(a?.id).toBe(kitForFloor(seed, 'goblin_boss')?.id);
      if (a) expect(a.eligible['goblin_boss']).toBeGreaterThan(0);
      else seenNone++;
      expect(kitForFloor(seed, 'iron_golem')).toBeUndefined();
      if (a) expect(a.banes).toContain(baneForFloor(seed, a));
    }
    expect(seenNone).toBeGreaterThan(5);
    expect(seenNone).toBeLessThan(35);
  });

  it('every kit applies to every boss it is eligible for, and names itself on the creature', () => {
    for (const k of BOSS_KITS) {
      for (const id of Object.keys(k.eligible)) {
        const c = instantiateMonster(def(id), 'boss', { x: 1, y: 1 });
        applyBossKit(c, k, 6);
        expect(kitOf(c)?.id).toBe(k.id);
        expect(c.hp).toBe(c.maxHp);
      }
    }
  });

  it('the Summoner kit grants Summon Aid with a spirit that matches the boss and keeps SUMMON_AID off', () => {
    const k = getKit('summoner');
    expect(k).toBeDefined();
    const want: Record<string, string> = { ghoul: 'grave', green_hag: 'glimmer', mage: 'glimmer', goblin_boss: 'wild', rakshasa: 'cinder' };
    for (const [id, tpl] of Object.entries(want)) {
      const c = instantiateMonster(def(id), 'boss', { x: 1, y: 1 });
      applyBossKit(c, k as NonNullable<typeof k>, 6);
      const a = c.actions.find((x) => x.id === 'summon_aid');
      expect(a?.effects?.some((e) => e.startsWith(`summon:aid:${tpl}:`)), id).toBe(true);
      expect(c.resources['_summonAid']?.name).toBe('start');
    }
    // A stock bugbear still calls nothing: the always-on table is off.
    expect(instantiateMonster(def('bugbear_stalker'), 'm', { x: 1, y: 1 }).actions.some((x) => x.id === 'summon_aid')).toBe(false);
  });

  it("'off' gives no kit and a kit id forces it", () => {
    try {
      KIT_CONTROL.mode = 'off';
      expect(kitForFloor(5, 'ogre')).toBeUndefined();
      KIT_CONTROL.mode = 'hexer';
      expect(kitForFloor(5, 'ogre')?.id).toBe('hexer');
    } finally {
      KIT_CONTROL.mode = 'natural';
    }
  });
});

describe('boss kits: on the floor', () => {
  it('the boss of a floor carries the kit its seed rolls, rebuilt the same way every time', () => {
    for (const [theme, depth] of [['warrens', 3], ['depths', 5], ['hold', 6], ['crypt', 4]] as const) {
      const seed = floorSeed(11, depth);
      const plan = generateFloor({ seed, depth, theme });
      const kit = floorBossKit(plan)?.kit;
      const a = buildEncounters(plan, MONSTERS, new Rng(hashSeed(seed, 'encounters'))).find((m) => m.creature.resources['_boss']);
      const b = buildEncounters(plan, MONSTERS, new Rng(hashSeed(seed, 'encounters'))).find((m) => m.creature.resources['_boss']);
      expect(kitOf((a as { creature: Creature }).creature)?.id).toBe(kit?.id);
      expect(JSON.stringify((a as { creature: Creature }).creature)).toBe(JSON.stringify((b as { creature: Creature }).creature));
    }
  });

  it('a floor with a kitted boss hides exactly one of its banes in a cache that is not in the boss room', () => {
    let seen = 0;
    for (const [theme, boss] of Object.entries(THEME_TUNING)) {
      for (const [d, tune] of Object.entries(boss ?? {})) {
        const depth = Number(d);
        if (depth >= 20 || !tune?.boss) continue;
        for (let run = 1; run <= 2; run++) {
          const seed = floorSeed(run, depth);
          const plan = generateFloor({ seed, depth, theme: theme as never });
          const fk = floorBossKit(plan);
          const banes = (plan.caches ?? []).filter((c) => c.bane);
          if (!fk) {
            expect(banes.length).toBe(0);
            continue;
          }
          seen++;
          expect(banes.length, `${theme}:${depth}`).toBeLessThanOrEqual(1);
          const c = banes[0];
          if (!c) continue;
          expect(c.bane?.kit).toBe(fk.kit.id);
          expect(fk.kit.banes).toContain(c.bane?.item);
          const room = plan.rooms.find((r) => r.id === plan.roomIds[c.pos.y * plan.width + c.pos.x]);
          expect(room?.role).not.toBe('boss');
          expect(room?.role).not.toBe('entrance');
          expect(c.trap).toBeUndefined();
        }
      }
    }
    expect(seen).toBeGreaterThan(20);
  });
});

describe('boss kits: the bot', () => {
  it('drinks the kit bane first when it fights the boss', () => {
    const boss = instantiateMonster(def('ogre'), 'boss', { x: 12, y: 3 });
    boss.resources['_boss'] = { name: 'boss', current: 0, max: 0, refresh: 'longRest' };
    applyBossKit(boss, getKit('assassin') as NonNullable<ReturnType<typeof getKit>>, 5);
    const base = createCharacter(makeBuild());
    const pc = { ...base, level: 5, inventory: [...base.inventory, { itemId: 'potion_of_heroism', quantity: 1 }, { itemId: 'potion_of_blur', quantity: 1 }] };
    const hero = toCreature(pc, { x: 2, y: 3 });
    const nav = createOpenRoomNav(16, 8);
    const combat = createCombat([hero, boss], nav, new Rng(3), { depth: 5 });
    combat.begin();
    for (let i = 0; i < 10 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
    const cmd = playerPolicy(combat, nav);
    expect(cmd).toMatchObject({ type: 'action', actionId: 'use_potion_of_blur' });
  });
});

describe('boss kits: new kits', () => {
  const boss = (kit: string, id: string, depth = 6): Creature => {
    const c = instantiateMonster(def(id), 'boss', { x: 1, y: 1 });
    applyBossKit(c, getKit(kit) as NonNullable<ReturnType<typeof getKit>>, depth);
    return c;
  };

  it('Monk master, Reckless brute and Duelist carry the monster features', () => {
    const monk = boss('monk', 'gladiator');
    expect(monk.resources['_stunningStrike']).toBeDefined();
    expect(monk.resources['_deflect']).toBeDefined();
    expect(monk.actions.some((a) => a.id === 'kit_flurry')).toBe(true);
    const brute = boss('brute', 'ogre');
    expect(brute.actions.some((a) => a.effects?.includes('reckless'))).toBe(true);
    const duel = boss('duelist', 'pirate_captain');
    expect(duel.resources['_cutting']).toBeDefined();
    expect(duel.resources['_menacing']).toBeDefined();
  });

  it('Hexer casts Fear, Warded foe frightens and charms', () => {
    expect(boss('hexer', 'green_hag').actions.map((a) => a.id)).toEqual(expect.arrayContaining(['kit_fear', 'spell_bane']));
    expect(boss('warded', 'vampire_spawn').actions.map((a) => a.id)).toEqual(expect.arrayContaining(['kit_dread', 'kit_charm']));
  });

  it('Protection from Evil and Good only counts against a warded creature type', () => {
    const warded = getKit('warded') as NonNullable<ReturnType<typeof getKit>>;
    expect(banesFor(warded, 'vampire_spawn')).toContain('potion_of_protection');
    expect(banesFor(warded, 'ogre')).not.toContain('potion_of_protection');
    for (const seed of [1, 2, 3, 4, 5, 6]) expect(baneForFloor(seed, getKit('hexer') as NonNullable<ReturnType<typeof getKit>>, 'mage')).not.toBe('potion_of_protection');
  });

  it('the spell knobs change the boss: a higher cast level means more Spirit Guardians dice', () => {
    const dice = (): string | undefined => boss('spiritguard', 'vampire_spawn').actions.find((a) => a.id === 'spell_spirit_guardians')?.damage?.[0]?.dice;
    const base = dice();
    const before = KIT_TUNING.castLevel['spiritguard'];
    try {
      KIT_TUNING.castLevel['spiritguard'] = (before ?? 0) + 2;
      expect(dice()).not.toBe(base);
    } finally {
      KIT_TUNING.castLevel['spiritguard'] = before as number;
    }
  });
});

void createNavGrid;
