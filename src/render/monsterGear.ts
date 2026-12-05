import { formDef } from '../data/shapeForms';
import type { MonsterDef } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { tacticOf } from '../rules/tactics';
import { hashString, seededRandom } from './variation';

/**
 * Role-based gear: what a monster wears is drawn from its stat block, so a bow-user carries a quiver, a spell-user a staff or a hood,
 * a brute a spiked club or pauldrons, a leader a crest or circlet and a soldier a round shield or helm. The draw is seeded by the creature
 * id (two bandits in one room differ, a resumed floor shows the same ones). Pure: no three.js here; `ModelCache` builds and attaches it
 * (src/render/accessories.ts) after checking the rig has the bones and has no gear of its own in the slot.
 */
export type GearRole = 'archer' | 'caster' | 'brute' | 'leader' | 'guard' | 'skirmisher';
/** Places on a humanoid rig. `hand` replaces the model's own main-hand weapon; the others are only used when the slot is free. */
export type GearSlot = 'head' | 'back' | 'shoulders' | 'hand' | 'offhand';

export interface GearOption {
  id: string;
  slot: GearSlot;
  /** Relative chance of being drawn. */
  weight: number;
}

export const GEAR_TUNING = {
  enabled: true,
  /** Chance of a second and of a third piece (a creature gets 1 to 3 pieces, each from its role's pool, one per slot). */
  second: 0.5,
  third: 0.15,
};

export const GEAR_POOLS: Record<GearRole, readonly GearOption[]> = {
  archer: [
    { id: 'quiver', slot: 'back', weight: 4 },
    { id: 'hood', slot: 'head', weight: 1.5 },
  ],
  caster: [
    { id: 'staff', slot: 'hand', weight: 3 },
    { id: 'hood', slot: 'head', weight: 2 },
  ],
  brute: [
    { id: 'spiked_club', slot: 'hand', weight: 2 },
    { id: 'axe', slot: 'hand', weight: 2 },
    { id: 'pauldrons', slot: 'shoulders', weight: 2.5 },
  ],
  leader: [
    { id: 'plume_helm', slot: 'head', weight: 2 },
    { id: 'circlet', slot: 'head', weight: 2 },
    { id: 'pauldrons', slot: 'shoulders', weight: 1 },
  ],
  guard: [
    { id: 'round_shield', slot: 'offhand', weight: 2 },
    { id: 'helm', slot: 'head', weight: 2 },
  ],
  skirmisher: [{ id: 'hood', slot: 'head', weight: 2 }],
};

/** Creature types whose models can be humanoid rigs. Beasts, giants, dragons, oozes and the like never get gear. */
const WEARERS: ReadonlySet<string> = new Set(['humanoid', 'undead', 'fey', 'fiend', 'celestial']);

/** The gear role of a stat block, or undefined when it wears none (beasts, lurkers, oozes, non-wearers). */
export function gearRoleOf(def: MonsterDef): GearRole | undefined {
  if (!WEARERS.has(def.type)) return undefined;
  const tactic = tacticOf(def);
  switch (tactic) {
    case 'archer':
      // A bow-user (bow, crossbow, sling) carries a quiver; a thrower or a gazer does not.
      return def.actions.some((a) => a.targeting.kind === 'creature' && !a.targeting.melee && /bow|sling/i.test(`${a.id} ${a.name}`)) ? 'archer' : undefined;
    case 'caster':
    case 'controller':
      return 'caster';
    case 'leader':
      return 'leader';
    case 'guard':
      return 'guard';
    case 'skirmisher':
      return 'skirmisher';
    case 'brute':
      // A brute: big melee, strong, not clever.
      return def.abilities.str >= 14 && def.abilities.int <= 10 ? 'brute' : undefined;
    default:
      return undefined;
  }
}

/** What the model already wears or carries, found by mesh-name substrings (the pirate's hide list works the same way). */
export interface RigGear {
  /** The model has its own hat, helmet, hood, crown or crest. */
  head: boolean;
  /** The model has its own shield. */
  shield: boolean;
  /** Names of the meshes that are main-hand weapons: hidden when `hand` gear replaces them. */
  weapons: string[];
}

const HEAD_GEAR = /helmet|hat\b|_hat|hood|crown|crest|horns/i;
const SHIELD = /shield/i;
const WEAPON = /^(1h_|knife|skeleton_(axe|blade|staff)|bow_|m_axe|e_(sword|axe|staff|dagger|halberd|bone))/i;

export function rigGearOf(meshNames: readonly string[]): RigGear {
  return {
    head: meshNames.some((n) => HEAD_GEAR.test(n)),
    shield: meshNames.some((n) => SHIELD.test(n)),
    weapons: meshNames.filter((n) => WEAPON.test(n)),
  };
}

/** Which slots a rig offers: needs all four bones (head, chest, hips, hand) to count as a humanoid rig at all. */
export function slotsFor(bones: { head: boolean; chest: boolean; hips: boolean; handR: boolean; handL: boolean }, rig: RigGear): Set<GearSlot> {
  const out = new Set<GearSlot>();
  if (!(bones.head && bones.chest && bones.hips && bones.handR)) return out;
  if (!rig.head) out.add('head');
  out.add('back');
  out.add('shoulders');
  out.add('hand');
  if (bones.handL && !rig.shield) out.add('offhand');
  return out;
}

/** Draws 1-3 pieces from the role's pool, at most one per slot and only in free slots, seeded by the creature id. */
export function pickGear(role: GearRole, id: string, slots: ReadonlySet<GearSlot>, tuning = GEAR_TUNING): string[] {
  if (!tuning.enabled) return [];
  const r = seededRandom(hashString(`gear:${id}`));
  let want = 1 + (r() < tuning.second ? 1 : 0) + (r() < tuning.third ? 1 : 0);
  const pool = GEAR_POOLS[role].filter((o) => slots.has(o.slot));
  const out: string[] = [];
  const used = new Set<GearSlot>();
  while (want-- > 0) {
    const open = pool.filter((o) => !used.has(o.slot) && !out.includes(o.id));
    const total = open.reduce((s, o) => s + o.weight, 0);
    if (total <= 0) break;
    let x = r() * total;
    const pick = open.find((o) => (x -= o.weight) < 0) ?? open[open.length - 1]!;
    out.push(pick.id);
    used.add(pick.slot);
  }
  return out;
}

const DEFS = new Map<string, MonsterDef>();
export function monsterDef(defId: string): MonsterDef | undefined {
  if (DEFS.size === 0) for (const m of MONSTERS) DEFS.set(m.id, m);
  return DEFS.get(defId) ?? formDef(defId);
}

export const isUnique = (def: MonsterDef, epithet?: string): boolean => def.role === 'boss' || !!epithet;
