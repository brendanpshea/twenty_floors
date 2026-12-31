import { KIT_CONTROL, KIT_TUNING } from '../rules/bossKits';
import { PARLEY_CONTROL, PARLEY_TUNING, allyLeaves, botWinChance, makeParleyAlly, parleyCheck, planParleyCarrier } from '../rules/parley';
import { newSkill, nextDifficulty } from '../puzzles/skill';
import { BRAWL_FLAG, IGNORED_FLAG, recruitOf, talkSkill, groupTalkable, nearestOtherGroup, wakesFor } from '../rules/disguise';
import { botTalk, markOpenGroup } from '../rules/talk';
import { CHEST_RULE, drawConsumable, effectiveAbilities, setQuickSlot } from '../rules/character';
import { socialSkill } from '../rules/perks';
import { CAGE, befriendDc, botCageStep, cageSaveDc, cageSpell, captiveFor, friendshipOdds, handlingBonus, handlingMode, heldDefs, newCage, prisonerReward, rollCheck, rollPick, forceBonus } from '../rules/cage';
import { foundBy, heroNoticeScore, rollSearch, searchMargin } from '../rules/search';
import { spendSlot } from '../rules/slots';
import { instantiateMonster } from '../rules/monster';
import { abilityMod, isParleyAlly } from '../rules/util';
import { placeObjects } from '../gen/objects';
import { instantiateObject } from '../rules/objects';
import { buildObjective, planObjectives, type ObjectiveSpec } from '../rules/objectives';
import { QUICK_SLOTS } from '../core/types';
import { arrowFor, floorArrow, usesBow } from '../rules/arrows';
import { autoPrepare, preparedPlanner } from '../rules/prepare';
import { contestBeginOptions, heroTrapSense, heroVanishStealth } from '../rules/stealth';
import { trapDef } from '../data/traps';
import { createTrap, plainSaveBonus, trapAverageDamage, trapAbility, trapFailChance, type TrapInstance } from '../rules/traps';
import { HAZARD_TUNING, noticeDc } from '../core/hazards';
import { Rng, floorSeed, hashSeed } from '../core/rng';
import { themeForDepth } from '../core/themes';
import type { Creature, FloorPlan, GameEvent, GridPos, NavGrid, PlayerCharacter, Room, ThemeId } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { createNavGrid, generateFloor, placeTraps } from '../gen';
import { DIFFICULT } from '../gen/difficult';
import {
  buildEncounters,
  castOutOfCombat,
  recallBetweenFights,
  topUpParty,
  chestLoot,
  CACHE_RULE,
  VAULT_RULE,
  vaultLoot,
  cacheFind,
  companionLevel,
  companionLongRest,
  companionMaxHp,
  companionPrayer,
  companionFeats,
  companionShortRest,
  createCombat,
  createCompanion,
  createPartyDriver,
  playerPolicy,
  longRest,
  longRestGain,
  requireCompanion,
  bondHeroLevel,
  withScheduledCollar,
  shortRestGain,
  takeShortRest,
  magicalCunning,
  isDispersed,
  syncCompanion,
  syncFromCreature,
  useConsumable,
  toCreature,
  type PlacedMonster,
  type PolicyFn,
  averageDice,
  perksOf,
  carryOver,
} from '../rules';
import { SHORT_RESTS_PER_LONG_REST, type CompanionStance, type CompanionState } from '../core/types';
import { getItem } from '../rules/items';

/**
 * Attackable objects (src/core/objects.ts) in the floor harness: placed by the game's own placement (src/gen/objects.ts), joined to the fights of their
 * room, played by the ordinary policies (src/rules/objectPolicy.ts). `enabled` false (KF_OBJECTS=off in the kit-floor report) leaves the floors bare.
 * `stats` counts, over every simulated floor since the last reset, what was placed (`placed:<kind>`), what broke and who broke it
 * (`broken:<kind>:<hero|companion|enemy|chain|timer>`), what hatched (`hatched:<kind>`), what a sealed or hidden spawner released and who opened it
 * (`released:<kind>:<by>`), the burst damage dealt (`burst:<hero|companion|foes>`) and `runs`.
 */
export const FLOOR_OBJECTS: { enabled: boolean; stats: Record<string, number> } = { enabled: true, stats: {} };
export function resetObjectStats(): void {
  FLOOR_OBJECTS.stats = {};
}
/**
 * What the hero's skills did over the floors simulated (the balance scripts read and clear it): caches missed, searched and searched well, beasts
 * befriended, prisoners freed, parley gifts and surprise rounds talked away, traps spotted. `SKILL_SIM` switches cages off for a comparison.
 */
export const SKILL_STATS: Record<string, number> = {};
export const SKILL_SIM = { cages: true };
const tally = (key: string, n = 1): void => {
  SKILL_STATS[key] = (SKILL_STATS[key] ?? 0) + n;
};
const bump = (key: string, n = 1): void => {
  FLOOR_OBJECTS.stats[key] = (FLOOR_OBJECTS.stats[key] ?? 0) + n;
};

/** Tally what the objects did in one fight's events. */
function tallyObjects(events: GameEvent[], objects: Creature[], companionId: string | undefined): void {
  const kindOf = new Map(objects.map((o) => [o.id, o.object?.kind ?? o.defId]));
  const lastHit = new Map<string, string>();
  const by = (src: string | undefined): string => (src === 'player' ? 'hero' : src !== undefined && src === companionId ? 'companion' : src !== undefined && kindOf.has(src) ? 'chain' : 'enemy');
  const brokenBy = new Map<string, string>();
  events.forEach((e, i) => {
    if (e.type === 'damage') {
      if (kindOf.has(e.targetId) && e.sourceId !== undefined) lastHit.set(e.targetId, e.sourceId);
      if (e.sourceId !== undefined && kindOf.has(e.sourceId) && !kindOf.has(e.targetId)) bump(`burst:${e.targetId === 'player' ? 'hero' : e.targetId === companionId ? 'companion' : 'foes'}`, e.amount);
    } else if (e.type === 'object' && e.fx === 'broken') {
      const next = events.slice(i + 1, i + 4).find((x) => x.type === 'dismiss' && x.creatureId === e.creatureId);
      const hatched = next !== undefined && next.type === 'dismiss' && next.reason === 'hatched';
      const who = hatched ? 'timer' : by(lastHit.get(e.creatureId));
      brokenBy.set(e.creatureId, who);
      bump(hatched ? `hatched:${e.kind}` : `broken:${e.kind}:${who}`);
    } else if (e.type === 'object' && e.fx === 'release') bump(`released:${e.kind}:${brokenBy.get(e.creatureId) ?? 'enemy'}`);
  });
}

