import { describe, expect, it } from 'vitest';
import type { GridPos } from '../core/types';
import { SCOUT, heroStealthProfile, scoutExtra, scoutLine } from '../rules';
import { AGGRO_RANGE } from './explore';
import { FloorSession } from './floorSession';
import { isSeen } from './floorState';
import { quickCharacter } from './quickBuild';
import { makeHarness } from './testing/fakes';

/** SCOUT: passive Perception shows unaware groups early, as silhouettes, with one log line, and no fog is lifted. */
async function enter(wis: number) {
  const h = makeHarness({});
  const s = new FloorSession(h.deps, { slot: 1, runSeed: 7, depth: 2, pc: quickCharacter(3), shortRestsLeft: 1 }, 1);
  await s.enter();
  s.state.pc.build.baseAbilities.wis = wis;
  s.state.seen.fill(0);
  return { h, s };
}

const reveal = (s: FloorSession): void => (s as unknown as { reveal(): void }).reveal();
const heard = (s: FloorSession): string[] => s.state.log.filter((l) => l.startsWith('You hear'));

/** A walkable cell `steps` path-steps from the monster (through open cells only), or undefined. */
function cellAtSteps(s: FloorSession, target: GridPos, lo: number, hi: number): GridPos[] {
  const st = s.state;
  const out: GridPos[] = [];
  for (let y = 0; y < st.nav.height; y++) {
    for (let x = 0; x < st.nav.width; x++) {
      const p = { x, y };
      if (!st.nav.isWalkable(p) || st.plan.roomIds[y * st.plan.width + x] === st.monsters[0]?.roomId) continue;
      const path = st.nav.findPath(p, target, { maxCost: hi + 1 });
      if (path && path.length >= lo && path.length <= hi) out.push(p);
    }
  }
  return out;
}

describe('Scout range from passive Perception', () => {
  it('is AGGRO_RANGE plus how far passive Perception is above 12 (clamped), passive Perception only', async () => {
    expect([8, 12, 14, 20, 40].map(scoutExtra)).toEqual([0, 0, 2, 8, 12]);
    const { s } = await enter(10);
    const low = heroStealthProfile(s.state.pc).passivePerception;
    s.state.pc.build.baseAbilities.wis = 20;
    expect(heroStealthProfile(s.state.pc).passivePerception).toBeGreaterThan(low);
  });
});

describe('Scout silhouettes', () => {
  it('shows an unaware group within range by path as silhouettes, once, with the log line, and no fog reveal', async () => {
    const { h, s } = await enter(20);
    const st = s.state;
    const extra = scoutExtra(heroStealthProfile(st.pc).passivePerception);
    expect(extra).toBeGreaterThan(0);
    const mon = st.monsters[0]!;
    const group = st.monsters.filter((m) => m.roomId === mon.roomId);
    const spots = cellAtSteps(s, mon.creature.pos, AGGRO_RANGE + 1, AGGRO_RANGE + extra);
    let spot: GridPos | undefined;
    for (const p of spots) {
      st.player.pos = p;
      st.seen.fill(0);
      reveal(s);
      if (!group.some((m) => isSeen(st, m.creature.pos))) {
        spot = p;
        break;
      }
    }
    expect(spot, 'a spot in scout range but out of sight').toBeDefined();
    st.player.pos = spot as GridPos;
    st.seen.fill(0);
    // (the search above already announced the group at this spot)
    const line = scoutLine(group.map((m) => m.creature.name), group.some((m) => m.boss));
    expect(heard(s).filter((l) => l === line)).toHaveLength(1);
    expect(line).toMatch(/^You hear .* ahead\.$/);
    const before = heard(s).length;
    reveal(s);
    reveal(s);
    expect(heard(s).length).toBe(before);
    for (const m of group) {
      const e = h.renderer.entities.get(m.creature.id)!;
      expect(e.visible).toBe(true);
      expect(e.silhouette).toBe(SCOUT.veil);
      // The fog itself is not lifted: the monster's cell stays unseen.
      expect(isSeen(st, m.creature.pos)).toBe(false);
      expect(h.renderer.revealed[m.creature.pos.y * st.plan.width + m.creature.pos.x]).toBe(0);
    }
    // Walking away and back does not announce it again.
    st.player.pos = st.plan.entrance;
    reveal(s);
    st.player.pos = spot as GridPos;
    reveal(s);
    expect(heard(s).length).toBe(before);
  });

  it('shows nothing beyond the range, and nothing through a wall (path distance, not straight distance)', async () => {
    const { h, s } = await enter(20);
    const st = s.state;
    const extra = scoutExtra(heroStealthProfile(st.pc).passivePerception);
    const mon = st.monsters[0]!;
    const far = cellAtSteps(s, mon.creature.pos, AGGRO_RANGE + extra + 1, AGGRO_RANGE + extra + 6);
    expect(far.length).toBeGreaterThan(0);
    st.player.pos = far[0] as GridPos;
    st.seen.fill(0);
    const before = heard(s).length;
    reveal(s);
    expect(heard(s).length).toBe(before);
    expect(h.renderer.entities.get(mon.creature.id)?.silhouette).toBeUndefined();
  });

  it('a low passive Perception adds no range: nothing is heard at AGGRO_RANGE + 1', async () => {
    const { s } = await enter(8);
    const st = s.state;
    expect(scoutExtra(heroStealthProfile(st.pc).passivePerception)).toBe(0);
    const mon = st.monsters[0]!;
    const spots = cellAtSteps(s, mon.creature.pos, AGGRO_RANGE + 1, AGGRO_RANGE + 2);
    st.player.pos = spots[0] as GridPos;
    st.seen.fill(0);
    reveal(s);
    expect(heard(s)).toEqual([]);
  });

  it('a silhouette gives way to the monster once it is really seen', async () => {
    const { h, s } = await enter(20);
    const st = s.state;
    const mon = st.monsters[0]!;
    st.scouted.add(mon.roomId);
    st.player.pos = { ...mon.creature.pos };
    st.seen.fill(0);
    reveal(s);
    expect(isSeen(st, mon.creature.pos)).toBe(true);
    expect(st.ghosted.has(mon.creature.id)).toBe(false);
    expect(h.renderer.entities.get(mon.creature.id)?.visible).toBe(true);
  });
});
