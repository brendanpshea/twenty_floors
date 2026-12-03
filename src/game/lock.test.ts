import { describe, expect, it } from 'vitest';
import { Rng, floorSeed } from '../core/rng';
import type { FloorPlan, GridPos, LockedRoom } from '../core/types';
import { KEY_ITEM_ID } from '../data/keys';
import { generateFloor } from '../gen';
import { CACHE_RULE, ITEM_GATING, LOCK_RULE, VAULT_RULE, athleticsBonus, chestLoot, getItem, rollForce, shopStock, syncFromCreature, vaultLoot } from '../rules';
import { runBot } from './autoplay';
import { FloorSession } from './floorSession';
import type { SessionCtx } from './floorState';
import { KEY_CHEST_ID, LOCKED_LINE, carrierShown, hasKey, restedAtDoor, settleKey, withoutKey } from './lock';
import { quickCharacter } from './quickBuild';
import { parseResume } from './resume';
import { runThemes } from './runPlan';
import { makeHarness, type FakeUiScript } from './testing/fakes';

const DEPTH = 5;

/** The session's context (the controllers' view of it). */
const ctxOf = (s: FloorSession): SessionCtx => (s as unknown as { ctx: SessionCtx }).ctx;

/** A run seed (and depth) whose floor has a lock of the kind `pred` picks. */
function find(pred: (l: LockedRoom) => boolean, depths: number[] = [DEPTH, 4, 6, 7, 8, 9, 10, 12]): { seed: number; depth: number } {
  for (const depth of depths) {
    for (let seed = 1; seed < 400; seed++) {
      const p = generateFloor({ seed: floorSeed(seed, depth), depth, theme: runThemes(seed)[depth - 1] ?? 'lair' });
      if (p.lock && pred(p.lock)) return { seed, depth };
    }
  }
  throw new Error('no such floor');
}

const vaultGuard = (l: LockedRoom): boolean => l.kind === 'vault' && l.key.in === 'guard';
const vaultCarrier = (l: LockedRoom): boolean => l.kind === 'vault' && l.key.in === 'carrier';
const bossGuard = (l: LockedRoom): boolean => l.kind === 'boss' && l.key.in === 'guard';
const bossCarrier = (l: LockedRoom): boolean => l.kind === 'boss' && l.key.in === 'carrier';

async function floor(opts: { where?: (l: LockedRoom) => boolean; script?: FakeUiScript; str?: number; autoplay?: boolean; peace?: boolean; reveal?: boolean; level?: number } = {}) {
  const { seed, depth } = find(opts.where ?? ((l) => l.kind === 'vault'));
  const h = makeHarness({ reveal: opts.reveal ?? true, peace: opts.peace ?? true, depth, seed, ...(opts.autoplay ? { autoplay: true } : {}) }, opts.script ?? {});
  const pc = quickCharacter(opts.level ?? 5);
  if (opts.str !== undefined) pc.build.baseAbilities.str = opts.str;
  const run = { slot: 1 as const, runSeed: seed, depth, pc, shortRestsLeft: 1 };
  const s = new FloorSession(h.deps, run, 1);
  await s.enter();
  s.state.traps.length = 0;
  const plan = s.state.plan as FloorPlan & { lock: NonNullable<FloorPlan['lock']> };
  return { h, s, st: s.state, plan, run, seed, depth };
}
type Fl = Awaited<ReturnType<typeof floor>>;

/** The free walkable cell beside the shut door the hero can reach (outside the room). */
function outsideDoor(f: Fl): GridPos {
  const w = f.plan.width;
  for (const g of f.plan.lock.gate) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const c = { x: g.x + dx, y: g.y + dy };
        if ((dx || dy) && f.st.nav.isWalkable(c) && f.plan.roomIds[c.y * w + c.x] !== f.plan.lock.room && f.st.nav.findPath(f.st.player.pos, c)) return c;
      }
    }
  }
  throw new Error('no cell beside the door');
}

function stand(f: Fl, at: GridPos): void {
  f.st.player.pos = { ...at };
  f.h.renderer.placeEntity('player', at);
}

function giveKey(f: Fl): void {
  const next = syncFromCreature(f.st.pc, f.st.player);
  next.inventory.push({ itemId: KEY_ITEM_ID, quantity: 1 });
  f.st.pc = next;
}

const inRoom = (f: Fl): GridPos => f.plan.rooms.find((r) => r.id === f.plan.lock.room)?.center as GridPos;

/** Fell a monster without a fight (a trap, a spell from afar...). */
function fell(f: Fl, id: string): void {
  const m = f.st.monsters.find((x) => x.creature.id === id);
  if (!m) throw new Error(`no monster ${id}`);
  m.creature.hp = 0;
  m.creature.dead = true;
}
const roomFoes = (f: Fl, room: number): string[] => f.st.monsters.filter((m) => m.roomId === room && !m.creature.dead).map((m) => m.creature.id);

