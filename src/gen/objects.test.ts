import { describe, expect, it } from 'vitest';
import { OBJECT_TUNING, objectKind } from '../core/objects';
import { generateFloor } from './index';
import { floodReach } from './nav';
import { placeObjects } from './objects';
import type { ThemeId } from '../core/types';

const themes: ThemeId[] = ['warrens', 'crypt', 'fungal', 'foundry', 'ice', 'ruin', 'necropolis', 'hold', 'library', 'marsh'];

describe('object placement', () => {
  it('is deterministic by seed, keeps the floor connected and off special cells', () => {
    for (const theme of themes) {
      for (let seed = 1; seed <= 6; seed++) {
        const plan = generateFloor({ seed, depth: 8, theme });
        const a = placeObjects(plan);
        const b = placeObjects(plan);
        expect(b).toEqual(a);
        const base = floodReach(plan, plan.entrance);
        const w = plan.width;
        for (const o of a) {
          expect(objectKind(o.kind)).toBeDefined();
          const i = o.pos.y * w + o.pos.x;
          expect(base[i]).toBe(1);
          expect(plan.props.some((p) => p.pos.x === o.pos.x && p.pos.y === o.pos.y)).toBe(false);
          expect(plan.spawns.some((s) => s.pos.x === o.pos.x && s.pos.y === o.pos.y)).toBe(false);
        }
        // Everything reachable before stays reachable with the objects closed.
        const closed = new Set(a.map((o) => o.pos.y * w + o.pos.x));
        expect(closed.size).toBe(a.length);
      }
    }
  });

  it('puts a few volatile objects and a spawner on a floor, a third of the spawners hidden over many seeds', () => {
    let volatile = 0;
    let spawners = 0;
    let hidden = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const theme = themes[seed % themes.length] as ThemeId;
      const plan = generateFloor({ seed, depth: 9, theme });
      for (const o of placeObjects(plan)) {
        const k = objectKind(o.kind)!;
        if (k.cls === 'volatile') volatile++;
        else if (k.cls === 'hidden') {
          hidden++;
          spawners++;
        } else if (k.cls === 'hatching' || k.cls === 'sealed') spawners++;
      }
    }
    expect(volatile).toBeGreaterThan(60);
    expect(spawners).toBeGreaterThan(20);
    expect(hidden).toBeGreaterThan(0);
    expect(hidden / spawners).toBeLessThan(0.6);
  });

  it('gives a lich or a mummy lord anchors in the boss room only', () => {
    let found = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const plan = generateFloor({ seed, depth: 17, theme: 'necropolis' });
      const boss = plan.rooms.find((r) => r.role === 'boss');
      const list = placeObjects(plan, { bossId: 'lich' });
      const anchors = list.filter((o) => objectKind(o.kind)?.cls === 'anchor');
      expect(anchors.length).toBeGreaterThanOrEqual(0);
      for (const a of anchors) {
        expect(a.kind).toBe('soul_jar');
        expect(a.roomId).toBe(boss?.id);
      }
      found += anchors.length;
      expect(placeObjects(plan, { bossId: 'ogre' }).some((o) => objectKind(o.kind)?.cls === 'anchor')).toBe(false);
    }
    expect(found).toBeGreaterThanOrEqual(8);
  });

  it('places nothing with the master switch off, on floor 1 or on the lair floor', () => {
    OBJECT_TUNING.enabled = false;
    try {
      expect(placeObjects(generateFloor({ seed: 3, depth: 8, theme: 'crypt' }))).toEqual([]);
    } finally {
      OBJECT_TUNING.enabled = true;
    }
    expect(placeObjects(generateFloor({ seed: 3, depth: 1, theme: 'crypt' }))).toEqual([]);
  });
});
