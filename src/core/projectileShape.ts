/** What flies for a ranged attack. `orb` is magic (drawn as glow only). */
export type ProjectileShape = 'arrow' | 'bolt' | 'javelin' | 'rock' | 'dart' | 'dagger' | 'axe' | 'orb';

/** Deterministic choice of what flies, by the weapon's or attack's name (monsters: a generic arrow or rock by attack name). */
export function projectileShapeFor(name: string): Exclude<ProjectileShape, 'orb'> {
  const n = name.toLowerCase();
  if (/crossbow|bolt/.test(n)) return 'bolt';
  if (/dagger|knife|dirk|shiv/.test(n)) return 'dagger';
  if (/axe|hatchet|hammer|cleaver/.test(n)) return 'axe';
  if (/javelin|spear|trident|harpoon/.test(n)) return 'javelin';
  if (/sling|stone|rock|boulder|pebble/.test(n)) return 'rock';
  if (/dart|blowgun|needle|spine|quill/.test(n)) return 'dart';
  return 'arrow';
}
