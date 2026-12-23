import { describe, expect, it } from 'vitest';
import type { GridPos, PuzzleResult } from '../core/types';
import { setInput } from '../input/device';
import type { RunState } from './deps';
import { blockedAt } from './floorState';
import { FloorSession } from './floorSession';
import { quickCharacter } from './quickBuild';
import { makeHarness, until } from './testing/fakes';

/** Moments where the floor must hold still, or must not decide for the player. */

const solved: PuzzleResult = { outcome: 'solved', grade: 'silver', seconds: 30, mistakes: 0, hintsUsed: 0, moves: 0 };

async function floor(depth = 3) {
  const h = makeHarness({ reveal: true, peace: true }, { puzzle: [solved] });
  const run: RunState = { slot: 1, runSeed: 5, depth, pc: quickCharacter(3), shortRestsLeft: 1, help: 'standard' };
  const s = new FloorSession(h.deps, run, 1);
  await s.enter();
  return { h, s };
}

const same = (a: GridPos, b: GridPos): boolean => a.x === b.x && a.y === b.y;

/** Free cells next to a cell. */
function around(s: FloorSession, p: GridPos): GridPos[] {
  const st = s.state;
  const out: GridPos[] = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const c = { x: p.x + dx, y: p.y + dy };
      if ((dx || dy) && st.nav.inBounds(c) && st.nav.isWalkable(c) && !blockedAt(st)(c)) out.push(c);
    }
  }
  return out;
}

describe('while a chest lid opens', () => {
  it('the floor takes no input, and the chest is not yet marked opened (a reload would lose the loot)', async () => {
    const { h, s } = await floor();
    const st = s.state;
    const chest = st.chests.find((c) => !c.vault) as (typeof st.chests)[number];
    const at = around(s, chest.pos)[0] as GridPos;
    st.player.pos = { ...at };
    const gold = st.pc.gold;
    let release: () => void = () => undefined;
    const lid = new Promise<void>((r) => (release = r));
    const play = h.renderer.playAnim.bind(h.renderer);
    h.renderer.playAnim = (id, anim, opts) => (id === chest.id ? lid : play(id, anim, opts));
    // The guard's own time limit must not win the race in this test.
    h.deps.delay = (ms) => (ms === 1500 ? new Promise(() => undefined) : Promise.resolve());
    const opening = s.explore.openChest(chest.id);
    expect(await until(() => s.explore.resting)).toBe(true);
    expect(s.captureBase().opened).not.toContain(chest.id);
    await s.explore.tap({ entityId: null, cell: around(s, at)[0] as GridPos });
    expect(st.player.pos).toEqual(at);
    release();
    await opening;
    expect(chest.opened).toBe(true);
    expect(st.pc.gold).toBeGreaterThan(gold);
    expect(s.explore.resting).toBe(false);
  });
});

describe('the open stairs', () => {
  it('are taken only by a walk to them, not by one that crosses them', async () => {
    const { s } = await floor();
    const st = s.state;
    st.stairsOpen = true;
    const exit = st.plan.exit;
    st.traps.length = 0;
    // Make the stairs the only way between two of their neighbours.
    const cells = around(s, exit);
    let pair: [GridPos, GridPos] | null = null;
    for (const a of cells) for (const b of cells) if (!pair && Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) > 1) pair = [a, b];
    const [from, to] = pair as unknown as [GridPos, GridPos];
    st.player.pos = { ...from };
    const real = st.nav.findPath.bind(st.nav);
    st.nav.findPath = (a, b, o) => (same(b, to) ? (same(a, exit) ? [to] : [exit, to]) : real(a, b, o));
    await s.explore.walkToCell(to);
    expect(st.finished).toBe(false);
    expect(st.player.pos).toEqual(to);
    st.chests.length = 0;
    await s.explore.walkToCell(exit);
    expect((await s.outcome).type).toBe('cleared');
  });
});

describe('the turn', () => {
  it('stays open while the action is unspent, with no movement left and nobody in reach (Dash and Dodge are still there)', async () => {
    const { s } = await floor();
    const st = s.state;
    const mon = st.monsters[0] as (typeof st.monsters)[number];
    void s.combat.begin([mon]);
    expect(await until(() => s.combat.playerTurn)).toBe(true);
    const combat = s.combat.combat as NonNullable<typeof s.combat.combat>;
    Object.defineProperty(combat, 'turn', { value: { ...combat.turn, movementLeft: 0, actionUsed: false } });
    combat.validTargets = () => [];
    expect(s.combat.hasUsefulOptions()).toBe(true);
  });
});

describe('prompts', () => {
  it('speak of clicking to a mouse player', async () => {
    const { s } = await floor();
    const ctx = (s as unknown as { ctx: { prompt(t: string): void } }).ctx;
    setInput('mouse', null);
    ctx.prompt('Tap to try the lock.');
    expect(s.state.prompt).toBe('Click to try the lock.');
    setInput('touch', null);
    ctx.prompt('Tap to try the lock.');
    expect(s.state.prompt).toBe('Tap to try the lock.');
  });
});
