import { describe, expect, it } from 'vitest';
import { RANGER } from '../rules/classes';
import { applyLevelUp, buildFromPreset, createCharacter, migrateEquipment, newCompanionState, previewLevelUp, suggestedLevelChoices } from '../rules';
import { FloorSession } from './floorSession';
import { quickCharacter } from './quickBuild';
import { makeHarness } from './testing/fakes';
import type { PlayerCharacter } from '../core/types';

function orcRanger(level: number): PlayerCharacter {
  const preset = RANGER.presets[0]!;
  let pc = migrateEquipment(createCharacter(buildFromPreset(preset, 'soldier', { name: 'Grukk the Wanderer', classId: 'ranger', speciesId: 'orc' })));
  while (pc.level < level && previewLevelUp(pc)) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  return pc;
}

async function hud(pc: PlayerCharacter, companion = true) {
  const h = makeHarness({ reveal: true });
  const s = new FloorSession(h.deps, { slot: 1, runSeed: 5, depth: 2, pc, shortRestsLeft: 1, ...(companion ? { companion: newCompanionState('pseudodragon', pc.level) } : {}) }, 1);
  await s.enter();
  s.pushHud();
  return h.ui.hud!;
}

describe('the hero panel model', () => {
  it('names where each feature comes from: the Orc traits are species, Last Stand a house rule', async () => {
    const m = await hud(orcRanger(2));
    const src = Object.fromEntries(m.player.resources.map((r) => [r.name, r.source]));
    expect(src['Adrenaline Rush']).toBe('species');
    expect(src['Relentless Endurance']).toBe('species');
    expect(src['Last Stand']).toBe('house');
    expect(src["Free Hunter's Mark"]).toBe('class');
    expect(m.player.resources.find((r) => r.name === 'Adrenaline Rush')?.sourceName).toBe('Orc');
  });

  it('keeps potions out of the panel: they are on the bar with their item', async () => {
    const pc = orcRanger(2);
    const m = await hud({ ...pc, inventory: [...pc.inventory, { itemId: 'potion_healing', quantity: 3 }], quickSlots: ['potion_healing'] } as PlayerCharacter);
    expect(m.player.resources.some((r) => /potion/i.test(r.name))).toBe(false);
    const drink = m.actions.find((a) => a.id === 'drink_potion_healing');
    if (drink) expect(drink.itemId).toBe('potion_healing');
  });

  it('marks spells cast on the companion so the bar can leave them out', async () => {
    const m = await hud(quickCharacter(2, { cls: 'paladin' }));
    const onCompanion = m.actions.filter((a) => a.forCompanion);
    expect(onCompanion.length).toBeGreaterThan(0);
    expect(onCompanion.every((a) => /\(/.test(a.name))).toBe(true);
    expect(m.actions.filter((a) => !a.forCompanion).some((a) => /\(/.test(a.name) && a.id.startsWith('cast_'))).toBe(false);
  });
});
