import { describe, expect, it } from 'vitest';
import type { GridPos, HubIntent, HubModel, SaveGame } from '../core/types';
import { floorReward, newCompanionState } from '../rules';
import { resumeKey, slotKey } from './deps';
import type { RunState } from './deps';
import { FloorSession } from './floorSession';
import { Game } from './game';
import { defaultLevelChoices, quickCharacter } from './quickBuild';
import { loadSave, parseSave } from './save';
import { decodeSeen, encodeSeen, fightFingerprint, loadResume, parseResume, writeResume } from './resume';
import type { FloorSnapshot } from './resume';
import { makeHarness, until } from './testing/fakes';
import type { Harness } from './testing/fakes';

const SEED = 5;
const DEPTH = 4;

function run(): RunState {
  return { slot: 1, runSeed: SEED, depth: DEPTH, pc: quickCharacter(4), shortRestsLeft: 1, companion: newCompanionState('blink_dog', 4) };
}

async function enter(resume: FloorSnapshot | null = null, h: Harness = makeHarness({ peace: false })) {
  const s = new FloorSession(h.deps, run(), resume?.attempt ?? 1, resume);
  await s.enter();
  return { h, s };
}

/** JSON round trip: what localStorage gives back. */
function stored(s: FloorSession): FloorSnapshot {
  const snap = s.snapshot();
  expect(snap).not.toBeNull();
  return parseResume(JSON.stringify(snap)) as FloorSnapshot;
}

function freeCellNear(s: FloorSession, p: GridPos, from = 1): GridPos {
  const st = s.state;
  for (let r = from; r <= from + 5; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const c = { x: p.x + dx, y: p.y + dy };
        const used = st.monsters.some((m) => m.creature.pos.x === c.x && m.creature.pos.y === c.y) || st.chests.some((ch) => ch.pos.x === c.x && ch.pos.y === c.y);
        if ((dx || dy) && st.nav.inBounds(c) && st.nav.isWalkable(c) && !used) return c;
      }
    }
  }
  throw new Error('no free cell');
}

/** Everything a player could notice about the floor, as one comparable value. */
function view(s: FloorSession) {
  const st = s.state;
  return {
    player: JSON.stringify(st.player),
    pc: JSON.stringify(s.currentCharacter()),
    seen: encodeSeen(st.seen),
    chests: st.chests.map((c) => `${c.id}:${c.opened}:${c.pos.x},${c.pos.y}`),
    rest: st.restSites.map((r) => r.used),
    monsters: st.monsters.map((m) => JSON.stringify(m.creature)),
    traps: st.traps.map((t) => JSON.stringify(t)),
    companion: st.companion ? [JSON.stringify(st.companion.creature), JSON.stringify(st.companion.state), st.companion.dispersed] : null,
    counters: s.explore.counters(),
    fights: s.combat.memory(),
    scalars: [st.shortRestsLeft, st.tomePity, st.stairsOpen, st.restSpotted, st.mode, st.lastHitBy],
    floorRng: st.floorRng.fork('probe').next(),
    trapRng: st.trapRng.fork('probe').next(),
  };
}

/** Walk the hero somewhere, open a chest, take a hit, kill a monster, rest: a floor well into exploring. */
async function explored(): Promise<{ h: Harness; s: FloorSession }> {
  const { h, s } = await enter(null, makeHarness({ peace: true }));
  const st = s.state;
  const chest = st.chests[0];
  expect(chest).toBeDefined();
  if (!chest) throw new Error('no chest');
  const by = freeCellNear(s, chest.pos);
  st.player.pos = by;
  h.renderer.placeEntity('player', by);
  s['ctx'].reveal();
  await s.explore.openChest(chest.id);
  expect(chest.opened).toBe(true);
  const m = st.monsters[1];
  if (!m) throw new Error('no monster');
  m.creature.hp = 0;
  m.creature.dead = true;
  const hurt = st.monsters[2];
  if (hurt) hurt.creature.hp = Math.max(1, hurt.creature.hp - 3);
  st.player.hp = Math.max(1, st.player.hp - 7);
  await s.explore.shortRest();
  st.player.hp = Math.max(1, st.player.hp - 2);
  if (st.traps[0]) st.traps[0].spotted = true;
  s.pushHud();
  return { h, s };
}

