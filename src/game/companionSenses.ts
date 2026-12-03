import { HAZARD_TUNING, isOpenHazard, noticeDc } from '../core/hazards';
import type { CompanionDef } from '../core/types';
import { DETECT_RANGE, trapDefOf, scoutExtra } from '../rules';
import { abilityMod } from '../rules/util';
import { cellDistance } from './fog';
import type { SessionCtx } from './floorState';
import { hazardsOf, syncHazards } from './hazards';
import { showTrap } from './traps';

/**
 * What the companion notices on its own: hidden traps, cracked floor and thin ice (its passive Perception against the same DCs the
 * hero faces, once per thing, from where it stands, in line of sight), and monster groups before they notice the party (Scout).
 * What it spots is shown to the hero too, and it says so (see src/game/barks.ts).
 */

/** The companion's passive Perception: printed on its stat block, else 10 + Wisdom modifier. */
export function companionPassive(def: CompanionDef): number {
  return def.base.passivePerception ?? 10 + abilityMod(def.base.abilities.wis);
}

/** Extra scouting cells the companion's senses add (same rule as the hero's, from its own passive Perception). */
export function companionScoutExtra(ctx: SessionCtx): number {
  const rt = ctx.state.companion;
  if (!rt || rt.dispersed || ctx.state.mode !== 'explore') return 0;
  return scoutExtra(companionPassive(rt.def));
}

/** Called whenever the hero's cell changes: the companion's one look at each hidden trap and hazard near it. */
export function companionLook(ctx: SessionCtx): void {
  const { state, deps } = ctx;
  const rt = state.companion;
  if (!rt || rt.dispersed || rt.creature.dead || state.player.dead || state.mode !== 'explore') return;
  const passive = companionPassive(rt.def);
  const at = rt.creature.pos;
  const name = rt.creature.name;
  for (const t of state.traps) {
    const id = `trap:${t.id}`;
    if (t.spotted || t.spent || state.companionLooked.has(id)) continue;
    if (cellDistance(at, t.pos) > DETECT_RANGE || !state.nav.hasLineOfSight(at, t.pos)) continue;
    state.companionLooked.add(id);
    const dc = trapDefOf(t).detectDc;
    if (passive < dc) continue;
    t.spotted = true;
    const spoke = ctx.barks?.say('spotTrap', { key: id }) ?? false;
    if (!spoke) ctx.say(`${name} spots a ${t.name.toLowerCase()} (Perception ${passive} vs DC ${dc}).`);
    showTrap(ctx, t);
    deps.renderer.floatText(t.pos, 'Trap!', 'info');
    deps.audio.play('uiConfirm');
  }
  const hz = hazardsOf(state);
  if (!hz) return;
  const dc = noticeDc(state.depth);
  for (const h of hz.list) {
    const id = `haz:${h.id}`;
    if (h.kind === 'slime') {
      // Slime is in plain sight: the companion warns once for each patch, when it comes into view nearby.
      const patch = `haz:slime:${h.patch ?? 0}`;
      if (state.companionLooked.has(patch) || cellDistance(at, h.pos) > HAZARD_TUNING.detectRange + 2 || !state.nav.hasLineOfSight(at, h.pos)) continue;
      state.companionLooked.add(patch);
      const spoke = ctx.barks?.say('spotSlime', { key: patch }) ?? false;
      if (!spoke) ctx.say(`${name} points out the ${h.label}: it burns.`);
      continue;
    }
    if (isOpenHazard(h) || hz.spotted.has(h.id) || hz.gone.has(h.id) || state.companionLooked.has(id)) continue;
    if (cellDistance(at, h.pos) > HAZARD_TUNING.detectRange || !state.nav.hasLineOfSight(at, h.pos)) continue;
    state.companionLooked.add(id);
    if (passive < dc) continue;
    hz.spotted.add(h.id);
    const spoke = ctx.barks?.say(h.kind === 'thinIce' ? 'spotIce' : 'spotCrack', { key: id }) ?? false;
    if (!spoke) ctx.say(`${name} spots ${/^[aeiou]/i.test(h.label) ? 'an' : 'a'} ${h.label} (Perception ${passive} vs DC ${dc}).`);
    deps.renderer.floatText(h.pos, h.kind === 'thinIce' ? 'Thin ice!' : 'Cracked floor!', 'info');
    deps.audio.play('uiConfirm');
    syncHazards(ctx);
  }
}
