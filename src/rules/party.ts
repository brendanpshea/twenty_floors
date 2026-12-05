import type { CombatApi, CompanionStance, GameEvent, NavGrid } from '../core/types';
import { runAiTurn, runTurnWith } from './ai';
import { heroLastTarget, runCompanionTurn } from './companionAi';
import { playerPolicy, type PolicyFn } from './sim';
import { evacuate, hazardNav } from './hazardView';
import { isSummon } from './summon';
import { isDominated, isParleyAlly } from './util';

/**
 * Plays whole turns for a hero, a companion and monsters in one combat: the scripted hero policy for 'player', the
 * companion AI (with the stance and the hero's last target) for 'companion', the monster AI for everyone else.
 * The game plays the hero from the UI and can use this for the other two sides in the same way:
 *
 *   while (!combat.isOver) {
 *     if (combat.activeId === 'player') ... wait for the player, then feed the events to driver.noteHeroEvents(events)
 *     else events.push(...driver.playTurn(combat, nav));
 *   }
 */
export interface PartyDriver {
  stance: CompanionStance;
  /** The hero's last target, updated from the hero's events. */
  focusTargetId: string | undefined;
  /** Record events from the hero's actions (keeps `focusTargetId` current for the 'focus' stance). */
  noteHeroEvents(events: GameEvent[]): void;
  /** Play the active creature's whole turn (the hero with `policy`, the companion, or a monster). */
  playTurn(combat: CombatApi, nav: NavGrid): GameEvent[];
}

export function createPartyDriver(stance: CompanionStance = 'close', policy: PolicyFn = playerPolicy): PartyDriver {
  const driver: PartyDriver = {
    stance,
    focusTargetId: undefined,
    noteHeroEvents(events) {
      const t = heroLastTarget(events);
      if (t !== undefined) driver.focusTargetId = t;
    },
    playTurn(combat, nav) {
      let events: GameEvent[];
      // Floor hazards: this turn is played by an AI or the bot, which keeps off a vent about to erupt, thin ice and tiles that would
      // give way, and knows only the hazards its side has noticed (src/rules/hazardView.ts).
      const hazards = nav.hazards !== undefined || combat.lairAt !== undefined || combat.objective?.warning === true;
      const who = combat.creature(combat.activeId);
      const view = hazards && who ? hazardNav(nav, who) : nav;
      if (hazards) combat.safeReach = true;
      try {
        // Standing where a vent is about to erupt: step out first.
        const out = hazards ? evacuate(combat, view) : null;
        const first = out ? combat.execute(out) : [];
        if (combat.activeId === 'player') {
          events = [...first, ...runTurnWith(combat, (c) => policy(c, view))];
          driver.noteHeroEvents(events);
        } else if (combat.activeId === 'companion' || (who !== undefined && who.faction === 'ally' && (isSummon(who) || isParleyAlly(who) || isDominated(who)))) {
          // A summoned ally (src/rules/summon.ts) plays with the companion AI, close to the hero; nobody orders it.
          events = [...first, ...runCompanionTurn(combat, view, combat.activeId === 'companion' ? driver.stance : who?.resources['_spiritWeapon'] ? 'focus' : 'close', driver.focusTargetId)];
        } else {
          events = [...first, ...runAiTurn(combat, view)];
        }
      } finally {
        if (hazards) combat.safeReach = false;
      }
      return events;
    },
  };
  return driver;
}
