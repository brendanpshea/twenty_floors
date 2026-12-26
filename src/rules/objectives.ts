import type { Rng } from '../core/rng';
import type { Creature, DamageType, FloorPlan, GridPos, MonsterDef, NavGrid, ThemeId } from '../core/types';
import type { TemplateId } from './summon';
import { CellKind } from '../core/types';
import { LOOKOUTS } from './lookouts';
import { summarize, tacticOf } from './tactics';

/**
 * FIGHT OBJECTIVES (HOUSE RULE): now and then a fight is more than "drop every enemy to 0 HP". An objective is a small clock that ticks
 * once a round on the same count-20 pseudo-turn as the boss's lair actions (`lairTurn` in src/rules/combat.ts: a one-round telegraph, a
 * chip on the initiative strip), with its own ways to end: an early win, a "soft loss" (its consequence lands and the fight goes on) or
 * simply being stopped. Two kinds so far, both rules close to the SRD:
 *
 *  - RITUAL: one caster (the chanter) stands at a focus and chants instead of acting. The chant is a concentration (so damage forces the
 *    Constitution save, DC 10 or half the damage; incapacity or death ends it). It also stops when the chanter is grappled or restrained,
 *    is dragged off the focus, or the focus is knocked over (a hero action next to it: Strength or Dexterity check, DC 12). A chant broken
 *    while the chanter is still able begins again from nothing. When it is done, one consequence lands: a summoned creature, healing for
 *    the enemies, or a big area blow on the hero's side.
 *  - ALARM: one fast low foe (the runner) Dashes for a gong. Reaching it and spending an action rings it; a round later the nearest
 *    neighbouring room's fighters pour in at the doors. Kill, bind, hold or block the runner and nothing happens.
 *
 * Planning is per floor and from the seed (`planObjectives`: the same floor always has the same ones); the fight takes its spec when it
 * begins (`buildObjective`), so a fight replayed from a snapshot is the same fight. More kinds (morale, anchors, rising water) can be
 * added as further cases of `ObjectivePlan` / `ObjectiveSpec` and one more branch in the engine.
 */
export const OBJECTIVES = {
  /** 'off' plans none (the measurement harness's reference). */
  mode: 'on' as 'on' | 'off',
  /** Chance that an eligible fight room carries one (the rest of the floor's rooms are fought as before). */
  chance: 0.28,
  /** Never on the opening floors. */
  minFloor: 3,
  /** Relative weights of the kinds when a room could have either. A ritual room with a shrine-like purpose weighs `ritualShrine` times more. */
  weights: { ritual: 1, alarm: 1, ritualShrine: 3 },
  ritual: {
    /** Rounds of chanting: `early` up to floor `upTo`, then `late`. */
    rounds: { upTo: 8, early: 3, late: 4 },
    /** The Strength or Dexterity check to knock the focus over. */
    toppleDc: 12,
    /** Consequence weights. */
    consequences: { summon: 1, heal: 1, blast: 1 },
    /** Blast: dice of d8 = base + floor(depth / per); Dexterity save DC = base + floor(depth / per), half on a save; this many bursts of radius 1. */
    blast: { diceBase: 2, dicePer: 5, dcBase: 10, dcPer: 2, bursts: 3 },
    /** Heal: each living enemy regains this share of its maximum hit points. */
    healShare: 0.2,
    /** Summon: spirit level = clamp(base + floor(depth / per), base, max). */
    summon: { base: 2, per: 4, max: 5 },
  },
  alarm: {
    /**
     * The gong is this many walking steps from the runner (path steps, not straight lines): at least a full Dash of a 30 ft runner,
     * so the heroes get a turn or two to stop it. It stands in the runner's room or in the room it rouses (most rooms are too small).
     */
    gongMin: 12,
    gongMax: 16,
    /** Rounds between the ring and the arrival: 1 is the lair pattern (rung during a round, here at the next count 20). */
    delay: 1,
    /** At most this many creatures of the neighbouring room come. */
    maxJoin: 4,
  },
  /** The bot's target weight on the chanter and the runner (a clear priority, not blindness to the rest). */
  botPriority: 3,
};

export type ObjectiveKind = 'ritual' | 'alarm';
export type RitualConsequence = 'summon' | 'heal' | 'blast';