describe('mid-floor snapshot', () => {
  it('packs the fog one bit per cell', () => {
    const cells = new Uint8Array(1001);
    for (let i = 0; i < cells.length; i++) cells[i] = i % 3 === 0 || i > 900 ? 1 : 0;
    expect(Array.from(decodeSeen(encodeSeen(cells), cells.length))).toEqual(Array.from(cells));
    expect(() => decodeSeen(encodeSeen(cells), 5000)).toThrow();
  });

  it('round-trips a floor mid-exploration: hero, companion, fog, chests, monsters, traps, rests and rng counters', async () => {
    const { s } = await explored();
    const snap = stored(s);
    const size = JSON.stringify(snap).length;
    expect(size).toBeLessThan(200_000);
    const { s: back } = await enter(snap, makeHarness({ peace: true }));
    expect(back.resumed).toBe(true);
    expect(view(back)).toEqual(view(s));
    // What happens next is the same: the next short rest rolls the same dice.
    s.state.player.hp = 1;
    back.state.player.hp = 1;
    await s.explore.shortRest();
    await back.explore.shortRest();
    expect(back.state.player.hp).toBe(s.state.player.hp);
    expect(view(back)).toEqual(view(s));
  });

  it('round-trips a fight: the replay lands on the same turn with the same rolls, and the fight goes on the same way', async () => {
    const { h, s } = await enter();
    const st = s.state;
    const mon = st.monsters.find((m) => !m.boss) ?? st.monsters[0];
    if (!mon) throw new Error('no monster');
    const at = freeCellNear(s, mon.creature.pos, 1);
    st.player.pos = at;
    h.renderer.placeEntity('player', at);
    s['ctx'].reveal();
    void s.combat.begin(st.monsters.filter((m) => m.roomId === mon.roomId));
    expect(await until(() => s.combat.playerTurn)).toBe(true);
    await s.combat.autoAct();
    expect(await until(() => s.combat.playerTurn || !s.combat.combat)).toBe(true);
    if (s.combat.combat) {
      await s.combat.endTurn();
      expect(await until(() => s.combat.playerTurn || !s.combat.combat)).toBe(true);
    }
    expect(s.combat.combat).not.toBeNull();
    const snap = stored(s);
    expect(snap.fight?.ops.length).toBeGreaterThan(0);
    expect(snap.fight?.check?.n).toBe(snap.fight?.ops.length);

    const { s: back } = await enter(snap);
    expect(back.resumed).toBe(true);
    expect(await until(() => back.combat.playerTurn)).toBe(true);
    const a = s.combat.combat;
    const b = back.combat.combat;
    if (!a || !b) throw new Error('no fight');
    expect(fightFingerprint(b)).toBe(fightFingerprint(a));
    expect(back.state.mode).toBe('combat');
    // The bot's policy (autoAct) flags the hero outside the engine (_tacticalAuto); a player's commands do not.
    const plain = (p: typeof st.player): string => JSON.stringify({ ...p, resources: Object.fromEntries(Object.entries(p.resources).filter(([k]) => k !== '_tacticalAuto')) });
    expect(plain(back.state.player)).toBe(plain(st.player));
    expect(encodeSeen(back.state.seen)).toBe(encodeSeen(st.seen));
    // The same command now gives the same result in both.
    await s.combat.autoAct();
    await back.combat.autoAct();
    expect(await until(() => (s.combat.playerTurn || !s.combat.combat) && (back.combat.playerTurn || !back.combat.combat))).toBe(true);
    if (s.combat.combat && back.combat.combat) expect(fightFingerprint(back.combat.combat)).toBe(fightFingerprint(s.combat.combat));
    else expect(back.combat.combat === null).toBe(s.combat.combat === null);
    expect(back.state.player.hp).toBe(s.state.player.hp);
  });

  it('a fight that cannot be replayed starts over, unless the hero was down: then it is lost', async () => {
    const { h, s } = await enter();
    const st = s.state;
    const mon = st.monsters.find((m) => !m.boss) ?? st.monsters[0];
    if (!mon) throw new Error('no monster');
    const at = freeCellNear(s, mon.creature.pos, 1);
    st.player.pos = at;
    h.renderer.placeEntity('player', at);
    s['ctx'].reveal();
    void s.combat.begin(st.monsters.filter((m) => m.roomId === mon.roomId));
    expect(await until(() => s.combat.playerTurn)).toBe(true);
    await s.combat.autoAct();
    expect(await until(() => s.combat.playerTurn || !s.combat.combat)).toBe(true);
    const snap = stored(s);
    if (!snap.fight) throw new Error('no fight in the snapshot');
    snap.fight.check = { n: snap.fight.ops.length, h: 'deadbeef' };

    const { s: over } = await enter(JSON.parse(JSON.stringify(snap)) as FloorSnapshot);
    expect(over.resumed).toBe(true);
    expect(await until(() => over.combat.playerTurn)).toBe(true);
    expect(over.combat.record?.ops.length ?? 0).toBe(0);
    expect(over.state.player.hp).toBe(snap.base.pc.hp);

    snap.fight.down = true;
    const { s: lost } = await enter(snap);
    const outcome = await lost.outcome;
    expect(outcome.type).toBe('dead');
  });

  it('a damaged or mismatched snapshot falls back to the floor entry, with a note', async () => {
    expect(parseResume('{nope')).toBeNull();
    expect(parseResume(JSON.stringify({ v: 99 }))).toBeNull();
    const { s } = await explored();
    const snap = stored(s);
    const fresh = await enter(null, makeHarness({ peace: true }));
    const wrongPlan = await enter({ ...snap, plan: '00000000' }, makeHarness({ peace: true }));
    expect(wrongPlan.s.resumed).toBe(false);
    expect(wrongPlan.s.resumeNote).toMatch(/starts over/);
    expect(wrongPlan.s.state.player.pos).toEqual(fresh.s.state.player.pos);
    expect(wrongPlan.h.renderer.errors).toEqual([]);
    const broken = JSON.parse(JSON.stringify(snap)) as FloorSnapshot;
    broken.base.opened = ['chest_404'];
    const bad = await enter(broken, makeHarness({ peace: true }));
    expect(bad.s.resumed).toBe(false);
    expect(bad.s.state.chests.every((c) => !c.opened)).toBe(true);
    expect(bad.h.renderer.errors).toEqual([]);
  });
});