/** Debug: when set to an array, the events of every lost fight (every fight with `all`) are appended to it. */
export let DEBUG_EVENTS: GameEvent[] | undefined;
let DEBUG_ALL = false;
export function setDebugEvents(a: GameEvent[] | undefined, all = false): void {
  DEBUG_EVENTS = a;
  DEBUG_ALL = all;
}

export interface FloorOptions {
  runSeed: number;
  depth: number;
  /** Retry counter: changes the dice, not the floor. Default 0. */
  attempt?: number;
  policy?: PolicyFn;
  /** Chance of visiting each optional side room (treasure branches, branch combat). Default 0.5. */
  sideRoomChance?: number;
  /** Careless player: short rests only below 35% HP (no pre-boss rest). */
  careless?: boolean;
  /** Short rests available on this floor. Default 2. */
  shortRests?: number;
  /** The travelling companion (from floor 4 on): who, how it behaves, and its state entering the floor (default: new, at full health). */
  companion?: { id: string; stance?: CompanionStance; state?: CompanionState };
  /** Play this theme on the floor instead of the fixed run's (alternate-theme spot checks). */
  theme?: ThemeId;
}

export interface FloorResult {
  cleared: boolean;
  /** The parley with the floor's talker, when the floor had one (the bot's roll). */
  parley?: 'won' | 'lost';
  /** Character after the floor (hp/resources/potions carried); unchanged-from-entry semantics are the caller's job on a failure. */
  pc: PlayerCharacter;
  death?: { roomId: number; role: Room['role']; killer: string };
  fightsWon: number;
  /** One entry per fight: room, monsters, HP fraction before, and whether the hero survived. */
  log: { roomId: number; role: Room["role"]; monsters: string[]; hpBefore: number; won: boolean }[];
  /** HP fraction on entering the boss room, after any rest. Undefined if never reached. */
  bossEntryHp?: number;
  /** HP fraction on reaching the boss room, before any rest. */
  bossArrivalHp?: number;
  potionsUsed: number;
  shortRestsUsed: number;
  longRestsUsed: number;
  chestGold: number;
  /** The companion's state after the floor (when one travelled). */
  companion?: CompanionState;
  /** Times the companion was downed in a fight. */
  companionDowns?: number;
  /** Fights lost, with how the hero fell: 'timeout' counts the turn cap. */
  fightsLost?: number;
  /** Traps on the route that the hero did not spot, and the hit points they cost in all (the expected value, rounded; see `crossTrap`). */
  trapsHit?: number;
  trapDamage?: number;
}


const MAX_ROUNDS = 40;
/** What the disguise talk did over the floors simulated (the balance scripts read it). */
export const TALK_STATS: Record<string, number> = { talks: 0, woke: 0 };
let talkNo = 0;
/** The hero notices and steps over to a rest site within this many cells of its path (sites are alcoves 1-3 cells off the route). */
const SITE_NOTICE = 4;
/** The game wakes monsters within this many walking cells with line of sight. */
const TRIGGER_CELLS = 7;

function potionCount(pc: PlayerCharacter): number {
  return pc.inventory.filter((s) => getItem(s.itemId)?.consumable).reduce((n, s) => n + s.quantity, 0);
}

function addPotion(pc: PlayerCharacter): PlayerCharacter {
  const inv = pc.inventory.map((s) => ({ ...s }));
  const s = inv.find((x) => x.itemId === 'potion_healing');
  if (s) s.quantity++;
  else inv.push({ itemId: 'potion_healing', quantity: 1 });
  return { ...pc, inventory: inv };
}

/** Route of room ids from the entrance room to the boss room (shortest in the room graph). */
export function routeToBoss(plan: FloorPlan): number[] {
  const start = plan.rooms.find((r) => r.role === 'entrance') as Room;
  const prev = new Map<number, number>();
  const queue = [start.id];
  const seen = new Set([start.id]);
  while (queue.length > 0) {
    const id = queue.shift() as number;
    const room = plan.rooms.find((r) => r.id === id) as Room;
    if (room.role === 'boss') {
      const path = [id];
      let cur = id;
      while (prev.has(cur)) {
        cur = prev.get(cur) as number;
        path.unshift(cur);
      }
      return path;
    }
    for (const n of room.neighbors) {
      if (!seen.has(n)) {
        seen.add(n);
        prev.set(n, id);
        queue.push(n);
      }
    }
  }
  return [start.id];
}

interface FightOutcome {
  pc: PlayerCharacter;
  won: boolean;
  killer?: string;
  heroPos: GridPos;
  companion?: CompanionState;
  companionDown?: boolean;
}

interface Party {
  id: string;
  stance: CompanionStance;
  state: CompanionState;
}

/** A free walkable cell next to `at` (then further out) for the companion to start on. */
function cellBeside(at: GridPos, nav: NavGrid, taken: GridPos[]): GridPos {
  for (let r = 1; r < 5; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const p = { x: at.x + dx, y: at.y + dy };
        if ((dx !== 0 || dy !== 0) && nav.inBounds(p) && nav.isWalkable(p) && !taken.some((t) => t.x === p.x && t.y === p.y)) return p;
      }
    }
  }
  return at;
}

