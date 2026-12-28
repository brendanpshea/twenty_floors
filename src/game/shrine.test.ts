import { describe, expect, it } from 'vitest';
import { clericBuild, rangerBuild, warlockBuild } from '../balance/builds';
import type { CharacterBuild, PlayerCharacter } from '../core/types';
import { BLESSINGS } from '../data/blessings';
import { Rng } from '../core/rng';
import { applyLevelUp, createCharacter, createCombat, instantiateMonster, longRest, getItem, shopPrice, suggestedLevelChoices, toCreature } from '../rules';
import { BLESSING_RULE, blessingOffers, brigidDice, grantBlessing, openBlessings, withScheduledBlessings } from '../rules/blessings';
import { MONSTERS } from '../data/monsters';
import { searchMargin } from '../rules/search';
import { RESCUE_POOL, hasFlag } from '../rules/util';
import { createOpenRoomNav } from '../rules/testing/openRoomNav';
import { FloorSession } from './floorSession';
import type { Explore } from './explore';
import { floorMapModel } from './floorMap';
import { applyShrineBits, shrineBits, type ShrineState } from './shrine';
import { makeHarness } from './testing/fakes';

const at = (build: CharacterBuild, level: number): PlayerCharacter => {
  let pc = createCharacter(build);
  while (pc.level < level) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  return pc;
};

async function enter(depth: number, seed = 5, pc = at(rangerBuild('a'), depth)) {
  const h = makeHarness({ reveal: true, depth, seed }, { npc: [] });
  const s = new FloorSession(h.deps, { slot: 1 as const, runSeed: seed, depth, pc, shortRestsLeft: 1 }, 1, null);
  await s.enter();
  const { explore } = s as unknown as { explore: Explore };
  const pray = async (id: string): Promise<void> => {
    (h.ui.script.npc as string[]).push(id);
    s.state.player.pos = explore.approachCell((s.state.shrine as ShrineState).pos)!.cell;
    await explore.pray();
  };
  return { h, st: s.state, pray };
}

