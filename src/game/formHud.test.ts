import { describe, expect, it } from 'vitest';
import { FloorSession } from './floorSession';
import { buildHudModel } from './hudModel';
import { quickCharacter } from './quickBuild';
import { makeHarness, until } from './testing/fakes';

describe('the HUD in a Shapechange form', () => {
  it('shows one chip counting fights (no 600 rounds), and no spell actions on the bar', async () => {
    const h = makeHarness({ reveal: true, form: 'shapechange_balor' });
    const s = new FloorSession(h.deps, { slot: 1, runSeed: 5, depth: 4, pc: quickCharacter(19, { cls: 'warlock' }), shortRestsLeft: 1 }, 1);
    await s.enter();
    const st = s.state;
    const mon = st.monsters[0]!;
    void s.combat.begin(st.monsters.filter((m) => m.roomId === mon.roomId));
    expect(await until(() => s.combat.playerTurn)).toBe(true);
    const combat = s.combat.combat!;
    const m = buildHudModel({ state: st, combat, selectedActionId: null, busy: false });
    expect(m.concentration).toBeDefined();
    expect(m.concentration?.fightsLeft).toBe(3);
    expect(m.concentration?.spellName).toBe('Balor Form');
    // The timed chip of the same form is not shown twice.
    expect((m.player.timed ?? []).some((t) => t.name === 'Balor Form')).toBe(false);
    expect(m.actions.some((a) => /Cinder|Power Word/.test(a.name))).toBe(false);
  });
});
