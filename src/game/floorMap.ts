import { willingGroup } from './disguiseTalk';
import type { FloorMapModel, GridPos } from '../core/types';
import { CellKind } from '../core/types';
import type { FloorState } from './floorState';
import { isSeen, samePos } from './floorState';
import { questGoal, questMark } from './npc';

const CODE: Record<number, number> = { [CellKind.Void]: 2, [CellKind.Wall]: 2, [CellKind.Floor]: 1, [CellKind.Door]: 1, [CellKind.Water]: 3, [CellKind.Chasm]: 4 };

/** The map of what the hero has seen of the floor: nothing hidden or merely generated ever gets on it. */
export function floorMapModel(state: FloorState, yaw = 0): FloorMapModel {
  const { plan } = state;
  const { width, height, kinds } = plan;
  const cells = new Uint8Array(width * height);
  // The room of a quest in hand is drawn from what its giver said, seen or not.
  const told = questMark(state);
  for (let i = 0; i < cells.length; i++) if (state.revealAll || state.seen[i] || (told !== null && plan.roomIds[i] === told.roomId)) cells[i] = CODE[kinds[i] as number] ?? 0;
  // Solid rock with no open ground beside it is not worth drawing.
  const beside = (i: number): boolean => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = (i % width) + dx;
        const c = cells[i + dy * width + dx];
        if (x >= 0 && x < width && c !== undefined && c !== 0 && c !== 2) return true;
      }
    }
    return false;
  };
  for (let i = 0; i < cells.length; i++) if (cells[i] === 2 && !beside(i)) cells[i] = 0;
  const marks: FloorMapModel['marks'] = frontier(state).map((pos) => ({ kind: 'unexplored', pos }));
  const add = (kind: FloorMapModel['marks'][number]['kind'], pos: GridPos): void => void marks.push({ kind, pos: { ...pos } });
  if (isSeen(state, plan.exit)) add(state.stairsOpen ? 'stairs' : 'stairsShut', plan.exit);
  for (const c of state.caches) if (c.noticed && !c.searched && isSeen(state, c.pos)) add('cache', c.pos);
  for (const t of state.traps) if (t.spotted && !t.spent && isSeen(state, t.pos)) add('trap', t.pos);
  for (const r of state.restSites) if (!r.used && isSeen(state, r.pos)) add('campfire', r.pos);
  for (const c of state.chests) if (!c.opened && isSeen(state, c.pos)) add('chest', c.pos);
  const gate = plan.lock?.gate.filter((g) => isSeen(state, g)) ?? [];
  if (gate.length > 0 && !state.lock?.opened) add('lock', gate[gate.length >> 1] as GridPos);
  const willing = willingGroup({ state }).find((m) => state.entityVisible.get(m.creature.id) === true);
  for (const m of state.monsters) if (!m.creature.dead && m.creature.hp > 0 && state.entityVisible.get(m.creature.id) === true) add(m === willing ? 'npc' : 'foe', m.creature.pos);
  const ally = state.companion;
  if (ally && !ally.dispersed) add('companion', ally.creature.pos);
  const npc = state.npc;
  if (npc?.told && !isSeen(state, plan.exit) && npc.told === 'stairs') add(state.stairsOpen ? 'stairs' : 'stairsShut', plan.exit);
  for (const c of state.chests) if (npc?.told === c.id && !c.opened && !isSeen(state, c.pos)) add('chest', c.pos);
  if (npc && !npc.gone && isSeen(state, npc.pos)) add('npc', npc.pos);
  if (state.shrine && !state.shrine.taken && isSeen(state, state.shrine.pos)) add('shrine', state.shrine.pos);
  if (told) add('quest', told.pos);
  add('hero', state.player.pos);
  const goal = questGoal(state);
  return { title: `Floor ${state.depth}: ${state.themeName}`, width, height, cells, yaw, marks, ...(goal ? { goal: goal.text } : {}) };
}

/** Where seen ground runs on into the dark: one cell for each stretch of it. The far side of a shut lock does not count (it has its own mark). */
function frontier(state: FloorState): GridPos[] {
  if (state.revealAll) return [];
  const { width, height, kinds, lock } = state.plan;
  const open = (x: number, y: number): boolean => {
    const k = x >= 0 && y >= 0 && x < width && y < height ? kinds[y * width + x] : CellKind.Wall;
    return k === CellKind.Floor || k === CellKind.Door || k === CellKind.Water;
  };
  const gate = (x: number, y: number): boolean => !state.lock?.opened && (lock?.gate.some((g) => samePos(g, { x, y })) ?? false);
  const edge = new Set<number>();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!state.seen[y * width + x] || !open(x, y) || gate(x, y)) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        if (open(x + dx, y + dy) && !gate(x + dx, y + dy) && !state.seen[(y + dy) * width + x + dx]) edge.add(y * width + x);
      }
    }
  }
  const out: GridPos[] = [];
  for (const first of edge) {
    // Cells already taken into a stretch are gone from the set, so each `first` starts a new one.
    const stretch = [first];
    edge.delete(first);
    for (let n = 0; n < stretch.length; n++) {
      const i = stretch[n] as number;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (edge.delete(i + dy * width + dx)) stretch.push(i + dy * width + dx);
    }
    const mid = stretch[stretch.length >> 1] as number;
    out.push({ x: mid % width, y: Math.floor(mid / width) });
  }
  return out;
}
