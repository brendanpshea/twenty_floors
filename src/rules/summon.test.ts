import { afterEach, describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import type { CombatApi, Creature, GameEvent, MonsterDef, PlayerCharacter } from '../core/types';
import { SUMMON_AID } from '../data/summonAid';
import { MONSTERS } from '../data/monsters';
import { enterFloor, longRest, syncFromCreature, toCreature, wondersAt } from './character';
import { simulateOne } from './sim';
import { createCombat } from './combat';
import { runAiTurn } from './ai';
import { createPartyDriver } from './party';
import { instantiateMonster } from './monster';
import { SUMMON_CAP, SUMMON_SPECS, TEMPLATES, casterProfile, depthLevelCap, getSummonSpec, isSummon, planSummon, scaledDef, SUMMON_TUNING, summonCrCap, summonerOf, templateStats, type TemplateId } from './summon';
import { createOpenRoomNav } from './testing/openRoomNav';
import { presetHero, withItems } from './testing/heroes';

const arena = createOpenRoomNav(20, 12);
const def = (id: string): MonsterDef => MONSTERS.find((m) => m.id === id) as MonsterDef;

/** A fight of the hero (with the given items) against one still, tough dummy; the hero acts first. */
function fight(items: string[], opts: { depth?: number; level?: number; foe?: string; seed?: number } = {}): { combat: CombatApi; hero: Creature; foe: Creature; events: GameEvent[]; pc: PlayerCharacter } {
  const pc = withItems(presetHero('great_weapon', opts.level ?? 8), ...items);
  const hero = toCreature(pc, { x: 3, y: 5 });
  hero.abilities.dex = 40; // first in the initiative
  const foe = instantiateMonster(def(opts.foe ?? 'ogre'), 'foe', { x: 10, y: 5 });
  foe.actions = [];
  foe.speed = 0;
  foe.maxHp = foe.hp = 2000;
  const combat = createCombat([hero, foe], arena, new Rng(opts.seed ?? 3), { depth: opts.depth ?? 10 });
  const events = [...combat.begin()];
  return { combat, hero, foe, events, pc };
}
const summons = (combat: CombatApi): Creature[] => combat.creatures().filter((c) => isSummon(c));

afterEach(() => {
  SUMMON_AID.enabled = false;
});

describe('spirit templates', () => {
  it('follow the level formulas: AC, hit points, attacks, damage', () => {
    const t = TEMPLATES.wild;
    const hp = (n: number): number => Math.round(n * SUMMON_TUNING.hpScale);
    expect(templateStats(t, 2)).toEqual({ ac: 13, hp: hp(30), attacks: 1, damage: '1d8+2' });
    expect(templateStats(t, 4)).toEqual({ ac: 15, hp: hp(40), attacks: 2, damage: '1d8+4' });
    expect(templateStats(t, 6).attacks).toBe(3);
    expect(templateStats(TEMPLATES.element_fire, 6)).toMatchObject({ ac: 17, hp: hp(70) });
  });

  it('take attack bonus and DC from the caster', () => {
    const d = scaledDef(SUMMON_SPECS['gem_fire'] as never, 5, { attack: 8, dc: 16 });
    expect(d.actions.find((a) => a.id === 'summon_attack')?.attack?.bonus).toBe(8);
    expect(d.auras?.[0]?.save?.dc).toBe(16);
    expect(casterProfile({ abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 16 }, proficiencyBonus: 3 })).toMatchObject({ attack: 6, dc: 14 });
  });

  it('give each template exactly one special ability', () => {
    const caster = { attack: 6, dc: 14 };
    const spec = (template: TemplateId) => ({ mode: 'scaled' as const, id: 't', label: 't', template, level: 4, concentration: false });
    const d = (t: TemplateId): MonsterDef => scaledDef(spec(t), 4, caster);
    expect(d('wild').traits).toContain('packTactics');
    expect(d('grave').actions[1]?.applies?.condition ?? d('grave').actions[0]?.applies?.condition).toBe('frightened');
    expect(d('glimmer').actions.some((a) => a.effects?.includes('blink'))).toBe(true);
    expect(d('cinder').deathBurst?.dc).toBe(14);
    expect(d('clockwork').resistances).toContain('slashing');
    expect(d('element_water').auras?.length).toBe(1);
  });

  it('are capped by depth: level = min(item level, depth cap)', () => {
    expect([1, 3, 4, 10, 20].map(depthLevelCap)).toEqual([1, 1, 2, 5, 9]);
    const spec = SUMMON_SPECS['gem_fire'] as never;
    const caster = { attack: 6, dc: 14 };
    expect(planSummon(spec, 4, 3, 0, caster).defs[0]?.scaledLevel).toBe(2);
    expect(planSummon(spec, 20, 3, 0, caster).defs[0]?.scaledLevel).toBe(4);
    expect([1, 4, 10, 20].map(summonCrCap)).toEqual([0.5, 2, 5, 10]);
  });

  it('knows every spec an item names', () => {
    expect(getSummonSpec('gem_air')?.mode).toBe('scaled');
    expect(getSummonSpec('aid:glimmer:4:1:Fey Hound')).toMatchObject({ template: 'glimmer', level: 4, concentration: true, name: 'Fey Hound' });
    expect(getSummonSpec('nope')).toBeUndefined();
  });
});

