import { Color } from 'three';
import { GeoBuilder } from '../gb';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

const TOP = 0.84; // desk top surface

type Item = 'openBook' | 'books' | 'candle' | 'stub' | 'scroll' | 'skull' | 'ink';
interface DeskCfg { items: [Item, number, number][]; drawer: 'shut' | 'left' | 'right' }

const CONFIGS: DeskCfg[] = [
  { items: [['openBook', -0.3, 0.05], ['ink', 0.35, 0.2], ['candle', 0.68, -0.08], ['scroll', 0.02, -0.1]], drawer: 'shut' },
  { items: [['books', -0.55, 0.0], ['skull', 0.15, 0.12], ['stub', 0.7, -0.1]], drawer: 'left' },
  { items: [['scroll', -0.3, 0.0], ['ink', 0.3, 0.18], ['books', 0.62, -0.08]], drawer: 'right' },
  { items: [['openBook', -0.45, 0.0], ['skull', 0.45, 0.25], ['stub', 0.05, -0.1], ['scroll', 0.62, -0.1]], drawer: 'shut' },
];

/** A warm brown from a base colour, pulled a quarter of the way toward the theme's wood so each theme still tints it. */
const warm = (base: number, theme: number, k = 0.25): number => new Color(base).lerp(new Color(theme), k).getHex();

/**
 * Old writing desk (~1.8 x 1.0, front at +Z): warm oak top on four tapered, ring-turned legs, a single shallow drawer under the top
 * with a brass knob, and a raised back shelf of pigeonholes holding rolled papers. Variants (0..3) pick the items (open book, stacked
 * books, candle or guttered stub, scroll, skull, inkpot with quill) and whether the drawer hangs open. Only the candle flames glow.
 */
