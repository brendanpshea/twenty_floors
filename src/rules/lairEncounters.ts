import type { Rng } from '../core/rng';
import { LAIR_TUNING, lairMiniBossFor, lairSpec, type DragonColour } from '../core/lair';
import type { ActionDef, FloorPlan, MonsterDef, SpawnSlot } from '../core/types';
import { koboldId } from '../data/monsters/lairKobolds';
import type { PlacedMonster } from './encounters';
import { instantiateMonster } from './monster';
import { assignSlots } from './encounters';
import { SWARM_TUNING, expectedHeroAc, extraSwarmCells, swarmHitChance, swarmXpCap } from './swarm';
import { placeScreen } from './casterScreen';
import { flagPool } from './util';
import { nameBoss } from './bossNames';

/**
 * The final floor's monsters (HOUSE RULE, floor 20 only; the theme and the dragon's colour come from `plan.lair`): kobold war bands
 * in the approach rooms, a colour-matched mini-boss and its kobolds in the antechamber that guards the hoard door, and in the dragon's
 * room the adult, with one or two young dragons of its colour beside it. A strength floor holds for every creature of the floor: a lone
 * creature is CR 8 or more, a member of a group CR 3 or more and able to hit the hero (the swarm rule's hit chance). The kobolds only
 * come in numbers with support (a Wyrmcaller, Scalewardens in front), never alone. The numbers are LAIR_ENCOUNTERS.
 */
export const LAIR_ENCOUNTERS = {
  /** A lone creature must have at least this challenge rating... */
  loneCr: 8,
  /** ...a member of a group this. */
  groupCr: 3,
  /** Multiplier on the floor's room budget for every group (fine tuning). */
  budgetFactor: 1,
  /** The approach rooms (not the antechamber, not the dragon's): the war bands are this much of the budget, and at most this many bodies. The dragon is the wall, the approach the road to it. */
  approachFactor: 0.55,
  approachMax: 5,
  /** The dragon's room also holds its worshippers: these kobolds (a Wyrmcaller and a Dragonblessed Kobold) stand beside the brood. */
  retinue: {
    red: ['wyrmcaller', 'trapwright', 'trapwright'],
    blue: ['wyrmcaller', 'trapwright', 'trapwright'],
    green: ['wyrmcaller', 'trapwright', 'trapwright'],
    black: ['wyrmcaller', 'trapwright', 'trapwright'],
    white: ['wyrmcaller', 'trapwright', 'trapwright'],
  } as Record<DragonColour, ('wyrmcaller' | 'dragonblessed' | 'scalewarden' | 'trapwright')[]>,
  /** Share of the room's budget the antechamber's kobolds may cost beside the mini-boss. */
  anteSupport: 0.3,
  /** At most this many creatures with the mini-boss. */
  anteMax: 4,
  /** Ordinary rooms: the weights of the kinds of room, by room role. */
  recipes: {
    combat: { warband: 3, swarm: 2, blessed: 2, elite: 2 },
    treasure: { warband: 2, swarm: 0, blessed: 2, elite: 3 },
    passage: { warband: 2, swarm: 0, blessed: 1, elite: 2 },
  } as Record<'combat' | 'treasure' | 'passage', Record<Recipe, number>>,
  /** Room-budget multipliers per recipe (a lone elite is bought dearer: it is one body). */
  recipeFactor: { warband: 1, swarm: 1, blessed: 1, elite: 1 } as Record<Recipe, number>,
  /** At most this many swarm rooms. */
  maxSwarms: 2,
  /** A kobold crowd at least this big in a swarm room, at most this many. */
  swarmMin: 5,
  groupMax: 9,
  /** Lone elites: colour-matched, besides the borrowed bosses (ENCOUNTER_TUNING.bossElites for the theme). */
  loneElites: {
    red: ['fire_giant', 'efreeti'],
    blue: ['storm_giant', 'djinni'],
    green: ['treant', 'guardian_naga'],
    black: ['aboleth', 'behir'],
    white: ['frost_giant', 'remorhaz'],
  } as Record<DragonColour, string[]>,
};

type Recipe = 'warband' | 'swarm' | 'blessed' | 'elite';

export interface LairBudgets {
  /** The room budget (XP) for a role and distance from the entrance, at floor 20 on the lair theme. */
  room(role: 'combat' | 'treasure' | 'passage' | 'boss', distance: number): number;
  /** Bosses of other floors that may stand in an ordinary room here (the bosses-as-elites rule), already filtered for this floor. */
  borrowed: MonsterDef[];
}

const byId = (monsters: MonsterDef[], id: string): MonsterDef => {
  const m = monsters.find((x) => x.id === id);
  if (!m) throw new Error(`Lair: unknown monster ${id}`);
  return m;
};

