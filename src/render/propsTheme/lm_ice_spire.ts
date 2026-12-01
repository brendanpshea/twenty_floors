import { Soup, blob, lathe, noise3, ramp, rgb, rng, tube } from '../procgeoTheme';
import type { PG, RGB, V3 } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';
import { ICE_RAMP, addIcicle } from './iceParts';

const DEEP: RGB[] = [rgb(0x2a4684), rgb(0x3e6ab0), rgb(0x78acdc), rgb(0xd6f0ff)];

/** A twisted ridged shaft: a lathe whose radius carries `ridges` crests that spiral by `twist` radians over the height. */
function twistedSpire(lit: Soup, glow: Soup | null, o: { h: number; R: number; twist: number; ridges: number; seg: number; rings: number; at: V3; lean: number; seed: number; vein?: boolean }): void {
  const { h, R, twist, ridges, seg, rings } = o;
  const prof: [number, number][] = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    prof.push([R * Math.pow(1 - t * 0.97, 0.85) * (1 + 0.08 * Math.sin(t * 9 + o.seed)), t * h]);
  }
  const crest = (a: number, t: number): number => 0.5 + 0.5 * Math.cos(ridges * (a - twist * t));
  const l0 = lit.pos.length;
  lathe(lit, prof, seg, {
    seed: o.seed, noise: 0.05, capTop: true,
    wobble: (a, t) => 0.72 + 0.28 * crest(a, t),
    color: (t, a) => ramp(DEEP, t * 0.85 + 0.2 * crest(a, t) * (1 - t) + 0.06 * noise3(a * 2, t * 4, 0, o.seed)),
  });
  const g0 = glow ? glow.pos.length : 0;
  if (glow && o.vein) {
    // a glowing vein spiralling up one crest, and a glowing tip
    const pts: V3[] = [];
    const radii: number[] = [];
    for (let i = 1; i <= rings - 1; i++) {
      const t = i / rings;
      const a = twist * t;
      const r = prof[i]![0] * 1.0;
      pts.push([Math.cos(a) * r, prof[i]![1], Math.sin(a) * r]);
      radii.push(0.05 * (1 - t * 0.7));
    }
    tube(glow, pts, radii, 3, { color: (t) => { const l = 0.8 + 0.5 * t; return [l, l, l]; } });
    const a2 = twist + 2 * Math.PI / ridges * 2;
    void a2;
  }
  const f = { x: o.at[0], y: o.at[1], z: o.at[2], rz: o.lean, rx: 0 };
  lit.place(l0, f);
  if (glow) glow.place(g0, f);
}

/**
 * Landmark: a tall twisted ice spire (~5.4): a five-crested shaft in deep blue that pales to the tip, a glowing vein
 * spiralling up it, three smaller twisted shards and a ring of icicles around a frosted base. Pure function of `seed`.
 */
export function buildIceSpire(_look: ThemeLook, seed = 6): PG {
  const r = rng(seed);
  const lit = new Soup();
  const glow = new Soup(true);
  blob(lit, 1.5, [0, 0.0, 0], { sy: 0.25, noise: 0.18, seed, detail: 1, color: (y) => ramp(ICE_RAMP, 0.3 + 0.5 * y) });
  twistedSpire(lit, glow, { h: 5.3, R: 0.95, twist: Math.PI * 1.5, ridges: 5, seg: 15, rings: 12, at: [0, 0.12, 0], lean: 0.02, seed, vein: true });
  const sats: [number, number, number, number, number][] = [[1.25, 0.5, 3.3, 0.5, -0.12], [-1.2, 0.6, 3.7, 0.55, 0.1], [0.2, -1.3, 2.6, 0.45, 0.14]];
  sats.forEach(([x, z, h, R, lean], i) => twistedSpire(lit, glow, { h, R, twist: Math.PI * (i % 2 ? -1.2 : 1.2), ridges: 4, seg: 12, rings: 7, at: [x, 0.1, z], lean, seed: seed + i + 1, vein: i === 0 }));
  for (let i = 0; i < 5; i++) {
    const a = 0.5 + i * 1.3 + r() * 0.3;
    addIcicle(lit, glow, { x: Math.cos(a) * 1.55, z: Math.sin(a) * 1.55, h: 0.8 + 0.5 * r(), r: 0.2, lean: 0.25, dir: a, seed: seed * 7 + i, seg: 5 });
  }
  return { lit: lit.geo(), glow: glow.geo(), glowKind: 'steady' };
}
