import type { GeoBuilder } from '../gb';

/** The necropolis palette shared by its props: gilt, faded turquoise paint, red ochre, dark basalt, sand. */
export const GILT = 0xd2a238;
export const GILT_DIM = 0xa8802c;
export const TURQ = 0x3f9c96;
export const OCHRE = 0xa4472f;
export const BASALT = 0x2c3242;
export const BASALT_LIGHT = 0x3e465a;
export const SAND = [0xa88c5c, 0xc4a674, 0xd8be8e, 0xe6d4a8] as const;
export const CLOTH = 0xcdbf9c;

/**
 * An abstract glyph strip (invented marks, not any real script): `n` small bars of varying length laid in a row (or a
 * column when `vertical`) on a face at depth `z`, centred at (cx, y). Cheap: n boxes. `seed` varies the pattern.
 */
export function glyphRow(g: GeoBuilder, color: number, cx: number, y: number, z: number, width: number, n: number, seed: number, vertical = false): void {
  const step = width / n;
  for (let i = 0; i < n; i++) {
    const k = (seed * 7 + i * 5) % 4;
    const len = 0.05 + 0.025 * k;
    if (vertical) {
      const yy = y - width / 2 + step * (i + 0.5);
      if (k % 2 === 0) g.box(len, 0.032, 0.022, color, { x: cx, y: yy, z });
      else g.box(0.032, len, 0.022, color, { x: cx, y: yy, z });
      continue;
    }
    const x = cx - width / 2 + step * (i + 0.5);
    if (k % 2 === 0) g.box(0.032, len, 0.022, color, { x, y, z });
    else g.box(len, 0.032, 0.022, color, { x, y, z });
  }
}
