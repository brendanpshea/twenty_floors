import { describe, expect, it } from 'vitest';
import type { CompanionState, SaveGame } from '../core/types';
import { companionLongRest, createCompanion, newCompanionState, requireCompanion, sanitizeCompanionName, suggestedLevelChoices, syncCompanion } from '../rules';
import { slotKey } from './deps';
import { FloorSession } from './floorSession';
import { HubFlow } from './hubFlow';
import { quickCharacter } from './quickBuild';
import { parseSave, runFromSave, writeSave } from './save';
import { makeHarness } from './testing/fakes';

describe('naming the companion', () => {
  it('sanitizes: trims, collapses whitespace, strips control characters and angle brackets, caps at 20', () => {
    expect(sanitizeCompanionName('  Rex  ')).toBe('Rex');
    expect(sanitizeCompanionName('Sir \t  Barks\na lot')).toBe('Sir Barks a lot');
    expect(sanitizeCompanionName('<b>Bo</b>')).toBe('b Bo /b');
    expect(sanitizeCompanionName('Ze\u0000ro\u001b')).toBe('Ze ro');
    expect(sanitizeCompanionName('A'.repeat(30))).toBe('A'.repeat(20));
    expect(sanitizeCompanionName('   ')).toBeUndefined();
    expect(sanitizeCompanionName('<>')).toBeUndefined();
    expect(sanitizeCompanionName(42)).toBeUndefined();
  });

  it('the hub names the chosen companion, an empty name clears it, a swap starts unnamed', () => {
    const h = makeHarness();
    const hub = new HubFlow(quickCharacter(5), 5, h.audio, 1, undefined, newCompanionState('blink_dog', 5));
    expect(hub.model().companionName).toBeUndefined();
    let m = hub.handle({ type: 'nameCompanion', name: '  Pip   the <Brave>  ' });
    expect(hub.companion?.name).toBe('Pip the Brave');
    expect(m.companionName).toBe('Pip the Brave');
    m = hub.handle({ type: 'nameCompanion', name: '   ' });
    expect(hub.companion?.name).toBeUndefined();
    expect(m.companionName).toBeUndefined();
    hub.handle({ type: 'nameCompanion', name: 'Pip' });
    hub.handle({ type: 'chooseCompanion', id: 'blink_dog' });
    expect(hub.companion?.name).toBe('Pip');
    hub.handle({ type: 'chooseCompanion', id: 'pseudodragon' });
    expect(hub.companion?.id).toBe('pseudodragon');
    expect(hub.companion?.name).toBeUndefined();
    expect(hub.model().companionName).toBeUndefined();
  });

  it('naming before any companion is chosen does nothing', () => {
    const h = makeHarness();
    const hub = new HubFlow(quickCharacter(1), 1, h.audio, 1);
    hub.handle({ type: 'nameCompanion', name: 'Ghost' });
    expect(hub.companion).toBeUndefined();
  });

  it('the name survives a hub visit, a level-up and the rests', () => {
    const h = makeHarness();
    const named: CompanionState = { ...newCompanionState('sphinx_of_wonder', 5), name: 'Riddle', hp: 3 };
    const hub = new HubFlow(quickCharacter(5), 5, h.audio, 1, undefined, named);
    expect(hub.companion?.name).toBe('Riddle');
    hub.handle({ type: 'confirmLevelUp', choices: suggestedLevelChoices(hub.pc) });
    const pc = hub.settle();
    expect(pc.level).toBe(6);
    expect(hub.companion?.name).toBe('Riddle');
    const def = requireCompanion('sphinx_of_wonder');
    expect(companionLongRest(named, def, 9).name).toBe('Riddle');
    const creature = createCompanion(def, 6, named);
    expect(syncCompanion(named, creature).name).toBe('Riddle');
  });

  it('saves and loads the name; an old save without one still loads; a bad one is cleaned or dropped', () => {
    const h = makeHarness();
    const c: CompanionState = { ...newCompanionState('blink_dog', 6), name: 'Flicker' };
    writeSave(h.storage, { slot: 1, runSeed: 3, depth: 5, pc: quickCharacter(6), shortRestsLeft: 2, companion: c });
    const save = parseSave(h.storage.get(slotKey(1))) as SaveGame;
    expect(runFromSave(save, 1).companion?.name).toBe('Flicker');

    const raw = JSON.parse(h.storage.get(slotKey(1)) as string) as { companion: Record<string, unknown> };
    delete raw.companion['name'];
    const old = parseSave(JSON.stringify(raw));
    expect(old?.companion?.id).toBe('blink_dog');
    expect(old?.companion?.name).toBeUndefined();

    raw.companion['name'] = '  <img src=x>\u0007  ';
    expect(parseSave(JSON.stringify(raw))?.companion?.name).toBe('img src=x');
    raw.companion['name'] = { evil: true };
    const bad = parseSave(JSON.stringify(raw));
    expect(bad?.companion?.id).toBe('blink_dog');
    expect(bad?.companion?.name).toBeUndefined();
  });

  it('the combat creature, the HUD and the inspect panel use the name, with the species beside it', async () => {
    const def = requireCompanion('blink_dog');
    expect(createCompanion(def, 6).name).toBe('Blink Dog');
    expect(createCompanion(def, 6, { ...newCompanionState('blink_dog', 6), name: 'Flicker' }).name).toBe('Flicker');

    const h = makeHarness({ reveal: true });
    const companion: CompanionState = { ...newCompanionState('blink_dog', 6), name: 'Flicker' };
    const s = new FloorSession(h.deps, { slot: 1, runSeed: 5, depth: 4, pc: quickCharacter(6), shortRestsLeft: 2, companion }, 1);
    await s.enter();
    expect(s.state.companion?.creature.name).toBe('Flicker');
    expect(h.ui.hud?.companion?.name).toBe('Flicker');
    expect(h.ui.hud?.companion?.species).toBe('Blink Dog');
    s.handleIntent({ type: 'selectCreature', creatureId: 'companion' });
    expect(h.ui.hud?.target?.name).toBe('Flicker (Blink Dog)');
  });
});
