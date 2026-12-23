import { describe, expect, it, vi } from 'vitest';
import { forkThemes } from '../core/themes';
import type { HubIntent, HubModel } from '../core/types';
import { newCompanionState } from '../rules';
import { slotKey } from './deps';
import type { RunState } from './deps';
import { FloorSession } from './floorSession';
import { Game } from './game';
import { HubFlow } from './hubFlow';
import { quickCharacter } from './quickBuild';
import { runThemes } from './runPlan';
import { loadSave, parseSave, runFromSave, writeSave } from './save';
import { stairsOption } from './stairs';
import { makeHarness, until } from './testing/fakes';

const SEED = 5;
const CLEARED = 4;
const run = (): RunState => ({ slot: 1, runSeed: SEED, depth: CLEARED + 1, pc: quickCharacter(5), shortRestsLeft: 1, companion: newCompanionState('blink_dog', 5) });

function hub(route?: RunState['route'], fork = false): HubFlow {
  const h = makeHarness();
  const c = new HubFlow(quickCharacter(5), CLEARED, h.deps.audio, SEED, vi.fn(), undefined, fork ? { cleared: CLEARED, levelTaken: false, fork: true } : undefined, route);
  c.scoutStairs();
  return c;
}

describe('the choice of stairs', () => {
  const side = forkThemes(SEED, runThemes(SEED), CLEARED + 1);

  it('shows two ways down and keeps the main one unless the other is picked', () => {
    expect(side).not.toBeNull();
    const c = hub();
    const m: HubModel = c.model();
    expect(m.stairs?.options.map((o) => o.id)).toEqual(['main', 'side']);
    expect(m.stairs?.chosen).toBe('main');
    expect(c.routeTaken).toBeUndefined();
    const picked = c.handle({ type: 'chooseStairs', id: 'side' });
    expect(picked.stairs?.chosen).toBe('side');
    expect(picked.nextThemeName).toBe(picked.stairs?.options[1]?.themeName);
    expect(c.routeTaken).toEqual(side);
    expect(c.saveState.fork).toBe(true);
    expect(c.handle({ type: 'chooseStairs', id: 'main' }).nextThemeName).toBe(m.nextThemeName);
    expect(c.routeTaken).toBeUndefined();
    expect(c.saveState.fork).toBeUndefined();
  });

  it('a hub save reopens with the same stairs picked, and the title names that floor', () => {
    const h = makeHarness();
    writeSave(h.storage, { ...run(), hub: { cleared: CLEARED, levelTaken: false, fork: true } });
    const saved = loadSave(h.storage, 1);
    expect(saved?.hub?.fork).toBe(true);
    expect(hub(undefined, true).model().stairs?.chosen).toBe('side');
  });

  it('the floor entered is the one picked, through a save', async () => {
    const h = makeHarness({ peace: true });
    writeSave(h.storage, { ...run(), route: side ?? [] });
    const back = runFromSave(loadSave(h.storage, 1)!, 1);
    expect(back.route).toEqual(side);
    const s = new FloorSession(h.deps, back, 1);
    await s.enter();
    expect(s.state.plan.theme).toBe(side?.[CLEARED]);
  });

  it('drops a damaged route', () => {
    const h = makeHarness();
    writeSave(h.storage, { ...run(), route: side ?? [] });
    const raw = JSON.parse(h.storage.get(slotKey(1)) as string);
    expect(parseSave(JSON.stringify(raw))?.route).toEqual(side);
    for (const bad of ['x', [], ['crypt'], [...(side ?? []).slice(1), 'toString']]) expect(parseSave(JSON.stringify({ ...raw, route: bad }))?.route).toBeUndefined();
  });

  it('promises only what the floor has', async () => {
    const h = makeHarness({ peace: true });
    const s = new FloorSession(h.deps, { ...run(), route: side ?? [] }, 1);
    await s.enter();
    const o = stairsOption('side', SEED, CLEARED + 1, side?.[CLEARED] ?? 'crypt');
    const st = s.state;
    expect(o.features.includes('Vault')).toBe(st.plan.lock?.kind === 'vault');
    expect(o.features.includes('Locked boss door')).toBe(st.plan.lock?.kind === 'boss');
    const n = Number(o.features.find((f) => /chest/.test(f))?.split(' ')[0] ?? 0);
    expect(st.chests.filter((c) => !c.vault && !c.key && !c.boss).length).toBeLessThanOrEqual(n);
    expect(st.chests.length).toBeGreaterThanOrEqual(n);
    expect(o.foes).not.toBe('');
  });

  it('from the hub to the floor in the real game, and saved with it', async () => {
    const h = makeHarness({ peace: true });
    h.ui.showHub = async (_m: HubModel, onIntent: (i: HubIntent) => HubModel): Promise<void> => {
      onIntent({ type: 'chooseStairs', id: 'side' });
      onIntent({ type: 'descend' });
    };
    const game = new Game(h.deps);
    // A reload in the hub after floor 4: straight back into it.
    void game.playRun({ ...run(), hub: { cleared: CLEARED, levelTaken: true } });
    expect(await until(() => game.session?.entered === true)).toBe(true);
    expect(game.session?.state.depth).toBe(CLEARED + 1);
    expect(game.session?.state.plan.theme).toBe(side?.[CLEARED]);
    expect(loadSave(h.storage, 1)?.route).toEqual(side);
    game.stop();
  });
});
