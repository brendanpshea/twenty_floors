import type { BufferGeometry } from 'three';
import { GeoBuilder } from '../gb';
import type { ThemeLook } from '../themeLooks';
import { mergeGeos, ribbon, rng } from '../procgeo';
import type { CommonGeo } from './shared';

/**
 * Corner cobweb (north-west corner, rotated per instance by props.ts): radial threads fan out of the corner, spiral rings between
 * them sag toward the corner like catenaries, and a few strands drape down the two walls. Threads are 2-triangle ribbons.
 * A small spider hangs near the middle. ~140 triangles.
 */
export function cobweb(_look: ThemeLook, variant: number): CommonGeo {
  const r = rng(3301 + variant * 811);
  const col = 0xe4e4ee;
  const cx = -0.92, cz = -0.92, y0 = 1.55;
  const spokes = 5 + (variant % 3);
  const ang: number[] = [];
  for (let i = 0; i < spokes; i++) ang.push((i / (spokes - 1)) * (Math.PI / 2) + (i > 0 && i < spokes - 1 ? (r() - 0.5) * 0.14 : 0));
  const len = 1.55 + r() * 0.25;
  const pt = (a: number, d: number, sag = 0): [number, number, number] => [cx + Math.cos(a) * d, y0 - d * 0.1 - sag, cz + Math.sin(a) * d];
  const parts: BufferGeometry[] = [];
  for (const a of ang) parts.push(ribbon(pt(a, 0.02), pt(a, len, 0.06), 0.055, col));
  const rings = 3 + (variant % 2);
  for (let k = 1; k <= rings; k++) {
    const d = (k / rings) * len * 0.92;
    for (let i = 0; i < spokes - 1; i++) {
      const a0 = ang[i]!, a1 = ang[i + 1]!;
      const am = (a0 + a1) / 2;
      const m = pt(am, d * 0.93, 0.09 + 0.02 * k);
      parts.push(ribbon(pt(a0, d), m, 0.045, col), ribbon(m, pt(a1, d), 0.045, col));
    }
  }
  // strands draped down both walls
  const wall: [number, number, number] = [0.7, 0, 0.7];
  for (const [x, z] of [[cx + 0.03, cz + 0.5], [cx + 0.5, cz + 0.03], [cx + 0.03, cz + 1.05]] as const)
    parts.push(ribbon([x, y0 - 0.02, z], [x, y0 - 0.55 - r() * 0.3, z], 0.05, col, wall));
  const g = new GeoBuilder();
  const sp = pt(0.78, 0.85, 0.2);
  g.ico(0.07, 0, 0x6a6a76, { x: sp[0], y: sp[1] - 0.04, z: sp[2], sy: 0.7 });
  for (const s of [-1, 1]) for (const k of [-1, 0, 1]) g.box(0.012, 0.012, 0.16, 0x6a6a76, { x: sp[0] + s * 0.09, y: sp[1] - 0.04, z: sp[2] + k * 0.04, ry: s * 0.6 + k * 0.3 });
  parts.push(g.build() as BufferGeometry);
  return { lit: mergeGeos(parts), glow: null };
}