describe('summoning in a fight', () => {
  it('places the spirit on a free cell near the summoner and rolls it in right after', () => {
    const f = fight(['elemental_gem_fire']);
    expect(f.hero.actions.some((a) => a.id === 'summon_elemental_gem_fire')).toBe(true);
    const ev = f.combat.execute({ type: 'action', actionId: 'summon_elemental_gem_fire' });
    const made = ev.find((e) => e.type === 'summon');
    expect(made).toBeDefined();
    const s = summons(f.combat)[0] as Creature;
    expect(s.faction).toBe('ally');
    expect(summonerOf(s)).toBe('player');
    expect(Math.max(Math.abs(s.pos.x - 3), Math.abs(s.pos.y - 5))).toBeLessThanOrEqual(2);
    expect(f.combat.order.indexOf(s.id)).toBe(f.combat.order.indexOf('player') + 1);
    // depth 10: level min(4, 5) = 4; scaled numbers
    expect(s.ac).toBe(15);
    expect(s.maxHp).toBe(Math.round(50 * SUMMON_TUNING.hpScale));
  });

  it('plays on its summoner\'s turn order with the ally AI and fights', () => {
    const f = fight(['elemental_gem_fire']);
    f.combat.execute({ type: 'action', actionId: 'summon_elemental_gem_fire' });
    const driver = createPartyDriver('close');
    f.combat.execute({ type: 'endTurn' });
    const s = summons(f.combat)[0] as Creature;
    expect(f.combat.activeId).toBe(s.id);
    const ev = driver.playTurn(f.combat, arena);
    expect(ev.some((e) => e.type === 'move' || e.type === 'attackRoll')).toBe(true);
  });

  it('allows one summon item a fight and keeps three summons at most', () => {
    const f = fight(['elemental_gem_fire', 'elemental_gem_air']);
    f.combat.execute({ type: 'action', actionId: 'summon_elemental_gem_fire' });
    f.combat.execute({ type: 'endTurn' });
    // run the round round to the hero's turn again
    for (let i = 0; i < 6 && f.combat.activeId !== 'player'; i++) f.combat.execute({ type: 'endTurn' });
    expect(f.combat.activeId).toBe('player');
    expect(f.combat.canUse('summon_elemental_gem_air').ok).toBe(false);
    expect(summons(f.combat).length).toBe(1);
  });

  it('caps a side at three (Horn of Valhalla: the extra spirits lend strength)', () => {
    const f = fight(['horn_of_valhalla_iron'], { level: 12, depth: 14 });
    f.combat.execute({ type: 'action', actionId: 'summon_horn_of_valhalla_iron' });
    const s = summons(f.combat);
    expect(s.length).toBe(SUMMON_CAP);
    expect(s.every((c) => c.tempHp === 10)).toBe(true);
  });

  it('swaps a creature too strong for the depth (Bag of Tricks)', () => {
    const f = fight(['bag_of_tricks_tan'], { depth: 1 });
    f.combat.execute({ type: 'action', actionId: 'summon_bag_of_tricks_tan' });
    const s = summons(f.combat)[0] as Creature;
    expect(s.level).toBeLessThanOrEqual(0.5);
  });

  it('vanishes with the fight, without a body, XP or death event', () => {
    const f = fight(['elemental_gem_water'], { foe: 'giant_rat' });
    f.foe.maxHp = f.foe.hp = 1;
    f.combat.execute({ type: 'action', actionId: 'summon_elemental_gem_water' });
    const s = summons(f.combat)[0] as Creature;
    const ev: GameEvent[] = [];
    for (let i = 0; i < 20 && !f.combat.isOver; i++) {
      f.foe.hp = 0;
      f.foe.dead = true;
      ev.push(...f.combat.execute({ type: 'endTurn' }));
    }
    expect(f.combat.isOver).toBe(true);
    expect(s.dead).toBe(true);
    expect(ev.filter((e) => e.type === 'death' && e.creatureId === s.id)).toEqual([]);
    expect(ev.some((e) => e.type === 'dismiss' && e.creatureId === s.id && e.reason === 'fight')).toBe(true);
  });

  it('is dismissed (not killed) when slain, and does not keep a downed hero up', () => {
    const f = fight(['elemental_gem_earth']);
    f.combat.execute({ type: 'action', actionId: 'summon_elemental_gem_earth' });
    const s = summons(f.combat)[0] as Creature;
    // a monster that kills it: use the foe with an attack
    f.foe.actions = def('ogre').actions.map((a) => ({ ...a }));
    f.foe.pos = { x: s.pos.x + 1, y: s.pos.y };
    s.hp = 1;
    s.maxHp = 1;
    const ev: GameEvent[] = [];
    for (let i = 0; i < 6 && !s.dead; i++) {
      if (f.combat.activeId === 'foe') ev.push(...runAiTurn(f.combat, arena));
      else ev.push(...f.combat.execute({ type: 'endTurn' }));
    }
    expect(s.dead).toBe(true);
    expect(ev.some((e) => e.type === 'dismiss' && e.creatureId === s.id && e.reason === 'slain')).toBe(true);
    expect(ev.some((e) => e.type === 'death' && e.creatureId === s.id)).toBe(false);
  });
});

