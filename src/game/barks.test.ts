import { describe, expect, it } from 'vitest';
import type { GridPos } from '../core/types';
import { BARK_RULES } from '../rules/barks';
import { BOSS_KITS } from '../rules/bossKits';
import { createTrap, newCompanionState, type TrapInstance } from '../rules';
import type { TrapId } from '../data/traps';
import { FloorSession } from './floorSession';
import { quickCharacter } from './quickBuild';
import { loadSave } from './save';
import { makeHarness } from './testing/fakes';

/** A peaceful level 2 floor with a companion, a fake clock, no traps but the ones a test puts down. */
async function floor(opts: { companion?: string; chatter?: 'on' | 'fewer' | 'off'; taught?: string[]; depth?: number } = {}) {
  const depth = opts.depth ?? 2;
  const h = makeHarness({ reveal: true, peace: true, depth, seed: 5 });
  let clock = 1_000_000;
  h.deps.now = () => clock;
  if (opts.chatter) h.storage.set('twenty-floors.chatter', opts.chatter);
  const pc = quickCharacter(2);
  // A hero with poor senses, so what is spotted is the companion's doing.
  pc.build.baseAbilities.wis = 1;
  pc.build.baseAbilities.int = 1;
  const companion = { ...newCompanionState(opts.companion ?? 'sphinx_of_wonder', 2), name: 'Riddle', ...(opts.taught ? { taught: opts.taught } : {}) };
  const run = { slot: 1 as const, runSeed: 5, depth, pc, shortRestsLeft: 1, companion };
  const s = new FloorSession(h.deps, run, 1);
  await s.enter();
  s.state.traps.length = 0;
  const ctx = (s as unknown as { ctx: { barks: import('./barks').BarkDirector; reveal(): void } }).ctx;
  return {
    h,
    s,
    st: s.state,
    ctx,
    barks: ctx.barks,
    run,
    advance: (ms: number) => (clock += ms),
    barkFloats: () => h.renderer.speech.map((x) => ({ ...x, style: 'bark' })),
  };
}
type Fl = Awaited<ReturnType<typeof floor>>;

/** A cell the companion has line of sight to, near it. */
function nearCompanion(f: Fl): GridPos {
  const at = f.st.companion!.creature.pos;
  for (let d = 1; d < 4; d++) {
    for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d]] as const) {
      const p = { x: at.x + dx, y: at.y + dy };
      if (f.st.nav.isWalkable(p) && f.st.nav.hasLineOfSight(at, p) && (p.x !== f.st.player.pos.x || p.y !== f.st.player.pos.y)) return p;
    }
  }
  throw new Error('no cell near the companion');
}

const put = (f: Fl, kind: TrapId, pos: GridPos): TrapInstance => {
  const t = createTrap(`trap_${f.st.traps.length}`, kind, pos, f.st.depth, f.st.plan.theme);
  f.st.traps.push(t);
  return t;
};

describe('lessons (the introduction on floor 2)', () => {
  it('four lessons in order, one at a time, spread out, each once; not before the first delay', async () => {
    const f = await floor();
    f.barks.calm();
    expect(f.barkFloats()).toHaveLength(0);
    const said: string[] = [];
    for (let i = 0; i < 12; i++) {
      f.advance(BARK_RULES.teachGapMs + 1_000);
      const before = f.barkFloats().length;
      f.barks.calm();
      if (f.barkFloats().length > before) said.push(f.barkFloats()[before]!.text);
    }
    expect(said).toEqual(['Set my stance below.', 'I sing wounds closed.', 'If I fall, I vanish.', 'Short rests heal me fully.']);
    expect(f.st.companion!.state.taught).toEqual(['teachStance', 'teachAbility', 'teachDisperse', 'teachRest']);
    expect(f.st.log.filter((l) => l.startsWith('Riddle')).length).toBe(0);
  });

  it('the lessons are saved with the run and are not said again after a reload', async () => {
    const f = await floor();
    f.advance(BARK_RULES.firstTeachMs + 1);
    f.barks.calm();
    expect(f.barkFloats()).toHaveLength(1);
    // The run save holds the lesson...
    const saved = loadSave(f.h.storage, 1);
    expect(saved?.companion?.taught).toEqual(['teachStance']);
    // ...and a floor entered from it goes on with the next one.
    const g = await floor({ taught: ['teachStance'] });
    g.advance(BARK_RULES.firstTeachMs + 1);
    g.barks.calm();
    expect(g.barkFloats().map((x) => x.text)).toEqual(['I sing wounds closed.']);
  });

  it('never in a fight', async () => {
    const f = await floor();
    f.advance(BARK_RULES.firstTeachMs + 1);
    f.st.mode = 'combat';
    f.barks.calm();
    expect(f.barkFloats()).toHaveLength(0);
    expect(f.barks.say('teachStance')).toBe(false);
  });
});

