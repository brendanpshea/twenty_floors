import { describe, expect, it } from 'vitest';
import { Rng, floorSeed } from '../core/rng';
import type { FloorPlan, GridPos } from '../core/types';
import { KEY_ITEM_ID } from '../data/keys';
import { generateFloor } from '../gen';
import { CACHE_RULE, ITEM_GATING, LOCK_RULE, VAULT_RULE, athleticsBonus, chestLoot, getItem, rollForce, shopStock, syncFromCreature, vaultLoot } from '../rules';
import { runBot } from './autoplay';
import { FloorSession } from './floorSession';
import { hasKey, restedAtDoor, withoutKey } from './lock';
import { quickCharacter } from './quickBuild';
import { parseResume } from './resume';
import { runThemes } from './runPlan';
import { makeBody } from './search';
import { makeHarness, type FakeUiScript } from './testing/fakes';

const DEPTH = 5;

/** A run seed whose floor `depth` has a locked room with the key where `where` says. */
function seedWith(where: 'cache' | 'boss', depth = DEPTH): number {
  for (let seed = 1; seed < 400; seed++) {
    const p = generateFloor({ seed: floorSeed(seed, depth), depth, theme: runThemes(seed)[depth - 1] ?? 'lair' });
    if (p.lock?.key.in === where) return seed;
  }
  throw new Error('no such floor');
}

async function floor(opts: { seed?: number; depth?: number; script?: FakeUiScript; str?: number; autoplay?: boolean; peace?: boolean } = {}) {
  const depth = opts.depth ?? DEPTH;
  const seed = opts.seed ?? seedWith('cache', depth);
  const h = makeHarness({ reveal: true, peace: opts.peace ?? true, depth, seed, ...(opts.autoplay ? { autoplay: true } : {}) }, opts.script ?? {});
  const pc = quickCharacter(5);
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
    expect(f.st.log.some((l) => /Locked\. A key must be somewhere on this floor\./.test(l))).toBe(true);
    expect(f.h.ui.confirms.length).toBe(1);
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

  it('the key is never missed by a search, even on a failed roll, and is shown in the loot pop-up', async () => {
    const f = await floor();
    const key = f.st.caches.find((c) => c.holdsKey) as NonNullable<Fl['st']['caches'][number]>;
    expect(key).toBeDefined();
    expect(f.plan.caches?.[f.plan.lock.key.in === 'cache' ? f.plan.lock.key.cache : -1]?.holds).toBe('key');
    key.noticed = true;
    key.dc = 40; // an impossible check
    const c = { x: key.pos.x, y: key.pos.y };
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]] as const) {
      if (f.st.nav.isWalkable({ x: c.x + dx, y: c.y + dy })) {
        stand(f, { x: c.x + dx, y: c.y + dy });
        break;
      }
    }
    await f.s.explore.interact();
    expect(key.searched).toBe(true);
    expect(hasKey(f.st.pc)).toBe(true);
    expect(f.h.ui.loots.at(-1)?.items.some((i) => i.itemId === KEY_ITEM_ID)).toBe(true);
    expect(getItem(KEY_ITEM_ID)?.icon).toBe('key');
  });

  it('a key carried by the boss is on the boss body, not in a cache', async () => {
    const seed = seedWith('boss');
    const f = await floor({ seed });
    expect(f.st.caches.some((c) => c.holdsKey)).toBe(false);
    const boss = f.st.monsters.find((m) => m.boss) as NonNullable<Fl['st']['monsters'][number]>;
    const other = f.st.monsters.find((m) => !m.boss);
    expect(makeBody(f.st, boss.creature.id, boss.creature.name, boss.creature.pos, true).holdsKey).toBe(true);
    if (other) expect(makeBody(f.st, other.creature.id, other.creature.name, other.creature.pos, false).holdsKey).toBeUndefined();
  });

  it('the key does not leave the floor', async () => {
    const f = await floor();
    giveKey(f);
    expect(hasKey(withoutKey(f.st.pc))).toBe(false);
    expect(hasKey(f.st.pc)).toBe(true);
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

describe('persistence', () => {
  it('the opened door, the opened vault and the key in the pack survive a resume', async () => {
    const f = await floor();
    giveKey(f);
    // First a snapshot with the key held and the door shut.
    const held = parseResume(JSON.stringify(f.s.snapshot())) as NonNullable<ReturnType<FloorSession['snapshot']>>;
    const h1 = makeHarness({ reveal: true, peace: true, depth: f.depth, seed: f.seed });
    const s1 = new FloorSession(h1.deps, { slot: 1, runSeed: f.seed, depth: f.depth, pc: quickCharacter(5), shortRestsLeft: 1 }, 1, held);
    await s1.enter();
    expect(s1.state.lock?.opened).toBe(false);
    expect(hasKey(s1.state.pc)).toBe(true);
    expect(h1.renderer.gate).not.toBeNull();
    expect(s1.state.nav.findPath(f.plan.entrance, inRoom(f))).toBeNull();

    // Then open the door, empty the vault, and resume again.
    stand(f, outsideDoor(f));
    await f.s.explore.interact();
    const vault = f.st.chests.find((c) => c.vault) as NonNullable<Fl['st']['chests'][number]>;
    await f.s.explore.approachChest(vault.id);
    expect(vault.opened).toBe(true);
    const snap = parseResume(JSON.stringify(f.s.snapshot())) as NonNullable<ReturnType<FloorSession['snapshot']>>;
    const h2 = makeHarness({ reveal: true, peace: true, depth: f.depth, seed: f.seed });
    const s2 = new FloorSession(h2.deps, { slot: 1, runSeed: f.seed, depth: f.depth, pc: quickCharacter(5), shortRestsLeft: 1 }, 1, snap);
    await s2.enter();
    expect(s2.state.lock?.opened).toBe(true);
    expect(hasKey(s2.state.pc)).toBe(false);
    expect(h2.renderer.gate).toBeNull();
    expect(s2.state.chests.find((c) => c.vault)?.opened).toBe(true);
    expect(s2.state.nav.findPath(f.plan.entrance, inRoom(f))).not.toBeNull();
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
    const snap = parseResume(JSON.stringify(f.s.snapshot())) as NonNullable<ReturnType<FloorSession['snapshot']>>;
    const h2 = makeHarness({ reveal: true, peace: true, depth: f.depth, seed: f.seed });
    const s2 = new FloorSession(h2.deps, { slot: 1, runSeed: f.seed, depth: f.depth, pc: quickCharacter(5), shortRestsLeft: 1 }, 1, snap);
    await s2.enter();
    expect(s2.state.lock?.forceSpent).toBe(true);
    expect(s2.state.lock?.forceTries).toBe(k + 1);
  });
});

describe('the bot', () => {
  it('searches the key out, opens the room and empties its chests', async () => {
    const f = await floor({ autoplay: true });
    // The key's cache is noticed (a hero with sharp eyes); everything else is left to the bot.
    for (const c of f.st.caches) if (c.holdsKey) c.noticed = true;
    await runBot(f.s, { maxSteps: 400 });
    expect(f.st.lock?.opened).toBe(true);
    expect(f.st.chests.filter((c) => f.plan.roomIds[c.pos.y * f.plan.width + c.pos.x] === f.plan.lock.room).every((c) => c.opened)).toBe(true);
    expect(f.st.chests.find((c) => c.vault)?.opened).toBe(true);
    expect(hasKey(f.st.pc)).toBe(false);
  });
});
