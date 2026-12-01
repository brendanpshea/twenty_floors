import { GeoBuilder } from '../gb';
import { rng } from '../procgeoTheme';
import type { PG } from '../procgeoTheme';
import type { ThemeLook } from '../themeLooks';

const ROPE = 0xc2a672;

/** Per variant: rng seed, stake height spread and lean factor, the index of a snapped stake (-1: none), and the lashing style. */
interface PalCfg { seed: number; hMin: number; hVar: number; lean: number; broken: number; rope: 'bands' | 'single' | 'wraps' }
const CONFIGS: PalCfg[] = [
  { seed: 21, hMin: 1.7, hVar: 0.6, lean: 0.07, broken: -1, rope: 'bands' },
  { seed: 22, hMin: 1.5, hVar: 0.9, lean: 0.2, broken: 2, rope: 'single' },
  { seed: 23, hMin: 1.8, hVar: 0.4, lean: 0.12, broken: -1, rope: 'wraps' },
  { seed: 24, hMin: 1.4, hVar: 1.1, lean: 0.26, broken: 4, rope: 'bands' },
];

/**
 * Row of sharpened log stakes of uneven height, a back beam and a mud berm at the foot. Variants (0..3) change the stake
 * heights and lean, snap one stake off (its top lies in front of the row), and lash the row with two rope bands, a single
 * band or a separate rope wrap round each stake.
 */
export function buildPalisade(look: ThemeLook, vi = 0): PG {
  const cfg = CONFIGS[vi % CONFIGS.length]!;
  const p = look.prop;
  const r = rng(cfg.seed);
  const g = new GeoBuilder();
  const n = 6;
  g.box(1.95, 0.1, 0.5, 0x5a4a34, { y: 0.04, z: 0.04, shade: 0.9 }); // earth berm
  g.box(1.9, 0.1, 0.1, p.woodDark, { y: 0.6, z: 0.24, shade: 0.95 }); // back beams
  g.box(1.9, 0.1, 0.1, p.woodDark, { y: 1.2, z: 0.24, shade: 0.95 });
  for (let i = 0; i < n; i++) {
    const x = -0.82 + i * 0.328;
    let h = cfg.hMin + r() * cfg.hVar;
    const rad = 0.15 + r() * 0.03;
    const lean = (r() - 0.5) * cfg.lean;
    const col = i % 2 ? p.wood : p.woodDark;
    if (i === cfg.broken) {
      // snapped at about knee height: jagged splinters on the stump, the top half fallen forward
      h = 0.75 + 0.2 * r();
      g.cyl(rad, rad * 1.1, h, 7, col, { x, y: h / 2, rz: lean, shade: 0.95 });
      for (let k = 0; k < 4; k++) g.cone(0.05, 0.14 + 0.1 * r(), 4, 0xe6cc9c, { x: x + (k - 1.5) * 0.06, y: h + 0.05, z: (k % 2 ? 1 : -1) * 0.03, rz: (k - 1.5) * 0.12, shade: 1.1 });
      g.cyl(rad, rad * 1.05, 0.9, 7, col, { x: x + 0.1, y: rad, z: -0.55, rx: Math.PI / 2, ry: 0.5, shade: 0.9 }); // fallen top
      g.cone(rad, 0.42, 7, p.wood, { x: x + 0.46, y: rad, z: -1.05, rx: -Math.PI / 2, ry: 0.5, shade: 1.3, top: 0xe6cc9c });
      continue;
    }
    g.cyl(rad, rad * 1.1, h, 7, col, { x, y: h / 2, rz: lean, shade: 0.95 + 0.1 * r() });
    g.cone(rad, 0.42, 7, p.wood, { x: x - lean * h * 0.5, y: h + 0.18, rz: lean, shade: 1.3, top: 0xe6cc9c }); // pale sharpened tip
    g.box(0.03, h * 0.7, 0.03, p.woodDark, { x: x + 0.07, y: h * 0.45, z: rad * 0.95, shade: 0.8 }); // bark crack
  }
  // rope lashings
  const lash = (ys: number[]): void => {
    for (const y of ys) {
      g.box(1.9, 0.07, 0.04, ROPE, { y, z: -0.02 });
      for (let i = 0; i < n; i++) if (i !== cfg.broken) g.box(0.34, 0.07, 0.34, ROPE, { x: -0.82 + i * 0.328, y: y + 0.015, ry: 0.4, shade: 1.0 });
    }
  };
  if (cfg.rope === 'bands') {
    lash([0.62, 1.22]);
    g.box(0.03, 0.3, 0.03, ROPE, { x: 0.45, y: 1.05, z: 0.18, rz: 0.1 }); // hanging loose end
  } else if (cfg.rope === 'single') {
    lash([0.9]);
    g.box(0.03, 0.4, 0.03, ROPE, { x: -0.3, y: 0.72, z: 0.18, rz: -0.08 });
  } else {
    // a separate wrap and knot per stake, at staggered heights, no continuous band
    for (let i = 0; i < n; i++) {
      const y = 0.55 + 0.5 * ((i * 5) % 3) / 2 + 0.2;
      g.box(0.34, 0.07, 0.34, ROPE, { x: -0.82 + i * 0.328, y, ry: 0.4 + 0.3 * (i % 2), shade: 1.0 });
      g.box(0.34, 0.05, 0.34, ROPE, { x: -0.82 + i * 0.328, y: y + 0.09, ry: -0.3, shade: 0.95 });
      g.box(0.05, 0.12, 0.04, ROPE, { x: -0.82 + i * 0.328 + 0.12, y: y - 0.05, z: 0.15, rz: 0.2 });
    }
  }
  return { lit: g.build(), glow: null };
}
