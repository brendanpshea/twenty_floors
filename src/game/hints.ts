import { inputText, tapWord, usesPointer } from '../input/device';
import type { GameUi, HelpMode, HintRequest, HudModel } from '../core/types';
import type { FloorState } from './floorState';
import { samePos } from './floorState';
import type { Prefs } from './prefs';

/** What a hint rule can look at. */
export interface HintContext {
  model: HudModel;
  state: FloorState;
  /** An adjacent enemy stands by a drop or lava with a decent chance to be shoved in (guided concept hint). */
  edgeShove: boolean;
}

export interface HintDef {
  id: string;
  /** 'control' hints show in both modes; 'concept' hints only in guided mode. */
  kind: 'control' | 'concept';
  /** True for hints about fighting: only these may show (or stay up) during combat; the rest are exploration tips. */
  combat?: boolean;
  text: (c: HintContext) => string;
  anchor?: HintRequest['anchor'] | ((c: HintContext) => HintRequest['anchor']);
  title?: string;
  /** Is this the moment? */
  when: (c: HintContext) => boolean;
  /** Did the player do the thing? Then the hint is taken away. */
  done: (c: HintContext) => boolean;
}

const inCombatTurn = (c: HintContext): boolean => c.model.mode === 'combat' && c.model.combat?.playerTurn === true;
const exploring = (c: HintContext): boolean => c.model.mode === 'explore' && c.state.mode === 'explore';
const actionChosen = (c: HintContext): boolean => c.model.actions.some((a) => a.selected) || c.model.combat?.actionAvailable === false;
const seenEnemy = (c: HintContext): boolean => c.state.monsters.some((m) => !m.creature.dead && m.creature.hp > 0 && c.state.entityVisible.get(m.creature.id) === true);
/** Hints that are not about fighting are hidden while a fight is on, so the top of the screen stays free for the off-screen enemy arrows. */
export function hintAllowedNow(def: Pick<HintDef, 'combat'>, inCombat: boolean): boolean {
  return !inCombat || def.combat === true;
}
const pct = (n: number): string => `${Math.round(n * 100)}%`;

