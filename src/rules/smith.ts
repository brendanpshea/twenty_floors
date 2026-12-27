import type { GearSlot, ItemDef, PlayerCharacter, SellEntry, SmithEntry, SmithModel, SmithNote } from '../core/types';
import { computeAc, perksOf } from './character';
import { GEAR_SCHEDULE } from './gearSchedule';
import { getItem } from './items';
import { usesBow } from './arrows';
import { discountedPrice } from './perks';
import { plainGearId, plainGearOf } from './plainGear';

/**
 * The smith: "upgrades should be found, not earned". Gear is not on sale; the smith changes the PLAIN gear the hero already owns
 * (a mundane weapon, armor or shield, or its plain +N version) for gold, once the hero's level opens the step. Gear with magic of its
 * own (runed weapons and armor, Flame Tongue, legendary weapons, Elven Chain, Dwarven Plate...) cannot be changed: it stays as found.
 *
 * Steps (each its own purchase, in order):
 *  - tier: the next armor of its line, keeping the +N: heavy chain mail, splint, plate; medium scale mail, breastplate, half plate;
 *    light leather, studded leather. The price is the difference of the SRD list prices of the two armors (a hero who finds plate +1
 *    pays nothing to "tier" it: it is at the top).
 *  - bonus: +1, +2, +3 on a weapon, armor or shield.
 * A hero with a way with people (perks.ts `tradeLevels`) gets each step a level or two early.
 * The level gates are the gear schedule's (GEAR_SCHEDULE: the balance fit's design), so a hero who spends everything is where the
 * schedule says, or a step behind. The shield's +3 is beyond the schedule (it stops at +2): it opens at SHIELD_PLUS3_LEVEL.
 */
export const SMITH = {
  /** The armor lines, weakest first, and the level that opens each step (index 0 is the line's start, always open). */
  lines: {
    heavy: { ids: GEAR_SCHEDULE.heavy.base, from: GEAR_SCHEDULE.heavy.from },
    medium: { ids: GEAR_SCHEDULE.medium.base, from: GEAR_SCHEDULE.medium.from },
    light: { ids: ['leather', 'studded_leather'], from: [1, 3] },
  } as Record<string, { ids: readonly string[]; from: readonly number[] }>,
  /** The level that opens +1, +2, +3 on each kind of gear (the schedule's, and the shield's +3 beyond it). */
  bonusFrom: {
    weapon: GEAR_SCHEDULE.weaponBonus.map(([from]) => from),
    armor: GEAR_SCHEDULE.armorBonus.map(([from]) => from),
    shield: [...GEAR_SCHEDULE.shieldBonus.map(([from]) => from), 18],
  } as Record<'weapon' | 'armor' | 'shield', number[]>,
  /**
   * Gold for each +N step (from nothing to +1, +1 to +2, +2 to +3). SRD rarity price bands (uncommon 101-500, rare 501-5000, very
   * rare 5001-50000; a +1 weapon or shield is uncommon, +2 rare, +3 very rare; +1 armor is rare, +2 very rare, +3 legendary), scaled
   * to this game's gold (the arithmetic is in src/balance/smithEconomy.ts).
   */
  price: {
    weapon: [1100, 2900, 6200],
    armor: [1900, 3800, 7000],
    shield: [900, 2200, 5000],
  } as Record<'weapon' | 'armor' | 'shield', number[]>,
  /** Gold per list gold of an item it buys: half its value. */
  sellShare: 0.5,
};

type Family = 'weapon' | 'armor' | 'shield';

const round2 = (n: number): number => Math.round(n * 100) / 100;
const SLOTS: GearSlot[] = ['armor', 'mainHand', 'offHand', 'ranged'];

/** The armor line a mundane armor belongs to, with its place in it. */
function lineOf(baseId: string): { line: { ids: readonly string[]; from: readonly number[] }; index: number } | undefined {
  for (const line of Object.values(SMITH.lines)) {
    const index = line.ids.indexOf(baseId);
    if (index >= 0) return { line, index };
  }
  return undefined;
}

