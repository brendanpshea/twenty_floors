/**
 * Summon Aid for stock monsters, behind a switch (docs/SUMMONS.md). The generic feature is `MonsterDef.features.summonAid`; this table lets a
 * test or a later "Summoner" boss kit give it to an existing stat block without editing the data file. Off by default: with `enabled` false no
 * stock monster calls allies, so every existing fight is unchanged.
 */
export interface SummonAidDef {
  trigger: 'bloodied' | 'start';
  template: string;
  level: number;
  concentration: boolean;
  name?: string;
}

export const SUMMON_AID: { enabled: boolean; byDef: Record<string, SummonAidDef> } = {
  enabled: false,
  byDef: {
    // The bugbear boss and elite: when bloodied it calls ONE fey spirit (a Glimmer Spirit at level 4: AC 16, 40 hit points, two force strikes) and holds it by concentration.
    bugbear_stalker: { trigger: 'bloodied', template: 'glimmer', level: 4, concentration: true, name: 'Fey Hound' },
    bugbear_warrior: { trigger: 'bloodied', template: 'glimmer', level: 3, concentration: true, name: 'Fey Hound' },
  },
};
