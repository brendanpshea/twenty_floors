import type { GridPos } from '../core/types';
import { canShortRest } from './hudModel';
import { cellDistance } from './fog';
import type { FloorSession } from './floorSession';
import { longRestGain, outOfCombatSpells, prepId, shortRestGain, smartPrep, syncFromCreature } from '../rules';
import { blockedAt, isSeen, livingMonsters, samePos } from './floorState';
import { searchable } from './search';
import { botCageStep } from '../rules/cage';
import { gateShut, hasKey } from './lock';

export type BotResult = 'finished' | 'stuck' | 'cap';

/**
 * A bot that plays one floor through the same entry points a human uses:
 * explores toward chests, then monster rooms, then the stairs, and fights with
 * the scripted hero policy. For soak tests and screenshots (?autoplay=1).
 */
export async function runBot(
  session: FloorSession,
  opts: { maxSteps?: number; pause?: (ms: number) => Promise<void> } = {},
): Promise<BotResult> {
  const maxSteps = opts.maxSteps ?? 4000;
  const pause = opts.pause ?? (() => Promise.resolve());
  const ignoredChests = new Set<string>();
  const ignoredSites = new Set<string>();
  const ignoredRooms = new Set<number>();
  let resets = 0;
  let stairsRetries = 0;
  const casts = new Map<string, number>();
  for (let step = 0; step < maxSteps; step++) {
    if (session.finished) return 'finished';
    const state = session.state;
    if (state.mode === 'combat') {
      if (session.combat.playerTurn) await session.combat.autoAct();
      else await pause(30);
      continue;
    }
    if (session.explore.walking) {
      await pause(30);
      continue;
    }
    const frac = state.player.hp / state.player.maxHp;
    const synced = syncFromCreature(state.pc, state.player);
    // Spells first: wards before the first fight, cures when hurt (they cost nothing but a long-rest use).
    if (canCastNow(state)) {
      const want = outOfCombatSpells(synced).find(
        (sp) => sp.available && (casts.get(sp.id) ?? 0) < 3 && (sp.id === 'cure_wounds' || sp.id === 'healing_word' ? frac < 0.7 : state.mode === 'explore'),
      );
      if (want) {
        casts.set(want.id, (casts.get(want.id) ?? 0) + 1);
        await session.explore.castSpell(want.id);
        continue;
      }
    }
    // Short rest between fights when hurt or missing short-rest abilities.
    if (canShortRest(state, false) && (frac < 0.6 || shortRestGain(synced).resources)) {
      await session.explore.shortRest();
      continue;
    }
    // Long rest at a safe, seen, unused site: when hurt, out of short rests, or always before the boss.
    const bossNext = livingMonsters(state).some((m) => m.boss) && !state.chests.some((c) => !c.opened && !ignoredChests.has(c.id));
    const missing = longRestGain(synced);
    if (missing && (frac < 0.75 || state.shortRestsLeft === 0 || bossNext)) {
      const site = state.restSites.find((r) => !r.used && isSeen(state, r.pos) && !ignoredSites.has(r.id) && session.explore.restPathSafe(r.id));
      if (site) {
        await session.explore.approachRest(site.id);
        if (!site.used && state.mode === 'explore') ignoredSites.add(site.id);
        continue;
      }
    }
    const before = { ...state.player.pos };
    // Goes to a room's foes and fights them (the way the bot clears any room).
    const fightRoom = async (roomId: number, target: GridPos): Promise<void> => {
      // HOUSE RULE (Prepared Hunter): the room's group is scouted; prepare for a hard fight through the same buttons a player uses.
      if (state.prepared.length === 0) {
        const foes = livingMonsters(state).filter((m) => m.roomId === roomId).map((m) => m.creature);
        for (const id of smartPrep(syncFromCreature(state.pc, state.player), foes)) await session.explore.castSpell(prepId(id));
      }
      await session.explore.walkToCell(target);
      if (samePos(before, state.player.pos) && state.mode === 'explore' && !session.finished) ignoredRooms.add(roomId);
    };
    // The lock: earn the floor's key first (clear the guard room and open its chest, or kill the key-carrier), open the door, then empty the
    // vault's chests. The boss is never fought before its door is open.
    if (state.lock && state.plan.lock) {
      if (gateShut(state)) {
        if (hasKey(state.pc) && !ignoredChests.has('gate')) {
          await session.explore.approachGate();
          if (gateShut(state) && samePos(before, state.player.pos) && state.mode === 'explore') ignoredChests.add('gate');
          continue;
        }
        if (!hasKey(state.pc) && !state.lock.keyGiven) {
          const keyChest = state.chests.find((c) => c.key && !c.opened && !ignoredChests.has(c.id));
          if (keyChest) {
            await session.explore.approachChest(keyChest.id);
            if (!keyChest.opened && samePos(before, state.player.pos) && state.mode === 'explore') ignoredChests.add(keyChest.id);
            continue;
          }
          // The key-carrier may have fled to another room (src/rules/escape.ts): the bot goes where it stands now.
          const carrier = state.monsters.find((m) => m.creature.id === state.lock?.carrierId && !m.creature.dead && m.creature.hp > 0);
          const keyRoom = carrier?.roomId ?? state.plan.lock.key.room;
          if (!ignoredRooms.has(keyRoom) && livingMonsters(state).some((m) => m.roomId === keyRoom)) {
            const target = roomTarget(session, before, keyRoom);
            if (target) {
              await fightRoom(keyRoom, target);
              continue;
            }
            ignoredRooms.add(keyRoom);
          }
        }
      } else {
        const room = state.plan.lock.room;
        const inside = state.chests
          .filter((c) => !c.opened && !ignoredChests.has(c.id) && state.plan.roomIds[c.pos.y * state.plan.width + c.pos.x] === room)
          .sort((a, b) => cellDistance(before, a.pos) - cellDistance(before, b.pos))[0];
        if (inside) {
          await session.explore.approachChest(inside.id);
          if (!inside.opened && samePos(before, state.player.pos) && state.mode === 'explore') ignoredChests.add(inside.id);
          continue;
        }
      }
    }
    if (state.stairsOpen) {
      await session.explore.walkToCell(state.plan.exit);
      if (!session.finished && samePos(before, state.player.pos) && state.mode === 'explore') {
        // A chest left closed in a corridor can wall off the stairs: open the nearest unopened one and try again.
        const closed = state.chests
          .filter((c) => !c.opened)
          .sort((x, y) => cellDistance(before, x.pos) - cellDistance(before, y.pos))[0];
        if (closed && stairsRetries < 6) {
          stairsRetries++;
          await session.explore.approachChest(closed.id);
          continue;
        }
        return 'stuck';
      }
      continue;
    }
    // Chests first (nearest), then the nearest room with living monsters.
    // (A vault's chest waits for the door to open: walking at it through the wall would only get it ignored for good.)
    const chests = state.chests
      .filter((c) => !c.opened && !ignoredChests.has(c.id) && !(c.vault && gateShut(state)))
      .sort((a, b) => cellDistance(before, a.pos) - cellDistance(before, b.pos));
    const chest = chests[0];
    if (chest) {
      await session.explore.approachChest(chest.id);
      if (!chest.opened && samePos(before, state.player.pos) && state.mode === 'explore') ignoredChests.add(chest.id);
      continue;
    }
    // Noticed caches and bodies (a spotted trap on one is left alone).
    const cache = state.caches
      .filter((c) => searchable(c) && !ignoredChests.has(c.id) && !(c.trap && !c.trap.spent && c.trap.spotted))
      .sort((a, b) => cellDistance(before, a.pos) - cellDistance(before, b.pos))[0];
    if (cache) {
      await session.explore.approachCache(cache.id);
      if (!cache.searched && samePos(before, state.player.pos) && state.mode === 'explore') ignoredChests.add(cache.id);
      continue;
    }
    // Locked cages: only the ranger bot tries them (Animal Friendship, Befriend, or a prisoner's lock); every other bot leaves them alone.
    if (state.pc.build.classId === 'ranger') {
      const cage = state.objects
        .filter((o) => o.cage && !o.creature.dead && o.creature.hp > 0 && !ignoredChests.has(o.creature.id) && isSeen(state, o.creature.pos) && botCageStep(synced, o.cage, o.creature.object?.holds ?? []) !== null)
        .sort((a, b) => cellDistance(before, a.creature.pos) - cellDistance(before, b.creature.pos))[0];
      if (cage) {
        ignoredChests.add(cage.creature.id);
        await session.explore.approachCage(cage.creature.id);
        continue;
      }
    }
    const rooms = new Map<number, GridPos>();
    for (const m of livingMonsters(state)) {
      if (ignoredRooms.has(m.roomId) || rooms.has(m.roomId)) continue;
      const target = roomTarget(session, before, m.roomId);
      if (target) rooms.set(m.roomId, target);
      else ignoredRooms.add(m.roomId);
    }
    const nearest = [...rooms.entries()].sort(
      (a, b) => pathLen(session, before, a[1]) - pathLen(session, before, b[1]),
    )[0];
    if (!nearest) {
      // A monster standing in a corridor can make every room look unreachable for a moment: forget what was ruled
      // out and look again a few times before giving up.
      if (resets < 4 && (ignoredRooms.size > 0 || ignoredChests.size > 0)) {
        resets++;
        ignoredRooms.clear();
        ignoredChests.clear();
        await pause(30);
        continue;
      }
      return 'stuck';
    }
    const [roomId, target] = nearest;
    await fightRoom(roomId, target);
  }
  return 'cap';
}

/** A reachable cell in or beside a monster room: its centre, else a cell next to one of its monsters. */
function roomTarget(session: FloorSession, from: GridPos, roomId: number): GridPos | null {
  const s = session.state;
  const room = s.plan.rooms.find((r) => r.id === roomId);
  const cands: GridPos[] = room ? [room.center] : [];
  for (const m of livingMonsters(s)) {
    if (m.roomId !== roomId) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) cands.push({ x: m.creature.pos.x + dx, y: m.creature.pos.y + dy });
  }
  const blocked = blockedAt(s, { crossTraps: true });
  for (const c of cands) {
    if (!s.nav.inBounds(c) || !s.nav.isWalkable(c) || blocked(c)) continue;
    if (samePos(c, from) || s.nav.findPath(from, c, { blocked })) return c;
  }
  return null;
}

function pathLen(session: FloorSession, from: GridPos, to: GridPos): number {
  const s = session.state;
  const path = s.nav.findPath(from, to, { blocked: blockedAt(s, { crossTraps: true }) });
  return path ? path.length : Number.POSITIVE_INFINITY;
}

function canCastNow(state: FloorSession['state']): boolean {
  return state.mode === 'explore' && !state.finished;
}
