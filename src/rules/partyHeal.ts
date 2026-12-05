import type { Rng } from '../core/rng';
import type { CompanionDef, CompanionState, PlayerCharacter } from '../core/types';
import { finalAbilities } from './character';
import { classFor, preparedAt } from './classes';
import { bondHeroLevel, companionDisplayName, companionLevel, companionMaxHp, isDispersed, recallBlock, recallCompanion, recallFeature } from './companion';
import { rollDice, withModifier } from './dice';
import { casterFor } from './spells';
import { lowestSlot, slotsLeft, spendSlot } from './slots';
import { clone } from './util';

/**
 * Healing between fights for a hero with prepared spells and a companion: Cure Wounds (hero or companion), Prayer of Healing (both)
 * and the Paladin's Lay on Hands (hero or companion). Pure: the explore HUD, the autoplay and the balance harness all use it, so a
 * bot heals the way a player can. A spell costs the lowest spell slot that fits; when only a higher slot is left it scales
 * (Cure Wounds +2d8 and Prayer of Healing +1d8 per level above the spell's own).
 *
 * Prayer of Healing: SRD 5.2.1 numbers (2d8, no modifier, up to five creatures: the hero and the companion here). The SRD also
 * gives each creature a Short Rest and forbids a second Prayer on it before a long rest; neither is modelled (the slot is the limit).
 */

export type HealSpellId = 'cure_wounds' | 'prayer_of_healing' | 'lay_on_hands';
export type HealTarget = 'hero' | 'companion' | 'both';

export interface PartyCompanion {
  /** The companion's saved state with its current hit points. */
  state: CompanionState;
  def: CompanionDef;
}

export interface HealOption {
  /** `heal:<spell>:<target>`, the explore action id (after the cast prefix). */
  id: string;
  spellId: HealSpellId;
  target: HealTarget;
  name: string;
  description: string;
  /** Short cost for the button: "level 1 slot", "12 points left". */
  cost: string;
  enabled: boolean;
  reason?: string;
  /** Slot level it would spend, for slot spells. */
  slotLevel?: number;
}

export const HEAL_PREFIX = 'heal:';
export const healId = (spellId: HealSpellId, target: HealTarget): string => `${HEAL_PREFIX}${spellId}:${target}`;

export function parseHealId(id: string): { spellId: HealSpellId; target: HealTarget } | null {
  if (!id.startsWith(HEAL_PREFIX)) return null;
  const [spell, target] = id.slice(HEAL_PREFIX.length).split(':');
  if (spell !== 'cure_wounds' && spell !== 'prayer_of_healing' && spell !== 'lay_on_hands') return null;
  if (target !== 'hero' && target !== 'companion' && target !== 'both') return null;
  return { spellId: spell, target };
}

const SPELL_LEVEL: Record<'cure_wounds' | 'prayer_of_healing', number> = { cure_wounds: 1, prayer_of_healing: 2 };

const present = (c: PartyCompanion | undefined): c is PartyCompanion => !!c && !isDispersed(c.state);
const companionMax = (pc: PlayerCharacter, c: PartyCompanion): number => companionMaxHp(c.def, companionLevel(bondHeroLevel(pc)));

/** Prepared spells of the hero's class at its level (what the class always has ready). */
function preparedIds(pc: PlayerCharacter): Set<string> {
  const cls = classFor(pc.build);
  return new Set(cls ? preparedAt(cls, pc.level).map((p) => p.spellId) : []);
}

/** Spell slots and Lay on Hands are what the hero can spend; the options say what they would do now. */
export function healOptions(pc: PlayerCharacter, companion?: PartyCompanion): HealOption[] {
  const prepared = preparedIds(pc);
  const comp = present(companion) ? companion : undefined;
  const heroHurt = pc.hp < pc.maxHp;
  const compHurt = !!comp && comp.state.hp < companionMax(pc, comp);
  const out: HealOption[] = [];
  const name = comp ? companionDisplayName(comp.def, comp.state) : 'companion';
  const add = (o: Omit<HealOption, 'id'>): void => {
    out.push({ ...o, id: healId(o.spellId, o.target) });
  };
  const slotOption = (spellId: 'cure_wounds' | 'prayer_of_healing', target: HealTarget, label: string, description: string, hurt: boolean): void => {
    const level = lowestSlot(pc.resources, SPELL_LEVEL[spellId]);
    add({
      spellId,
      target,
      name: label,
      description,
      cost: level === null ? 'no slot left' : `level ${level} slot`,
      enabled: level !== null && hurt,
      ...(level === null ? { reason: 'No spell slots left' } : !hurt ? { reason: 'Nobody needs healing' } : {}),
      ...(level !== null ? { slotLevel: level } : {}),
    });
  };
  if (prepared.has('cure_wounds')) {
    slotOption('cure_wounds', 'hero', 'Cure Wounds', 'Touch: heal yourself 2d8 plus your casting modifier. Uses a spell slot; each level above 1 adds 2d8.', heroHurt);
    if (comp) slotOption('cure_wounds', 'companion', `Cure Wounds (${name})`, `Touch: heal ${name} 2d8 plus your casting modifier. Uses a spell slot.`, compHurt);
  }
  if (prepared.has('prayer_of_healing')) {
    slotOption('prayer_of_healing', 'both', 'Prayer of Healing', `Heal you${comp ? ` and ${name}` : ''} 2d8 each. Between fights only. Uses a spell slot of level 2 or more.`, heroHurt || compHurt);
  }
  const pool = pc.resources['layOnHands'];
  if (pool) {
    const left = pool.current;
    const mk = (target: 'hero' | 'companion', label: string, hurt: boolean): void =>
      add({
        spellId: 'lay_on_hands',
        target,
        name: label,
        description: `Heal from the Lay on Hands pool, up to what is missing (${left} points left).`,
        cost: `${left} points left`,
        enabled: left > 0 && hurt,
        ...(left <= 0 ? { reason: 'The pool is empty' } : !hurt ? { reason: 'Nobody needs healing' } : {}),
      });
    mk('hero', 'Lay on Hands', heroHurt);
    if (comp) mk('companion', `Lay on Hands (${name})`, compHurt);
  }
  return out;
}

