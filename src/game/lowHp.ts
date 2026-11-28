import type { HpBand } from '../core/hpBand';
import type { HudModel } from '../core/types';
import type { FloorState } from './floorState';
import { isEntityVisible } from './floorState';
import { enemyInView } from './hudModel';

/** The words of the low-HP cues (tests and the UI preview read them). */
export const LOW_HP_TEXT = {
  heroCombat: 'Low HP — consider a potion or retreat',
  heroFloat: 'Low HP',
  companionFloat: 'Badly hurt',
  companionCombat: (name: string) => `${name} is badly hurt`,
  companionNearFight: (name: string) => `${name} is badly hurt: rest before the next fight`,
  companionNearSite: (name: string) => `${name} is badly hurt: a rest here would help`,
} as const;

/** "You're badly hurt: drink a potion or rest at a campsite", fitted to what the hero has to hand. */
export function heroExploreText(state: FloorState): string {
  const ways: string[] = [];
  if ((state.pc.inventory.find((x) => x.itemId === 'potion_healing')?.quantity ?? 0) > 0) ways.push('drink a potion');
  const site = state.restSites.some((r) => !r.used && isEntityVisible(state, r.id));
  if (site) ways.push('rest at a campsite');
  else if (state.shortRestsLeft > 0) ways.push('take a short rest');
  return ways.length > 0 ? `You're badly hurt: ${ways.join(' or ')}` : "You're badly hurt: tread carefully";
}

/** What the watcher may do: show a prompt, float a word over a figure, play a sound, log a line. */
export interface LowHpOutput {
  prompt(text: string, ttlMs: number): void;
  float(at: 'player' | 'companion', text: string): void;
  warnSound(): void;
  say(text: string): void;
}

/** A campsite this close (Chebyshev cells) counts as "approaching" it. */
const NEAR_SITE = 3;

/**
 * One-time low-HP cues, fed every HUD model. Never spam: in a fight the hero is warned once (when they first drop
 * to a quarter of their HP or less, or on their first turn if the fight starts that way) and the companion once
 * (when it drops that low); between fights the hero is told once per stretch of being low how to heal, and the
 * companion once when the hero nears a fight or a campsite while it is badly hurt.
 */
export class LowHpWatch {
  private prevMode: HudModel['mode'] | null = null;
  private prevHero: HpBand | null = null;
  private prevComp: HpBand | null = null;
  private heroFight = false;
  private compFight = false;
  private heroExplore = false;
  private compExplore = false;

  constructor(private readonly out: LowHpOutput) {}

  update(model: HudModel, state: FloorState): void {
    if (state.finished) return;
    const mode = model.mode;
    if (mode === 'combat' && this.prevMode !== 'combat') {
      this.heroFight = false;
      this.compFight = false;
      this.heroExplore = false;
      this.compExplore = false;
    }
    const p = model.player;
    const hero: HpBand = p.hpBand ?? 'ok';
    const heroLow = hero === 'low' && p.hp > 0;
    const c = model.companion;
    const comp: HpBand | null = c && !c.downed && c.hp > 0 ? (c.hpBand ?? 'ok') : null;
    const compLow = comp === 'low';
    const heroDropped = heroLow && this.prevHero !== null && this.prevHero !== 'low';
    const compDropped = compLow && this.prevComp !== null && this.prevComp !== 'low';
    if (!heroLow) this.heroExplore = false;
    if (!compLow) this.compExplore = false;
    // Remember before acting: a prompt pushes a fresh model straight back in here.
    this.prevMode = mode;
    this.prevHero = hero;
    this.prevComp = comp;

    let prompted = false;
    if (mode === 'combat') {
      if (heroLow && !this.heroFight && (heroDropped || model.combat?.playerTurn === true)) {
        this.heroFight = true;
        prompted = true;
        if (heroDropped) this.out.warnSound();
        this.out.float('player', LOW_HP_TEXT.heroFloat);
        this.out.prompt(LOW_HP_TEXT.heroCombat, 5000);
      }
      if (compDropped && !this.compFight && c) {
        this.compFight = true;
        this.out.float('companion', LOW_HP_TEXT.companionFloat);
        this.out.say(`${c.name} is badly hurt.`);
        if (!prompted) this.out.prompt(LOW_HP_TEXT.companionCombat(c.name), 3500);
      }
      return;
    }

    // Exploring: wait for a free prompt line (victory and stairs prompts come first).
    if (state.prompt !== undefined) return;
    if (heroLow && !this.heroExplore) {
      this.heroExplore = true;
      if (heroDropped) this.out.warnSound();
      this.out.prompt(heroExploreText(state), 7000);
      return;
    }
    if (compLow && !this.compExplore && c) {
      const at = state.player.pos;
      const nearSite = state.restSites.some((r) => !r.used && Math.max(Math.abs(r.pos.x - at.x), Math.abs(r.pos.y - at.y)) <= NEAR_SITE);
      const nearFight = !nearSite && enemyInView(state);
      if (nearSite || nearFight) {
        this.compExplore = true;
        this.out.prompt(nearSite ? LOW_HP_TEXT.companionNearSite(c.name) : LOW_HP_TEXT.companionNearFight(c.name), 5000);
      }
    }
  }
}
