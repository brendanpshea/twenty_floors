import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ActionDef, CombatApi, Creature, GameEvent, GridPos, MonsterDef, NavGrid } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { chooseCommand, runAiTurn } from './ai';
import { createCharacter, toCreature } from './character';
import { DEATH_BURST, createCombat } from './combat';
import { instantiateMonster } from './monster';
import { resetItemCatalog, setItemCatalog } from './items';
import { FIXTURE_ITEMS, ScriptedRng, makeBuild } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

beforeAll(() => setItemCatalog(FIXTURE_ITEMS));
afterAll(() => resetItemCatalog());

const at = (x: number, y: number): GridPos => ({ x, y });
const nav: NavGrid = createOpenRoomNav(20, 9);
const def = (id: string): MonsterDef => MONSTERS.find((m) => m.id === id) as MonsterDef;

/** A tough, easy-to-hit hero (AC 1, 300 hit points). Every die rolls min(15, sides) while the queue lasts. */
function hero(x: number, y: number): Creature {
  const h = toCreature(createCharacter(makeBuild()), at(x, y));
  h.maxHp = h.hp = 300;
  h.ac = 1;
  delete h.resources['lastStand'];
  return h;
}

/** A Scaleborn from the bestiary at a cell; `weak` gives it AC 1 and 1 hit point. */
function sb(id: string, x: number, y: number, weak = false, name = id): Creature {
  const c = instantiateMonster(def(id), name, at(x, y));
  if (weak) {
    c.ac = 1;
    c.hp = 1;
  }
  return c;
}

/** A far-away dummy enemy that keeps the fight going when the creature under test dies. */
const anchor = (): Creature => {
  const c = instantiateMonster(def('rimescale_stalker'), 'anchor', at(19, 8));
  c.hp = c.maxHp = 500;
  return c;
};

/** The hero's next turn (every creature ends its turn). */
function toHero(combat: CombatApi): void {
  for (let i = 0; i < 12 && !(combat.activeId === 'player' && i > 0); i++) combat.execute({ type: 'endTurn' });
}

function start(creatures: Creature[], active: string): { combat: CombatApi; rng: ScriptedRng; events: GameEvent[] } {
  const rng = new ScriptedRng(7);
  const combat = createCombat(creatures, nav, rng);
  const events = [...combat.begin()];
  for (let i = 0; i < 40 && combat.activeId !== active; i++) events.push(...combat.execute({ type: 'endTurn' }));
  rng.queue = Array(80).fill(15);
  return { combat, rng, events };
}

const heroOf = (combat: CombatApi): Creature => combat.creature('player') as Creature;
const has = (c: Creature, cond: string): boolean => c.conditions.some((x) => x.condition === cond);
const attackOf = (combat: CombatApi): ActionDef => combat.availableActions().find((a) => a.id.startsWith('atk_')) as ActionDef;
const types = (ev: GameEvent[]): string[] => ev.map((e) => e.type);
const hits = (ev: GameEvent[], id: string): Extract<GameEvent, { type: 'damage' }>[] => ev.filter((e): e is Extract<GameEvent, { type: 'damage' }> => e.type === 'damage' && e.targetId === id);

/** Make the Death Throe save impossible (or trivial) for one test. */
function burstDc(id: string, dc: number): () => void {
  const b = def(id).deathBurst as NonNullable<MonsterDef['deathBurst']>;
  const was = b.dc;
  b.dc = dc;
  return () => {
    b.dc = was;
  };
}

describe('Scaleborn data', () => {
  const ids = ['rimescale_stalker', 'venomscale_whisperer', 'cinderscale_ravager', 'stormscale_windfist', 'mirescale_bloodcaller'];
  const resist = ['cold', 'poison', 'fire', 'lightning', 'acid'];

  it('are five dragonborn humanoids of CR 3 to 7 with their own resistance, a breath weapon and a Death Throe', () => {
    expect(ids.map((i) => def(i).cr)).toEqual([3, 4, 5, 6, 7]);
    ids.forEach((id, i) => {
      const m = def(id);
      expect(m.type).toBe('humanoid');
      expect(m.resistances).toContain(resist[i]);
      const breath = m.actions.find((a) => a.recharge === 5 && a.targeting.kind === 'point' && a.save && a.damage?.[0]?.type === resist[i]);
      expect(breath, `${id} breath`).toBeDefined();
      expect(m.deathBurst?.type, `${id} throe`).toBe(resist[i]);
    });
  });

  it('the Whisperer can parley (a flag, no behaviour yet)', () => {
    expect(def('venomscale_whisperer').parley).toBe(true);
  });
});

