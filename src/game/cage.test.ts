import { afterEach, describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { instantiateObject } from '../rules/objects';
import { applyLevelUp, createCharacter, suggestedLevelChoices, newCompanionState } from '../rules';
import { rangerBuild, wizardKnightBuild } from '../balance/builds';
import {
  CAGE, CAGE_BREAK_FLAG, applyCageBits, befriendOdds, botCageStep, cageBits, cageSpell, calmDc, calmOdds, captiveFor, checkOdds, forceBonus, friendshipOdds, handlingBonus, hasThievesTools,
  lockBonus, newCage, pickOdds, rollPick,
} from '../rules/cage';
import { objectTip } from '../rules/objects';
import { isParleyAlly } from '../rules/parley';
import type { PlayerCharacter, ThemeId } from '../core/types';
import { FloorSession } from './floorSession';
import type { CombatController } from './combatController';
import { objectsInRooms } from './objects';
import { cageInfo, wakeNear } from './cage';
import { parleyAllies } from './parley';
import { blockedAt, type MonsterState, type ObjectState } from './floorState';
import { parseResume, type FloorSnapshot } from './resume';
import { makeHarness, type FakeUiScript } from './testing/fakes';

const SAVED = { ...CAGE, prisonerThemes: [...CAGE.prisonerThemes] };
afterEach(() => {
  Object.assign(CAGE, SAVED);
});

/** A d20 that always shows `n`. */
class Fixed extends Rng {
  constructor(private readonly n: number) {
    super(1);
  }
  override die(): number {
    return this.n;
  }
}

function hero(build = rangerBuild('a'), level = 5): PlayerCharacter {
  let pc = createCharacter(build);
  while (pc.level < level) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  return pc;
}

async function enter(pc: PlayerCharacter, script: FakeUiScript, opts: { autoplay?: boolean; seed?: number } = {}) {
  const seed = opts.seed ?? 7;
  const depth = 5;
  const h = makeHarness({ reveal: true, peace: false, depth, seed, ...(opts.autoplay ? { autoplay: true } : {}) }, script);
  const run = { slot: 1 as const, runSeed: seed, depth, pc, shortRestsLeft: 1, ...({} as { companion?: ReturnType<typeof newCompanionState> }) };
  const s = new FloorSession(h.deps, run, 1, null);
  await s.enter();
  const combat = (s as unknown as { combat: CombatController }).combat;
  return { h, s, st: s.state, combat };
}
type Floor = Awaited<ReturnType<typeof enter>>;

/** Every cage roll shows `n` (other streams are untouched). */
function rig(f: Floor, n: number): void {
  const real = f.st.floorRng;
  const fork = real.fork.bind(real);
  real.fork = (name: string) => (name.startsWith('cage:') ? new Fixed(n) : fork(name));
}

/** A cage next to the hero holding these beasts (or a prisoner). */
function plant(f: Floor, opts: { holds?: string[]; captive?: string } = {}): ObjectState {
  const { st, h } = f;
  let at = { x: st.player.pos.x + 1, y: st.player.pos.y };
  for (let r = 1; r < 4; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const c = { x: st.player.pos.x + dx, y: st.player.pos.y + dy };
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r && st.nav.isWalkable(c) && !blockedAt(st)(c) && c.x !== st.plan.exit.x && st.nav.isWalkable({ x: c.x + 1, y: c.y })) {
          at = c;
          r = 9;
          dy = 9;
          break;
        }
      }
    }
  }
  const creature = instantiateObject({ id: 'cage_t', kind: 'cage', pos: at, roomId: 0 }, st.depth, st.plan.seed);
  if (creature.object) {
    creature.object.holds = opts.captive ? [] : (opts.holds ?? ['wolf']);
    if (opts.captive) creature.object.captive = opts.captive;
  }
  const o: ObjectState = { creature, roomId: 0, cage: newCage(opts.captive) };
  st.objects.push(o);
  h.renderer.spawnEntity(creature.id, creature.visual, at);
  return o;
}

const cageScript = (...ids: ('pick' | 'force' | 'break' | 'knock' | 'calm' | 'befriend' | 'friendship' | 'speak')[]): FakeUiScript => ({ cage: { choice: ids.map((id) => ({ kind: 'do' as const, id })) } });