export const HINTS: HintDef[] = [
  // ------------------------------------------------------------------ controls (both modes)
  {
    id: 'move',
    kind: 'control',
    text: () => (usesPointer() ? 'Click a tile or press W A S D to walk. Drag to look, scroll to zoom.' : 'Tap a tile to walk. Drag to look. Pinch to zoom.'),
    anchor: 'center',
    when: (c) => exploring(c) && samePos(c.state.player.pos, c.state.plan.entrance),
    done: (c) => !samePos(c.state.player.pos, c.state.plan.entrance),
  },
  {
    id: 'enemyInView',
    kind: 'control',
    text: () => `Enemy in view. ${tapWord()} it for details.`,
    anchor: 'center',
    when: (c) => exploring(c) && seenEnemy(c),
    done: (c) => c.state.targetId !== null || c.state.mode === 'combat',
  },
  {
    id: 'firstTurn',
    kind: 'control',
    combat: true,
    text: () => 'Lit tiles are where you can walk. Pick an action, then a target.',
    anchor: 'actionBar',
    when: (c) => inCombatTurn(c),
    done: (c) => actionChosen(c) || !inCombatTurn(c),
  },
  {
    id: 'endTurn',
    kind: 'control',
    combat: true,
    text: () => 'Done? End Turn.',
    anchor: 'endTurn',
    when: (c) => inCombatTurn(c) && c.model.combat?.actionAvailable === false,
    done: (c) => !inCombatTurn(c),
  },
  {
    id: 'restSite',
    kind: 'control',
    text: () => 'A campfire. Walk next to it to heal fully, once.',
    anchor: 'center',
    when: (c) => exploring(c) && c.state.restSpotted,
    done: (c) => c.state.restSites.some((r) => r.used) || c.state.mode === 'combat',
  },
  {
    id: 'chest',
    kind: 'control',
    text: () => (usesPointer() ? 'A chest. Click it, or walk next to it and press F.' : 'A chest. Walk next to it to open.'),
    anchor: 'center',
    when: (c) => exploring(c) && c.state.chests.some((ch) => !ch.opened && c.state.entityVisible.get(ch.id) === true),
    done: (c) => c.state.chests.some((ch) => ch.opened) || c.state.mode === 'combat',
  },
  {
    id: 'companionStance',
    kind: 'control',
    text: () => 'Your companion acts alone. Stance sets how it fights.',
    anchor: 'companion',
    when: (c) => exploring(c) && c.model.companion !== undefined,
    done: (c) => c.state.mode === 'combat',
  },
  // ------------------------------------------------------------------ concepts (guided mode)
  {
    id: 'hitChance',
    kind: 'concept',
    combat: true,
    text: (c) => `${pct(c.model.target?.hitChance ?? 0)} chance to hit this target.`,
    anchor: 'target',
    when: (c) => inCombatTurn(c) && c.model.target?.hitChance !== undefined,
    done: (c) => !inCombatTurn(c) || c.model.target?.hitChance === undefined,
  },
  {
    id: 'bonusAction',
    kind: 'concept',
    combat: true,
    text: () => 'Second Wind is a bonus action. Use it alongside your action.',
    anchor: { actionId: 'second_wind' },
    when: (c) => inCombatTurn(c) && c.model.combat?.bonusAvailable === true && c.model.actions.some((a) => a.id === 'second_wind' && a.enabled),
    done: (c) => !inCombatTurn(c),
  },
  {
    id: 'lowHp',
    kind: 'concept',
    combat: true,
    text: () => 'Badly hurt. Drink a potion or use Second Wind.',
    anchor: (c) => ({ actionId: c.model.actions.find((a) => a.id.startsWith('drink_') && a.enabled)?.id ?? 'second_wind' }),
    when: (c) => inCombatTurn(c) && c.model.player.hp * 2 < c.model.player.maxHp,
    done: (c) => !inCombatTurn(c) || c.model.player.hp * 2 >= c.model.player.maxHp,
  },
  {
    id: 'shortRestHurt',
    kind: 'concept',
    text: () => 'Hurt, and nothing near. A short rest heals some.',
    anchor: 'rest',
    when: (c) => exploring(c) && c.model.canShortRest && c.model.player.hp * 10 < c.model.player.maxHp * 7 && !samePos(c.state.player.pos, c.state.plan.entrance),
    done: (c) => !exploring(c) || !c.model.canShortRest,
  },
  {
    id: 'shove',
    kind: 'concept',
    combat: true,
    text: () => 'Enemy at an edge. Shove can push it off for heavy damage.',
    anchor: { actionId: 'shove' },
    when: (c) => inCombatTurn(c) && c.edgeShove,
    done: (c) => !inCombatTurn(c) || c.model.actions.some((a) => a.id === 'shove' && a.selected),
  },
  {
    id: 'cover',
    kind: 'concept',
    combat: true,
    text: (c) => `${c.model.target?.cover === 5 ? 'Three-quarters' : 'Half'} cover: +${c.model.target?.cover} Armor Class.`,
    anchor: 'target',
    when: (c) => inCombatTurn(c) && (c.model.target?.cover ?? 0) > 0,
    done: (c) => !inCombatTurn(c) || (c.model.target?.cover ?? 0) === 0,
  },
  {
    id: 'role',
    kind: 'concept',
    combat: true,
    text: (c) =>
      c.model.target?.tactic === 'archer'
        ? 'Archers shoot from range. Close in or break line of sight.'
        : c.model.target?.tactic === 'caster'
          ? 'Casters are fragile but dangerous. Reach them first.'
          : c.model.target?.tactic === 'controller'
            ? 'Controllers hide behind their allies and hold, blind or bless from afar. Reach them: a hit can break their spell.'
            : 'Leaders strengthen nearby monsters. Kill them early.',
    anchor: 'target',
    when: (c) => c.model.target !== undefined && ['archer', 'caster', 'controller', 'leader'].includes(c.model.target.tactic ?? ''),
    done: (c) => c.model.target === undefined,
  },
  {
    id: 'lastStand',
    kind: 'concept',
    combat: true,
    text: () => 'Last Stand: you survived at 1 HP. It returns next floor.',
    anchor: 'player',
    when: (c) => c.state.noticed.has('lastStand'),
    done: () => false,
  },
  {
    id: 'regeneration',
    kind: 'concept',
    combat: true,
    text: () => 'Regenerates each turn. Fire or acid stops it for a turn.',
    anchor: 'target',
    when: (c) => c.model.target !== undefined && c.state.monsters.some((m) => !m.creature.dead && m.creature.name === c.model.target?.name && (m.creature.regenStoppedBy?.length ?? 0) > 0),
    done: (c) => c.model.target === undefined,
  },
  {
    id: 'boss',
    kind: 'concept',
    text: () => 'Floor boss. Defeat it to open the stairs.',
    anchor: 'center',
    when: (c) => c.state.monsters.some((m) => m.boss && !m.creature.dead && c.state.entityVisible.get(m.creature.id) === true),
    done: (c) => c.state.mode === 'combat',
  },
];

