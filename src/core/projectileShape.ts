/**
 * What flies for a ranged attack, chosen deterministically from the weapon's or attack's name (and, for a few, the shooter and
 * the damage element). One table of rules, first match wins. `orb` is magic (drawn as glow only).
 *
 * Shapes beyond the plain weapon ones: `arrowS` (shortbow, green fletching), `arrowG` (crude goblin arrow), `shot` (pistol or musket
 * ball), `glob` (web), `spit` (acid), `shard` (bone), `feather` (harpy), `spike` (manticore tail, thrown in a volley),
 * `boulder` (giant's rock) and `flame` (a small fire bolt).
 */
export type ProjectileShape =
  | 'arrow' | 'arrowS' | 'arrowG' | 'bolt' | 'javelin' | 'rock' | 'dart' | 'dagger' | 'axe' | 'orb'
  | 'shot' | 'glob' | 'spit' | 'shard' | 'feather' | 'spike' | 'boulder' | 'flame';

export interface ProjectileSpec {
  shape: ProjectileShape;
  /** A volley of this many (min, max); the count within it comes from the attack roll. */
  volley?: readonly [number, number];
}

/** Rules in order. A name that matches none of them is not "mapped" (the tests list those). */
const RULES: readonly (readonly [RegExp, ProjectileSpec])[] = [
  // A bow or crossbow first: a runed bow's name carries its spell ("Runed Longbow of Ice Knife", "... of Fire Bolt").
  [/crossbow|quarrel/, { shape: 'bolt' }],
  [/shortbow|short bow/, { shape: 'arrowS' }],
  [/bow\b/, { shape: 'arrow' }],
  [/web|\bnet\b|rope|entangl/, { shape: 'glob' }],
  [/acid|spit|\booze\b|slime/, { shape: 'spit' }],
  [/pistol|musket|firearm|blunderbuss|bullet/, { shape: 'shot' }],
  [/boulder|rock launch|trash lob|\blob\b|catapult/, { shape: 'boulder' }],
  [/sling|stone|pebble/, { shape: 'rock' }],
  [/tail spike|hail of|thorn|quill|spine/, { shape: 'spike', volley: [3, 6] }],
  [/bone|ribs?\b|shard|skull/, { shape: 'shard' }],
  [/feather|talon/, { shape: 'feather' }],
  [/dagger|knife|dirk|shiv/, { shape: 'dagger' }],
  [/javelin|spear|trident|harpoon/, { shape: 'javelin' }],
  [/axe|hatchet|hammer|cleaver|anchor|thrower/, { shape: 'axe' }],
  [/dart|blowgun|needle|venom/, { shape: 'dart' }],
  [/fiery|hurl flame|\bfire ?bolt|ember|\bimp\b/, { shape: 'flame' }],
  [/arrow/, { shape: 'arrow' }],
  // Magic that is not a spell action: bolts, rays, bursts, curses, gazes, thunder.
  [/bolt|ray\b|burst|wisp|blast|beam|missile|curse|gaze|storm|thunder|lightning|radiant|necrotic|force|poison|cold|frost|ice|flame|fire|energy/, { shape: 'orb' }],
];

/** The explicit rule for a name, or undefined when no rule names it. */
export function projectileRule(name: string): ProjectileSpec | undefined {
  const n = name.toLowerCase();
  for (const [re, spec] of RULES) if (re.test(n)) return spec;
  return undefined;
}

/** Monsters whose arrows are crude (dark shaft, ragged fletching). */
const CRUDE_SHOOTER = /^(goblin|orc|bugbear|kobold|gnoll)/;

/**
 * What flies. `shooter` is the monster definition id (goblins and their kin shoot crude arrows); `element` is the damage element
 * of a non-weapon shot (fire becomes a fire bolt, acid a spit, other magic stays a plain orb). Unknown names fly as an arrow.
 */
export function projectileSpecFor(name: string, shooter = '', element = 'physical'): ProjectileSpec {
  let spec = projectileRule(name) ?? { shape: 'arrow' as const };
  if (spec.shape === 'orb') {
    if (element === 'fire') spec = { shape: 'flame' };
    else if (element === 'acid') spec = { shape: 'spit' };
  } else if ((spec.shape === 'arrow' || spec.shape === 'arrowS') && CRUDE_SHOOTER.test(shooter)) spec = { shape: 'arrowG' };
  return spec;
}

/** Shape only, for callers that do not need the volley. */
export function projectileShapeFor(name: string, shooter = '', element = 'physical'): ProjectileShape {
  return projectileSpecFor(name, shooter, element).shape;
}

/** Spikes in a volley: `lo..hi` picked by the attack roll, so a replayed fight shows the same volley. */
export function volleyCount(spec: ProjectileSpec, d20: number): number {
  if (!spec.volley) return 1;
  const [lo, hi] = spec.volley;
  return lo + (Math.abs(d20) % (hi - lo + 1));
}
