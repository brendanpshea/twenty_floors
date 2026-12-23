import { BoxGeometry, ConeGeometry, CylinderGeometry, DoubleSide, Mesh, MeshLambertMaterial, TorusGeometry } from 'three';
import type { FolkSpec } from '../core/heroFace';
import { Kit, ball, bead, featherGeo, lerpHex, lowBall, mul, shaded } from './bodyKit';
import type { V3 } from './bodyKit';

/**
 * What makes a hero read as their species and as the face the player picked, on the shared hero rigs: a dragonborn's whole head and tail, a
 * tiefling's horns and tail, elf and orc ears, tusks, beards, long hair, braids and curls. One merged mesh on the head bone and one on the
 * hips. Head-bone frame: +y up, +z forward, the rig's head spanning y 0..1 and about 0.55 to each side.
 */

export interface Folk {
  head?: Mesh;
  hips?: Mesh;
  material: MeshLambertMaterial;
  dispose(): void;
}

const SIDES = [1, -1] as const;
const HORN = 0x3c2a30;
const IVORY = 0xf0e6d0;

/** A run of tapering limbs through the points. */
function run(k: Kit, pts: V3[], r0: number, r1: number, color: number | ((i: number) => number), sides = 6): void {
  const n = pts.length - 1;
  for (let i = 0; i < n; i++) {
    const c = typeof color === 'number' ? color : color(i);
    k.limb(pts[i]!, pts[i + 1]!, r0 + ((r1 - r0) * i) / n, r0 + ((r1 - r0) * (i + 1)) / n, c, sides, i === n - 1 ? 'end' : i === 0 ? 'both' : 'end');
  }
}
const side = (sx: number, pts: V3[]): V3[] => pts.map(([x, y, z]) => [x * sx, y, z]);

/** Horns in two tones, ringed, by style; the same shapes serve the tiefling and the dragonborn. */
function horns(k: Kit, style: FolkSpec['horns'], color: number, dragon: boolean): void {
  const ringed = (i: number): number => mul(color, i % 2 ? 0.82 : 1.08);
  for (const sx of SIDES) {
    if (style === 'ram') run(k, side(sx, [[0.26, 0.92, 0.12], [0.45, 1.1, 0.0], [0.62, 1.02, -0.16], [0.7, 0.8, -0.14], [0.66, 0.62, 0.02], [0.62, 0.62, 0.18]]), 0.12, 0.035, ringed);
    else if (style === 'tall') run(k, side(sx, [[0.26, 0.92, 0.18], [0.38, 1.14, 0.14], [0.42, 1.36, 0.02], [0.36, 1.54, -0.1]]), 0.1, 0.025, ringed);
    else if (style === 'antlers') {
      run(k, side(sx, [[0.2, 0.86, 0.0], [0.34, 1.12, -0.14], [0.36, 1.4, -0.24], [0.48, 1.62, -0.24]]), 0.07, 0.02, color);
      run(k, side(sx, [[0.34, 1.12, -0.14], [0.5, 1.26, -0.04]]), 0.045, 0.016, color);
      run(k, side(sx, [[0.36, 1.4, -0.24], [0.26, 1.58, -0.36]]), 0.04, 0.014, color);
    } else if (style === 'back') run(k, side(sx, dragon ? [[0.22, 0.84, -0.04], [0.32, 1.02, -0.3], [0.38, 1.08, -0.58], [0.4, 1.02, -0.84]] : [[0.24, 0.92, 0.2], [0.34, 1.12, 0.1], [0.4, 1.24, -0.12], [0.38, 1.26, -0.36]]), 0.105, 0.025, ringed);
  }
}

