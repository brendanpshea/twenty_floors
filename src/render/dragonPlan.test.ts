import { Color, SRGBColorSpace } from 'three';
import { describe, expect, it } from 'vitest';
import { MONSTERS } from '../data/monsters';
import { AGE_SHAPE, AGES, breathColour, CHROMATIC, DRAGON_TUNING, dragonKind, dragonPlanFor, METALLIC, PALETTE, PARTS } from './dragonPlan';

const dragons = MONSTERS.filter((m) => m.type === 'dragon' && dragonKind(m.id));
const hsl = (hex: number): { h: number; s: number; l: number } => new Color(hex).getHSL({ h: 0, s: 0, l: 0 }, SRGBColorSpace);
const lightness = (hex: number): number => hsl(hex).l;

describe('dragon plans', () => {
  it('reads colour and age from the monster ids', () => {
    expect(dragonKind('young_red_dragon')).toEqual({ colour: 'red', age: 'young' });
    expect(dragonKind('ancient_white_dragon')).toEqual({ colour: 'white', age: 'ancient' });
    expect(dragonKind('black_dragon_wyrmling')).toEqual({ colour: 'black', age: 'wyrmling' });
    expect(dragonKind('adult_silver_dragon')).toEqual({ colour: 'silver', age: 'adult' });
    for (const id of ['kobold_warrior', 'half_dragon', 'wyvern', 'pseudodragon', 'dragon_turtle']) expect(dragonKind(id), id).toBeNull();
  });

  it('every dragon in the data has a plan, and every colour and age is covered', () => {
    expect(dragons.length).toBeGreaterThanOrEqual(18);
    const colours = new Set<string>();
    const ages = new Set<string>();
    for (const m of dragons) {
      const plan = dragonPlanFor(m, 'e0', false);
      expect(plan, m.id).not.toBeNull();
      expect(plan!.breath, m.id).toBeGreaterThan(0);
      colours.add(plan!.colour);
      ages.add(plan!.age);
    }
    expect([...colours].sort()).toEqual([...CHROMATIC, ...METALLIC].sort());
    expect([...ages].sort()).toEqual([...AGES].sort());
  });

  it('is deterministic per id and varies between ids', () => {
    const red = MONSTERS.find((m) => m.id === 'adult_red_dragon')!;
    const a = dragonPlanFor(red, 'x1', false)!;
    expect(dragonPlanFor(red, 'x1', false)).toEqual(a);
    const hexes = new Set(Array.from({ length: 12 }, (_, i) => dragonPlanFor(red, `y${i}`, false)!.skin?.a));
    expect(hexes.size).toBeGreaterThan(4);
    // Named and boss dragons sit on the middle of the family's range: the same colour whatever the id.
    expect(dragonPlanFor(red, 'b1', true)!.skin!.a).toBe(dragonPlanFor(red, 'b2', true)!.skin!.a);
  });

  it('keeps the hue jitter inside the family', () => {
    for (const colour of [...CHROMATIC, ...METALLIC]) {
      const m = dragons.find((d) => dragonKind(d.id)!.colour === colour)!;
      const [h0, h1] = PALETTE[colour].back.h;
      for (let i = 0; i < 20; i++) {
        const { h } = hsl(dragonPlanFor(m, `j${i}`, false)!.skin!.a);
        expect(h, colour).toBeGreaterThanOrEqual(h0 - 0.01);
        expect(h, colour).toBeLessThanOrEqual(h1 + 0.01);
      }
    }
  });

  it('chromatic dragons get a lighter belly and scales; metallic ones also a metal sheen', () => {
    for (const m of dragons) {
      const p = dragonPlanFor(m, 'e2', false)!;
      expect(lightness(p.belly!.a), m.id).toBeGreaterThan(lightness(p.skin!.a) - 0.03);
      expect(p.skin!.scales, m.id).toBeDefined();
      if (METALLIC.includes(p.colour)) {
        expect(p.metallic).toBe(true);
        expect(p.metal, m.id).toBeDefined();
        expect(p.metal!.sheen).toBeGreaterThan(0.3);
      } else {
        expect(p.metallic).toBe(false);
        expect(p.metal, m.id).toBeUndefined();
      }
    }
  });

  it('shape grows with age: longer neck, wider wings, chunkier body, smaller head for its size, bigger horns', () => {
    for (let i = 1; i < AGES.length; i++) {
      const a = AGE_SHAPE[AGES[i - 1]!];
      const b = AGE_SHAPE[AGES[i]!];
      expect(b.neck).toBeGreaterThan(a.neck);
      expect(b.wing).toBeGreaterThan(a.wing);
      expect(b.width).toBeGreaterThan(a.width);
      expect(b.head).toBeLessThan(a.head);
      expect(b.parts).toBeGreaterThan(a.parts);
    }
    const young = MONSTERS.find((m) => m.id === 'young_red_dragon')!;
    const ancient = MONSTERS.find((m) => m.id === 'ancient_red_dragon')!;
    const y = dragonPlanFor(young, 'e0', false)!;
    const o = dragonPlanFor(ancient, 'e0', false)!;
    expect(o.shape.wing).toBeGreaterThan(y.shape.wing);
    expect(o.shape.neck).toBeGreaterThan(y.shape.neck);
    expect(o.horns!.length).toBeGreaterThan(y.horns!.length);
  });

  it('gives each colour family its own horn, frill and crest design', () => {
    const sig = (c: keyof typeof PARTS): string => {
      const p = PARTS[c];
      return JSON.stringify([p.horns, !!p.nose, !!p.frill, !!p.crest]);
    };
    const all = [...CHROMATIC, ...METALLIC];
    expect(new Set(all.map(sig)).size).toBe(all.length);
  });

  it('draws the breath glow in the breath weapon\'s element', () => {
    const colour = (id: string): number => dragonPlanFor(MONSTERS.find((m) => m.id === id)!, 'e0', false)!.breath;
    expect(colour('young_red_dragon')).toBe(breathColour({ actions: [{ recharge: 5, damage: [{ dice: '1d6', type: 'fire' }] } as never] }, 'red'));
    expect(colour('young_red_dragon')).not.toBe(colour('young_blue_dragon'));
    expect(colour('young_black_dragon')).not.toBe(colour('young_white_dragon'));
  });

  it('the off switches remove the pieces', () => {
    const m = dragons[0]!;
    expect(dragonPlanFor(m, 'e0', false, { ...DRAGON_TUNING, enabled: false })).toBeNull();
    const p = dragonPlanFor(m, 'e0', false, { ...DRAGON_TUNING, skin: false, parts: false, proportions: false })!;
    expect(p.skin).toBeUndefined();
    expect(p.horns).toBeUndefined();
    expect(p.shape).toEqual({ width: 1, height: 1, head: 1, neck: 1, wing: 1 });
  });
});