describe('monster Summon Aid', () => {
  it('calls one scaled ally when bloodied, tied to its concentration and its life', () => {
    SUMMON_AID.enabled = true;
    const hero = toCreature(presetHero('great_weapon', 6), { x: 3, y: 5 });
    hero.maxHp = hero.hp = 400;
    hero.ac = 40;
    const boss = instantiateMonster(def('bugbear_stalker'), 'boss', { x: 8, y: 5 });
    expect(boss.actions.some((a) => a.id === 'summon_aid')).toBe(true);
    const combat = createCombat([hero, boss], arena, new Rng(5), { depth: 6 });
    combat.begin();
    const ev: GameEvent[] = [];
    const play = (): void => {
      for (let i = 0; i < 40 && !combat.isOver && combat.activeId !== 'player'; i++) ev.push(...runAiTurn(combat, arena));
    };
    play();
    expect(summons(combat).length).toBe(0);
    boss.hp = Math.floor(boss.maxHp / 2);
    if (combat.activeId === 'player') combat.execute({ type: 'endTurn' });
    play();
    const made = summons(combat);
    expect(made.length).toBe(1);
    expect(made[0]?.faction).toBe('enemy');
    expect(made[0]?.name).toBe('Fey Hound');
    expect(boss.resources['_concentration']).toBeDefined();
    // the boss falls: its summon goes with it
    boss.hp = 1;
    const driver = createPartyDriver('close');
    for (let i = 0; i < 60 && !combat.isOver; i++) driver.playTurn(combat, arena);
    expect(combat.isOver || boss.dead).toBe(true);
    expect(made[0]?.dead).toBe(true);
  });

  it('is off for stock monsters by default', () => {
    expect(instantiateMonster(def('bugbear_stalker'), 'b', { x: 1, y: 1 }).actions.some((a) => a.id === 'summon_aid')).toBe(false);
  });
});

