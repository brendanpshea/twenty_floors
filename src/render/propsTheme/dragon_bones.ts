import { GeoBuilder } from '../gb';
import { Soup, bezier, mergeGeos, rgb, tube } from '../procgeoTheme';
import type { PG, V3 } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

/**
 * Half-buried dragon remains (~2 x 1.5): a large horned skull (long snout, brow ridge, eye sockets, a row of teeth, a
 * slung jaw) at one end, a spine of vertebrae running into the ground and rib arches rising from it, getting shorter and
 * more broken toward the tail. Ribs are tapered tubes along bezier arcs.
 */
export function buildDragonBones(look: ThemeLook): PG {
  const bone = look.prop.bone;
  const dim = 0x7a705e;
  const g = new GeoBuilder();
  const s = new Soup();
  const bc = rgb(bone);
  // skull (snout towards +x), origin at the cranium centre, shifted to x = 0.3
  const ox = 0.3, oy = 0.34;
  g.ico(0.4, 1, bone, { x: ox, y: oy, sy: 0.8, sz: 0.9, shade: 1.05 }); // cranium
  g.cyl(0.11, 0.24, 0.8, 5, bone, { x: ox + 0.66, y: oy - 0.06, rz: -Math.PI / 2, sx: 0.65, shade: 1.1 }); // snout, flattened
  g.box(0.6, 0.07, 0.34, bone, { x: ox + 0.42, y: oy - 0.24, shade: 0.9 }); // lower jaw
  g.cyl(0.09, 0.15, 0.4, 5, bone, { x: ox + 0.78, y: oy - 0.25, rz: -Math.PI / 2, sx: 0.4, shade: 0.9 }); // jaw tip
  g.box(0.34, 0.08, 0.56, bone, { x: ox + 0.12, y: oy + 0.2, shade: 1.25 }); // brow ridge
  for (const sz of [-1, 1]) {
    g.ico(0.11, 0, dim, { x: ox + 0.24, y: oy + 0.08, z: sz * 0.28, shade: 0.9 }); // eye sockets
    g.ico(0.03, 0, dim, { x: ox + 0.98, y: oy - 0.02, z: sz * 0.05, shade: 0.9 }); // nostrils
    for (let k = 0; k < 6; k++) {
      g.cone(0.028, 0.12 + (k % 2) * 0.04, 3, 0xeee6d0, { x: ox + 0.3 + k * 0.12, y: oy - 0.2, z: sz * (0.15 - k * 0.012), rx: Math.PI, shade: 1.1 }); // teeth
    }
  }
  // horns: two curved tapered tubes sweeping back and up
  for (const sz of [-1, 1]) {
    const hp: V3[] = [];
    const H: [V3, V3, V3, V3] = [[ox - 0.1, oy + 0.2, sz * 0.2], [ox - 0.4, oy + 0.45, sz * 0.38], [ox - 0.62, oy + 0.7, sz * 0.5], [ox - 0.8, oy + 1.0, sz * 0.4]];
    for (let i = 0; i <= 4; i++) hp.push(bezier(H[0], H[1], H[2], H[3], i / 4));
    tube(s, hp, [0.1, 0.075, 0.055, 0.035, 0.01], 5, { capEnd: true, color: (t) => [bc[0] * (0.85 + 0.3 * t), bc[1] * (0.85 + 0.3 * t), bc[2] * (0.8 + 0.3 * t)] });
  }
  // spine: vertebrae sinking into the ground, spinous processes up
  for (let i = 0; i < 6; i++) {
    const x = -0.95 + i * 0.2;
    const sink = i * 0.012;
    g.ico(0.12, 0, bone, { x, y: 0.1 - sink, sy: 0.9, sz: 1.1, ry: i, shade: 0.95 + 0.05 * (i % 2) });
    g.cone(0.045, 0.22, 3, bone, { x, y: 0.26 - sink, shade: 1.05 });
  }
  // ribs: arches from the spine, three stations a side; shorter toward the tail, one snapped off
  const stations: [number, number][] = [[-0.3, 1.0], [-0.52, 0.92], [-0.74, 0.7]];
  stations.forEach(([x, sc], ri) => {
    for (const side of [-1, 1]) {
      const reach = ri === 2 && side === 1 ? 0.55 : 1; // a broken rib
      const P: [V3, V3, V3, V3] = [[x, 0.08, side * 0.12], [x - 0.03, 0.95 * sc, side * 0.75 * sc], [x - 0.08, 1.35 * sc, side * 0.28 * sc], [x - 0.12, 1.05 * sc, side * 0.02]];
      const rp: V3[] = [];
      const n = 6;
      for (let i = 0; i <= Math.round(n * reach); i++) rp.push(bezier(P[0], P[1], P[2], P[3], i / n));
      tube(s, rp, rp.map((_, i) => 0.075 * (1 - 0.55 * (i / n))), 4, { color: (t) => [bc[0] * (0.9 + 0.15 * t), bc[1] * (0.9 + 0.15 * t), bc[2] * (0.85 + 0.15 * t)], capEnd: reach < 1 });
    }
  });
  g.box(0.5, 0.06, 0.07, bone, { x: 0.7, y: 0.04, z: 0.75, ry: 0.5, shade: 0.9 }); // fallen bones
  g.box(0.4, 0.06, 0.06, bone, { x: -0.35, y: 0.04, z: -0.85, ry: -0.7, shade: 0.9 });
  g.ico(0.08, 0, bone, { x: 0.85, y: 0.06, z: -0.6, sy: 0.7 });
  return { lit: mergeGeos(g.build(), s.geo()), glow: null };
}