/** What the floor decides about one room (stored per floor; nothing about a fight's state). */
export type ObjectivePlan =
  | { kind: 'ritual'; roomId: number; chanterId: string; focus: GridPos; consequence: RitualConsequence }
  /** `lookouts`: an alarm on foot (src/rules/lookouts.ts). All of them run, there is no gong, and `gong` is where the next room hears them. */
  | { kind: 'alarm'; roomId: number; runnerId: string; gong: GridPos; joinRoom: number; lookouts?: string[] };

/** What the combat engine runs (`CombatOptions.objective`). */
export type ObjectiveSpec =
  | { kind: 'ritual'; chanterId: string; focus: GridPos; rounds: number; consequence: RitualConsequence; theme: ThemeId }
  | {
      kind: 'alarm';
      runnerId: string;
      gong: GridPos;
      /** Everyone who runs, when it is lookouts and not one runner to a gong. */
      lookouts?: string[];
      /** Creatures that come when it rings (still in their own room until then). */
      joiners: Creature[];
      /** Where each comes in (cells of the fight room by a door). */
      entries: GridPos[];
      delay: number;
    };

/** What the HUD and the bots read of the objective in play. */
export interface ObjectiveView {
  kind: ObjectiveKind;
  /** The chip text on the initiative strip ("Ritual 2/4", "Alarm!"). */
  chip: string;
  /** The chip's tooltip: what is going on and what stops it. */
  tip: string;
  /** Where the chip stands in the initiative order (count 20: after this many creatures). */
  at: number;
  /** The creatures the hero's side should go for (the chanter, the runner). */
  priorityIds: string[];
  /** Something about to land that the hero side should step out of (marks on the board). */
  warning: boolean;
  /** The focus (ritual) or the gong (alarm). */
  cell: GridPos;
}

/** The spirit a finished ritual calls, by the floor's theme (a summon template of src/rules/summon.ts); other themes get a shadow. */
export const RITUAL_SPIRITS: Partial<Record<ThemeId, TemplateId>> = { crypt: 'grave', necropolis: 'grave', ruin: 'grave', hell: 'cinder', foundry: 'cinder', fungal: 'thicket', forest: 'thicket', marsh: 'thicket', drowned: 'element_water', ice: 'element_air', library: 'glimmer' };
/** The element of a ritual's blast, by theme. */
export const RITUAL_ELEMENT: Partial<Record<ThemeId, DamageType>> = { crypt: 'necrotic', necropolis: 'necrotic', ruin: 'necrotic', hell: 'fire', foundry: 'fire', ice: 'cold', drowned: 'cold', fungal: 'poison', marsh: 'poison', library: 'psychic' };

export const TOPPLE_ID = 'topple_focus';
export const RING_ID = 'ring_gong';

/** Chanters: the cults' and temples' casters by name, then any non-boss thinker with a spell-like action or a caster or controller routine (not beasts, oozes, constructs or plants). */
const CHANTER_IDS = new Set(['cultist', 'cultist_fanatic', 'priest_acolyte', 'priest']);
const NO_RITE_TYPES = new Set(['beast', 'ooze', 'construct', 'plant']);
/** Runners: any non-boss that can understand a gong (Int 4 or more) and run to it (30 ft of speed or more), large or smaller. */
const RUNNER_SIZES = new Set(['tiny', 'small', 'medium', 'large']);
/** Purposes of rooms where a ritual belongs (src/gen/dressData.ts). */
const RITUAL_PURPOSES = new Set(['shrine', 'sacrifice', 'ossuary', 'reliquary', 'sanctuary', 'tomb']);

export function isChanterDef(d: MonsterDef): boolean {
  if (CHANTER_IDS.has(d.id)) return true;
  if (d.role === 'boss' || NO_RITE_TYPES.has(d.type) || d.abilities.int < 4) return false;
  const sum = summarize(d);
  return sum.spell > 0 || sum.control || ['caster', 'controller'].includes(tacticOf(d));
}
export function isRunnerDef(d: MonsterDef): boolean {
  return d.role !== 'boss' && d.abilities.int >= 4 && d.speedFt >= 30 && RUNNER_SIZES.has(d.size);
}

export const ritualRounds = (depth: number): number => (depth <= OBJECTIVES.ritual.rounds.upTo ? OBJECTIVES.ritual.rounds.early : OBJECTIVES.ritual.rounds.late);