/** A group of foes (the first non-boss room) moved next to the cage: within earshot. */
function groupNear(f: Floor, o: ObjectState): MonsterState[] {
  const rooms = new Map<number, MonsterState[]>();
  for (const m of f.st.monsters) if (!m.boss && m.creature.resources['_boss'] === undefined && !m.creature.dead) rooms.set(m.roomId, [...(rooms.get(m.roomId) ?? []), m]);
  const g = [...rooms.values()][0] as MonsterState[];
  g.forEach((m, i) => (m.creature.pos = { x: o.creature.pos.x + 2 + i, y: o.creature.pos.y + 3 }));
  return g;
}

describe('cage rules', () => {
  it('the DCs and the hero numbers: lock 15 (Thieves Tools by background), bars 20, calm 15 or Int, befriend 20', () => {
    expect([CAGE.lockDc, CAGE.forceDc, CAGE.calmDc, CAGE.befriendDc, CAGE.jamBy]).toEqual([15, 20, 15, 20, 5]);
    const plain = hero(rangerBuild('a'), 5);
    const thief = hero(rangerBuild('a', 'human', undefined, 'criminal'), 5);
    expect(hasThievesTools(plain)).toBe(false);
    expect(hasThievesTools(thief)).toBe(true);
    // Proficiency is +3 at level 5.
    expect(lockBonus(thief) - lockBonus(plain)).toBe(3);
    expect(handlingBonus(plain)).toBeGreaterThanOrEqual(1);
    expect(forceBonus(plain)).toBeLessThan(handlingBonus(plain) + 5);
    expect(calmDc(['wolf'])).toBe(15);
    expect(calmDc(['giant_ape'])).toBe(15);
    expect(checkOdds(5, 15)).toBeCloseTo(0.55, 5);
    expect(checkOdds(5, 15, 'advantage')).toBeGreaterThan(0.55);
    expect(checkOdds(5, 15, 'disadvantage')).toBeLessThan(0.55);
  });

  it('the jam rule: a plain miss allows one retry at Disadvantage, a second miss (or a miss by 5) jams the lock', () => {
    const pc = hero(rangerBuild('a', 'human', undefined, 'criminal'), 5);
    const b = lockBonus(pc);
    const c = newCage();
    // A miss by less than 5: not jammed on the first try.
    const near = rollPick(new Fixed(CAGE.lockDc - b - 2), pc, c);
    expect(near.success).toBe(false);
    expect(near.jammed).toBe(false);
    // A miss by 5 or more: jammed at once.
    expect(rollPick(new Fixed(Math.max(1, CAGE.lockDc - b - 6)), pc, c).jammed).toBe(CAGE.lockDc - b - 6 >= 1 ? true : rollPick(new Fixed(1), pc, c).jammed);
    // The retry is at Disadvantage (lower odds), and a miss then jams.
    c.picks = 1;
    expect(pickOdds(pc, c)).toBeLessThan(pickOdds(pc, newCage()));
    expect(rollPick(new Fixed(CAGE.lockDc - b - 1), pc, c).jammed).toBe(true);
    expect(rollPick(new Fixed(20), pc, c).success).toBe(true);
  });

  it('a prisoner appears only on warrens and hold floors, about one cage in four', () => {
    let n = 0;
    for (let i = 0; i < 400; i++) if (captiveFor(i, `cage_${i}`, 'warrens') !== undefined) n++;
    expect(n).toBeGreaterThan(60);
    expect(n).toBeLessThan(140);
    for (const theme of ['forest', 'depths', 'peaks', 'ice', 'crypt'] as ThemeId[]) for (let i = 0; i < 60; i++) expect(captiveFor(i, `cage_${i}`, theme)).toBeUndefined();
    expect(captiveFor(3, 'cage_3', 'hold')).toBe(captiveFor(3, 'cage_3', 'hold'));
    expect(CAGE.prisoners.every((id) => id.length <= 8)).toBe(true);
  });

  it('the spells: Animal Friendship and Speak with Animals are the Ranger\'s, Knock the Wizard Knight\'s from 7; Animal Friendship needs a beast of Intelligence 3 or less', () => {
    const ranger = hero(rangerBuild('a'), 3);
    expect(cageSpell(ranger, 'animal_friendship').ok).toBe(true);
    expect(cageSpell(ranger, 'speak_with_animals')).toEqual({ ok: true, slot: null });
    expect(cageSpell(ranger, 'knock').ok).toBe(false);
    const knight3 = hero(wizardKnightBuild('a'), 3);
    expect(cageSpell(knight3, 'knock').ok).toBe(false);
    const knight7 = hero(wizardKnightBuild('a'), 7);
    const k = cageSpell(knight7, 'knock');
    expect(k.ok).toBe(true);
    expect(k.ok && k.slot).toBe(2);
    expect(friendshipOdds(ranger, ['wolf'])).not.toBeNull();
    expect(friendshipOdds(ranger, ['giant_ape'])).toBeNull();
  });

  it('the tooltip says what to do, and the bits round-trip', () => {
    const o = instantiateObject({ id: 'cage_x', kind: 'cage', pos: { x: 1, y: 1 }, roomId: 0 }, 5, 1);
    expect(o.object?.tip).toBe('Locked cage: something is inside. Tap to try the lock.');
    expect(objectTip(o.object as NonNullable<typeof o.object>, 5)).toMatch(/something is inside/);
    const c = newCage();
    Object.assign(c, { status: 'jammed', picks: 2, forces: 1, mood: 'calm', calmTried: true, speak: true, rolls: 9 });
    const d = newCage();
    applyCageBits(d, JSON.parse(JSON.stringify(cageBits(c))));
    expect(d).toEqual(c);
  });

  it('the ranger bot: Speak with Animals, then Animal Friendship, then the lock; other classes leave cages alone', () => {
    const ranger = hero(rangerBuild('a'), 5);
    const c = newCage();
    expect(botCageStep(ranger, c, ['wolf'])).toBe('speak');
    c.speak = true;
    expect(botCageStep(ranger, c, ['wolf'])).toBe('friendship');
    c.friendshipTried = true;
    c.mood = 'friend';
    expect(botCageStep(ranger, c, ['wolf'])).toBe('pick');
    c.status = 'jammed';
    expect(['break', 'force']).toContain(botCageStep(ranger, c, ['wolf']));
    // Giant apes are too clever for the spell: Befriend only when the odds are fair; otherwise leave it.
    const ape = newCage();
    ape.speak = true;
    expect(friendshipOdds(ranger, ['giant_ape'])).toBeNull();
    expect(botCageStep(ranger, ape, ['giant_ape'])).toBe(befriendOdds(ranger, ape, ['giant_ape']) >= 0.45 ? 'befriend' : null);
    expect(botCageStep(hero(wizardKnightBuild('a'), 7), newCage(), ['wolf'])).toBeNull();
    expect(botCageStep(hero(rangerBuild('a'), 5), newCage('guard'), [])).toBe(pickOdds(ranger, newCage()) >= 0.5 ? 'pick' : null);
    expect(calmOdds(ranger, c, ['wolf'])).toBeGreaterThan(0);
  });
});