function fight(
  pc: PlayerCharacter,
  monsters: Creature[],
  nav: NavGrid,
  at: GridPos,
  policy: PolicyFn,
  rng: Rng,
  party?: Party,
  depth = 1,
  objective?: ObjectiveSpec,
  objects: Creature[] = [],
  parley?: { allies: Creature[]; foesFirst: boolean; /** The allies start where they stand (a brawl far from the hero). */ keepPos?: boolean },
): FightOutcome {
  // HOUSE RULE (Prepared Hunter): the group is treated as scouted; the hero prepares its spells before the fight (the same rule the bot uses).
  const prep = autoPrepare(pc, [], monsters);
  pc = prep.pc;
  const hero = toCreature(pc, at);
  // A dispersed companion (0 HP in an earlier fight) stays away until a long rest, as in the game.
  const companion = party && !isDispersed(party.state)
    ? createCompanion(requireCompanion(party.id), bondHeroLevel(pc), party.state, cellBeside(at, nav, [at, ...monsters.map((m) => m.pos), ...objects.map((o) => o.pos)]), companionFeats(pc).battleBond)
    : undefined;
  const allies = (parley?.allies ?? []).filter((a) => !a.dead && a.hp > 0);
  if (!parley?.keepPos) for (const a of allies) a.pos = cellBeside(at, nav, [at, ...monsters.map((m) => m.pos), ...objects.map((o) => o.pos), ...(companion ? [companion.pos] : [])]);
  const combat = createCombat(companion ? [hero, companion, ...allies, ...monsters, ...objects] : [hero, ...allies, ...monsters, ...objects], nav, rng, { depth, intimidationDc: perksOf(pc).intimidationDc, morale: true, heroStealth: heroVanishStealth(pc), ...(objective ? { objective } : {}) });
  const driver = createPartyDriver(party?.stance ?? 'close', policy);
  const contest = contestBeginOptions(rng.fork('stealth'), pc, hero, monsters, MONSTERS, monsters.some((m) => m.resources['_boss'] !== undefined), companion ? [companion.id] : []);
  const events: GameEvent[] = [
    ...combat.begin({
      ...contest,
      ...(parley?.foesFirst ? { surprised: [...(contest.surprised ?? []), 'player', ...(companion ? [companion.id] : [])], foesFirst: true } : {}),
      ...(prep.prepared.length > 0 ? { precast: preparedPlanner(prep.prepared) } : {}),
      ...(pc.summons ? { carried: pc.summons } : {}),
    }),
  ];
  let rounds = 0;
  const finish = (won: boolean, killer?: string): FightOutcome => {
    if (objects.length > 0) tallyObjects(events, objects, companion?.id);
    const out: FightOutcome = { pc: magicalCunning(syncFromCreature(pc, hero)).pc, won, heroPos: hero.pos };
    // The hero's summon spells last up to an hour: 3 fights.
    const kept = carryOver(combat.creatures());
    if (kept) out.pc.summons = kept;
    else delete out.pc.summons;
    if (killer !== undefined) out.killer = killer;
    if (party && companion) {
      out.companion = syncCompanion(party.state, companion);
      out.companionDown = companion.dead || companion.hp <= 0;
    }
    return out;
  };
  while (!combat.isOver) {
    if (combat.round > MAX_ROUNDS || rounds++ > 4000) {
      if (DEBUG_EVENTS) DEBUG_EVENTS.push({ type: 'log', text: `--- fight vs ${monsters.map((m) => m.name).join(', ')} (timed out)` } as GameEvent, ...events);
      return finish(false, 'timeout');
    }
    events.push(...driver.playTurn(combat, nav));
  }
  if (DEBUG_EVENTS && DEBUG_ALL) DEBUG_EVENTS.push({ type: 'log', text: `--- fight${monsters.some((m) => m.resources['_boss'] !== undefined) ? ' (boss)' : ''} vs ${monsters.map((m) => m.name).join(', ')}` } as GameEvent, ...events);
  if (combat.winner === 'player') return finish(true);
  let killer = 'unknown';
  if (DEBUG_EVENTS && !DEBUG_ALL) DEBUG_EVENTS.push({ type: 'log', text: `--- fight vs ${monsters.map((m) => m.name).join(', ')}` } as GameEvent, ...events);
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i] as GameEvent;
    if (e.type === 'damage' && e.targetId === 'player' && e.sourceId) {
      killer = monsters.find((m) => m.id === e.sourceId)?.defId ?? killer;
      break;
    }
  }
  return finish(false, killer);
}

