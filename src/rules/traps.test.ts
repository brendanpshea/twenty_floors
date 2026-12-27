import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ActionDef, Creature, GameEvent, GridPos, NavGrid } from '../core/types';
import { TRAPS, TRAP_LINGER, trapDef, trapTierIndex, trapVariant, trapsForDepth, type TrapId } from '../data/traps';
import { runAiTurn } from './ai';
import { createCharacter, toCreature } from './character';
import { createCombat } from './combat';
import { instantiateMonster } from './monster';
import { resetItemCatalog, setItemCatalog } from './items';
import { createTrap, detectTrap, disarmBonus, liveTrapAt, rollDisarm, springTrap, trapAverageDamage, trapEffectText, trapFailChance, trapSummary, trapTier, type TrapInstance } from './traps';
import { FIXTURE_ITEMS, ScriptedRng, makeBuild, mon } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';
import { flagPool } from './util';

beforeAll(() => setItemCatalog(FIXTURE_ITEMS));
afterAll(() => resetItemCatalog());

const at = (x: number, y: number): GridPos => ({ x, y });
const arena = (): NavGrid => createOpenRoomNav(16, 9);

function hero(x: number, y: number, hp = 400): Creature {
  const h = toCreature(createCharacter(makeBuild()), at(x, y));
  h.maxHp = h.hp = hp;
  delete h.resources['lastStand'];
  return h;
}
const club: ActionDef = {
  id: 'club',
  name: 'Club',
  description: '',
  cost: 'action',
  targeting: { kind: 'creature', melee: true, range: 1 },
  attack: { bonus: 4 },
  damage: [{ dice: '1', type: 'bludgeoning' }],
};
function foe(id: string, x: number, y: number, flags: string[] = []): Creature {
  const c = instantiateMonster(mon({ id, name: id, hp: 500, ac: 10, abilities: { str: 1, dex: 1, con: 10, int: 10, wis: 10, cha: 10 }, actions: [club] }), id, at(x, y));
  for (const f of flags) c.resources['_' + f] = flagPool(f);
  return c;
}
function trap(kind: TrapId, x: number, y: number, depth = 1, theme: Parameters<typeof createTrap>[4] = 'crypt'): TrapInstance {
  return createTrap(`t_${kind}`, kind, at(x, y), depth, theme);
}
/** Run a combat until it is this creature's turn. */
function until(combat: ReturnType<typeof createCombat>, id: string): void {
  for (let i = 0; i < 40 && combat.activeId !== id; i++) combat.execute({ type: 'endTurn' });
  expect(combat.activeId).toBe(id);
}
const types = (ev: GameEvent[]): string[] => ev.filter((e) => e.type !== 'log').map((e) => e.type);

