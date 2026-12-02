import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ActionDef, GridPos } from '../core/types';
import { ENCOUNTER_TUNING, newCompanionState } from '../rules';
import { FloorSession } from './floorSession';
import { quickCharacter } from './quickBuild';
import { makeHarness, until } from './testing/fakes';
import type { Harness } from './testing/fakes';

// These tests replay a seeded floor 4 (its rooms and monsters); pin floor 4's budget scale to the value they were written against.
const savedScale = ENCOUNTER_TUNING.depthScale;
beforeAll(() => { ENCOUNTER_TUNING.depthScale = savedScale.map((v, i) => (i === 3 ? 1 : v)); });
afterAll(() => { ENCOUNTER_TUNING.depthScale = savedScale; });

async function enter(companion: boolean, seed = 5, depth = 4) {
  // Floor 4 of run seed 5 is a fungal floor (pinned: the run plan changes whenever a theme is added to the pool).
  const h = makeHarness({ reveal: true, ...(seed === 5 && depth === 4 ? { depth, theme: 'fungal' as const } : {}) });
  const level = 4;
  const s = new FloorSession(
    h.deps,
    { slot: 1, runSeed: seed, depth, pc: quickCharacter(level), shortRestsLeft: 1, ...(companion ? { companion: newCompanionState('blink_dog', level) } : {}) },
    1,
  );
  await s.enter();
  return { h, s };
}

function freeCellNear(s: FloorSession, p: GridPos): GridPos {
  const st = s.state;
  for (let r = 1; r <= 5; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const c = { x: p.x + dx, y: p.y + dy };
        const used = st.monsters.some((m) => m.creature.pos.x === c.x && m.creature.pos.y === c.y) || (st.companion && st.companion.creature.pos.x === c.x && st.companion.creature.pos.y === c.y);
        if ((dx || dy) && st.nav.inBounds(c) && st.nav.isWalkable(c) && !used) return c;
      }
    }
  }
  throw new Error('no free cell');
}

/** Every monster in the room hits for `dmg` fire damage (never misses): enough to drop a hero held at a few HP. */
const brutal = (dmg: number): ActionDef => ({
  id: 'smash',
  name: 'Smash',
  description: '',
  cost: 'action',
  targeting: { kind: 'creature', melee: true, range: 1 },
  attack: { bonus: 40 },
  damage: [{ dice: String(dmg), type: 'fire' }],
});

async function startFight(s: FloorSession, h: Harness, dmg: number): Promise<void> {
  const st = s.state;
  const first = st.monsters[0] as NonNullable<(typeof st.monsters)[number]>;
  const room = st.monsters.filter((m) => m.roomId === first.roomId);
  const at = freeCellNear(s, first.creature.pos);
  st.player.pos = at;
  h.renderer.placeEntity('player', at);
  for (const m of room) m.creature.actions = [brutal(dmg)];
  void s.combat.begin(room);
  expect(await until(() => s.combat.playerTurn || s.combat.combat === null || s.combat.combat.isOver)).toBe(true);
}

describe('the hero goes down in the game', () => {
  it('shows Down with death save pips, turns pass by themselves, and the fight goes on; the defeat screen waits for a real death', async () => {
    const { h, s } = await enter(true);
    await startFight(s, h, 9);
    const st = s.state;
    // Hold the hero at 3 HP, with a large pool so the blow does not kill outright, and end the turn: the monsters swing.
    delete st.player.resources['lastStand'];
    st.player.maxHp = 60;
    st.player.hp = 3;
    st.shownHp.set('player', 3);
    // A hero-side body next to every monster would draw blows too: the hero is the one they pick (a kill is in reach).
    const fell = until(() => st.player.downed !== undefined || st.finished, 400000);
    void s.combat.endTurn();
    expect(await fell).toBe(true);
    expect(st.player.downed).toBeDefined();
    expect(st.player.hp).toBe(0);
    expect(st.finished).toBe(false);
    const models = h.ui.huds.filter((m) => m.player.down !== undefined);
    expect(models.length).toBeGreaterThan(0);
    expect(models[0]?.player.down).toMatchObject({ successes: 0, failures: 0 });
    // The turn loop keeps going without any input: either it ends (the hero died, or won back up) or it hands the hero back.
    await until(() => s.combat.playerTurn || st.finished || st.player.downed === undefined, 400000);
    const text = h.renderer.floats.map((f) => f.text);
    expect(text.some((t) => /^Save: \d+$/.test(t) || t === 'Down' || t === 'Back on your feet' || t === 'Stable')).toBe(true);
    // The defeat screen appears only on a real death.
    if (st.finished) expect(st.player.dead).toBe(true);
    else expect(st.player.dead).toBe(false);
  });

  it('without a companion the same blow is the defeat', async () => {
    const { h, s } = await enter(false);
    await startFight(s, h, 9);
    const st = s.state;
    delete st.player.resources['lastStand'];
    st.player.maxHp = 60;
    st.player.hp = 3;
    st.shownHp.set('player', 3);
    void s.combat.endTurn();
    expect(await Promise.race([s.outcome, until(() => false, 50000).then(() => null)])).toMatchObject({ type: 'dead' });
    expect(h.ui.huds.every((m) => m.player.down === undefined)).toBe(true);
  });
});