/** The dragon's head: domed skull, long snout over a pale jaw, brows over slit eyes, cheek spines and a crest that follows the portrait. */
export function dragonHeadKit(scale: number, horn: FolkSpec['horns'] = 'back', goatee = false): Kit {
  const k = new Kit();
  const pale = lerpHex(scale, 0xfff0c8, 0.55);
  const dark = mul(scale, 0.55);
  const col = shaded(scale, pale);
  k.limb([0, -0.08, -0.06], [0, 0.35, -0.04], 0.3, 0.34, col, 9, 'none');
  k.add(ball(), col, [0, 0.55, -0.03], [0.45, 0.41, 0.47]);
  // snout, nostrils, jaw
  k.limb([0, 0.5, 0.26], [0, 0.4, 0.76], 0.31, 0.19, col, 8);
  k.add(ball(), col, [0, 0.47, 0.78], [0.18, 0.11, 0.13]);
  k.limb([0, 0.24, 0.2], [0, 0.21, 0.7], 0.22, 0.13, pale, 7);
  k.add(new BoxGeometry(0.37, 0.022, 0.52), mul(dark, 0.6), [0, 0.302, 0.6], [1, 1, 1], [0.07, 0, 0]);
  for (const sx of SIDES) {
    k.add(bead(), mul(dark, 0.5), [sx * 0.085, 0.53, 0.875], [0.036, 0.026, 0.026]);
    for (const [x, z] of [[0.16, 0.8], [0.2, 0.64], [0.23, 0.48]] as const) k.add(new ConeGeometry(0.026, 0.09, 4), 0xfffaf0, [sx * x, 0.275, z], [1, 1, 1], [Math.PI, 0, 0]);
    k.add(lowBall(), 0xffc83a, [sx * 0.3, 0.63, 0.33], [0.1, 0.1, 0.085]);
    k.add(bead(), 0x1c1418, [sx * 0.33, 0.63, 0.402], [0.024, 0.074, 0.03]);
    k.limb([sx * 0.14, 0.74, 0.5], [sx * 0.42, 0.8, 0.12], 0.05, 0.085, dark, 5);
    for (const i of [0, 1]) k.add(new ConeGeometry(0.06, 0.28, 4), pale, [sx * (0.46 + i * 0.02), 0.42 - i * 0.16, 0.02 - i * 0.08], [1, 1, 0.7], [-0.7, 0, -sx * 1.35]);
    if (horn === 'fins')
      for (let i = 0; i < 4; i++) k.add(new ConeGeometry(0.1, 0.62 - i * 0.07, 3), i % 2 ? pale : mul(scale, 1.2), [sx * (0.56 + i * 0.02), 0.78 - i * 0.17, -0.22], [1, 1, 0.3], [-0.55, 0, -sx * (0.65 + i * 0.32)]);
    if (horn === 'hood') k.add(ball(), shaded(scale, dark), [sx * 0.38, 0.3, -0.16], [0.36, 0.52, 0.12], [0.1, -sx * 0.25, sx * 0.12]);
  }
  if (horn === 'feathers')
    for (let i = 0; i < 11; i++) {
      const a = (i / 10 - 0.5) * 3.3;
      const c = [0xd8502c, 0xe8a030, 0x3a9a58][i % 3]!;
      k.add(featherGeo(), (_x, _y, z) => (z > 0.6 ? mul(c, 0.65) : c), [Math.sin(a) * 0.3, 0.62 + Math.cos(a) * 0.28, -0.14], [0.15, 0.03, 0.6], [-Math.PI / 2 + Math.cos(a) * 0.3, 0, -a], true);
    }
  else horns(k, horn, lerpHex(IVORY, dark, 0.25), true);
  // A row of spines down the back of the head.
  if (horn !== 'feathers') for (let i = 0; i < 4; i++) k.add(new ConeGeometry(0.075, 0.24 - i * 0.02, 4), dark, [0, 0.98 - i * i * 0.05, 0.0 - i * 0.16], [0.6, 1, 1], [-0.5 - i * 0.3, 0, 0]);
  if (goatee) for (const x of [-0.07, 0, 0.07]) k.add(new ConeGeometry(0.045, 0.24, 4), pale, [x, 0.02 - (x ? 0 : 0.04), 0.6], [1, 1, 1], [Math.PI - 0.15, 0, 0]);
  return k;
}

