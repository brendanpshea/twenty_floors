import type { Rng } from '../core/rng';
import type { GridPos, LairAction } from '../core/types';

/**
 * SRD lair actions (docs/BOSS_KITS.md, "Lair actions"). A boss whose `MonsterDef.lair` lists actions gets, while it lives and the fight is in its
 * boss room, one lair turn a round on Initiative count 20 (losing ties; a "Lair" chip on the initiative strip). The engine (`lairTurn` in
 * src/rules/combat.ts) lands what was announced on the last lair turn, then announces the next: a different action each time (the 5e rule), its
 * cells marked on the board and a line logged, so the hero can step out. The actions themselves are data (`LairAction`, src/data/monsters/lairActions.ts).
 * Monsters ignore all of it; the hero bot and the companion keep off marked cells (the hazard avoidance of src/rules/hazardView.ts).
 */
export const LAIR_ACTIONS = {
  /** 'off' turns every lair action off (the measurement harness's reference). */
  mode: 'on' as 'on' | 'off',
  /** The first round that announces one (round 1 is the opening). */
  firstRound: 1,
  /** Added to every save DC of a lair action and its ground (fine tuning). */
  dcBonus: 0,
  /** Multiplier on every lair action's damage. */
  damageFactor: 1,
  /** Chance a burst is centred on a hero-side creature's own cell; otherwise within `scatter` cells of it. */
  aimChance: 0.75,
  scatter: 2,
};

/** The cells within `radius` (Chebyshev) of `centre` that `ok` accepts. */
export function burstCells(centre: GridPos, radius: number, ok: (p: GridPos) => boolean): GridPos[] {
  const out: GridPos[] = [];
  for (let y = centre.y - radius; y <= centre.y + radius; y++) for (let x = centre.x - radius; x <= centre.x + radius; x++) if (ok({ x, y })) out.push({ x, y });
  return out;
}

/** The action for this lair turn: any but the one used last (5e), drawn at random. */
export function pickLairAction(actions: readonly LairAction[], lastId: string | undefined, rng: Rng): LairAction | undefined {
  const pool = actions.length > 1 ? actions.filter((a) => a.id !== lastId) : actions;
  return pool.length === 0 ? undefined : rng.pick(pool);
}

/** Does this action hurt, bind or move whoever it lands on (so a hero should step out of its marks)? */
export function lairActionThreatens(a: LairAction): boolean {
  return a.damage !== undefined || a.condition !== undefined || a.shove !== undefined || a.ground?.slick === true || a.ground?.damage !== undefined || a.ground?.condition !== undefined;
}
