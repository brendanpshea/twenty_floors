import { describe, expect, it } from 'vitest';
import type { GridPos, HudModel } from '../core/types';
import { newCompanionState } from '../rules';
import { FloorSession } from './floorSession';
import { buildHudModel } from './hudModel';
import { LOW_HP_TEXT, LowHpWatch } from './lowHp';
import { quickCharacter } from './quickBuild';
import { makeHarness, until } from './testing/fakes';
import type { Harness } from './testing/fakes';

async function enter(companion = true, seed = 5, depth = 4) {
  const h = makeHarness({ reveal: true });
  const level = 4;
  const s = new FloorSession(
    h.deps,
    { slot: 1, runSeed: seed, depth, pc: quickCharacter(level), shortRestsLeft: 1, ...(companion ? { companion: newCompanionState('blink_dog', level) } : {}) },
    1,
  );
  await s.enter();
  return { h, s };
}

function freeCellNear(s: FloorSession, p: GridPos): GridPos {
  const st = s.state;
  for (let r = 1; r <= 5; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const c = { x: p.x + dx, y: p.y + dy };
        const used = st.monsters.some((m) => m.creature.pos.x === c.x && m.creature.pos.y === c.y) || (st.companion && st.companion.creature.pos.x === c.x && st.companion.creature.pos.y === c.y);
        if ((dx || dy) && st.nav.inBounds(c) && st.nav.isWalkable(c) && !used) return c;
      }
    }
  }
  throw new Error('no free cell');
}

async function startFight(s: FloorSession, h: Harness): Promise<void> {
  const st = s.state;
  const mon = st.monsters[0] as NonNullable<(typeof st.monsters)[number]>;
  const at = freeCellNear(s, mon.creature.pos);
  st.player.pos = at;
  h.renderer.placeEntity('player', at);
  void s.combat.begin(st.monsters.filter((m) => m.roomId === mon.roomId));
  expect(await until(() => s.combat.playerTurn)).toBe(true);
}

const promptsShown = (h: Harness, text: string): number => {
  // Count the models where the prompt appears after not being there (each prompt is one showing).
  let n = 0;
  let prev: string | undefined;
  for (const m of h.ui.huds) {
    if (m.prompt === text && prev !== text) n++;
    prev = m.prompt;
  }
  return n;
};

describe('the HUD model exposes HP bands', () => {
  it('bands the hero and the companion, and marks the healing potion urgent when low', async () => {
    const { h, s } = await enter();
    const st = s.state;
    s.pushHud();
    expect(h.ui.hud?.player.hpBand).toBe('ok');
    expect(h.ui.hud?.companion?.hpBand).toBe('ok');
    st.player.hp = Math.floor(st.player.maxHp / 2);
    s.pushHud();
    expect(h.ui.hud?.player.hpBand).toBe('hurt');
    expect(h.ui.hud?.actions.find((a) => a.id === 'drink_potion_healing')?.urgent).toBeUndefined();
    st.player.hp = Math.floor(st.player.maxHp / 4);
    const comp = st.companion!.creature;
    comp.hp = Math.floor(comp.maxHp / 4);
    s.pushHud();
    expect(h.ui.hud?.player.hpBand).toBe('low');
    expect(h.ui.hud?.companion?.hpBand).toBe('low');
    const potion = h.ui.hud?.actions.find((a) => a.id === 'drink_potion_healing');
    expect(potion?.enabled).toBe(true);
    expect(potion?.urgent).toBe(true);
    // Only healing potions glow.
    expect(h.ui.hud?.actions.filter((a) => a.urgent).every((a) => a.id.startsWith('drink_'))).toBe(true);
  });
});

describe('low HP prompts', () => {
  it('warns the hero once per fight when they drop to low HP', async () => {
    const { h, s } = await enter(false);
    await startFight(s, h);
    const st = s.state;
    const max = st.player.maxHp;
    expect(promptsShown(h, LOW_HP_TEXT.heroCombat)).toBe(0);
    const debuffs = (): number => h.audio.plays.filter((x) => x === 'debuff').length;
    const before = debuffs();
    st.shownHp.set('player', Math.floor(max / 4));
    s.pushHud();
    expect(promptsShown(h, LOW_HP_TEXT.heroCombat)).toBe(1);
    expect(h.renderer.floats.filter((f) => f.text === LOW_HP_TEXT.heroFloat && f.at === 'player')).toHaveLength(1);
    expect(debuffs() - before).toBe(1);
    // Healed and hurt again in the same fight: no second warning.
    st.shownHp.set('player', max);
    s.pushHud();
    st.shownHp.set('player', 1);
    s.pushHud();
    s.pushHud();
    expect(promptsShown(h, LOW_HP_TEXT.heroCombat)).toBe(1);
    expect(debuffs() - before).toBe(1);
  });

  it('names the companion once when it drops to low HP in a fight', async () => {
    const { h, s } = await enter(true);
    await startFight(s, h);
    const st = s.state;
    const comp = st.companion!.creature;
    st.shownHp.set('companion', Math.max(1, Math.floor(comp.maxHp / 5)));
    s.pushHud();
    s.pushHud();
    const text = LOW_HP_TEXT.companionCombat(comp.name);
    expect(promptsShown(h, text)).toBe(1);
    expect(h.renderer.floats.filter((f) => f.at === 'companion' && f.text === LOW_HP_TEXT.companionFloat)).toHaveLength(1);
    expect(st.log).toContain(`${comp.name} is badly hurt.`);
  });

  it('tells a badly hurt hero how to heal once out of combat', async () => {
    const { h, s } = await enter(false);
    const st = s.state;
    st.player.hp = 2;
    s.pushHud();
    s.pushHud();
    const shown = h.ui.huds.map((m) => m.prompt).filter((p) => p?.startsWith('Badly hurt'));
    expect(new Set(shown).size).toBe(1);
    expect(shown[0]).toContain('drink a potion');
    expect(promptsShown(h, shown[0]!)).toBe(1);
  });
});