interface Step {
  step: 'tier' | 'bonus';
  to: ItemDef;
  list: number;
  needLevel: number;
}

/** The next step of each kind for an item, or none when it is not plain gear (or at the top). */
function nextSteps(item: ItemDef): Step[] {
  const plain = plainGearOf(item);
  if (!plain) return [];
  const family = plain.base.kind as Family;
  const out: Step[] = [];
  if (family === 'armor') {
    const at = lineOf(plain.base.id);
    const nextBase = at ? getItem(at.line.ids[at.index + 1] ?? '') : undefined;
    const toId = nextBase ? plainGearId(nextBase, plain.bonus) : undefined;
    const to = toId ? getItem(toId) : undefined;
    if (at && nextBase && to) out.push({ step: 'tier', to, list: round2(Math.max(0, nextBase.cost - plain.base.cost)), needLevel: at.line.from[at.index + 1] ?? 1 });
  }
  const toId = plainGearId(plain.base, plain.bonus + 1);
  const to = toId ? getItem(toId) : undefined;
  const price = SMITH.price[family][plain.bonus];
  const from = SMITH.bonusFrom[family][plain.bonus];
  if (to && price !== undefined && from !== undefined) out.push({ step: 'bonus', to, list: price, needLevel: from });
  return out;
}

/** The items in the hero's hands and on the body, then the spares in the pack: one per piece of gear. */
function pieces(pc: PlayerCharacter): { id: string; slot?: GearSlot }[] {
  const out: { id: string; slot?: GearSlot }[] = [];
  const used = new Map<string, number>();
  for (const slot of SLOTS) {
    const id = pc.equipped[slot];
    if (!id) continue;
    out.push({ id, slot });
    used.set(id, (used.get(id) ?? 0) + 1);
  }
  for (const s of pc.inventory) {
    const def = getItem(s.itemId);
    if (!def || (def.kind !== 'weapon' && def.kind !== 'armor' && def.kind !== 'shield')) continue;
    for (let i = used.get(s.itemId) ?? 0; i < s.quantity; i++) out.push({ id: s.itemId });
  }
  return out;
}

function acWith(pc: PlayerCharacter, slot: GearSlot, id: string): number {
  return computeAc({ ...pc, equipped: { ...pc.equipped, [slot]: id } });
}

/** What a step does, in a few plain words. */
function changeText(pc: PlayerCharacter, from: ItemDef, step: Step, slot?: GearSlot): string {
  const where = slot ? '' : ' if worn';
  if (from.kind === 'weapon') return `+${from.magicBonus ?? 0} → +${step.to.magicBonus ?? 0} to attack and damage`;
  const place: GearSlot = from.kind === 'armor' ? 'armor' : 'offHand';
  const base = slot ? pc : { ...pc, equipped: { ...pc.equipped, [place]: from.id } };
  const now = computeAc(base);
  const then = acWith(base, place, step.to.id);
  return `AC ${now} → ${then}${where}`;
}

