import { describe, expect, it } from 'vitest';
import type { Creature, GridPos, HudModel, ThemeId } from '../core/types';
import { newCompanionState } from '../rules';
import { FloorSession } from './floorSession';
import { objectBadge, syncObjectMarks } from './objectMarks';
import { quickCharacter } from './quickBuild';
import { parseResume } from './resume';
import type { FloorSnapshot } from './resume';
import { makeHarness, until } from './testing/fakes';

/** A fight in the room of the first object of this kind, the hero `dist` cells from it (and the companion beside the hero). */
async function scene(seed: number, depth: number, theme: ThemeId, kind: string, dist = 1) {
  const h = makeHarness({ reveal: true, depth, seed, theme });
  const pc = quickCharacter(depth);
  pc.maxHp = pc.hp = 3000;
  const s = new FloorSession(h.deps, { slot: 1, runSeed: seed, depth, pc, shortRestsLeft: 1, companion: newCompanionState('blink_dog', pc.level) }, 1);
  await s.enter();
  const st = s.state;
  const o = st.objects.find((q) => q.creature.defId === kind);
  if (!o) throw new Error(`no ${kind} on seed ${seed}`);
  const mons = st.monsters.filter((m) => m.roomId === o.roomId && !m.creature.dead);
  const free = (c: GridPos): boolean => st.nav.isWalkable(c) && !st.objects.some((q) => q.creature.pos.x === c.x && q.creature.pos.y === c.y) && !mons.some((m) => m.creature.pos.x === c.x && m.creature.pos.y === c.y);
  const ring = (r: number): GridPos[] => {
    const out: GridPos[] = [];
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) if (Math.max(Math.abs(dx), Math.abs(dy)) === r) out.push({ x: o.creature.pos.x + dx, y: o.creature.pos.y + dy });
    return out.filter(free);
  };
  const spot = ring(dist)[0] as GridPos;
  st.player.pos = spot;
  h.renderer.placeEntity('player', spot);
  void s.combat.begin(mons);
  expect(await until(() => s.combat.playerTurn, 60000)).toBe(true);
  return { h, s, st, obj: o.creature, spot };
}

const key = (p: GridPos): string => `${p.x},${p.y}`;

describe('the blast preview of a volatile object', () => {
  it('hovering a keg while aiming marks its square, the hero and the companion as danger, and the prompt names them', async () => {
    const f = await scene(1, 5, 'warrens', 'powder_keg');
    await f.s.combat.selectAction('atk_longsword');
    expect(f.s.combat.targetableIds).toContain(f.obj.id);
    f.s.combat.hover({ cell: f.obj.pos, entityId: f.obj.id });
    const marks = f.h.renderer.highlights;
    const area = marks.filter((m) => m.style === 'area' || m.style === 'danger');
    expect(area.length).toBeGreaterThan(10);
    expect(area.some((m) => m.style === 'area')).toBe(true);
    expect(marks.find((m) => key(m.pos) === key(f.st.player.pos))?.style).toBe('danger');
    expect(f.st.prompt).toMatch(/in the blast/);
    expect(f.st.prompt).toMatch(/^Powder keg: You/);
    const hud = f.h.ui.huds[f.h.ui.huds.length - 1] as HudModel;
    expect(hud.target?.description).toMatch(/Powder keg: explodes, fire, 2 squares/);
  });

  it('hovering a keg without aiming (a plain look) shows the blast too, and moving off clears it', async () => {
    const f = await scene(1, 5, 'warrens', 'powder_keg');
    f.s.combat.hover({ cell: f.obj.pos, entityId: f.obj.id });
    expect(f.h.renderer.highlights.some((m) => m.style === 'danger' || m.style === 'area')).toBe(true);
    f.s.combat.hover({ cell: f.spot, entityId: null });
    expect(f.h.renderer.highlights.some((m) => m.style === 'area')).toBe(false);
  });

  it('a first tap on a keg with a friend in its blast only shows it; the second tap breaks it', async () => {
    const f = await scene(1, 5, 'warrens', 'powder_keg');
    await f.s.combat.selectAction('atk_longsword');
    f.st.targetId = null;
    await f.s.combat.tap({ cell: f.obj.pos, entityId: f.obj.id });
    expect(f.obj.dead).toBe(false);
    expect(f.st.targetId).toBe(f.obj.id);
    await f.s.combat.tap({ cell: f.obj.pos, entityId: f.obj.id });
    expect(f.obj.hp).toBeLessThan(f.obj.maxHp);
  });
});

