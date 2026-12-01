import { Soup } from '../procgeoTheme';
import type { PG, RGB, V3 } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

/**
 * Glowing floor sigil (~1.8 across), all flat quads just above the floor and drawn unlit: a broken outer ring of arcs,
 * a full middle ring, eight invented chevron and hook marks between them, a rotated square and a swirling tail inside.
 * Deliberately not a pentagram, a hexagram or lettering.
 */
export function buildSigil(_look: ThemeLook): PG {
  const s = new Soup();
  const w = (l: number): RGB => [l, l, l];
  const y = 0.03;
  /** A flat strip from (x0,z0) to (x1,z1), `t` wide. */
  const seg = (x0: number, z0: number, x1: number, z1: number, t: number, l: number, dy = 0): void => {
    const dx = x1 - x0, dz = z1 - z0;
    const len = Math.hypot(dx, dz) || 1;
    const nx = (-dz / len) * (t / 2), nz = (dx / len) * (t / 2);
    const a: V3 = [x0 - nx, y + dy, z0 - nz], b: V3 = [x1 - nx, y + dy, z1 - nz], c: V3 = [x1 + nx, y + dy, z1 + nz], d: V3 = [x0 + nx, y + dy, z0 + nz];
    s.quad(a, d, c, b, w(l)); // wound so the face points up
  };
  const arc = (r: number, a0: number, a1: number, steps: number, t: number, l: number, dy = 0): void => {
    for (let i = 0; i < steps; i++) {
      const u0 = a0 + ((a1 - a0) * i) / steps, u1 = a0 + ((a1 - a0) * (i + 1)) / steps;
      seg(Math.cos(u0) * r, Math.sin(u0) * r, Math.cos(u1) * r, Math.sin(u1) * r, t, l, dy);
    }
  };
  // broken outer ring: three long arcs and three gaps
  for (let k = 0; k < 3; k++) arc(0.86, (k / 3) * Math.PI * 2 + 0.12, ((k + 1) / 3) * Math.PI * 2 - 0.2, 5, 0.11, 1.6);
  arc(0.62, 0, Math.PI * 2, 12, 0.08, 1.4); // middle ring
    // eight marks between the rings, alternating chevrons and hooks
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + 0.3;
    const r = 0.74;
    const cx = Math.cos(a) * r, cz = Math.sin(a) * r;
    const tx = -Math.sin(a), tz = Math.cos(a);
    const ox = Math.cos(a), oz = Math.sin(a);
    if (k % 2 === 0) {
      seg(cx - tx * 0.07 + ox * 0.05, cz - tz * 0.07 + oz * 0.05, cx, cz - 0.0 - 0.0, 0.055, 1.8);
      seg(cx, cz, cx + tx * 0.07 + ox * 0.05, cz + tz * 0.07 + oz * 0.05, 0.055, 1.8);
    } else {
      seg(cx - ox * 0.06, cz - oz * 0.06, cx + ox * 0.06, cz + oz * 0.06, 0.055, 1.8);
      seg(cx + ox * 0.06, cz + oz * 0.06, cx + ox * 0.06 + tx * 0.07, cz + oz * 0.06 + tz * 0.07, 0.055, 1.8);
    }
  }
  // rotated square inside the middle ring
  const q = 0.42;
  const sq: [number, number][] = [[0, q], [q, 0], [0, -q], [-q, 0]];
  for (let i = 0; i < 4; i++) seg(sq[i]![0], sq[i]![1], sq[(i + 1) % 4]![0], sq[(i + 1) % 4]![1], 0.07, 1.6, 0.002);
  // a three-armed swirl in the centre, each arm a spiralling arc
  for (let k = 0; k < 3; k++) {
    const base = (k / 3) * Math.PI * 2;
    for (let i = 0; i < 4; i++) {
      const u0 = base + i * 0.35, u1 = base + (i + 1) * 0.35;
      const r0 = 0.06 + i * 0.05, r1 = 0.06 + (i + 1) * 0.05;
      seg(Math.cos(u0) * r0, Math.sin(u0) * r0, Math.cos(u1) * r1, Math.sin(u1) * r1, 0.06, 2.0, 0.004);
    }
  }
  s.quad([-0.05, y + 0.005, 0], [0, y + 0.005, 0.05], [0.05, y + 0.005, 0], [0, y + 0.005, -0.05], w(1.7)); // centre dot
  return { lit: null, glow: s.geo(), glowKind: 'steady' };
}