/**
 * Decides when a hint may be shown: one at a time, once per device, never while enemies are acting, a gap between
 * hints, not at all once tips are off, and concept hints only in guided mode. Hints go away when the player does the thing.
 */
export class HintDirector {
  private showing: { def: HintDef; id: string } | null = null;
  private lastShown = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly ui: GameUi,
    private readonly prefs: Prefs,
    private readonly mode: () => HelpMode,
    private readonly now: () => number,
    private readonly gapMs = 4000,
  ) {}

  /** The id of the hint on screen, if any. */
  get current(): string | null {
    return this.showing?.id ?? null;
  }

  /** Called with fresh state: take away a hint whose thing was done, then offer the first hint that fits the moment. */
  update(c: HintContext, quiet: boolean): void {
    const inCombat = c.model.mode === 'combat';
    if (this.showing && (this.showing.def.done(c) || !hintAllowedNow(this.showing.def, inCombat))) this.clear(this.showing.id);
    if (quiet || this.showing || this.prefs.tipsOff()) return;
    if (this.now() - this.lastShown < this.gapMs) return;
    const guided = this.mode() === 'guided';
    for (const def of HINTS) {
      if (def.kind === 'concept' && !guided) continue;
      if (!hintAllowedNow(def, inCombat)) continue;
      if (this.prefs.hintSeen(def.id) || !def.when(c)) continue;
      this.show(def, c);
      return;
    }
  }

  private show(def: HintDef, c: HintContext): void {
    const anchor = typeof def.anchor === 'function' ? def.anchor(c) : def.anchor;
    const req: HintRequest = { id: def.id, text: def.text(c) };
    if (def.title) req.title = def.title;
    if (anchor !== undefined) req.anchor = anchor;
    this.prefs.markHint(def.id);
    this.showing = { def, id: def.id };
    this.lastShown = this.now();
    this.ui.showHint(req, (result) => {
      if (this.showing?.id === def.id) this.showing = null;
      if (result === 'tipsOff') this.prefs.setTipsOff(true);
    });
  }

  /** Show a one-off hint that does not come from the state rules (the hub's). Same filters apply. */
  offer(def: { id: string; kind: 'control' | 'concept'; text: string; anchor?: HintRequest['anchor'] }, ignoreGap = false): boolean {
    if (this.prefs.tipsOff() || this.prefs.hintSeen(def.id)) return false;
    // A one-off that must be seen (the lock, as it is about to open) replaces whatever hint is up; others wait their turn.
    if (this.showing && ignoreGap) this.clear(this.showing.id);
    if (this.showing) return false;
    if (def.kind === 'concept' && this.mode() !== 'guided') return false;
    if (!ignoreGap && this.now() - this.lastShown < this.gapMs) return false;
    this.prefs.markHint(def.id);
    this.showing = { def: { id: def.id, kind: def.kind, text: () => def.text, when: () => true, done: () => false }, id: def.id };
    this.lastShown = this.now();
    const req: HintRequest = { id: def.id, text: inputText(def.text) };
    if (def.anchor !== undefined) req.anchor = def.anchor;
    this.ui.showHint(req, (result) => {
      if (this.showing?.id === def.id) this.showing = null;
      if (result === 'tipsOff') this.prefs.setTipsOff(true);
    });
    return true;
  }

  clear(id: string): void {
    if (this.showing?.id !== id) return;
    this.showing = null;
    this.ui.clearHint(id);
  }

  /** Forget the hint on screen without telling the UI (the floor changed). */
  reset(): void {
    if (this.showing) this.ui.clearHint(this.showing.id);
    this.showing = null;
  }
}
