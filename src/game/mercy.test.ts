import { describe, expect, it } from 'vitest';
import { flagPool } from '../rules/util';
import { FloorSession } from './floorSession';
import { offerMercy } from './mercy';
import { quickCharacter } from './quickBuild';
import { MONSTERS } from '../data/monsters';
import { canPlead } from '../rules/morale';
import { makeHarness } from './testing/fakes';

async function enter(answers: { ok: boolean; remember: boolean; alt?: boolean }[]) {
  const h = makeHarness({ script: { confirm: answers } } as never);
  const s = new FloorSession(h.deps, { slot: 1, runSeed: 7, depth: 2, pc: quickCharacter(3), shortRestsLeft: 1 }, 1);
  await s.enter();
  h.ui.script.confirm = answers;
  const m = s.state.monsters.find((x) => !x.boss)!;
  m.creature.defId = MONSTERS.find((d) => d.id === 'bandit')!.id;
  Object.assign(m.creature, { hp: 0, dead: true });
  m.creature.resources['_fled'] = flagPool('fled');
  expect(canPlead(m.creature)).toBe(true);
  h.ui.confirms.length = 0;
  return { h, s, id: m.creature.id };
}

describe('mercy', () => {
  it('the purse pays once a floor', async () => {
    const { h, s, id } = await enter([{ ok: true, remember: false }]);
    const gold = s.state.pc.gold;
    await offerMercy(s['ctx'], [id]);
    expect(s.state.pc.gold).toBeGreaterThan(gold);
    const after = s.state.pc.gold;
    await offerMercy(s['ctx'], [id]);
    expect(s.state.pc.gold).toBe(after);
    expect(h.ui.confirms).toHaveLength(1);
  });

  it('talk shows every other group on the floor', async () => {
    const { s, id } = await enter([{ ok: false, remember: false, alt: true }]);
    const gold = s.state.pc.gold;
    await offerMercy(s['ctx'], [id]);
    expect(s.state.pc.gold).toBe(gold);
    for (const m of s.state.monsters) if (!m.creature.dead) expect(s.state.scouted.has(m.roomId)).toBe(true);
  });

  it('whoever ran is not drawn again', async () => {
    const { s, id } = await enter([]);
    s.state.seen.fill(1);
    s['ctx'].reveal();
    expect(s.state.entityVisible.get(id)).toBe(false);
  });

  it('nobody begs when nobody fled', async () => {
    const { h, s } = await enter([]);
    await offerMercy(s['ctx'], []);
    expect(h.ui.confirms).toHaveLength(0);
  });
});
