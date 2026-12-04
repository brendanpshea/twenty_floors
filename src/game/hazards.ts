import { HAZARD_TUNING, isOpenHazard, slimeDc, slimeDice, iceColdDice, iceEscapeDc, noticeDc, ventDc, ventDice, type FloorHazards, type PlacedHazard } from '../core/hazards';
import type { Rng } from '../core/rng';
import type { Creature, GameEvent, GridPos, HazardView } from '../core/types';
import { fallDice, heroTrapSense, rollTrapDice } from '../rules';
import { cellDistance } from './fog';
import type { FloorState, SessionCtx } from './floorState';
import { isSeen } from './floorState';
import { plainDamage } from './traps';

/**
 * Floor hazards in play (src/core/hazards.ts): what the player sees of them (vents always, cracked tiles and thin ice only once noticed),
 * noticing them (passive Perception or Investigation against the notice DC), and thin ice giving way under the hero while exploring.
 * The rules inside a fight are in src/rules/combat.ts; the renderer's side is src/render/hazards.ts.
 */

export function hazardsOf(state: FloorState): FloorHazards | undefined {
  return state.nav.hazards;
}

/** What the renderer is showing of each hazard: the animation has not always caught up with the engine, so the game keeps its own picture. */
export interface HazardVisuals {
  /** Vents glowing now (they erupt at the start of the next round). */
  primed: Set<string>;
  /** Tiles shown collapsed and ice shown broken. */
  gone: Set<string>;
  /** The view last pushed for each hazard (a JSON key), so only changes go to the renderer. */
  shown: Map<string, string>;
}

export function newHazardVisuals(): HazardVisuals {
  return { primed: new Set(), gone: new Set(), shown: new Map() };
}

/** The view a hazard should have now, or null when the hero cannot see it. */
function viewOf(state: FloorState, hz: FloorHazards, h: PlacedHazard): HazardView | null {
  if (!isSeen(state, h.pos)) return null;
  const vis = state.hazardVis;
  if (h.kind === 'vent') return { kind: 'vent', element: h.element ?? 'fire', primed: vis.primed.has(h.id), label: h.label };
  if (h.kind === 'slime') return { kind: 'slime', label: h.label, ...(h.patch !== undefined ? { patch: h.patch } : {}) };
  if (vis.gone.has(h.id)) return { kind: h.kind, gone: true, label: h.label, ...(h.patch !== undefined ? { patch: h.patch } : {}) };
  return hz.spotted.has(h.id) ? { kind: h.kind, label: h.label } : null;
}

/** Push the current look of every hazard to the renderer (only what changed). */
export function syncHazards(ctx: SessionCtx): void {
  const { state, deps } = ctx;
  const hz = hazardsOf(state);
  const r = deps.renderer;
  if (!hz || !r.setHazard) return;
  for (const h of hz.list) {
    const view = viewOf(state, hz, h);
    const key = view ? JSON.stringify(view) : '';
    if ((state.hazardVis.shown.get(h.id) ?? '') === key) continue;
    if (view) {
      r.setHazard(h.id, h.pos, view);
      state.hazardVis.shown.set(h.id, key);
    } else {
      r.removeHazard?.(h.id);
      state.hazardVis.shown.delete(h.id);
    }
  }
}

/** After a snapshot is restored (or the floor is entered): tiles already collapsed are shown as pits. */
export function seedHazardVisuals(state: FloorState): void {
  const hz = hazardsOf(state);
  state.hazardVis = newHazardVisuals();
  if (hz) for (const id of hz.gone) state.hazardVis.gone.add(id);
}

/**
 * The hero's one chance to notice each hidden cracked tile or patch of thin ice that has come within range in line of sight: passive
 * Perception or Investigation (the better) against the notice DC, made once per hazard. No roll: the passive score is the check.
 */
