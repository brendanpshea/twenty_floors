import type { ActionDef } from '../core/types';
import { getSpell, spellToAction, type Caster } from './spells';

/**
 * Summon spells (Call ... Spirit) and Power Words for MONSTER casters (docs/SUMMON_SPELLS.md). `monsterSpellAction` turns a spell of
 * src/data/spells.ts into an action a stock `MonsterDef` can list in `actions`: no slot, `uses` times a floor, the caster's own numbers.
 * The monster AI (`castPolicy.ts`, called from `ai.ts`) plays them: a summon in the first rounds of a hard fight, a Power Word only on a
 * target under its hit point line. NOT attached to any stock monster yet; see the suggestions in the doc.
 *
 *   actions: [..., monsterSpellAction('call_shadow_spirit', { level: 5, uses: 1 }), monsterSpellAction('power_word_stun', { dc: 19 })]
 *
 * The summoned spirit and the Power Word Stun save use the monster's own caster numbers: a summon's attack bonus and DC come from its
 * mental abilities and proficiency bonus in the engine (`casterProfile`); `dc` here sets Power Word Stun's save only.
 */
export interface MonsterSpellOptions {
  /** Uses a floor (default 1). */
  uses?: number;
  /** Summon spells: the spell level the spirit is built at (default the spell's own). */
  level?: number;
  /** Save DC of Power Word Stun (default 17). */
  dc?: number;
}

/** The action a monster casts for `spellId` (a Call ... Spirit spell or a Power Word), or throws for an unknown id. */
export function monsterSpellAction(spellId: string, opts: MonsterSpellOptions = {}): ActionDef {
  const spell = getSpell(spellId);
  if (!spell) throw new Error(`Unknown spell: ${spellId}`);
  const dc = opts.dc ?? 17;
  const caster: Caster = { ability: 'int', mod: 4, dexMod: 0, pb: 4, level: 15, attack: dc - 8, dc };
  const a = spellToAction(spell, caster, false);
  delete a.slot;
  a.uses = { resource: spell.name, amount: Math.max(1, opts.uses ?? 1) };
  if (opts.level !== undefined) a.effects = (a.effects ?? []).map((e) => (e.startsWith('summon:cast:') ? e.replace(/:\d+$/, `:${opts.level}`) : e));
  a.id = `monster_${spell.id}`;
  return a;
}

/** The spell ids a monster may be given (every Call ... Spirit spell and the Power Words). */
export const MONSTER_CASTABLE_SPELLS: readonly string[] = [
  'call_wild_spirit', 'call_glimmer_spirit', 'call_grave_spirit', 'call_shadow_spirit', 'call_thicket_spirit', 'call_elemental_spirit',
  'call_aberrant_spirit', 'call_clockwork_spirit', 'call_celestial_spirit', 'call_drake_spirit', 'call_cinder_spirit',
  'power_word_stun', 'power_word_kill', 'power_word_heal',
];
