import { describe, expect, it } from 'vitest';
import { floorEpitaph } from '../data/monsterLore';
import { buildBossIntro } from './bossIntro';
import { FloorSession } from './floorSession';
import { quickCharacter } from './quickBuild';
import { makeHarness } from './testing/fakes';

async function enterFloor(depth: number, seed: number) {
  const h = makeHarness({ reveal: true, depth, seed });
  const s = new FloorSession(h.deps, { slot: 1, runSeed: seed, depth, pc: quickCharacter(depth), shortRestsLeft: 1 }, 1);
  await s.enter();
  return { h, s, ep: h.ui.epitaphs[h.ui.epitaphs.length - 1] };
}

describe('floor epitaph', () => {
  it('shows the boss quote on arrival, the same one every time for the same floor', async () => {
    const a = await enterFloor(8, 3);
    const bossId = a.s.state.monsters.find((m) => m.boss)?.creature.defId;
    expect(a.ep).toBeDefined();
    expect(a.ep).toEqual(floorEpitaph(bossId, a.s.state.plan.seed));
    const b = await enterFloor(8, 3);
    expect(b.ep).toEqual(a.ep);
  });

  it('puts the same epitaph on the boss intro card', async () => {
    const { s, ep } = await enterFloor(8, 3);
    const boss = s.state.monsters.find((m) => m.boss);
    if (!boss) throw new Error('no boss');
    // The card shows the translation only (the original lives in the inspect panel).
    expect(buildBossIntro(s.state, boss).epitaph).toEqual(ep && { text: ep.text, attribution: ep.attribution });
  });
});