/** Play one whole floor with the scripted hero. */
export function simulateFloor(pc: PlayerCharacter, opts: FloorOptions): FloorResult {
  const { runSeed, depth } = opts;
  const policy = opts.policy ?? playerPolicy;
  const sideChance = opts.sideRoomChance ?? 0.5;
  const cached = floorFor(runSeed, depth, opts.theme);
  const plan = cached.plan;
  // A floor with hazards gets its own nav grid (collapsed tiles and broken ice live there); the hero notices what its passive score reaches.
  const nav = plan.hazards || plan.lair ? createNavGrid(plan) : cached.nav;
  currentNav = nav;
  if (nav.hazards) {
    const dc = noticeDc(depth);
    const passive = heroTrapSense(pc).passive;
    for (const h of nav.hazards.list) if (h.kind !== 'vent' && passive >= dc) nav.hazards.spotted.add(h.id);
  }
  const placed = buildEncounters(plan, MONSTERS, new Rng(hashSeed(floorSeed(runSeed, depth), 'encounters')));
  const rng = new Rng(hashSeed(floorSeed(runSeed, depth), `dice:${opts.attempt ?? 0}`));
  const byRoom = (id: number): PlacedMonster[] => placed.filter((m) => m.roomId === id);
  // Fight objectives (src/rules/objectives.ts): the same plan as the game's, from the floor's seed; the monsters that have fought are not drawn in again.
  const objectives = planObjectives(plan, placed, (c) => MONSTERS.find((m) => m.id === c.defId), nav, new Rng(floorSeed(runSeed, depth)).fork('objectives'));
  const fought = new Set<string>();
  // Attackable objects: the game's placement, once the boss is known; a broken one stays broken for the rest of the floor.
  const bossDef = placed.find((m) => m.creature.resources['_boss'] !== undefined)?.creature.defId;
  const floorObjects = FLOOR_OBJECTS.enabled ? placeObjects(plan, bossDef ? { bossId: bossDef } : {}).map((p) => ({ roomId: p.roomId, creature: instantiateObject(p, plan.depth, plan.seed, bossDef) })) : [];
  bump('runs');
  for (const o of floorObjects) bump(`placed:${o.creature.object?.kind ?? o.creature.defId}`);

  const route = routeToBoss(plan);
  const visit: number[] = [];
  for (const id of route) {
    visit.push(id);
    const room = plan.rooms.find((r) => r.id === id) as Room;
    for (const n of room.neighbors) {
      if (route.includes(n)) continue;
      if (rng.chance(sideChance)) visit.push(n);
    }
  }
  // Side rooms that were already queued once must not repeat.
  const order = visit.filter((id, i) => visit.indexOf(id) === i);

  // HOUSE RULE (Arrows of Slaying): the same roll as the game's, over the floor's treasure rooms, when the hero shoots a bow.
  const bossFoe = placed.find((m) => m.creature.resources['_boss'] !== undefined);
  const arrowDrop = floorArrow(depth, new Rng(floorSeed(runSeed, depth)), {
    bossType: bossFoe ? MONSTERS.find((d) => d.id === bossFoe.creature.defId)?.type : undefined,
    chests: plan.rooms.filter((r) => r.role === 'treasure').length,
    bow: usesBow(pc),
  });
  let treasureIndex = 0;
  const startPotions = potionCount(pc);
  const result: FloorResult = { cleared: false, pc, fightsWon: 0, log: [], potionsUsed: 0, shortRestsUsed: 0, longRestsUsed: 0, chestGold: 0 };
  let cur = pc;
  // HOUSE RULE (boss kits): the cache that holds the boss's bane is plain to see and always pays; the bot has it for the boss fight. The harness hands it over on
  // reaching the boss room (the cache is off the way to the boss), so no ordinary room burns it, and slots it: a potion is a fight action only from a quick slot.
  const takeBane = (): void => {
    for (const c of plan.caches ?? []) {
      if (!c.bane) continue;
      const baneItem = (c.bane as { item: string }).item;
      const stack = cur.inventory.find((x) => x.itemId === baneItem);
      cur = { ...cur, inventory: stack ? cur.inventory.map((x) => (x === stack ? { ...x, quantity: x.quantity + 1 } : x)) : [...cur.inventory, { itemId: baneItem, quantity: 1 }] };
      if (getItem(baneItem)?.consumable) cur = setQuickSlot(cur, QUICK_SLOTS - 1, baneItem);
    }
  };
  let pos: GridPos = plan.entrance;
  let potionsFound = 0;
  const compDef = opts.companion ? requireCompanion(opts.companion.id) : undefined;
  let party: Party | undefined = opts.companion
    ? { id: opts.companion.id, stance: opts.companion.stance ?? 'close', state: opts.companion.state ?? withScheduledCollar(companionLongRest({ id: opts.companion.id, hp: 1, resources: {}, stance: 'close' }, requireCompanion(opts.companion.id), bondHeroLevel(pc), companionFeats(pc)), opts.depth) }
    : undefined;
  if (party) result.companionDowns = 0;
  const careless = opts.careless === true;
  const parleyCarrier = plan.parley ? planParleyCarrier(plan, placed, MONSTERS) : null;
  let parleyDone = false;
  // The one group willing to talk (src/rules/talk.ts), marked as the game marks it.
  markOpenGroup(placed, plan.seed, parleyCarrier);
  /** Everyone who joined the hero on this floor: the talker of a won parley, befriended beasts. */
  let joined: Creature[] = [];
  let recruited = false;
  // The floor's traps for this attempt: the same roll as the game's (floor rng forked with the attempt number).
  const traps: TrapInstance[] = placeTraps(plan, new Rng(floorSeed(runSeed, depth)).fork(`traps:${opts.attempt ?? 0}:place`)).map((s, i) => createTrap(`trap_${i}`, s.kind, s.pos, depth, plan.theme));
  const crossed = new Set<string>();
  /**
   * Cheap trap model: a trap on the route that the hero's passive Perception does not reach costs the hero
   * P(fail its save) x average damage (rounded), once. A spotted trap is walked around or disarmed: no cost.
   * Fairness (as in the game): the hero is never taken to 0 by a trap, it is left on 1 HP at worst.
   */
  const crossTrap = (p: GridPos): void => {
    const t = traps.find((x) => !crossed.has(x.id) && x.pos.x === p.x && x.pos.y === p.y);
    if (!t) return;
    crossed.add(t.id);
    if (heroTrapSense(cur).passive >= trapDef(t.kind).detectDc) {
      tally('trapSpotted');
      return;
    }
    tally('trapHit');
    const fail = trapFailChance(t, plainSaveBonus(toCreature(cur, p), trapAbility(t.kind)));
    // A magic glyph does half on a save (it is meant to hurt the unready, not to spare the ready).
    const loss = Math.round((trapDef(t.kind).glyph ? (1 + fail) / 2 : fail) * trapAverageDamage(t));
    result.trapsHit = (result.trapsHit ?? 0) + 1;
    result.trapDamage = (result.trapDamage ?? 0) + Math.min(loss, Math.max(0, cur.hp - 1));
    cur = { ...cur, hp: Math.max(1, cur.hp - loss) };
  };
  const alive = (m: PlacedMonster): boolean => !m.creature.dead && m.creature.hp > 0 && !isParleyAlly(m.creature); // (a recruit or won talker is no foe)
  const cheb = (p: GridPos, q: GridPos): number => Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y));

  /** The game's fight trigger: standing in a room with living monsters, or within 7 walking cells of one with line of sight. */
  const triggered = (p: GridPos): PlacedMonster[] => {
    const rooms = new Set<number>();
    const here = plan.roomIds[p.y * plan.width + p.x] as number;
    if (here >= 0 && byRoom(here).some((m) => alive(m) && m.creature.resources[IGNORED_FLAG] === undefined)) rooms.add(here);
    for (const m of placed) {
      if (!alive(m) || m.creature.resources[IGNORED_FLAG] !== undefined || rooms.has(m.roomId) || cheb(p, m.creature.pos) > TRIGGER_CELLS) continue;
      if (!nav.hasLineOfSight(p, m.creature.pos)) continue;
      const path = nav.findPath(p, m.creature.pos, { maxCost: TRIGGER_CELLS });
      if (path && path.length <= TRIGGER_CELLS) rooms.add(m.roomId);
    }
    return placed.filter((m) => rooms.has(m.roomId) && alive(m) && m.creature.resources[IGNORED_FLAG] === undefined);
  };

  const freeCell = (p: GridPos, group: PlacedMonster[]): GridPos => {
    const taken = new Set([...group.map((m) => m.creature), ...floorObjects.filter((o) => !o.creature.dead && o.creature.hp > 0).map((o) => o.creature)].map((c) => `${c.pos.x},${c.pos.y}`));
    if (!taken.has(`${p.x},${p.y}`)) return p;
    for (let r = 1; r < 6; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const q = { x: p.x + dx, y: p.y + dy };
          if (nav.isWalkable(q) && !taken.has(`${q.x},${q.y}`)) return q;
        }
      }
    }
    return p;
  };

  /** Drink potions between fights when hurt (the game allows potion use outside combat). */
  /** Between fights the hero casts False Life (temporary HP last until the next long rest) and heals with a spell when hurt. */
  const castBuffs = (): void => {
    const r = castOutOfCombat(cur, 'false_life', rng);
    if (!('error' in r)) cur = r.pc;
  };
  const healSpell = (): void => {
    // A Sphinx of Wonder's Prayer of Healing between fights (companion level 8 and up).
    if (party && compDef && (cur.hp / cur.maxHp < 0.6 || party.state.hp < 0.5 * companionHpMax(compDef, bondHeroLevel(cur)))) {
      const r = companionPrayer(cur, party.state, compDef, bondHeroLevel(cur), rng);
      if (!('error' in r)) {
        cur = r.pc;
        party.state = r.state;
      }
    }
    // Class healing between fights (Paladin, Ranger): Lay on Hands, Cure Wounds and Prayer of Healing, with a reserve kept for fights
    // (src/rules/partyHeal.ts `topUpParty`). The reserve is dropped while an unused rest site is still ahead (it refreshes the slots).
    const restAhead = sites.some((x) => !x.used && !x.passed);
    const up = topUpParty(cur, party && compDef ? { state: party.state, def: compDef } : undefined, rng, restAhead);
    cur = up.pc;
    if (party && up.companion) party.state = up.companion;
    if (cur.hp / cur.maxHp >= 0.6) return;
    for (const id of ['cure_wounds', 'healing_word']) {
      const r = castOutOfCombat(cur, id, rng);
      if (!('error' in r)) {
        cur = r.pc;
        return;
      }
    }
  };
  const maybePotion = (): void => {
    // A dispersed companion is called back right away when the class can pay (src/rules/partyHeal.ts), like the game's Recall action.
    if (party && compDef) {
      const back = recallBetweenFights(cur, party.state, compDef);
      if (back) {
        cur = back.pc;
        party.state = back.state;
      }
    }
    healSpell();
    const limit = careless ? 0.5 : 0.4;
    for (let i = 0; i < 2 && cur.hp / cur.maxHp < limit; i++) {
      const id = cur.inventory
        .filter((st) => st.quantity > 0 && (getItem(st.itemId)?.consumable as { dice?: string } | undefined)?.dice !== undefined)
        .sort((a, b) => averageDice((getItem(b.itemId)?.consumable as { dice: string }).dice) - averageDice((getItem(a.itemId)?.consumable as { dice: string }).dice))[0]?.itemId;
      if (!id) return;
      cur = useConsumable(cur, id, rng).pc;
    }
  };

  // Rest sites: real FloorPlan.restSpots when the generator provides them; otherwise a stand-in
  // (site 1 after the fight in the middle main-path combat room, site 2 after the last one).
  interface Site {
    pos?: GridPos;
    roomId?: number;
    used: boolean;
    passed: boolean;
  }
  const mainCombat = route.filter((id) => byRoom(id).length > 0 && plan.rooms.find((r) => r.id === id)?.role !== 'boss');
  const sites: Site[] =
    (plan.restSpots ?? []).length >= 2
      ? (plan.restSpots as GridPos[]).map((p) => ({ pos: p, used: false, passed: false }))
      : [
          { roomId: mainCombat[Math.floor((mainCombat.length - 1) / 2)], used: false, passed: false },
          { roomId: mainCombat[mainCombat.length - 1], used: false, passed: false },
        ];
  let shortRestsLeft = SHORT_RESTS_PER_LONG_REST;
  castBuffs();
  /** Short rest anywhere between fights (the route is out of enemy view): worthwhile when hurt or resources are spent. */
  const maybeShortRest = (): void => {
    if (shortRestsLeft <= 0) {
      // Bottled Rest: when the short rests are gone and the hero is hurt or out of its short-rest powers.
      if (!cur.inventory.some((s) => s.itemId === 'bottled_rest' && s.quantity > 0)) return;
      const g = shortRestGain(cur);
      if (!(g.resources || (g.hp && cur.hp / cur.maxHp < 0.5))) return;
      try {
        cur = useConsumable(cur, 'bottled_rest', rng).pc;
      } catch {
        // drunk already since the last long rest
      }
      return;
    }
    const frac = cur.hp / cur.maxHp;
    const gain = shortRestGain(cur);
    // The companion rests with the hero (a short rest heals it to full); a dispersed one does not come back for it.
    const compHurt = party !== undefined && compDef !== undefined && !isDispersed(party.state) && party.state.hp < 0.6 * companionHpMax(compDef, bondHeroLevel(cur));
    const want = careless ? frac < 0.4 && (gain.hp || gain.resources) : frac < 0.6 || gain.resources || compHurt;
    if (!want || !(gain.hp || gain.resources || compHurt)) return;
    cur = takeShortRest(cur, rng).pc;
    if (party && compDef) party.state = companionShortRest(party.state, compDef, bondHeroLevel(cur), companionFeats(cur)).state;
    shortRestsLeft--;
    result.shortRestsUsed++;
  };
  const longRestHere = (site: Site): void => {
    cur = longRest(cur);
    if (party && compDef) party.state = companionLongRest(party.state, compDef, bondHeroLevel(cur), companionFeats(cur));
    castBuffs();
    site.used = true;
    shortRestsLeft = SHORT_RESTS_PER_LONG_REST;
    result.longRestsUsed++;
  };
  /** The hero reaches a site: long rest if it is worth it. A skipped site is lost unless the route passes it again. */
  const reachSite = (i: number): void => {
    const site = sites[i] as Site;
    if (site.used) return;
    site.passed = true;
    const frac = cur.hp / cur.maxHp;
    const isLast = i === sites.length - 1;
    const want = careless
      ? frac < 0.5
      : frac < 0.75 || shortRestsLeft < SHORT_RESTS_PER_LONG_REST || cur.hitDiceLeft < cur.level || (isLast && longRestGain(cur)) || (party !== undefined && isDispersed(party.state));
    if (want) {
      longRestHere(site);
      maybePotion();
    }
  };
  const touchSites = (p: GridPos): void => {
    sites.forEach((site, i) => {
      if (site.pos && !site.passed && cheb(p, site.pos) <= SITE_NOTICE) reachSite(i);
    });
  };

  /** What the hero does once an encounter is settled (won, or talked round): a short rest, the rest site of the room, a potion. */
  const upkeep = (roomId: number | undefined): void => {
    maybeShortRest();
    sites.forEach((site, i) => {
      if (site.roomId !== undefined && site.roomId === roomId && !site.passed) reachSite(i);
      if (site.pos && !site.passed && cheb(pos, site.pos) <= SITE_NOTICE + 2) reachSite(i);
    });
    maybePotion();
  };

  /** Walk toward `target`, fighting whatever the trigger wakes on the way. Returns false if the hero died. */
  const walkTo = (target: GridPos, roleOfTarget: Room['role']): boolean => {
    for (let guard = 0; guard < 40; guard++) {
      const here = triggered(pos);
      const path = here.length > 0 ? [] : (nav.findPath(pos, target) ?? []);
      let group = here;
      let at = pos;
      if (group.length === 0) {
        for (const p of path) {
          crossTrap(p);
          touchSites(p);
          const t = triggered(p);
          if (t.length > 0) {
            group = t;
            at = p;
            break;
          }
        }
      }
      if (group.length === 0) {
        pos = target;
        return true;
      }
      at = freeCell(at, group);
      // A Potion of Death Ward is kept for the boss.
      if (group.some((m) => m.creature.resources['_boss'] !== undefined) && cur.inventory.some((s) => s.itemId === 'potion_of_death_ward' && s.quantity > 0)) cur = useConsumable(cur, 'potion_of_death_ward', rng).pc;
      // Talk (src/rules/disguise.ts: the Warlock's false face, everyone else's plain talk): a group that has not noticed the hero may be talked round before the fight.
      let brawl: PlacedMonster[] | undefined;
      let found = false;
      // Plain talk leaves the floor's talker to its game, as in the game (src/game/disguiseTalk.ts).
      const gameFirst = parleyCarrier !== null && !parleyDone && cur.build.classId !== 'warlock' && group.some((m) => m.creature.id === parleyCarrier);
      if (!gameFirst && group.every((m) => !fought.has(m.creature.id)) && groupTalkable(group.map((m) => ({ creature: m.creature, def: MONSTERS.find((d) => d.id === m.creature.defId) })), (c) => fought.has(c.id))) {
        const mine = new Set(group.map((m) => m.creature.id));
        const others = new Map<number, PlacedMonster[]>();
        for (const m of placed) {
          if (!alive(m) || mine.has(m.creature.id) || m.creature.faction !== 'enemy') continue;
          others.set(m.roomId, [...(others.get(m.roomId) ?? []), m]);
        }
        const cand = [...others.entries()]
          .filter(([, ms]) => !ms.some((m) => m.creature.resources['_boss'] !== undefined) && nav.findPath((group[0] as PlacedMonster).creature.pos, (ms[0] as PlacedMonster).creature.pos) !== null)
          .map(([key, ms]) => ({ key, ms, centre: { x: Math.round(ms.reduce((a, m) => a + m.creature.pos.x, 0) / ms.length), y: Math.round(ms.reduce((a, m) => a + m.creature.pos.y, 0) / ms.length) } }));
        const gc = { x: Math.round(group.reduce((a, m) => a + m.creature.pos.x, 0) / group.length), y: Math.round(group.reduce((a, m) => a + m.creature.pos.y, 0) / group.length) };
        const tkey = nearestOtherGroup(gc, cand);
        const target = cand.find((c) => c.key === tkey);
        const talk = botTalk(rng.fork(`disguise:${talkNo++}`), cur, group.map((m) => m.creature), { seed: plan.seed, depth, haveTarget: target !== undefined, canJoin: !recruited });
        cur = talk.pc;
        if (talk.outcome) {
          TALK_STATS['talks'] = (TALK_STATS['talks'] ?? 0) + 1;
          TALK_STATS[talk.outcome] = (TALK_STATS[talk.outcome] ?? 0) + 1;
        }
        for (const m of group) m.creature.resources['_talked'] = { name: 'talked', current: 0, max: 0, refresh: 'longRest' };
        if (talk.outcome === 'ignore') {
          for (const m of group) m.creature.resources[IGNORED_FLAG] = { name: 'ignored', current: 0, max: 0, refresh: 'longRest' };
          upkeep(group[0]?.roomId);
          continue;
        }
        if (talk.outcome === 'leave' || talk.outcome === 'join') {
          const ally = talk.outcome === 'join' ? recruitOf(group) : undefined;
          if (ally) {
            recruited = true;
            joined.push(makeParleyAlly(ally.creature, talkSkill(cur, group.map((m) => m.creature)).bonus));
          }
          for (const m of group) {
            if (m === ally) continue;
            m.creature.hp = 0;
            m.creature.dead = true;
          }
          upkeep(group[0]?.roomId);
          continue;
        }
        if (talk.outcome === 'attack' && target) {
          // The group walks to the other one and fights on the hero's side; the hero stays where it stood.
          const taken = placed.filter(alive).map((m) => m.creature.pos);
          for (const m of group) {
            m.creature.faction = 'ally';
            m.creature.resources[BRAWL_FLAG] = { name: 'brawl', current: 0, max: 0, refresh: 'longRest' };
            m.creature.pos = cellBeside((target.ms[0] as PlacedMonster).creature.pos, nav, taken);
            taken.push(m.creature.pos);
          }
          brawl = group;
          group = target.ms;
        }
        if (talk.outcome === 'found') found = true;
      }
      // Groups told to ignore the hero wake for a fight near them (noise) and join it, alerted.
      {
        const fightAt = brawl ? ((group[0] as PlacedMonster).creature.pos) : at;
        const rooms2 = new Set(placed.filter((m) => alive(m) && m.creature.resources[IGNORED_FLAG] !== undefined && wakesFor(m.creature.pos, fightAt)).map((m) => m.roomId));
        const woke = placed.filter((m) => alive(m) && m.creature.resources[IGNORED_FLAG] !== undefined && rooms2.has(m.roomId));
        for (const m of woke) {
          delete m.creature.resources[IGNORED_FLAG];
          fought.add(m.creature.id);
        }
        if (woke.length > 0) {
          group = [...group, ...woke];
          TALK_STATS['woke'] = (TALK_STATS['woke'] ?? 0) + woke.length;
        }
        for (const m of group) delete m.creature.resources[IGNORED_FLAG];
      }
      if (brawl) for (const m of group) fought.add(m.creature.id);
      const role = group.some((m) => plan.rooms.find((r) => r.id === m.roomId)?.role === 'boss') ? 'boss' : roleOfTarget === 'boss' ? 'combat' : (plan.rooms.find((r) => r.id === group[0]?.roomId)?.role ?? 'combat');
      const hpBefore = cur.hp / cur.maxHp;
      const objective = buildObjective(plan, nav, objectives, group, placed, (c) => fought.has(c.id)) ?? undefined;
      for (const m of group) fought.add(m.creature.id);
      const rooms = new Set(group.map((m) => m.roomId));
      const fightObjects = floorObjects.filter((o) => rooms.has(o.roomId) && !o.creature.dead && o.creature.hp > 0).map((o) => o.creature);
      // Parley (src/rules/parley.ts): the first fight with the talker is a game when the floor offers one. The bot wins it by the puzzle's rating: the key and an ally
      // (the talker leaves the foes and fights for the hero until the floor ends); a loss is a fight with the foes' free surprise round.
      let foesFirst = false;
      let foes = group;
      if (parleyCarrier && !parleyDone && group.some((m) => m.creature.id === parleyCarrier)) {
        parleyDone = true;
        const win = new Rng(hashSeed(floorSeed(runSeed, depth), `parley:${opts.attempt ?? 0}`)).next() < botWinChance(nextDifficulty(newSkill(), 'knights', depth));
        result.parley = win ? 'won' : 'lost';
        if (win) {
          const m = group.find((x) => x.creature.id === parleyCarrier) as PlacedMonster;
          const social = socialSkill(cur, effectiveAbilities(cur)).bonus;
          joined.push(makeParleyAlly(m.creature, social));
          if (parleyCheck(rng.fork('parley:gift'), social, depth, 'gift').success) {
            tally('parleyGift');
            takeItem(drawConsumable(depth, rng.fork('parley:item'), CHEST_RULE.healingShare));
          }
          foes = group.filter((x) => x !== m);
        } else {
          foesFirst = !parleyCheck(rng.fork('parley:grace'), socialSkill(cur, effectiveAbilities(cur)).bonus, depth, 'grace').success;
          if (!foesFirst) tally('parleyGrace');
        }
      }
      if (found) foesFirst = true;
      const out = foes.length === 0 && !foesFirst
        ? ({ pc: cur, won: true, heroPos: at } as FightOutcome)
        : fight(cur, foes.map((m) => m.creature), nav, at, policy, rng, party, depth, objective, fightObjects, { allies: [...joined, ...(brawl ?? []).map((m) => m.creature)], foesFirst, ...(brawl ? { keepPos: true } : {}) });
      // The brawlers that lived are foes again (they fought the hero's fight: alerted).
      for (const m of placed) {
        if (m.creature.resources[BRAWL_FLAG] === undefined) continue;
        delete m.creature.resources[BRAWL_FLAG];
        if (alive(m)) m.creature.faction = 'enemy';
      }
      joined = joined.filter((a) => !a.dead && a.hp > 0 && !allyLeaves(a));
      result.log.push({ roomId: group[0]?.roomId ?? -1, role, monsters: group.map((m) => m.creature.defId), hpBefore, won: out.won });
      cur = out.pc;
      if (party && out.companion) party.state = out.companion;
      if (out.companionDown) result.companionDowns = (result.companionDowns ?? 0) + 1;
      pos = out.heroPos;
      if (!out.won) {
        result.death = { roomId: group[0]?.roomId ?? -1, role, killer: out.killer ?? 'unknown' };
        return false;
      }
      result.fightsWon++;
      upkeep(group[0]?.roomId);
    }
    return true;
  };

  /** An item found: a consumable goes in the pack (a healing potion is one the bot drinks; the rest count as found). */
  function takeItem(stack: { itemId: string; quantity: number } | null): void {
    if (!stack) return;
    for (let k = 0; k < stack.quantity; k++) cur = addPotion(cur);
    potionsFound += stack.quantity;
  }
  const nCaches = plan.caches?.length ?? 0;
  const searched = new Set<number>();
  const palPassive = compDef ? (compDef.base.passivePerception ?? 10 + abilityMod(compDef.base.abilities.wis)) : -1;
  const roomAt = (p: GridPos): number => plan.roomIds[p.y * plan.width + p.x] as number;
  /** The caches of a room (or, with no room, all that are left, in the passages): noticed by the hero's or the companion's passive score, then searched with one roll, as in the game. */
  function searchRoom(roomId?: number): void {
    (plan.caches ?? []).forEach((c, i) => {
      if (searched.has(i) || (roomId !== undefined ? roomAt(c.pos) !== roomId : roomAt(c.pos) >= 0)) return;
      searched.add(i);
      if (Math.max(heroNoticeScore(cur), palPassive) < c.dc) return tally('cacheMissed');
      const r = new Rng(hashSeed(floorSeed(runSeed, depth), `cachesim:${i}:${opts.attempt ?? 0}`));
      const roll = rollSearch(cur, c.dc, r);
      tally(!roll.success ? 'cachePoor' : roll.total - roll.dc >= 5 ? 'cacheGreat' : 'cacheGood');
      const find = foundBy(cacheFind(depth, r, { kind: 'cache', caches: nCaches }), roll.success, { margin: searchMargin(pc, roll), depth, rng: r });
      result.chestGold += find.gold;
      cur = { ...cur, gold: cur.gold + find.gold };
      for (const s of find.items) takeItem(s);
    });
  }
  /** The locked cages of a room, played by the game's own bot rule (src/rules/cage.ts): a beast made a friend joins for the floor, a prisoner pays. */
  function visitCages(roomId: number): void {
    if (!SKILL_SIM.cages) return;
    for (const o of floorObjects) {
      const c = o.creature;
      if (o.roomId !== roomId || c.object?.kind !== 'cage' || c.dead || c.hp <= 0) continue;
      const holds = c.object.holds ?? [];
      const captive = captiveFor(plan.seed, c.id, plan.theme);
      const cage = newCage(captive);
      const r = new Rng(hashSeed(floorSeed(runSeed, depth), `cagesim:${c.id}:${opts.attempt ?? 0}`));
      tally('cages');
      const pay = (id: 'animal_friendship' | 'knock'): boolean => {
        const s = cageSpell(cur, id);
        if (!s.ok) return false;
        const next = { ...cur, resources: JSON.parse(JSON.stringify(cur.resources)) as typeof cur.resources };
        if (s.slot !== null) spendSlot(next.resources, s.slot);
        cur = next;
        return true;
      };
      let open = false;
      for (let n = 0; n < 12 && !open; n++) {
        const step = botCageStep(cur, cage, captive ? [] : holds);
        if (!step) break;
        if (step === 'speak') cage.speak = true;
        else if (step === 'friendship') {
          cage.friendshipTried = true;
          const save = heldDefs(holds).reduce((m, d) => Math.max(m, abilityMod(d.abilities.wis) + (d.saveProficiencies.includes('wis') ? d.proficiencyBonus : 0)), -5);
          if (friendshipOdds(cur, holds) !== null && pay('animal_friendship') && !rollCheck(r, save, cageSaveDc(cur)).success) cage.mood = 'friend';
        } else if (step === 'befriend') {
          cage.befriendTried = true;
          if (rollCheck(r, handlingBonus(cur), befriendDc(holds), handlingMode(cage)).success) cage.mood = 'friend';
        } else if (step === 'pick') {
          const p = rollPick(r, cur, cage);
          cage.picks++;
          if (p.success) open = true;
          else if (p.jammed) cage.status = 'jammed';
        } else if (step === 'force') {
          cage.forces++;
          open = rollCheck(r, forceBonus(cur), CAGE.forceDc).success;
        } else open = step === 'break' || pay('knock');
      }
      if (!open) continue;
      c.dead = true;
      c.hp = 0;
      if (captive) {
        tally('prisoners');
        const gift = prisonerReward(plan.seed, c.id, depth);
        if (gift.kind === 'potion') takeItem({ itemId: gift.itemId, quantity: 1 });
        if (gift.kind === 'gold') result.chestGold += gift.gold;
      } else {
        tally('beasts');
        for (const [i, d] of heldDefs(holds).entries()) joined.push(makeParleyAlly(instantiateMonster(d, `${c.id}_f${i}`, { ...c.pos }), handlingBonus(cur)));
      }
    }
  }

  for (const id of order) {
    const room = plan.rooms.find((r) => r.id === id) as Room;
    if (room.role === 'entrance') continue;
    if (room.role === 'boss') {
      takeBane();
      result.bossArrivalHp = cur.hp / cur.maxHp;
      maybeShortRest();
      // One optional backtrack: a hurt normal player returns to an unused first site when the second is spent.
      if (!careless && cur.hp / cur.maxHp < 0.5 && sites.length >= 2 && (sites[1] as Site).used && !(sites[0] as Site).used) {
        longRestHere(sites[0] as Site);
        maybePotion();
      }
      result.bossEntryHp = cur.hp / cur.maxHp;
    }
    if (!walkTo(room.center, room.role)) return finishWith(result, cur, startPotions, potionsFound, party);
    if (room.role !== 'boss') {
      searchRoom(id);
      visitCages(id);
    }
    if (room.role === 'treasure') {
      // The chests also give up the locked room's share of the gold (src/rules/vault.ts).
      const share = ((plan.caches?.length ?? 0) > 0 ? CACHE_RULE.goldShare : 0) + (plan.lock?.kind === 'vault' ? VAULT_RULE.goldShare : 0);
      const cacheOpts = share > 0 ? { cacheShare: share, ...((plan.caches?.length ?? 0) > 0 && treasureIndex === 0 ? { noConsumable: true } : {}) } : {};
      const loot = chestLoot(depth, rng, cacheOpts);
      const arrow = arrowFor(arrowDrop, treasureIndex++);
      if (arrow) {
        const have = cur.inventory.find((x) => x.itemId === arrow.itemId);
        cur = { ...cur, inventory: have ? cur.inventory.map((x) => (x === have ? { ...x, quantity: x.quantity + arrow.quantity } : x)) : [...cur.inventory, arrow] };
      }
      result.chestGold += loot.gold;
      cur = { ...cur, gold: cur.gold + loot.gold };
      for (const stack of loot.items) {
        for (let k = 0; k < stack.quantity; k++) cur = addPotion(cur);
        potionsFound += stack.quantity;
      }
    }
  }
  // The caches in the passages and two fallen foes, searched at the end: the gold and potion the chests gave up. (A room's caches are searched on the way, those of rooms not visited are missed.)
  searchRoom();
  if (nCaches > 0) {
    const finds = Array.from({ length: 2 }, () => ({ kind: 'body' as const }));
    for (const f of finds) {
      const find = cacheFind(depth, rng.fork('cachefind'), { kind: f.kind, caches: nCaches });
      result.chestGold += find.gold;
      cur = { ...cur, gold: cur.gold + find.gold };
      for (const stack of find.items) {
        for (let k = 0; k < stack.quantity; k++) cur = addPotion(cur);
        potionsFound += stack.quantity;
      }
    }
  }
  // The locked side room: the bot (like the game's autoplay) finds the key in the cache that holds it and opens the room, so measured
  // runs see the vault chest: its gold and its consumables (its magic gear counts on the gear schedule, like every chest's).
  if (plan.lock?.kind === 'vault') {
    const vault = vaultLoot(depth, rng.fork('vault'));
    result.chestGold += vault.gold;
    cur = { ...cur, gold: cur.gold + vault.gold };
    for (const stack of vault.items) {
      if (getItem(stack.itemId)?.kind !== 'consumable') continue;
      for (let k = 0; k < stack.quantity; k++) cur = addPotion(cur);
      potionsFound += stack.quantity;
    }
  }
  result.cleared = true;
  return finishWith(result, cur, startPotions, potionsFound, party);
}