export interface HealResult {
  pc: PlayerCharacter;
  companion?: CompanionState;
  heroHealed: number;
  companionHealed: number;
  log: string;
}

/** Cast one of the healing options. Does not mutate its inputs. */
export function castHeal(pc: PlayerCharacter, companion: PartyCompanion | undefined, id: string, rng: Rng, limits: { layOnHands?: number } = {}): HealResult | { error: string } {
  const parsed = parseHealId(id);
  if (!parsed) return { error: 'Unknown healing' };
  const option = healOptions(pc, companion).find((o) => o.id === id);
  if (!option) return { error: parsed.target === 'companion' ? 'No companion to heal' : 'You do not have that spell' };
  if (!option.enabled) return { error: option.reason ?? 'Not now' };
  const next = clone(pc);
  const comp = present(companion) ? companion : undefined;
  const compState = comp ? clone(comp.state) : undefined;
  const who = next.build.name;
  const cname = comp ? companionDisplayName(comp.def, comp.state) : 'companion';
  const healHero = (n: number): number => {
    const gain = Math.min(n, next.maxHp - next.hp);
    next.hp += gain;
    return gain;
  };
  const healComp = (n: number): number => {
    if (!comp || !compState) return 0;
    const gain = Math.min(n, companionMax(next, comp) - compState.hp);
    compState.hp += gain;
    return gain;
  };
  let heroHealed = 0;
  let companionHealed = 0;
  let log: string;
  if (parsed.spellId === 'lay_on_hands') {
    const pool = next.resources['layOnHands'];
    const missing = parsed.target === 'hero' ? next.maxHp - next.hp : comp && compState ? companionMax(next, comp) - compState.hp : 0;
    const amount = Math.min(pool?.current ?? 0, missing, limits.layOnHands ?? Infinity);
    if (pool) pool.current -= amount;
    if (parsed.target === 'hero') heroHealed = healHero(amount);
    else companionHealed = healComp(amount);
    log = `${who} lays on hands: ${parsed.target === 'hero' ? who : cname} regains ${amount} hit points.`;
  } else {
    const baseLevel = SPELL_LEVEL[parsed.spellId];
    const level = option.slotLevel as number;
    spendSlot(next.resources, level);
    const extra = level - baseLevel;
    if (parsed.spellId === 'cure_wounds') {
      const cls = classFor(next.build);
      const mod = cls?.castingAbility ? casterFor(cls.castingAbility, finalAbilities(next.build), next.level).mod : 0;
      const dice = withModifier(`${2 + 2 * extra}d8`, mod);
      const amount = rollDice(rng, dice).total;
      if (parsed.target === 'hero') heroHealed = healHero(amount);
      else companionHealed = healComp(amount);
      log = `${who} casts Cure Wounds: ${parsed.target === 'hero' ? who : cname} regains ${amount} hit points.`;
    } else {
      const dice = `${2 + extra}d8`;
      heroHealed = healHero(rollDice(rng, dice).total);
      companionHealed = healComp(rollDice(rng, dice).total);
      log = `${who} casts Prayer of Healing: ${who} regains ${heroHealed}${comp ? ` and ${cname} ${companionHealed}` : ''} hit points.`;
    }
  }
  const res: HealResult = { pc: next, heroHealed, companionHealed, log };
  if (compState) res.companion = compState;
  return res;
}

/**
 * Spell slots the hero keeps for fights when healing between fights: the Paladin one for Divine Smite (two from level 9), the
 * Ranger one for Hunter's Mark unless free casts of it are left, nobody else any. `restAhead`: a long rest is coming (it refreshes
 * every slot), so nothing needs keeping.
 */
