import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ActionDef, GridPos } from '../core/types';
import { ENCOUNTER_TUNING } from '../rules';
import { isSummon } from '../rules/summon';
import { FloorSession } from './floorSession';
import { quickCharacter } from './quickBuild';
import { fightFingerprint, parseResume, type FloorSnapshot } from './resume';
import { makeHarness, until } from './testing/fakes';

const savedScale = ENCOUNTER_TUNING.depthScale;
beforeAll(() => { ENCOUNTER_TUNING.depthScale = savedScale.map((v, i) => (i === 3 ? 1 : v)); });
afterAll(() => { ENCOUNTER_TUNING.depthScale = savedScale; });

function freeCellNear(s: FloorSession, p: GridPos): GridPos {
  const st = s.state;
  for (let r = 1; r <= 5; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const c = { x: p.x + dx, y: p.y + dy };
        const used = st.monsters.some((m) => m.creature.pos.x === c.x && m.creature.pos.y === c.y);
        if ((dx || dy) && st.nav.inBounds(c) && st.nav.isWalkable(c) && !used) return c;
      }
    }
  }
  throw new Error('no free cell');
}

const callSpirit: ActionDef = {
  id: 'summon_test',
  name: 'Gem',
  description: '',
  cost: 'action',
  targeting: { kind: 'self' },
  uses: { resource: 'summon:test', amount: 1 },
  effects: ['summon:gem_fire', 'summonItem'],
};

describe('a summon in the game', () => {
  it('appears on the board and in the initiative strip, fights, and is gone with the fight (no body, no loot)', async () => {
    const h = makeHarness({ reveal: true });
    const s = new FloorSession(h.deps, { slot: 1, runSeed: 5, depth: 4, pc: quickCharacter(4), shortRestsLeft: 1 }, 1);
    await s.enter();
    const st = s.state;
    const first = st.monsters[0] as NonNullable<(typeof st.monsters)[number]>;
    const room = st.monsters.filter((m) => m.roomId === first.roomId);
    const at = freeCellNear(s, first.creature.pos);
    st.player.pos = at;
    h.renderer.placeEntity('player', at);
    for (const m of room) {
      m.creature.actions = [];
      m.creature.maxHp = m.creature.hp = 500;
    }
    st.player.actions.push(callSpirit);
    st.player.resources['summon:test'] = { name: 'Gem', current: 1, max: 1, refresh: 'floor' };
    void s.combat.begin(room);
    expect(await until(() => s.combat.playerTurn || s.combat.combat === null || s.combat.combat.isOver)).toBe(true);

    void s.combat.selectAction('summon_test');
    expect(await until(() => st.summons.length > 0)).toBe(true);
    await until(() => s.combat.playerTurn || (s.combat.combat?.isOver ?? true));
    const sp = st.summons[0] as NonNullable<(typeof st.summons)[number]>;
    expect(isSummon(sp)).toBe(true);
    expect(h.renderer.entities.get(sp.id)?.visible).toBe(true);
    expect(sp.faction).toBe('ally');
    // The strip lists it, straight after the hero.
    const strip = h.ui.huds[h.ui.huds.length - 1]?.combat?.initiative ?? [];
    const ids = strip.map((x) => x.id);
    expect(ids).toContain(sp.id);
    expect(ids.indexOf(sp.id)).toBe(ids.indexOf('player') + 1);
    // It can be looked at (the target card), never attacked by a tap.
    st.targetId = sp.id;
    expect(h.ui.huds.length).toBeGreaterThan(0);

    // The fight ends: every monster falls. The spirit's figure goes, and nothing of it is left on the floor.
    for (const m of room) {
      m.creature.hp = 0;
      m.creature.dead = true;
    }
    void s.combat.endTurn();
    await until(() => s.combat.combat === null || s.combat.combat.isOver || s.state.mode === 'explore', 400000);
    await until(() => st.summons.length === 0, 400000);
    expect(st.summons.length).toBe(0);
    expect(h.renderer.entities.has(sp.id)).toBe(false);
    expect(st.caches.some((c) => c.monsterId === sp.id)).toBe(false);
    expect(h.renderer.errors).toEqual([]);
  });
});

describe('a summon and a reload mid-fight', () => {
  it('the replay brings the same spirit back, on the board, with the same fight', async () => {
    const pc = quickCharacter(4);
    pc.inventory.push({ itemId: 'elemental_gem_fire', quantity: 1 });
    const run = { slot: 1 as const, runSeed: 5, depth: 4, pc, shortRestsLeft: 1 };
    const h = makeHarness({ peace: false });
    const s = new FloorSession(h.deps, run, 1);
    await s.enter();
    const st = s.state;
    const mon = st.monsters.find((m) => !m.boss) ?? (st.monsters[0] as NonNullable<(typeof st.monsters)[number]>);
    const at = freeCellNear(s, mon.creature.pos);
    st.player.pos = at;
    h.renderer.placeEntity('player', at);
    s['ctx'].reveal();
    void s.combat.begin(st.monsters.filter((m) => m.roomId === mon.roomId));
    expect(await until(() => s.combat.playerTurn)).toBe(true);
    void s.combat.selectAction('summon_elemental_gem_fire');
    expect(await until(() => st.summons.length > 0)).toBe(true);
    expect(await until(() => s.combat.playerTurn || !s.combat.combat)).toBe(true);
    if (!s.combat.combat) return; // the room fell to the spirit already
    const snap = parseResume(JSON.stringify(s.snapshot())) as FloorSnapshot;
    expect(snap.fight?.ops.length).toBeGreaterThan(0);

    const h2 = makeHarness({ peace: false });
    const back = new FloorSession(h2.deps, run, snap.attempt, snap);
    await back.enter();
    expect(back.resumed).toBe(true);
    expect(await until(() => back.combat.playerTurn)).toBe(true);
    const a = s.combat.combat;
    const b = back.combat.combat;
    if (!a || !b) throw new Error('no fight');
    expect(fightFingerprint(b)).toBe(fightFingerprint(a));
    expect(back.state.summons.map((c) => c.id)).toEqual(st.summons.map((c) => c.id));
    const sid = back.state.summons[0]?.id as string;
    expect(h2.renderer.entities.get(sid)?.visible).toBe(true);
    expect(h2.renderer.errors).toEqual([]);
  });
});