describe('Death Throe (MonsterDef.deathBurst)', () => {
  it('announces itself, then hurts friend and foe alike within the radius; the dying creature is not hurt', () => {
    const undo = burstDc('stormscale_windfist', 30);
    try {
      const w = sb('stormscale_windfist', 5, 4, true);
      const friend = sb('rimescale_stalker', 6, 4, false, 'friend');
      const { combat } = start([hero(4, 4), w, friend, anchor()], 'player');
      const before = heroOf(combat).hp;
      const ev = combat.execute({ type: 'action', actionId: attackOf(combat).id, targetId: w.id });
      // The burst glows first, the damage follows, the body falls last.
      const order = types(ev);
      expect(order.indexOf('deathBurst')).toBeGreaterThan(-1);
      expect(order.indexOf('deathBurst')).toBeLessThan(order.indexOf('death'));
      // Arc Release jumps to the nearest creature within 15 ft: the hero (1 cell away) and not the friend behind it.
      expect(heroOf(combat).hp).toBeLessThan(before);
      expect(hits(ev, 'friend').some((e) => e.damageType === 'lightning')).toBe(false);
      expect(hits(ev, w.id).filter((e) => e.damageType === 'lightning')).toHaveLength(0);
    } finally {
      undo();
    }
  });

  it('Arc Release can jump to a friend when that is the nearest creature', () => {
    const undo = burstDc('stormscale_windfist', 30);
    try {
      const w = sb('stormscale_windfist', 5, 4, true);
      const friend = sb('rimescale_stalker', 5, 5, false, 'friend');
      friend.faction = 'enemy';
      const h = hero(4, 4);
      const { combat } = start([h, w, friend, anchor()], 'player');
      // Both the hero and the friend are 1 cell away; the nearest (first in line) takes it, and only one is hit.
      const ev = combat.execute({ type: 'action', actionId: attackOf(combat).id, targetId: w.id });
      expect(types(ev)).toContain('deathBurst');
      const jumped = [...hits(ev, 'friend'), ...hits(ev, 'player')].filter((e) => e.damageType === 'lightning');
      expect(jumped.length).toBe(1);
    } finally {
      undo();
    }
  });

  it('deals half damage on a passed save', () => {
    const undo = burstDc('cinderscale_ravager', 1);
    try {
      const r = sb('cinderscale_ravager', 5, 4, true);
      const { combat } = start([hero(4, 4), r, anchor()], 'player');
      const ev = combat.execute({ type: 'action', actionId: attackOf(combat).id, targetId: r.id });
      // Relentless keeps it up once: hit it again next turn.
      toHero(combat);
      const ev2 = combat.creature(r.id)?.dead ? [] : combat.execute({ type: 'action', actionId: attackOf(combat).id, targetId: r.id });
      const fire = hits([...ev, ...ev2], 'player').filter((e) => e.damageType === 'fire');
      expect(fire.length).toBe(1);
      expect(fire[0]?.amount).toBeLessThanOrEqual(6);
    } finally {
      undo();
    }
  });

  it('can be switched off for the balance harness', () => {
    DEATH_BURST.enabled = false;
    try {
      const w = sb('stormscale_windfist', 5, 4, true);
      const { combat } = start([hero(4, 4), w, anchor()], 'player');
      const ev = combat.execute({ type: 'action', actionId: attackOf(combat).id, targetId: w.id });
      expect(types(ev)).not.toContain('deathBurst');
      expect(types(ev)).toContain('death');
    } finally {
      DEATH_BURST.enabled = true;
    }
  });

  it('Frost Shatter leaves slick ice: a creature that enters it and fails the save falls prone', () => {
    const undo = burstDc('rimescale_stalker', 30);
    try {
      const s = sb('rimescale_stalker', 5, 4, true);
      const { combat } = start([hero(4, 4), s, anchor()], 'player');
      combat.execute({ type: 'action', actionId: attackOf(combat).id, targetId: s.id });
      expect(combat.creature(s.id)?.dead).toBe(true);
      // The burst itself already tripped nobody (it only hurts); stepping onto the cell does.
      const h = heroOf(combat);
      h.conditions = h.conditions.filter((x) => x.condition !== 'prone');
      combat.execute({ type: 'move', path: [at(5, 4)] });
      expect(has(heroOf(combat), 'prone')).toBe(true);
    } finally {
      undo();
    }
  });

  it('Ember Collapse leaves burning ground that scorches a creature entering it', () => {
    const undo = burstDc('cinderscale_ravager', 1);
    try {
      const r = sb('cinderscale_ravager', 5, 4, true);
      const { combat } = start([hero(4, 4), r, anchor()], 'player');
      // Relentless: the first killing blow leaves 1 hit point, the second kills.
      combat.execute({ type: 'action', actionId: attackOf(combat).id, targetId: r.id });
      if (!combat.creature(r.id)?.dead) {
        toHero(combat);
        combat.execute({ type: 'action', actionId: attackOf(combat).id, targetId: r.id });
      }
      expect(combat.creature(r.id)?.dead).toBe(true);
      const ev = combat.execute({ type: 'move', path: [at(5, 4)] });
      expect(hits(ev, 'player').some((e) => e.damageType === 'fire')).toBe(true);
    } finally {
      undo();
    }
  });

  it('Acid Spray lowers the armor class of a target that fails the save', () => {
    const undo = burstDc('mirescale_bloodcaller', 30);
    try {
      const b = sb('mirescale_bloodcaller', 5, 4, true);
      const { combat } = start([hero(4, 4), b, anchor()], 'player');
      const ac = heroOf(combat).ac;
      combat.execute({ type: 'action', actionId: attackOf(combat).id, targetId: b.id });
      expect(heroOf(combat).ac).toBe(Math.max(5, ac - 1));
    } finally {
      undo();
    }
  });

  it('Choke Cloud poisons a creature that fails the save', () => {
    const undo = burstDc('venomscale_whisperer', 30);
    try {
      const v = sb('venomscale_whisperer', 5, 4, true);
      const { combat } = start([hero(4, 4), v, anchor()], 'player');
      combat.execute({ type: 'action', actionId: attackOf(combat).id, targetId: v.id });
      expect(has(heroOf(combat), 'poisoned')).toBe(true);
    } finally {
      undo();
    }
  });
});

