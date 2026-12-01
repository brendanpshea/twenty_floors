import type { ChatterMode } from '../core/types';
import type { BarkKind } from '../data/companionBarks';
import { nextTeach, newBarkMemory, tryBark, type BarkMemory } from '../rules/barks';
import type { SessionCtx } from './floorState';

/**
 * The companion's short lines on the floor: asks the rules (src/rules/barks.ts) whether it may speak, then shows a speech bubble over
 * the companion (only while it is in view). Barks never go in the log. Fights, traps, hazards and rests call `say`; exploring calls `calm`.
 */
export class BarkDirector {
  readonly mem: BarkMemory;
  private seed: number;

  constructor(
    private readonly ctx: SessionCtx,
    private readonly mode: () => ChatterMode,
    /** Called with the lessons given so far, to save them with the run. */
    private readonly persist: (taught: string[]) => void,
    private readonly now: () => number,
  ) {
    this.mem = newBarkMemory(now());
    this.seed = (ctx.state.runSeed ^ (ctx.state.depth * 7919)) >>> 0;
  }

  /** A deterministic number in [0, 1) that does not touch the floor's own random streams. */
  private roll(): number {
    this.seed = (this.seed + 0x6d2b79f5) >>> 0;
    let t = this.seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** A new fight begins: the once-per-fight lines are armed again. */
  newFight(): void {
    this.mem.fight.clear();
  }

  /** Say a line of this kind if the rules allow it. Returns true when it was said. */
  say(kind: BarkKind, opts: { key?: string } = {}): boolean {
    const { state, deps } = this.ctx;
    const rt = state.companion;
    if (!rt || state.finished) return false;
    // A dispersed companion is not there to speak, except to say it is leaving or back.
    if (rt.dispersed && kind !== 'dispersed') return false;
    const taught = rt.state.taught ?? [];
    const bark = tryBark({
      kind,
      companion: { id: rt.def.id, voice: rt.def.voice },
      mode: this.mode(),
      now: this.now(),
      inCombat: state.mode === 'combat',
      taught,
      mem: this.mem,
      roll: this.roll(),
      species: state.pc.build.speciesId,
      ...(opts.key !== undefined ? { key: opts.key } : {}),
    });
    if (!bark) return false;
    if (bark.teach) this.learn(bark.teach);
    // No bubble for a companion the hero cannot see (fog of war).
    if (state.entityVisible.get('companion') !== false) deps.renderer.say('companion', bark.say);
    return true;
  }

  /** Mark a lesson as given (also when the game itself taught it, e.g. the first time the companion dropped). */
  learn(kind: BarkKind): void {
    const rt = this.ctx.state.companion;
    if (!rt) return;
    const taught = rt.state.taught ?? [];
    if (taught.includes(kind)) return;
    rt.state.taught = [...taught, kind];
    this.persist(rt.state.taught);
  }

  /** Once per fight: `flag` is spent by the first call. */
  once(flag: string, kind: BarkKind): boolean {
    if (this.mem.fight.has(flag)) return false;
    this.mem.fight.add(flag);
    return this.say(kind);
  }

  /** A calm moment while exploring (the hero moved): the next lesson, if it is time. */
  calm(): void {
    const { state } = this.ctx;
    const rt = state.companion;
    if (!rt || rt.dispersed || state.mode !== 'explore') return;
    // Floor 1, once a run: a remark about the hero's species (only the species that have lines).
    if (state.depth === 1 && !(rt.state.taught ?? []).includes('meetSpecies') && this.say('meetSpecies')) return;
    const next = nextTeach(rt.state.taught ?? []);
    if (next) this.say(next);
  }

  /** The companion took damage (hit points after). Fires at half and at a quarter, once each per fight. */
  companionHurt(hpAfter: number, maxHp: number): void {
    if (hpAfter <= 0 || maxHp <= 0) return;
    const f = hpAfter / maxHp;
    if (f <= 0.25) {
      this.mem.fight.add('hurt50');
      this.once('hurt25', 'hurt25');
    } else if (f <= 0.5) this.once('hurt50', 'hurt50');
  }

  /** The hero took damage: a warning at a quarter of their hit points, once per fight. */
  heroHurt(hpAfter: number, maxHp: number): void {
    if (hpAfter > 0 && maxHp > 0 && hpAfter / maxHp <= 0.25) this.once('heroLow', 'heroLow');
  }
}
