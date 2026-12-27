/** "goblins" from "Goblin", "swarms of rats" from "Swarm of Rats", "harpies", "wolves". */
export function pluralName(name: string): string {
  const s = name.toLowerCase();
  const of = s.indexOf(' of ');
  if (of > 0) return pluralName(s.slice(0, of)) + s.slice(of);
  if (/(spawn|erinyes)$/.test(s)) return s;
  if (/fungus$/.test(s)) return s.replace(/us$/, 'i');
  if (/[^aeiou]y$/.test(s)) return `${s.slice(0, -1)}ies`;
  if (/(^|[^u])man$/.test(s)) return `${s.slice(0, -3)}men`;
  if (/(el|ol|ar|r)f$/.test(s)) return `${s.slice(0, -1)}ves`;
  if (/(s|x|z|ch|sh)$/.test(s)) return `${s}es`;
  return `${s}s`;
}

/** Creature types with hands to carry a thing or kick one. */
export const HANDED_TYPES: readonly string[] = ['humanoid', 'giant', 'fiend', 'fey', 'undead', 'celestial'];