/** Does this monster meet the floor-20 strength floor as a member of a group of n? */
export function meetsStrengthFloor(m: MonsterDef, n: number, depth = 20): boolean {
  if (n <= 1) return m.cr >= LAIR_ENCOUNTERS.loneCr;
  // Able to hurt the hero: its attacks hit an expected hero often enough (Pack Tactics counted), or it breathes or casts at it (a saving throw needs no hit).
  const reaches = swarmHitChance(m, expectedHeroAc(depth)) >= SWARM_TUNING.minHitChance || m.actions.some((a) => a.save !== undefined && (a.damage?.length ?? 0) > 0);
  return m.cr >= LAIR_ENCOUNTERS.groupCr && reaches;
}

export function buildLairEncounters(plan: FloorPlan, monsters: MonsterDef[], rng: Rng, budgets: LairBudgets): PlacedMonster[] {
  const info = plan.lair;
  if (!info) return [];
  const colour = info.colour;
  const spec = lairSpec(colour);
  const adult = byId(monsters, spec.adult);
  const young = byId(monsters, spec.young);
  const miniId = lairMiniBossFor(colour, plan.seed);
  const mini = byId(monsters, miniId);
  const wyr = byId(monsters, koboldId('wyrmcaller', colour));
  const scale = byId(monsters, koboldId('scalewarden', colour));
  const trap = byId(monsters, koboldId('trapwright', colour));
  const blessed = byId(monsters, koboldId('dragonblessed', colour));
  const lone = [...LAIR_ENCOUNTERS.loneElites[colour].filter((id) => id !== miniId).map((id) => byId(monsters, id)), ...budgets.borrowed.filter((m) => m.id !== miniId && m.id !== spec.adult)].filter(
    (m, i, a) => m.cr >= LAIR_ENCOUNTERS.loneCr && a.findIndex((x) => x.id === m.id) === i,
  );
  const out: PlacedMonster[] = [];
  let swarms = 0;
  const roomCells = new Map<number, number>();
  for (const id of plan.roomIds) roomCells.set(id, (roomCells.get(id) ?? 0) + 1);

  const roomIds = [...new Set(plan.spawns.map((s) => s.roomId))].sort((a, b) => a - b);
  for (const roomId of roomIds) {
    const room = plan.rooms.find((r) => r.id === roomId);
    if (!room || room.role === 'entrance') continue;
    const monsterSlots = rng.shuffle(plan.spawns.filter((s) => s.roomId === roomId && s.role === 'monster'));
    const bossSlots = plan.spawns.filter((s) => s.roomId === roomId && s.role === 'boss');
    const limit = Math.max(2, Math.floor((roomCells.get(roomId) ?? 0) / 2));
    const placements: { def: MonsterDef; slot: SpawnSlot; boss?: boolean; swarm?: boolean; screen?: 'caster' | 'screen' }[] = [];
    const takeSlots = (defs: MonsterDef[], pool: SpawnSlot[]): SpawnSlot[] => {
      const extra = defs.length > pool.length ? extraSwarmCells(plan, roomId, pool, defs.length - pool.length) : [];
      return assignSlots(defs, [...pool, ...extra]);
    };
    // Grow a group from its core with fillers while its XP (times the crowd multiplier) stays within the room's allowance.
    const grow = (core: MonsterDef[], fillers: MonsterDef[], budget: number, max: number): MonsterDef[] => {
      const group = [...core];
      for (let guard = 0; guard < 20 && group.length < Math.min(max, limit); guard++) {
        const next = rng.pick(fillers);
        const cost = group.reduce((n, m) => n + m.xp, 0) + next.xp;
        if (cost > swarmXpCap(budget, group.length + 1)) break;
        group.push(next);
      }
      return group;
    };

    if (room.id === info.bossRoom) {
      const bossSlot = bossSlots[0] ?? monsterSlots.shift();
      if (bossSlot) placements.push({ def: adult, slot: bossSlot, boss: true });
      const n = rng.int(LAIR_TUNING.brood[0], LAIR_TUNING.brood[1]);
      const kobold = { wyrmcaller: wyr, dragonblessed: blessed, scalewarden: scale, trapwright: trap };
      const brood = [...Array.from({ length: n }, () => young), ...LAIR_ENCOUNTERS.retinue[colour].map((k) => kobold[k])];
      const slots = takeSlots(brood, monsterSlots);
      brood.forEach((def, i) => placements.push({ def, slot: slots[i] as SpawnSlot }));
    } else if (room.id === info.antechamber) {
      const support = budgets.room('combat', room.distanceFromEntrance) * LAIR_ENCOUNTERS.budgetFactor * LAIR_ENCOUNTERS.anteSupport;
      const group = [mini, ...grow([wyr, scale, scale], [scale, trap, scale], support, LAIR_ENCOUNTERS.anteMax)];
      const slots = takeSlots(group, monsterSlots);
      group.forEach((def, i) => placements.push({ def, slot: slots[i] as SpawnSlot }));
    } else if (room.role === 'combat' || room.role === 'treasure' || room.role === 'passage') {
      const budget = budgets.room(room.role, room.distanceFromEntrance) * LAIR_ENCOUNTERS.budgetFactor * LAIR_ENCOUNTERS.approachFactor;
      const w = LAIR_ENCOUNTERS.recipes[room.role];
      const names = (Object.keys(w) as Recipe[]).filter((k) => w[k] > 0 && (k !== 'swarm' || swarms < LAIR_ENCOUNTERS.maxSwarms) && (k !== 'elite' || lone.length > 0));
      let recipe = rng.weighted(names, names.map((k) => w[k]));
      const rb = budget * LAIR_ENCOUNTERS.recipeFactor[recipe];
      let group: MonsterDef[] = [];
      if (recipe === 'elite') {
        const fits = lone.filter((m) => m.xp <= rb * 2.2);
        if (fits.length > 0) group = [rng.weighted(fits, fits.map((m) => Math.max(0.2, m.xp / (rb * 2.2))))];
        else recipe = 'blessed';
      }
      if (recipe === 'warband') group = grow([wyr, scale, scale, trap], [scale, scale, trap], rb, LAIR_ENCOUNTERS.approachMax);
      else if (recipe === 'swarm') group = grow([wyr, scale, scale, scale, trap], [scale, scale, trap], rb, LAIR_ENCOUNTERS.approachMax);
      else if (recipe === 'blessed') group = grow([blessed, wyr, scale, scale], [scale, trap, scale, blessed], rb, LAIR_ENCOUNTERS.approachMax);
      if (recipe === 'swarm' && group.length >= LAIR_ENCOUNTERS.swarmMin) swarms++;
      else if (recipe === 'swarm') recipe = 'warband';
      const swarmRoom = recipe === 'swarm';
      const caster = group.findIndex((m) => m.id === wyr.id);
      if (caster >= 0 && group.length >= 4) {
        // The Wyrmcaller hangs back behind the line, as in a caster screen (src/rules/casterScreen.ts).
        const others = group.filter((_, i) => i !== caster);
        const spot = placeScreen(plan, monsterSlots, others.length, (anchor, want) => extraSwarmCells(plan, roomId, [anchor], want));
        if (spot) {
          placements.push({ def: wyr, slot: spot.caster, screen: 'caster', swarm: swarmRoom });
          const slots = assignSlots(others, spot.screen);
          others.forEach((def, i) => placements.push({ def, slot: slots[i] as SpawnSlot, screen: 'screen', swarm: swarmRoom }));
        }
      }
      if (placements.length === 0) {
        const slots = takeSlots(group, monsterSlots);
        group.forEach((def, i) => placements.push({ def, slot: slots[i] as SpawnSlot, swarm: swarmRoom }));
      }
    }

    // Names: duplicates within a room get a letter suffix.
    const totals = new Map<string, number>();
    for (const p of placements) totals.set(p.def.id, (totals.get(p.def.id) ?? 0) + 1);
    const seen = new Map<string, number>();
    placements.forEach((p, n) => {
      const creature = instantiateMonster(p.def, `m_${roomId}_${n}`, p.slot.pos);
      creature.resources['_lair'] = flagPool('lair');
      if (p.boss) {
        creature.resources['_boss'] = flagPool('boss');
        nameBoss(creature, plan.seed, undefined, p.def.type);
        creature.maxHp = Math.round(creature.maxHp * LAIR_TUNING.adultHpFactor);
        creature.hp = creature.maxHp;
        // HOUSE RULE: every lair dragon has Frightful Presence as a legendary option (a Wisdom save: the Fighter's weak one, while a Paladin's Aura of Courage turns it).
        const leg = creature.legendary;
        if (leg) {
          const dc = LAIR_TUNING.presence.dc;
          const fear: ActionDef = {
            id: 'frightful_presence',
            name: 'Frightful Presence',
            description: 'Casts Fear. A wave of dread washes over everything ahead.',
            icon: 'special',
            cost: 'action',
            targeting: { kind: 'point', range: 0, area: { shape: 'cone', size: LAIR_TUNING.presence.size } },
            save: { ability: 'wis', dc, halfOnSave: false },
            applies: { condition: 'frightened', rounds: 10, saveEnds: { ability: 'wis', dc } },
          };
          leg.actions = [...(leg.actions ?? []).filter((a) => a.id !== 'frightful_presence'), fear];
          if (!leg.options.some((o) => o.use === 'frightful_presence')) leg.options.push({ name: 'Frightful Presence', description: 'The dragon casts Fear.', use: 'frightful_presence' });
        }
      }
      if ((totals.get(p.def.id) ?? 0) > 1 && !creature.epithet) {
        const k = seen.get(p.def.id) ?? 0;
        seen.set(p.def.id, k + 1);
        creature.name = `${p.def.name} ${String.fromCharCode(65 + k)}`;
      }
      out.push({ creature, roomId, ...(p.swarm ? { swarm: true } : {}), ...(p.screen ? { screen: p.screen } : {}) });
    });
  }
  return out;
}
