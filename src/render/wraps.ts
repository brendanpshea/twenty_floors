import type { BufferGeometry } from 'three';
import { mergeGeos, rng } from './procgeo';
import { leaves, strand } from './spellGround';

/** What a creature held by a binding spell wears, made for a figure 1.8 units tall with its feet at 0 (statusMarks.ts scales it). */

type P3 = [number, number, number];

/** Vines that climb the body in two opposite spirals, with roots spread at the feet. */
export function vineWrap(): BufferGeometry {
  const r = rng(4243);
  const parts: BufferGeometry[] = [];
  const leafAt: P3[] = [];
  for (let k = 0; k < 3; k++) {
    const pts: P3[] = [];
    const N = 20;
    const way = k === 1 ? -1 : 1;
    const top = [1.35, 1.1, 0.8][k]!;
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const a = (k / 3) * Math.PI * 2 + way * u * Math.PI * 3.4;
      const d = 0.78 - 0.32 * Math.min(1, u * 2.2) + 0.04 * Math.sin(i * 2.1 + k);
      const p: P3 = [Math.cos(a) * d, 0.02 + u * top, Math.sin(a) * d];
      pts.push(p);
      if (i > 2 && i % 2 === k % 2) leafAt.push(p);
    }
    parts.push(strand(pts, 0.12, 0.05, 5, 0x35521f, 0x8fd044));
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + r() * 0.5;
    const L = 1 + r() * 0.35;
    parts.push(strand([[Math.cos(a) * 0.45, 0.3, Math.sin(a) * 0.45], [Math.cos(a + 0.15) * 0.75, 0.13, Math.sin(a + 0.15) * 0.75], [Math.cos(a) * L, -0.02, Math.sin(a) * L]], 0.11, 0.04, 5, 0x4c7828, 0x35521f));
  }
  parts.push(leaves(leafAt, 0.34, r));
  return mergeGeos(parts)!;
}

/** Bands of silk across the body at odd angles, held to the floor by stretched strands. */
export function webWrap(): BufferGeometry {
  const r = rng(911);
  const parts: BufferGeometry[] = [];
  const A = 0xffffff;
  const B = 0xd4dbe8;
  // Six flat-ish bands, each at its own slant, so they cross each other and leave gaps.
  for (let k = 0; k < 6; k++) {
    const y = 0.3 + k * 0.17;
    const tilt = (k % 2 ? 1 : -1) * (0.35 + r() * 0.45);
    const dir = k * 1.9 + r();
    const d = 0.47 - 0.05 * Math.abs(k - 2) * 0.5;
    const pts: P3[] = Array.from({ length: 13 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2;
      const wob = d * (1 + 0.07 * Math.sin(a * 3 + k));
      return [Math.cos(a) * wob, y + Math.cos(a - dir) * d * tilt, Math.sin(a) * wob];
    });
    const w = 0.045 + (k % 3) * 0.018;
    parts.push(strand(pts, w, w, 4, A, B));
  }
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + r() * 0.4;
    const y = 0.5 + r() * 0.8;
    const L = 1 + r() * 0.4;
    parts.push(strand([[Math.cos(a) * 0.46, y, Math.sin(a) * 0.46], [Math.cos(a) * L * 0.75, y * 0.4, Math.sin(a) * L * 0.75], [Math.cos(a) * L, 0.03, Math.sin(a) * L]], 0.045, 0.03, 3, A, B));
  }
  return mergeGeos(parts)!;
}
