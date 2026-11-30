import { describe, expect, it } from 'vitest';
import type { CombatApi, Creature, GameEvent, GridPos, PlayerCharacter } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { MAGIC_ITEMS, ORIGINAL_ITEM_IDS } from '../data/magicItems';
import { BOW_RUNE_SPELLS, RUNE_BASES, RUNE_BOW_BASES, runeBases, runeBonuses, runeItemRarity, RUNE_SPELLS, runePoolKey, runedId } from '../data/runedWeapons';
import { Rng } from '../core/rng';
import { buildFromPreset, createCharacter, enterFloor, longRest, syncFromCreature, takeShortRest, toCreature, wondersAt, shopStock, chestLoot, curioFor } from './character';
import { FIGHTER, PALADIN, RANGER } from './classes';
import { createCombat } from './combat';
import { getItem } from './items';
import { runeAction } from './runed';
import { lootFit } from './lootFit';
import { instantiateMonster } from './monster';
import { previewRest } from './restPreview';
import { ScriptedRng } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

const arena = createOpenRoomNav(16, 9);
const HERO_AT: GridPos = { x: 3, y: 4 };

const humanoid = MONSTERS.find((m) => m.type === 'humanoid')!.id;
const beast = MONSTERS.find((m) => m.type === 'beast')!.id;

const fighter = (): PlayerCharacter => createCharacter(buildFromPreset(FIGHTER.presets[0]!, 'criminal'));

/** The hero with these weapons in hand and attuned. */
function armed(pc: PlayerCharacter, main: string, off?: string): PlayerCharacter {
  const ids = [main, ...(off ? [off] : [])];
  return { ...pc, inventory: [...pc.inventory, ...ids.map((itemId) => ({ itemId, quantity: 1 }))], equipped: { ...pc.equipped, mainHand: main, ...(off ? { offHand: off } : {}) }, attuned: ids };
}

interface Fight {
  combat: CombatApi;
  h: Creature;
  foes: Creature[];
  rng: ScriptedRng;
  events: GameEvent[];
}

function fight(pc: PlayerCharacter, defs: string[], tweak: (h: Creature) => void = () => undefined): Fight {
  const h = toCreature(pc, HERO_AT);
  h.maxHp = h.hp = 300;
  tweak(h);
  const foes = defs.map((id, i) => {
    const c = instantiateMonster(MONSTERS.find((m) => m.id === id)!, `f${i}`, { x: 4, y: 3 + i });
    c.ac = 1;
    c.maxHp = c.hp = 400;
    c.actions = [];
    c.abilities = { ...c.abilities, wis: 1, con: 1, dex: 1 };
    return c;
  });
  const rng = new ScriptedRng(7);
  const combat = createCombat([h, ...foes], arena, rng, {});
  const events: GameEvent[] = [];
  const f: Fight = { combat, h, foes, rng, events };
  events.push(...combat.begin());
  skipToHero(f);
  return f;
}

function skipToHero(f: Fight): void {
  for (let i = 0; i < 40 && f.combat.activeId !== 'player' && !f.combat.isOver; i++) f.events.push(...f.combat.execute({ type: 'endTurn' }));
}

/** One weapon attack that hits (a 15 on the d20). */
function swing(f: Fight, foe: string, prefix = 'atk_'): GameEvent[] {
  const weapon = f.h.actions.find((a) => a.id.startsWith(prefix))!;
  f.rng.queue = [15];
  const ev = f.combat.execute({ type: 'action', actionId: weapon.id, targetId: foe });
  f.events.push(...ev);
  return ev;
}

const endTurn = (f: Fight): void => {
  f.events.push(...f.combat.execute({ type: 'endTurn' }));
  skipToHero(f);
};

const smites = (ev: GameEvent[]): { label?: string }[] => ev.filter((e) => e.type === 'smite') as { label?: string }[];
const HOLD = 'runed_longsword_hold_person';
const poolOf = (f: Fight, id: string, off = false): number => f.h.resources[runePoolKey(id, off)]!.current;

