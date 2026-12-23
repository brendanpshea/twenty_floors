import type { GridPos, PlayerCharacter } from '../core/types';
import { KEY_ITEM_ID } from '../data/keys';
import { rollForce, syncFromCreature } from '../rules';
import { cellDistance } from './fog';
import { isSeen, livingMonsters, samePos, type FloorState, type LockState, type MonsterState, type SessionCtx } from './floorState';
import { theName } from '../rules/bossNames';
import { LOCK_RULE } from '../rules/vault';

/**
 * The floor's lock in play (rules: src/rules/vault.ts; placement: src/gen/lock.ts): a vault's door or the boss room's door. The door
 * seals the doorway: closed, its cells are blocked and block sight on the nav grid (the plan is untouched). The hero opens it with the
 * floor's key (earned in plain sight, see below; used up by the lock) or, without one, forces it with one Strength (Athletics) check
 * per rest. Opened stays opened: it is in the resume snapshot, with the key (an item in the pack) and the vault chest (a chest like
 * the others).
 *
 * The key is earned, never hidden. A GUARD ROOM: when its last foe is down (or it has none alive) a small key chest appears; opening
 * it gives the key. A KEY-CARRIER: one foe of a combat room wears the key (a glint, a badge on its card) and drops it when it falls; the
 * hero picks it up on the spot.
 */

export const VAULT_CHEST_ID = 'chest_vault';
export const KEY_CHEST_ID = 'chest_key';
/** What a locked door says (hover, tap): the rest, where the key is earned, comes once the hero has seen the place. */
export const LOCKED_LINE = "Locked. Needs this floor's key.";

/** The lock of a floor, shut; null when the floor has none. */
export function makeLock(plan: FloorState['plan']): LockState | null {
  return plan.lock ? { opened: false, forceSpent: false, forceTries: 0, keyGiven: false, carrierId: null } : null;
}

/** The foe that carries this floor's key: the strongest non-boss creature of the key's room (else of the floor); null for a guard room's key. */
export function pickCarrier(state: FloorState): string | null {
  const src = state.plan.lock?.key;
  if (src?.in !== 'carrier') return null;
  const lockRoom = state.plan.lock?.room;
  const strength = (m: MonsterState): number => m.def?.xp ?? m.creature.maxHp;
  const best = (list: MonsterState[]): MonsterState | undefined => list.reduce<MonsterState | undefined>((b, m) => (b === undefined || strength(m) > strength(b) ? m : b), undefined);
  // A caster that can step through a door (src/rules/escape.ts) is the likelier bearer: the key then has somewhere to run.
  const caster = (m: MonsterState): boolean => m.def?.features?.dimensionDoor !== undefined;
  const inRoom = state.monsters.filter((m) => m.roomId === src.room && !m.boss);
  const mine = best(inRoom.some(caster) ? inRoom.filter(caster) : inRoom);
  return (mine ?? best(state.monsters.filter((m) => !m.boss && m.roomId !== lockRoom)))?.creature.id ?? null;
}

/** The key-carrier is still on its feet (its badge shows, its model glints). */
export function carrierShown(state: FloorState, id: string): boolean {
  const lock = state.lock;
  return !!lock && lock.carrierId === id && !lock.keyGiven && !lock.opened && !state.monsters.some((m) => m.creature.id === id && (m.creature.dead || m.creature.hp <= 0));
}

/** A cell of the room has been seen (the hero knows the place). */
function roomSeen(state: FloorState, room: number): boolean {
  const { plan } = state;
  if (state.revealAll) return true;
  for (let i = 0; i < plan.roomIds.length; i++) if (plan.roomIds[i] === room && state.seen[i] === 1) return true;
  return false;
}

/** Where the key is earned, in plain words, once the hero has seen the place (null until then). */
export function keyWhere(state: FloorState): string | null {
  const src = state.plan.lock?.key;
  if (!src || !roomSeen(state, src.room)) return null;
  return src.in === 'guard' ? 'A guard room holds it.' : 'One of the foes carries it.';
}

