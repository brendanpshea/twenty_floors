import type { Rng } from '../core/rng';
import type { Creature, FloorPlan, GridPos, NavGrid } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { ESCAPES, freeCellNear, keyholderRoom, mistRegain, planCoffin, type EscapePlan, type EscapeSpec } from '../rules/escape';
import { theName } from '../rules/bossNames';
import { openGate } from './lock';
import { isSeen, samePos, setEntityVisible, type EscapeState, type FloorState, type MonsterState, type SessionCtx } from './floorState';

/**
 * Escapes in play (rules and the table: src/rules/escape.ts). The floor's plan is from its seed (`planVampire` at generation, since the coffin is
 * a prop of the floor; `planKeyholder` once the key-carrier is picked); a fight is told who may leave it (`escapeSpec`); when the fight is over
 * `settleEscape` sets the one that left down in its new room; exploring then moves it on (`noteRoom`: the vampire's mist regains hit points;
 * `shortRestEscape`: the key-holder rests too). The snapshot keeps `escapeBits`; the creature's own changes ride in its diff.
 */

const defOf = (c: Creature) => MONSTERS.find((m) => m.id === c.defId);
const roomAt = (plan: FloorPlan, p: GridPos): number => plan.roomIds[p.y * plan.width + p.x] ?? -1;

function fresh(plan: EscapePlan, lastRoom: number): EscapeState {
  return { plan, escaped: false, room: null, met: false, pending: null, lastRoom };
}

/** The vampire boss's coffin: chosen from the seed and drawn on the floor (a flat prop). Null when the boss is not a vampire or no room fits. Call before the floor is built. */
export function planVampire(plan: FloorPlan, nav: NavGrid, placed: readonly { creature: Creature; roomId: number }[], rng: Rng): EscapeState | null {
  if (!ESCAPES.enabled || !ESCAPES.vampire.enabled) return null;
  const boss = placed.find((m) => m.creature.resources['_boss'] !== undefined && defOf(m.creature)?.features?.mistyEscape);
  if (!boss) return null;
  const count = new Map<number, number>();
  for (const m of placed) count.set(m.roomId, (count.get(m.roomId) ?? 0) + 1);
  const spot = planCoffin(plan, nav, count, rng.fork('coffin'));
  if (!spot) return null;
  plan.props.push({ type: 'coffin', pos: { ...spot.coffin }, rotation: 0, blocking: false });
  return fresh({ kind: 'vampire', bossId: boss.creature.id, room: spot.room, coffin: spot.coffin }, roomAt(plan, plan.entrance));
}

/** The key-carrier is a caster with Dimension Door or Teleport: it may flee. */
export function planKeyholder(state: FloorState): EscapeState | null {
  if (!ESCAPES.enabled || !ESCAPES.keyholder.enabled || state.escape || !state.lock?.carrierId) return null;
  const m = state.monsters.find((x) => x.creature.id === state.lock?.carrierId);
  if (!m || m.boss || !defOf(m.creature)?.features?.dimensionDoor) return null;
  return fresh({ kind: 'keyholder', carrierId: m.creature.id }, roomAt(state.plan, state.plan.entrance));
}

/** The creature that escapes by this plan. */
export const escaperId = (e: EscapeState): string => (e.plan.kind === 'vampire' ? e.plan.bossId : e.plan.carrierId);

/** As a fight begins: who may leave it. A key-holder only with somewhere to go and no boss in the fight; the vampire (once) in the boss fight. */
export function escapeSpec(state: FloorState, fighting: readonly MonsterState[]): EscapeSpec | undefined {
  const esc = state.escape;
  if (!ESCAPES.enabled || !esc) return undefined;
  const id = escaperId(esc);
  const m = fighting.find((x) => x.creature.id === id);
  if (esc.escaped && m) esc.met = true;
  if (!m || esc.escaped) return undefined;
  if (esc.plan.kind === 'vampire') return ESCAPES.vampire.enabled ? { id, kind: 'vampire' } : undefined;
  if (fighting.some((x) => x.boss)) return undefined;
  const room = keyholderRoom(state.plan, state.nav, [...new Set(fighting.map((x) => x.roomId))]);
  esc.pending = room ?? null;
  return room === undefined || !ESCAPES.keyholder.enabled ? undefined : { id, kind: 'keyholder' };
}

