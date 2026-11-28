import type { ThemeId } from '../core/types';

/**
 * Flavour groups for a theme: a leader and the monsters that like to follow it. A template only steers the group
 * picker (its members get a large weight bonus when they are among the picker's candidates); it never adds a
 * monster the room budget or the floor's cast would not allow, so where it does not fit the generic rule applies.
 * Every id must be a monster of that theme (src/data/monsters*); the encounter tests check it.
 */
export interface EncounterTemplate {
  leader: string;
  /** Followers and supports, any order; repeats are allowed (a follower of the pack kind is picked again freely). */
  members: string[];
}

export const ENCOUNTER_TEMPLATES: Partial<Record<ThemeId, EncounterTemplate[]>> = {
  warrens: [
    { leader: 'goblin_warrior', members: ['goblin_minion', 'wolf'] },
    { leader: 'hobgoblin_warrior', members: ['goblin_warrior', 'goblin_minion'] },
    { leader: 'goblin_boss', members: ['goblin_warrior', 'goblin_minion', 'wolf'] },
    { leader: 'worg', members: ['goblin_warrior', 'wolf'] },
  ],
  crypt: [
    { leader: 'ghoul', members: ['zombie', 'skeleton'] },
    { leader: 'zombie', members: ['skeleton'] },
    { leader: 'specter', members: ['shadow'] },
  ],
  depths: [
    { leader: 'bugbear_warrior', members: ['skeleton'] },
    { leader: 'giant_spider', members: ['skeleton'] },
  ],
  forest: [
    { leader: 'goblin_warrior', members: ['goblin_minion', 'wolf'] },
    { leader: 'dryad', members: ['wolf', 'satyr'] },
    { leader: 'worg', members: ['goblin_warrior', 'wolf'] },
  ],
};

export function templatesFor(theme: ThemeId): EncounterTemplate[] {
  return ENCOUNTER_TEMPLATES[theme] ?? [];
}
