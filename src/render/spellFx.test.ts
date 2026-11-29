import { describe, expect, it } from 'vitest';
import { RUNE_ARMOR_SPELLS } from '../data/runedArmor';
import { RUNE_SPELLS } from '../data/runedWeapons';
import { CONDITION_STATUS, SPELL_FX, STATUS_IDS, spellFxOf } from './spellFx';

describe('spell effect table', () => {
  it('has an effect for every runed weapon spell', () => {
    for (const r of RUNE_SPELLS) expect(spellFxOf(r.spellId), r.spellId).toBeDefined();
  });

  it('has an effect for every runed armor buff', () => {
    for (const r of RUNE_ARMOR_SPELLS) expect(spellFxOf(r.buff), r.buff).toBeDefined();
  });

  it('has the reactions of the armor', () => {
    expect(spellFxOf('death_ward_save')).toBeDefined();
    expect(spellFxOf('armor_of_agathys_hit')).toBeDefined();
    expect(spellFxOf('constructor')).toBeUndefined();
  });

  it('gives the area runes their own shapes and the lasting ones a marker', () => {
    expect(SPELL_FX.fireball!.impact).toBe('sphere');
    expect(SPELL_FX.chain_lightning!.travel).toBe('chain');
    expect(SPELL_FX.lightning_bolt!.travel).toBe('line');
    expect(SPELL_FX.ice_storm!.impact).toBe('shards');
    expect(SPELL_FX.flame_strike!.impact).toBe('column');
    for (const id of ['hold_person', 'hold_monster']) expect(SPELL_FX[id]!.mark).toBe('held');
    expect(SPELL_FX.confusion!.mark).toBe('confused');
    expect(SPELL_FX.blur!.mark).toBe('blur');
    expect(SPELL_FX.armor_of_agathys!.mark).toBe('agathys');
  });

  it('only names markers the renderer draws', () => {
    for (const [id, fx] of Object.entries(SPELL_FX)) if (fx.mark) expect(STATUS_IDS, id).toContain(fx.mark);
    for (const m of Object.values(CONDITION_STATUS)) expect(STATUS_IDS).toContain(m);
  });

  it('does not give every weapon spell one look: they differ in shape or colour', () => {
    const ids = [...new Set(RUNE_SPELLS.map((r) => r.spellId))];
    const looks = new Set(ids.map((id) => {
      const f = SPELL_FX[id]!;
      return `${f.travel}/${f.impact}/${f.element}/${f.tint?.join(",") ?? ""}/${f.big ?? ""}`;
    }));
    expect(looks.size).toBe(ids.length);
  });
});