describe('resume through the title', () => {
  function saveFor(h: Harness, r: RunState): void {
    const save: SaveGame = { version: 1, runSeed: r.runSeed, depth: r.depth, character: r.pc, shortRestsLeft: 1 };
    if (r.companion) save.companion = r.companion;
    h.storage.set(slotKey(1), JSON.stringify(save));
  }

  it('an old save (no snapshot) continues at the floor entry', async () => {
    const h = makeHarness({ peace: true }, { title: ['continue'] });
    saveFor(h, run());
    const game = new Game(h.deps);
    void game.boot();
    expect(await until(() => game.session?.entered === true)).toBe(true);
    expect(game.session?.resumed).toBe(false);
    expect(game.session?.state.player.pos).toEqual(game.session?.state.plan.entrance);
    game.stop();
  });

  it('Continue resumes the snapshot; it is removed when the floor is cleared and when the hero dies', async () => {
    const first = await explored();
    const snap = stored(first.s);
    const h = makeHarness({ peace: true }, { title: ['continue', 'continue'], death: ['retry'] });
    saveFor(h, run());
    writeResume(h.storage, 1, snap);
    const game = new Game(h.deps);
    void game.boot();
    expect(await until(() => game.session?.entered === true)).toBe(true);
    const s = game.session as FloorSession;
    expect(s.resumed).toBe(true);
    expect(s.state.player.pos).toEqual(first.s.state.player.pos);
    expect(s.state.chests.filter((c) => c.opened).length).toBe(1);
    expect(s.state.log.join(' ')).toMatch(/Resumed/);
    // Hidden page: the snapshot is written now.
    s.state.player.hp = 3;
    game.saveNow();
    expect(loadResume(h.storage, 1)?.base.pc.hp).toBe(3);
    // The hero dies: no snapshot (a reload at the death screen does not resume a dead hero); Retry starts the floor over.
    (s as unknown as { finish(o: { type: 'dead'; killedBy: string }): void }).finish({ type: 'dead', killedBy: 'a test' });
    expect(await until(() => game.session !== s && game.session?.entered === true)).toBe(true);
    expect(h.ui.deaths.length).toBe(1);
    const retry = game.session as FloorSession;
    expect(retry.resumed).toBe(false);
    // Whatever is stored now is the new attempt's floor, at its entry: not the dead hero's.
    const after = loadResume(h.storage, 1);
    expect(after === null || (after.attempt === 2 && after.base.pc.hp === after.base.pc.maxHp)).toBe(true);
    retry.state.player.pos = freeCellNear(retry, retry.state.plan.entrance);
    game.saveNow();
    expect(h.storage.get(resumeKey(1))).not.toBeNull();
    // The floor is cleared: the snapshot goes (the hub save takes over).
    (retry as unknown as { finish(o: { type: 'cleared'; pc: unknown }): void }).finish({ type: 'cleared', pc: retry.currentCharacter() });
    expect(await until(() => h.ui.hubModels.length > 0 || game.session !== retry)).toBe(true);
    expect(h.storage.get(resumeKey(1))).toBeNull();
    game.stop();
  });

  it('a page reloaded mid-floor goes straight back in, past the title (dev starts do not)', async () => {
    const first = await explored();
    const snap = stored(first.s);
    const h = makeHarness({ peace: true });
    saveFor(h, run());
    writeResume(h.storage, 1, snap);
    const game = new Game(h.deps);
    void game.boot();
    expect(await until(() => game.session?.entered === true)).toBe(true);
    expect(h.ui.titles).toBe(0);
    expect(game.session?.resumed).toBe(true);
    expect(game.session?.state.player.pos).toEqual(first.s.state.player.pos);
    game.stop();

    const dev = makeHarness({ peace: true, depth: DEPTH, seed: SEED });
    saveFor(dev, run());
    writeResume(dev.storage, 1, snap);
    const devGame = new Game(dev.deps);
    void devGame.boot();
    expect(await until(() => devGame.session?.entered === true)).toBe(true);
    expect(devGame.session?.resumed).toBe(false);
    devGame.stop();
  });

  it('a snapshot of another run in the slot is dropped', async () => {
    const first = await explored();
    const snap = stored(first.s);
    const h = makeHarness({ peace: true }, { title: ['continue'] });
    saveFor(h, { ...run(), runSeed: SEED + 1 });
    writeResume(h.storage, 1, snap);
    const game = new Game(h.deps);
    void game.boot();
    expect(await until(() => game.session?.entered === true)).toBe(true);
    expect(game.session?.resumed).toBe(false);
    game.stop();
  });
});