function companionHpMax(def: ReturnType<typeof requireCompanion>, heroLevel: number): number {
  return companionMaxHp(def, companionLevel(heroLevel));
}

/** What the floor hazards did, summed over the floors simulated since the last reset (the balance scripts read and clear it). */
export const HAZARD_STATS = { floors: 0, withHazards: 0, eruptions: 0, eruptionHits: 0, collapses: 0, collapseFalls: 0, iceBreaks: 0, shoves: 0, monsterShoves: 0, climbOuts: 0 };

let currentNav: NavGrid | undefined;

function finishWith(result: FloorResult, cur: PlayerCharacter, startPotions: number, found: number, party?: Party): FloorResult {
  HAZARD_STATS.floors += 1;
  const hs = currentNav?.hazards?.stats;
  if (hs) {
    HAZARD_STATS.withHazards += 1;
    for (const k of Object.keys(hs) as (keyof typeof hs)[]) if (k in HAZARD_STATS) (HAZARD_STATS as Record<string, number>)[k] = ((HAZARD_STATS as Record<string, number>)[k] ?? 0) + hs[k];
  }
  result.pc = cur;
  if (party) result.companion = party.state;
  result.potionsUsed = Math.max(0, startPotions + found - potionCount(cur));
  return result;
}

const floorCache = new Map<string, { plan: FloorPlan; nav: NavGrid }>();
function floorFor(runSeed: number, depth: number, theme?: ThemeId): { plan: FloorPlan; nav: NavGrid } {
  const key = `${runSeed}:${depth}:${theme ?? ''}:${KIT_CONTROL.mode}:${KIT_TUNING.chance}:${PARLEY_CONTROL.mode}:${PARLEY_TUNING.enabled ? PARLEY_TUNING.chance : 0}:${HAZARD_TUNING.enabled ? 'h' : ''}${DIFFICULT.enabled ? 'd' : ''}`;
  let hit = floorCache.get(key);
  if (!hit) {
    if (floorCache.size > 400) floorCache.clear();
    const plan = generateFloor({ seed: floorSeed(runSeed, depth), depth, theme: theme ?? themeForDepth(depth) });
    hit = { plan, nav: createNavGrid(plan) };
    floorCache.set(key, hit);
  }
  return hit;
}