describe('cage flow', () => {
  it('Pick the lock: quiet, a hostile beast comes out and a fight starts, with no Ambush turn', async () => {
    const f = await enter(hero(), cageScript('pick'));
    rig(f, 20);
    const o = plant(f);
    await f.s.explore.tryCage(o.creature.id);
    expect(o.cage?.status).toBe('open');
    expect(o.creature.dead).toBe(true);
    expect(f.st.mode).toBe('combat');
    const wolf = f.st.monsters.find((m) => m.creature.id === 'cage_t_f0') as MonsterState;
    expect(wolf.creature.faction).toBe('enemy');
    expect(f.combat.combat?.ambushTurn).toBe(false);
    expect(f.st.log.some((l) => /clicks open/.test(l))).toBe(true);
  });

  it('a plain miss lets the card come back, a second miss jams the lock and Pick is then off', async () => {
    const f = await enter(hero(), cageScript('pick', 'pick'));
    const o = plant(f);
    const b = lockBonus(f.st.pc);
    // A roll that misses by 2 (when the bonus allows), then any miss.
    rig(f, Math.max(1, CAGE.lockDc - b - 2));
    await f.s.explore.tryCage(o.creature.id);
    expect(o.cage?.status).toBe('jammed');
    expect(f.h.ui.cageOffers.length).toBe(3);
    const last = f.h.ui.cageOffers[2]?.options.find((x) => x.id === 'pick');
    expect(last?.enabled).toBe(false);
    expect(f.h.ui.cageOffers[1]?.options.find((x) => x.id === 'pick')?.enabled).toBe(true);
  });

  it('Force it: Strength (Athletics) DC 20, loud: the beast comes out hostile and groups within 8 cells wake and join', async () => {
    CAGE.forceDc = -100;
    const f = await enter(hero(), cageScript('force'));
    rig(f, 20);
    const o = plant(f);
    const group = groupNear(f, o);
    expect(wakeNear(f.s['ctx'], o.creature.pos).length).toBeGreaterThanOrEqual(group.length);
    await f.s.explore.tryCage(o.creature.id);
    expect(f.st.mode).toBe('combat');
    const ids = new Set(f.combat.combat?.creatures().map((c) => c.id));
    expect(ids.has('cage_t_f0')).toBe(true);
    for (const m of group) expect(ids.has(m.creature.id)).toBe(true);
    expect(f.st.log.some((l) => /wakes the others/.test(l))).toBe(true);
  });

  it('Force it fails quietly after two tries: the bars hold and no one wakes', async () => {
    CAGE.forceDc = 100;
    const f = await enter(hero(), cageScript('force', 'force'));
    rig(f, 10);
    const o = plant(f);
    groupNear(f, o);
    await f.s.explore.tryCage(o.creature.id);
    expect(o.cage?.status).toBe('locked');
    expect(f.st.mode).toBe('explore');
    expect(o.cage?.forces).toBe(2);
    expect(f.h.ui.cageOffers.at(-1)?.options.find((x) => x.id === 'force')?.enabled).toBe(false);
  });

  it('Break it: the fight starts and the hero side takes the first (Ambush) turn', async () => {
    const f = await enter(hero(), cageScript('break'));
    const o = plant(f);
    await f.s.explore.tryCage(o.creature.id);
    expect(f.st.mode).toBe('combat');
    expect(f.combat.combat?.ambushTurn).toBe(true);
    expect(f.combat.combat?.activeId).toBe('player');
    const wolf = f.st.monsters.find((m) => m.creature.id === 'cage_t_f0') as MonsterState;
    expect(wolf.creature.resources[CAGE_BREAK_FLAG]).toBeDefined();
  });

  it('Knock: opens at once for a 2nd-level slot, loud (wakes groups), and the beast is still hostile', async () => {
    const f = await enter(hero(wizardKnightBuild('a'), 7), cageScript('knock'));
    const o = plant(f);
    const group = groupNear(f, o);
    const before = f.st.pc.resources['slot2']?.current ?? 0;
    expect(before).toBeGreaterThan(0);
    await f.s.explore.tryCage(o.creature.id);
    expect(f.st.pc.resources['slot2']?.current).toBe(before - 1);
    expect(f.st.mode).toBe('combat');
    const ids = new Set(f.combat.combat?.creatures().map((c) => c.id));
    expect(ids.has('cage_t_f0')).toBe(true);
    for (const m of group) expect(ids.has(m.creature.id)).toBe(true);
    expect(f.h.ui.cageOffers[0]?.options.find((x) => x.id === 'knock')?.loud).toBe(true);
  });

  it('Calm then a quiet opening: the beast leaves the floor and no fight starts', async () => {
    const f = await enter(hero(), cageScript('calm', 'pick'));
    rig(f, 20);
    const o = plant(f);
    await f.s.explore.tryCage(o.creature.id);
    expect(o.cage?.mood).toBe('calm');
    expect(f.st.mode).toBe('explore');
    const wolf = f.st.monsters.find((m) => m.creature.id === 'cage_t_f0') as MonsterState;
    expect(wolf.creature.dead).toBe(true);
    expect(f.st.log.some((l) => /trots away/.test(l))).toBe(true);
  });

  it('Calm, then Force: the noise startles it into a fight', async () => {
    CAGE.forceDc = -100;
    const f = await enter(hero(), cageScript('calm', 'force'));
    rig(f, 20);
    const o = plant(f);
    await f.s.explore.tryCage(o.creature.id);
    expect(f.st.mode).toBe('combat');
  });

  it('Befriend: the beast joins the hero as a floor ally and no fight starts; the next floor has none', async () => {
    const f = await enter(hero(), cageScript('befriend', 'pick'));
    rig(f, 20);
    const o = plant(f);
    await f.s.explore.tryCage(o.creature.id);
    expect(f.st.mode).toBe('explore');
    const allies = parleyAllies(f.st);
    expect(allies.map((a) => a.creature.id)).toEqual(['cage_t_f0']);
    expect(allies[0]?.creature.faction).toBe('ally');
    expect(isParleyAlly((allies[0] as MonsterState).creature)).toBe(true);
    // It stands in the fights of the floor, on the hero's side.
    const foes = f.st.monsters.filter((m) => m.creature.faction === 'enemy' && !m.boss).slice(0, 1);
    for (const m of foes) m.creature.pos = { x: f.st.player.pos.x + 2, y: f.st.player.pos.y };
    await f.combat.begin(foes);
    expect(f.combat.combat?.creatures().find((c) => c.id === 'cage_t_f0')?.faction).toBe('ally');
    // A new floor is built fresh: the ally does not travel.
    const next = await enter(hero(), {}, { seed: 8 });
    expect(parleyAllies(next.st)).toHaveLength(0);
  });

  it('Animal Friendship: a failed Wisdom save charms the beast (a slot is spent); a beast of Intelligence above 3 is out of reach', async () => {
    CAGE.lockDc = -100;
    const f = await enter(hero(), cageScript('friendship', 'pick'));
    rig(f, 1);
    const o = plant(f);
    const before = f.st.pc.resources['slot1']?.current ?? 0;
    await f.s.explore.tryCage(o.creature.id);
    expect(f.st.pc.resources['slot1']?.current).toBe(before - 1);
    expect(o.cage?.mood).toBe('friend');
    expect(parleyAllies(f.st)).toHaveLength(1);
    const g = await enter(hero(), cageScript('friendship'));
    const ape = plant(g, { holds: ['giant_ape'] });
    const opt = cageInfo(g.s['ctx'], ape).options.find((x) => x.id === 'friendship');
    expect(opt?.enabled).toBe(false);
    expect(opt?.why).toMatch(/clever/);
  });

  it('Speak with Animals: Advantage on Calm and Befriend, a hint about the floor, and no slot', async () => {
    const f = await enter(hero(), cageScript('speak'));
    const o = plant(f);
    const odds = befriendOdds(f.st.pc, o.cage as NonNullable<typeof o.cage>, ['wolf']);
    const slots = JSON.stringify(f.st.pc.resources);
    await f.s.explore.tryCage(o.creature.id);
    expect(o.cage?.speak).toBe(true);
    expect(befriendOdds(f.st.pc, o.cage as NonNullable<typeof o.cage>, ['wolf'])).toBeGreaterThan(odds);
    expect(JSON.stringify(f.st.pc.resources)).toBe(slots);
    expect(f.st.log.some((l) => /growls toward the (north|south|east|west)/.test(l))).toBe(true);
  });

  it('a prisoner cage: freeing it pays a reward and the prisoner leaves; never a fight, and not in fights', async () => {
    const f = await enter(hero(), cageScript('pick'));
    rig(f, 20);
    const o = plant(f, { captive: 'guard' });
    expect(cageInfo(f.s['ctx'], o).options.some((x) => x.id === 'break')).toBe(false);
    expect(objectsInRooms([o], new Set([0]))).toHaveLength(0);
    const gold = f.st.pc.gold;
    const pack = JSON.stringify(f.st.pc.inventory);
    const logs = f.st.log.length;
    await f.s.explore.tryCage(o.creature.id);
    expect(f.st.mode).toBe('explore');
    expect(o.creature.dead).toBe(true);
    expect(f.st.monsters.some((m) => m.creature.id.startsWith('cage_t_'))).toBe(false);
    const gained = f.st.pc.gold > gold || JSON.stringify(f.st.pc.inventory) !== pack || f.st.log.slice(logs).some((l) => /Look to the/.test(l));
    expect(gained).toBe(true);
    expect(f.st.log.some((l) => /Thank you/.test(l))).toBe(true);
  });

  it('a prisoner cage opened loud still starts no fight with the prisoner (only the woken groups fight)', async () => {
    CAGE.forceDc = -100;
    const f = await enter(hero(), cageScript('force'));
    rig(f, 20);
    const o = plant(f, { captive: 'bandit' });
    await f.s.explore.tryCage(o.creature.id);
    expect(f.st.monsters.some((m) => m.creature.id.startsWith('cage_t_'))).toBe(false);
  });

  it('the ranger bot uses Animal Friendship at a cage, then picks the lock, and the beast is its ally', async () => {
    const f = await enter(hero(), {}, { autoplay: true });
    rig(f, 1);
    const o = plant(f);
    const st = f.st;
    // The bot's pick needs to succeed (the lock roll is the same rigged stream: make it easy).
    CAGE.lockDc = -100;
    await f.s.explore.approachCage(o.creature.id);
    expect(o.cage?.mood).toBe('friend');
    expect(o.cage?.status).toBe('open');
    expect(parleyAllies(st)).toHaveLength(1);
  });
});