describe('blessings', () => {
  it('every line is short, and every gift says what it does', () => {
    for (const b of BLESSINGS) {
      expect(b.line.split(/\s+/).length, b.name).toBeLessThanOrEqual(32);
      expect(b.does.length).toBeGreaterThan(20);
    }
  });

  it('the best fit is always offered, never one the hero has, and Hunter\'s Mark only to those who have it', () => {
    const r = at(rangerBuild('a'), 2);
    for (let seed = 0; seed < 20; seed++) {
      expect(blessingOffers(r, seed)).toContain('skadi');
      expect(new Set(blessingOffers(r, seed)).size).toBe(3);
      expect(blessingOffers(at(clericBuild('a'), 2), seed)).not.toContain('skadi');
      expect(blessingOffers(grantBlessing(r, 'skadi'), seed)).not.toContain('skadi');
    }
    expect(withScheduledBlessings(r, 2).blessings).toBeUndefined();
    expect(withScheduledBlessings(r, 20).blessings).toHaveLength(BLESSING_RULE.floors.length);
    expect(openBlessings(withScheduledBlessings(r, 20))).toHaveLength(2);
  });

  it('Asclepius comes back with a long rest and stays through a level', () => {
    const pc = grantBlessing(at(warlockBuild('a'), 3), 'asclepius');
    pc.resources[RESCUE_POOL]!.current = 0;
    expect(applyLevelUp(pc, suggestedLevelChoices(pc)).resources[RESCUE_POOL]?.current).toBe(0);
    expect(longRest(pc).resources[RESCUE_POOL]?.current).toBe(1);
    // An older save's pool, with no blessing behind it, does nothing.
    const old = { ...pc, blessings: [] };
    expect(toCreature(old, { x: 1, y: 1 }).resources[RESCUE_POOL]).toBeUndefined();
  });

  it('Skadi frees the mark, Hermes the prices and searches', () => {
    const r = at(rangerBuild('a'), 3);
    expect(hasFlag(toCreature(grantBlessing(r, 'skadi'), { x: 1, y: 1 }), 'markFree')).toBe(true);
    const potion = getItem('potion_healing')!;
    const h = grantBlessing(r, 'hermes');
    expect(shopPrice(h, potion)).toBeLessThan(shopPrice(r, potion));
    expect(searchMargin(h, { total: 12, dc: 10 }) - searchMargin(r, { total: 12, dc: 10 })).toBe(5);
  });

  it("Brigid's fire burns once a turn, on a hit of the hero's own", () => {
    expect([1, 11, 17].map(brigidDice)).toEqual(['1d8', '2d8', '3d8']);
    const pc = grantBlessing(at(rangerBuild('a'), 5), 'brigid');
    let fires = 0;
    for (let seed = 0; seed < 12; seed++) {
      const ogre = instantiateMonster({ ...MONSTERS.find((m) => m.id === 'ogre')!, ac: 1, hp: 900 }, 'ogre', { x: 4, y: 4 });
      const c = createCombat([toCreature(pc, { x: 3, y: 4 }), ogre], createOpenRoomNav(14, 9), new Rng(seed));
      c.begin();
      for (let i = 0; i < 20 && c.turn.creatureId !== 'player'; i++) c.execute({ type: 'endTurn' });
      const swing = c.availableActions().find((a) => a.attack && a.targeting.kind === 'creature' && a.targeting.melee && a.cost === 'action')!;
      const n = [0, 1].flatMap(() => c.execute({ type: 'action', actionId: swing.id, targetId: 'ogre' })).filter((e) => e.type === 'feature' && e.id === 'brigid').length;
      expect(n).toBeLessThanOrEqual(1);
      fires += n;
    }
    expect(fires).toBeGreaterThan(8);
  });

  it('a Cleric\'s Sacred Flame burns hotter, a spell with a slot does not', () => {
    const c = toCreature(grantBlessing(at(clericBuild('a'), 5), 'brigid'), { x: 1, y: 1 });
    expect(c.actions.find((a) => a.id === 'spell_sacred_flame')!.damage).toHaveLength(2);
    expect(c.actions.find((a) => a.id === 'spell_fireball')!.damage).toHaveLength(1);
  });
});

describe('the shrine', () => {
  it('stands on the shrine floors only, and gives one of three gifts, once', async () => {
    expect((await enter(3)).st.shrine).toBeNull();
    const f = await enter(2);
    expect(f.st.shrine?.offers).toHaveLength(3);
    expect(floorMapModel(f.st).marks.some((m) => m.kind === 'shrine')).toBe(true);
    await f.pray('leave');
    expect(f.st.shrine?.taken).toBeNull();
    await f.pray('skadi');
    expect(f.st.pc.blessings).toEqual(['skadi']);
    expect(hasFlag(f.st.player, 'markFree')).toBe(true);
    expect(f.h.ui.npcCards.at(-1)?.got).toMatch(/Hunter's Mark/);
    const n = f.h.ui.npcCards.length;
    await f.pray('brigid');
    expect(f.h.ui.npcCards).toHaveLength(n);
    expect(floorMapModel(f.st).marks.some((m) => m.kind === 'shrine')).toBe(false);
  });

  it('finds a place on every shrine floor', async () => {
    for (const d of BLESSING_RULE.floors) for (const seed of [1, 2, 3, 4]) expect((await enter(d, seed)).st.shrine, `${d}:${seed}`).toBeTruthy();
  });

  it('a snapshot keeps what was offered and taken', async () => {
    const f = await enter(2);
    const s = f.st.shrine as ShrineState;
    const offers = [...s.offers];
    await f.pray(offers[1]!);
    const bits = JSON.parse(JSON.stringify(shrineBits(s))) as ReturnType<typeof shrineBits>;
    const back: ShrineState = { pos: s.pos, offers: ['hermes'], taken: null };
    applyShrineBits(back, bits);
    expect(back).toMatchObject({ offers, taken: offers[1] });
  });
});