/** The creature an objective plan is about. */
export const objectiveCreatureId = (p: ObjectivePlan): string => (p.kind === 'ritual' ? p.chanterId : p.runnerId);

interface Placed {
  creature: Creature;
  roomId: number;
  lookout?: boolean;
}

/** A boss-marked creature, or one that wears a boss kit. */
const isBossy = (c: Creature): boolean => c.resources['_boss'] !== undefined || c.resources['_kit'] !== undefined;

const sameCell = (a: GridPos, b: GridPos): boolean => a.x === b.x && a.y === b.y;

/**
 * Which rooms of the floor carry an objective, from the floor's seed. `defOf` maps a creature to its monster def. A room may carry one if
 * it is a combat room (not the boss's, not the entrance) with at least two living creatures and nobody boss-marked; the floor must be
 * `minFloor` or deeper and not the dragon's lair. Each eligible room rolls `chance`; then a kind is picked among those the room can do
 * (a chanter present; a runner present with a gong place and a neighbouring combat room with its own encounter). Pure: it changes nothing.
 */
export function planObjectives(plan: FloorPlan, placed: readonly Placed[], defOf: (c: Creature) => MonsterDef | undefined, nav: NavGrid, rng: Rng): Map<number, ObjectivePlan> {
  const out = new Map<number, ObjectivePlan>();
  if (OBJECTIVES.mode === 'off' || plan.lair) return out;
  const early = plan.depth < OBJECTIVES.minFloor;
  const alive = (m: Placed): boolean => !m.creature.dead && m.creature.hp > 0;
  const rooms = [...new Set(placed.map((m) => m.roomId))].sort((a, b) => a - b);
  for (const roomId of rooms) {
    const room = plan.rooms.find((r) => r.id === roomId);
    if (!room || room.role !== 'combat') continue;
    const here = placed.filter((m) => m.roomId === roomId && alive(m));
    if (here.length < 2 || here.some((m) => isBossy(m.creature))) continue;
    const dice = rng.fork(`room:${roomId}`);
    const posted = here.filter((m) => m.lookout === true);
    if (posted.length > 0) {
      const joinRoom = joinRoomFor(plan, placed, room.id);
      const out1 = joinRoom === undefined ? undefined : wayOut(plan, nav, posted, joinRoom);
      if (joinRoom !== undefined && out1) out.set(roomId, { kind: 'alarm', roomId, runnerId: (posted[0] as Placed).creature.id, gong: out1, joinRoom, lookouts: posted.map((m) => m.creature.id) });
      continue;
    }
    if (early) continue;
    const roll = dice.next();
    const pickRoll = dice.next();
    const consRoll = dice.next();
    if (roll >= OBJECTIVES.chance) continue;
    const chanter = here.find((m) => {
      const d = defOf(m.creature);
      return d !== undefined && isChanterDef(d);
    });
    // The runner is the lowest of the room's runner kinds (then the fastest), never the chanter.
    const strongest = [...here].sort((x, y) => ((defOf(y.creature)?.cr ?? 0) - (defOf(x.creature)?.cr ?? 0)) || y.creature.maxHp - x.creature.maxHp || x.creature.id.localeCompare(y.creature.id))[0];
    const runner = here
      .filter((m) => m !== chanter && m !== strongest && defOf(m.creature) !== undefined && isRunnerDef(defOf(m.creature) as MonsterDef))
      .sort((x, y) => (defOf(x.creature) as MonsterDef).cr - (defOf(y.creature) as MonsterDef).cr || (defOf(y.creature) as MonsterDef).speedFt - (defOf(x.creature) as MonsterDef).speedFt || x.creature.id.localeCompare(y.creature.id))[0];
    const joinRoom = runner ? joinRoomFor(plan, placed, room.id) : undefined;
    const gong = runner && joinRoom !== undefined ? gongCell(plan, nav, [...here, ...placed.filter((m) => plan.roomIds[m.creature.pos.y * plan.width + m.creature.pos.x] === joinRoom)], runner.creature, joinRoom, dice.fork('gong')) : undefined;
    const weights: { kind: ObjectiveKind; w: number }[] = [];
    if (chanter) weights.push({ kind: 'ritual', w: OBJECTIVES.weights.ritual * (RITUAL_PURPOSES.has(room.purpose ?? '') ? OBJECTIVES.weights.ritualShrine : 1) });
    if (runner && joinRoom !== undefined && gong) weights.push({ kind: 'alarm', w: OBJECTIVES.weights.alarm });
    if (weights.length === 0) continue;
    let acc = pickRoll * weights.reduce((s, x) => s + x.w, 0);
    let kind = (weights[0] as { kind: ObjectiveKind }).kind;
    for (const x of weights) {
      if ((acc -= x.w) < 0) {
        kind = x.kind;
        break;
      }
    }
    if (kind === 'ritual' && chanter) {
      const cons = OBJECTIVES.ritual.consequences;
      const entries: [RitualConsequence, number][] = [['summon', cons.summon], ['heal', cons.heal], ['blast', cons.blast]];
      let c = consRoll * entries.reduce((s, [, w]) => s + w, 0);
      let consequence: RitualConsequence = 'summon';
      for (const [k, w] of entries) {
        if ((c -= w) < 0) {
          consequence = k;
          break;
        }
      }
      out.set(roomId, { kind: 'ritual', roomId, chanterId: chanter.creature.id, focus: { ...chanter.creature.pos }, consequence });
    } else if (runner && joinRoom !== undefined && gong) {
      out.set(roomId, { kind: 'alarm', roomId, runnerId: runner.creature.id, gong, joinRoom });
    }
  }
  return out;
}

