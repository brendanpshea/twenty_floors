import type { ActionDef, EffectElement } from '../core/types';
import { getSpell, spellToAction, upcastAction } from './spells';

/**
 * Runed weapons, the pure part: the spell a rune casts as an ActionDef with the WEAPON's save DC and spell attack bonus (not the
 * hero's), and what the burst looks like. The combat engine plays it (combat.ts runeTrigger).
 */

/** The 'rune:' effect a runed weapon's attack carries: spell id, cast level, DC, attack bonus and the charge pool ('-' for a cantrip). */
export interface RuneFx {
  spellId: string;
  level: number;
  dc: number;
  attack: number;
  pool: string;
  charges: number;
}

export function parseRuneFx(effects: readonly string[] | undefined): RuneFx | undefined {
  const e = effects?.find((x) => x.startsWith('rune:'));
  if (!e) return undefined;
  const [, spellId, level, dc, attack, pool, charges] = e.split(':');
  if (!spellId || !pool) return undefined;
  return { spellId, level: Number(level), dc: Number(dc), attack: Number(attack), pool, charges: Number(charges) };
}

/**
 * The cast: no slot or use, no concentration (HOUSE RULE: a rune never takes the hero's concentration), cantrips at their base dice
 * (HOUSE RULE: no scaling with the hero's level), a spell cast above its own level scales as the spell does. `melee`: the weapon hit was
 * a melee one, so the spell is delivered by touch (no penalty for a foe next to the hero); a bow's rune is a ranged spell.
 */
export function runeAction(rune: Pick<RuneFx, 'spellId' | 'level' | 'dc' | 'attack'>, melee: boolean): ActionDef | undefined {
  const spell = getSpell(rune.spellId);
  if (!spell) return undefined;
  const caster = { ability: 'int' as const, mod: 0, dexMod: 0, pb: 0, level: 1, attack: rune.attack, dc: rune.dc };
  let a = spellToAction(spell, caster);
  delete a.uses;
  delete a.slot;
  a.effects = (a.effects ?? []).filter((e) => !e.startsWith('concentration:'));
  if (a.applies && spell.applies?.saveEnds && a.save) a.applies = { ...a.applies, saveEnds: { ability: spell.applies.saveEnds, dc: rune.dc } };
  if (rune.level > spell.level && spell.level >= 1) a = upcastAction(a, rune.level - spell.level);
  a.cost = 'free';
  // An area spell stays an area spell, centred on the creature hit (combat.ts runeTrigger); an ordinary area spell, it hits everyone in it (combat.ts holds the shot when an ally would be caught).
  if (a.targeting.kind === 'point') {
    a.effects = [...(a.effects ?? []), 'runeArea'];
    return a;
  }
  a.targeting = melee ? { kind: 'creature', melee: true, range: 99 } : { kind: 'creature', melee: false, range: 99 };
  return a;
}

const ELEMENTS: readonly string[] = ['fire', 'cold', 'lightning', 'force', 'acid', 'radiant', 'necrotic', 'poison', 'thunder', 'psychic'];

/** The tint of the burst: the spell's damage type, else a word for what it does. */
export function runeElement(spellId: string): EffectElement {
  const spell = getSpell(spellId);
  if (spellId === 'hold_person' || spellId === 'hold_monster' || spellId === 'command' || spellId === 'confusion') return 'psychic';
  if (spellId === 'bestow_curse') return 'necrotic';
  const t = spell?.damage?.[0]?.type;
  return t && ELEMENTS.includes(t) ? (t as EffectElement) : 'arcane';
}
