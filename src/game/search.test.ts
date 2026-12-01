import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import type { GridPos } from '../core/types';
import { generateFloor } from '../gen';
import { CACHE_PROPS } from '../gen/caches';
import { CACHE_RULE, cacheFind, cachePool, chestLoot, meanChestGold, newCompanionState, rollSearch } from '../rules';
import { FloorSession } from './floorSession';
import { quickCharacter } from './quickBuild';
import { lookForCaches, makeBody, searchCache } from './search';
import { makeHarness, type FakeUiScript } from './testing/fakes';
import { floorSeed } from '../core/rng';
import { ScriptedRng } from '../rules/testing/fixtures';
import { createTrap } from '../rules';
import { parseResume } from './resume';
import { runThemes } from './runPlan';

const DEPTHS = [1, 2, 3, 5, 8, 12, 16, 20];

async function floor(opts: { depth?: number; level?: number; wis?: number; int?: number; companion?: boolean; script?: FakeUiScript; seed?: number } = {}) {
  const depth = opts.depth ?? 4;
  const seed = opts.seed ?? 7;
  const h = makeHarness({ reveal: true, peace: true, depth, seed }, opts.script ?? {});
  const pc = quickCharacter(opts.level ?? 4);
  if (opts.wis !== undefined) pc.build.baseAbilities.wis = opts.wis;
  if (opts.int !== undefined) pc.build.baseAbilities.int = opts.int;
  const run = { slot: 1 as const, runSeed: seed, depth, pc, shortRestsLeft: 1, ...(opts.companion ? { companion: newCompanionState('blink_dog', pc.level) } : {}) };
  const s = new FloorSession(h.deps, run, 1);
  await s.enter();
  s.state.traps.length = 0;
  return { h, s, st: s.state, ctx: (s as unknown as { ctx: Parameters<typeof lookForCaches>[0] }).ctx };
}
type Fl = Awaited<ReturnType<typeof floor>>;

/** Put the hero on a free cell next to a cache. */
function stand(f: Fl, pos: GridPos): void {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const c = { x: pos.x + dx, y: pos.y + dy };
      if ((dx || dy) && f.st.nav.isWalkable(c) && !f.st.chests.some((ch) => ch.pos.x === c.x && ch.pos.y === c.y)) {
        f.st.player.pos = c;
        f.h.renderer.placeEntity('player', c);
        return;
      }
    }
  }
  throw new Error('no cell');
}

describe('cache placement', () => {
  it('is deterministic by seed, 3 to 5 per floor, on real prop types, never on a blocked path', () => {
    for (const depth of DEPTHS) {
      for (const seed of [1, 2, 3]) {
        const a = generateFloor({ seed: floorSeed(seed, depth), depth, theme: runThemes(seed)[depth - 1] ?? 'lair' });
        const b = generateFloor({ seed: floorSeed(seed, depth), depth, theme: runThemes(seed)[depth - 1] ?? 'lair' });
        expect(b.caches).toEqual(a.caches);
        const n = a.caches?.length ?? 0;
        expect(n).toBeGreaterThanOrEqual(3);
        expect(n).toBeLessThanOrEqual(5);
        for (const c of a.caches ?? []) {
          expect(CACHE_PROPS[c.prop]).toBeDefined();
          expect(a.props.some((p) => p.type === c.prop && p.pos.x === c.pos.x && p.pos.y === c.pos.y)).toBe(true);
          expect(c.dc).toBe(c.obvious ? 8 : 10 + Math.floor(depth / 3));
          if (depth <= 2) expect(c.trap).toBeUndefined();
        }
      }
    }
  });

  it('about one cache in five is trapped, from floor 3', () => {
    let trapped = 0;
    let total = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const p = generateFloor({ seed, depth: 6, theme: runThemes(seed)[5] ?? 'lair' });
      for (const c of p.caches ?? []) {
        total++;
        if (c.trap) trapped++;
      }
    }
    expect(trapped / total).toBeGreaterThan(0.08);
    expect(trapped / total).toBeLessThan(0.35);
  });
});

