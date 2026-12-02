import type { Rng } from '../../core/rng';
import { K } from '../grid';
import type { MissionGraph } from '../graph';
import type { DecorCtx, Layout } from '../layout';
import { genCrypt, type NecroRoom } from './crypt';

/**
 * The Sunken Necropolis: the crypt's lattice of halls and straight corridors, buried in sand.
 *
 * The architecture is the crypt's (rooms on a lattice, mirror-symmetric halls, a stepped boss dais, one set piece a floor:
 * the boss's pillar ring, a grand nave, a collapsed floor, or a hall of four pits), without the moat, with fewer cross-shaped
 * rooms and one new hall, the sand-choked one. The dressing is its own. Crypt pillars become bundled-reed pillars, urns
 * become burial jars; sand drifts lie along the walls (and fill the dunes hall, where they are difficult ground),
 * beetle husks are heaped in corners, painted steles stand against the walls of the long halls, and the braziers burn
 * warm gold with the odd faded-turquoise one. The corridors, where the traps are (see gen/traps.ts), keep the crypt's
 * alcoves of jars, braziers and guardian statues.
 *
 * Tunables: drift counts per room kind, scarab and stele counts, the share of turquoise braziers.
 */
export function genNecropolis(graph: MissionGraph, rng: Rng): Layout {
  return genCrypt(graph, rng, { necropolis: { after: dress } });
}

const RENAME: Record<string, string> = { pillar: 'bundle_pillar', urn: 'canopic_jar' };

function dress(ctx: DecorCtx, rooms: NecroRoom[]): void {
  const { props, grid: g, rng, edge } = ctx;
  const w = g.w;
  const at = (i: number): [number, number] => [i % w, (i / w) | 0];

  // The crypt's furniture, renamed: reed pillars and burial jars; half the cobwebs and most of the rubble are sand.
  for (let k = props.list.length - 1; k >= 0; k--) {
    const p = props.list[k]!;
    const to = RENAME[p.type];
    if (to) p.type = to;
    else if (p.type === 'rubble' && rng.chance(0.55)) p.type = 'sand_drift';
    else if (p.type === 'cobweb' && rng.chance(0.6)) props.list.splice(k, 1);
  }
  // Braziers burn warm; one in five is turquoise.
  for (const p of props.list) {
    if (p.type !== 'brazier') continue;
    props.tint.set(p.pos.y * w + p.pos.x, rng.chance(0.2) ? 0x45e0d0 : 0xffa040);
  }

  // The long corridors: drifts blown in along the walls and a few husks, so the way between halls is not bare floor.
  const strip: number[] = [];
  for (let i = 0; i < w * g.h; i++) if (g.room[i] === -1 && g.kinds[i] === K.Floor && props.free(...at(i))) strip.push(i);
  rng.shuffle(strip);
  let drifted = 0;
  let husked = 0;
  for (const i of strip) {
    const [x, y] = at(i);
    if (drifted < 10 && rng.chance(0.3) && props.place('sand_drift', x, y, rng.int(0, 3), false)) drifted++;
    else if (husked < 4 && rng.chance(0.15) && props.place('scarab_cluster', x, y, rng.int(0, 3), false)) husked++;
  }

  for (const r of rooms) {
    const info = ctx.rooms[r.id];
    if (!info) continue;
    const cells = info.cells.filter((i) => g.kinds[i] === K.Floor);
    const byEdge = (lo: number, hi: number): number[] => cells.filter((i) => (edge[i] as number) >= lo && (edge[i] as number) <= hi && props.free(...at(i)));
    const pick = (list: number[]): number => list.splice(rng.int(0, list.length - 1), 1)[0] as number;

    // Sand drifted against the walls; a dunes hall is mostly sand.
    const dunes = r.variant === 'dunes';
    const drifts = dunes ? rng.int(9, 14) : r.role === 'combat' ? rng.int(2, 4) : r.role === 'boss' ? rng.int(1, 2) : rng.int(0, 2);
    const near = byEdge(1, dunes ? 3 : 2);
    for (let k = 0; k < drifts && near.length > 0; k++) {
      const [x, y] = at(pick(near));
      props.place('sand_drift', x, y, rng.int(0, 3), false);
    }

    // Beetle husks, heaped where the dead lie.
    const husks = r.role === 'boss' ? rng.int(2, 3) : r.role === 'combat' ? rng.int(0, 2) : r.role === 'treasure' ? 1 : 0;
    const corners = byEdge(1, 1);
    for (let k = 0; k < husks && corners.length > 0; k++) {
      const [x, y] = at(pick(corners));
      props.place('scarab_cluster', x, y, rng.int(0, 3), false);
    }

    // Painted steles against the walls of the long halls and the way in.
    const steles = r.variant === 'gallery' || r.variant === 'nave' ? rng.int(1, 3) : r.variant === 'entry' || r.variant === 'grand' ? rng.int(1, 2) : 0;
    const wallCells = byEdge(1, 1);
    for (let k = 0; k < steles && wallCells.length > 0; k++) {
      const [x, y] = at(pick(wallCells));
      const dir = props.wallDir(x, y, rng);
      if (dir >= 0) props.place('stele', x, y, dir + 2, true);
    }

    // Burial goods in the vault and by the entrance; burial jars along the walls of tomb halls.
    if (r.variant === 'vault' || r.variant === 'entry') {
      const spots = byEdge(1, 2);
      for (let k = 0, n = r.variant === 'vault' ? rng.int(2, 3) : 1; k < n && spots.length > 0; k++) {
        const [x, y] = at(pick(spots));
        props.place('burial_goods', x, y, rng.int(0, 3), false);
      }
    }
    if (r.variant === 'tombs') {
      const spots = byEdge(1, 1);
      for (let k = 0, n = rng.int(1, 3); k < n && spots.length > 0; k++) {
        const [x, y] = at(pick(spots));
        props.place('canopic_jar', x, y, rng.int(0, 3), true);
      }
    }
  }
}
