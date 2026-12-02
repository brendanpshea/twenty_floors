/**
 * Difficult terrain: floor cells under loose rubble, undergrowth, snow drifts or floor webs cost 2 movement (buildCost reads
 * FloorPlan.difficult). Only cells that already carry a fitting non-blocking prop or decal are marked, so the picture is the rule.
 * Deterministic by seed (own rng stream), regenerated on resume, never saved. Flyers, hoverers and Hopling Light Feet ignore it
 * (stepFor in rules/combat.ts); shallow water is unchanged.
 */
import type { Rng } from '../core/rng';
import type { FloorPlan } from '../core/types';
import { CellKind } from '../core/types';
import { buildCost } from './nav';

export const DIFFICULT = {
  enabled: true,
  /** Props and decals that make a cell rough. */
  props: ['rubble', 'snow_drift', 'sand_drift', 'bush', 'reeds', 'vines', 'roots'] as readonly string[],
  decals: ['dust_rubble', 'spider_web'] as readonly string[],
  maxClusters: 2,
  clusterSize: 3,
  /** Share of a room's floor cells. */
  maxShare: 0.05,
  /** Boss rooms: nothing within this many cells of the centre. */
  bossClear: 3,
};

const N8: ReadonlyArray<readonly [number, number]> = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

export function placeDifficult(plan: FloorPlan, rng: Rng): void {
  delete plan.difficult;
  if (!DIFFICULT.enabled) return;
  const { width: w, height: h } = plan;
  const n = w * h;
  const cx = (i: number): number => i % w;
  const cy = (i: number): number => (i / w) | 0;

  // Protected cells: doors and their neighbours, entrance, exit, rest spots, chests, caches, lock gate, hazards, boss centre.
  const guard = new Uint8Array(n);
  const protect = (x: number, y: number, r: number): void => {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const X = x + dx, Y = y + dy;
      if (X >= 0 && Y >= 0 && X < w && Y < h) guard[Y * w + X] = 1;
    }
  };
  for (let i = 0; i < n; i++) if (plan.kinds[i] === CellKind.Door) protect(cx(i), cy(i), 1);
  protect(plan.entrance.x, plan.entrance.y, 1);
  protect(plan.exit.x, plan.exit.y, 1);
  for (const s of plan.restSpots) protect(s.x, s.y, 1);
  for (const s of plan.spawns) if (s.role === 'chest') protect(s.pos.x, s.pos.y, 1);
  for (const c of plan.caches ?? []) protect(c.pos.x, c.pos.y, 1);
  if (plan.lock) {
    for (const g of plan.lock.gate) protect(g.x, g.y, 1);
    if (plan.lock.chest) protect(plan.lock.chest.x, plan.lock.chest.y, 1);
    if (plan.lock.key.in === 'guard') protect(plan.lock.key.chest.x, plan.lock.key.chest.y, 1);
  }
  for (const hz of plan.hazards ?? []) protect(hz.pos.x, hz.pos.y, 0);
  for (const r of plan.rooms) if (r.role === 'boss') protect(r.center.x, r.center.y, DIFFICULT.bossClear);

  // Cells that already look rough (a non-blocking prop or a decal centre).
  const looks = new Uint8Array(n);
  for (const p of plan.props) if (!p.blocking && DIFFICULT.props.includes(p.type)) looks[p.pos.y * w + p.pos.x] = 1;
  for (const d of plan.decals ?? []) if (DIFFICULT.decals.includes(d.id)) looks[Math.floor(d.y) * w + Math.floor(d.x)] = 1;
  const base = buildCost(plan);
  const ok = (i: number): boolean => looks[i] === 1 && guard[i] === 0 && base[i] === 1 && plan.kinds[i] === CellKind.Floor && (plan.roomIds[i] as number) >= 0;

  // Normal-cost connectivity: every walkable cell reached from the entrance (water allowed) must stay reachable avoiding difficult cells.
  const marked = new Uint8Array(n);
  const reached = (): number => {
    const seen = new Uint8Array(n);
    const q = new Int32Array(n);
    let qh = 0, qt = 0;
    const s = plan.entrance.y * w + plan.entrance.x;
    q[qt++] = s;
    seen[s] = 1;
    while (qh < qt) {
      const i = q[qh++] as number;
      for (const [dx, dy] of N8) {
        const x = cx(i) + dx, y = cy(i) + dy;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const j = y * w + x;
        if (seen[j] || !base[j] || marked[j]) continue;
        if (dx !== 0 && dy !== 0 && (!base[i + dx] || !base[i + dy * w])) continue;
        const de = (plan.elevation[j] as number) - (plan.elevation[i] as number);
        if (de > 1 || de < -1) continue;
        seen[j] = 1;
        q[qt++] = j;
      }
    }
    return qt;
  };
  let target = 0;
  let total = 0;

  for (const room of plan.rooms) {
    const cells: number[] = [];
    let floor = 0;
    for (let i = 0; i < n; i++) {
      if (plan.roomIds[i] !== room.id) continue;
      if (plan.kinds[i] === CellKind.Floor) floor++;
      if (ok(i)) cells.push(i);
    }
    if (!cells.length) continue;
    const cap = Math.max(floor >= 12 ? 1 : 0, Math.floor(floor * DIFFICULT.maxShare));
    if (cap === 0) continue;
    rng.shuffle(cells);
    let used = 0;
    let clusters = 0;
    for (const seed of cells) {
      if (clusters >= DIFFICULT.maxClusters || used >= cap) break;
      if (marked[seed]) continue;
      const cluster = [seed];
      for (let k = 0; k < cluster.length && cluster.length < Math.min(DIFFICULT.clusterSize, cap - used); k++) {
        const i = cluster[k] as number;
        for (const [dx, dy] of N8) {
          const x = cx(i) + dx, y = cy(i) + dy;
          if (x < 0 || y < 0 || x >= w || y >= h) continue;
          const j = y * w + x;
          if (ok(j) && !marked[j] && !cluster.includes(j) && cluster.length < Math.min(DIFFICULT.clusterSize, cap - used)) cluster.push(j);
        }
      }
      if (!target) {
        target = reached();
      }
      for (const i of cluster) marked[i] = 1;
      // Keep every cell that was reachable reachable without crossing difficult ground (marked cells themselves are not counted).
      const after = reached();
      if (after + total + cluster.length < target || !reachedExit()) {
        for (const i of cluster) marked[i] = 0;
        continue;
      }
      used += cluster.length;
      total += cluster.length;
      clusters++;
    }
  }
  function reachedExit(): boolean {
    // Cheap re-check of the stairs: the flood above counts, so only the exit cell needs a direct look.
    const seen = new Uint8Array(n);
    const q = new Int32Array(n);
    let qh = 0, qt = 0;
    const s = plan.entrance.y * w + plan.entrance.x;
    q[qt++] = s;
    seen[s] = 1;
    const goal = plan.exit.y * w + plan.exit.x;
    while (qh < qt) {
      const i = q[qh++] as number;
      if (i === goal) return true;
      for (const [dx, dy] of N8) {
        const x = cx(i) + dx, y = cy(i) + dy;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const j = y * w + x;
        if (seen[j] || !base[j] || marked[j]) continue;
        if (dx !== 0 && dy !== 0 && (!base[i + dx] || !base[i + dy * w])) continue;
        const de = (plan.elevation[j] as number) - (plan.elevation[i] as number);
        if (de > 1 || de < -1) continue;
        seen[j] = 1;
        q[qt++] = j;
      }
    }
    return false;
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (marked[i]) out.push(i);
  if (out.length) plan.difficult = out;
}