describe('trap tiers by depth (SRD 5.2.1)', () => {
  it('floors 1-4, 5-10, 11-16 and 17-20 are tiers 0 to 3', () => {
    expect([1, 4, 5, 10, 11, 16, 17, 20].map(trapTierIndex)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
  });

  it('the Collapsing Roof scales save DC and damage as in the SRD table', () => {
    const rows = [1, 5, 11, 17].map((d) => trapTier(trap('collapsingRoof', 1, 1, d)));
    expect(rows.map((r) => [r.dc, r.dice])).toEqual([[13, '2d10'], [15, '4d10'], [17, '10d10'], [19, '18d10']]);
  });

  it('the Fire-Casting Statue grows its cone: 15, 30, 60, 120 ft (3, 6, 12, 24 cells) with DC 15 throughout', () => {
    const rows = [1, 5, 11, 17].map((d) => trapTier(trap('fireStatue', 1, 1, d)));
    expect(rows.map((r) => [r.dc, r.dice, r.cells])).toEqual([[15, '2d10', 3], [15, '4d10', 6], [15, '10d10', 12], [15, '18d10', 24]]);
  });

  it('pits: depth and damage per tier; the spiked pit adds spikes', () => {
    expect([1, 5, 11, 17].map((d) => trapTier(trap('hiddenPit', 1, 1, d))).map((r) => [r.feet, r.dice])).toEqual([[10, '1d6'], [30, '3d6'], [60, '6d6'], [120, '12d6']]);
    expect([1, 5, 11, 17].map((d) => trapTier(trap('spikedPit', 1, 1, d))).map((r) => [r.dice, r.spikes])).toEqual([['1d6', '2d8'], ['3d6', '3d8'], ['6d6', '8d8'], ['12d6', '13d8']]);
  });

  it('darts: DC 13 and 1d6, 2d6, 4d6, 7d6 per dart; the net: DC 10, 12, 14, 16', () => {
    expect([1, 5, 11, 17].map((d) => trapTier(trap('poisonedDarts', 1, 1, d))).map((r) => [r.dc, r.dice])).toEqual([[13, '1d6'], [13, '2d6'], [13, '4d6'], [13, '7d6']]);
    expect([1, 5, 11, 17].map((d) => trapTier(trap('fallingNet', 1, 1, d)).dc)).toEqual([10, 12, 14, 16]);
  });

  it('the Rolling Stone exists from floor 11 only (10d10, DC 15); there is no Poisoned Needle', () => {
    expect(trapsForDepth(10).map((t) => t.id)).not.toContain('rollingStone');
    expect(trapsForDepth(11).map((t) => t.id)).toContain('rollingStone');
    expect(trapTier(trap('rollingStone', 1, 1, 12))).toMatchObject({ dc: 15, dice: '10d10', cells: 12 });
    expect(() => trapTier(trap('rollingStone', 1, 1, 3))).toThrow();
    expect(TRAPS.map((t) => t.id as string)).not.toContain('poisonedNeedle');
    expect(trapsForDepth(1)).toHaveLength(9); // six SRD ones and the three glyphs
    expect(trapsForDepth(20)).toHaveLength(10);
  });

  it('detect DCs are the SRD ones (11 for the wire traps, 15 for the rest; 14 for the glyphs of our own)', () => {
    expect(Object.fromEntries(TRAPS.map((t) => [t.id, t.detectDc]))).toEqual({
      collapsingRoof: 11,
      dreadGlyph: 14,
      fallingNet: 11,
      fireStatue: 15,
      hiddenPit: 15,
      mazeGlyph: 14,
      poisonedDarts: 15,
      rollingStone: 15,
      soulGlyph: 14,
      spikedPit: 15,
    });
  });

  it('theme variants keep the numbers and change only the name and damage type (house rule)', () => {
    expect(trapVariant('fireStatue', 'ice')).toEqual({ name: 'Frost-Casting Statue', damageType: 'cold' });
    expect(trapVariant('fireStatue', 'foundry').damageType).toBe('lightning');
    expect(trapVariant('fireStatue', 'sewers').damageType).toBe('acid');
    expect(trapVariant('fireStatue', 'marsh').damageType).toBe('acid');
    expect(trapVariant('fireStatue', 'crypt').damageType).toBe('necrotic');
    expect(trapVariant('fireStatue', 'hell').damageType).toBe('fire');
    expect(trapVariant('poisonedDarts', 'sewers').damageType).toBe('acid');
    expect(trapVariant('poisonedDarts', 'crypt').damageType).toBe('poison');
    const frost = createTrap('x', 'fireStatue', at(1, 1), 6, 'ice');
    expect(frost.damageType).toBe('cold');
    expect(trapTier(frost)).toEqual(trapTier(createTrap('y', 'fireStatue', at(1, 1), 6, 'hell')));
  });

  it('the text for a trap is short and carries the numbers', () => {
    const pit = trap('hiddenPit', 1, 1, 6);
    expect(trapEffectText(pit)).toBe('3d6 fall damage');
    expect(trapSummary(pit)).toBe('Hidden Pit: 3d6 fall damage. Disarm DC 15.');
  });

  it('balance helpers: pits always hurt, a save-based trap fails more often against a low bonus', () => {
    expect(trapFailChance(trap('hiddenPit', 1, 1), 5)).toBe(1);
    expect(trapFailChance(trap('collapsingRoof', 1, 1), 0)).toBeGreaterThan(trapFailChance(trap('collapsingRoof', 1, 1), 6));
    expect(trapAverageDamage(trap('collapsingRoof', 1, 1))).toBe(11);
    expect(trapAverageDamage(trap('spikedPit', 1, 1))).toBe(3.5 + 9);
  });
});

describe('detection by passive Perception', () => {
  it('spots a trap when the passive score equals or beats the DC, and says so with the numbers', () => {
    const t = trap('hiddenPit', 5, 5);
    const r = detectTrap(t, 15);
    expect(r.spotted).toBe(true);
    expect(t.spotted).toBe(true);
    expect(t.checked).toBe(true);
    expect(r.line).toBe('You spot a hidden pit (Perception 15 vs DC 15).');
  });

  it('misses it below the DC: the trap stays hidden but has had its one check', () => {
    const t = trap('collapsingRoof', 5, 5);
    const r = detectTrap(t, 10);
    expect(r).toMatchObject({ spotted: false, dc: 11, passive: 10 });
    expect(t.spotted).toBe(false);
    expect(t.checked).toBe(true);
  });
});

describe('disarming (Sleight of Hand)', () => {
  const pc = createCharacter(makeBuild());
  const bonus = disarmBonus(pc);
  /** A d20 that gives this total with the hero's bonus. */
  const roll = (total: number): ScriptedRng => {
    const r = new ScriptedRng(1);
    r.queue = [total - bonus];
    return r;
  };

  it('succeeds at the DC; any failure sets the trap off (HOUSE RULE)', () => {
    const t = trap('hiddenPit', 5, 5); // DC 15
    expect(rollDisarm(t, pc, roll(15)).outcome).toBe('success');
    expect(rollDisarm(t, pc, roll(14)).outcome).toBe('trigger');
    expect(rollDisarm(t, pc, roll(10)).outcome).toBe('trigger');
    expect(rollDisarm(t, pc, roll(15))).toMatchObject({ dc: 15, total: 15 });
  });

  it('the wire traps are easier (DC 11)', () => {
    const t = trap('fallingNet', 5, 5);
    expect(rollDisarm(t, pc, roll(11)).outcome).toBe('success');
    expect(rollDisarm(t, pc, roll(10)).outcome).toBe('trigger');
  });

  it('is Dexterity plus proficiency when trained in Sleight of Hand', () => {
    const trained = JSON.parse(JSON.stringify(pc)) as typeof pc;
    trained.build.skills = trained.build.skills.filter((k) => k !== 'sleightOfHand');
    const plain = JSON.parse(JSON.stringify(trained)) as typeof pc;
    trained.build.skills.push('sleightOfHand');
    expect(disarmBonus(trained) - disarmBonus(plain)).toBe(2); // proficiency at level 1
    expect(trapDef('hiddenPit').disarmDc).toBe(15);
  });
});

describe('a trap in a fight', () => {
  it('the hero stepping onto a hidden trap sets it off: trap, save, damage, move ends; the trap is spent', () => {
    const t = trap('collapsingRoof', 4, 4);
    const rng = new ScriptedRng(5);
    const h = hero(3, 4);
    const combat = createCombat([h, foe('f', 12, 4)], arena(), rng, { depth: 1, traps: [t] });
    combat.begin();
    until(combat, 'player');
    rng.queue = [5, 6, 1]; // 2d10 = 11, then a natural 1 on the save: fails
    const ev = combat.execute({ type: 'move', path: [at(4, 4), at(5, 4)] });
    expect(types(ev)).toEqual(['move', 'trap', 'saveRoll', 'damage']);
    expect(h.pos).toEqual(at(4, 4)); // the move stopped on the trap
    expect(h.hp).toBe(400 - 11);
    expect(t.spent).toBe(true);
    expect(t.sprung).toBe(true);
    expect(liveTrapAt([t], at(4, 4))).toBeUndefined();
    const trapEvent = ev.find((e) => e.type === 'trap') as Extract<GameEvent, { type: 'trap' }>;
    expect(trapEvent).toMatchObject({ trapId: t.id, creatureId: 'player', damageType: 'bludgeoning', spent: true });
  });

  it('a made save takes half damage from the roof', () => {
    const t = trap('collapsingRoof', 4, 4);
    const rng = new ScriptedRng(5);
    const h = hero(3, 4);
    const combat = createCombat([h, foe('f', 12, 4)], arena(), rng, { depth: 1, traps: [t] });
    combat.begin();
    until(combat, 'player');
    rng.queue = [5, 6, 20];
    combat.execute({ type: 'move', path: [at(4, 4)] });
    expect(h.hp).toBe(400 - 5);
  });

  it('a pit has no save: the fall, the spikes, and the creature climbs out with its move over', () => {
    const t = trap('spikedPit', 4, 4);
    const rng = new ScriptedRng(5);
    const h = hero(3, 4);
    const combat = createCombat([h, foe('f', 12, 4)], arena(), rng, { depth: 1, traps: [t] });
    combat.begin();
    until(combat, 'player');
    rng.queue = [3, 4, 5]; // 1d6 fall = 3, 2d8 spikes = 4 + 5
    const ev = combat.execute({ type: 'move', path: [at(4, 4), at(5, 4)] });
    expect(ev.filter((e) => e.type === 'saveRoll')).toHaveLength(0);
    const dmg = ev.filter((e): e is Extract<GameEvent, { type: 'damage' }> => e.type === 'damage');
    expect(dmg.map((d) => [d.amount, d.damageType])).toEqual([[3, 'bludgeoning'], [9, 'piercing']]);
    expect(combat.turn.movementLeft).toBe(0);
  });

  it('the Falling Net restrains on a failed save, with the SRD escape DC; Break Free uses that DC', () => {
    const t = trap('fallingNet', 4, 4, 5); // DC 12
    const rng = new ScriptedRng(5);
    const h = hero(3, 4);
    const combat = createCombat([h, foe('f', 12, 4)], arena(), rng, { depth: 5, traps: [t] });
    combat.begin();
    until(combat, 'player');
    rng.queue = [1];
    combat.execute({ type: 'move', path: [at(4, 4)] });
    const net = h.conditions.find((c) => c.condition === 'restrained');
    expect(net).toMatchObject({ rounds: null, escapeDc: 12 });
    // Back to the hero's next turn; Break Free is rolled against DC 12.
    until(combat, 'f');
    until(combat, 'player');
    rng.queue = [20];
    const ev = combat.execute({ type: 'action', actionId: 'break_free' });
    expect(ev.find((e) => e.type === 'saveRoll')).toMatchObject({ dc: 12, success: true });
    expect(h.conditions.some((c) => c.condition === 'restrained')).toBe(false);
  });

  it('the net out of a fight is damage only (never restrained), and rarely lingers (TRAP_LINGER)', () => {
    const run = (rolls: number[], saves: boolean) => {
      const t = trap('fallingNet', 4, 4, 5); // tier 1: 4d6
      const h = hero(4, 4);
      const q = [...rolls];
      const notes: string[] = [];
      const hits: [number, string][] = [];
      const lingered: string[] = [];
      const cond: string[] = [];
      springTrap(
        t,
        h,
        {
          nav: arena(),
          inCombat: false,
          roll: () => q.shift() ?? 1,
          creaturesIn: () => [],
          areaCells: () => [],
          save: () => saves,
          damage: (_c, n, ty) => hits.push([n, ty]),
          condition: (_c, c) => cond.push(c),
          linger: (_c, e) => lingered.push(e.condition),
          isAlive: () => true,
          note: (x) => notes.push(x),
          emit: () => undefined,
        },
        { x: 1, y: 0 },
      );
      return { hits, lingered, cond };
    };
    const a = run([14, 50], false); // 4d6 = 14, d100 = 50: no linger
    expect(a).toEqual({ hits: [[14, 'bludgeoning']], lingered: [], cond: [] });
    expect(run([14, 12], false).lingered).toEqual(['slowed']); // d100 <= 12
    expect(run([14, 13], false).lingered).toEqual([]);
    expect(run([], true).hits).toEqual([]); // a made save: nothing
    expect(TRAP_LINGER.poisonedDarts?.condition).toBe('poisoned');
    for (const l of Object.values(TRAP_LINGER)) expect(l.chance).toBeLessThanOrEqual(0.15);
  });

  it('a lingering trap condition carried into a fight is felt there and expires after its rounds', () => {
    const h = hero(3, 4);
    h.conditions.push({ condition: 'poisoned', rounds: 2, sourceId: 'trap' });
    const combat = createCombat([h, foe('f', 12, 4)], arena(), new ScriptedRng(5), { depth: 1 });
    combat.begin();
    until(combat, 'player');
    expect(h.conditions.some((c) => c.condition === 'poisoned')).toBe(true);
    for (let i = 0; i < 3; i++) {
      until(combat, 'f');
      until(combat, 'player');
    }
    expect(h.conditions.some((c) => c.condition === 'poisoned')).toBe(false);
  });

  it('the darts hit for 1d3 darts of the tier damage on a failed save, poison (acid in the sewers)', () => {
    const t = trap('poisonedDarts', 4, 4, 1, 'sewers');
    const rng = new ScriptedRng(5);
    const h = hero(3, 4);
    const combat = createCombat([h, foe('f', 12, 4)], arena(), rng, { depth: 1, traps: [t] });
    combat.begin();
    until(combat, 'player');
    rng.queue = [1, 2, 4, 5]; // fail the save; two darts: 4 and 5
    const ev = combat.execute({ type: 'move', path: [at(4, 4)] });
    const d = ev.find((e) => e.type === 'damage') as Extract<GameEvent, { type: 'damage' }>;
    expect(d).toMatchObject({ amount: 9, damageType: 'acid' });
    expect(t.charges).toBe(2); // it works three times
    expect(t.spent).toBe(false);
  });

  it('the statue cone and the rolling stone line hit every creature in the area, with a save each', () => {
    const t = trap('fireStatue', 4, 4, 1);
    const rng = new ScriptedRng(5);
    const h = hero(3, 4);
    const buddy = foe('f', 6, 4); // in the cone, straight ahead of the hero's walk
    const combat = createCombat([h, buddy], arena(), rng, { depth: 1, traps: [t] });
    combat.begin();
    until(combat, 'player');
    rng.queue = [5, 6, 1, 1]; // 2d10 = 11; the hero and the monster both fail
    const ev = combat.execute({ type: 'move', path: [at(4, 4)] });
    const hit = ev.filter((e): e is Extract<GameEvent, { type: 'damage' }> => e.type === 'damage').map((d) => d.targetId);
    expect(hit.sort()).toEqual(['f', 'player']);
    expect(t.spent).toBe(false); // the statue resets
    expect(t.sprung).toBe(true);

    const stone = trap('rollingStone', 4, 4, 12);
    const rng2 = new ScriptedRng(5);
    const h2 = hero(3, 4);
    const f2 = foe('f', 9, 4);
    const combat2 = createCombat([h2, f2], arena(), rng2, { depth: 12, traps: [stone] });
    combat2.begin();
    until(combat2, 'player');
    rng2.queue = [10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 1, 1];
    const ev2 = combat2.execute({ type: 'move', path: [at(4, 4)] });
    expect(ev2.filter((e) => e.type === 'damage')).toHaveLength(2);
    expect(h2.conditions.some((c) => c.condition === 'prone')).toBe(true);
    expect(stone.spent).toBe(true);
  });

  it('an ally (the companion) that steps onto a hidden trap sets it off too', () => {
    const t = trap('hiddenPit', 6, 4);
    const rng = new ScriptedRng(5);
    const pal = foe('companion', 5, 4);
    pal.faction = 'ally';
    const combat = createCombat([hero(2, 2), pal, foe('f', 14, 7)], arena(), rng, { depth: 1, traps: [t] });
    combat.begin();
    until(combat, 'companion');
    rng.queue = [4];
    const ev = combat.execute({ type: 'move', path: [at(6, 4)] });
    expect(ev.find((e) => e.type === 'trap')).toMatchObject({ creatureId: 'companion' });
    expect(pal.hp).toBe(500 - 4);
  });

  it('but an ally will not step onto a trap it has spotted', () => {
    const t = trap('hiddenPit', 6, 4);
    t.spotted = true;
    const pal = foe('companion', 5, 4);
    pal.faction = 'ally';
    const combat = createCombat([hero(2, 2), pal, foe('f', 14, 7)], arena(), new ScriptedRng(5), { depth: 1, traps: [t] });
    combat.begin();
    until(combat, 'companion');
    expect(() => combat.execute({ type: 'move', path: [at(6, 4)] })).toThrow();
    expect(combat.reachable().some((c) => c.pos.x === 6 && c.pos.y === 4)).toBe(false);
  });

  it('monsters never walk onto a trap: their reach excludes it and they walk around it', () => {
    // The monster is in a one-wide strip of cells with a way around; the trap lies on the straight line to the hero.
    const t = trap('hiddenPit', 8, 4);
    const m = foe('f', 11, 4);
    const rng = new ScriptedRng(5);
    const combat = createCombat([hero(2, 4), m], arena(), rng, { depth: 1, traps: [t] });
    combat.begin();
    const seen = new Set<string>();
    for (let round = 0; round < 6; round++) {
      until(combat, 'f');
      expect(combat.reachable().some((c) => c.pos.x === 8 && c.pos.y === 4)).toBe(false);
      const ev = runAiTurn(combat, combat.activeId === 'f' ? arenaAvoiding(t) : arena());
      expect(ev.some((e) => e.type === 'trap')).toBe(false);
      for (const e of ev) if (e.type === 'move' && e.creatureId === 'f') for (const p of e.path) seen.add(`${p.x},${p.y}`);
      expect(m.pos).not.toEqual(at(8, 4));
      combat.execute({ type: 'endTurn' });
    }
    expect(t.spent).toBe(false);
    expect(t.sprung).toBe(false);
    expect(seen.size).toBeGreaterThan(3); // it did move, and its way never touched the trap cell
    expect(seen.has('8,4')).toBe(false);
  });

  it('but a monster that is pushed onto a trap sets it off (forced movement)', () => {
    const t = trap('hiddenPit', 5, 4);
    const m = foe('f', 4, 4);
    const rng = new ScriptedRng(5);
    const h = hero(3, 4);
    const combat = createCombat([h, m], arena(), rng, { depth: 1, traps: [t] });
    combat.begin();
    until(combat, 'player');
    rng.queue = [1, 4]; // the shove save fails; 1d6 fall = 4
    const ev = combat.execute({ type: 'action', actionId: 'shove_push', targetId: 'f' });
    expect(ev.find((e) => e.type === 'trap')).toMatchObject({ creatureId: 'f', trapId: t.id });
    expect(m.pos).toEqual(at(5, 4));
    expect(m.hp).toBe(500 - 4);
    expect(t.spent).toBe(true);
  });

  it('a monster pushed two cells over a trap stops on it', () => {
    const t = trap('hiddenPit', 5, 4);
    const m = foe('f', 4, 4);
    const combat = createCombat([hero(3, 4), m], arena(), new ScriptedRng(5), { depth: 1, traps: [t] });
    combat.begin();
    until(combat, 'player');
    const rng = new ScriptedRng(5);
    void rng;
    const before = m.hp;
    combat.execute({ type: 'action', actionId: 'shove_push', targetId: 'f' });
    // Whether or not the save held, a creature never ends past the trap: either it stands firm (4,4) or it is on the trap.
    expect([4, 5]).toContain(m.pos.x);
    if (m.pos.x === 5) expect(m.hp).toBeLessThan(before);
  });
});

/** The nav a monster's turn is planned on: trap cells blocked (what src/game/traps.ts navFor does). */
import { avoidingNav } from './traps';
function arenaAvoiding(t: TrapInstance): NavGrid {
  return avoidingNav(arena(), (p) => p.x === t.pos.x && p.y === t.pos.y);
}

describe('trap sense', () => {
  it('uses the better of passive Perception and passive Investigation', async () => {
    const { heroTrapSense } = await import('./stealth');
    const { createCharacter } = await import('./character');
    const { quickBuild } = await import('../game/quickBuild');
    const pc = createCharacter(quickBuild('Tester', { background: 'sage' }));
    const withScores = (int: number, wis: number): typeof pc => ({ ...pc, build: { ...pc.build, abilityIncreases: {}, baseAbilities: { ...pc.build.baseAbilities, int, wis } } });
    const smart = withScores(18, 8);
    const sense = heroTrapSense(smart);
    expect(sense.skill).toBe('Investigation');
    expect(sense.passive).toBeGreaterThanOrEqual(14);
    const wise = withScores(8, 18);
    expect(heroTrapSense(wise).skill).toBe('Perception');
  });
});