describe('spotting', () => {
  it('the companion spots a trap its senses beat (Blink Dog passive 15 vs DC 11): a bubble "!", nothing in the log, the trap shown', async () => {
    const f = await floor({ companion: 'blink_dog' });
    const t = put(f, 'hiddenPit', nearCompanion(f));
    f.ctx.reveal();
    expect(t.spotted).toBe(true);
    expect(f.barkFloats().map((x) => x.text)[0]).toMatch(/^!/);
    expect(f.st.log.some((l) => l.startsWith('Riddle'))).toBe(false);
    expect(f.barkFloats()[0]?.at).toBe('companion');
  });

  it('a speaking companion says it: "Trap ahead." and the like', async () => {
    const f = await floor();
    // The Sphinx's passive Perception is 11: a trap with DC 11 or less.
    const t = put(f, 'collapsingRoof', nearCompanion(f));
    f.ctx.reveal();
    expect(t.spotted).toBe(true);
    expect(f.barkFloats()[0]?.text).toMatch(/trap|rigged/i);
    expect(f.st.log.some((l) => l.startsWith('Riddle'))).toBe(false);
  });

  it('is gated by perception: a DC 15 trap stays hidden from the Sphinx (passive 11), and nothing is said', async () => {
    const f = await floor();
    const t = put(f, 'hiddenPit', nearCompanion(f));
    f.ctx.reveal();
    expect(t.spotted).toBe(false);
    expect(f.barkFloats()).toHaveLength(0);
  });

  it('out of its line of sight or range it sees nothing', async () => {
    const f = await floor({ companion: 'blink_dog' });
    const t = put(f, 'hiddenPit', { ...f.st.plan.exit });
    f.ctx.reveal();
    expect(t.spotted).toBe(false);
    expect(f.barkFloats()).toHaveLength(0);
  });

  it('looks once: a trap it failed to spot is not rolled again each step', async () => {
    const f = await floor();
    const t = put(f, 'collapsingRoof', nearCompanion(f));
    f.st.companionLooked.add(`trap:${t.id}`);
    f.ctx.reveal();
    expect(t.spotted).toBe(false);
  });

  it('a dispersed companion sees nothing', async () => {
    const f = await floor({ companion: 'blink_dog' });
    const t = put(f, 'hiddenPit', nearCompanion(f));
    f.st.companion!.dispersed = true;
    f.ctx.reveal();
    expect(t.spotted).toBe(false);
  });

  it('no bubble while the companion is out of sight (fog of war), and never a log line', async () => {
    const f = await floor({ companion: 'blink_dog' });
    f.st.entityVisible.set('companion', false);
    expect(f.barks.say('spotTrap')).toBe(true);
    expect(f.barkFloats()).toHaveLength(0);
    expect(f.st.log.some((l) => l.startsWith('Riddle'))).toBe(false);
  });
});

