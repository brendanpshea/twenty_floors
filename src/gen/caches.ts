import type { Rng } from '../core/rng';
import { CellKind, type CachePlacement, type FloorPlan, type GridPos } from '../core/types';
import { KIT_CONTROL, baneForFloor } from '../rules/bossKits';
import { floorBossKit } from '../rules/encounters';
import { CACHE_RULE, cacheTrapFor } from '../rules/search';

/**
 * Searchable caches (src/rules/search.ts): a step after the floor is dressed. A few of the props that plausibly hold something
 * (crates, barrels, sacks, desks, bookshelves, coffins, weapon racks, bone piles, bedrolls) become caches. The layout and props are
 * never touched, so a cache cannot block a path: it is a prop that was already there. From its own rng stream, so the same floor
 * seed always gives the same caches.
 *
 * Rules: never in the entrance room, never on or beside a chest, rest site or the stairs, never on a monster's post (a spawn cell); a free
 * walkable cell must be next to it (to search from); caches are spread out (at most one per room until every room has had its turn).
 */

/** Prop types that can hold a cache, with a weight (a crate is likelier than a coffin). */
export const CACHE_PROPS: Record<string, number> = {
  crate: 3,
  barrel: 2,
  keg: 1,
  sack: 3,
  trunk: 3,
  desk: 2,
  bookshelf: 1.5,
  coffin: 2,
  sarcophagus: 1.5,
  weapon_rack: 2,
  bones: 1,
  skull_pile: 1,
  bedroll: 1.5,
  pot: 0.7,
  ingots: 0.7,
};

const cheb = (a: GridPos, b: GridPos): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/** The props a cache could be, in plan order. */
export function cacheCandidates(plan: FloorPlan): { prop: string; pos: GridPos }[] {
  const { width: w } = plan;
  const roleOf = new Map(plan.rooms.map((r) => [r.id, r.role]));
  const blocked = new Set(plan.props.filter((p) => p.blocking).map((p) => p.pos.y * w + p.pos.x));
  const slots = plan.spawns.map((s) => s.pos);
  const hazards = new Set((plan.hazards ?? []).map((h) => h.pos.y * w + h.pos.x));
  const out: { prop: string; pos: GridPos }[] = [];
  const seen = new Set<number>();
  for (const p of plan.props) {
    if (CACHE_PROPS[p.type] === undefined) continue;
    const i = p.pos.y * w + p.pos.x;
    if (seen.has(i)) continue;
    seen.add(i);
    const kind = plan.kinds[i];
    if (kind !== CellKind.Floor || hazards.has(i)) continue;
    if (roleOf.get(plan.roomIds[i] as number) === 'entrance') continue;
    if (cheb(p.pos, plan.entrance) <= 3 || cheb(p.pos, plan.exit) <= 2) continue;
    if (plan.restSpots.some((r) => cheb(p.pos, r) <= 2)) continue;
    if (slots.some((s) => s.x === p.pos.x && s.y === p.pos.y)) continue;
    // A free cell to stand on beside it.
    let room = false;
    for (let dy = -1; dy <= 1 && !room; dy++) {
      for (let dx = -1; dx <= 1 && !room; dx++) {
        if (dx === 0 && dy === 0) continue;
        const x = p.pos.x + dx;
        const y = p.pos.y + dy;
        if (x < 0 || y < 0 || x >= w || y >= plan.height) continue;
        const j = y * w + x;
        const k = plan.kinds[j];
        if ((k === CellKind.Floor || k === CellKind.Door) && !blocked.has(j) && !hazards.has(j) && !slots.some((s) => s.x === x && s.y === y)) room = true;
      }
    }
    if (room) out.push({ prop: p.type, pos: { x: p.pos.x, y: p.pos.y } });
  }
  return out;
}

/** Roll the floor's caches. Deterministic for a given plan and rng. */
export function placeCaches(plan: FloorPlan, rng: Rng): CachePlacement[] {
  const [lo, hi] = CACHE_RULE.count(plan.depth);
  const want = rng.int(lo, hi);
  const pool = cacheCandidates(plan);
  const out: CachePlacement[] = [];
  const usedRooms = new Set<number>();
  let gap: number = CACHE_RULE.spacing;
  const far = (p: GridPos): boolean => out.every((c) => cheb(c.pos, p) >= gap);
  for (let pass = 0; pass < 3 && out.length < want; pass++) {
    // First pass: one per room; second: anywhere; third: anywhere, closer together (a floor short of props).
    if (pass === 2) gap = 2;
    while (out.length < want) {
      const ok = pool.filter((c) => far(c.pos) && (pass >= 1 || !usedRooms.has(plan.roomIds[c.pos.y * plan.width + c.pos.x] as number)));
      if (ok.length === 0) break;
      const pick = rng.weighted(ok, ok.map((c) => CACHE_PROPS[c.prop] as number));
      usedRooms.add(plan.roomIds[pick.pos.y * plan.width + pick.pos.x] as number);
      const obvious = rng.chance(CACHE_RULE.obviousShare);
      const trap = cacheTrapFor(plan.depth, rng);
      out.push({ pos: pick.pos, prop: pick.prop, dc: CACHE_RULE.hideDc(plan.depth, obvious), obvious, ...(trap ? { trap } : {}) });
    }
  }
  placeBane(plan, rng, out, pool);
  return out;
}

/**
 * HOUSE RULE (boss kits): one cache of the floor holds the boss kit's bane. Never in the boss room (or the entrance); an existing cache
 * is chosen first (the one farthest from the boss room, so it is off the way to the boss), else one more prop of the pool is used. It is
 * plain to see (DC 8) and never rigged.
 */
function placeBane(plan: FloorPlan, rng: Rng, out: CachePlacement[], pool: { prop: string; pos: GridPos }[]): void {
  const fk = floorBossKit(plan);
  if (!fk || KIT_CONTROL.mode === 'nobane') return;
  const dice = rng.fork('bane');
  const roleAt = (p: GridPos): string | undefined => plan.rooms.find((r) => r.id === plan.roomIds[p.y * plan.width + p.x])?.role;
  const boss = plan.rooms.find((r) => r.role === 'boss');
  const away = (p: GridPos): number => (boss ? cheb(p, boss.center) : 0);
  let pick = out.filter((c) => roleAt(c.pos) !== 'boss').sort((a, b) => away(b.pos) - away(a.pos) || a.pos.y - b.pos.y || a.pos.x - b.pos.x)[0];
  if (!pick) {
    const spare = pool.filter((c) => roleAt(c.pos) !== 'boss' && out.every((o) => cheb(o.pos, c.pos) >= 2));
    if (spare.length === 0) return;
    const c = dice.pick(spare);
    pick = { pos: c.pos, prop: c.prop, dc: CACHE_RULE.hideDc(plan.depth, true), obvious: true };
    out.push(pick);
  }
  pick.dc = CACHE_RULE.hideDc(plan.depth, true);
  pick.obvious = true;
  delete pick.trap;
  pick.bane = { item: baneForFloor(plan.seed, fk.kit, fk.bossId), kit: fk.kit.id };
}
