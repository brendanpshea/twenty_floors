import type { GameEvent, GridPos } from '../core/types';

/** What one creature's turn does, read from its (already resolved) events: where it goes and what it aims at. */
export interface TurnAction {
  /** The whole walk, cell by cell (empty when it stays). */
  path: GridPos[];
  /** The creatures and area centres its attacks and spells aim at, in order of first mention, without repeats. */
  targets: GridPos[];
  /** The hero is targeted, hurt, or inside an area effect. */
  heroInvolved: boolean;
  /** At least one attack, spell or damage: something worth watching. */
  acts: boolean;
}

export interface TurnLookup {
  /** The creature's cell (where it will stand when its turn is over). */
  posOf(id: string): GridPos | undefined;
  /** The cells an area action covers when aimed at `point`. */
  areaCells?(actionId: string, point: GridPos): GridPos[];
}

/**
 * The events of one creature's turn, from its `turnStart` up to (not including) its `turnEnd` or the next `turnStart`. `from` is
 * the index just after the `turnStart`.
 */
export function turnSlice(events: readonly GameEvent[], from: number): GameEvent[] {
  const out: GameEvent[] = [];
  for (let i = from; i < events.length; i++) {
    const e = events[i] as GameEvent;
    if (e.type === 'turnStart' || e.type === 'turnEnd' || e.type === 'roundStart') break;
    out.push(e);
  }
  return out;
}

/** Read a turn. Pure. */
export function readTurn(actorId: string, turn: readonly GameEvent[], look: TurnLookup): TurnAction {
  const path: GridPos[] = [];
  const targets: GridPos[] = [];
  let heroInvolved = false;
  let acts = false;
  const add = (p: GridPos | undefined): void => {
    if (p && !targets.some((t) => t.x === p.x && t.y === p.y)) targets.push(p);
  };
  const aim = (id: string | undefined): void => {
    if (!id || id === actorId) return;
    if (id === 'player') heroInvolved = true;
    add(look.posOf(id));
  };
  for (const e of turn) {
    switch (e.type) {
      case 'move':
        if (e.creatureId === actorId) path.push(...e.path);
        break;
      case 'actionUsed':
        if (e.creatureId !== actorId) break;
        if (e.targetId) {
          aim(e.targetId);
          acts = true;
        } else if (e.point) {
          add(e.point);
          acts = true;
          const hero = look.posOf('player');
          if (hero && look.areaCells?.(e.actionId, e.point).some((c) => c.x === hero.x && c.y === hero.y)) heroInvolved = true;
        }
        break;
      case 'attackRoll':
        if (e.attackerId !== actorId) break;
        aim(e.targetId);
        acts = true;
        break;
      case 'damage':
        if (e.sourceId !== actorId) break;
        aim(e.targetId);
        acts = true;
        break;
      default:
        break;
    }
  }
  return { path, targets, heroInvolved, acts };
}