/** Everything the smith can say about the hero's gear: the upgrades, the gear it cannot change, and what it buys. */
export function smithModel(pc: PlayerCharacter): SmithModel {
  const { discount: haggle, early } = perksOf(pc).haggle;
  const entries: SmithEntry[] = [];
  const notes: SmithNote[] = [];
  const noted = new Set<string>();
  for (const { id, slot } of pieces(pc)) {
    const item = getItem(id);
    if (!item) continue;
    const plain = plainGearOf(item);
    if (!plain) {
      if (!noted.has(id)) {
        noted.add(id);
        notes.push({ itemId: id, name: item.name, ...(slot ? { slot } : {}), reason: 'Magic item: cannot be changed' });
      }
      continue;
    }
    const steps = nextSteps(item);
    if (steps.length === 0) {
      if (!noted.has(id)) {
        noted.add(id);
        notes.push({ itemId: id, name: item.name, ...(slot ? { slot } : {}), reason: 'Fully upgraded' });
      }
      continue;
    }
    for (const st0 of steps) {
      const st = { ...st0, needLevel: Math.max(1, st0.needLevel - early) };
      const price = discountedPrice(st.list, haggle);
      const e: SmithEntry = {
        key: `${slot ?? 'pack'}:${id}:${st.step}`,
        itemId: id,
        name: item.name,
        step: st.step,
        to: st.to.id,
        toName: st.to.name,
        ...(slot ? { slot } : {}),
        price,
        needLevel: st.needLevel,
        ok: pc.level >= st.needLevel && pc.gold >= price,
        change: changeText(pc, item, st, slot),
      };
      if (price !== st.list) e.listPrice = st.list;
      if (pc.level < st.needLevel) e.reason = `Needs level ${st.needLevel}`;
      else if (pc.gold < price) e.reason = 'Not enough gold';
      // A pack spare listed twice (two copies) is one entry: the same upgrade.
      if (!slot && entries.some((x) => x.key === e.key)) continue;
      entries.push(e);
    }
  }
  return { level: pc.level, entries, notes, sell: sellEntries(pc) };
}

/** Swap one copy of an item for another in the pack, and in its slot when `slot` is given. */
function swapItem(pc: PlayerCharacter, fromId: string, toId: string, slot?: GearSlot): PlayerCharacter {
  const next: PlayerCharacter = { ...pc, equipped: { ...pc.equipped }, inventory: pc.inventory.map((s) => ({ ...s })) };
  const from = next.inventory.find((s) => s.itemId === fromId);
  if (!from || from.quantity < 1) throw new Error(`You do not own ${getItem(fromId)?.name ?? fromId}`);
  from.quantity -= 1;
  next.inventory = next.inventory.filter((s) => s.quantity > 0);
  const to = next.inventory.find((s) => s.itemId === toId);
  if (to) to.quantity += 1;
  else next.inventory.push({ itemId: toId, quantity: 1 });
  if (slot) next.equipped[slot] = toId;
  return next;
}

/**
 * Do one upgrade: the copy worn or wielded in `slot` (or a spare in the pack), for gold, if the level opens it. The item keeps its
 * place (slot) in the save; the hero keeps everything else. Throws with the reason when it cannot be done.
 */
export function smithUpgrade(pc: PlayerCharacter, itemId: string, step: 'tier' | 'bonus', slot?: GearSlot): PlayerCharacter {
  const model = smithModel(pc);
  const e = model.entries.find((x) => x.itemId === itemId && x.step === step && x.slot === slot);
  if (!e) {
    const item = getItem(itemId);
    if (item && !plainGearOf(item)) throw new Error(`${item.name}: magic item, cannot be changed`);
    throw new Error('The smith has nothing more to do for that');
  }
  if (!e.ok) throw new Error(`${e.name}: ${e.reason}`);
  const next = swapItem(pc, itemId, e.to, slot);
  next.gold = round2(pc.gold - e.price);
  return next;
}

/** What the smith pays for an item: half its list value, rounded down (nothing for something worth less than 2 gold). */
export function sellPrice(item: ItemDef): number {
  return Math.floor(item.cost * SMITH.sellShare);
}

const sellable = (i: ItemDef): boolean => (i.kind === 'weapon' || i.kind === 'armor' || i.kind === 'shield' || i.kind === 'wondrous') && !i.slayingArrow && !i.tome && sellPrice(i) >= 1;

/** How many copies of an item are in use (worn, wielded, or a worn magic item). */
function inUse(pc: PlayerCharacter, itemId: string): number {
  return Object.values(pc.equipped).filter((id) => id === itemId).length + Object.values(pc.worn ?? {}).filter((id) => id === itemId).length;
}

