import { describe, expect, it } from 'vitest';
import type { RunStats, SaveSlot } from '../core/types';
import { Game, bestItemOf, victorySummary } from './game';
import { addVictory, describeSlots, loadSave, loadVictories, parseSave, runFromSave, writeSave } from './save';
import { quickCharacter } from './quickBuild';
import { slotKey, victoriesKey } from './deps';
import { makeHarness } from './testing/fakes';
import { playTimeLabel } from '../ui/screens';

async function winRun(seed: number, victory: ('new' | 'title')[]) {
  const h = makeHarness({ autoplay: true, headless: true, floors: 2, seed }, { victory });
  const pc = quickCharacter(1);
  pc.maxHp = pc.hp = 400;
  const game = new Game(h.deps);
  const end = await Promise.race([game.playRun({ slot: 2, runSeed: seed, depth: 1, pc, shortRestsLeft: 1 }), new Promise<string>((r) => setTimeout(() => r('timeout'), 30000))]);
  game.stop();
  return { h, end };
}

describe('victory', () => {
  it('clearing the last floor shows the summary, ends the run, deletes its save and raises the slot tally', async () => {
    let done = false;
    for (let seed = 1; seed <= 6 && !done; seed++) {
      const { h, end } = await winRun(seed, ['title']);
      if (end !== 'victory') continue;
      done = true;
      expect(h.ui.victories).toBe(1);
      const info = h.ui.victoryInfos[0]!;
      expect(info.floorsCleared).toBe(2);
      const s = info.summary!;
      expect(s.hero.length).toBeGreaterThan(0);
      expect(s.className.length).toBeGreaterThan(0);
      expect(s.speciesName.length).toBeGreaterThan(0);
      expect(s.victories).toBe(1);
      expect(s.floorsCleared).toBe(2);
      expect(s.firstTryFloors).toBeLessThanOrEqual(2);
      expect(s.deaths).toBeGreaterThanOrEqual(0);
      // The run is over: no save to resume, the tally persists on its own key.
      expect(loadSave(h.storage, 2 as SaveSlot)).toBeNull();
      expect(h.storage.get(slotKey(2))).toBeNull();
      expect(loadVictories(h.storage, 2 as SaveSlot)).toBe(1);
      expect(h.storage.get(victoriesKey(2))).toBe('1');
      const view = describeSlots(h.storage)[1]!;
      expect(view.state).toBe('empty');
      expect(view.victories).toBe(1);
    }
    expect(done).toBe(true);
  }, 120_000);

  it('"Start a new run" on the victory screen ends the run with "again"', async () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { end } = await winRun(seed, ['new']);
      if (end === 'timeout') continue;
      if (end === 'again') return;
    }
    throw new Error('no run reached the victory screen');
  }, 120_000);

  it('a save marked as a finished run is never resumed', () => {
    const h = makeHarness({});
    const pc = quickCharacter(5);
    writeSave(h.storage, { slot: 1, runSeed: 3, depth: 20, pc, shortRestsLeft: 1 });
    const raw = JSON.parse(h.storage.get(slotKey(1))!) as Record<string, unknown>;
    expect(parseSave(JSON.stringify(raw))).not.toBeNull();
    raw['victory'] = true;
    expect(parseSave(JSON.stringify(raw))).toBeNull();
  });

  it('the run counters survive a save, a damaged block is dropped, not fatal', () => {
    const h = makeHarness({});
    const pc = quickCharacter(5);
    const stats: RunStats = { deaths: 3, retried: [4, 9], playMs: 123456 };
    writeSave(h.storage, { slot: 1, runSeed: 3, depth: 6, pc, shortRestsLeft: 1, stats });
    const save = loadSave(h.storage, 1)!;
    expect(save.stats).toEqual(stats);
    expect(runFromSave(save, 1).stats).toEqual(stats);
    const raw = JSON.parse(h.storage.get(slotKey(1))!) as Record<string, unknown>;
    raw['stats'] = { deaths: 'many' };
    const damaged = parseSave(JSON.stringify(raw));
    expect(damaged).not.toBeNull();
    expect(damaged!.stats).toBeUndefined();
  });

  it('the tally adds up per slot and survives deleting the hero', () => {
    const h = makeHarness({});
    expect(addVictory(h.storage, 1)).toBe(1);
    expect(addVictory(h.storage, 1)).toBe(2);
    expect(loadVictories(h.storage, 2)).toBe(0);
    expect(describeSlots(h.storage)[0]!.victories).toBe(2);
    expect(describeSlots(h.storage)[2]!.victories).toBeUndefined();
  });

  it('the summary: floors cleared first try, best item, dragon', () => {
    const pc = quickCharacter(20);
    const s = victorySummary(pc, undefined, { deaths: 4, retried: [5, 5, 12], playMs: 3_600_000 }, 20, 'Blue', 3);
    expect(s.firstTryFloors).toBe(18);
    expect(s.deaths).toBe(4);
    expect(s.dragon).toBe('Blue');
    expect(s.victories).toBe(3);
    expect(s.playMs).toBe(3_600_000);
    expect(s.gold).toBe(pc.gold);
    expect(bestItemOf(pc)).toEqual(s.bestItem);
    expect(playTimeLabel(3_600_000 + 12 * 60_000)).toBe('1 h 12 min');
    expect(playTimeLabel(47 * 60_000)).toBe('47 min');
  });
});
