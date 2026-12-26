import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ENCOUNTER_TUNING, newCompanionState } from '../rules';
import { registerTestClasses, testHero, unregisterTestClasses } from '../rules/testing/halfCasterClass';
import type { RunState } from './deps';
import { slotKey } from './deps';
import { FloorSession } from './floorSession';
import { loadSave } from './save';
import { makeHarness, until } from './testing/fakes';

beforeAll(registerTestClasses);
afterAll(unregisterTestClasses);

// These tests replay a seeded floor 4 (its rooms and monsters); pin floor 4's budget scale to the value they were written against.
const savedScale = ENCOUNTER_TUNING.depthScale;
// The Druid (a support caster that joined the fungal cast later) would change who stands in those rooms: it is kept out of the replay.
const savedMax = ENCOUNTER_TUNING.monsterMaxDepth;
beforeAll(() => {
  ENCOUNTER_TUNING.depthScale = savedScale.map((v, i) => (i === 3 ? 1 : v));
  ENCOUNTER_TUNING.monsterMaxDepth = { ...savedMax, druid: 0 };
});
afterAll(() => {
  ENCOUNTER_TUNING.depthScale = savedScale;
  ENCOUNTER_TUNING.monsterMaxDepth = savedMax;
});

// Floor 4 of run seed 5 is a fungal floor (pinned: the run plan changes whenever a theme is added to the pool).
const FLOOR4 = { depth: 4, theme: 'fungal' as const };

async function enter(level: number, companion = false) {
  const h = makeHarness({ reveal: true, ...FLOOR4 });
  const run: RunState = { slot: 1, runSeed: 5, depth: 4, pc: testHero(level), shortRestsLeft: 1, ...(companion ? { companion: newCompanionState('pseudodragon', level) } : {}) };
  const s = new FloorSession(h.deps, run, 1);
  await s.enter();
  return { h, s };
}

describe('half-caster HUD', () => {
  it('shows slot pips apart from the other resources, and one policy chip per rider', async () => {
    const { h, s } = await enter(5);
    s.pushHud();
    const p = h.ui.hud?.player;
    expect(p?.slots).toEqual([
      { level: 1, current: 4, max: 4 },
      { level: 2, current: 2, max: 2 },
    ]);
    expect(p?.resources.some((r) => /slots/.test(r.name))).toBe(false);
    expect(p?.resources.some((r) => r.name === 'Free Smite')).toBe(true);
    expect(p?.riders?.map((r) => [r.id, r.name, r.policy])).toEqual([['smite', 'Smite', 'smart'], ['mark', "Hunter's Mark", 'smart']]);
    expect(p?.riders?.every((r) => r.hint.length > 20 && r.hint.length < 200)).toBe(true);
  });

  it('a hero without slots or riders has neither', async () => {
    const h = makeHarness({ reveal: true });
    const s = new FloorSession(h.deps, { slot: 1, runSeed: 5, depth: 1, pc: testHero(1, 'fighter'), shortRestsLeft: 1 }, 1);
    await s.enter();
    s.pushHud();
    expect(h.ui.hud?.player.slots).toBeUndefined();
    expect(h.ui.hud?.player.riders).toBeUndefined();
  });

  it('the chip intent changes the policy now, on the fight creature and in the save', async () => {
    const { h, s } = await enter(2);
    s.handleIntent({ type: 'setRiderPolicy', riderId: 'smite', policy: 'always' });
    expect(s.state.player.riders?.find((r) => r.def.id === 'smite')?.policy).toBe('always');
    expect(h.ui.hud?.player.riders?.find((r) => r.id === 'smite')?.policy).toBe('always');
    expect(s.state.pc.riderPolicy).toEqual({ smite: 'always' });
    const saved = loadSave(h.storage, 1);
    expect(saved?.character.riderPolicy).toEqual({ smite: 'always' });
    s.handleIntent({ type: 'setRiderPolicy', riderId: 'mark', policy: 'off' });
    expect(loadSave(h.storage, 1)?.character.riderPolicy).toEqual({ smite: 'always', mark: 'off' });
    expect(slotKey(1)).toContain('1');
  });

  it('riders fire in a real fight played through the session (the same path the bot and the balance runs use)', async () => {
    const { h, s } = await enter(5);
    s.handleIntent({ type: 'setRiderPolicy', riderId: 'smite', policy: 'always' });
    s.handleIntent({ type: 'setRiderPolicy', riderId: 'mark', policy: 'always' });
    const st = s.state;
    // A fight that stands its ground (no lookouts, who run).
    const mon = st.monsters.find((m) => !st.objectives.has(m.roomId)) as NonNullable<(typeof st.monsters)[number]>;
    for (const m of st.monsters) m.creature.hp = m.creature.maxHp = 400;
    const around = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => ({ x: mon.creature.pos.x + dx, y: mon.creature.pos.y + dy })));
    const at = around.find((c) => (c.x !== mon.creature.pos.x || c.y !== mon.creature.pos.y) && st.nav.isWalkable(c) && !st.monsters.some((m) => m.creature.pos.x === c.x && m.creature.pos.y === c.y));
    expect(at).toBeDefined();
    st.player.pos = at as { x: number; y: number };
    h.renderer.placeEntity('player', at as { x: number; y: number });
    void s.combat.begin(st.monsters.filter((m) => m.roomId === mon.roomId));
    expect(await until(() => s.combat.playerTurn)).toBe(true);
    // Slots are for the riders here: the bot would spend them all on bolts against some foes.
    const me = s.combat.combat!.creature('player')!;
    me.actions = me.actions.filter((x) => !x.id.includes('guiding_bolt'));
    for (let i = 0; i < 12 && s.state.mode === 'combat' && !s.finished; i++) {
      if (s.combat.playerTurn) await s.combat.autoAct();
      else await until(() => s.combat.playerTurn || s.state.mode !== 'combat' || s.finished, 20000);
    }
    const log = s.state.log.join('\n');
    expect(log).toMatch(/casts Hunter's Mark|moves Hunter's Mark/);
    expect(log).toMatch(/smites/);
    expect(h.renderer.effects.some((e) => e.kind === 'smite')).toBe(true);
    expect(h.renderer.effects.some((e) => e.kind === 'tether')).toBe(true);
    expect(h.renderer.floats.some((f) => f.text === 'Smite!')).toBe(true);
    expect(h.renderer.errors).toEqual([]);
  });
});

