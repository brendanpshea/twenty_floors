import { describe, expect, it } from 'vitest';
import type { HubIntent, HubModel } from '../core/types';
import { newCompanionState } from '../rules';
import type { RunState } from './deps';
import { slotKey } from './deps';
import { FloorSession } from './floorSession';
import { Game } from './game';
import { HubFlow } from './hubFlow';
import { defaultLevelChoices, quickCharacter } from './quickBuild';
import { loadSave, parseSave } from './save';
import { makeHarness, until } from './testing/fakes';

const SEED = 5;
const DEPTH = 8;

function run(): RunState {
  // A level 8 hero (so level 9 after the hub's level-up: the weapon's +2 gate) with gold for the smith.
  const pc = quickCharacter(DEPTH);
  pc.gold = 6000;
  return { slot: 1, runSeed: SEED, depth: DEPTH, pc, shortRestsLeft: 1, companion: newCompanionState('blink_dog', DEPTH) };
}

describe('the hub model', () => {
  it('lists the smith: upgrades for what the hero wields, notes for magic items, and a sell list', () => {
    const h = makeHarness();
    const hub = new HubFlow(quickCharacter(5), 5, h.audio, 1);
    const m = hub.model();
    expect(m.smith?.entries.some((e) => e.step === 'bonus')).toBe(true);
    expect(m.smith?.level).toBe(hub.pc.level);
    expect(m.shop.every((e) => e.item.kind === 'consumable' || e.curio || e.item.slayingArrow)).toBe(true);
    expect(m.shop.filter((e) => e.curio).length).toBeLessThanOrEqual(1);
  });

  it('smithUpgrade and sell are hub intents: gold and gear change, a refused one changes nothing and says why', () => {
    const h = makeHarness();
    const pc = quickCharacter(9);
    pc.gold = 5000;
    const hub = new HubFlow(pc, 8, h.audio, 1, (t) => said.push(t));
    const said: string[] = [];
    const main = hub.pc.equipped.mainHand as string;
    const before = hub.pc.gold;
    const m = hub.handle({ type: 'smithUpgrade', itemId: main, step: 'bonus', slot: 'mainHand' });
    expect(hub.pc.equipped.mainHand).toBe(`${main}_plus1`);
    expect(hub.pc.gold).toBeLessThan(before);
    expect(m.smith?.entries.some((e) => e.itemId === main && e.slot === 'mainHand')).toBe(false);
    // The same upgrade again has nothing to act on.
    const gold = hub.pc.gold;
    hub.handle({ type: 'smithUpgrade', itemId: main, step: 'bonus', slot: 'mainHand' });
    expect(hub.pc.gold).toBe(gold);
    expect(said.length).toBeGreaterThan(0);
  });
});

describe('the hub save after smith intents', () => {
  type HubFn = (model: HubModel, onIntent: (i: HubIntent) => HubModel) => Promise<void>;
  const clear = (s: FloorSession): void => (s as unknown as { finish(o: { type: 'cleared'; pc: unknown }): void }).finish({ type: 'cleared', pc: s.currentCharacter() });

  it('an upgrade is written at once, and a reload shows the upgraded gear and the lower gold, not a second chance', async () => {
    const h = makeHarness({ peace: true });
    const got: { stored?: Map<string, string>; after?: HubModel; main?: string } = {};
    const showHub: HubFn = async (model, onIntent) => {
      let m = model;
      if (m.levelUp) m = onIntent({ type: 'confirmLevelUp', choices: defaultLevelChoices(m.character) });
      const main = m.character.equipped.mainHand as string;
      got.main = main;
      m = onIntent({ type: 'smithUpgrade', itemId: main, step: 'bonus', slot: 'mainHand' });
      got.after = m;
      // No waiting for the throttled save: the upgrade is on disk already.
      const saved = loadSave(h.storage, 1);
      expect(saved?.character.equipped.mainHand).toBe(`${main}_plus1`);
      expect(saved?.character.gold).toBe(m.character.gold);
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

    const h2 = makeHarness({ peace: true });
    for (const [k, v] of got.stored as Map<string, string>) h2.storage.set(k, v);
    expect(parseSave((got.stored as Map<string, string>).get(slotKey(1)) ?? null)?.hub).toBeDefined();
    const seen: { model?: HubModel } = {};
    h2.ui.showHub = async (model, onIntent) => {
      seen.model = model;
      onIntent({ type: 'descend' });
    };
    const game2 = new Game(h2.deps);
    void game2.boot();
    expect(await until(() => seen.model !== undefined)).toBe(true);
    const m = seen.model as HubModel;
    expect(m.character.equipped.mainHand).toBe(`${got.main}_plus1`);
    expect(m.character.gold).toBe((got.after as HubModel).character.gold);
    // The step done before the reload is not on offer again.
    expect(m.smith?.entries.some((e) => e.itemId === got.main && e.slot === 'mainHand')).toBe(false);
    game2.stop();
  });
});