describe('runed rarity rule', () => {
  const r = (spellId: string): (typeof RUNE_SPELLS)[number] => RUNE_SPELLS.find((x) => x.spellId === spellId && x.level === (spellId === 'inflict_wounds' ? 4 : x.level))!;
  it('rates spell and bonus apart', () => {
    expect(runeItemRarity(r('call_lightning'), 1)).toBe('rare');
    expect(runeItemRarity(r('call_lightning'), 2)).toBe('veryRare');
    expect(runeItemRarity(r('ice_knife'), 2)).toBe('rare');
    expect(runeItemRarity(r('ice_knife'), 1)).toBe('uncommon');
    expect(runeItemRarity(r('confusion'), 2)).toBe('veryRare');
    expect(runeItemRarity(r('confusion'), 3)).toBe('legendary');
  });
  it('keeps the default ids and adds _p only for the variant', () => {
    expect(runedId('longsword', r('call_lightning'))).toBe('runed_longsword_call_lightning');
    expect(runedId('longsword', r('call_lightning'), 2)).toBe('runed_longsword_call_lightning_p2');
    expect(getItem('runed_scimitar_call_lightning_p2')!.name).toBe('+2 Runed Scimitar of Call Lightning');
  });
});

describe('Confusion', () => {
  it('Confusion rune confuses a target on a failed save; Flame Blade is melee only', () => {
    expect(runeBases(RUNE_SPELLS.find((x) => x.spellId === 'flame_blade')!)).not.toContain('longbow');
    const f = fight(armed(fighter(), 'runed_longsword_confusion'), [humanoid]);
    const ev = swing(f, 'f0');
    expect(smites(ev).map((x) => x.label)).toEqual(['Confusion!']);
    expect(f.foes[0]!.conditions.some((c) => c.condition === 'confused')).toBe(true);
    expect(poolOf(f, 'runed_longsword_confusion')).toBe(3);
  });
});

describe('runed weapon items', () => {
  const runed = MAGIC_ITEMS.filter((i) => i.id.startsWith('runed_'));

  it('exists for every base and spell, by tier, as an ORIGINAL +1/+2 attunement weapon', () => {
    expect(runed).toHaveLength(RUNE_SPELLS.reduce((n, r) => n + runeBases(r).length * runeBonuses(r).length, 0));
    for (const r of RUNE_SPELLS) for (const bonus of runeBonuses(r)) for (const b of runeBases(r)) {
      const item = getItem(runedId(b, r, bonus))!;
      expect(item, runedId(b, r, bonus)).toBeDefined();
      expect(item.rarity).toBe(runeItemRarity(r, bonus));
      expect(item.attunement).toBe(true);
      expect(ORIGINAL_ITEM_IDS.has(item.id)).toBe(true);
      expect(item.magicBonus).toBeUndefined();
      const bp = item.passives!.find((p) => p.type === 'weaponBonus');
      expect(bp && 'amount' in bp ? bp.amount : 0).toBe(bonus);
      const rune = item.passives!.find((p) => p.type === 'runedSpell');
      expect(rune && rune.type === 'runedSpell' ? [rune.dc, rune.attack] : []).toEqual(r.rarity === 'uncommon' ? [13, 5] : r.rarity === 'rare' ? [15, 7] : r.rarity === 'veryRare' ? [17, 9] : [19, 11]);
    }
  });

  it('has the table by tier and list', () => {
    const lists = (rarity: string): Set<string> => new Set(runed.filter((i) => i.rarity === rarity).flatMap((i) => i.passives!.flatMap((p) => (p.type === 'runedSpell' ? p.lists : []))));
    expect([...lists('uncommon')].sort()).toEqual(['cleric', 'druid', 'wizard']);
    expect([...lists('rare')].sort()).toEqual(['cleric', 'druid', 'wizard']);
    expect([...lists('veryRare')].sort()).toEqual(['cleric', 'druid', 'wizard']);
    expect([...lists('legendary')]).toContain('wizard');
    const hold = getItem(HOLD)!;
    expect(hold.name).toBe('+1 Runed Longsword of Hold Person');
    expect(hold.description).toBe('Once per fight, on a hit, casts Hold Person (DC 15). 4 charges per floor.');
    expect(getItem('runed_longsword_fire_bolt')!.description).toContain('4 charges per floor');
    expect(getItem('runed_longsword_inflict_wounds_l4')!.rarity).toBe('veryRare');
  });
});

