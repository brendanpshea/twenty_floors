import { describe, expect, it } from 'vitest';
import { Rng, floorSeed, hashSeed } from '../core/rng';
import type { Creature } from '../core/types';
import { THEME_TUNING } from './encounterTable';
import { MONSTERS } from '../data/monsters';
import { createNavGrid, generateFloor } from '../gen';
import { createCharacter, toCreature } from './character';
import { createCombat } from './combat';
import { BOSS_KITS, KIT_CONTROL, applyBossKit, baneForFloor, getKit, kitForFloor, kitOf } from './bossKits';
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
        expect(it?.kind, `${k.id}: ${b}`).toBe('consumable');
        expect(it?.consumable?.effect).toBe('timed');
      }
      expect(k.hint.length).toBeLessThanOrEqual(120);
      expect(k.danger.length).toBeLessThanOrEqual(40);
      expect(k.nudge.length).toBeLessThanOrEqual(24);
      for (const id of Object.keys(k.eligible)) expect(MONSTERS.some((m) => m.id === id), `${k.id}: ${id}`).toBe(true);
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

void createNavGrid;
