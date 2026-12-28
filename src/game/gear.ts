import { blessingRows } from '../rules/blessings';
import { headgearOf } from './heroGear';
import type { CompanionState, GearIntent, GearModel, ItemDef, PlayerCharacter } from '../core/types';
import {
  abilityLabel,
  attuneItem,
  canEquip,
  computeAc,
  featSummaries,
  equipCollar,
  equipItem,
  getCreationOptions,
  getItem,
  hubAttunement,
  hubItemNotes,
  hubQuickSlots,
  removeCollar,
  readTome,
  removeWorn,
  tomesRead,
  setQuickSlot,
  unattuneItem,
} from '../rules';

/** The gear intents the hero's pack can take outside a fight (drinking is the dungeon's own). */
export type PackIntent = Exclude<GearIntent, { type: 'drink' }>;

export interface GearResult {
  pc: PlayerCharacter;
  companion: CompanionState | undefined;
  /** What to tell the player: what an equip put away, or why it was refused. */
  notice?: string;
  /** True when the change was refused (nothing changed). */
  refused?: boolean;
}

const classNames = new Map(getCreationOptions().classes.map((c) => [c.id, c.name]));
const speciesNames = new Map(getCreationOptions().species.map((s) => [s.id, s.name]));

/** Definitions for everything the hero owns, wears or the companion wears. */
export function itemDefs(pc: PlayerCharacter, companion?: CompanionState): Record<string, ItemDef> {
  const ids = new Set<string>(pc.inventory.map((s) => s.itemId));
  for (const id of Object.values(pc.equipped)) if (id) ids.add(id);
  if (companion?.collar) ids.add(companion.collar);
  const items: Record<string, ItemDef> = {};
  for (const id of ids) {
    const item = getItem(id);
    if (item) items[id] = item;
  }
  return items;
}

/** Whether the hero's headgear is drawn, for the switch on the gear screen; nothing when they are drawn bareheaded anyway. */
export function helmModel(pc: PlayerCharacter): Pick<GearModel, 'helm'> {
  const kind = headgearOf(pc);
  return kind ? { helm: { kind, shown: pc.build.hideHelm !== true } } : {};
}

/** The pack screen's model, for the hub and for the dungeon. */
export function gearModel(pc: PlayerCharacter, companion?: CompanionState, opts: { resting?: boolean } = {}): GearModel {
  return {
    character: pc,
    items: itemDefs(pc, companion),
    characterSummary: {
      name: pc.build.name,
      className: classNames.get(pc.build.classId) ?? pc.build.classId,
      speciesName: speciesNames.get(pc.build.speciesId) ?? pc.build.speciesId,
      ac: computeAc(pc),
      feats: featSummaries(pc.build),
      blessings: blessingRows(pc),
    },
    tomes: tomesRead(pc),
    ...helmModel(pc),
    itemNotes: hubItemNotes(pc, opts),
    attuneNow: opts.resting === true,
    attunement: hubAttunement(pc),
    quickSlots: hubQuickSlots(pc),
  };
}

/**
 * One change to the hero's gear (or the companion's collar), the same in the hub and in the dungeon. Throws when the
 * rules refuse (not owned, attunement full, no companion...); an equip the rules allow with a remark returns it as the notice.
 */
export function applyGearIntent(pc: PlayerCharacter, companion: CompanionState | undefined, intent: PackIntent, ctx: { resting?: boolean } = {}): GearResult {
  switch (intent.type) {
    case 'equip': {
      const check = canEquip(pc, intent.itemId, ctx);
      if (!check.ok) return { pc, companion, refused: true, notice: check.reason ?? 'Cannot equip that' };
      const next = equipItem(pc, intent.itemId, ctx);
      const notice = check.reason ?? (check.unequips ? `${getItem(check.unequips)?.name ?? check.unequips} is put away.` : undefined);
      return notice ? { pc: next, companion, notice } : { pc: next, companion };
    }
    case 'unequip':
      return { pc: removeWorn(pc, intent.itemId), companion };
    case 'attune':
      return { pc: attuneItem(pc, intent.itemId, ctx), companion };
    case 'unattune':
      return { pc: unattuneItem(pc, intent.itemId, ctx), companion };
    case 'read': {
      const done = readTome(pc, intent.itemId);
      return { pc: done.pc, companion, notice: `${pc.build.name} reads the ${getItem(intent.itemId)?.name ?? 'book'}: +2 ${abilityLabel(done.ability)}.` };
    }
    case 'showHelm': {
      const { hideHelm: _, ...build } = pc.build;
      return { pc: { ...pc, build: intent.show ? build : { ...build, hideHelm: true } }, companion };
    }
    case 'setQuickSlot':
      return { pc: setQuickSlot(pc, intent.slot, intent.itemId), companion };
    case 'equipCollar': {
      if (!companion) throw new Error('You have no companion to wear a collar');
      const done = equipCollar(pc, companion, intent.itemId);
      return { pc: done.pc, companion: done.companion };
    }
    case 'removeCollar': {
      if (!companion?.collar) return { pc, companion };
      const done = removeCollar(pc, companion);
      return { pc: done.pc, companion: done.companion };
    }
  }
}