/** What a hover or tap on the locked door says. */
export function gateText(state: FloorState): string {
  if (state.lock && hasKey(state.pc)) return 'Locked. You have the key. Use it.';
  const where = keyWhere(state);
  return where ? `${LOCKED_LINE} ${where}` : LOCKED_LINE;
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
  const text = gateText(state);
  ctx.say(text);
  deps.audio.play('uiError');
  if (deps.options.autoplay) return false;
  if (lock.forceSpent) {
    ctx.prompt(`${text} You can try to force it after a rest.`, 3500);
    return false;
  }
  const worn = lock.forceTries >= LOCK_RULE.wearDownTries;
  const answer = await deps.ui.confirm({
    title: 'Locked',
    lines: [
      keyWhere(state) ?? "It needs this floor's key.",
      worn ? 'Or force it: the lock is worn from your tries and will give way.' : `Or force it: Strength (Athletics) DC ${planLock.forceDc}. One try per rest.`,
    ],
    confirmLabel: 'Force it',
    cancelLabel: 'Leave it',
  });
  if (!answer.ok || state.finished) return false;
  // Never stuck at a door: after a few failed tries the lock is worn through and gives way without a roll.
  if (worn) {
    ctx.say('The worn lock gives way.');
    openGate(ctx);
    return true;
  }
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

/** [opened | forceSpent << 1 | key earned << 2, tries] */
export function lockBits(l: LockState): [number, number] {
  return [(l.opened ? 1 : 0) | (l.forceSpent ? 2 : 0) | (l.keyGiven ? 4 : 0), l.forceTries];
}

export function applyLockBits(l: LockState, bits: unknown): void {
  if (!Array.isArray(bits)) return;
  const b = typeof bits[0] === 'number' ? bits[0] : 0;
  l.opened = (b & 1) !== 0;
  l.forceSpent = (b & 2) !== 0;
  l.keyGiven = (b & 4) !== 0;
  l.forceTries = typeof bits[1] === 'number' && Number.isFinite(bits[1]) ? Math.max(0, Math.floor(bits[1])) : 0;
}

// ------------------------------------------------------------------ the key

/** Show the key-carrier's glint (a small gold key over its head): once on entering the floor, again when it is restored. */
export function showCarrier(ctx: SessionCtx): void {
  const id = ctx.state.lock?.carrierId;
  if (id && carrierShown(ctx.state, id)) ctx.deps.renderer.setEntityState(id, { keyed: true });
}

/** A free cell for the key chest: its planned cell, else the nearest free walkable one (the hero or a companion may be standing there). */
function chestCell(state: FloorState, planned: GridPos): GridPos | null {
  const taken = (p: GridPos): boolean =>
    samePos(p, state.player.pos) ||
    (state.companion !== null && !state.companion.dispersed && samePos(p, state.companion.creature.pos)) ||
    samePos(p, state.plan.exit) ||
    state.chests.some((c) => samePos(c.pos, p)) ||
    state.restSites.some((r) => samePos(r.pos, p)) ||
    livingMonsters(state).some((m) => samePos(m.creature.pos, p)) ||
    (state.plan.lock?.gate ?? []).some((g) => samePos(g, p));
  for (let r = 0; r <= 6; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const p = { x: planned.x + dx, y: planned.y + dy };
        if (state.nav.inBounds(p) && state.nav.isWalkable(p) && state.nav.hazardAt(p) === 'none' && !taken(p)) return p;
      }
    }
  }
  return null;
}

/** The guard room has no living foe left. */
function roomClear(state: FloorState, room: number): boolean {
  return !livingMonsters(state).some((m) => m.roomId === room);
}

/**
 * The key's sources, checked after every fight and when the floor is entered (so a room cleared without a fight, or a key-carrier
 * that fell, is noticed all the same): a guard room with no living foe shows its key chest; a fallen key-carrier drops the key.
 * `animate` is false while the floor is being entered (the chest is simply there).
 */
export function settleKey(ctx: SessionCtx, animate = true): void {
  const { state, deps } = ctx;
  const lock = state.lock;
  const src = state.plan.lock?.key;
  if (!lock || !src || lock.opened || lock.keyGiven || hasKey(state.pc) || state.finished) return;
  if (src.in === 'guard') {
    if (state.chests.some((c) => c.key) || !roomClear(state, src.room)) return;
    const at = chestCell(state, src.chest);
    if (!at) return;
    state.chests.push({ id: KEY_CHEST_ID, pos: at, opened: false, key: true });
    const r = deps.renderer;
    r.spawnEntity(KEY_CHEST_ID, { model: 'chest_key' }, at, { faction: 'ally', size: 'small' });
    r.setEntityState(KEY_CHEST_ID, { visible: false });
    state.entityVisible.set(KEY_CHEST_ID, false);
    ctx.reveal();
    if (animate && isSeen(state, at)) {
      r.setEntityState(KEY_CHEST_ID, { visible: true });
      state.entityVisible.set(KEY_CHEST_ID, true);
      void r.playAnim(KEY_CHEST_ID, 'cast', { facing: at });
      deps.audio.play('buff');
      ctx.say('A small key chest appears.');
      ctx.prompt('A key chest appeared.', 3500);
      r.focusCamera(at);
      void deps.delay(1500).then(() => {
        if (!state.finished && state.mode === 'explore') r.followEntity('player');
      });
    }
    ctx.hud();
    return;
  }
  const carrier = state.monsters.find((m) => m.creature.id === lock.carrierId);
  if (carrier && (carrier.creature.dead || carrier.creature.hp <= 0)) {
    ctx.say(`${theName(carrier.creature).replace(/^the /, 'The ')} drops the key.`);
    deps.renderer.floatText(carrier.creature.pos, 'Key', 'info');
    deps.renderer.setEntityState(carrier.creature.id, { keyed: false });
    giveKey(ctx);
  }
}

/** The key goes into the pack: the log line, the loot pop-up, the jingle, the hero holding it up for a moment, the toast. */
export function giveKey(ctx: SessionCtx): void {
  const { state, deps } = ctx;
  const lock = state.lock;
  if (!lock || hasKey(state.pc)) return;
  const next = syncFromCreature(state.pc, state.player);
  next.inventory.push({ itemId: KEY_ITEM_ID, quantity: 1 });
  state.pc = next;
  lock.keyGiven = true;
  if (lock.carrierId) deps.renderer.setEntityState(lock.carrierId, { keyed: false });
  ctx.rebuildPlayer();
  ctx.say('You found the key.');
  deps.ui.loot({ source: 'key', gold: 0, items: [{ itemId: KEY_ITEM_ID, quantity: 1 }] });
  ctx.prompt('You found the key.', 3500);
  deps.audio.play('levelUp', { volume: 0.8 });
  // The hero holds the key up for a moment: a gold key rises over its head.
  const r = deps.renderer;
  r.setEntityState('player', { keyed: true });
  void r.playAnim('player', 'cast');
  void deps.delay(1900).then(() => r.setEntityState('player', { keyed: false }));
  ctx.hint({ id: 'key', kind: 'concept', text: 'A key. Tap the locked door to use it.' });
  ctx.hud();
}