describe('runed weapon in a fight', () => {
  it('fires on a hit with the weapon DC, costs no action or charge but one of four, and gives the hero no chip', () => {
    const f = fight(armed(fighter(), HOLD), [humanoid]);
    expect(f.h.riders).toBeUndefined();
    expect(f.h.resources[runePoolKey(HOLD, false)]).toMatchObject({ current: 4, max: 4, refresh: 'floor' });
    const ev = swing(f, 'f0');
    expect(smites(ev).map((s) => s.label)).toEqual(['Hold Person!']);
    const save = ev.find((e) => e.type === 'saveRoll') as { dc: number } | undefined;
    expect(save?.dc).toBe(15);
    expect(poolOf(f, HOLD)).toBe(3);
    expect(f.foes[0]!.conditions.some((c) => c.condition === 'paralyzed')).toBe(true);
    expect(f.combat.turn.bonusUsed).toBe(false);
    expect(f.h.resources['_concentration']).toBeUndefined();
  });

  it('never fires at an invalid target and wastes no charge', () => {
    const f = fight(armed(fighter(), HOLD), [beast]);
    expect(smites(swing(f, 'f0'))).toHaveLength(0);
    expect(poolOf(f, HOLD)).toBe(4);
  });

  it('does not hold again while its first hold runs, and a hold does not end on damage', () => {
    const f = fight(armed(fighter(), HOLD), [humanoid, humanoid]);
    swing(f, 'f0');
    endTurn(f);
    expect(smites(swing(f, 'f1'))).toHaveLength(0);
    expect(poolOf(f, HOLD)).toBe(3);
  });

  it('fires once per fight per weapon, not once per turn', () => {
    const id = 'runed_longsword_chromatic_orb';
    const f = fight(armed(fighter(), id), [humanoid], (h) => (h.resources['_attacks'] = { name: 'Attacks', current: 2, max: 0, refresh: 'longRest' }));
    swing(f, 'f0');
    swing(f, 'f0');
    expect(f.events.filter((e) => e.type === 'smite')).toHaveLength(1);
    expect(poolOf(f, id)).toBe(3);
    endTurn(f);
    swing(f, 'f0');
    expect(f.events.filter((e) => e.type === 'smite')).toHaveLength(1);
    expect(poolOf(f, id)).toBe(3);
  });

  it('a cantrip rune spends a charge like any other and fires on the first hit of the fight only', () => {
    const id = 'runed_longsword_fire_bolt';
    const f = fight(armed(fighter(), id), [beast]);
    expect(poolOf(f, id)).toBe(4);
    expect(smites(swing(f, 'f0')).map((s) => s.label)).toEqual(['Fire Bolt!']);
    expect(poolOf(f, id)).toBe(3);
    endTurn(f);
    expect(smites(swing(f, 'f0'))).toHaveLength(0);
    expect(poolOf(f, id)).toBe(3);
  });

  it('two runed weapons each have their own charges and both fire, the off-hand attack costing the bonus action only', () => {
    const f = fight(armed(fighter(), 'runed_scimitar_chromatic_orb', 'runed_shortsword_ray_of_sickness'), [beast]);
    expect(poolOf(f, 'runed_scimitar_chromatic_orb')).toBe(4);
    expect(poolOf(f, 'runed_shortsword_ray_of_sickness', true)).toBe(4);
    swing(f, 'f0');
    swing(f, 'f0', 'offhand_');
    expect(f.events.filter((e) => e.type === 'smite')).toHaveLength(2);
    expect(poolOf(f, 'runed_scimitar_chromatic_orb')).toBe(3);
    expect(poolOf(f, 'runed_shortsword_ray_of_sickness', true)).toBe(3);
  });

  it('every spell fires at one target', () => {
    for (const r of RUNE_SPELLS) {
      const id = runedId(r.bow ? 'longbow' : 'longsword', r);
      const pc = armed(fighter(), id);
      const f = fight(r.bow ? { ...pc, equipped: { ...pc.equipped, mainHand: undefined, ranged: id } } : pc, [humanoid]);
      if (r.bow) f.foes[0]!.pos = { x: 10, y: 4 };
      expect(smites(swing(f, 'f0')).length, r.spellId).toBe(1);
    }
  });

  it('a hero can carry a runed bow', () => {
    const pc = armed(fighter(), 'runed_longbow_chromatic_orb');
    const f = fight({ ...pc, equipped: { ...pc.equipped, mainHand: undefined, ranged: 'runed_longbow_chromatic_orb' } }, [beast]);
    expect(smites(swing(f, 'f0'))).toHaveLength(1);
  });
});

