import type { ChatterMode } from '../core/types';
import type { BarkKind } from '../data/companionBarks';
import { nextTeach, newBarkMemory, tryBark, type BarkMemory } from '../rules/barks';
import { banesFor, type BossKit } from '../rules/bossKits';
import { getItem } from '../rules';
import type { SessionCtx } from './floorState';

/** What a companion that cannot talk does for these kinds (shown in italics with its name: "*Dog growls at the shield.*"). */
const NARRATED: Partial<Record<BarkKind, string>> = {
  foeShield: 'growls at the shimmer',
  foeCounter: 'snaps at the caster',
  foeMistyStep: 'darts after it',
  lairTelegraph: 'tugs you off the marks',
  objRitual: 'barks at the chanter',
  objAlarm: 'snarls at the runner',
  keyholderFlees: 'points at the opened door',
  vampireMist: 'sniffs for the coffin',
  coffinArrive: 'growls at the coffin',
  parleyOffer: 'growls at the talker',
  parleyWin: 'wags its tail',
  parleyLose: 'bares its teeth',
  objKeg: 'sniffs at the keg',
  objHatch: 'snaps at the sac',
  objSealed: 'whines at the seal',
  objAnchor: 'growls at the jars',
  objAnchorBroken: 'barks at the jars',
  objUnanchored: 'bares its teeth',
  objSurprise: 'yelps at what came out',
  trapPoison: 'whines at the poison',
  trapSlow: 'nudges your leg',
};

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
  say(kind: BarkKind, opts: { key?: string; line?: string } = {}): boolean {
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
      ...(opts.line !== undefined ? { line: opts.line } : {}),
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
  once(flag: string, kind: BarkKind, opts: { line?: string } = {}): boolean {
    if (this.mem.fight.has(flag)) return false;
    this.mem.fight.add(flag);
    return this.say(kind, opts);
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

  /**
   * A boss kit is on the floor (src/rules/bossKits.ts): when the fight opens, and again when its trick comes in (Bloodied), the companion
   * names the bane the hero holds ("Drink the Potion of Heroism!"), or, at the start, the danger when there is none. Never when the bane
   * is already working. Every companion talks (a 'beast' voice, unused now, would show a short narrated line in italics instead). It respects the Chatter setting like any other bark.
   */
  bossKit(kit: BossKit, when: 'start' | 'bloodied', bossDefId?: string): void {
    const { state } = this.ctx;
    const flag = `kit:${when}`;
    if (this.mem.fight.has(flag) || !state.companion) return;
    const banes = banesFor(kit, bossDefId);
    const have = (id: string): boolean => state.pc.inventory.some((q) => q.itemId === id && q.quantity > 0);
    const working = (id: string): boolean => (state.pc.timed ?? []).some((t) => t.id === id) || state.player.resources[`_used_${id}`] !== undefined;
    const held = banes.find((b) => have(b) && !working(b));
    if (banes.some(working)) return;
    const beast = state.companion.def.voice === 'beast';
    const who = state.companion.creature.name;
    if (held) {
      const name = (getItem(held)?.name ?? held).replace(' from Evil and Good', '');
      if (this.say('bossBane', { line: beast ? `*${who} nudges your ${name}.*` : `Drink the ${name}! ${kit.nudge}` })) this.mem.fight.add(flag);
    } else if (when === 'start') {
      if (this.say('bossDanger', { line: beast ? `*${who} growls. ${kit.danger}*` : kit.danger })) this.mem.fight.add(flag);
    }
  }

  /**
   * A fight objective opens (src/rules/objectives.ts): the companion says what to do about it, once per fight. A companion that cannot talk
   * (the Blink Dog, the Pseudodragon) shows a short narrated line in italics instead.
   */
  objective(kind: 'ritual' | 'alarm'): void {
    const flag = `objective:${kind}`;
    if (this.mem.fight.has(flag) || !this.ctx.state.companion) return;
    const k = kind === 'ritual' ? 'objRitual' : 'objAlarm';
    if (this.say(k, this.narrated(k))) this.mem.fight.add(flag);
  }

  /** What a companion that cannot talk shows instead of a line, in italics ("*Dog barks at the chanter.*"); nothing for a speaker (its own pool is used). */
  private narrated(kind: BarkKind): { line?: string } {
    const rt = this.ctx.state.companion;
    const text = NARRATED[kind];
    if (!rt || rt.def.voice !== 'beast' || !text) return {};
    return { line: `*${rt.creature.name} ${text}.*` };
  }

  /** A tactic of the fight, once per fight each: an enemy's Shield, Counterspell or Misty Step, or a lair action's warning. The companion says what to do about it. */
  tactic(kind: 'foeShield' | 'foeCounter' | 'foeMistyStep' | 'lairTelegraph'): void {
    this.once(`tactic:${kind}`, kind, this.narrated(kind));
  }

  /**
   * The fight opens with attackable objects in it (src/core/objects.ts): once each, the companion points the main one out (a boss's anchors, a
   * hatching sac, a sealed one: a warning, a keg beside the foes). A HIDDEN spawner is never mentioned: it looks like plain dressing.
   */
  objectsAtStart(objects: readonly { cls: string; pos: { x: number; y: number } }[], foes: readonly { pos: { x: number; y: number } }[]): void {
    const live = objects;
    if (live.some((o) => o.cls === 'anchor')) this.once('obj:anchor', 'objAnchor', this.narrated('objAnchor'));
    else if (live.some((o) => o.cls === 'hatching')) this.once('obj:hatch', 'objHatch', this.narrated('objHatch'));
    else if (live.some((o) => o.cls === 'sealed')) this.once('obj:sealed', 'objSealed', this.narrated('objSealed'));
    else if (live.some((o) => o.cls === 'volatile' && foes.some((f) => Math.max(Math.abs(f.pos.x - o.pos.x), Math.abs(f.pos.y - o.pos.y)) <= 3))) this.once('obj:keg', 'objKeg', this.narrated('objKeg'));
  }

  /** Something happened to an object (a playback event): an anchor broke, a boss was unanchored, a hidden spawner opened (said after the fact). */
  objectEvent(fx: 'anchorBroken' | 'unanchored' | 'surprise'): void {
    const kind: BarkKind = fx === 'anchorBroken' ? 'objAnchorBroken' : fx === 'unanchored' ? 'objUnanchored' : 'objSurprise';
    this.say(kind, this.narrated(kind));
  }

  /** An escape (src/rules/escape.ts): the key-holder flees to guard the door, the vampire turns to mist, the hero reaches the coffin. Once each per fight. */
  escape(kind: 'keyholderFlees' | 'vampireMist' | 'coffinArrive'): void {
    this.once(`escape:${kind}`, kind, this.narrated(kind));
  }

  /** A parley (src/game/parley.ts): the talker offers a game, the hero wins it, the hero loses it. */
  parley(kind: 'offer' | 'win' | 'lose'): void {
    const k: BarkKind = kind === 'offer' ? 'parleyOffer' : kind === 'win' ? 'parleyWin' : 'parleyLose';
    this.say(k, this.narrated(k));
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