/** Where lookouts get help: on their way into the next room, far enough off that the heroes have a turn or two to stop them. */
function wayOut(plan: FloorPlan, nav: NavGrid, posted: readonly Placed[], joinRoom: number): GridPos | undefined {
  const goal = plan.rooms.find((r) => r.id === joinRoom)?.center;
  const from = posted.map((m) => ({ m, path: goal ? nav.findPath(m.creature.pos, goal) : null })).filter((x) => x.path !== null && x.path.length > 0);
  from.sort((a, b) => (a.path as GridPos[]).length - (b.path as GridPos[]).length);
  const path = from[0]?.path;
  if (!path) return undefined;
  const cell = path.find((p, i) => i + 1 >= LOOKOUTS.steps && plan.roomIds[p.y * plan.width + p.x] === joinRoom) ?? path[path.length - 1];
  return cell ? { x: cell.x, y: cell.y } : undefined;
}

/** The nearest neighbouring combat room (not the boss's) with a living encounter of its own and nobody boss-marked in it. */
function joinRoomFor(plan: FloorPlan, placed: readonly Placed[], roomId: number): number | undefined {
  const room = plan.rooms.find((r) => r.id === roomId);
  if (!room) return undefined;
  const cheb = (a: GridPos, b: GridPos): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  let best: { id: number; d: number } | undefined;
  for (const nid of [...room.neighbors].sort((a, b) => a - b)) {
    const n = plan.rooms.find((r) => r.id === nid);
    if (!n || n.role !== 'combat') continue;
    const there = placed.filter((m) => m.roomId === nid && !m.creature.dead && m.creature.hp > 0);
    if (there.length === 0 || there.some((m) => m.lookout) || there.some((m) => isBossy(m.creature))) continue;
    const d = cheb(room.center, n.center);
    if (!best || d < best.d) best = { id: nid, d };
  }
  return best?.id;
}

/**
 * Where the gong stands: a free floor cell of the runner's room or of the room it rouses, `gongMin` to `gongMax` walking steps from the
 * runner, preferring a way that is not a straight line (a longer walk than the straight distance), away from doors and off every
 * creature and slot.
 */
function gongCell(plan: FloorPlan, nav: NavGrid, here: readonly Placed[], runner: Creature, joinRoom: number, rng: Rng): GridPos | undefined {
  const { width: W } = plan;
  const roomId = plan.roomIds[runner.pos.y * W + runner.pos.x] as number;
  const taken = new Set<number>();
  for (const m of here) taken.add(m.creature.pos.y * W + m.creature.pos.x);
  for (const s of plan.spawns) taken.add(s.pos.y * W + s.pos.x);
  for (const p of plan.props) if (p.blocking) taken.add(p.pos.y * W + p.pos.x);
  const cands: { p: GridPos; bend: number }[] = [];
  const A = OBJECTIVES.alarm;
  for (let dy = -A.gongMax; dy <= A.gongMax; dy++) {
    for (let dx = -A.gongMax; dx <= A.gongMax; dx++) {
      const p = { x: runner.pos.x + dx, y: runner.pos.y + dy };
      if (!nav.inBounds(p) || plan.kinds[p.y * W + p.x] !== CellKind.Floor || (plan.roomIds[p.y * W + p.x] !== roomId && plan.roomIds[p.y * W + p.x] !== joinRoom) || taken.has(p.y * W + p.x)) continue;
      if (doorNear(plan, p)) continue;
      const path = nav.findPath(runner.pos, p);
      if (!path || path.length < A.gongMin || path.length > A.gongMax) continue;
      cands.push({ p, bend: path.length - Math.max(Math.abs(dx), Math.abs(dy)) });
    }
  }
  if (cands.length === 0) return undefined;
  const bent = cands.filter((c) => c.bend > 0);
  const pool = bent.length > 0 ? bent : cands;
  return { ...(rng.pick(pool) as { p: GridPos }).p };
}

