import { describe, expect, it } from 'vitest';
import type { GridPos, HelpMode, PuzzleResult } from '../core/types';
import { newSkill } from '../puzzles';
import { CACHE_RULE, VAULT_RULE } from '../rules';
import { slotKey } from './deps';
import type { GameOptions, RunState } from './deps';
import { FloorSession } from './floorSession';
import { quickCharacter } from './quickBuild';
import { describeLoot, lootFor, rewardPreview } from './puzzle';
import { Rng } from '../core/rng';
import { parseSave, runFromSave, writeSave } from './save';
import { makeHarness, until } from './testing/fakes';
import type { FakeUiScript } from './testing/fakes';

const result = (grade: PuzzleResult['grade'], outcome: PuzzleResult['outcome'] = 'solved'): PuzzleResult => ({ outcome, grade, seconds: 30, mistakes: 0, hintsUsed: 0, moves: 0 });

function neighbour(s: FloorSession, p: GridPos): GridPos {
  const st = s.state;
  for (let r = 1; r <= 4; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const c = { x: p.x + dx, y: p.y + dy };
        if ((dx || dy) && st.nav.inBounds(c) && st.nav.isWalkable(c) && !st.monsters.some((m) => m.creature.pos.x === c.x && m.creature.pos.y === c.y)) return c;
      }
    }
  }
  throw new Error('no free cell');
}

async function floor(options: GameOptions = {}, script: FakeUiScript = {}, help: HelpMode = 'standard', seed = 5, depth = 3) {
  const h = makeHarness({ reveal: true, peace: true, ...options }, script);
  const run: RunState = { slot: 1, runSeed: seed, depth, pc: quickCharacter(3), shortRestsLeft: 1, help };
  const s = new FloorSession(h.deps, run, 1);
  await s.enter();
  return { h, s, run };
}

async function open(s: FloorSession, h: { renderer: { placeEntity(id: string, p: GridPos): void } }, index = 0): Promise<string> {
  const chest = s.state.chests[index] as NonNullable<(typeof s.state.chests)[number]>;
  s.state.player.pos = neighbour(s, chest.pos);
  h.renderer.placeEntity('player', s.state.player.pos);
  await s.explore.openChest(chest.id);
  return chest.id;
}

/** Caches and bodies take a share of the floor's gold, and the first ordinary chest's consumable (src/rules/search.ts). */
const cacheOpts = (st: { plan: { caches?: unknown[]; lock?: { kind: string } }; chests: { boss?: boolean; vault?: boolean; key?: boolean; id: string }[] }, id = st.chests[0]?.id) => {
  const caches = (st.plan.caches?.length ?? 0) > 0;
  const share = (caches ? CACHE_RULE.goldShare : 0) + (st.plan.lock?.kind === 'vault' ? VAULT_RULE.goldShare : 0);
  return share > 0 ? { cacheShare: share, ...(caches && st.chests.filter((c) => !c.boss && !c.vault && !c.key)[0]?.id === id ? { noConsumable: true } : {}) } : undefined;
};