describe('hurt, dispersed, back', () => {
  it('half and a quarter hit points: once each per fight, a new fight arms them again', async () => {
    const f = await floor();
    f.barks.companionHurt(10, 20);
    expect(f.barkFloats().map((x) => x.text)).toHaveLength(1);
    f.advance(30_000);
    f.barks.companionHurt(9, 20);
    expect(f.barkFloats()).toHaveLength(1);
    f.barks.companionHurt(4, 20);
    expect(f.barkFloats()).toHaveLength(2);
    f.advance(30_000);
    f.barks.companionHurt(3, 20);
    expect(f.barkFloats()).toHaveLength(2);
    f.barks.newFight();
    f.advance(30_000);
    f.barks.companionHurt(5, 20);
    expect(f.barkFloats()).toHaveLength(3);
  });

  it('a hit from above half to a quarter or lower says only the quarter line', async () => {
    const f = await floor();
    f.barks.companionHurt(4, 20);
    f.advance(30_000);
    f.barks.companionHurt(9, 20);
    expect(f.barkFloats()).toHaveLength(1);
  });

  it('dropping to 0 disperses it with a line and teaches the lesson; coming back after a long rest says a line', async () => {
    const f = await floor({ companion: 'blink_dog' });
    const pb = (f.s as unknown as { playback: { play(e: unknown[]): Promise<void> } }).playback;
    await pb.play([{ type: 'death', creatureId: 'companion' }]);
    expect(f.st.companion!.dispersed).toBe(true);
    expect(f.barkFloats().length).toBe(1);
    expect(f.st.companion!.state.taught).toContain('teachDisperse');
    f.advance(30_000);
    await (f.s.explore as unknown as { restCompanion(long: boolean): number }).restCompanion(true);
    expect(f.st.companion!.dispersed).toBe(false);
    expect(f.barkFloats().length).toBe(2);
    expect(f.st.log.some((l) => /returns\./.test(l))).toBe(true);
  });

  it('the hero low: once per fight', async () => {
    const f = await floor();
    f.barks.heroHurt(3, 20);
    f.advance(30_000);
    f.barks.heroHurt(2, 20);
    expect(f.barkFloats()).toHaveLength(1);
  });
});

describe('settings', () => {
  it('off: silent, no log line', async () => {
    const f = await floor({ chatter: 'off' });
    expect(f.barks.say('hurt25')).toBe(false);
    expect(f.barks.say('spotTrap')).toBe(false);
    f.advance(BARK_RULES.firstTeachMs + 1);
    f.barks.calm();
    expect(f.barkFloats()).toHaveLength(0);
    expect(f.st.log.some((l) => l.startsWith('Riddle'))).toBe(false);
  });

  it('fewer: no lessons and no half-hit-point line, but spotting and the quarter line stay', async () => {
    const f = await floor({ chatter: 'fewer' });
    f.advance(BARK_RULES.firstTeachMs + 1);
    f.barks.calm();
    f.barks.companionHurt(10, 20);
    expect(f.barkFloats()).toHaveLength(0);
    expect(f.barks.say('spotTrap')).toBe(true);
    f.advance(10_000);
    f.barks.companionHurt(4, 20);
    expect(f.barkFloats()).toHaveLength(2);
  });

  it('a trap spotted with chatter off is still shown and logged without a bubble', async () => {
    const f = await floor({ companion: 'blink_dog', chatter: 'off' });
    const t = put(f, 'hiddenPit', nearCompanion(f));
    f.ctx.reveal();
    expect(t.spotted).toBe(true);
    expect(f.barkFloats()).toHaveLength(0);
    expect(f.st.log.some((l) => /spots a/.test(l))).toBe(true);
  });
});