export function slotReserve(pc: PlayerCharacter, restAhead = false): number {
  if (restAhead) return 0;
  if (pc.build.classId === 'paladin') return pc.level >= 9 ? 2 : 1;
  if (pc.build.classId === 'cleric') return pc.level >= 5 ? 2 : 1; // HOUSE RULE bot: keeps slots for Guiding Bolt / Spiritual Weapon
  // The Warlock keeps one Pact slot for the Hex (from level 2, when there are two; all come back on a short rest).
  // The Bound Blade (HOUSE RULE patron) keeps a second one for Eldritch Smite from level 5.
  if (pc.build.classId === 'warlock') return pc.build.choices['subclass'] === 'bound_blade' && pc.level >= 5 ? 2 : pc.level >= 2 ? 1 : 0;
  if (pc.build.classId === 'ranger') return (pc.resources['favoredEnemy']?.current ?? 0) > 0 ? 0 : 1;
  return 0;
}

const HERO_BELOW = 0.6;
const COMPANION_BELOW = 0.5;
const HERO_UNTIL = 0.85;
const COMPANION_UNTIL = 0.8;

/**
 * The between-fights healing of a sensible player (the balance harness and the autoplay use it): the hero first when below 60%
 * of its hit points, the companion when below 50%, each topped up to about 85% and 80%. Lay on Hands goes first (it refills on a
 * long rest, and a quarter of the pool is kept for fights), then Prayer of Healing when both are hurt, then Cure Wounds, always
 * leaving `slotReserve` slots. Nothing is kept while a long rest is `restAhead`.
 */
export function topUpParty(
  pc: PlayerCharacter,
  companion: PartyCompanion | undefined,
  rng: Rng,
  restAhead = false,
): { pc: PlayerCharacter; companion?: CompanionState; casts: number } {
  let cur = pc;
  let comp = companion;
  let heroGoing = false;
  let compGoing = false;
  let casts = 0;
  const reserve = slotReserve(pc, restAhead);
  for (let guard = 0; guard < 12; guard++) {
    const heroFrac = cur.hp / cur.maxHp;
    const compMax = comp && present(comp) ? companionMax(cur, comp) : 0;
    const compFrac = comp && present(comp) ? comp.state.hp / compMax : 1;
    heroGoing = heroGoing ? heroFrac < HERO_UNTIL : heroFrac < HERO_BELOW;
    compGoing = compGoing ? compFrac < COMPANION_UNTIL : compFrac < COMPANION_BELOW;
    if (!heroGoing && !compGoing) break;
    const options = healOptions(cur, comp).filter((o) => o.enabled);
    const poolMax = cur.resources['layOnHands']?.max ?? 0;
    const poolLeft = cur.resources['layOnHands']?.current ?? 0;
    const poolSpare = restAhead ? poolLeft : poolLeft - Math.ceil(poolMax * 0.25);
    const spareSlots = (o: HealOption): boolean => o.slotLevel !== undefined && slotCount(cur) - 1 >= reserve;
    const pick = (spell: HealSpellId, target: HealTarget): HealOption | undefined => options.find((o) => o.spellId === spell && o.target === target);
    let choice: HealOption | undefined;
    const target: HealTarget = heroGoing ? 'hero' : 'companion';
    if (poolSpare > 0) choice = pick('lay_on_hands', target);
    if (!choice && heroGoing && compGoing) {
      const prayer = pick('prayer_of_healing', 'both');
      if (prayer && spareSlots(prayer)) choice = prayer;
    }
    if (!choice) {
      const cure = pick('cure_wounds', target);
      if (cure && spareSlots(cure)) choice = cure;
    }
    if (!choice && heroGoing !== compGoing) {
      const prayer = pick('prayer_of_healing', 'both');
      if (prayer && spareSlots(prayer)) choice = prayer;
    }
    if (!choice) break;
    const r = castHeal(cur, comp, choice.id, rng, { layOnHands: poolSpare });
    if ('error' in r) break;
    casts++;
    cur = r.pc;
    if (comp && r.companion) comp = { state: r.companion, def: comp.def };
  }
  const out: { pc: PlayerCharacter; companion?: CompanionState; casts: number } = { pc: cur, casts };
  if (comp) out.companion = comp.state;
  return out;
}

function slotCount(pc: PlayerCharacter): number {
  return slotsLeft(pc.resources);
}

/**
 * The scripted hero calls a dispersed companion back between fights, as the Recall button does (`recallCompanion`: full hit points,
 * spent companion uses stay spent). A free use goes first; a spell slot only while at least one other slot remains. Null when nothing happens.
 */
export function recallBetweenFights(pc: PlayerCharacter, state: CompanionState, def: CompanionDef): { pc: PlayerCharacter; state: CompanionState } | null {
  if (!isDispersed(state) || recallBlock(pc) !== null) return null;
  const f = recallFeature(pc) as { slotLevel?: number; usesPool?: string };
  const pool = f.usesPool ? pc.resources[f.usesPool] : undefined;
  const free = !!pool && pool.current > 0;
  if (!free && slotsLeft(pc.resources) < 2) return null;
  const r = recallCompanion(pc, state, def, bondHeroLevel(pc));
  return 'error' in r ? null : { pc: r.pc, state: r.state };
}