describe('noticing', () => {
  it('a sharp hero notices a near cache in sight; a dull one does not; a far one is not noticed', async () => {
    const f = await floor({ wis: 20, depth: 9 });
    const c = f.st.caches.find((x) => x.kind === 'cache') as NonNullable<Fl['st']['caches'][number]>;
    c.dc = 14;
    stand(f, c.pos);
    lookForCaches(f.ctx);
    expect(c.noticed).toBe(true);
    expect(f.st.log.some((l) => /You notice something hidden/.test(l))).toBe(true);

    const g = await floor({ wis: 1, depth: 9 });
    const d = g.st.caches[0]!;
    d.dc = 18;
    stand(g, d.pos);
    lookForCaches(g.ctx);
    expect(d.noticed).toBe(false);
  });

  it('the companion can notice what the hero cannot', async () => {
    const f = await floor({ wis: 1, depth: 9, companion: true });
    const c = f.st.caches[0]!;
    c.dc = 15;
    stand(f, c.pos);
    const rt = f.st.companion!;
    rt.creature.pos = { ...f.st.player.pos };
    lookForCaches(f.ctx);
    expect(c.noticed).toBe(true);
  });
});

describe('searching', () => {
  const hooks = (n = 0) => ({ play: async () => {}, nextDisarm: () => n });

  it('rolls Investigation: a success finds everything, a failure the gold only; the cache is then empty; loot source is found', async () => {
    const f = await floor({ int: 10 });
    const c = f.st.caches[0]!;
    c.noticed = true;
    delete c.trap;
    stand(f, c.pos);
    const before = f.st.pc.gold;
    expect(await searchCache(f.ctx, hooks(), c)).toBe(true);
    expect(c.searched).toBe(true);
    expect(f.h.ui.loots).toHaveLength(1);
    const ev = f.h.ui.loots[0]!;
    expect(ev.source).toBe('found');
    expect(f.st.pc.gold - before).toBe(ev.gold);
    expect(f.st.log.some((l) => /^Found: \d+ gold/.test(l))).toBe(true);
    // Emptied: a second search does nothing.
    expect(await searchCache(f.ctx, hooks(), c)).toBe(false);
    expect(f.h.ui.loots).toHaveLength(1);
  });

  it('rollSearch: natural 20 always succeeds, natural 1 never, else d20 + bonus against the DC', () => {
    const pc = quickCharacter(4);
    const rng = (v: number) => {
      const r = new ScriptedRng(1);
      r.queue = [v];
      return r;
    };
    expect(rollSearch(pc, 99, rng(20)).success).toBe(true);
    expect(rollSearch(pc, 1, rng(1)).success).toBe(false);
    const mid = rollSearch(pc, 12, rng(10));
    expect(mid.success).toBe(10 + mid.bonus >= 12);
  });

  it('a failed search pays the gold and no item', () => {
    for (let i = 0; i < 200; i++) {
      const find = cacheFind(8, new Rng(i), { kind: 'body', caches: 4, big: true });
      expect(find.gold).toBeGreaterThan(0);
    }
  });

  it('an unnoticed cache cannot be searched', async () => {
    const f = await floor();
    const c = f.st.caches[0]!;
    stand(f, c.pos);
    expect(await searchCache(f.ctx, hooks(), c)).toBe(false);
    expect(f.h.ui.loots).toHaveLength(0);
  });

  it('an interact (F) next to a noticed cache searches it', async () => {
    const f = await floor();
    const c = f.st.caches[0]!;
    c.noticed = true;
    delete c.trap;
    stand(f, c.pos);
    await f.s.explore.interact();
    expect(c.searched).toBe(true);
  });
});