function beard(k: Kit, kind: NonNullable<FolkSpec['beard']>, hair: number): void {
  const col = shaded(hair, mul(hair, 0.7));
  if (kind === 'goatee') {
    k.add(ball(), col, [0, 0.06, 0.5], [0.12, 0.1, 0.09]);
    k.add(new ConeGeometry(0.1, 0.3, 6), col, [0, -0.1, 0.52], [1, 1, 0.75], [Math.PI - 0.1, 0, 0]);
    return;
  }
  // Sideburns to the cheeks, a full bib, and a moustache drooping to each side.
  k.add(ball(), col, [0, -0.01, 0.46], [0.36, 0.2, 0.2]);
  k.limb([0, -0.05, 0.5], [0, -0.42, 0.52], 0.27, 0.1, col, 8);
  for (const sx of SIDES) {
    k.limb([sx * 0.5, 0.36, 0.16], [sx * 0.36, 0.06, 0.4], 0.09, 0.15, col, 6);
    k.limb([sx * 0.03, 0.235, 0.6], [sx * 0.25, 0.13, 0.55], 0.075, 0.035, mul(hair, 1.15), 6);
    k.limb([sx * 0.18, -0.08, 0.52], [sx * 0.2, -0.36, 0.52], 0.13, 0.055, mul(hair, 0.88), 6);
    if (kind === 'braided') {
      k.add(new TorusGeometry(0.07, 0.03, 4, 8), 0xd8a83c, [sx * 0.2, -0.36, 0.52], [1, 1, 1], [Math.PI / 2, 0, 0]);
      k.limb([sx * 0.2, -0.38, 0.52], [sx * 0.21, -0.54, 0.53], 0.075, 0.03, col, 6);
    }
  }
  if (kind === 'braided') k.add(new TorusGeometry(0.1, 0.035, 4, 9), 0xd8a83c, [0, -0.4, 0.52], [1, 1, 1], [Math.PI / 2, 0, 0]);
}

function hairKit(k: Kit, spec: FolkSpec, hair: number): void {
  const col = shaded(hair, mul(hair, 0.72));
  if (spec.style === 'long') {
    // A fall of hair close behind the head, breaking into locks over the shoulders.
    k.add(ball(), col, [0, 0.24, -0.2], [0.47, 0.42, 0.3]);
    for (let i = 0; i < 9; i++) {
      const a = Math.PI + (i / 8 - 0.5) * 3.1;
      const x = Math.sin(a);
      const z = Math.cos(a);
      k.limb([x * 0.4, 0.36, z * 0.3 - 0.1], [x * 0.45, -0.3 - (i % 2) * 0.09, z * 0.32 - 0.12], 0.17, 0.05, i % 2 ? col : mul(hair, 0.88), 5, 'end');
    }
  } else if (spec.style === 'braids') {
    for (const sx of SIDES) {
      const pts: V3[] = [[0.47, 0.42, 0.14], [0.52, 0.2, 0.26], [0.5, 0.0, 0.34], [0.46, -0.2, 0.38], [0.44, -0.38, 0.39]];
      for (let i = 0; i < 5; i++) {
        const [x, y, z] = pts[i]!;
        k.add(lowBall(), mul(hair, i % 2 ? 0.85 : 1.08), [sx * x, y, z], [0.105 - i * 0.008, 0.13, 0.1 - i * 0.008], [0, 0, sx * (i % 2 ? 0.35 : -0.35)]);
      }
      k.add(new TorusGeometry(0.06, 0.028, 4, 8), 0xd8a83c, [sx * 0.44, -0.47, 0.39], [1, 1, 1], [Math.PI / 2, 0, 0]);
      k.add(new ConeGeometry(0.06, 0.14, 5), hair, [sx * 0.44, -0.55, 0.39], [1, 1, 1], [Math.PI, 0, 0]);
    }
  } else if (spec.style === 'curls' && !spec.covered) {
    for (let i = 0; i < 26; i++) {
      // A mop of curls over the crown, stopping at the brow.
      const u = i / 25;
      const a = i * 2.4;
      const r = Math.sqrt(Math.min(1, 0.06 + u * 1.05));
      const x = Math.sin(a) * r * 0.5;
      const z = Math.cos(a) * r * 0.48 - 0.03;
      const y = 0.55 + Math.sqrt(Math.max(0, 1 - r * r * 0.86)) * 0.42 - (z < 0 ? r * 0.12 : 0);
      if (z > 0.3 && y < 0.8) continue;
      k.add(lowBall(), mul(hair, 0.86 + (i % 4) * 0.09), [x, y, z], [0.18, 0.15, 0.18]);
    }
  }
}