describe('object badges', () => {
  it('objectBadge: countdown, will-hatch, lock, anchor; none for volatile and hidden ones', () => {
    const mk = (cls: string, hp = 5): Creature => ({ dead: false, hp, object: { cls, kind: 'x', tip: '' } }) as unknown as Creature;
    expect(objectBadge(mk('hatching'), 2)).toBe('hatch:2');
    expect(objectBadge(mk('hatching'), 0)).toBe('hatch:1');
    expect(objectBadge(mk('hatching'))).toBe('hatch:!');
    expect(objectBadge(mk('sealed'))).toBe('seal');
    expect(objectBadge(mk('anchor'))).toBe('anchor');
    expect(objectBadge(mk('volatile'))).toBeNull();
    expect(objectBadge(mk('hidden'))).toBeNull();
    expect(objectBadge(mk('sealed', 0))).toBeNull();
  });

  it('a hatching sac carries its countdown into the fight and loses the badge when broken', async () => {
    const f = await scene(3, 6, 'fungal', 'egg_sac', 3);
    expect(f.h.renderer.badges.get(f.obj.id)).toBe('hatch:3');
    f.obj.dead = true;
    f.obj.hp = 0;
    syncObjectMarks(f.st, f.s.combat.combat, f.h.renderer);
    expect(f.h.renderer.badges.has(f.obj.id)).toBe(false);
  });

  it('a sealed sarcophagus shows a lock and its tooltip says it is sealed; a hidden one shows nothing', async () => {
    const f = await scene(2, 5, 'crypt', 'sarcophagus', 3);
    expect(f.h.renderer.badges.get(f.obj.id)).toBe('seal');
    f.s.combat.hover({ cell: f.obj.pos, entityId: f.obj.id });
    expect((f.h.ui.huds[f.h.ui.huds.length - 1] as HudModel).target?.description).toMatch(/sealed/);
    const g = await scene(6, 17, 'crypt', 'plain_sarcophagus', 3);
    expect(g.h.renderer.badges.has(g.obj.id)).toBe(false);
    g.s.combat.hover({ cell: g.obj.pos, entityId: g.obj.id });
    const target = (g.h.ui.huds[g.h.ui.huds.length - 1] as HudModel).target;
    expect(target?.name).toBe('Sarcophagus');
    expect(target?.description).toBeUndefined();
  });
});

describe('a broken object', () => {
  it('leaves its own decal where it stood, and a resumed floor leaves it again', async () => {
    const f = await scene(1, 5, 'warrens', 'powder_keg');
    await f.s.playback.play([{ type: 'object', fx: 'broken', creatureId: f.obj.id, kind: 'powder_keg', cls: 'volatile', text: f.obj.name, at: f.obj.pos }]);
    expect(f.h.renderer.decals).toEqual([{ id: 'broken_keg', at: f.obj.pos }]);
    // A floor entered and saved with the keg broken (no fight in progress).
    const h1 = makeHarness({ reveal: true, depth: 5, seed: 1, theme: 'warrens', peace: true });
    const first = new FloorSession(h1.deps, { slot: 1, runSeed: 1, depth: 5, pc: quickCharacter(5), shortRestsLeft: 1 }, 1);
    await first.enter();
    const keg = first.state.objects.find((q) => q.creature.defId === 'powder_keg')!.creature;
    keg.dead = true;
    keg.hp = 0;
    const snap = parseResume(JSON.stringify(first.snapshot())) as FloorSnapshot;
    const h2 = makeHarness({ reveal: true, depth: 5, seed: 1, theme: 'warrens', peace: true });
    const again = new FloorSession(h2.deps, { slot: 1, runSeed: 1, depth: 5, pc: quickCharacter(5), shortRestsLeft: 1 }, snap.attempt, snap);
    await again.enter();
    expect(h2.renderer.decals).toContainEqual({ id: 'broken_keg', at: keg.pos });
  });
});
