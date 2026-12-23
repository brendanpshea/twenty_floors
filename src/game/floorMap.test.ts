import { describe, expect, it } from 'vitest';
import type { FloorMapModel } from '../core/types';
import { mapPick, mapView } from '../ui/floorMap';
import type { RunState } from './deps';
import { FloorSession } from './floorSession';
import { floorMapModel } from './floorMap';
import { quickCharacter } from './quickBuild';
import { makeHarness, until } from './testing/fakes';

async function floor(reveal: boolean) {
  const h = makeHarness({ reveal, peace: true });
  const run: RunState = { slot: 1, runSeed: 5, depth: 3, pc: quickCharacter(4), shortRestsLeft: 1 };
  const s = new FloorSession(h.deps, run, 1);
  await s.enter();
  return { h, s };
}

describe('the floor map', () => {
  it('shows only what has been seen', async () => {
    const { s } = await floor(false);
    const st = s.state;
    const m = floorMapModel(st);
    let shown = 0;
    m.cells.forEach((c, i) => {
      if (c) shown++;
      if (c) expect(st.seen[i]).toBeTruthy();
    });
    expect(shown).toBeGreaterThan(10);
    for (const k of m.marks) if (k.kind !== 'companion') expect(st.seen[k.pos.y * m.width + k.pos.x]).toBeTruthy();
    expect(m.marks.filter((k) => k.kind === 'hero')).toHaveLength(1);
    expect(m.marks.some((k) => k.kind === 'unexplored')).toBe(true);
    expect(m.marks.some((k) => k.kind === 'stairs' || k.kind === 'stairsShut')).toBe(false);
  });

  it('marks unopened chests and never a hidden trap', async () => {
    const { s } = await floor(true);
    const st = s.state;
    const count = (kind: string): number => floorMapModel(st).marks.filter((k) => k.kind === kind).length;
    expect(count('chest')).toBe(st.chests.length);
    expect(count('trap')).toBe(st.traps.filter((t) => t.spotted && !t.spent).length);
    if (st.chests[0]) st.chests[0].opened = true;
    expect(count('chest')).toBe(st.chests.length - 1);
  });

  it('pauses the floor while open, then walks to the picked place', async () => {
    const { h, s } = await floor(true);
    const from = { ...s.state.player.pos };
    const to = [1, 2, 3].flatMap((r) => [{ x: from.x + r, y: from.y }, { x: from.x - r, y: from.y }, { x: from.x, y: from.y + r }, { x: from.x, y: from.y - r }]).find((c) => s.state.nav.isWalkable(c));
    let release: (p: FloorMapModel['marks'][number]['pos'] | null) => void = () => undefined;
    h.deps.ui.showMap = () => new Promise((r) => (release = r));
    s.handleIntent({ type: 'openMap' });
    expect(s.canOpenInventory).toBe(false);
    release(to ?? null);
    await until(() => s.state.player.pos.x === to?.x && s.state.player.pos.y === to?.y);
    expect(s.canOpenInventory).toBe(true);
  });
});

describe('map geometry', () => {
  const m: FloorMapModel = { title: '', width: 6, height: 4, yaw: Math.PI / 4, cells: new Uint8Array(24).fill(1), marks: [{ kind: 'chest', pos: { x: 4, y: 1 } }] };
  m.cells[0] = 2;

  it('turns a cell to pixels and back, inside the box', () => {
    const v = mapView(m, 300, 200);
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 6; x++) {
        const p = v.toPx(x + 0.5, y + 0.5);
        expect(p.x > 0 && p.x < 300 && p.y > 0 && p.y < 200).toBe(true);
        const c = v.toCell(p.x, p.y);
        expect(c.x).toBeCloseTo(x + 0.5);
        expect(c.y).toBeCloseTo(y + 0.5);
      }
    }
  });

  it('picks the mark near a tap, else the ground under it, never a wall', () => {
    const v = mapView(m, 300, 200);
    const near = v.toPx(4.5, 1.5);
    expect(mapPick(m, v, near.x + 8, near.y)).toEqual({ x: 4, y: 1 });
    const ground = v.toPx(1.5, 2.5);
    expect(mapPick(m, v, ground.x, ground.y)).toEqual({ x: 1, y: 2 });
    const wall = v.toPx(0.5, 0.5);
    expect(mapPick(m, v, wall.x, wall.y)).toBeNull();
    expect(mapPick(m, v, -200, -200)).toBeNull();
  });
});