describe('chest lock puzzles', () => {
  it('the same chest gives the same puzzle on a retried floor', async () => {
    const a = await floor();
    await open(a.s, a.h);
    const b = await floor();
    await open(b.s, b.h);
    expect(a.h.ui.puzzles).toHaveLength(1);
    expect(b.h.ui.puzzles[0]?.spec).toEqual(a.h.ui.puzzles[0]?.spec);
    expect(b.h.ui.puzzles[0]?.rewards).toEqual(a.h.ui.puzzles[0]?.rewards);
    // A different chest on the floor gets a different spec.
    if (a.s.state.chests.length > 1) {
      await open(a.s, a.h, 1);
      expect(a.h.ui.puzzles[1]?.spec.seed).not.toBe(a.h.ui.puzzles[0]?.spec.seed);
    }
  });

  it('the grade goes to chestLoot, and the rewards preview is exactly what each grade pays', async () => {
    for (const grade of ['gold', 'silver', 'bronze'] as const) {
      const { h, s } = await floor({}, { puzzle: [result(grade)] });
      const chest = s.state.chests[0] as NonNullable<(typeof s.state.chests)[number]>;
      const before = s.state.pc.gold;
      const ordinary = Math.max(1, s.state.chests.filter((c) => !c.boss && !c.vault).length);
      const expected = lootFor(s.state.depth, () => s.state.floorRng.fork(`chest:${chest.id}`), grade, false, ordinary, undefined, undefined, cacheOpts(s.state));
      await open(s, h);
      const req = h.ui.puzzles[0];
      expect(req?.rewards[grade]).toBe(describeLoot(expected));
      expect(Math.round((s.state.pc.gold - before) * 100) / 100).toBe(expected.gold);
      expect(h.ui.banners.some((b) => b.includes(`${expected.gold} gp`))).toBe(true);
    }
  });

  it('the previewed reward is exactly what each grade grants (the silhouette never lies)', async () => {
    for (const grade of ['gold', 'silver', 'bronze', 'none'] as const) {
      const { h, s } = await floor({}, { puzzle: [result(grade, grade === 'none' ? 'skipped' : 'solved')] });
      await open(s, h);
      const pv = h.ui.puzzles[0]?.preview;
      expect(pv).toBeDefined();
      const paid = (h.ui.loots[0]?.items ?? []).map((i) => i.itemId);
      expect(Boolean(pv?.main.item ? paid.includes(pv.main.item.id) : (h.ui.loots[0]?.gold ?? 0) > 0)).toBe(pv?.grants[grade].main);
    }
  });

  it('rewardPreview agrees with lootFor for every grade, ordinary and boss, over many chests', () => {
    let bonuses = 0;
    let items = 0;
    for (let seed = 1; seed <= 400; seed++) {
      for (const boss of [false, true]) {
        const depth = 1 + (seed % 12);
        const tome = boss ? { pity: seed % 5, ability: 'str' as const } : undefined;
        const mk = (): Rng => new Rng(seed * 7919);
        const pv = rewardPreview(depth, mk, boss, 3, undefined, tome);
        expect(pv).toBeDefined();
        if (!pv) continue;
        const at = (g: 'gold' | 'silver' | 'bronze' | 'none') => lootFor(depth, mk, g, boss, 3, undefined, tome);
        if (pv.main.item) items++;
        for (const g of ['gold', 'silver', 'bronze', 'none'] as const) {
          const loot = at(g);
          const count = (id: string) => loot.items.find((i) => i.itemId === id)?.quantity ?? 0;
          expect(pv.grants[g].main, `${seed} ${g} main`).toBe(pv.main.item ? count(pv.main.item.id) > 0 : loot.gold > 0);
          if (g === 'gold' && pv.bonus?.item) {
            expect(count(pv.bonus.item.id)).toBeGreaterThan(at('silver').items.find((i) => i.itemId === pv.bonus?.item?.id)?.quantity ?? 0);
          }
          expect(pv.grants[g].bonus).toBe(g === 'gold' && pv.bonus !== undefined);
        }
        if (pv.bonus) bonuses++;
      }
    }
    expect(items).toBeGreaterThan(100);
    expect(bonuses).toBeGreaterThan(5);
  });

  it('forcing the lock (skipped) pays the "none" grade', async () => {
    const { h, s } = await floor({}, { puzzle: [result('none', 'skipped')] });
    const chest = s.state.chests[0] as NonNullable<(typeof s.state.chests)[number]>;
    const ordinary = Math.max(1, s.state.chests.filter((c) => !c.boss && !c.vault).length);
    const expected = lootFor(s.state.depth, () => s.state.floorRng.fork(`chest:${chest.id}`), 'none', false, ordinary, undefined, undefined, cacheOpts(s.state));
    const before = s.state.pc.gold;
    await open(s, h);
    expect(Math.round((s.state.pc.gold - before) * 100) / 100).toBe(expected.gold);
    expect(h.ui.banners.some((b) => b.startsWith('Forced open'))).toBe(true);
  });

  it('the rating is updated, kept through a floor retry, and saved with the run', async () => {
    const { h, s, run } = await floor({}, { puzzle: [result('gold')] });
    expect(run.puzzleSkill).toBeUndefined();
    await open(s, h);
    expect(run.puzzleSkill?.played).toBe(1);
    expect(run.puzzleSkill?.overall).toBeGreaterThan(newSkill().overall);
    writeSave(h.storage, { ...run, pc: s.entryCharacter });
    const loaded = runFromSave(parseSave(h.storage.get(slotKey(1))) as NonNullable<ReturnType<typeof parseSave>>, 1);
    expect(loaded.puzzleSkill).toEqual(run.puzzleSkill);
  });

  it('an old save without a rating loads, and a damaged one is dropped', () => {
    const h = makeHarness();
    const base = { version: 1, runSeed: 1, depth: 2, character: quickCharacter(2), shortRestsLeft: 1 };
    expect(parseSave(JSON.stringify(base))?.depth).toBe(2);
    expect(runFromSave(parseSave(JSON.stringify(base)) as NonNullable<ReturnType<typeof parseSave>>, 1).puzzleSkill).toBeUndefined();
    const broken = parseSave(JSON.stringify({ ...base, puzzleSkill: { overall: 'x' } }));
    expect(broken).not.toBeNull();
    expect(runFromSave(broken as NonNullable<typeof broken>, 1).puzzleSkill).toBeUndefined();
    expect(h.storage.get(slotKey(1))).toBeNull();
  });

  it('the bot never sees a puzzle and is paid silver, the old instant-open chest', async () => {
    const { h, s } = await floor({ autoplay: true, headless: true });
    const chest = s.state.chests[0] as NonNullable<(typeof s.state.chests)[number]>;
    const ordinary = Math.max(1, s.state.chests.filter((c) => !c.boss && !c.vault).length);
    const expected = lootFor(s.state.depth, () => s.state.floorRng.fork(`chest:${chest.id}`), 'silver', false, ordinary, undefined, undefined, cacheOpts(s.state));
    const before = s.state.pc.gold;
    await open(s, h);
    expect(h.ui.puzzles).toHaveLength(0);
    expect(Math.round((s.state.pc.gold - before) * 100) / 100).toBe(expected.gold);
  });

  it('the floor holds still while the puzzle is open: no input reaches it', async () => {
    let release: (r: PuzzleResult) => void = () => undefined;
    const { h, s } = await floor();
    h.ui.playPuzzle = () => new Promise<PuzzleResult>((r) => {
      release = r;
    });
    const chest = s.state.chests[0] as NonNullable<(typeof s.state.chests)[number]>;
    s.state.player.pos = neighbour(s, chest.pos);
    h.renderer.placeEntity('player', s.state.player.pos);
    const opening = s.explore.openChest(chest.id);
    expect(await until(() => s.explore.puzzleOpen)).toBe(true);
    const at = { ...s.state.player.pos };
    s.handlePick({ cell: neighbour(s, at), entityId: null });
    s.handleIntent({ type: 'shortRest' });
    expect(s.acceptsKeys).toBe(false);
    expect(s.state.player.pos).toEqual(at);
    release(result('bronze'));
    await opening;
    expect(s.explore.puzzleOpen).toBe(false);
    expect(chest.opened).toBe(true);
  });

  it('the boss chest request is a boss chest, named for the boss', async () => {
    const depth = 8;
    const h = makeHarness({ reveal: true, depth, seed: 3 });
    const pc = quickCharacter(depth);
    pc.maxHp = pc.hp = 3000;
    const s = new FloorSession(h.deps, { slot: 1, runSeed: 3, depth, pc, shortRestsLeft: 1 }, 1);
    await s.enter();
    const st = s.state;
    const boss = st.monsters.find((m) => m.boss) as NonNullable<(typeof st.monsters)[number]>;
    boss.creature.dead = true;
    boss.creature.hp = 0;
    st.chests.push({ id: 'chest_boss', pos: neighbour(s, boss.creature.pos), opened: false, boss: true });
    h.renderer.spawnEntity('chest_boss', { model: 'chest_boss' }, st.chests[st.chests.length - 1]?.pos as GridPos);
    st.player.pos = neighbour(s, st.chests[st.chests.length - 1]?.pos as GridPos);
    h.renderer.placeEntity('player', st.player.pos);
    await s.explore.openChest('chest_boss');
    const req = h.ui.puzzles[0];
    expect(req?.boss).toBe(true);
    expect(req?.title).toContain(boss.creature.name);
    expect(h.ui.loots.map((l) => l.source)).toEqual(['boss']);
  });

  it('?puzzle= and ?puzzlelevel= force the kind and the difficulty', async () => {
    const { h, s } = await floor({ puzzle: 'wards', puzzleLevel: 7 });
    await open(s, h);
    expect(h.ui.puzzles[0]?.spec.kind).toBe('wards');
    expect(h.ui.puzzles[0]?.spec.difficulty).toBe(7);
  });

  it('guided help gives one word about locks before the first chest opens; standard stays quiet', async () => {
    const g = await floor({}, {}, 'guided');
    await open(g.s, g.h);
    expect(g.h.ui.hints.map((x) => x.id)).toContain('chestLock');
    const t = g.h.ui.hints.find((x) => x.id === 'chestLock');
    expect(t?.text).toContain('Solve it fast');
    const st = await floor({}, {}, 'standard');
    await open(st.s, st.h);
    expect(st.h.ui.hints.map((x) => x.id)).not.toContain('chestLock');
  });
});