/** A curling tail with a spade (tiefling) or a thick one with a ridge (dragonborn), off the back of the hips. */
function tailKit(spec: FolkSpec): Kit | undefined {
  if (spec.kind === 'tiefling') {
    const k = new Kit();
    const c = mul(spec.skin, 0.8);
    run(k, [[0, 0.08, -0.34], [0.03, -0.1, -0.62], [0.12, -0.16, -0.92], [0.28, -0.02, -1.14], [0.4, 0.24, -1.18], [0.4, 0.5, -1.08]], 0.08, 0.035, c, 6);
    k.add(new ConeGeometry(0.14, 0.3, 4), mul(c, 0.7), [0.38, 0.66, -1.02], [1, 1, 0.4], [0.3, 0.5, 0.1]);
    return k;
  }
  if (spec.kind !== 'dragonborn') return undefined;
  const k = new Kit();
  const pts: V3[] = [[0, 0.06, -0.2], [0, -0.1, -0.52], [0.03, -0.24, -0.84], [0.12, -0.3, -1.14], [0.27, -0.26, -1.38], [0.42, -0.14, -1.54]];
  const col = shaded(spec.skin, lerpHex(spec.skin, 0xfff0c8, 0.5));
  for (let i = 0; i < 5; i++) k.limb(pts[i]!, pts[i + 1]!, 0.24 - i * 0.043, 0.24 - (i + 1) * 0.043, col, 7, 'end');
  for (let i = 0; i < 5; i++) {
    const [x, y, z] = pts[i]!;
    k.add(new ConeGeometry(0.06, 0.2 - i * 0.02, 4), mul(spec.skin, 0.55), [x, y + 0.29 - i * 0.045, z - 0.06], [0.6, 1, 1], [-0.7, 0, 0]);
  }
  return k;
}

export function buildFolk(spec: FolkSpec): Folk {
  const k = spec.kind === 'dragonborn' ? dragonHeadKit(spec.skin, spec.horns, spec.beard === 'goatee') : new Kit();
  let any = spec.kind === 'dragonborn';
  const hair = spec.hair ?? 0x3e2618;
  if (spec.kind !== 'dragonborn') {
    if (spec.beard) beard(k, spec.beard, hair);
    if (spec.style) hairKit(k, spec, hair);
    if (spec.horns) horns(k, spec.horns, spec.horns === 'tall' ? 0xb8a078 : HORN, false);
    any = !!spec.beard || spec.style === 'long' || spec.style === 'braids' || (spec.style === 'curls' && !spec.covered) || !!spec.horns;
    const ear = { elf: 0.48, tiefling: 0.4, orc: 0.38 }[spec.kind as string];
    if (ear) {
      any = true;
      for (const sx of SIDES) {
        // A flat leaf of an ear, swept up and back, with a darker hollow.
        const a = spec.kind === 'orc' ? 1.3 : 1.05;
        k.add(new ConeGeometry(0.13, ear, 5), shaded(spec.skin, mul(spec.skin, 0.85)), [sx * (0.5 + ear * 0.38), 0.4 + ear * 0.28, -0.08], [1, 1, 0.42], [-0.3, 0, -sx * a]);
        k.add(new ConeGeometry(0.075, ear * 0.62, 4), mul(spec.skin, 0.68), [sx * (0.5 + ear * 0.34), 0.395 + ear * 0.25, -0.035], [1, 1, 0.35], [-0.3, 0, -sx * a]);
      }
    }
    if (spec.kind === 'orc') {
      // Underbite: a heavy lip and two short tusks.
      k.add(ball(), mul(spec.skin, 0.92), [0, 0.1, 0.5], [0.23, 0.07, 0.1]);
      for (const sx of SIDES) k.limb([sx * 0.15, 0.12, 0.54], [sx * 0.18, 0.2, 0.56], 0.045, 0.036, IVORY, 5).add(new ConeGeometry(0.036, 0.1, 5), IVORY, [sx * 0.185, 0.25, 0.56]);
    }
  }
  const material = new MeshLambertMaterial({ vertexColors: true });
  const make = (kit: Kit, name: string): Mesh => {
    const m = new Mesh(kit.build(), material);
    m.name = name;
    m.castShadow = true;
    return m;
  };
  const tail = tailKit(spec);
  const head = any ? make(k, 'folk_face') : undefined;
  const hips = tail ? make(tail, 'folk_tail') : undefined;
  return {
    head,
    hips,
    material,
    dispose() {
      head?.geometry.dispose();
      hips?.geometry.dispose();
      material.dispose();
    },
  };
}