describe('runed bows', () => {
  const bow = (spell: string, base = 'longbow'): PlayerCharacter => {
    const id = `runed_${base}_${spell}`;
    const pc = armed(fighter(), id);
    return { ...pc, equipped: { ...pc.equipped, mainHand: undefined, ranged: id } };
  };

  it('are legendary and +3 at the top, bows only, charges in their own tunable', () => {
    const legendary = MAGIC_ITEMS.filter((i) => i.rarity === 'legendary' && i.id.startsWith('runed_'));
    // Level 6 spells (bows) and the +3 variants of very rare spells; every legendary one is +3.
    for (const i of legendary) expect(i.passives!.find((p) => p.type === 'weaponBonus'), i.id).toMatchObject({ amount: 3 });
    for (const id of ['runed_longbow_chain_lightning', 'runed_longbow_disintegrate', 'runed_shortbow_chain_lightning', 'runed_shortbow_disintegrate']) expect(legendary.map((i) => i.id)).toContain(id);
    for (const r of RUNE_SPELLS.filter((x) => BOW_RUNE_SPELLS.has(x.spellId))) expect(runeBases(r)).toEqual(RUNE_BOW_BASES);
  });

  /** A hero with a runed bow at (3,4), foes at the given cells and, optionally, an ally; the hero's turn has begun. */
  function skirmish(spell: string, foeAt: number[][], allyAt?: number[]) {
    const h = toCreature(bow(spell), HERO_AT);
    h.maxHp = h.hp = 300;
    const foes = foeAt.map(([x, y], i) => {
      const c = instantiateMonster(MONSTERS.find((m) => m.id === beast)!, `f${i}`, { x: x!, y: y! });
      c.ac = 1; c.maxHp = c.hp = 400; c.actions = []; c.abilities = { ...c.abilities, dex: 1 };
      return c;
    });
    const ally = allyAt ? instantiateMonster(MONSTERS.find((m) => m.id === beast)!, 'ally', { x: allyAt[0]!, y: allyAt[1]! }) : undefined;
    if (ally) {
      ally.faction = 'ally';
      ally.maxHp = ally.hp = 400;
      ally.actions = [];
      ally.abilities = { ...ally.abilities, dex: 1 };
    }
    const rng = new ScriptedRng(7);
    const combat = createCombat([h, ...(ally ? [ally] : []), ...foes], arena, rng, {});
    combat.begin();
    for (let i = 0; i < 40 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
    const shoot = (target = 'f0'): void => {
      rng.queue = [15];
      combat.execute({ type: 'action', actionId: h.actions.find((a) => a.id.startsWith('atk_'))!.id, targetId: target });
    };
    return { h, foes, ally, combat, shoot };
  }

  it('Fireball is centred on the creature hit, hurts only those in the area, and fires when the shot is clean', () => {
    const k = skirmish('fireball', [[9, 4], [10, 4], [14, 8]], [4, 1]);
    expect(k.combat.runePreview?.(k.h.actions.find((a) => a.id.startsWith('atk_'))!.id, 'f0')?.text).toBe('Fireball will fire');
    k.shoot();
    expect(k.foes[0]!.hp).toBeLessThan(400);
    expect(k.foes[1]!.hp).toBeLessThan(400);
    expect(k.foes[2]!.hp).toBe(400);
    expect(k.ally!.hp).toBe(400);
    expect(k.h.hp).toBe(300);
    expect(k.h.resources[runePoolKey('runed_longbow_fireball', false)]).toMatchObject({ current: 3, max: 4 });
  });

  it('holds fire when the hero or an ally would be caught, and spends no charge', () => {
    const pool = runePoolKey('runed_longbow_fireball', false);
    const withAlly = skirmish('fireball', [[9, 4]], [9, 5]);
    expect(withAlly.combat.runePreview?.(withAlly.h.actions.find((a) => a.id.startsWith('atk_'))!.id, 'f0')?.text).toBe('Fireball held: ally in the blast');
    withAlly.shoot();
    expect(withAlly.foes[0]!.hp).toBeGreaterThan(350);
    expect(withAlly.ally!.hp).toBe(400);
    expect(withAlly.h.resources[pool]!.current).toBe(4);
    const near = skirmish('fireball', [[6, 4]]);
    near.shoot();
    expect(near.foes[0]!.hp).toBeGreaterThan(350);
    expect(near.h.hp).toBe(300);
    expect(near.h.resources[pool]!.current).toBe(4);
  });

  it('an area spell cast by the engine does hurt an ally and the hero inside it', () => {
    const k = skirmish('fireball', [[9, 4]], [9, 5]);
    const cast = runeAction({ spellId: 'fireball', level: 3, dc: 15, attack: 7 }, false)!;
    k.h.actions.push({ ...cast, id: 'test_fb', cost: 'action' });
    k.combat.execute({ type: 'action', actionId: 'test_fb', point: { x: 9, y: 4 } });
    expect(k.ally!.hp).toBeLessThan(400);
    expect(k.foes[0]!.hp).toBeLessThan(400);
  });

  it('Lightning Bolt runs from the archer through the target', () => {
    const h = toCreature(bow('lightning_bolt'), { x: 3, y: 4 });
    h.maxHp = h.hp = 300;
    const foes = [[8, 4], [12, 4], [8, 7]].map(([x, y], i) => {
      const c = instantiateMonster(MONSTERS.find((m) => m.id === beast)!, `f${i}`, { x: x!, y: y! });
      c.ac = 1; c.maxHp = c.hp = 400; c.actions = []; c.abilities = { ...c.abilities, dex: 1 };
      return c;
    });
    const rng = new ScriptedRng(7);
    const combat = createCombat([h, ...foes], arena, rng, {});
    combat.begin();
    for (let i = 0; i < 40 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
    rng.queue = [15];
    combat.execute({ type: 'action', actionId: h.actions.find((a) => a.id.startsWith('atk_'))!.id, targetId: 'f0' });
    expect(foes[0]!.hp).toBeLessThan(400);
    expect(foes[1]!.hp).toBeLessThan(400);
    expect(foes[2]!.hp).toBe(400);
  });

  it('Chain Lightning strikes the target and three others within 30 ft, one roll, dice 10d8', () => {
    const h = toCreature(bow('chain_lightning'), { x: 3, y: 4 });
    h.maxHp = h.hp = 300;
    const spots = [[8, 4], [9, 4], [9, 5], [10, 4], [10, 5], [14, 8]];
    const foes = spots.map(([x, y], i) => {
      const c = instantiateMonster(MONSTERS.find((m) => m.id === beast)!, `f${i}`, { x: x!, y: y! });
      c.ac = 1; c.maxHp = c.hp = 1000; c.actions = []; c.abilities = { ...c.abilities, dex: 1 };
      return c;
    });
    const rng = new ScriptedRng(7);
    const combat = createCombat([h, ...foes], arena, rng, {});
    combat.begin();
    for (let i = 0; i < 40 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
    rng.queue = [15];
    combat.execute({ type: 'action', actionId: h.actions.find((a) => a.id.startsWith('atk_'))!.id, targetId: 'f0' });
    const hit = foes.filter((c) => c.hp < 1000);
    expect(hit).toHaveLength(4);
    expect(foes[5]!.hp).toBe(1000);
    expect(getItem('runed_longbow_chain_lightning')!.description).toContain('Chain Lightning');
  });

  it('Lightning Bolt holds fire when an ally stands on the line', () => {
    const k = skirmish('lightning_bolt', [[8, 4]], [6, 4]);
    k.shoot();
    expect(k.foes[0]!.hp).toBeGreaterThan(350);
    expect(k.ally!.hp).toBe(400);
    expect(k.h.resources[runePoolKey('runed_longbow_lightning_bolt', false)]!.current).toBe(4);
  });

  it('only bow users are shown the area bows', () => {
    const f = fighter();
    const r = createCharacter(buildFromPreset(RANGER.presets[0]!, 'criminal', { classId: 'ranger' }));
    expect(lootFit(f, getItem('runed_longbow_fireball')!)).toBeLessThan(0.5);
    expect(lootFit(f, getItem('runed_longbow_fireball')!)).toBeLessThan(lootFit(r, getItem('runed_longbow_fireball')!) + 1);
  });
});

describe('runed weapon charges', () => {
  it('survive the fight, refill on a new floor, and a long rest gives 1d4 (capped), a short rest none', () => {
    const f = fight(armed(fighter(), 'runed_longsword_chromatic_orb'), [beast]);
    swing(f, 'f0');
    const key = runePoolKey('runed_longsword_chromatic_orb', false);
    const after = syncFromCreature(f.h.id === 'player' ? armed(fighter(), 'runed_longsword_chromatic_orb') : fighter(), f.h);
    expect(after.resources[key]!.current).toBe(3);
    const spent = { ...after, resources: { ...after.resources, [key]: { ...after.resources[key]!, current: 1 } } };
    for (const seed of [1, 2, 3, 4, 5]) {
      const roll = new Rng(seed).int(1, 4);
      expect(longRest(spent, new Rng(seed)).resources[key]!.current).toBe(Math.min(4, 1 + roll));
    }
    expect(longRest({ ...spent, resources: { ...spent.resources, [key]: { ...spent.resources[key]!, current: 3 } } }, new Rng(3)).resources[key]!.current).toBe(4);
    expect(takeShortRest(spent, new Rng(3)).pc.resources[key]!.current).toBe(1);
    expect(enterFloor(spent).resources[key]!.current).toBe(4);
    expect(previewRest(spent, null, 'long', { shortRestsLeft: 3 }).gains.some((g) => g.includes('+1d4 charges'))).toBe(true);
  });
});

describe('runed weapon loot', () => {
  const isRuned = (id: string): boolean => id.startsWith('runed_');

  it('joins the chest pools by rarity, never the shops', () => {
    const at = (d: number): Set<string> => new Set(wondersAt(d).filter((i) => isRuned(i.id)).map((i) => i.rarity as string));
    expect([...at(3)]).toEqual([]);
    expect([...at(4)]).toEqual(['uncommon']);
    expect([...at(9)].sort()).toEqual(['rare', 'uncommon']);
    expect([...at(15)].sort()).toEqual(['rare', 'uncommon', 'veryRare']);
    for (const d of [1, 4, 9, 15, 20]) expect(shopStock(d).some((i) => isRuned(i.id) && i.id !== curioFor(d, 0)?.id)).toBe(false);
    let found = 0;
    for (let s = 0; s < 400; s++) found += chestLoot(15, new Rng(s), { boss: true }).items.filter((i) => isRuned(i.itemId)).length;
    expect(found).toBeGreaterThan(0);
  });

  it('leans toward the hero\'s own spell list and a base that suits the build', () => {
    const fit = (pc: PlayerCharacter, id: string): number => lootFit(pc, getItem(id)!);
    const f = fighter();
    expect(fit(f, 'runed_longsword_chromatic_orb')).toBeGreaterThan(fit(f, 'runed_longsword_guiding_bolt') * 3);
    const p = createCharacter(buildFromPreset(PALADIN.presets[0]!, 'criminal', { classId: 'paladin' }));
    expect(fit(p, 'runed_longsword_guiding_bolt')).toBeGreaterThan(fit(p, 'runed_longsword_chromatic_orb') * 3);
    const r = createCharacter(buildFromPreset(RANGER.presets[0]!, 'criminal', { classId: 'ranger' }));
    expect(fit(r, 'runed_longsword_starry_wisp')).toBeGreaterThan(fit(r, 'runed_longsword_fire_bolt') * 3);
    expect(fit(f, 'runed_longsword_chromatic_orb')).toBeGreaterThan(fit(f, 'runed_longbow_chromatic_orb'));
  });
});
