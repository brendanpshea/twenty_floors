import { describe, expect, it } from 'vitest';
import type { GridPos } from '../core/types';
import { FloorSession } from './floorSession';
import { quickCharacter } from './quickBuild';
import { makeHarness } from './testing/fakes';

function neighbour(s: FloorSession, p: GridPos): GridPos {
  const st = s.state;
  for (let r = 1; r <= 4; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const c = { x: p.x + dx, y: p.y + dy };
        if ((dx || dy) && st.nav.inBounds(c) && st.nav.isWalkable(c) && !st.monsters.some((m) => m.creature.pos.x === c.x && m.creature.pos.y === c.y)) return c;
      }
    }
  }
  throw new Error('no free cell');
}

describe('loot event', () => {
  it('opening a chest emits one event with exactly the gold and items that went into the pack', async () => {
    const h = makeHarness({ reveal: true, peace: true, autoplay: true });
    const before = quickCharacter(3);
    const s = new FloorSession(h.deps, { slot: 1, runSeed: 5, depth: 3, pc: before, shortRestsLeft: 1 }, 1);
    await s.enter();
    const chest = s.state.chests[0]!;
    s.state.player.pos = neighbour(s, chest.pos);
    h.renderer.placeEntity('player', s.state.player.pos);
    await s.explore.openChest(chest.id);

    expect(h.ui.loots).toHaveLength(1);
    const ev = h.ui.loots[0]!;
    expect(ev.source).toBe('chest');
    expect(ev.gold).toBeGreaterThan(0);
    expect(s.state.pc.gold - before.gold).toBeCloseTo(ev.gold, 5);
    for (const it of ev.items) {
      const had = before.inventory.find((x) => x.itemId === it.itemId)?.quantity ?? 0;
      expect(s.state.pc.inventory.find((x) => x.itemId === it.itemId)?.quantity).toBe(had + it.quantity);
    }
    // The log line stays.
    expect(h.ui.hud?.log.some((l) => l.includes(`${ev.gold} gold`))).toBe(true);

    // An opened chest pays once.
    await s.explore.openChest(chest.id);
    expect(h.ui.loots).toHaveLength(1);
  });
});
