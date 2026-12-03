import { describe, expect, it } from 'vitest';
import { newCompanionState } from '../rules';
import type { RunState } from './deps';
import { FloorSession } from './floorSession';
import { quickCharacter } from './quickBuild';
import { parseResume } from './resume';
import type { FloorSnapshot } from './resume';
import { makeHarness } from './testing/fakes';

function run(seed: number): RunState {
  return { slot: 1, runSeed: seed, depth: 6, pc: quickCharacter(6), shortRestsLeft: 1, companion: newCompanionState('blink_dog', 6) };
}

async function enter(seed: number, resume: FloorSnapshot | null = null): Promise<FloorSession> {
  const s = new FloorSession(makeHarness({ peace: true }).deps, run(seed), resume?.attempt ?? 1, resume);
  await s.enter();
  return s;
}

describe('attackable objects on a floor', () => {
  it('a floor has some, they block walking, and a broken one stays broken across a resume', async () => {
    let s: FloorSession | undefined;
    for (let seed = 1; seed <= 12 && !s; seed++) {
      const t = await enter(seed);
      if (t.state.objects.length >= 2) s = t;
    }
    expect(s).toBeDefined();
    const st = (s as FloorSession).state;
    const first = st.objects[0]!.creature;
    // They are in the way (the hero's paths go around them).
    const blocked = (await import('./floorState')).blockedAt(st);
    expect(blocked(first.pos)).toBe(true);
    // Break one and a second is hurt: the snapshot keeps both.
    first.dead = true;
    first.hp = 0;
    const second = st.objects[1]!.creature;
    second.hp = Math.max(1, second.hp - 1);
    const snap = parseResume(JSON.stringify((s as FloorSession).snapshot())) as FloorSnapshot;
    expect(snap.base.objects?.[0]).toBe(0);
    const again = await enter(st.runSeed, snap);
    expect(again.state.objects[0]!.creature.dead).toBe(true);
    expect((await import('./floorState')).blockedAt(again.state)(first.pos)).toBe(false);
    expect(again.state.objects[1]!.creature.hp).toBe(second.hp);
  });
});