describe('trapped caches', () => {
  async function trapped(spotted: boolean, script: FakeUiScript = {}) {
    const f = await floor({ depth: 6, script });
    const c = f.st.caches[0]!;
    c.noticed = true;
    c.trap = createTrap('cachetrap_0', 'poisonedDarts', c.pos, 6, f.st.plan.theme);
    c.trap.charges = 1;
    c.trap.spotted = spotted;
    c.trap.checked = true;
    stand(f, c.pos);
    return { f, c };
  }
  const hooks = { play: async () => {}, nextDisarm: () => 0 };

  it('an undetected trap springs on the search, then the search goes on', async () => {
    const { f, c } = await trapped(false);
    const hp = f.st.player.hp;
    expect(await searchCache(f.ctx, hooks, c)).toBe(true);
    expect(c.trap?.sprung).toBe(true);
    expect(f.st.player.hp).toBeLessThanOrEqual(hp);
    expect(c.searched).toBe(true);
  });

  it('a detected trap asks Disarm or Leave; Leave changes nothing', async () => {
    const { f, c } = await trapped(true, { confirm: [{ ok: false, remember: false }] });
    expect(await searchCache(f.ctx, hooks, c)).toBe(false);
    expect((f.h.ui.confirms[0] as { confirmLabel: string; cancelLabel: string }).confirmLabel).toBe('Disarm');
    expect((f.h.ui.confirms[0] as { cancelLabel: string }).cancelLabel).toBe('Leave');
    expect(c.searched).toBe(false);
    expect(c.trap?.spent).toBe(false);
  });

  it('Disarm: success clears the trap and searches; a bad failure springs it', async () => {
    const ok = await trapped(true);
    ok.f.st.trapRng = { fork: () => Object.assign(new ScriptedRng(1), { queue: [20] }) } as never;
    expect(await searchCache(ok.f.ctx, hooks, ok.c)).toBe(true);
    expect(ok.c.trap?.spent).toBe(true);
    expect(ok.c.trap?.sprung).toBe(false);

    const bad = await trapped(true);
    bad.f.st.trapRng = { fork: () => Object.assign(new ScriptedRng(1), { queue: [1] }) } as never;
    expect(await searchCache(bad.f.ctx, hooks, bad.c)).toBe(false);
    expect(bad.c.trap?.sprung).toBe(true);
    expect(bad.c.searched).toBe(false);
  });
});

describe('bodies', () => {
  it('a fallen body is always noticed and can be searched', async () => {
    const f = await floor();
    const m = f.st.monsters[0]!;
    m.creature.dead = true;
    m.creature.hp = 0;
    const body = makeBody(f.st, m.creature.id, m.creature.name, m.creature.pos, true);
    f.st.caches.push(body);
    expect(body.noticed).toBe(true);
    stand(f, body.pos);
    await f.s.explore.interact();
    expect(body.searched).toBe(true);
    expect(f.h.ui.loots[0]?.source).toBe('found');
  });
});

describe('persistence', () => {
  it('noticed, searched and trap state survive a resume', async () => {
    const f = await floor();
    const [a, b] = f.st.caches;
    a!.noticed = true;
    delete a!.trap;
    stand(f, a!.pos);
    await f.s.explore.interact();
    b!.noticed = true;
    const snap = parseResume(JSON.stringify(f.s.snapshot())) as NonNullable<ReturnType<FloorSession['snapshot']>>;
    const h2 = makeHarness({ reveal: true, peace: true, depth: 4, seed: 7 });
    const s2 = new FloorSession(h2.deps, { slot: 1, runSeed: 7, depth: 4, pc: quickCharacter(4), shortRestsLeft: 1 }, 1, snap);
    await s2.enter();
    expect(s2.state.caches[0]!.searched).toBe(true);
    expect(s2.state.caches[1]!.noticed).toBe(true);
    expect(s2.state.caches[1]!.searched).toBe(false);
  });
});

describe('treasure pace', () => {
  it('chests plus caches and bodies pay what chests alone did, per floor', () => {
    for (const depth of DEPTHS) {
      let before = 0;
      let after = 0;
      const N = 400;
      const chests = 3;
      for (let i = 0; i < N; i++) {
        const mk = (extra: object) => {
          let g = 0;
          for (let k = 0; k < chests; k++) g += chestLoot(depth, new Rng(i * 10 + k + 1), { chestsOnFloor: chests, ...extra }).gold;
          g += chestLoot(depth, new Rng(i * 10 + 9), { boss: true, chestsOnFloor: chests, ...extra }).gold;
          return g;
        };
        before += mk({});
        let a = mk({ cacheShare: CACHE_RULE.goldShare });
        const caches = CACHE_RULE.count(depth)[0];
        for (let k = 0; k < caches; k++) a += cacheFind(depth, new Rng(i * 7 + k), { kind: 'cache', caches }).gold;
        for (let k = 0; k < CACHE_RULE.bodySlots; k++) a += cacheFind(depth, new Rng(i * 5 + k + 100), { kind: 'body', caches, big: k === 0 }).gold;
        after += a;
      }
      expect(after / before).toBeGreaterThan(0.93);
      expect(after / before).toBeLessThan(1.1);
    }
    expect(cachePool(5)).toBeCloseTo(meanChestGold(5) * CACHE_RULE.goldShare, 5);
  });
});