/** A bare model for driving the watcher directly. */
function model(mode: 'combat' | 'explore', hp: number, opts: { playerTurn?: boolean; comp?: number } = {}): HudModel {
  const band = hp * 4 <= 40 ? 'low' : hp * 2 <= 40 ? 'hurt' : 'ok';
  const m = {
    mode,
    player: { hp, maxHp: 40, hpBand: band },
    actions: [],
    ...(mode === 'combat' ? { combat: { playerTurn: opts.playerTurn ?? false } } : {}),
    ...(opts.comp !== undefined ? { companion: { name: 'Rex', hp: opts.comp, maxHp: 20, downed: false, hpBand: opts.comp * 4 <= 20 ? 'low' : 'ok' } } : {}),
  };
  return m as unknown as HudModel;
}

describe('LowHpWatch', () => {
  async function watch() {
    const { s } = await enter(false);
    const out = { prompts: [] as string[], floats: [] as string[], sounds: 0, lines: [] as string[] };
    const w = new LowHpWatch({
      prompt: (t) => out.prompts.push(t),
      float: (_at, t) => out.floats.push(t),
      warnSound: () => out.sounds++,
      say: (t) => out.lines.push(t),
    });
    return { w, st: s.state, out };
  }

  it('warns again in the next fight, and at the first turn of a fight begun low', async () => {
    const { w, st, out } = await watch();
    w.update(model('explore', 30), st);
    w.update(model('combat', 30), st);
    w.update(model('combat', 8), st);
    w.update(model('combat', 5), st);
    expect(out.prompts.filter((p) => p === LOW_HP_TEXT.heroCombat)).toHaveLength(1);
    expect(out.sounds).toBe(1);
    // Back to exploring while low: one explore prompt.
    w.update(model('explore', 5), st);
    w.update(model('explore', 5), st);
    expect(out.prompts.filter((p) => p.startsWith('Badly hurt'))).toHaveLength(1);
    // Next fight, already low: waits for the hero's turn, then warns once (no sound: no new drop).
    w.update(model('combat', 5), st);
    expect(out.prompts.filter((p) => p === LOW_HP_TEXT.heroCombat)).toHaveLength(1);
    w.update(model('combat', 5, { playerTurn: true }), st);
    w.update(model('combat', 5, { playerTurn: true }), st);
    expect(out.prompts.filter((p) => p === LOW_HP_TEXT.heroCombat)).toHaveLength(2);
    expect(out.sounds).toBe(1);
  });

  it('waits for a free prompt line between fights, and re-arms once healed', async () => {
    const { w, st, out } = await watch();
    st.prompt = 'Victory prompt';
    w.update(model('explore', 5), st);
    expect(out.prompts).toHaveLength(0);
    delete st.prompt;
    w.update(model('explore', 5), st);
    expect(out.prompts).toHaveLength(1);
    w.update(model('explore', 30), st);
    w.update(model('explore', 4), st);
    expect(out.prompts).toHaveLength(2);
    expect(out.sounds).toBe(1);
  });

  it('warns about a badly hurt companion near a campsite, once', async () => {
    const { w, st, out } = await watch();
    const site = st.restSites[0]!;
    st.player.pos = { x: site.pos.x + 1, y: site.pos.y };
    w.update(model('explore', 40, { comp: 4 }), st);
    w.update(model('explore', 40, { comp: 4 }), st);
    expect(out.prompts).toEqual([LOW_HP_TEXT.companionNearSite('Rex')]);
  });
});

describe('the HUD model: Hidden and Outlined', () => {
  it('never shows Hidden on an outlined hero (Faerie Fire), only on a hidden one', async () => {
    const { h, s } = await enter(false);
    await startFight(s, h);
    const real = s.combat.combat as NonNullable<typeof s.combat.combat>;
    const stub = new Proxy(real, { get: (t, k) => (k === 'heroHidden' ? () => true : Reflect.get(t, k)) });
    const inp = { state: s.state, combat: stub, selectedActionId: null, busy: false };
    expect(buildHudModel(inp).player.hidden).toBe(true);
    s.state.player.conditions.push({ condition: 'outlined', rounds: 10 });
    const m = buildHudModel(inp);
    expect(m.player.hidden).toBeUndefined();
    expect(JSON.stringify(m.player.conditions)).toMatch(/outlined/i);
  });
});