/** After a fight: whoever left it is set down in its new room (the key-holder near the boss door, the vampire by its coffin). */
export function settleEscape(ctx: SessionCtx): boolean {
  const { state, deps } = ctx;
  const esc = state.escape;
  if (!esc) return false;
  const m = state.monsters.find((x) => x.creature.id === escaperId(esc));
  if (!m || !m.creature.away) return false;
  const c = m.creature;
  delete c.away;
  c.conditions = [];
  const room = esc.plan.kind === 'vampire' ? esc.plan.room : esc.pending;
  const near = esc.plan.kind === 'vampire' ? esc.plan.coffin : room !== null ? (state.plan.rooms.find((r) => r.id === room)?.center ?? c.pos) : c.pos;
  const taken = (p: GridPos): boolean =>
    samePos(p, state.player.pos) ||
    (state.companion !== null && samePos(p, state.companion.creature.pos)) ||
    (esc.plan.kind === 'vampire' && samePos(p, esc.plan.coffin)) ||
    state.monsters.some((o) => o !== m && !o.creature.dead && o.creature.hp > 0 && samePos(o.creature.pos, p));
  const cell = room === null ? undefined : freeCellNear(state.plan, state.nav, near, room, taken);
  if (room === null || !cell) return false; // nowhere to land (cannot happen on a planned floor): it stays
  esc.escaped = true;
  esc.room = room;
  // The boss-door key was used on the way: the door opens (the hero may follow).
  if (esc.plan.kind === 'keyholder' && state.plan.lock?.kind === 'boss' && state.plan.lock.room === room && state.lock && !state.lock.opened) {
    openGate(ctx);
    ctx.say('The boss door swings open.');
  }
  m.roomId = room;
  c.pos = cell;
  deps.renderer.placeEntity(c.id, cell);
  setEntityVisible(ctx, c.id, isSeen(state, cell));
  deps.renderer.setEntityState(c.id, { selected: false, targetable: false });
  state.shownDead.delete(c.id);
  state.shownHp.set(c.id, c.hp);
  const who = theName(c).replace(/^the /, 'The ');
  ctx.say(esc.plan.kind === 'vampire' ? `${who} is gone in a mist. It will lie in its coffin.` : `${who} is gone, with the key.`);
  ctx.reveal();
  return true;
}

/** The hero stepped: a new room regains the vampire's mist some hit points (until it is met again). */
export function noteRoom(ctx: SessionCtx): void {
  const { state } = ctx;
  const esc = state.escape;
  if (!esc) return;
  const room = roomAt(state.plan, state.player.pos);
  if (room < 0 || room === esc.lastRoom) return;
  esc.lastRoom = room;
  if (esc.plan.kind !== 'vampire' || !esc.escaped || esc.met) return;
  const m = state.monsters.find((x) => x.creature.id === escaperId(esc));
  if (!m || m.creature.dead || m.creature.hp <= 0) return;
  m.creature.hp = mistRegain(m.creature);
  state.shownHp.set(m.creature.id, m.creature.hp);
}

/** A short rest while the key-holder is away: it rests too. */
export function shortRestEscape(ctx: SessionCtx): void {
  const esc = ctx.state.escape;
  if (!esc || esc.plan.kind !== 'keyholder' || !esc.escaped || esc.met) return;
  const m = ctx.state.monsters.find((x) => x.creature.id === escaperId(esc));
  if (!m || m.creature.dead || m.creature.hp <= 0) return;
  m.creature.hp = Math.min(m.creature.maxHp, m.creature.hp + Math.round(m.creature.maxHp * ESCAPES.keyholder.shortRestShare));
}

/** The snapshot's part: [escaped | met << 1, room]. */
export function escapeBits(e: EscapeState): [number, number] {
  return [(e.escaped ? 1 : 0) | (e.met ? 2 : 0), e.room ?? -1];
}

/** Put a snapshot's escape back (the creature's own changes come with its diff). */
export function applyEscapeBits(state: FloorState, bits: [number, number] | undefined): void {
  const esc = state.escape;
  if (!esc || !Array.isArray(bits)) return;
  esc.escaped = (bits[0] & 1) !== 0;
  esc.met = (bits[0] & 2) !== 0;
  esc.room = bits[1] >= 0 ? bits[1] : null;
  const m = state.monsters.find((x) => x.creature.id === escaperId(esc));
  if (m && esc.escaped && esc.room !== null) m.roomId = esc.room;
  esc.lastRoom = roomAt(state.plan, state.player.pos);
}