export function detectHazards(ctx: SessionCtx): void {
  const { state, deps } = ctx;
  const hz = hazardsOf(state);
  if (!hz || state.player.dead) return;
  const sense = heroTrapSense(state.pc);
  const dc = noticeDc(state.depth);
  const found: PlacedHazard[] = [];
  for (const h of hz.list) {
    if (isOpenHazard(h) || hz.checked.has(h.id) || hz.gone.has(h.id)) continue;
    if (cellDistance(state.player.pos, h.pos) > HAZARD_TUNING.detectRange || !state.nav.hasLineOfSight(state.player.pos, h.pos)) continue;
    hz.checked.add(h.id);
    if (sense.passive >= dc) {
      hz.spotted.add(h.id);
      found.push(h);
    }
  }
  const first = found[0];
  if (!first) return;
  const many = found.length > 1;
  const label = first.label;
  ctx.say(`You spot ${many ? `${found.length} patches of ${label}` : `${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${label}`} (${sense.skill} ${sense.passive} vs DC ${dc}).`);
  deps.renderer.floatText(first.pos, first.kind === 'thinIce' ? 'Thin ice!' : 'Cracked floor!', 'info');
  deps.audio.play('uiConfirm');
  ctx.hint({
    id: first.kind === 'thinIce' ? 'thinIce' : 'crackedFloor',
    kind: 'concept',
    text: first.kind === 'thinIce' ? 'Thin ice: it breaks under anyone who stops on it. Walk around it, or shove an enemy onto it.' : 'Cracked floor: it gives way under a big creature or anyone shoved onto it. Walk around it, or shove an enemy onto it.',
  });
  syncHazards(ctx);
}

/** One line for the hover text over a hazard the hero can see; null when there is nothing to say. */
export function hazardInfoAt(state: FloorState, p: GridPos): string | null {
  const hz = hazardsOf(state);
  const h = hz?.anyAt(p);
  if (!hz || !h || !isSeen(state, p)) return null;
  const depth = state.depth;
  if (h.kind === 'vent') {
    const element = h.element === 'cold' ? 'cold' : 'fire';
    return `${cap(h.label)}: it glows the round before it erupts, hitting its cell and the cells around it in a fight (Dex DC ${ventDc(depth)}, ${ventDice(depth)}d6 ${element}, half on a save).`;
  }
  if (h.kind === 'slime') return `${cap(h.label)}: difficult terrain. Stepping onto it or starting a turn in it burns: Dex DC ${slimeDc(depth)}, ${slimeDice(depth)}d10 acid, half on a save. Fliers and oozes are unharmed.`;
  if (!hz.spotted.has(h.id)) return null;
  if (hz.gone.has(h.id)) return h.kind === 'crack' ? 'A pit where the floor gave way.' : 'Open, freezing water.';
  if (h.kind === 'crack') return `${cap(h.label)}: gives way under a Large creature or anyone shoved onto it (a fall: ${fallDice(depth, 'fall')}d6).`;
  return `${cap(h.label)}: breaks under anyone who stops on it: Restrained in freezing water (${iceColdDice(depth)}d6 cold a turn; Strength (Athletics) DC ${iceEscapeDc(depth)} to climb out).`;
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The hero (or a companion) ends a step on thin ice while exploring: it breaks. Out of a fight there is no turn to spend climbing out,
 * so the creature wades out at once; it takes one dose of the freezing water (the fairness clamp of traps: never down to 0 from full).
 * Returns true when the hero died.
 */
export async function iceUnderfoot(ctx: SessionCtx, play: (events: readonly GameEvent[]) => Promise<void>, victim: Creature): Promise<boolean> {
  const { state } = ctx;
  const hz = hazardsOf(state);
  if (!hz || hz.fragileAt(victim.pos) !== 'thinIce') return false;
  const h = hz.breakAt(victim.pos) as PlacedHazard;
  const rng: Rng = state.trapRng.fork(`ice:${h.id}`);
  const events: GameEvent[] = [{ type: 'hazardFx', fx: 'iceBreak', ids: [h.id], at: { x: h.pos.x, y: h.pos.y }, creatureId: victim.id }];
  events.push({ type: 'log', text: `${victim.name} crashes through the ${h.label} into freezing water!` });
  const full = victim.hp >= victim.maxHp;
  const amount = rollTrapDice(rng, `${iceColdDice(state.depth)}d6`);
  plainDamage(victim, amount, 'cold', events, full);
  events.push({ type: 'log', text: `${victim.name} wades out, numbed.` });
  await play(events);
  state.shownHp.clear();
  state.shownDead.clear();
  if (victim.id === 'player' && (state.player.hp <= 0 || state.player.dead)) {
    ctx.finish({ type: 'dead', killedBy: 'Thin ice' });
    return true;
  }
  ctx.hud();
  return false;
}