describe('summon items on the hero', () => {
  it('give an action with a pool that a rest does not refill, a stairs trip does', () => {
    let pc = withItems(presetHero('great_weapon', 4), 'figurine_onyx_dog');
    const hero = toCreature(pc, { x: 2, y: 2 });
    const a = hero.actions.find((x) => x.id === 'summon_figurine_onyx_dog');
    expect(a?.effects).toContain('summon:figurine_onyx_dog');
    const pool = hero.resources['summon:figurine_onyx_dog'];
    expect(pool).toMatchObject({ current: 1, max: 1, refresh: 'floor' });
    hero.resources['summon:figurine_onyx_dog'] = { ...(pool as NonNullable<typeof pool>), current: 0 };
    pc = syncFromCreature(pc, hero);
    expect(pc.resources['summon:figurine_onyx_dog']?.current).toBe(0);
    expect(longRest(pc).resources['summon:figurine_onyx_dog']?.current).toBe(0);
    expect(enterFloor(pc).resources['summon:figurine_onyx_dog']?.current).toBe(1);
  });

  it('use up a gem or horn after the fight, one of the stack', () => {
    let pc = withItems(presetHero('great_weapon', 4), 'elemental_gem_air', 'elemental_gem_air');
    const hero = toCreature(pc, { x: 2, y: 2 });
    (hero.resources['summon:elemental_gem_air'] as { current: number }).current = 0;
    pc = syncFromCreature(pc, hero);
    expect(pc.inventory.find((s) => s.itemId === 'elemental_gem_air')?.quantity).toBe(1);
    expect(pc.resources['summon:elemental_gem_air']?.current).toBe(1);
    const again = toCreature(pc, { x: 2, y: 2 });
    (again.resources['summon:elemental_gem_air'] as { current: number }).current = 0;
    pc = syncFromCreature(pc, again);
    expect(pc.inventory.some((s) => s.itemId === 'elemental_gem_air')).toBe(false);
  });
});

describe('summon items as loot and in the bot', () => {
  it('turn up by rarity: the Horn and the Elephant are deep only', () => {
    const ids = (d: number): string[] => wondersAt(d).map((i) => i.id);
    expect(ids(3).some((i) => /^(elemental_gem|bag_of_tricks|figurine|horn)/.test(i))).toBe(false);
    expect(ids(4)).toContain('bag_of_tricks_gray');
    expect(ids(4)).toContain('elemental_gem_fire');
    expect(ids(4)).toContain('figurine_silver_raven');
    expect(ids(8).some((i) => i.startsWith('horn_of_valhalla') || i === 'figurine_marble_elephant')).toBe(false);
    expect(ids(9)).toContain('horn_of_valhalla_silver');
    expect(ids(9)).not.toContain('figurine_marble_elephant');
    expect(ids(15)).toContain('figurine_marble_elephant');
    expect(ids(15)).toContain('horn_of_valhalla_bronze');
    expect(ids(15)).not.toContain('horn_of_valhalla_iron');
  });

  it('the scripted hero calls its item in a boss fight, and not in an easy one', () => {
    const pc = withItems(presetHero('great_weapon', 6), 'elemental_gem_fire');
    const boss = simulateOne(pc, [def('ogre')], 7, { depth: 6 });
    expect(boss.events.some((e) => e.type === 'summon')).toBe(true);
    const easy = simulateOne(pc, [def('giant_rat')], 7, { depth: 6 });
    expect(easy.events.some((e) => e.type === 'summon')).toBe(false);
  });
});
