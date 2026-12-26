import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { GridPos } from '../core/types';
import { newCompanionState } from '../rules';
import type { ObjectivePlan } from '../rules/objectives';
import type { RunState } from './deps';
import { PARLEY_CONTROL } from '../rules/parley';
import { FloorSession } from './floorSession';
import { quickCharacter } from './quickBuild';
import { fightFingerprint, parseResume } from './resume';
import type { FloorSnapshot } from './resume';
import { makeHarness, until } from './testing/fakes';
import type { Harness } from './testing/fakes';

// These tests search seeded floors for a particular fight; parley swaps a talker in as the key carrier on some floors and so changes which fights exist. Pinned off here.
beforeAll(() => { PARLEY_CONTROL.mode = 'off'; });
afterAll(() => { PARLEY_CONTROL.mode = 'auto'; });

function run(runSeed: number, depth: number): RunState {
  return { slot: 1, runSeed, depth, pc: quickCharacter(depth), shortRestsLeft: 1, companion: newCompanionState('blink_dog', depth) };
}

async function enter(runSeed: number, depth: number, resume: FloorSnapshot | null = null, h: Harness = makeHarness({ peace: false })) {
  const s = new FloorSession(h.deps, run(runSeed, depth), resume?.attempt ?? 1, resume);
  await s.enter();
  return { h, s };
}

/** The first run seed whose floor at this depth has an objective of the kind. */
async function find(depth: number, kind: ObjectivePlan['kind']): Promise<{ seed: number; roomId: number }> {
  for (let seed = 1; seed <= 60; seed++) {
    const { s } = await enter(seed, depth);
    for (const [roomId, p] of s.state.objectives) if (p.kind === kind) return { seed, roomId };
  }
  throw new Error(`no ${kind} floor found at depth ${depth}`);
}

function freeCellNear(s: FloorSession, p: GridPos): GridPos {
  const st = s.state;
  for (let r = 2; r <= 8; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const c = { x: p.x + dx, y: p.y + dy };
        const used = st.monsters.some((m) => m.creature.pos.x === c.x && m.creature.pos.y === c.y);
        if (st.nav.inBounds(c) && st.nav.isWalkable(c) && !used && st.plan.roomIds[c.y * st.plan.width + c.x] === st.plan.roomIds[p.y * st.plan.width + p.x]) return c;
      }
    }
  }
  throw new Error('no free cell');
}

async function startFight(seed: number, depth: number, roomId: number) {
  const { h, s } = await enter(seed, depth);
  const st = s.state;
  const members = st.monsters.filter((m) => m.roomId === roomId);
  const at = freeCellNear(s, members[0]!.creature.pos);
  st.player.pos = at;
  h.renderer.placeEntity('player', at);
  s['ctx'].reveal();
  void s.combat.begin(members);
  expect(await until(() => s.combat.playerTurn)).toBe(true);
  return { h, s };
}

describe('fight objectives in the game', () => {
  it('a floor has them from floor 3, the same on every build of it, and none before', async () => {
    const a = await enter(7, 4);
    const b = await enter(7, 4);
    expect([...b.s.state.objectives.entries()]).toEqual([...a.s.state.objectives.entries()]);
    const early = await enter(7, 2);
    expect(early.s.state.objectives.size).toBe(0);
  });

  it('a ritual fight opens with its chip and a line, and a rebuilt fight is the same fight', async () => {
    const { seed, roomId } = await find(8, 'ritual');
    const { s } = await startFight(seed, 8, roomId);
    const combat = s.combat.combat!;
    expect(combat.objective?.kind).toBe('ritual');
    expect(combat.objective?.chip).toMatch(/^Ritual 0\/3$/);
    expect(s.state.log.some((l) => l.includes('Stop the chant!'))).toBe(true);
    await s.combat.autoAct();
    expect(await until(() => s.combat.playerTurn || !s.combat.combat)).toBe(true);
    if (!s.combat.combat) return;
    const snap = parseResume(JSON.stringify(s.snapshot())) as FloorSnapshot;
    const { s: back } = await enter(seed, 8, snap);
    expect(back.resumed).toBe(true);
    expect(await until(() => back.combat.playerTurn)).toBe(true);
    expect(fightFingerprint(back.combat.combat!)).toBe(fightFingerprint(s.combat.combat!));
    expect(back.combat.combat!.objective?.chip).toBe(s.combat.combat!.objective?.chip);
  }, 60_000);

  it('an alarm fight names its runner; the neighbours stay in their room until the gong rings', async () => {
    let found: Awaited<ReturnType<typeof startFight>> | null = null;
    let roomId = -1;
    for (let seed = 1; seed <= 300 && !found; seed++) {
      const probe = await enter(seed, 4);
      for (const [id, p] of probe.s.state.objectives) {
        if (p.kind !== 'alarm' || p.lookouts) continue;
        const f = await startFight(seed, 4, id);
        if (f.s.combat.combat?.objective?.kind === 'alarm') {
          found = f;
          roomId = id;
          break;
        }
      }
    }
    if (!found) throw new Error('no alarm fight found');
    const { s } = found;
    const combat = s.combat.combat!;
    expect(combat.objective?.kind).toBe('alarm');
    expect(s.state.log.some((l) => l.includes('runs for the gong!'))).toBe(true);
    const plan = s.state.objectives.get(roomId) as Extract<ObjectivePlan, { kind: 'alarm' }>;
    const neighbours = s.state.monsters.filter((m) => m.roomId === plan.joinRoom);
    expect(neighbours.length).toBeGreaterThan(0);
    expect(combat.creatures().some((c) => neighbours.some((m) => m.creature === c))).toBe(false);
  }, 60_000);
});
