import { describe, expect, it } from 'vitest';
import type { GridPos } from '../core/types';
import { SPOTTED_AGGRO_RANGE } from './explore';
import { FloorSession } from './floorSession';
import { blockedAt } from './floorState';
import { cellDistance } from './fog';
import { quickCharacter } from './quickBuild';
import { makeHarness, until } from './testing/fakes';

async function enterFloor() {
  const h = makeHarness();
  const s = new FloorSession(h.deps, { slot: 1, runSeed: 2, depth: 1, pc: quickCharacter(1), shortRestsLeft: 1 }, 1);
  await s.enter();
  s.state.revealAll = true;
  return { h, s };
}

/** Cell at path/LOS distance `d` from `from`, outside the monster's own room if possible. */
function cellAt(s: FloorSession, from: GridPos, d: number): GridPos | undefined {
  const st = s.state;
  for (let dy = -d; dy <= d; dy++)
    for (let dx = -d; dx <= d; dx++) {
      const c = { x: from.x + dx, y: from.y + dy };
      if (cellDistance(c, from) !== d || !st.nav.isWalkable(c) || blockedAt(st)(c)) continue;
      if (st.nav.hasLineOfSight(c, from) && st.nav.findPath(c, from, { maxCost: d }) !== null) return c;
    }
  return undefined;
}

describe('spotted hostiles', () => {
  it('pull a fight from beyond the old range, but not beyond the spotted range', async () => {
    const { s } = await enterFloor();
    const st = s.state;
    const m = st.monsters[0]!;
    const room = st.plan.rooms.find((r) => r.id !== m.roomId && r.role !== 'entrance');
    st.monsters = [m];
    const far = cellAt(s, m.creature.pos, SPOTTED_AGGRO_RANGE);
    const out = cellAt(s, m.creature.pos, SPOTTED_AGGRO_RANGE + 2);
    expect(room).toBeDefined();
    if (far && st.plan.roomIds[far.y * st.plan.width + far.x] !== m.roomId && st.plan.roomIds[far.y * st.plan.width + far.x] !== st.plan.rooms.find((r) => r.role === 'entrance')?.id) {
      expect(s.explore.combatTrigger(far)).toHaveLength(1);
      st.revealAll = false;
      st.seen.fill(0);
      expect(s.explore.combatTrigger(far)).toBeNull();
    }
    if (out) expect(s.explore.combatTrigger(out)).toBeNull();
  });
});

describe('resting with enemies in view', () => {
  it('long rest at a campfire is refused', async () => {
    const { h, s } = await enterFloor();
    const st = s.state;
    const site = st.restSites[0]!;
    const spot = [-1, 0, 1]
      .flatMap((dy) => [-1, 0, 1].map((dx) => ({ x: site.pos.x + dx, y: site.pos.y + dy })))
      .find((p) => (p.x !== site.pos.x || p.y !== site.pos.y) && st.nav.isWalkable(p) && !blockedAt(st)(p))!;
    st.player.pos = spot;
    const e = h.renderer.entities.get('player');
    if (e) e.pos = spot;
    st.player.hp = 2;
    const m = st.monsters[0]!;
    const near = [-3, -2, 2, 3].map((d) => ({ x: spot.x + d, y: spot.y })).find((c) => st.nav.isWalkable(c) && st.nav.hasLineOfSight(spot, c));
    if (!near) return;
    m.creature.pos = near;
    s.pushHud();
    expect(h.ui.hud?.canLongRest).toBe(false);
    await s.explore.restAt(site.id);
    await until(() => !s.explore.resting);
    expect(site.used).toBe(false);
    expect(st.player.hp).toBe(2);
  });
});