/** A robe for the mage rig, whose own tunic stops at the knee: a flared skirt with folds, belt and front panel on the hips, a mantle on the chest. */
export function buildRobe(r: { cloth: number; second: number; trim: number }): { hips: Mesh; chest: Mesh; material: MeshLambertMaterial; dispose(): void } {
  const s = new Kit();
  const cloth = shaded(r.cloth, mul(r.cloth, 0.62));
  s.add(new CylinderGeometry(0.33, 0.5, 0.5, 14, 1, true), cloth, [0, -0.1, 0], [1, 1, 0.92]);
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) / 12) * Math.PI * 2;
    s.limb([Math.sin(a) * 0.32, 0.12, Math.cos(a) * 0.3], [Math.sin(a) * 0.49, -0.34, Math.cos(a) * 0.45], 0.025, 0.06, mul(r.cloth, i % 2 ? 0.8 : 1.1), 5, 'none');
  }
  s.add(new CylinderGeometry(0.495, 0.51, 0.06, 14, 1, true), r.trim, [0, -0.33, 0], [1.06, 1, 0.99]);
  s.add(new BoxGeometry(0.24, 0.5, 0.03), r.second, [0, -0.1, 0.425], [1, 1, 1], [-0.32, 0, 0]);
  for (const sx of SIDES) s.add(new BoxGeometry(0.035, 0.5, 0.04), r.trim, [sx * 0.13, -0.1, 0.425], [1, 1, 1], [-0.32, 0, 0]);
  s.add(new TorusGeometry(0.335, 0.045, 5, 14), 0x4a3222, [0, 0.14, 0], [1, 0.92, 1], [Math.PI / 2, 0, 0]);
  s.add(new BoxGeometry(0.13, 0.11, 0.05), r.trim, [0, 0.14, 0.33]);
  const m = new Kit();
  const second = shaded(r.second, mul(r.second, 0.65));
  m.add(new CylinderGeometry(0.2, 0.43, 0.24, 14, 1, true), second, [0, 0.13, 0], [1, 1, 0.86]);
  m.add(new CylinderGeometry(0.425, 0.445, 0.045, 14, 1, true), r.trim, [0, 0.015, 0], [1, 1, 0.86]);
  m.add(ball(), r.trim, [0, 0.13, 0.29], [0.055, 0.055, 0.035]);
  const material = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  const make = (k: Kit, name: string): Mesh => {
    const o = new Mesh(k.build(), material);
    o.name = name;
    o.castShadow = true;
    return o;
  };
  const hips = make(s, 'folk_robe');
  const chest = make(m, 'folk_mantle');
  return {
    hips,
    chest,
    material,
    dispose() {
      hips.geometry.dispose();
      chest.geometry.dispose();
      material.dispose();
    },
  };
}
