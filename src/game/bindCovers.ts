import type { GridPos, SpellGroundView } from '../core/types';
import { bindOf, BIND_STATUS, type StatusId } from '../render/spellFx';

/** What the tracker asks of the picture. */
export interface BindView {
  show(id: string, view: SpellGroundView): void;
  hide(id: string): void;
  /** Put a wrap (vines, webbing) on a creature or take it off. */
  mark(creatureId: string, status: StatusId, on: boolean): void;
}

interface Cover {
  id: string;
  status: StatusId;
  held: Set<string>;
  /** Turns begun since the cast. */
  turns: number;
}

/** A cast that caught nobody is on the floor until this many turns have begun. */
const EMPTY_TURNS = 2;

/**
 * Binding spells (Entangle, Web, Binding Glyph) in the picture of a fight: which cover lies on the floor and who it holds. The rules bind only
 * who was there at the cast (the ground itself does nothing), so the cover shows exactly that: it stands while it holds someone and withers
 * when the last one is free. The creatures bound by a cast are those that become Restrained before the next action or turn.
 */
export class BindCovers {
  private covers: Cover[] = [];
  private open: Cover | null = null;
  private n = 0;

  constructor(private readonly view: BindView) {}

  /** A binding action is cast over these cells; false when `actionId` is no such action. */
  cast(actionId: string, centre: GridPos, cells: readonly GridPos[]): boolean {
    this.close();
    const kind = bindOf(actionId);
    if (!kind || cells.length === 0) return false;
    this.open = { id: `bind_${this.n++}`, status: BIND_STATUS[kind], held: new Set(), turns: 0 };
    this.covers.push(this.open);
    this.view.show(this.open.id, { kind, centre: { ...centre }, cells: cells.map((c) => ({ ...c })) });
    return true;
  }

  /** Another action begins: whoever is Restrained from here on is not held by the last cast. */
  close(): void {
    this.open = null;
  }

  turnStart(): void {
    this.close();
    for (const c of [...this.covers]) if (++c.turns >= EMPTY_TURNS && c.held.size === 0) this.end(c);
  }

  /** A creature became Restrained: true when a binding spell did it (the wrap is on), false when something else holds it. */
  restrained(id: string): boolean {
    const by = this.open;
    this.free(id);
    if (!by) return false;
    by.held.add(id);
    this.view.mark(id, by.status, true);
    return true;
  }

  /** A creature is Restrained no longer, or gone from the fight. */
  free(id: string): void {
    for (const c of [...this.covers]) {
      if (!c.held.delete(id)) continue;
      this.view.mark(id, c.status, false);
      if (c.held.size === 0 && c !== this.open) this.end(c);
    }
  }

  clear(): void {
    this.close();
    for (const c of [...this.covers]) {
      for (const id of c.held) this.view.mark(id, c.status, false);
      this.end(c);
    }
  }

  private end(c: Cover): void {
    this.covers = this.covers.filter((x) => x !== c);
    this.view.hide(c.id);
  }
}