describe('the locked door in play', () => {
  it('blocks walking and sight until it is opened, and shows on the renderer', async () => {
    const f = await floor();
    expect(f.st.lock?.opened).toBe(false);
    expect(f.h.renderer.gate).not.toBeNull();
    expect(f.st.nav.findPath(f.plan.entrance, inRoom(f))).toBeNull();
    expect(f.st.nav.hasLineOfSight(outsideDoor(f), inRoom(f))).toBe(false);
    // The room's own cells stay unseen (the plan is untouched; the door is a nav and fog matter).
    expect(f.plan.kinds[f.plan.lock.gate[0]!.y * f.plan.width + f.plan.lock.gate[0]!.x]).not.toBe(2);
  });

  it('with the key: interact opens it, "The lock turns.", the key is used up', async () => {
    const f = await floor();
    giveKey(f);
    expect(hasKey(f.st.pc)).toBe(true);
    stand(f, outsideDoor(f));
    await f.s.explore.interact();
    expect(f.st.lock?.opened).toBe(true);
    expect(f.st.log.some((l) => l === 'The lock turns.')).toBe(true);
    expect(hasKey(f.st.pc)).toBe(false);
    expect(f.h.renderer.gate).toBeNull();
    expect(f.st.nav.findPath(f.st.player.pos, inRoom(f))).not.toBeNull();
    expect(f.h.ui.confirms.length).toBe(0);
  });

  it('without the key: says so, and a refused force changes nothing', async () => {
    const f = await floor({ script: { confirm: [{ ok: false, remember: false }] } });
    stand(f, outsideDoor(f));
    await f.s.explore.interact();
    expect(f.st.lock?.opened).toBe(false);
    expect(f.st.log.some((l) => l.startsWith(LOCKED_LINE))).toBe(true);
    expect(f.h.ui.confirms.length).toBe(1);
  });

  it('hovering the door says it is locked and needs the key; where it is earned only once the hero has seen the place', async () => {
    const f = await floor({ reveal: false });
    const gate = f.plan.lock.gate[0] as GridPos;
    // Nothing seen yet: the door itself is unseen, so there is nothing to hover.
    f.st.seen.fill(0);
    f.s.explore.hover({ cell: gate, entityId: null });
    expect(f.st.prompt).toBeUndefined();
    // The door seen, the key's place not: the short line only.
    f.st.seen[gate.y * f.plan.width + gate.x] = 1;
    f.s.explore.hover({ cell: { ...gate, x: gate.x + 1 }, entityId: null });
    f.s.explore.hover({ cell: gate, entityId: null });
    expect(f.st.prompt).toBe(LOCKED_LINE);
    // The key's room seen: where to earn it, in plain words.
    const src = f.plan.lock.key;
    for (let i = 0; i < f.plan.roomIds.length; i++) if (f.plan.roomIds[i] === src.room) f.st.seen[i] = 1;
    f.s.explore.hover({ cell: { ...gate, x: gate.x + 1 }, entityId: null });
    f.s.explore.hover({ cell: gate, entityId: null });
    expect(f.st.prompt).toBe(`${LOCKED_LINE} ${src.in === 'guard' ? 'A guard room holds it.' : 'One of the foes carries it.'}`);
  });

  it('forcing: one Strength (Athletics) check against the floor DC, one try per rest', async () => {
    const f = await floor({ str: 1, script: { confirm: [{ ok: true, remember: false }, { ok: true, remember: false }] } });
    const dc = f.plan.lock.forceDc;
    expect(dc).toBe(LOCK_RULE.forceDc(f.depth));
    // Pick a tries counter whose roll fails for this weak hero (a natural 20 would still open it).
    const pc = syncFromCreature(f.st.pc, f.st.player);
    let k = 0;
    while (rollForce(pc, dc, f.st.floorRng.fork(`force:${k}`)).success) k++;
    f.st.lock!.forceTries = k;
    stand(f, outsideDoor(f));
    await f.s.explore.interact();
    expect(f.st.lock?.opened).toBe(false);
    expect(f.st.lock?.forceSpent).toBe(true);
    expect(f.st.log.some((l) => /The lock holds \(Athletics \d+ vs DC \d+\)/.test(l))).toBe(true);
    // No second try until a rest: the door does not even ask.
    await f.s.explore.interact();
    expect(f.h.ui.confirms.length).toBe(1);
    expect(f.st.lock?.opened).toBe(false);
    restedAtDoor(f.st);
    // A strong hero: the same roll with a big bonus opens it (a natural 1 never does, so look for one that can).
    f.st.pc.build.baseAbilities.str = 30;
    const strong = syncFromCreature(f.st.pc, f.st.player);
    expect(athleticsBonus(strong)).toBeGreaterThanOrEqual(10);
    let j = f.st.lock!.forceTries;
    while (!rollForce(strong, dc, f.st.floorRng.fork(`force:${j}`)).success) j++;
    f.st.lock!.forceTries = j;
    await f.s.explore.interact();
    expect(f.st.lock?.opened).toBe(true);
    expect(f.st.log.some((l) => /You force the lock \(Athletics/.test(l))).toBe(true);
  });

  it('forcing never soft-locks: a weak hero failing again and again is let through by the worn lock', async () => {
    const f = await floor({ where: bossGuard, str: 1, script: { confirm: Array.from({ length: 12 }, () => ({ ok: true, remember: false })) } });
    stand(f, outsideDoor(f));
    // Roll rigged to fail for the first tries; one try per rest, so rest between them.
    const pc = syncFromCreature(f.st.pc, f.st.player);
    let tries = 0;
    while (!f.st.lock?.opened && tries < 12) {
      let k = f.st.lock!.forceTries;
      if (f.st.lock!.forceTries < LOCK_RULE.wearDownTries) while (rollForce(pc, f.plan.lock.forceDc, f.st.floorRng.fork(`force:${k}`)).success) k++;
      f.st.lock!.forceTries = k;
      await f.s.explore.interact();
      restedAtDoor(f.st);
      tries++;
    }
    expect(f.st.lock?.opened).toBe(true);
    expect(tries).toBeLessThanOrEqual(LOCK_RULE.wearDownTries + 1);
    expect(f.st.log.some((l) => /worn lock gives way/.test(l))).toBe(true);
  });

  it('the key does not leave the floor', async () => {
    const f = await floor();
    giveKey(f);
    expect(hasKey(withoutKey(f.st.pc))).toBe(false);
    expect(hasKey(f.st.pc)).toBe(true);
    expect(getItem(KEY_ITEM_ID)?.icon).toBe('key');
  });
});

describe('the key is earned in plain sight', () => {
  it('no cache and no body holds it: caches are ordinary loot', async () => {
    const f = await floor();
    expect(f.st.caches.some((c) => 'holdsKey' in c)).toBe(false);
    for (const c of f.plan.caches ?? []) expect('holds' in c).toBe(false);
  });

  it('a guard room: when its last foe falls (even without a fight) a small key chest appears, opening it gives the key', async () => {
    const f = await floor({ where: vaultGuard });
    const src = f.plan.lock.key as Extract<LockedRoom['key'], { in: 'guard' }>;
    expect(src.in).toBe('guard');
    expect(f.st.chests.some((c) => c.key)).toBe(false);
    const foes = roomFoes(f, src.room);
    expect(foes.length).toBeGreaterThan(0);
    // All but one down: nothing yet.
    for (const id of foes.slice(1)) fell(f, id);
    settleKey(ctxOf(f.s));
    expect(f.st.chests.some((c) => c.key)).toBe(false);
    // The last one (no fight was fought: this is the skipped / stealth-avoided room): the chest appears once a step is taken.
    fell(f, foes[0] as string);
    await f.s.explore.walkToCell(outsideDoor(f));
    const chest = f.st.chests.find((c) => c.key);
    expect(chest, 'the key chest').toBeDefined();
    expect(chest?.id).toBe(KEY_CHEST_ID);
    expect(f.h.renderer.models.get(KEY_CHEST_ID)).toBe('chest_key');
    expect(f.h.renderer.anims.some((a) => a.id === KEY_CHEST_ID && a.anim === 'cast')).toBe(true);
    expect(f.plan.roomIds[(chest as { pos: GridPos }).pos.y * f.plan.width + (chest as { pos: GridPos }).pos.x]).toBe(src.room);
    expect(hasKey(f.st.pc)).toBe(false);
    // It is a chest: tapping it walks over and opens it. No loot but the key; the key chest is not an ordinary chest.
    const gold = f.st.pc.gold;
    await f.s.explore.approachChest(KEY_CHEST_ID);
    expect(chest?.opened).toBe(true);
    expect(hasKey(f.st.pc)).toBe(true);
    expect(f.st.pc.gold).toBe(gold);
    expect(f.st.lock?.keyGiven).toBe(true);
    expect(f.h.ui.loots.at(-1)).toMatchObject({ source: 'key', gold: 0, items: [{ itemId: KEY_ITEM_ID, quantity: 1 }] });
    expect(f.st.log).toContain('You found the key.');
    expect(f.h.audio.plays).toContain('levelUp');
    // The hero holds the key up for a moment, then it is put away.
    expect(f.h.renderer.keyEvents).toContain('player:on');
    await Promise.resolve();
    await Promise.resolve();
    expect(f.h.renderer.keyEvents.at(-1)).toBe('player:off');
    // And the key opens the door.
    stand(f, outsideDoor(f));
    await f.s.explore.interact();
    expect(f.st.lock?.opened).toBe(true);
  });

  it('a guard room fought for real: the chest appears when the fight is won', async () => {
    const f = await floor({ where: vaultGuard, autoplay: true, peace: false, level: 12 });
    const src = f.plan.lock.key;
    const foes = f.st.monsters.filter((m) => m.roomId === src.room);
    expect(foes.length).toBeGreaterThan(0);
    for (const m of f.st.monsters) if (m.roomId !== src.room) {
      m.creature.dead = true;
      m.creature.hp = 0;
    }
    expect(f.st.chests.some((c) => c.key)).toBe(false);
    await f.s.combat.begin(foes);
    for (let i = 0; i < 400 && f.st.mode === 'combat'; i++) {
      if (f.s.combat.playerTurn) await f.s.combat.autoAct();
      else await Promise.resolve();
    }
    expect(f.st.mode).toBe('explore');
    expect(f.st.chests.some((c) => c.key && !c.opened)).toBe(true);
  });

  it('a key-carrier: the strongest foe of its room wears the key (glint, badge); the others do not; it drops when it falls', async () => {
    const f = await floor({ where: vaultCarrier });
    const src = f.plan.lock.key;
    const id = f.st.lock?.carrierId as string;
    expect(id).toBeTruthy();
    const mon = f.st.monsters.find((m) => m.creature.id === id);
    expect(mon?.roomId).toBe(src.room);
    expect(mon?.boss).toBe(false);
    const xp = (m: Fl['st']['monsters'][number]): number => m.def?.xp ?? m.creature.maxHp;
    for (const m of f.st.monsters.filter((x) => x.roomId === src.room)) expect(xp(m)).toBeLessThanOrEqual(xp(mon as Fl['st']['monsters'][number]));
    expect(f.h.renderer.keyed.has(id)).toBe(true);
    expect(carrierShown(f.st, id)).toBe(true);
    expect(f.st.monsters.filter((m) => f.h.renderer.keyed.has(m.creature.id)).length).toBe(1);
    // A foe that is not the carrier falls: no key.
    const other = f.st.monsters.find((m) => m.creature.id !== id && !m.boss);
    if (other) {
      fell(f, other.creature.id);
      settleKey(ctxOf(f.s));
      expect(hasKey(f.st.pc)).toBe(false);
    }
    fell(f, id);
    settleKey(ctxOf(f.s));
    expect(hasKey(f.st.pc)).toBe(true);
    expect(f.st.lock?.keyGiven).toBe(true);
    expect(f.h.renderer.keyed.has(id)).toBe(false);
    expect(carrierShown(f.st, id)).toBe(false);
    expect(f.st.log.some((l) => /drops the key/.test(l))).toBe(true);
    expect(f.h.ui.loots.at(-1)?.source).toBe('key');
    // Only once.
    const loots = f.h.ui.loots.length;
    settleKey(ctxOf(f.s));
    expect(f.h.ui.loots.length).toBe(loots);
  });

  it('the carrier is picked the same way every time', async () => {
    const a = await floor({ where: bossCarrier });
    const b = await floor({ where: bossCarrier });
    expect(a.st.lock?.carrierId).toBe(b.st.lock?.carrierId);
    expect(a.st.lock?.carrierId).toBeTruthy();
  });

  it('a key-carrier shows its badge on the target card and in the fight order, and the key slot in the HUD', async () => {
    const f = await floor({ where: vaultCarrier, autoplay: true });
    const id = f.st.lock?.carrierId as string;
    f.s.explore.hover({ cell: f.st.monsters.find((m) => m.creature.id === id)?.creature.pos as GridPos, entityId: id });
    expect(f.h.ui.hud?.target?.key).toBe(true);
    const mates = f.st.monsters.filter((m) => m.roomId === f.plan.lock.key.room);
    await f.s.combat.begin(mates);
    const entry = f.h.ui.hud?.combat?.initiative.find((e) => e.id === id);
    expect(entry?.key).toBe(true);
    expect(f.h.ui.hud?.combat?.initiative.filter((e) => e.key).length).toBe(1);
    expect(f.h.ui.hud?.key).toEqual({ held: false });
  });
});

describe('the key slot', () => {
  it('is empty while the lock is shut, filled with the key, and gone once the door is open; absent on a floor with no lock', async () => {
    const f = await floor();
    f.s.pushHud();
    expect(f.h.ui.hud?.key).toEqual({ held: false });
    giveKey(f);
    f.s.pushHud();
    expect(f.h.ui.hud?.key).toEqual({ held: true });
    stand(f, outsideDoor(f));
    await f.s.explore.interact();
    f.s.pushHud();
    expect(f.h.ui.hud?.key).toBeUndefined();

    const h = makeHarness({ reveal: true, peace: true, depth: 1, seed: 3 });
    const s = new FloorSession(h.deps, { slot: 1, runSeed: 3, depth: 1, pc: quickCharacter(1), shortRestsLeft: 1 }, 1);
    await s.enter();
    expect(s.state.lock).toBeNull();
    s.pushHud();
    expect(h.ui.hud?.key).toBeUndefined();
  });
});
describe('the vault chest', () => {
  it('stands inside, is not an ordinary chest, and pays the vault loot', async () => {
    const f = await floor();
    const vault = f.st.chests.find((c) => c.vault) as NonNullable<Fl['st']['chests'][number]>;
    expect(vault).toBeDefined();
    expect(f.plan.roomIds[vault.pos.y * f.plan.width + vault.pos.x]).toBe(f.plan.lock.room);
    giveKey(f);
    stand(f, outsideDoor(f));
    await f.s.explore.interact();
    expect(f.st.lock?.opened).toBe(true);
    const gold0 = f.st.pc.gold;
    const expected = vaultLoot(f.depth, f.st.floorRng.fork(`chest:${vault.id}`), {});
    // The hero walks to the chest and opens it (no lock puzzle: the door was the lock).
    await f.s.explore.approachChest(vault.id);
    expect(vault.opened).toBe(true);
    expect(f.h.ui.loots.at(-1)?.source).toBe('vault');
    expect(f.st.pc.gold).toBeGreaterThan(gold0);
    // Same gold as the rules say (the fit weights only change which item).
    expect(f.h.ui.loots.at(-1)?.gold).toBe(expected.gold);
  });

  it('prefers gear and wonders the shop does not sell, from the first magic floor', () => {
    let magic = 0;
    let shop = 0;
    const N = 400;
    for (let depth = 4; depth <= 19; depth += 5) {
      const stock = new Set(shopStock(depth).map((i) => i.id));
      for (let i = 0; i < N; i++) {
        const loot = vaultLoot(depth, new Rng(i + 1));
        for (const it of loot.items) {
          const def = getItem(it.itemId);
          if (def && def.kind !== 'consumable') {
            magic++;
            if (stock.has(it.itemId)) shop++;
          }
        }
      }
    }
    expect(magic).toBeGreaterThan((N * 4 * VAULT_RULE.magicChance) * 0.85);
    expect(shop / magic).toBeLessThan(0.03);
    // Floors before the first magic floor: gold and consumables only.
    for (let i = 0; i < 50; i++) for (const it of vaultLoot(ITEM_GATING.chestMagicMinDepth - 1, new Rng(i)).items) expect(getItem(it.itemId)?.kind).toBe('consumable');
  });

  it('the floor still pays what it did: chests, caches and the vault together', () => {
    for (const depth of [2, 5, 9, 14, 19]) {
      let before = 0;
      let after = 0;
      const N = 400;
      const chests = 3;
      for (let i = 0; i < N; i++) {
        for (let k = 0; k < chests; k++) before += chestLoot(depth, new Rng(i * 10 + k + 1), { chestsOnFloor: chests }).gold;
        before += chestLoot(depth, new Rng(i * 10 + 9), { boss: true, chestsOnFloor: chests }).gold;
        const extra = { cacheShare: CACHE_RULE.goldShare + VAULT_RULE.goldShare };
        for (let k = 0; k < chests; k++) after += chestLoot(depth, new Rng(i * 10 + k + 1), { chestsOnFloor: chests, ...extra }).gold;
        after += chestLoot(depth, new Rng(i * 10 + 9), { boss: true, chestsOnFloor: chests, ...extra }).gold;
        after += vaultLoot(depth, new Rng(i * 3 + 1)).gold;
        // Caches and bodies pay CACHE_RULE.goldShare of the same pool as before: see search.test.ts.
        after += before * 0;
      }
      // Caches and bodies pay CACHE_RULE.goldShare of the pool as before (search.test.ts); chests + vault pay the rest.
      expect(after / before).toBeGreaterThan(1 - CACHE_RULE.goldShare - 0.04);
      expect(after / before).toBeLessThan(1 - CACHE_RULE.goldShare + 0.04);
    }
  });
});

describe('the boss door in play', () => {
  it('shuts the boss and the stairs behind the door; the key earns the way; the stairs stay sealed until the boss falls', async () => {
    const f = await floor({ where: bossGuard });
    const lock = f.plan.lock;
    expect(lock.kind).toBe('boss');
    expect(f.st.chests.some((c) => c.vault)).toBe(false);
    const boss = f.st.monsters.find((m) => m.boss) as Fl['st']['monsters'][number];
    expect(boss.roomId).toBe(lock.room);
    // Shut: no way to the stairs or the boss; everything outside (the rest sites, the key's room) is still reachable.
    expect(f.st.nav.findPath(f.plan.entrance, f.plan.exit)).toBeNull();
    expect(f.st.nav.findPath(f.plan.entrance, boss.creature.pos)).toBeNull();
    for (const r of f.plan.restSpots) expect(f.st.nav.findPath(f.plan.entrance, r)).not.toBeNull();
    const keyRoom = f.plan.rooms.find((r) => r.id === lock.key.room) as FloorPlan['rooms'][number];
    expect(f.st.nav.findPath(f.plan.entrance, keyRoom.center)).not.toBeNull();
    expect(f.st.stairsOpen).toBe(false);
    // Earn the key (the guard room's foes fall), open the door: the stairs are now reachable, but still sealed until the boss is dead.
    for (const id of roomFoes(f, lock.key.room)) fell(f, id);
    await f.s.explore.walkToCell(outsideDoor(f));
    await f.s.explore.approachChest(KEY_CHEST_ID);
    expect(hasKey(f.st.pc)).toBe(true);
    stand(f, outsideDoor(f));
    await f.s.explore.interact();
    expect(f.st.lock?.opened).toBe(true);
    expect(f.st.nav.findPath(f.st.player.pos, f.plan.exit)).not.toBeNull();
    expect(f.st.stairsOpen).toBe(false);
  });

  it('a key-carrier opens a boss door floor the same way', async () => {
    const f = await floor({ where: bossCarrier });
    fell(f, f.st.lock?.carrierId as string);
    settleKey(ctxOf(f.s));
    expect(hasKey(f.st.pc)).toBe(true);
    stand(f, outsideDoor(f));
    await f.s.explore.interact();
    expect(f.st.lock?.opened).toBe(true);
  });

  it('the boss room pays no vault share: the other chests keep the whole floor gold', async () => {
    const f = await floor({ where: bossGuard });
    expect(f.plan.lock.chest).toBeUndefined();
    expect(f.st.chests.filter((c) => c.vault || c.key).length).toBe(0);
  });
});

describe('persistence', () => {
  async function resumed(f: Fl, plant?: (s: FloorSession) => void): Promise<Fl> {
    const snap = parseResume(JSON.stringify(f.s.snapshot())) as NonNullable<ReturnType<FloorSession['snapshot']>>;
    const h = makeHarness({ reveal: true, peace: true, depth: f.depth, seed: f.seed });
    const s = new FloorSession(h.deps, { slot: 1, runSeed: f.seed, depth: f.depth, pc: quickCharacter(5), shortRestsLeft: 1 }, 1, snap);
    await s.enter();
    plant?.(s);
    return { ...f, h, s, st: s.state } as Fl;
  }

  it('the opened door, the opened vault and the key in the pack survive a resume', async () => {
    const f = await floor();
    giveKey(f);
    // First a snapshot with the key held and the door shut.
    const r1 = await resumed(f);
    expect(r1.st.lock?.opened).toBe(false);
    expect(hasKey(r1.st.pc)).toBe(true);
    expect(r1.h.renderer.gate).not.toBeNull();
    expect(r1.st.nav.findPath(f.plan.entrance, inRoom(f))).toBeNull();

    // Then open the door, empty the vault, and resume again.
    stand(f, outsideDoor(f));
    await f.s.explore.interact();
    const vault = f.st.chests.find((c) => c.vault) as NonNullable<Fl['st']['chests'][number]>;
    await f.s.explore.approachChest(vault.id);
    expect(vault.opened).toBe(true);
    const r2 = await resumed(f);
    expect(r2.st.lock?.opened).toBe(true);
    expect(hasKey(r2.st.pc)).toBe(false);
    expect(r2.h.renderer.gate).toBeNull();
    expect(r2.st.chests.find((c) => c.vault)?.opened).toBe(true);
    expect(r2.st.nav.findPath(f.plan.entrance, inRoom(f))).not.toBeNull();
  });

  it('a guard room chest that has appeared, and then been opened, stays so; the key is not given twice', async () => {
    const f = await floor({ where: vaultGuard });
    const src = f.plan.lock.key;
    for (const id of roomFoes(f, src.room)) fell(f, id);
    settleKey(ctxOf(f.s));
    const chest = f.st.chests.find((c) => c.key) as NonNullable<Fl['st']['chests'][number]>;
    expect(chest).toBeDefined();
    // Appeared, not opened.
    const r1 = await resumed(f);
    const c1 = r1.st.chests.find((c) => c.key);
    expect(c1?.opened).toBe(false);
    expect(c1?.pos).toEqual(chest.pos);
    expect(r1.h.renderer.models.get(KEY_CHEST_ID)).toBe('chest_key');
    expect(r1.st.lock?.keyGiven).toBe(false);
    // Opened: the key is in the pack, the chest stays open, no second chest or key.
    await f.s.explore.approachChest(KEY_CHEST_ID);
    expect(hasKey(f.st.pc)).toBe(true);
    const r2 = await resumed(f);
    expect(r2.st.chests.filter((c) => c.key).length).toBe(1);
    expect(r2.st.chests.find((c) => c.key)?.opened).toBe(true);
    expect(r2.st.lock?.keyGiven).toBe(true);
    expect(hasKey(r2.st.pc)).toBe(true);
    expect(r2.st.pc.inventory.filter((i) => i.itemId === KEY_ITEM_ID).reduce((n, i) => n + i.quantity, 0)).toBe(1);
    // The key used, the door open: nothing comes back.
    stand(f, outsideDoor(f));
    await f.s.explore.interact();
    const r3 = await resumed(f);
    expect(r3.st.lock?.opened).toBe(true);
    expect(hasKey(r3.st.pc)).toBe(false);
  });

  it('a guard room cleared before the snapshot shows its chest when the floor is resumed (no fanfare)', async () => {
    const f = await floor({ where: bossGuard });
    for (const id of roomFoes(f, f.plan.lock.key.room)) fell(f, id);
    // No settle ran (as if the room was cleared by a trap just before the save).
    expect(f.st.chests.some((c) => c.key)).toBe(false);
    const r = await resumed(f);
    expect(r.st.chests.some((c) => c.key && !c.opened)).toBe(true);
  });

  it('a fallen key-carrier stays fallen, the key stays in the pack, and it is not dropped again', async () => {
    const f = await floor({ where: vaultCarrier });
    const id = f.st.lock?.carrierId as string;
    const r0 = await resumed(f);
    // Alive: its glint comes back.
    expect(r0.h.renderer.keyed.has(id)).toBe(true);
    fell(f, id);
    settleKey(ctxOf(f.s));
    expect(hasKey(f.st.pc)).toBe(true);
    const r1 = await resumed(f);
    expect(r1.st.lock?.keyGiven).toBe(true);
    expect(hasKey(r1.st.pc)).toBe(true);
    expect(r1.h.renderer.keyed.has(id)).toBe(false);
    expect(r1.st.pc.inventory.filter((i) => i.itemId === KEY_ITEM_ID).reduce((n, i) => n + i.quantity, 0)).toBe(1);
    // Used: gone for good.
    stand(f, outsideDoor(f));
    await f.s.explore.interact();
    const r2 = await resumed(f);
    expect(r2.st.lock?.opened).toBe(true);
    expect(hasKey(r2.st.pc)).toBe(false);
    settleKey(ctxOf(r2.s));
    expect(hasKey(r2.st.pc)).toBe(false);
  });

  it('a failed force stays spent after a resume', async () => {
    const f = await floor({ str: 1, script: { confirm: [{ ok: true, remember: false }] } });
    const pc = syncFromCreature(f.st.pc, f.st.player);
    let k = 0;
    while (rollForce(pc, f.plan.lock.forceDc, f.st.floorRng.fork(`force:${k}`)).success) k++;
    f.st.lock!.forceTries = k;
    stand(f, outsideDoor(f));
    await f.s.explore.interact();
    expect(f.st.lock?.forceSpent).toBe(true);
    const r = await resumed(f);
    expect(r.st.lock?.forceSpent).toBe(true);
    expect(r.st.lock?.forceTries).toBe(k + 1);
  });
});

describe('the bot', () => {
  it('earns the key, opens the vault and empties its chests', async () => {
    for (const where of [vaultGuard, vaultCarrier]) {
      const f = await floor({ where, autoplay: true, peace: false, level: 12 });
      const r = await runBot(f.s, { maxSteps: 2500 });
      expect(r, `${f.seed}@${f.depth}`).toBe('finished');
      if (!f.st.lock?.opened) throw new Error(`${f.seed}@${f.depth} ${JSON.stringify(f.h.ui.deaths)} ${JSON.stringify(f.plan.lock.key)} mode ${f.st.mode} log ${f.st.log.slice(-8).join(' | ')}`);
      expect(f.st.lock?.opened).toBe(true);
      expect(f.st.chests.find((c) => c.vault)?.opened).toBe(true);
      expect(hasKey(f.st.pc)).toBe(false);
    }
  }, 120000);

  it('clears boss door floors: the key first (guard room or carrier), then the door, the boss and the stairs', async () => {
    for (const where of [bossGuard, bossCarrier]) {
      const f = await floor({ where, autoplay: true, peace: false, level: 12 });
      const r = await runBot(f.s, { maxSteps: 2500 });
      expect(r, `${f.seed}@${f.depth}`).toBe('finished');
      expect(f.st.lock?.opened).toBe(true);
      expect(f.st.lock?.keyGiven || f.st.escape?.escaped === true, "key earned, or the key-holder fled and opened the door").toBe(true);
      expect(f.st.monsters.filter((m) => m.boss).every((m) => m.creature.dead)).toBe(true);
    }
  }, 120000);
});

describe('no soft-lock', () => {
  it('on many seeds a boss door floor can always be finished: the key is earned with the door shut, then the door, the boss room and the stairs', async () => {
    const SEEDS = 60;
    let checked = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      for (const depth of [3, 6, 9, 12, 15, 18]) {
        const p = generateFloor({ seed: floorSeed(seed, depth), depth, theme: runThemes(seed)[depth - 1] ?? 'lair' });
        if (p.lock?.kind !== 'boss') continue;
        checked++;
        const h = makeHarness({ reveal: true, peace: true, depth, seed });
        const s = new FloorSession(h.deps, { slot: 1, runSeed: seed, depth, pc: quickCharacter(5), shortRestsLeft: 1 }, 1);
        await s.enter();
        const st = s.state;
        st.traps.length = 0;
        const lock = st.plan.lock as LockedRoom;
        // Shut: the key's room is reachable and the stairs are not.
        const room = st.plan.rooms.find((r) => r.id === lock.key.room) as FloorPlan['rooms'][number];
        expect(st.nav.findPath(st.plan.entrance, room.center), `${seed}@${depth} key room`).not.toBeNull();
        expect(st.nav.findPath(st.plan.entrance, st.plan.exit)).toBeNull();
        // The foes on the way are beaten (living ones stand in the corridors); the key source then gives the key.
        for (const m of st.monsters) if (!m.boss) {
          m.creature.dead = true;
          m.creature.hp = 0;
        }
        if (lock.key.in === 'carrier') expect(st.lock?.carrierId, `${seed}@${depth} carrier`).toBeTruthy();
        settleKey((s as unknown as { ctx: SessionCtx }).ctx);
        if (lock.key.in === 'guard') {
          const chest = st.chests.find((c) => c.key);
          expect(chest, `${seed}@${depth} key chest`).toBeDefined();
          // Reachable: a free cell beside it can be walked to.
          expect(st.nav.findPath(st.plan.entrance, (chest as { pos: GridPos }).pos), `${seed}@${depth} chest path`).not.toBeNull();
          await s.explore.approachChest(KEY_CHEST_ID);
        }
        expect(st.lock?.keyGiven, `${seed}@${depth} ${JSON.stringify(lock.key)} carrier ${st.lock?.carrierId} chest ${JSON.stringify(st.chests.filter((c) => c.key))} hero ${JSON.stringify(st.player.pos)} prompt ${st.prompt} mode ${st.mode} log ${st.log.slice(-4).join(' | ')}`).toBe(true);
        expect(hasKey(st.pc)).toBe(true);
        // The door opens with it; then the stairs are reachable.
        const gate = lock.gate[0] as GridPos;
        const w = st.plan.width;
        let beside: GridPos | null = null;
        for (let dy = -1; dy <= 1 && !beside; dy++) for (let dx = -1; dx <= 1 && !beside; dx++) {
          const c = { x: gate.x + dx, y: gate.y + dy };
          if ((dx || dy) && st.nav.isWalkable(c) && st.plan.roomIds[c.y * w + c.x] !== lock.room && st.nav.findPath(st.plan.entrance, c)) beside = c;
        }
        expect(beside, `${seed}@${depth} cell beside the door`).not.toBeNull();
        st.player.pos = { ...(beside as GridPos) };
        h.renderer.placeEntity('player', beside as GridPos);
        await s.explore.useDoor();
        expect(st.lock?.opened, `${seed}@${depth} door`).toBe(true);
        expect(st.nav.findPath(st.player.pos, st.plan.exit), `${seed}@${depth} stairs`).not.toBeNull();
      }
    }
    expect(checked).toBeGreaterThan(30);
  }, 180000);
});