describe('recalling a dispersed companion', () => {
  it('is offered in the party panel only when a class feature allows it, costs the slot, and brings it back at full health', async () => {
    const { h, s } = await enter(4, true);
    const rt = s.state.companion as NonNullable<typeof s.state.companion>;
    s.pushHud();
    expect(h.ui.hud?.companion?.recall).toBeUndefined();
    rt.dispersed = true;
    rt.state.dispersed = true;
    rt.state.hp = 0;
    h.renderer.setEntityState('companion', { dead: true, visible: false });
    s.state.entityVisible.set('companion', false);
    s.pushHud();
    const offer = h.ui.hud?.companion?.recall;
    expect(offer).toMatchObject({ enabled: true });
    expect(offer?.label).toMatch(/^Recall /);
    expect(offer?.hint).toContain('level 1 spell slot');
    s.handleIntent({ type: 'recallCompanion' });
    expect(await until(() => !rt.dispersed)).toBe(true);
    expect(rt.state.dispersed).toBeUndefined();
    expect(rt.creature.hp).toBe(rt.creature.maxHp);
    expect(h.renderer.entities.get('companion')?.visible).toBe(true);
    expect(h.audio.plays).toContain('companionUp');
    expect(s.state.pc.resources['slot1']?.current).toBe(2);
    s.pushHud();
    expect(h.ui.hud?.companion?.recall).toBeUndefined();
  });

  it('a Fighter has no recall, so the panel offers nothing', async () => {
    const h = makeHarness({ reveal: true, ...FLOOR4 });
    const run: RunState = { slot: 1, runSeed: 5, depth: 4, pc: testHero(4, 'fighter'), shortRestsLeft: 1, companion: newCompanionState('pseudodragon', 4) };
    const s = new FloorSession(h.deps, run, 1);
    await s.enter();
    const rt = s.state.companion as NonNullable<typeof s.state.companion>;
    rt.dispersed = true;
    rt.state.dispersed = true;
    s.pushHud();
    expect(h.ui.hud?.companion?.recall).toBeUndefined();
  });
});
