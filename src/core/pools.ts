import { CellKind } from './types';

/**
 * Connected pools of Water cells (4-neighbourhood) and their shared surface level. A pool's surface sits at its lowest
 * cell's elevation; a cell `rise` steps above that is a shallow shelf (rise 1) or a stepping-stone island (rise >= 2).
 */
export interface PoolLevels {
  /** Pool index per cell (-1 for non-water). */
  id: Int32Array;
  /** Lowest elevation (in steps) of each pool, by pool index. */
  minElev: number[];
  /** Per cell: its elevation minus its pool's lowest elevation (0 for non-water). */
  rise: Uint8Array;
}

export function poolLevels(kinds: ArrayLike<number>, elevation: ArrayLike<number>, W: number, H: number): PoolLevels {
  const id = new Int32Array(W * H).fill(-1);
  const rise = new Uint8Array(W * H);
  const minElev: number[] = [];
  for (let s = 0; s < W * H; s++) {
    if (kinds[s] !== CellKind.Water || id[s]! >= 0) continue;
    const p = minElev.length;
    const comp = [s];
    id[s] = p;
    let lo = elevation[s]!;
    for (let q = 0; q < comp.length; q++) {
      const c = comp[q]!;
      lo = Math.min(lo, elevation[c]!);
      const x = c % W;
      const y = (c / W) | 0;
      if (x > 0 && kinds[c - 1] === CellKind.Water && id[c - 1]! < 0) { id[c - 1] = p; comp.push(c - 1); }
      if (x < W - 1 && kinds[c + 1] === CellKind.Water && id[c + 1]! < 0) { id[c + 1] = p; comp.push(c + 1); }
      if (y > 0 && kinds[c - W] === CellKind.Water && id[c - W]! < 0) { id[c - W] = p; comp.push(c - W); }
      if (y < H - 1 && kinds[c + W] === CellKind.Water && id[c + W]! < 0) { id[c + W] = p; comp.push(c + W); }
    }
    minElev.push(lo);
    for (const c of comp) rise[c] = Math.min(255, elevation[c]! - lo);
  }
  return { id, minElev, rise };
}

/** Largest rise (in steps) over a floor's pool cells; 0 when every pool is flat. */
export function maxPoolRise(kinds: ArrayLike<number>, elevation: ArrayLike<number>, W: number, H: number): number {
  let m = 0;
  const { rise } = poolLevels(kinds, elevation, W, H);
  for (let i = 0; i < rise.length; i++) if (rise[i]! > m) m = rise[i]!;
  return m;
}

/** How a pool cell is drawn: open water, a shallow shelf under lighter water, or an island above the surface. */
export type PoolCellClass = 'water' | 'shelf' | 'island';
export const poolCellClass = (rise: number): PoolCellClass => (rise <= 0 ? 'water' : rise === 1 ? 'shelf' : 'island');