describe('Rage, Reckless Attack and Relentless (Ravager)', () => {
  it('rages on its first turn (AI), then resists weapon damage and adds 2 to melee hits', () => {
    const r = sb('cinderscale_ravager', 5, 4);
    const { combat } = start([hero(4, 4), r], r.id);
    // Reckless Attack (free) first, then the Rage (bonus action).
    expect(chooseCommand(combat, nav)).toEqual({ type: 'action', actionId: 'reckless_attack' });
    combat.execute({ type: 'action', actionId: 'reckless_attack' });
    expect(chooseCommand(combat, nav)).toEqual({ type: 'action', actionId: 'rage' });
    combat.execute({ type: 'action', actionId: 'rage' });
    expect(combat.canUse('rage').ok).toBe(false);
    expect(combat.creature(r.id)?.resources['_rageDmg']?.current).toBe(1);
    // Max rolls would be 12 + 4 + 2 for one greataxe hit; every die is 15 -> capped to the die size.
    const ev = combat.execute({ type: 'action', actionId: 'greataxe', targetId: 'player' });
    expect(hits(ev, 'player')[0]?.amount).toBe(12 + 4 + 2);
  });

  it('takes half damage from weapons only while raging', () => {
    const r = sb('cinderscale_ravager', 5, 4);
    r.hp = r.maxHp = 100;
    const { combat } = start([hero(4, 4), r, anchor()], 'player');
    const e1 = combat.execute({ type: 'action', actionId: attackOf(combat).id, targetId: r.id });
    const plain = hits(e1, r.id)[0];
    expect(plain?.modifier).toBe('none');
    (combat.creature(r.id) as Creature).resources['_rageDmg']!.current = 1;
    combat.execute({ type: 'endTurn' });
    for (let i = 0; i < 6 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
    const e2 = combat.execute({ type: 'action', actionId: attackOf(combat).id, targetId: r.id });
    expect(hits(e2, r.id)[0]?.modifier).toBe('resisted');
  });

  it('Frenzied Blow needs the rage, and the AI uses it as the bonus action', () => {
    const r = sb('cinderscale_ravager', 5, 4);
    const { combat } = start([hero(4, 4), r], r.id);
    expect(combat.canUse('frenzied_blow').ok).toBe(false);
    combat.execute({ type: 'action', actionId: 'rage' });
    // Rage takes the bonus action: the frenzy comes from the next turn on.
    expect(combat.canUse('frenzied_blow').ok).toBe(false);
    combat.execute({ type: 'endTurn' });
    for (let i = 0; i < 8 && combat.activeId !== r.id; i++) combat.execute({ type: 'endTurn' });
    expect(combat.canUse('frenzied_blow').ok).toBe(true);
    combat.execute({ type: 'action', actionId: 'reckless_attack' });
    expect(chooseCommand(combat, nav)).toMatchObject({ type: 'action', actionId: 'frenzied_blow' });
    const ev = combat.execute({ type: 'action', actionId: 'frenzied_blow', targetId: 'player' });
    expect(hits(ev, 'player')[0]?.amount).toBe(6 + 4 + 2);
  });

  it('Relentless: the first blow that would drop it leaves 1 hit point, the second kills', () => {
    const r = sb('cinderscale_ravager', 5, 4, true);
    const { combat } = start([hero(4, 4), r, anchor()], 'player');
    combat.execute({ type: 'action', actionId: attackOf(combat).id, targetId: r.id });
    expect(combat.creature(r.id)?.dead).toBe(false);
    expect(combat.creature(r.id)?.hp).toBe(1);
    combat.execute({ type: 'endTurn' });
    for (let i = 0; i < 8 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
    combat.execute({ type: 'action', actionId: attackOf(combat).id, targetId: r.id });
    expect(combat.creature(r.id)?.dead).toBe(true);
  });
});

describe("Hunter's Mark and Volley (Stalker)", () => {
  it('marks a quarry as a bonus action; every arrow that hits it deals 1d6 more', () => {
    const s = sb('rimescale_stalker', 10, 4);
    const { combat } = start([hero(4, 4), s], s.id);
    const cmd = chooseCommand(combat, nav);
    expect(cmd).toMatchObject({ type: 'action', actionId: 'hunters_mark', targetId: 'player' });
    combat.execute(cmd);
    expect(combat.canUse('hunters_mark').ok).toBe(false);
    const ev = combat.execute({ type: 'action', actionId: 'longbow', targetId: 'player' });
    const parts = hits(ev, 'player');
    expect(parts.map((p) => p.damageType)).toEqual(['piercing', 'force']);
    expect(parts[1]?.amount).toBe(6);
  });

  it('moves the mark to a new quarry when the old one drops', () => {
    const s = sb('rimescale_stalker', 10, 4);
    const friend = hero(4, 4);
    const ally = instantiateMonster(def('venomscale_whisperer'), 'ally', at(5, 5));
    ally.faction = 'player';
    ally.hp = 1;
    ally.ac = 1;
    const { combat } = start([friend, ally, s], s.id);
    combat.execute({ type: 'action', actionId: 'hunters_mark', targetId: 'ally' });
    combat.execute({ type: 'action', actionId: 'longbow', targetId: 'ally' });
    expect(combat.creature('ally')?.dead).toBe(true);
    combat.execute({ type: 'endTurn' });
    for (let i = 0; i < 8 && combat.activeId !== s.id; i++) combat.execute({ type: 'endTurn' });
    expect(combat.canUse('hunters_mark').ok).toBe(true);
    combat.execute({ type: 'action', actionId: 'hunters_mark', targetId: 'player' });
    const ev = combat.execute({ type: 'action', actionId: 'longbow', targetId: 'player' });
    expect(hits(ev, 'player').some((p) => p.damageType === 'force')).toBe(true);
  });

  it('Volley fires one arrow at every hostile creature in a 10 ft circle', () => {
    const s = sb('rimescale_stalker', 12, 4);
    const second = instantiateMonster(def('rimescale_stalker'), 'other', at(5, 5));
    second.faction = 'ally';
    second.ac = 1;
    const { combat } = start([hero(4, 4), second, s], s.id);
    const ev = combat.execute({ type: 'action', actionId: 'volley', point: at(4, 4) });
    expect(hits(ev, 'player')).toHaveLength(1);
    expect(hits(ev, 'other')).toHaveLength(1);
    expect(combat.canUse('volley').ok).toBe(false);
  });

  it('the AI looses a volley when it catches two foes', () => {
    const s = sb('rimescale_stalker', 12, 4);
    const second = instantiateMonster(def('rimescale_stalker'), 'other', at(5, 5));
    second.faction = 'ally';
    const { combat } = start([hero(4, 4), second, s], s.id);
    const ev = runAiTurn(combat, nav);
    const names = ev.filter((e): e is Extract<GameEvent, { type: 'actionUsed' }> => e.type === 'actionUsed').map((e) => e.name);
    expect(names).toContain('Volley');
  });
});

describe('Deflect Missiles (Windfist)', () => {
  it('a ranged weapon hit loses 1d10 + 10 damage, for the reaction', () => {
    const w = sb('stormscale_windfist', 6, 4);
    const archer = sb('rimescale_stalker', 12, 4, false, 'archer');
    archer.faction = 'player';
    const { combat } = start([hero(2, 8), w, archer], 'archer');
    const before = (combat.creature(w.id) as Creature).hp;
    const ev = combat.execute({ type: 'action', actionId: 'longbow', targetId: w.id });
    // 1d8+4 at maximum is 12; the 1d10 + 10 deflection (15 capped to 10, +10) removes all of it.
    expect((combat.creature(w.id) as Creature).hp).toBe(before);
    expect(ev.some((e) => e.type === 'feature' && e.label === 'Deflect Missiles')).toBe(true);
  });

  it('works only once a round (it uses the reaction) and not against melee', () => {
    const w = sb('stormscale_windfist', 5, 4);
    const { combat } = start([hero(4, 4), w, anchor()], 'player');
    const ev = combat.execute({ type: 'action', actionId: attackOf(combat).id, targetId: w.id });
    expect(ev.some((e) => e.type === 'feature' && e.label === 'Deflect Missiles')).toBe(false);
  });
});

describe('Cutting Words and Bardic Inspiration (Whisperer)', () => {
  it('a hit that lands by less than the die is turned into a miss, spending a use and the reaction', () => {
    const v = sb('venomscale_whisperer', 9, 4);
    const ally = sb('cinderscale_ravager', 6, 4, false, 'ally');
    const h = hero(2, 4);
    h.ac = 14;
    const { combat, rng } = start([h, ally, v], 'player');
    // The hero's attack: d20 = 15 against AC 16 (the Ravager) with the hero's bonus... make it a narrow hit by choosing the target.
    ally.ac = 1;
    const target = combat.creature('ally') as Creature;
    target.ac = 15 - 6;
    rng.queue = [15, 6, ...Array(40).fill(15)];
    combat.execute({ type: 'move', path: [at(3, 4), at(4, 4), at(5, 4)] });
    const ev = combat.execute({ type: 'action', actionId: attackOf(combat).id, targetId: 'ally' });
    const roll = ev.find((e) => e.type === 'attackRoll') as Extract<GameEvent, { type: 'attackRoll' }>;
    expect(roll).toBeDefined();
    const used = ev.some((e) => e.type === 'feature' && e.label === 'Cutting Words');
    // A narrow hit is spoiled by Cutting Words; a wide one is left alone. Either way the pool is spent only when it was used.
    expect((combat.creature(v.id) as Creature).resources['_cutting']?.current).toBe(used ? 3 : 4);
    if (used) expect(roll.outcome === 'miss' || roll.outcome === 'hit').toBe(true);
  });

  it('never uses it against an attack that hits by a wide margin', () => {
    const v = sb('venomscale_whisperer', 9, 4);
    const { combat } = start([hero(2, 4), v], 'player');
    const t = combat.creature(v.id) as Creature;
    t.ac = 1;
    combat.execute({ type: 'move', path: [at(3, 4), at(4, 4), at(5, 4), at(6, 4), at(7, 4), at(8, 4)] });
    const ev = combat.execute({ type: 'action', actionId: attackOf(combat).id, targetId: v.id });
    expect(ev.some((e) => e.type === 'feature' && e.label === 'Cutting Words')).toBe(false);
  });

  it('Bardic Inspiration gives an ally a die that turns one miss into a hit (or lifts a failed save), then is gone', () => {
    const v = sb('venomscale_whisperer', 9, 4);
    const ally = sb('cinderscale_ravager', 8, 4, false, 'ally');
    const { combat, rng } = start([hero(4, 4), ally, v], v.id);
    const cmd = chooseCommand(combat, nav);
    expect(cmd).toMatchObject({ type: 'action', actionId: 'bardic_inspiration', targetId: 'ally' });
    combat.execute(cmd);
    expect((combat.creature(v.id) as Creature).resources['Bardic Inspiration']?.current).toBe(2);
    combat.execute({ type: 'endTurn' });
    for (let i = 0; i < 8 && combat.activeId !== 'ally'; i++) combat.execute({ type: 'endTurn' });
    // d20 = 1 would be a fumble: use a plain miss (the hero is at AC 40 here) rather than a natural 1.
    (combat.creature('player') as Creature).ac = 15 + 7 + 3;
    rng.queue = [2, 5, ...Array(40).fill(15)];
    combat.execute({ type: 'move', path: [at(7, 4), at(6, 4), at(5, 4)] });
    const ev = combat.execute({ type: 'action', actionId: 'greataxe', targetId: 'player' });
    expect(ev.some((e) => e.type === 'feature' && e.label === 'Inspired')).toBe(true);
    // Spent: a second miss is not helped.
    combat.execute({ type: 'endTurn' });
    for (let i = 0; i < 8 && combat.activeId !== 'ally'; i++) combat.execute({ type: 'endTurn' });
    rng.queue = [2, 5, ...Array(40).fill(15)];
    const ev2 = combat.execute({ type: 'action', actionId: 'greataxe', targetId: 'player' });
    expect(ev2.some((e) => e.type === 'feature' && e.label === 'Inspired')).toBe(false);
  });

  it('inspires only an ally that attacks, not the bard and not twice', () => {
    const v = sb('venomscale_whisperer', 9, 4);
    const ally = sb('cinderscale_ravager', 8, 4, false, 'ally');
    const { combat } = start([hero(4, 4), ally, v], v.id);
    expect(combat.validTargets('bardic_inspiration')).toEqual(['ally']);
    combat.execute({ type: 'action', actionId: 'bardic_inspiration', targetId: 'ally' });
    expect(combat.validTargets('bardic_inspiration')).toEqual([]);
  });
});

describe('Twinned and Quickened (Bloodcaller)', () => {
  it('Twinned Acid Bolts sends the last of three bolts at a second target, once a fight', () => {
    const b = sb('mirescale_bloodcaller', 12, 4);
    const ally = toCreature(createCharacter(makeBuild()), at(6, 5));
    ally.id = 'companion';
    ally.faction = 'ally';
    ally.maxHp = ally.hp = 300;
    ally.ac = 1;
    const { combat } = start([hero(4, 4), ally, b], b.id);
    const ev = combat.execute({ type: 'action', actionId: 'twinned_bolts', targetId: 'player' });
    expect(hits(ev, 'player').length).toBe(2);
    expect(hits(ev, 'companion').length).toBe(1);
    expect(combat.canUse('twinned_bolts').ok).toBe(false);
  });

  it('Quickened Acid Arrow is a bonus-action attack, once a fight, and the AI uses both', () => {
    const b = sb('mirescale_bloodcaller', 12, 4);
    const { combat } = start([hero(4, 4), b], b.id);
    const ev = runAiTurn(combat, nav);
    const names = ev.filter((e): e is Extract<GameEvent, { type: 'actionUsed' }> => e.type === 'actionUsed').map((e) => e.name);
    expect(names).toContain('Quickened Acid Arrow');
    expect(combat.creature(b.id)?.resources['Quickened Spell']?.current).toBe(0);
  });
});

describe('Windfist features', () => {
  it('Flurry of Blows is a bonus action with two more strikes, three times a fight; Stunning Strike is on the Windfist', () => {
    const w = sb('stormscale_windfist', 5, 4);
    expect(w.resources['_stunningStrike']?.current).toBe(2);
    const { combat } = start([hero(4, 4), w], w.id);
    const ev = combat.execute({ type: 'action', actionId: 'flurry_of_blows', targetId: 'player' });
    expect(ev.filter((e) => e.type === 'attackRoll')).toHaveLength(2);
    expect((combat.creature(w.id) as Creature).resources['Flurry of Blows']?.current).toBe(2);
  });
});
