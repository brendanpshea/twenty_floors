import type { GridPos, PlayerCharacter } from '../core/types';
import { KEY_ITEM_ID } from '../data/keys';
import { rollForce, syncFromCreature } from '../rules';
import { cellDistance } from './fog';
import type { FloorState, LockState, SessionCtx } from './floorState';

/**
 * The floor's locked side room in play (rules: src/rules/vault.ts; placement: src/gen/lock.ts). The door seals the room's doorway:
 * closed, its cells are blocked and block sight on the nav grid (the plan is untouched). The hero opens it with the floor's key (found
 * in a cache or on the boss, used up by the lock) or, without one, forces it with one Strength (Athletics) check per rest. Opened
 * stays opened: it is in the resume snapshot, with the key (an item in the pack) and the vault chest (a chest like the others).
 */

export const VAULT_CHEST_ID = 'chest_vault';

/** The lock of a floor, shut; null when the floor has none. */
export function makeLock(plan: FloorState['plan']): LockState | null {
  return plan.lock ? { opened: false, forceSpent: false, forceTries: 0 } : null;
}

/** The pack holds the floor's key. */
export function hasKey(pc: Pick<PlayerCharacter, 'inventory'>): boolean {
  return pc.inventory.some((s) => s.itemId === KEY_ITEM_ID && s.quantity > 0);
}

/** A copy of the hero without any key (the key does not leave its floor). */
export function withoutKey(pc: PlayerCharacter): PlayerCharacter {
  if (!pc.inventory.some((s) => s.itemId === KEY_ITEM_ID)) return pc;
  return { ...pc, inventory: pc.inventory.filter((s) => s.itemId !== KEY_ITEM_ID) };
}

/** The door is shut. */
export function gateShut(state: FloorState): boolean {
  return state.plan.lock !== undefined && state.lock !== null && !state.lock.opened;
}

/**
 * `p` is the shut door or a cell of the room behind it. A tap on the door's planks can land on the floor behind them, so both count as
 * "the door"; the room's cells are never reachable while it is shut.
 */
export function gateAt(state: FloorState, p: GridPos): boolean {
  const lock = state.plan.lock;
  if (!lock || !gateShut(state)) return false;
  return lock.gate.some((g) => g.x === p.x && g.y === p.y) || state.plan.roomIds[p.y * state.plan.width + p.x] === lock.room;
}

/** The hero stands next to the shut door. */
export function nearGate(state: FloorState): boolean {
  return gateShut(state) && (state.plan.lock?.gate ?? []).some((g) => cellDistance(state.player.pos, g) <= 1);
}

/** The shut door's cell nearest `from` that the hero has seen (to walk to), or null. */
export function seenGateCell(state: FloorState, seen: (p: GridPos) => boolean): GridPos | null {
  if (!gateShut(state)) return null;
  return (state.plan.lock?.gate ?? []).find(seen) ?? null;
}

/** Close the door on the nav grid and show it, or take it away once open. Call when the floor is entered (and restored). */
export function showGate(ctx: SessionCtx): void {
  const { state, deps } = ctx;
  const gate = state.plan.lock?.gate;
  if (!gate || !state.lock) return;
  state.nav.setGate?.(gate, !state.lock.opened);
  deps.renderer.setGate?.(state.lock.opened ? null : gate);
}

/** Open the door: walkable and see-through from now on. */
export function openGate(ctx: SessionCtx): void {
  const { state, deps } = ctx;
  if (!state.lock || state.lock.opened) return;
  state.lock.opened = true;
  showGate(ctx);
  deps.audio.play('chestOpen');
  ctx.reveal();
  ctx.hud();
}

/** Take one key out of the pack. */
function takeKey(ctx: SessionCtx): void {
  const { state } = ctx;
  const next = syncFromCreature(state.pc, state.player);
  const stack = next.inventory.find((s) => s.itemId === KEY_ITEM_ID);
  if (stack) {
    stack.quantity -= 1;
    if (stack.quantity <= 0) next.inventory = next.inventory.filter((s) => s !== stack);
  }
  state.pc = next;
  ctx.rebuildPlayer();
}

/**
 * Use the shut door next to the hero: the key opens it ("The lock turns."); without one, the hero is told, and may force it (Strength
 * (Athletics) against the door's DC, one try per rest). Returns true when the door opened. The bot never forces.
 */
export async function useGate(ctx: SessionCtx): Promise<boolean> {
  const { state, deps } = ctx;
  const lock = state.lock;
  const planLock = state.plan.lock;
  if (!lock || !planLock || lock.opened || state.mode !== 'explore' || state.finished || !nearGate(state)) return false;
  if (hasKey(state.pc)) {
    takeKey(ctx);
    ctx.say('The lock turns.');
    ctx.prompt(undefined);
    openGate(ctx);
    return true;
  }
  ctx.say('Locked. A key must be somewhere on this floor.');
  deps.audio.play('uiError');
  if (deps.options.autoplay) return false;
  if (lock.forceSpent) {
    ctx.prompt('Locked. A key must be somewhere on this floor. You can try to force it after a rest.', 3500);
    return false;
  }
  const answer = await deps.ui.confirm({
    title: 'Locked',
    lines: ['A key must be somewhere on this floor.', `Or force it: Strength (Athletics) DC ${planLock.forceDc}. One try per rest.`],
    confirmLabel: 'Force it',
    cancelLabel: 'Leave it',
  });
  if (!answer.ok || state.finished) return false;
  const r = rollForce(syncFromCreature(state.pc, state.player), planLock.forceDc, state.floorRng.fork(`force:${lock.forceTries++}`));
  const roll = `Athletics ${r.total} vs DC ${r.dc}`;
  if (r.success) {
    ctx.say(`You force the lock (${roll}).`);
    openGate(ctx);
    return true;
  }
  lock.forceSpent = true;
  deps.audio.play('uiError');
  ctx.say(`The lock holds (${roll}). Try again after a rest.`);
  ctx.prompt('The lock holds. Try again after a rest.', 3000);
  ctx.hud();
  return false;
}

/** A rest gives the hero another try at forcing the door. */
export function restedAtDoor(state: FloorState): void {
  if (state.lock) state.lock.forceSpent = false;
}

// ----------------------------------------------------------------- snapshot

/** [opened | forceSpent << 1, tries] */
export function lockBits(l: LockState): [number, number] {
  return [(l.opened ? 1 : 0) | (l.forceSpent ? 2 : 0), l.forceTries];
}

export function applyLockBits(l: LockState, bits: unknown): void {
  if (!Array.isArray(bits)) return;
  const b = typeof bits[0] === 'number' ? bits[0] : 0;
  l.opened = (b & 1) !== 0;
  l.forceSpent = (b & 2) !== 0;
  l.forceTries = typeof bits[1] === 'number' && Number.isFinite(bits[1]) ? Math.max(0, Math.floor(bits[1])) : 0;
}
