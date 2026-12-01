import { GeoBuilder } from '../gb';
import { rng } from '../procgeoTheme';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

type LidMode = 'closed' | 'ajar' | 'fallen';
type Figure = 'hands' | 'sword' | 'plain';
interface SarcoCfg { lid: LidMode; fig: Figure; crack: boolean; web: boolean; seed: number }

const CONFIGS: SarcoCfg[] = [
  { lid: 'closed', fig: 'hands', crack: true, web: false, seed: 11 },
  { lid: 'ajar', fig: 'sword', crack: false, web: true, seed: 12 },
  { lid: 'fallen', fig: 'plain', crack: true, web: false, seed: 13 },
  { lid: 'closed', fig: 'sword', crack: false, web: true, seed: 14 },
];

/**
 * Stone sarcophagus (long axis along Z, ~1.3 x 1.0 x 2.1): plinth, panelled chest and a lid carved with a recumbent figure
 * inside a raised border. Variants (0..3): lid closed, slid ajar diagonally, or fallen beside the chest; the figure holds
 * folded hands, a sword or is left plain; a cracked corner with a fallen chip; cobweb strands across the gap.
 */
export function buildSarcophagus(look: ThemeLook, vi = 0): PG {
  const cfg = CONFIGS[vi % CONFIGS.length]!;
  const p = look.prop;
  const r = rng(cfg.seed);
  const g = new GeoBuilder();
  g.box(1.34, 0.14, 2.14, p.stoneDark, { y: 0.07, shade: 1.0 }); // plinth
  g.box(1.14, 0.56, 1.94, p.stone, { y: 0.42, shade: 0.95 }); // chest
  for (const z of [-0.62, 0, 0.62]) g.box(1.18, 0.06, 0.06, p.stoneDark, { y: 0.5, z, shade: 1.0 }); // chest bands
  for (const x of [-0.58, 0.58]) g.box(0.04, 0.4, 1.6, p.stoneDark, { x, y: 0.42, shade: 1.05 }); // side panels
  // lid placement: parts are authored in lid space and moved/rotated by the lid mode
  const T = cfg.lid === 'closed' ? { dx: 0, dy: 0, dz: 0, a: 0 } : cfg.lid === 'ajar' ? { dx: 0.3, dy: 0.02, dz: 0.42, a: 0.36 } : { dx: 1.5, dy: -0.62, dz: 0.1, a: 0.22 };
  const cs = Math.cos(T.a), sn = Math.sin(T.a);
  const L = (w: number, h: number, d: number, color: number, o: { x?: number; y?: number; z?: number; ry?: number; shade?: number } = {}): void => {
    const x = o.x ?? 0, z = o.z ?? 0;
    g.box(w, h, d, color, { x: T.dx + x * cs + z * sn, y: (o.y ?? 0) + T.dy, z: T.dz - x * sn + z * cs, ry: (o.ry ?? 0) + T.a, shade: o.shade });
  };
  if (cfg.lid !== 'closed') {
    g.box(1.0, 0.04, 1.78, 0x15100c, { y: 0.72, shade: 1.0 }); // dark hollow inside the chest
    g.box(0.34, 0.05, 0.3, p.bone, { y: 0.745, z: -0.55, ry: 0.3, shade: 0.9 }); // a glimpse of old bone
  }
  L(1.26, 0.12, 2.06, p.stone, { y: 0.76, shade: 1.12 }); // lid slab, overhanging
  const lid = 0.84;
  L(1.06, 0.05, 0.06, p.stoneDark, { y: lid + 0.02, z: -0.92 }); // raised border
  L(1.06, 0.05, 0.06, p.stoneDark, { y: lid + 0.02, z: 0.92 });
  L(0.06, 0.05, 1.8, p.stoneDark, { x: -0.5, y: lid + 0.02 });
  L(0.06, 0.05, 1.8, p.stoneDark, { x: 0.5, y: lid + 0.02 });
  // carved figure
  const head = (z: number): void => { g.ico(0.17, 1, p.stone, { x: T.dx + (z * sn), y: lid + 0.12 + T.dy, z: T.dz + z * cs, sy: 0.75, shade: 1.3 }); };
  head(-0.62);
  L(0.5, 0.09, 0.22, p.stone, { y: lid + 0.07, z: -0.36, shade: 1.25 }); // shoulders
  if (cfg.fig === 'hands') {
    L(0.3, 0.1, 0.5, p.stone, { y: lid + 0.08, z: 0.02, shade: 1.25 }); // chest and folded arms
    L(0.2, 0.05, 0.16, p.stoneDark, { y: lid + 0.135, z: 0.02, ry: 0.4, shade: 1.1 }); // crossed hands
    L(0.3, 0.08, 0.6, p.stone, { y: lid + 0.065, z: 0.55, shade: 1.2 }); // shroud
  } else if (cfg.fig === 'sword') {
    L(0.3, 0.09, 0.9, p.stone, { y: lid + 0.07, z: 0.1, shade: 1.25 }); // body
    // sword laid along the figure's side, a little askew: blade, short guard and pommel
    L(0.05, 0.06, 0.95, p.stoneDark, { x: 0.2, y: lid + 0.12, z: 0.3, ry: 0.12, shade: 1.3 });
    L(0.2, 0.06, 0.05, p.stoneDark, { x: 0.21, y: lid + 0.12, z: -0.17, ry: 0.12, shade: 1.3 });
    L(0.07, 0.07, 0.07, p.stoneDark, { x: 0.22, y: lid + 0.12, z: -0.27, shade: 1.3 });
    L(0.3, 0.07, 0.3, p.stone, { y: lid + 0.06, z: 0.62, shade: 1.2 });
  } else {
    L(0.34, 0.08, 1.0, p.stone, { y: lid + 0.065, z: 0.2, shade: 1.2 }); // plain shrouded form
  }
  L(0.22, 0.07, 0.2, p.stone, { y: lid + 0.055, z: 0.88, shade: 1.2 }); // feet
  if (cfg.crack) {
    // cracked corner (+x, +z): the lid is chipped away and a wedge has slid off
    L(0.34, 0.1, 0.34, p.stoneDark, { x: 0.5, y: 0.84, z: 0.86, ry: 0.5, shade: 0.95 });
    g.box(0.36, 0.1, 0.36, p.stone, { x: 0.78, y: 0.1, z: 1.12, rz: -0.25, ry: 0.5, shade: 1.15 }); // fallen chunk
    for (let i = 0; i < 3; i++) g.ico(0.06 + 0.03 * r(), 0, p.stone, { x: 0.62 + 0.25 * r(), y: 0.03, z: 1.15 + 0.1 * r(), sy: 0.6 });
    L(0.025, 0.02, 0.7, p.stoneDark, { x: 0.28, y: lid + 0.04, z: 0.62, ry: 0.25, shade: 0.8 }); // crack lines
    L(0.025, 0.02, 0.4, p.stoneDark, { x: -0.3, y: lid + 0.03, z: -0.15, ry: -0.5, shade: 0.8 });
  }
  if (cfg.web) {
    // cobweb strands anchoring the lid to the chest corner and the plinth
    const web = 0xd8d8d0;
    for (const [x, y, z, rx, ry, len] of [[-0.55, 0.78, -0.95, 0.9, 0.3, 0.5], [-0.5, 0.74, -0.8, 0.5, -0.2, 0.42], [-0.62, 0.7, -0.88, 1.2, 0.6, 0.36], [0.55, 0.72, 0.98, 0.8, -0.4, 0.46]] as const) {
      g.box(0.012, 0.012, len, web, { x, y, z, rx, ry, shade: 1.0 });
    }
    g.box(0.012, 0.012, 0.5, web, { x: -0.5, y: 0.8, z: -0.7, ry: 1.1, shade: 1.0 });
  }
  return { lit: g.build(), glow: null };
}
