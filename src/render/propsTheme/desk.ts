import { GeoBuilder } from '../gb';
import { lift } from '../procgeoTheme';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

const TOP = 0.84; // desk top surface

type Item = 'openBook' | 'books' | 'candle' | 'stub' | 'scroll' | 'skull' | 'ink';
interface DeskCfg { items: [Item, number, number][]; drawer: 'shut' | 'left' | 'right' }

const CONFIGS: DeskCfg[] = [
  { items: [['openBook', -0.3, 0.05], ['ink', 0.35, 0.2], ['candle', 0.68, -0.25], ['scroll', 0.02, -0.36]], drawer: 'shut' },
  { items: [['books', -0.55, 0.0], ['skull', 0.15, 0.12], ['stub', 0.7, -0.2]], drawer: 'left' },
  { items: [['scroll', -0.3, 0.0], ['ink', 0.3, 0.18], ['books', 0.62, -0.2]], drawer: 'right' },
  { items: [['openBook', -0.45, 0.0], ['skull', 0.45, 0.25], ['stub', 0.05, -0.3], ['scroll', 0.62, -0.28]], drawer: 'shut' },
];

/**
 * Writing desk (~1.7 x 1.0, front at +Z): two drawer pedestals with knobs, a leather-inlaid top and a few things on it.
 * Variants (0..3) pick the items (open book, stacked books, candle or guttered stub, scroll, skull, inkpot with quill) and
 * whether a drawer hangs open. Only the candle flames glow.
 */
export function buildDesk(look: ThemeLook, vi = 0): PG {
  const cfg = CONFIGS[vi % CONFIGS.length]!;
  const p = { ...look.prop, wood: lift(look.prop.wood, 0.3), woodDark: lift(look.prop.woodDark, 0.2) };
  const g = new GeoBuilder();
  const glow = new GeoBuilder();
  for (const x of [-0.58, 0.58]) {
    g.box(0.46, 0.74, 0.8, p.wood, { x, y: 0.4, shade: 1.0 }); // pedestal
    for (const [i, y] of [0.62, 0.42, 0.22].entries()) {
      const open = (cfg.drawer === 'left' && x < 0 && i === 1) || (cfg.drawer === 'right' && x > 0 && i === 0);
      if (open) {
        g.box(0.36, 0.15, 0.02, 0x140e0a, { x, y, z: 0.415, shade: 1.0 }); // empty slot
        g.box(0.38, 0.17, 0.03, p.woodDark, { x, y, z: 0.7, shade: 1.0 }); // pulled-out face
        g.box(0.1, 0.03, 0.04, 0xc8a85a, { x, y, z: 0.73, shade: 1.1 });
        g.box(0.34, 0.03, 0.28, p.woodDark, { x, y: y - 0.06, z: 0.54, shade: 0.9 }); // tray floor
        g.box(0.03, 0.12, 0.28, p.woodDark, { x: x - 0.18, y, z: 0.54, shade: 0.95 });
        g.box(0.03, 0.12, 0.28, p.woodDark, { x: x + 0.18, y, z: 0.54, shade: 0.95 });
        g.box(0.18, 0.04, 0.12, 0xe0d4b0, { x, y: y - 0.03, z: 0.55, ry: 0.4, shade: 1.0 }); // a paper inside
      } else {
        g.box(0.38, 0.17, 0.03, p.woodDark, { x, y, z: 0.41, shade: 1.0 }); // drawer face
        g.box(0.1, 0.03, 0.04, 0xc8a85a, { x, y, z: 0.44, shade: 1.1 + 0.05 * i }); // brass pull
      }
    }
    g.box(0.5, 0.04, 0.84, p.woodDark, { x, y: 0.02 }); // plinth
  }
  g.box(0.9, 0.5, 0.05, p.woodDark, { y: 0.5, z: -0.35, shade: 0.9 }); // modesty panel
  g.box(1.8, 0.08, 1.0, p.wood, { y: 0.8, shade: 1.15 }); // top
  g.box(1.78, 0.025, 1.0, p.woodDark, { y: 0.74, shade: 0.9 }); // underside shadow lip
  g.box(0.9, 0.012, 0.55, 0x3a5a4a, { y: 0.846, z: 0.05, shade: 1.0 }); // leather inlay
  for (const [item, x, z] of cfg.items) {
    switch (item) {
      case 'openBook':
        g.box(0.6, 0.03, 0.42, 0x6a2e2e, { x, y: 0.865, z, ry: 0.15 }); // cover
        g.box(0.27, 0.03, 0.36, 0xece4c8, { x: x - 0.14, y: 0.895, z: z - 0.02, ry: 0.15, rz: 0.07, shade: 1.05 }); // left page
        g.box(0.27, 0.03, 0.36, 0xece4c8, { x: x + 0.14, y: 0.895, z: z + 0.03, ry: 0.15, rz: -0.07, shade: 1.05 }); // right page
        g.box(0.02, 0.04, 0.34, 0x2e2018, { x, y: 0.89, z: z + 0.005, ry: 0.15 }); // gutter
        for (const k of [0, 1, 2]) g.box(0.17, 0.005, 0.015, 0x6a5a48, { x: x - 0.14, y: 0.915, z: z - 0.11 + k * 0.07, ry: 0.15 }); // text lines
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