describe('beasts and speakers', () => {
  it('a beast never speaks words: bubble is "!" or *sound*, nothing goes to the log', async () => {
    const f = await floor({ companion: 'pseudodragon' });
    f.barks.say('hurt25');
    f.advance(30_000);
    f.barks.say('spotMonsters');
    for (const b of f.barkFloats()) expect(b.text).toMatch(/^(!|\*[a-z]+[!?]?\*|! \*[a-z]+\*)$/);
    expect(f.barkFloats().length).toBe(2);
    expect(f.st.log.some((l) => /pseudodragon|growl|yelp|whimper/i.test(l))).toBe(false);
  });

  it('the Sphinx speaks in a bubble only', async () => {
    const f = await floor();
    f.barks.say('hurt25');
    expect(f.barkFloats()).toHaveLength(1);
    expect(f.st.log.some((l) => l.startsWith('Riddle'))).toBe(false);
  });
});

describe('boss kit nudge for a companion that cannot talk', () => {
  const kit = async (companion: string, chatter?: 'on' | 'fewer' | 'off') => {
    const f = await floor({ companion, ...(chatter ? { chatter } : {}) });
    f.st.pc.inventory.push({ itemId: 'potion_of_speed', quantity: 1 });
    f.advance(60_000);
    f.barks.bossKit(BOSS_KITS.find((k) => k.id === 'warlord')!, 'start', 'gladiator');
    return f.h.renderer.speech.map((x) => x.text);
  };

  it('a speaker says the line; a Blink Dog shows a short narrated one naming the potion', async () => {
    expect((await kit('sphinx_of_wonder'))[0]).toMatch(/^Drink the Potion of Speed!/);
    const dog = (await kit('blink_dog'))[0] ?? '';
    expect(dog).toMatch(/^\*.+ nudges your Potion of Speed\.\*$/);
    expect(dog.length).toBeLessThanOrEqual(60);
  });

  it('with Chatter off nothing is said', async () => {
    expect(await kit('blink_dog', 'off')).toEqual([]);
  });
});

describe('barks for tactics and escapes, in each companion voice', () => {
  const said = async (companion: string, say: (b: import('./barks').BarkDirector) => void): Promise<string[]> => {
    const f = await floor({ companion });
    f.advance(60_000);
    say(f.barks);
    return f.h.renderer.speech.map((x) => x.text);
  };

  it('the key-holder fleeing, the vampire misting, the coffin: a speaker says it, the beasts show a narrated or sound line', async () => {
    expect((await said('sphinx_of_wonder', (b) => b.escape('keyholderFlees')))[0]).toMatch(/door|key/i);
    expect((await said('sphinx_of_wonder', (b) => b.escape('vampireMist')))[0]).toMatch(/coffin/i);
    expect((await said('sphinx_of_wonder', (b) => b.escape('coffinArrive')))[0]).toBeTruthy();
    expect((await said('blink_dog', (b) => b.escape('keyholderFlees')))[0]).toMatch(/^\*.+\*$/);
    expect((await said('pseudodragon', (b) => b.escape('vampireMist')))[0]).toMatch(/^\*.+\*$/);
  });

  it('Shield, Counterspell, Misty Step and a lair warning each get a line, once per fight', async () => {
    for (const k of ['foeShield', 'foeCounter', 'foeMistyStep', 'lairTelegraph'] as const) {
      const f = await floor();
      f.advance(60_000);
      f.barks.tactic(k);
      expect(f.h.renderer.speech.length, k).toBe(1);
      f.advance(60_000);
      f.barks.tactic(k);
      expect(f.h.renderer.speech.length, `${k} again`).toBe(1);
    }
  });

  it('the ritual and alarm barks are in the companion voice too', async () => {
    expect((await said('blink_dog', (b) => b.objective('alarm')))[0]).toMatch(/^\*.+\*$/);
    expect((await said('sphinx_of_wonder', (b) => b.objective('ritual')))[0]).toMatch(/chant/i);
  });

  it('Chatter off: silence', async () => {
    const f = await floor({ chatter: 'off' });
    f.advance(60_000);
    f.barks.escape('vampireMist');
    expect(f.h.renderer.speech.length).toBe(0);
  });
});