/** The items the hero can sell: gear and magic items, with how many are spare. Potions, tomes and arrows are not bought. */
export function sellEntries(pc: PlayerCharacter): SellEntry[] {
  const out: SellEntry[] = [];
  for (const s of pc.inventory) {
    const item = getItem(s.itemId);
    if (!item || !sellable(item) || s.quantity < 1) continue;
    const spare = Math.max(0, s.quantity - inUse(pc, s.itemId));
    out.push({ itemId: s.itemId, name: item.name, price: sellPrice(item), count: s.quantity, spare, inUse: spare === 0 });
  }
  // Spares first (the point of selling), then what is in use.
  return out.sort((a, b) => Number(a.inUse) - Number(b.inUse) || b.price - a.price || a.name.localeCompare(b.name));
}

/**
 * Sell one copy to the smith. A spare copy goes without asking; the last copy of something in use (worn, wielded, attuned) goes only
 * with `confirm`, and is taken off the hero (and its attunement ended) first.
 */
export function sellItem(pc: PlayerCharacter, itemId: string, confirm = false): PlayerCharacter {
  const item = getItem(itemId);
  const stack = pc.inventory.find((s) => s.itemId === itemId && s.quantity > 0);
  if (!item || !stack || !sellable(item)) throw new Error('The smith does not buy that');
  const spare = stack.quantity - inUse(pc, itemId);
  if (spare < 1 && !confirm) throw new Error(`${item.name} is in use: confirm to sell it`);
  const next: PlayerCharacter = { ...pc, equipped: { ...pc.equipped }, inventory: pc.inventory.map((s) => ({ ...s })), gold: round2(pc.gold + sellPrice(item)) };
  const have = next.inventory.find((s) => s.itemId === itemId) as { quantity: number };
  have.quantity -= 1;
  next.inventory = next.inventory.filter((s) => s.quantity > 0);
  if (spare < 1) {
    // The copy sold was one in use: take it off (one copy only, when two are in use).
    const slot = SLOTS.find((k) => next.equipped[k] === itemId);
    if (slot) delete next.equipped[slot];
    else if (next.worn) {
      const key = Object.keys(next.worn).find((k) => next.worn?.[k as keyof typeof next.worn] === itemId);
      if (key) next.worn = Object.fromEntries(Object.entries(next.worn).filter(([k]) => k !== key));
    }
    if (next.inventory.every((s) => s.itemId !== itemId)) next.attuned = (next.attuned ?? []).filter((id) => id !== itemId);
  }
  return next;
}

/**
 * The bot's smithing (the headless hub and the balance harness's FIT_SMITH hero): with `keep` gold set aside, do the best affordable
 * upgrade to what is worn or wielded, armor first (its tier before its +N), then weapons, then the shield, again while gold lasts.
 * Returns the hero and the ids bought.
 */
export function smithAutoBuy(pc: PlayerCharacter, keep = 0): { pc: PlayerCharacter; bought: string[] } {
  // Armor, then the weapon the hero fights with (a bow for an archer), then its other weapons, then the shield.
  const mainSlot = usesBow(pc) ? 'ranged' : 'mainHand';
  // A Cleric leans on its spells: the shield before the mace. The Fiend Warlock does not fight with a weapon at all.
  const cls = pc.build.classId;
  const unarmed = cls === 'warlock' && pc.build.choices['subclass'] !== 'bound_blade';
  const isWeapon = (e: SmithEntry): boolean => getItem(e.itemId)?.kind === 'weapon';
  const rank = (e: SmithEntry): number => (e.slot === 'armor' ? 0 : getItem(e.itemId)?.kind === 'shield' ? (cls === 'cleric' ? 1 : 4) : e.slot === mainSlot ? 2 : 3);
  let cur = pc;
  const bought: string[] = [];
  for (let guard = 0; guard < 40; guard++) {
    const pick = smithModel(cur)
      .entries.filter((e) => e.ok && e.slot !== undefined && !(unarmed && isWeapon(e)) && e.price <= cur.gold - keep)
      .sort((a, b) => rank(a) - rank(b) || (a.step === b.step ? 0 : a.step === 'tier' ? -1 : 1) || a.price - b.price)[0];
    if (!pick) break;
    cur = smithUpgrade(cur, pick.itemId, pick.step, pick.slot);
    bought.push(pick.to);
  }
  return { pc: cur, bought };
}