describe('cage resume', () => {
  const DEPTH = 6;
  /** A generated floor with a beast cage (the plan places them on some forest, depths, peaks, ice, warrens and hold floors). */
  async function cageFloor(script: FakeUiScript, pc = hero()): Promise<{ f: Floor; seed: number; o: ObjectState } | null> {
    for (let seed = 1; seed <= 80; seed++) {
      const h = makeHarness({ reveal: true, peace: true, depth: DEPTH, seed }, script);
      const s = new FloorSession(h.deps, { slot: 1, runSeed: seed, depth: DEPTH, pc, shortRestsLeft: 1 }, 1, null);
      await s.enter();
      const o = s.state.objects.find((x) => x.cage && !x.creature.object?.captive);
      if (!o) continue;
      const f = { h, s, st: s.state, combat: (s as unknown as { combat: CombatController }).combat } as Floor;
      // Stand next to it.
      for (const d of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1]]) {
        const c = { x: o.creature.pos.x + (d[0] as number), y: o.creature.pos.y + (d[1] as number) };
        if (s.state.nav.isWalkable(c) && !blockedAt(s.state)(c)) {
          s.state.player.pos = c;
          h.renderer.placeEntity('player', c);
          return { f, seed, o };
        }
      }
    }
    return null;
  }

  async function reload(seed: number, snap: FloorSnapshot): Promise<FloorSession> {
    const h = makeHarness({ reveal: true, peace: true, depth: DEPTH, seed });
    const again = new FloorSession(h.deps, { slot: 1, runSeed: seed, depth: DEPTH, pc: hero(), shortRestsLeft: 1 }, 1, snap);
    await again.enter();
    return again;
  }

  it('a jammed cage comes back jammed, with its tries and Speak with Animals', async () => {
    const made = await cageFloor(cageScript('speak', 'pick', 'pick'));
    expect(made).not.toBeNull();
    const { f, seed, o } = made as NonNullable<typeof made>;
    rig(f, 1);
    await f.s.explore.tryCage(o.creature.id);
    expect(o.cage?.status).toBe('jammed');
    const snap = parseResume(JSON.stringify(f.s.snapshot())) as FloorSnapshot;
    const again = await reload(seed, snap);
    const r = again.state.objects.find((x) => x.creature.id === o.creature.id) as ObjectState;
    expect(r.cage?.status).toBe('jammed');
    expect(r.cage?.picks).toBe(1);
    expect(r.cage?.speak).toBe(true);
    expect(r.creature.dead).toBe(false);
  });

  it('an opened cage stays open, and the beast it freed (an ally) comes back at its side', async () => {
    const made = await cageFloor(cageScript('befriend', 'pick'));
    expect(made).not.toBeNull();
    const { f, seed, o } = made as NonNullable<typeof made>;
    rig(f, 20);
    await f.s.explore.tryCage(o.creature.id);
    expect(o.cage?.status).toBe('open');
    const mine = parleyAllies(f.st).map((m) => m.creature.id);
    expect(mine.length).toBeGreaterThan(0);
    const snap = parseResume(JSON.stringify(f.s.snapshot())) as FloorSnapshot;
    const again = await reload(seed, snap);
    const r = again.state.objects.find((x) => x.creature.id === o.creature.id) as ObjectState;
    expect(r.cage?.status).toBe('open');
    expect(r.creature.dead).toBe(true);
    expect(parleyAllies(again.state).map((m) => m.creature.id)).toEqual(mine);
    expect(blockedAt(again.state)(o.creature.pos)).toBe(false);
  });
});