export function buildDesk(look: ThemeLook, vi = 0): PG {
  const cfg = CONFIGS[vi % CONFIGS.length]!;
  const wood = warm(0x9a6a3c, look.prop.wood), mid = warm(0x7a5030, look.prop.wood), dark = warm(0x4e301c, look.prop.woodDark, 0.2);
  const g = new GeoBuilder();
  const glow = new GeoBuilder();
  const brass = 0xc8a85a;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * 0.78, z = sz * 0.4;
      g.cyl(0.055, 0.03, 0.74, 5, wood, { x, y: 0.37, z, shade: 1.0 }); // tapered leg
      g.cyl(0.062, 0.062, 0.03, 5, dark, { x, y: 0.58, z, shade: 1.0 }); // turned ring
    }
  }
  g.box(1.58, 0.09, 0.04, mid, { y: 0.69, z: 0.4, shade: 1.0 }); // aprons
  g.box(1.58, 0.09, 0.04, mid, { y: 0.69, z: -0.4, shade: 0.9 });
  for (const sx of [-1, 1]) g.box(0.04, 0.09, 0.8, mid, { x: sx * 0.78, y: 0.69, shade: 0.95 });
    // the drawer: a shallow carcass under the top with a moulded face; open variants pull it out on a tray
    if (cfg.drawer === 'shut') {
    g.box(0.66, 0.095, 0.035, wood, { y: 0.68, z: 0.42, shade: 1.1 });
    g.cyl(0.03, 0.03, 0.04, 5, brass, { y: 0.68, z: 0.46, rx: Math.PI / 2, shade: 1.2 });
  } else {
    g.box(0.66, 0.095, 0.02, 0x140e0a, { y: 0.68, z: 0.405, shade: 1.0 }); // the empty opening
    g.box(0.66, 0.095, 0.035, wood, { y: 0.68, z: 0.66, shade: 1.1 }); // pulled-out face
    g.cyl(0.03, 0.03, 0.04, 5, brass, { y: 0.68, z: 0.7, rx: Math.PI / 2, shade: 1.2 });
    g.box(0.6, 0.03, 0.24, mid, { y: 0.64, z: 0.53, shade: 0.9 }); // tray floor
    g.box(0.025, 0.08, 0.24, mid, { x: -0.3, y: 0.68, z: 0.53, shade: 0.95 });
    g.box(0.025, 0.08, 0.24, mid, { x: 0.3, y: 0.68, z: 0.53, shade: 0.95 });
  }
  g.box(1.8, 0.06, 0.96, wood, { y: 0.81, shade: 1.15 }); // top
  g.box(1.84, 0.025, 1.0, mid, { y: 0.775, z: 0.0, shade: 1.0 }); // overhanging edge moulding
  g.box(0.95, 0.01, 0.5, 0x33402e, { y: 0.842, z: 0.1, shade: 1.0 }); // worn leather inlay
  // raised back shelf of pigeonholes (two rows of three), papers rolled into a few
  const sy = 0.84, sh = 0.34, sz = -0.36, sd = 0.2, sw = 1.46;
  g.box(sw, sh, 0.02, dark, { y: sy + sh / 2, z: sz - sd / 2 + 0.01, shade: 0.85 }); // back
  g.box(sw + 0.04, 0.03, sd + 0.03, wood, { y: sy + sh + 0.015, z: sz, shade: 1.15 }); // roof
    g.box(sw, 0.02, sd, mid, { y: sy + sh / 2, z: sz, shade: 1.05 }); // mid shelf
  for (const x of [-sw / 2, -sw / 6, sw / 6, sw / 2]) g.box(0.025, sh, sd, wood, { x, y: sy + sh / 2, z: sz, shade: 1.0 }); // dividers and ends
  g.box(0.2, 0.1, 0.12, 0xe0d4b0, { x: -sw / 3, y: sy + 0.1, z: sz + 0.02, ry: 0.1, shade: 1.0 }); // papers
  g.box(0.18, 0.08, 0.1, 0xd4c8a0, { x: 0, y: sy + sh - 0.1, z: sz + 0.02, ry: -0.15, shade: 1.0 });
  g.cyl(0.035, 0.035, 0.16, 5, 0xe0d4b0, { x: sw / 3, y: sy + 0.055, z: sz + 0.02, rx: Math.PI / 2, shade: 1.0 }); // a rolled scroll
  for (const [item, x, z] of cfg.items) {
    switch (item) {
      case 'openBook':
        g.box(0.6, 0.03, 0.42, 0x6a2e2e, { x, y: 0.865, z, ry: 0.15 }); // cover
        g.box(0.27, 0.03, 0.36, 0xece4c8, { x: x - 0.14, y: 0.895, z: z - 0.02, ry: 0.15, rz: 0.07, shade: 1.05 }); // left page
        g.box(0.27, 0.03, 0.36, 0xece4c8, { x: x + 0.14, y: 0.895, z: z + 0.03, ry: 0.15, rz: -0.07, shade: 1.05 }); // right page
                for (const k of [0, 2]) g.box(0.17, 0.005, 0.015, 0x6a5a48, { x: x - 0.14, y: 0.915, z: z - 0.11 + k * 0.07, ry: 0.15 }); // text lines
        break;
      case 'books': {
        const cols = [0x6a2e2e, 0x2e4a6a, 0x4a5a2e];
        for (let k = 0; k < 3; k++) {
          g.box(0.46 - k * 0.04, 0.07, 0.32 - k * 0.02, cols[k]!, { x: x + k * 0.015, y: TOP + 0.035 + k * 0.07, z, ry: 0.2 - k * 0.25, shade: 1.0 });
          g.box(0.4 - k * 0.04, 0.05, 0.3 - k * 0.02, 0xe6dcc0, { x: x + k * 0.015 + 0.02, y: TOP + 0.035 + k * 0.07, z: z + 0.02, ry: 0.2 - k * 0.25, shade: 1.05 }); // page edge
        }
        break;
      }
      case 'ink':
        g.cyl(0.06, 0.07, 0.1, 7, 0x2a3a5a, { x, y: TOP + 0.05, z, shade: 1.5 });
        g.box(0.02, 0.02, 0.4, 0xf0ecd8, { x: x + 0.07, y: TOP + 0.15, z: z - 0.06, rx: 0.5, ry: -0.5, shade: 1.0 }); // quill
        g.cone(0.045, 0.28, 4, 0xe8e0c8, { x: x + 0.13, y: TOP + 0.25, z: z - 0.2, rx: -0.9, ry: -0.5, shade: 1.1 }); // feather
        break;
      case 'candle':
        g.cyl(0.14, 0.14, 0.03, 8, 0xc8a85a, { x, y: TOP + 0.025, z, shade: 1.0 });
        g.cyl(0.055, 0.06, 0.28, 7, 0xf0e4c0, { x, y: TOP + 0.18, z, shade: 1.1 });
        g.cyl(0.015, 0.015, 0.05, 4, 0x3a2a20, { x, y: TOP + 0.345, z });
        glow.cone(0.05, 0.18, 5, 0xffffff, { x, y: TOP + 0.46, z, shade: 1.0 });
        glow.cone(0.03, 0.12, 4, 0xffffff, { x, y: TOP + 0.44, z, shade: 1.8 });
        break;
      case 'stub': // melted candle stub in a puddle of wax, flame long gone
        g.cyl(0.13, 0.15, 0.025, 8, 0xe8dcb8, { x, y: TOP + 0.015, z, shade: 1.0 });
        g.cyl(0.05, 0.06, 0.09, 6, 0xe6d8b0, { x, y: TOP + 0.07, z, shade: 1.05 });
        g.cone(0.045, 0.06, 5, 0xe6d8b0, { x: x + 0.1, y: TOP + 0.05, z: z + 0.05, rz: 1.2, shade: 0.95 }); // drip
        g.cyl(0.01, 0.01, 0.03, 4, 0x2a1e18, { x, y: TOP + 0.135, z });
        break;
      case 'scroll':
        g.cyl(0.04, 0.04, 0.3, 6, 0xe0d4b0, { x, y: TOP + 0.04, z, rz: Math.PI / 2, shade: 1.0 });
        g.cyl(0.04, 0.04, 0.26, 6, 0xd8cca4, { x: x + 0.05, y: TOP + 0.09, z, rz: Math.PI / 2, ry: 0.1, shade: 1.0 });
        g.box(0.2, 0.012, 0.16, 0xe0d4b0, { x: x - 0.2, y: TOP + 0.01, z: z + 0.1, ry: 0.4, shade: 1.0 }); // a curled loose sheet
        break;
      case 'skull':
        g.sphere(0.1, 7, 5, 0xe2dcc6, { x, y: TOP + 0.11, z, sy: 0.9, shade: 1.1 });
        g.box(0.11, 0.06, 0.1, 0xd8d2bc, { x, y: TOP + 0.05, z: z + 0.04, shade: 1.0 }); // jaw
        g.box(0.03, 0.035, 0.02, 0x1a1410, { x: x - 0.04, y: TOP + 0.12, z: z + 0.09 }); // sockets
        g.box(0.03, 0.035, 0.02, 0x1a1410, { x: x + 0.04, y: TOP + 0.12, z: z + 0.09 });
        break;
    }
  }
  return { lit: g.build(), glow: glow.build(), glowKind: 'flame' };
}