describe('resume in the hub', () => {
  type HubFn = (model: HubModel, onIntent: (i: HubIntent) => HubModel) => Promise<void>;
  const clear = (s: FloorSession): void => (s as unknown as { finish(o: { type: 'cleared'; pc: unknown }): void }).finish({ type: 'cleared', pc: s.currentCharacter() });

  /** Clear a floor in a fresh game; in the hub take the level-up and buy something, then "reload" (copy the storage). */
  async function clearAndShop(): Promise<{ stored: Map<string, string>; before: HubModel; after: HubModel }> {
    const h = makeHarness({ peace: true });
    const got: { stored?: Map<string, string>; before?: HubModel; after?: HubModel } = {};
    const showHub: HubFn = async (model, onIntent) => {
      got.before = model;
      let m = model;
      if (m.levelUp) m = onIntent({ type: 'confirmLevelUp', choices: defaultLevelChoices(m.character) });
      const buy = m.shop.filter((e) => e.affordable).sort((a, b) => a.price - b.price)[0];
      expect(buy).toBeDefined();
      if (buy) m = onIntent({ type: 'buy', itemId: buy.item.id });
      got.after = m;
      const gold = m.character.gold;
      // The throttled hub save catches up.
      expect(await until(() => loadSave(h.storage, 1)?.character.gold === gold)).toBe(true);
      got.stored = new Map(h.storage.data);
      onIntent({ type: 'descend' });
    };
    h.ui.showHub = showHub;
    const game = new Game(h.deps);
    void game.playRun(run());
    expect(await until(() => game.session?.entered === true)).toBe(true);
    clear(game.session as FloorSession);
    expect(await until(() => got.stored !== undefined)).toBe(true);
    game.stop();
    return got as { stored: Map<string, string>; before: HubModel; after: HubModel };
  }

  it('a reload in the hub comes back to the hub as it stood: same gold, pack, level; rewards not granted again; the floor not replayed', async () => {
    const { stored, before, after } = await clearAndShop();
    const saved = parseSave(stored.get(slotKey(1)) ?? null);
    expect(saved?.hub).toEqual({ cleared: DEPTH, levelTaken: before.levelUp !== undefined });
    expect(saved?.depth).toBe(DEPTH + 1);
    expect(stored.get(resumeKey(1))).toBeUndefined();
    expect(after.character.gold).toBeLessThan(before.character.gold);

    const h = makeHarness({ peace: true });
    for (const [k, v] of stored) h.storage.set(k, v);
    const seen: { model?: HubModel; floors?: number } = {};
    const showHub: HubFn = async (model, onIntent) => {
      seen.model = model;
      seen.floors = h.renderer.plans.length;
      onIntent({ type: 'descend' });
    };
    h.ui.showHub = showHub;
    const game = new Game(h.deps);
    void game.boot();
    expect(await until(() => seen.model !== undefined)).toBe(true);
    const m = seen.model as HubModel;
    expect(h.ui.titles).toBe(0);
    expect(seen.floors).toBe(0); // straight into the hub: the cleared floor is not entered again
    expect(m.nextDepth).toBe(DEPTH + 1);
    // No second floor reward (that would add floorReward(DEPTH) on top) and no refund of the purchase.
    expect(m.character.gold).toBe(after.character.gold);
    expect(m.character.gold).toBeLessThan(after.character.gold + floorReward(DEPTH));
    expect(m.character.inventory).toEqual(after.character.inventory);
    expect(m.character.level).toBe(after.character.level);
    expect(m.levelUp).toBeUndefined(); // a level-up taken before the reload is not offered again
    expect(m.companions?.chosenId ?? null).toBe(after.companions?.chosenId ?? null);
    // Leaving the hub goes on to the next floor, whose entry save replaces the hub save.
    expect(await until(() => game.session?.entered === true)).toBe(true);
    expect(game.session?.state.depth).toBe(DEPTH + 1);
    expect(loadSave(h.storage, 1)?.hub).toBeUndefined();
    expect(loadSave(h.storage, 1)?.character.gold).toBe(after.character.gold);
    game.stop();
  });

  it('a level-up not yet taken is still pending after a reload, and the companion keeps the name given in the hub', async () => {
    const h = makeHarness({ peace: true });
    const got: { stored?: Map<string, string> } = {};
    const showHub: HubFn = async (_model, onIntent) => {
      onIntent({ type: 'nameCompanion', name: 'Biscuit' });
      expect(await until(() => loadSave(h.storage, 1)?.companion?.name === 'Biscuit')).toBe(true);
      got.stored = new Map(h.storage.data);
      onIntent({ type: 'descend' });
    };
    h.ui.showHub = showHub;
    const game = new Game(h.deps);
    void game.playRun(run());
    expect(await until(() => game.session?.entered === true)).toBe(true);
    clear(game.session as FloorSession);
    expect(await until(() => got.stored !== undefined)).toBe(true);
    game.stop();
    const saved = parseSave(got.stored?.get(slotKey(1)) ?? null);
    expect(saved?.hub?.levelTaken).toBe(false);
    expect(saved?.companion?.name).toBe('Biscuit');
  });
});

