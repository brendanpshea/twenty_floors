import type { CombatApi, Creature, Renderer3D } from '../core/types';
import type { FloorState } from './floorState';

/**
 * The small badges over attackable objects (src/core/objects.ts) and over a boss bound to anchors, so they read at a glance:
 * a hatching one shows its countdown on itself, a sealed one a padlock, an anchor a teal gem and its boss the same gem while any anchor stands.
 * Volatile objects carry none (their glow and the blast preview say it) and a hidden spawner nothing at all: it must look like plain dressing.
 */

/** The badge of an object ('hatch:3', 'hatch:!', 'seal', 'anchor'), or null. `left` is a hatching object's countdown in a fight. */
export function objectBadge(o: Creature, left?: number): string | null {
  if (o.dead || o.hp <= 0 || !o.object) return null;
  switch (o.object.cls) {
    case 'hatching':
      return left === undefined ? 'hatch:!' : `hatch:${Math.max(1, left)}`;
    case 'sealed':
      return 'seal';
    case 'anchor':
      return 'anchor';
    default:
      return null;
  }
}

/** Push every object's badge (and the anchored boss's) to the renderer. Cheap: the renderer ignores a badge that has not changed. */
export function syncObjectMarks(state: FloorState, combat: CombatApi | null, renderer: Pick<Renderer3D, 'setEntityState'>): void {
  if (state.objects.length === 0) return;
  const inFight = state.mode === 'combat' && combat !== null;
  const bosses = new Set<string>();
  for (const o of state.objects) {
    const c = o.creature;
    renderer.setEntityState(c.id, { badge: objectBadge(c, inFight ? combat?.hatchLeft?.(c.id) : undefined) });
    if (c.object?.cls === 'anchor' && c.object.bossId && !c.dead && c.hp > 0) bosses.add(c.object.bossId);
  }
  for (const m of state.monsters) {
    if (!bosses.has(m.creature.defId)) continue;
    const boon = inFight ? combat?.anchorBoonOf?.(m.creature.id) : undefined;
    renderer.setEntityState(m.creature.id, { badge: boon && boon.standing > 0 && !m.creature.dead ? 'anchor' : null });
  }
}