function doorNear(plan: FloorPlan, p: GridPos): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const x = p.x + dx;
      const y = p.y + dy;
      if (x < 0 || y < 0 || x >= plan.width || y >= plan.height) return true;
      if (plan.kinds[y * plan.width + x] === CellKind.Door) return true;
    }
  }
  return false;
}

/**
 * The spec a fight runs, from the floor's plan for the rooms in it. `fighting` is the creatures that start the fight; `all` is every
 * monster on the floor; `fought` says which of them have been in a fight already (the reinforcements must not have). Null when the
 * plan no longer fits (its creature is gone or has moved, an alarm's neighbours are in this fight or fought already, a boss is here).
 */
export function buildObjective(
  plan: FloorPlan,
  nav: NavGrid,
  plans: ReadonlyMap<number, ObjectivePlan>,
  fighting: readonly Placed[],
  all: readonly Placed[],
  fought: (c: Creature) => boolean,
): ObjectiveSpec | null {
  if (OBJECTIVES.mode === 'off' || plans.size === 0) return null;
  if (fighting.some((m) => isBossy(m.creature))) return null;
  const rooms = new Set(fighting.map((m) => m.roomId));
  for (const roomId of [...rooms].sort((a, b) => a - b)) {
    const op = plans.get(roomId);
    if (!op) continue;
    const able = (m: Placed): boolean => !m.creature.dead && m.creature.hp > 0 && !fought(m.creature);
    const lookouts = op.kind === 'alarm' && op.lookouts ? fighting.filter((m) => op.lookouts?.includes(m.creature.id) && able(m)) : [];
    const mine = lookouts[0] ?? fighting.find((m) => m.creature.id === objectiveCreatureId(op));
    if (!mine || mine.creature.dead || mine.creature.hp <= 0 || fought(mine.creature)) continue;
    if (op.kind === 'ritual') {
      if (!sameCell(mine.creature.pos, op.focus)) continue;
      return { kind: 'ritual', chanterId: op.chanterId, focus: { ...op.focus }, rounds: ritualRounds(plan.depth), consequence: op.consequence, theme: plan.theme };
    }
    if (rooms.has(op.joinRoom)) continue;
    const joiners = all.filter((m) => m.roomId === op.joinRoom && !m.creature.dead && m.creature.hp > 0 && !fought(m.creature)).map((m) => m.creature);
    if (joiners.length === 0 || joiners.some(isBossy)) continue;
    const take = joiners.slice(0, OBJECTIVES.alarm.maxJoin);
    return { kind: 'alarm', runnerId: mine.creature.id, ...(lookouts.length > 0 ? { lookouts: lookouts.map((m) => m.creature.id) } : {}), gong: { ...op.gong }, joiners: take, entries: entryCells(plan, nav, roomId, take), delay: OBJECTIVES.alarm.delay };
  }
  return null;
}

/** For each joiner, the first cell of the fight room on its way in from where it stands (the doorway side). */
function entryCells(plan: FloorPlan, nav: NavGrid, roomId: number, joiners: readonly Creature[]): GridPos[] {
  const { width: W } = plan;
  const room = plan.rooms.find((r) => r.id === roomId);
  return joiners.map((j) => {
    const path = room ? nav.findPath(j.pos, room.center) : null;
    const first = path?.find((p) => plan.roomIds[p.y * W + p.x] === roomId);
    return first ? { x: first.x, y: first.y } : room ? { ...room.center } : { ...j.pos };
  });
}