describe('save and quit', () => {
  it('from the pause menu: back to the title with the save and the floor snapshot kept; Continue resumes the floor', async () => {
    const h = makeHarness({ peace: true }, { menu: [{ type: 'saveQuit' }] });
    const game = new Game(h.deps);
    const end = game.playRun(run());
    expect(await until(() => game.session?.entered === true)).toBe(true);
    const s = game.session as FloorSession;
    s.handleIntent({ type: 'openMenu' });
    expect(await end).toBe('quit');
    expect(loadSave(h.storage, 1)?.depth).toBe(DEPTH);
    expect(h.storage.get(resumeKey(1))).toBeDefined();
    game.stop();

    const again = makeHarness({ peace: true }, { title: ['continue'] });
    for (const [k, v] of h.storage.data) again.storage.set(k, v);
    const g2 = new Game(again.deps);
    void g2.boot();
    expect(await until(() => g2.session?.entered === true)).toBe(true);
    expect(g2.session?.resumed).toBe(true);
    expect(g2.session?.state.depth).toBe(DEPTH);
    g2.stop();
  });

  it('from the hub: back to the title with the hub saved; Continue reopens the hub', async () => {
    type HubFn = (model: HubModel, onIntent: (i: HubIntent) => HubModel) => Promise<void>;
    const h = makeHarness({ peace: true });
    const showHub: HubFn = async (_model, onIntent) => {
      onIntent({ type: 'saveQuit' });
    };
    h.ui.showHub = showHub;
    const game = new Game(h.deps);
    const end = game.playRun(run());
    expect(await until(() => game.session?.entered === true)).toBe(true);
    (game.session as unknown as { finish(o: { type: 'cleared'; pc: unknown }): void }).finish({ type: 'cleared', pc: (game.session as FloorSession).currentCharacter() });
    expect(await end).toBe('quit');
    const saved = loadSave(h.storage, 1);
    expect(saved?.hub?.cleared).toBe(DEPTH);
    expect(saved?.depth).toBe(DEPTH + 1);
    game.stop();
  });
});
