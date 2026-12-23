/** Mock data for the UI preview page (dev/ui-preview.html). Not used by the game. */
import type {
  FeatOffer,
  HubItemNote,
  ItemComparison,
  CompanionInfo,
  HubModel,
  HudInitiativeEntry,
  HudModel,
  ItemDef,
} from '../core/types';
import { GENERAL_FEATS } from '../data/feats';

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------

const baseLog = [
  'You descend into the Forgotten Crypt.',
  'Dust drifts down from the vaulted ceiling.',
  'You hear scratching behind the sealed door.',
  'The door grinds open. Goblins!',
  'Initiative: Hero 18, Goblin Boss 15, Goblin Archer 12, Goblin 9.',
  'Round 1.',
  'Hero moves 4 cells.',
  'Hero attacks Goblin with Longsword: 17 vs AC 15, hit! 9 slashing damage.',
  'Goblin dies.',
  'Goblin Boss attacks Hero with Scimitar: 11 vs AC 18, miss.',
  'Goblin Archer shoots Hero with Shortbow: 20 vs AC 18, hit! 5 piercing damage.',
  'Round 2.',
  'Hero uses Second Wind and recovers 8 hit points.',
  'Hero attacks Goblin Boss with Longsword: 22 vs AC 17, critical hit! 17 slashing damage.',
  'Goblin Boss is bloodied.',
  'Goblin Boss attacks Hero with Scimitar: 18 vs AC 18, hit! 6 slashing damage.',
  'Goblin Archer shoots Hero with Shortbow: 9 vs AC 18, miss.',
  'Round 3.',
  'Hero throws a Javelin at Goblin Archer: 14 vs AC 15, miss.',
  'Goblin Boss attacks Hero with Scimitar: 7 vs AC 18, miss.',
  'Goblin Archer shoots Hero with Shortbow: 19 vs AC 18, hit! 4 piercing damage.',
  'Round 4.',
  'Hero attacks Goblin Boss with Longsword: 12 vs AC 17, miss.',
  'Hero takes the Dodge action.',
  'Goblin Boss attacks Hero with Scimitar at disadvantage: 10 vs AC 18, miss.',
  'Goblin Archer shoots Hero with Shortbow at disadvantage: 8 vs AC 18, miss.',
  'Round 5.',
  'Hero dashes toward the archer.',
  'A torch gutters out somewhere in the dark.',
];

export function exploreHud(): HudModel {
  return {
    mode: 'explore',
    floor: { depth: 2, themeName: 'The Forgotten Crypt' },
    player: {
      name: 'Aldric',
      level: 2,
      className: 'Fighter',
      hp: 14,
      maxHp: 22,
      tempHp: 0,
      ac: 18,
      conditions: [],
      resources: [{ name: 'Second Wind', current: 1, max: 1 }],
    },
    actions: [
      { id: 'longsword', name: 'Longsword', description: 'Melee attack: +5 to hit, 1d8+3 slashing damage.', icon: 'melee', itemId: 'longsword', cost: 'action', enabled: true, selected: false },
      { id: 'javelin', name: 'Javelin', description: 'Thrown attack, range 6 cells: +5 to hit, 1d6+3 piercing damage.', icon: 'thrown', itemId: 'javelin', cost: 'action', enabled: true, selected: false, usesLeft: 3 },
      { id: 'dash', name: 'Dash', description: 'Gain extra movement equal to your speed this turn.', icon: 'dash', cost: 'action', enabled: true, selected: false },
      { id: 'dodge', name: 'Dodge', description: 'Attacks against you have disadvantage until your next turn.', icon: 'dodge', cost: 'action', enabled: true, selected: false },
      { id: 'second_wind', name: 'Second Wind', description: 'Regain 1d10 + your level in hit points.', icon: 'heal', cost: 'bonus', enabled: true, selected: false, usesLeft: 1 },
      { id: 'action_surge', name: 'Action Surge', description: 'Take one additional action this turn.', icon: 'surge', cost: 'free', enabled: false, disabledReason: 'Only usable in combat.', selected: false, usesLeft: 1 },
    ],
    log: baseLog.slice(0, 4),
    prompt: undefined,
    shortRestsLeft: 1,
    canShortRest: true,
    hitDice: { current: 2, max: 2, die: 10 },
    restSitesLeft: 2,
    canLongRest: false,
  };
}

export function combatHud(): HudModel {
  const m = exploreHud();
  return {
    ...m,
    mode: 'combat',
    player: {
      ...m.player,
      hp: 17,
      tempHp: 4,
      conditions: ['dodging'],
    },
    combat: {
      round: 3,
      playerTurn: true,
      movementLeft: 4,
      speed: 6,
      actionAvailable: true,
      bonusAvailable: true,
      initiative: [
        { id: 'player', name: 'Aldric', faction: 'player', hpFraction: 0.77, active: true, dead: false },
        { id: 'boss', name: 'Goblin Boss', faction: 'enemy', hpFraction: 0.42, active: false, dead: false, defId: 'goblin_boss' },
        { id: 'archer', name: 'Goblin Archer', faction: 'enemy', hpFraction: 1, active: false, dead: false, defId: 'goblin_warrior' },
        { id: 'goblin', name: 'Goblin', faction: 'enemy', hpFraction: 0, active: false, dead: true, defId: 'goblin_warrior' },
        { id: 'wolf', name: 'Wolf', faction: 'ally', hpFraction: 0.8, active: false, dead: false },
      ],
    },
    actions: m.actions.map((a) =>
      a.id === 'action_surge'
        ? { ...a, disabledReason: 'Already used since your last rest.', usesLeft: 0 }
        : a.id === 'second_wind'
          ? { ...a }
          : a,
    ),
    target: {
      name: 'Goblin Boss',
      hp: 13,
      maxHp: 31,
      ac: 17,
      conditions: ['frightened'],
      description: 'The biggest goblin. Hits hard.',
      defId: 'goblin_boss',
      instanceId: 'boss',
      hitChance: 0.65,
    },
    log: baseLog,
    prompt: undefined,
    shortRestsLeft: 1,
    canShortRest: false,
    shortRestBlockedReason: 'An enemy is in view.',
    hitDice: { current: 2, max: 2, die: 10 },
    restSitesLeft: 2,
    canLongRest: false,
  };
}

/** A level-2 Orc Ranger with a pseudodragon companion, potions and Hunter's Mark: the in-dungeon screen as a player sees it. */
export function rangerHud(mode: 'explore' | 'combat' = 'explore'): HudModel {
  const base = mode === 'combat' ? combatHud() : exploreHud();
  const bar = (id: string, name: string, description: string, icon: string, extra: Partial<HudModel['actions'][number]> = {}): HudModel['actions'][number] => ({
    id, name, description, icon, cost: 'action', enabled: true, selected: false, ...extra,
  });
  const potions: HudModel['actions'] = [
    bar('drink_potion_healing', 'Potion of Healing \u00d73', 'Bonus action: drink to regain 2d4+2 hit points.', 'potion', { cost: 'bonus', usesLeft: 3, itemId: 'potion_healing' }),
    bar('use_potion_longstrider', 'Potion of Longstrider \u00d71', 'Bonus action: +10 ft speed for 3 fights.', 'potion', { cost: 'bonus', usesLeft: 1, itemId: 'potion_longstrider' }),
  ];
  const cureCompanion = bar('cast_heal:cure_wounds:companion', 'Cure Wounds (Pseudodragon)', 'Touch: heal Pseudodragon 2d8 plus your casting modifier. Uses a spell slot.', 'spell', { forCompanion: true });
  const actions: HudModel['actions'] =
    mode === 'combat'
      ? [
          bar('atk_longbow', 'Longbow', 'Ranged attack: +5 to hit, 1d8+3 piercing damage.', 'ranged', { itemId: 'longbow' }),
          bar('atk_shortsword', 'Shortsword', 'Melee attack: +5 to hit, 1d6+3 piercing damage.', 'melee', { itemId: 'shortsword' }),
          ...potions,
          bar('dodge', 'Dodge', 'Attacks against you have disadvantage until your next turn.', 'dodge'),
          bar('adrenaline_rush', 'Adrenaline Rush', 'Bonus action Dash and temporary hit points.', 'dash', { cost: 'bonus', usesLeft: 2 }),
        ]
      : [...potions, cureCompanion];
  const m: HudModel = {
    ...base,
    player: {
      name: 'Grukk the Wanderer',
      level: 2,
      className: 'Ranger',
      hp: mode === 'combat' ? 14 : 17,
      maxHp: 20,
      tempHp: 0,
      ac: 15,
      conditions: [],
      resources: [
        { name: "Free Hunter's Mark", current: 2, max: 2, source: 'class', sourceName: 'Ranger' },
        { name: 'Adrenaline Rush', current: 2, max: 2, source: 'species', sourceName: 'Orc' },
        { name: 'Relentless Endurance', current: 1, max: 1, source: 'species', sourceName: 'Orc' },
        { name: 'Last Stand', current: 1, max: 1, source: 'house' },
      ],
      slots: [{ level: 1, current: 2, max: 3 }],
      riders: [{ id: 'mark', name: "Hunter's Mark", policy: 'smart', hint: "Hunter's Mark: marks a foe for extra 1d6 damage. Auto skips easy fights. Click to change." }],
    },
    actions,
    hitDice: { current: 2, max: 2, die: 10 },
  };
  if (mode === 'combat' && m.combat) {
    m.combat = {
      ...m.combat,
      initiative: [
        { id: 'player', name: 'Grukk the Wanderer', faction: 'player', hpFraction: 0.7, active: true, dead: false },
        { id: 'boss', name: 'Goblin Boss', faction: 'enemy', hpFraction: 0.42, active: false, dead: false, defId: 'goblin_boss' },
        { id: 'archer', name: 'Goblin Archer', faction: 'enemy', hpFraction: 1, active: false, dead: false, defId: 'goblin_warrior' },
        { id: 'companion', name: 'Pseudodragon', faction: 'ally', hpFraction: 0.7, active: false, dead: false },
      ],
    };
  }
  return withCompanion(m, 'pseudodragon');
}

/** A level-5 Cleric mid-fight with a spell-heavy bar (painted spell icons) and the pseudodragon, whose menu lists Cure Wounds. */
export function casterHud(): HudModel {
  const m = rangerHud('combat');
  const sp = (id: string, name: string, description: string, extra: Partial<HudModel['actions'][number]> = {}): HudModel['actions'][number] => ({
    id: `spell_${id}`, name, description, icon: 'spell', cost: 'action', enabled: true, selected: false, ...extra,
  });
  m.player = {
    ...m.player,
    name: 'Mirel',
    className: 'Cleric',
    level: 5,
    maxHp: 38,
    hp: 26,
    ac: 18,
    resources: [],
    riders: undefined,
    slots: [{ level: 1, current: 3, max: 4 }, { level: 2, current: 2, max: 3 }, { level: 3, current: 1, max: 2 }],
  };
  m.actions = [
    sp('sacred_flame', 'Sacred Flame', 'Dexterity save DC 14: 2d8 radiant.'),
    sp('guiding_bolt', 'Guiding Bolt', 'Ranged spell attack +6: 4d6 radiant. The next attack on it has advantage.', { usesLeft: 3 }),
    sp('cure_wounds', 'Cure Wounds', 'Touch: heal 2d8 + 3.', { usesLeft: 3 }),
    sp('healing_word', 'Healing Word', 'Bonus action: heal 2d4 + 3 at range.', { cost: 'bonus', usesLeft: 3 }),
    sp('shield_of_faith', 'Shield of Faith', 'Bonus action: +2 AC for 10 rounds (concentration).', { cost: 'bonus', usesLeft: 3 }),
    sp('spiritual_weapon', 'Spiritual Weapon', 'Bonus action: a floating weapon strikes for 1d8 + 3 force.', { cost: 'bonus', usesLeft: 2 }),
    sp('hold_person', 'Hold Person', 'Wisdom save DC 14 or paralysed (concentration).', { usesLeft: 2, enabled: false, disabledReason: 'Needs a humanoid target.' }),
    sp('spirit_guardians', 'Spirit Guardians', 'Radiant spirits circle you: 3d8 to foes that end their turn near.', { usesLeft: 1 }),
    { id: 'atk_mace', name: 'Mace', description: 'Melee attack: +5 to hit, 1d6+3 bludgeoning.', icon: 'melee', cost: 'action', enabled: true, selected: false, itemId: 'mace' },
    { id: 'dodge', name: 'Dodge', description: 'Attacks against you have disadvantage until your next turn.', icon: 'dodge', cost: 'action', enabled: true, selected: false },
    { id: 'spell_blade_ward', name: 'Blade Ward', description: 'Resistance to weapon damage until your next turn.', icon: 'spell', cost: 'action', enabled: true, selected: false },
    { id: 'cast_heal:cure_wounds:companion', name: 'Cure Wounds (Pseudodragon)', description: 'Touch: heal Pseudodragon 2d8 plus your casting modifier. Uses a spell slot.', icon: 'spell', cost: 'action', enabled: true, selected: false, forCompanion: true },
    { id: 'cast_heal:prayer_of_healing:companion', name: 'Prayer of Healing (Pseudodragon)', description: 'Heal 2d8 plus your casting modifier. Uses a spell slot.', icon: 'spell', cost: 'action', enabled: false, disabledReason: 'No slot left.', selected: false, forCompanion: true },
  ];
  return m;
}

// ---------------------------------------------------------------------------
// Hub
// ---------------------------------------------------------------------------

const item = (d: Omit<ItemDef, 'description'> & { description: string }): ItemDef => d;

export const shopItems: ItemDef[] = [
  item({
    id: 'longsword_1',
    baseId: 'longsword',
    name: 'Longsword +1',
    kind: 'weapon',
    description: 'A finely balanced blade, magically keen. +1 to attack and damage rolls.',
    cost: 100,
    magicBonus: 1,
    rarity: 'uncommon',
    weapon: { category: 'martial', melee: true, damage: { dice: '1d8', type: 'slashing' }, versatileDice: '1d10', properties: ['versatile'] },
  }),
  item({
    id: 'dagger',
    name: 'Dagger',
    kind: 'weapon',
    description: 'Light, finesse, and easily thrown. Every adventurer owns one.',
    cost: 2,
    weapon: { category: 'simple', melee: true, damage: { dice: '1d4', type: 'piercing' }, properties: ['finesse', 'light', 'thrown'], range: { normal: 4, long: 12 } },
  }),
  item({
    id: 'handaxe',
    name: 'Handaxe',
    kind: 'weapon',
    description: 'A balanced hatchet. Melee or thrown.',
    cost: 5,
    weapon: { category: 'simple', melee: true, damage: { dice: '1d6', type: 'slashing' }, properties: ['light', 'thrown'], range: { normal: 4, long: 12 } },
  }),
  item({
    id: 'rapier',
    name: 'Rapier',
    kind: 'weapon',
    description: 'A slender blade made for precise, darting thrusts.',
    cost: 25,
    weapon: { category: 'martial', melee: true, damage: { dice: '1d8', type: 'piercing' }, properties: ['finesse'] },
  }),
  item({
    id: 'greatsword',
    name: 'Greatsword',
    kind: 'weapon',
    description: 'Two hands and a heavy swing.',
    cost: 50,
    weapon: { category: 'martial', melee: true, damage: { dice: '2d6', type: 'slashing' }, properties: ['heavy', 'twoHanded'] },
  }),
  item({
    id: 'scale_mail',
    name: 'Scale Mail',
    kind: 'armor',
    description: 'Metal scales on leather. Noisy but sturdy.',
    cost: 50,
    armor: { category: 'medium', baseAc: 14, dexCap: 2 },
  }),
  item({
    id: 'plate',
    name: 'Plate Armor',
    kind: 'armor',
    description: 'Full plate. The best armor coin can buy.',
    cost: 150,
    armor: { category: 'heavy', baseAc: 18, dexCap: 0, strRequirement: 15 },
  }),
  item({
    id: 'shield',
    name: 'Shield',
    kind: 'shield',
    description: 'Wood and iron. Blows slide off.',
    cost: 10,
    shieldBonus: 2,
  }),
  item({
    id: 'potion_healing',
    name: 'Potion of Healing',
    kind: 'consumable',
    description: 'A crimson liquid. Drink to heal.',
    cost: 50,
    consumable: { effect: 'heal', dice: '2d4+2' },
  }),
];

const ownedItems: ItemDef[] = [
  item({
    id: 'shortsword',
    name: 'Shortsword',
    kind: 'weapon',
    description: 'A light, quick blade for close work.',
    cost: 10,
    weapon: { category: 'martial', melee: true, damage: { dice: '1d6', type: 'piercing' }, properties: ['finesse', 'light'] },
  }),
  item({
    id: 'scimitar_1',
    baseId: 'scimitar',
    name: 'Scimitar +1',
    kind: 'weapon',
    description: 'A curved blade that hums faintly when drawn.',
    cost: 100,
    magicBonus: 1,
    rarity: 'uncommon',
    weapon: { category: 'martial', melee: true, damage: { dice: '1d6', type: 'slashing' }, properties: ['finesse', 'light'] },
  }),
  item({
    id: 'longbow',
    name: 'Longbow',
    kind: 'weapon',
    description: 'A tall bow with a long reach.',
    cost: 50,
    weapon: { category: 'martial', melee: false, damage: { dice: '1d8', type: 'piercing' }, properties: ['ammunition', 'heavy', 'twoHanded'], range: { normal: 30, long: 120 } },
  }),
  item({
    id: 'studded_leather',
    name: 'Studded Leather',
    kind: 'armor',
    description: 'Tough leather reinforced with rivets.',
    cost: 45,
    armor: { category: 'light', baseAc: 12 },
  }),
  item({
    id: 'longsword',
    name: 'Longsword',
    kind: 'weapon',
    description: 'A versatile blade, the mark of a trained fighter.',
    cost: 15,
    weapon: { category: 'martial', melee: true, damage: { dice: '1d8', type: 'slashing' }, versatileDice: '1d10', properties: ['versatile'] },
  }),
  item({
    id: 'javelin',
    name: 'Javelin',
    kind: 'weapon',
    description: 'A light spear made for throwing.',
    cost: 1,
    weapon: { category: 'simple', melee: true, damage: { dice: '1d6', type: 'piercing' }, properties: ['thrown'], range: { normal: 6, long: 24 } },
  }),
  item({
    id: 'chain_mail',
    name: 'Chain Mail',
    kind: 'armor',
    description: 'Interlocking metal rings, heavy but reliable.',
    cost: 75,
    armor: { category: 'heavy', baseAc: 16, dexCap: 0, strRequirement: 13 },
  }),
];

export function makeHubModel(): HubModel {
  return {
    nextDepth: 7,
    nextThemeName: 'The Sunken Marsh',
    stairs: {
      chosen: 'main',
      options: [
        { id: 'main', themeName: 'The Sunken Marsh', tagline: 'Black water, pale lights.', foes: 'beasts, plants', features: ['Vault', '3 chests', 'Water'] },
        { id: 'side', themeName: 'The Glowing Caverns', tagline: 'Everything here is breathing.', foes: 'oozes, plants', features: ['Locked boss door', '4 chests', 'Long drops', 'Unsafe ground'] },
      ],
    },
    character: {
      build: {
        name: 'Aldric',
        speciesId: 'human',
        classId: 'fighter',
        backgroundId: 'soldier',
        baseAbilities: { str: 15, dex: 14, con: 13, int: 8, wis: 10, cha: 12 },
        abilityIncreases: { str: 2, con: 1 },
        skills: ['perception', 'survival'],
        choices: { fightingStyle: 'defense' },
      },
      level: 2,
      hitDiceLeft: 2,
      maxHp: 22,
      hp: 22,
      resources: {},
      inventory: [
        { itemId: 'shortsword', quantity: 1 },
        { itemId: 'scimitar_1', quantity: 1 },
        { itemId: 'longbow', quantity: 1 },
        { itemId: 'studded_leather', quantity: 1 },
        { itemId: 'chain_mail', quantity: 1 },
        { itemId: 'javelin', quantity: 4 },
        { itemId: 'potion_healing', quantity: 2 },
      ],
      equipped: { mainHand: 'shortsword', offHand: 'scimitar_1', ranged: 'longbow', armor: 'studded_leather' },
      gold: 120,
    },
    items: Object.fromEntries([...ownedItems, ...shopItems.filter((i) => i.id === 'shield' || i.id === 'potion_healing' || i.id === 'longsword_1')].map((i) => [i.id, i])),
    characterSummary: { name: 'Aldric', className: 'Fighter', speciesName: 'Human', ac: 18 },
    levelUp: {
      fromLevel: 2,
      toLevel: 3,
      hpGain: 10,
      featureSummaries: [
        'Martial Archetype: choose how you specialise.',
        'Improved Critical: weapon attacks score a critical hit on a roll of 19 or 20.',
      ],
      choices: [
        {
          key: 'archetype',
          name: 'Martial Archetype',
          options: [
            { id: 'champion', name: 'Champion', description: 'Weapon attacks crit more often.' },
            { id: 'battle_master', name: 'Battle Master', description: 'Learn maneuvers and spend superiority dice to control the fight.' },
          ],
        },
      ],
    },
    shop: shopItems.map((it) => ({ item: it, price: it.cost, affordable: it.cost <= 120 })),
    companions: { options: companionInfos, chosenId: 'pseudodragon', required: false },
  };
}

// ---------------------------------------------------------------------------
// Companions (hero level 4, companion level 2)
// ---------------------------------------------------------------------------

export const companionInfos: CompanionInfo[] = [
  {
    id: 'sphinx_of_wonder',
    name: 'Sphinx of Wonder',
    role: 'healer',
    description: 'A tiny winged cat. Heals and protects.',
    signature: 'Healing Word',
    blurb: 'Heals you with song.',
    level: 2,
    maxHp: 17,
    ac: 13,
    summaries: ['Healing Word: restores a friend at range (2 uses).', 'Radiant Claws: a small but reliable attack.'],
    nextUnlock: { level: 3, summary: 'Bless: your attacks and saves gain a bonus die.' },
    visual: { model: 'sphinx' },
  },
  {
    id: 'pseudodragon',
    name: 'Pseudodragon',
    role: 'blaster',
    description: 'A cat-sized dragon. Stays back and casts.',
    signature: 'Fire Bolt',
    blurb: 'Stays back and burns foes.',
    level: 2,
    maxHp: 14,
    ac: 14,
    summaries: ['Fire Bolt: a ranged attack that burns.', 'Magic Missile: three darts that always hit (2 uses).'],
    nextUnlock: { level: 3, summary: 'Burning Hands: a cone of flame for groups.' },
    visual: { model: 'pseudodragon' },
  },
  {
    id: 'blink_dog',
    name: 'Blink Dog',
    role: 'skirmisher',
    description: 'A fey hound that blinks to an enemy\u2019s flank.',
    signature: 'Blink and flank',
    blurb: 'Blinks in behind foes.',
    level: 2,
    maxHp: 24,
    ac: 13,
    summaries: ['Bite: bonus damage on a target next to you.', 'Blink: teleports out of reach after attacking.'],
    nextUnlock: { level: 4, summary: 'Flank: sets up advantage on your next attack.' },
    visual: { model: 'blink_dog' },
  },
];

export function withCompanion(m: HudModel, id: string, opts: { downed?: boolean; stance?: 'close' | 'back' | 'focus' | 'guard' } = {}): HudModel {
  const info = companionInfos.find((c) => c.id === id) ?? companionInfos[0];
  if (!info) return m;
  const resources =
    info.role === 'healer'
      ? [{ name: 'Healing Word', current: 2, max: 2 }]
      : info.role === 'blaster'
        ? [{ name: 'Magic Missile', current: 1, max: 2 }]
        : [];
  const downed = !!opts.downed;
  const out: HudModel = {
    ...m,
    companion: {
      id: info.id,
      name: info.name,
      role: info.role,
      level: info.level,
      hp: downed ? 0 : Math.round(info.maxHp * 0.7),
      maxHp: info.maxHp,
      conditions: [],
      downed,
      dispersed: downed,
      stance: opts.stance ?? 'close',
      resources,
    },
  };
  if (out.combat) {
    out.combat = {
      ...out.combat,
      initiative: out.combat.initiative.map((e) =>
        e.faction === 'ally'
          ? { ...e, id: 'companion', name: info.name, hpFraction: downed ? 0 : 0.7, dead: downed }
          : e,
      ),
    };
  }
  return out;
}

export function makeCompanionHubModel(required: boolean): HubModel {
  const m = makeHubModel();
  m.levelUp = undefined;
  m.character.level = 4;
  m.companions = { options: companionInfos, chosenId: required ? null : 'pseudodragon', required };
  return m;
}

// ---------------------------------------------------------------------------
// Crowded fights
// ---------------------------------------------------------------------------

const crowd: { name: string; faction: 'player' | 'enemy' | 'ally'; hp: number }[] = [
  { name: 'Aldric', faction: 'player', hp: 0.77 },
  { name: 'Young White Dragon A', faction: 'enemy', hp: 0.9 },
  { name: 'Young White Dragon B', faction: 'enemy', hp: 0.5 },
  { name: 'Wyvern A', faction: 'enemy', hp: 1 },
  { name: 'Goblin Boss', faction: 'enemy', hp: 0.42 },
  { name: 'Pseudodragon', faction: 'ally', hp: 0.7 },
  { name: 'Goblin A', faction: 'enemy', hp: 0 },
  { name: 'Goblin B', faction: 'enemy', hp: 0.6 },
  { name: 'Skeleton A', faction: 'enemy', hp: 1 },
  { name: 'Skeleton B', faction: 'enemy', hp: 0.3 },
  { name: 'Wyvern B', faction: 'enemy', hp: 0.8 },
  { name: 'Ogre', faction: 'enemy', hp: 1 },
];

/** An initiative list of n creatures (with duplicates), with the creature at index `active` on its turn. */
export function crowdedInitiative(n: number, active = 0): HudInitiativeEntry[] {
  return crowd.slice(0, n).map((c, i) => ({
    id: i === 0 ? 'player' : `c${i}`,
    name: c.name,
    faction: c.faction,
    hpFraction: c.hp,
    active: i === active,
    dead: c.hp === 0,
  }));
}

// ---------------------------------------------------------------------------
// Level-up previews with large choices
// ---------------------------------------------------------------------------

const ABIL: [string, string][] = [
  ['str', 'Strength'],
  ['dex', 'Dexterity'],
  ['con', 'Constitution'],
  ['int', 'Intelligence'],
  ['wis', 'Wisdom'],
  ['cha', 'Charisma'],
];

function asiOptions(): { id: string; name: string; description: string }[] {
  const out: { id: string; name: string; description: string }[] = [];
  for (const [id, name] of ABIL) out.push({ id: `${id}2`, name: `+2 ${name}`, description: `Your ${name} score increases by 2 (to a maximum of 20).` });
  for (let i = 0; i < ABIL.length; i++) {
    for (let j = i + 1; j < ABIL.length; j++) {
      const a = ABIL[i];
      const b = ABIL[j];
      if (!a || !b) continue;
      out.push({ id: `${a[0]}1${b[0]}1`, name: `+1 ${a[1]} and +1 ${b[1]}`, description: `Your ${a[1]} and ${b[1]} scores each increase by 1 (to a maximum of 20).` });
    }
  }
  return out;
}

const WEAPONS = [
  'Club', 'Dagger', 'Greatclub', 'Handaxe', 'Javelin', 'Light Hammer', 'Mace', 'Quarterstaff', 'Sickle', 'Spear',
  'Dart', 'Light Crossbow', 'Shortbow', 'Sling', 'Battleaxe', 'Flail', 'Glaive', 'Greataxe', 'Greatsword', 'Halberd',
  'Lance', 'Longsword', 'Maul', 'Morningstar', 'Pike', 'Rapier', 'Scimitar', 'Shortsword', 'Trident', 'War Pick',
  'Warhammer', 'Whip', 'Blowgun', 'Hand Crossbow', 'Heavy Crossbow', 'Longbow', 'Musket', 'Pistol',
];
const MASTERIES = ['Cleave', 'Graze', 'Nick', 'Push', 'Sap', 'Slow', 'Topple', 'Vex'];

function masteryOptions(): { id: string; name: string; description: string }[] {
  return WEAPONS.map((w, i) => {
    const mastery = MASTERIES[i % MASTERIES.length] ?? 'Graze';
    return { id: w.toLowerCase().replace(/ /g, '_'), name: w, description: `Mastery property: ${mastery}. Use it with this weapon when you hit.` };
  });
}

/** The feats offered at a level 4 level-up (the shield Fighter: Bulwark and Warden suggested, Ironclad and Steady Focus failing a prerequisite). */
function levelFourFeats(): FeatOffer[] {
  const blocked: Record<string, string> = { steady_focus: 'Needs a spellcasting ability.' };
  const suggested = ['bulwark', 'warden'];
  return GENERAL_FEATS.filter((f) => f.implemented).map((f) => {
    const offer: FeatOffer = { id: f.id, name: f.name, summary: f.summary };
    if (f.chooseSave) Object.assign(offer, { abilityOptions: ['dex', 'int', 'wis', 'cha'], abilityKey: 'asi_ability', abilityLabel: 'Save proficiency' });
    else if (f.abilityOptions && !blocked[f.id]) Object.assign(offer, { abilityOptions: [...f.abilityOptions], abilityKey: 'asi_ability' });
    if (suggested.includes(f.id)) offer.suggested = true;
    const why = blocked[f.id];
    if (why) offer.disabled = why;
    return offer;
  });
}

export function levelUpFor(level: number): NonNullable<HubModel['levelUp']> {
  if (level === 9) {
    const sp = (id: string, name: string, description: string): { id: string; name: string; description: string } => ({ id, name, description });
    return {
      fromLevel: 8,
      toLevel: 9,
      hpGain: 7,
      featureSummaries: ['Level 3 spells: you gain a spell slot of level 3.', 'You learn a new cantrip and two spells.'],
      choices: [
        {
          key: 'cantrip_new',
          name: 'New cantrip',
          options: [
            sp('sacred_flame', 'Sacred Flame', 'Dexterity save: 2d8 radiant damage, ignores cover.'),
            sp('produce_flame', 'Produce Flame', 'A flame in your hand lights the way, or hurls for 2d8 fire.'),
            sp('starry_wisp', 'Starry Wisp', 'Ranged spell attack: 2d8 radiant damage, and the target glows.'),
          ],
        },
        {
          key: 'spell_a',
          name: 'New spell',
          group: 'lu_spell',
          options: [
            'bless', 'cure_wounds', 'guiding_bolt', 'healing_word', 'inflict_wounds', 'shield_of_faith', 'spirit_guardians', 'spiritual_weapon',
            'aid', 'lesser_restoration', 'revivify', 'beacon_of_hope', 'hold_person', 'prayer_of_healing',
          ].map((id) => sp(id, id.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()), 'Pick it to read what it does.')),
        },
      ],
    };
  }
  if (level === 7) {
    return {
      fromLevel: 6,
      toLevel: 7,
      hpGain: 10,
      featureSummaries: [
        'Second Fighting Style: choose another style.',
        'Extra Attack improves: you attack three times with the Attack action.',
        'Tactical Mind: spend Second Wind to add 1d10 to a failed check.',
      ],
      choices: [
        {
          key: 'fightingStyle2',
          name: 'Second Fighting Style',
          options: [
            { id: 'archery', name: 'Archery', description: '+2 to attack rolls with ranged weapons.' },
            { id: 'defense', name: 'Defense', description: '+1 AC while wearing armor.' },
            { id: 'dueling', name: 'Dueling', description: '+2 damage with a one-handed melee weapon and nothing in the other hand.' },
            { id: 'two_weapon', name: 'Two-Weapon Fighting', description: 'Add your ability modifier to the damage of your off-hand attack.' },
          ],
        },
      ],
    };
  }
  if (level === 19) {
    return {
      fromLevel: 18,
      toLevel: 19,
      hpGain: 10,
      featureSummaries: ['Epic Boon: a legendary gift that reshapes your hero.', 'Indomitable improves: reroll a failed save three times per long rest.'],
      choices: [
        {
          key: 'epic_boon',
          name: 'Epic Boon',
          options: [
            { id: 'combat_prowess', name: 'Boon of Combat Prowess', description: 'Once per turn, turn a miss with a melee attack into a hit.' },
            { id: 'dimensional_travel', name: 'Boon of Dimensional Travel', description: 'Teleport up to 30 feet when you take the Attack action.' },
            { id: 'fate', name: 'Boon of Fate', description: 'Add or subtract 2d4 from a roll made by you or a creature nearby.' },
            { id: 'irresistible_offense', name: 'Boon of Irresistible Offense', description: 'Your attacks ignore resistance and deal extra damage on a natural 20.' },
            { id: 'skill', name: 'Boon of Skill', description: 'You gain proficiency in all skills.' },
            { id: 'speed', name: 'Boon of Speed', description: 'Your speed increases by 30 feet and you are never slowed.' },
          ],
        },
      ],
    };
  }
  return {
    fromLevel: 3,
    toLevel: 4,
    hpGain: 10,
    featureSummaries: [
      'Ability Score Improvement: raise your abilities.',
      'Weapon Mastery: learn the mastery property of one more weapon.',
      'Your companion joins you from here on.',
      'Fighting Spirit: a burst of focus once per short rest.',
    ],
    choices: [
      {
        key: 'asi',
        name: 'Ability scores or a feat',
        options: asiOptions(),
        feats: levelFourFeats(),
      },
      { key: 'mastery_new', name: 'New weapon mastery', options: masteryOptions() },
    ],
  };
}

// ---------------------------------------------------------------------------
// Shop comparisons
// ---------------------------------------------------------------------------

const COMPARES: Record<string, ItemComparison> = {
  greataxe: {
    verdict: 'tradeoff',
    summary: '+2 damage, \u22122 AC (no shield)',
    changes: [
      { label: 'Damage', from: '1d6+2 (5.5)', to: '1d12+3 (9.5)', better: true },
      { label: 'Armor Class', from: '16', to: '14', better: false },
      { label: 'Hit chance', from: '65%', to: '65%', better: null },
    ],
    replaces: ['Shortsword', 'Scimitar +1'],
  },
  plate: {
    verdict: 'upgrade',
    summary: '+6 AC over your studded leather',
    changes: [
      { label: 'Armor Class', from: '14', to: '20', better: true },
      { label: 'Speed', from: '30 ft', to: '30 ft', better: null },
    ],
    replaces: ['Studded Leather'],
  },
  shortbow: {
    verdict: 'unsuitable',
    summary: 'Needs Dexterity 13',
    changes: [],
    replaces: [],
  },
  dagger: {
    verdict: 'downgrade',
    summary: '\u22122 damage compared with your shortsword',
    changes: [{ label: 'Damage', from: '1d6+2 (5.5)', to: '1d4+2 (4.5)', better: false }],
    replaces: ['Shortsword'],
  },
  handaxe: {
    verdict: 'sidegrade',
    summary: 'Similar damage; can be thrown',
    changes: [{ label: 'Range', from: 'melee', to: 'melee or 4 cells', better: true }],
    replaces: ['Shortsword'],
  },
};

export function withComparisons(m: HubModel): HubModel {
  const extra: ItemDef[] = [
    item({
      id: 'greataxe',
      name: 'Greataxe',
      kind: 'weapon',
      description: 'A brutal two-handed axe.',
      cost: 30,
      weapon: { category: 'martial', melee: true, damage: { dice: '1d12', type: 'slashing' }, properties: ['heavy', 'twoHanded'] },
    }),
    item({
      id: 'shortbow',
      name: 'Shortbow',
      kind: 'weapon',
      description: 'A light bow for quick shots.',
      cost: 25,
      weapon: { category: 'simple', melee: false, damage: { dice: '1d6', type: 'piercing' }, properties: ['ammunition', 'twoHanded'], range: { normal: 16, long: 64 } },
    }),
  ];
  const known = new Set(m.shop.map((s) => s.item.id));
  for (const it of extra) if (!known.has(it.id)) m.shop.push({ item: it, price: it.cost, affordable: it.cost <= m.character.gold });
  m.shop = m.shop.map((e) => (COMPARES[e.item.id] ? { ...e, compare: COMPARES[e.item.id] } : e));
  return m;
}

// ---------------------------------------------------------------------------
// Pack screen: worn magic items, attunement and quick slots
// ---------------------------------------------------------------------------

const PACK_ITEMS: ItemDef[] = [
  item({
    id: 'cloak_protection',
    name: 'Cloak of Protection',
    kind: 'wondrous',
    description: 'A heavy grey cloak that turns blows aside.',
    cost: 300,
    slot: 'cloak',
    attunement: true,
    magicBonus: 1,
    rarity: 'uncommon',
  }),
  item({
    id: 'ring_fire_resistance',
    name: 'Ring of Fire Resistance',
    kind: 'wondrous',
    description: 'A warm copper ring.',
    cost: 250,
    slot: 'ring',
    attunement: true,
    magicBonus: 0,
    rarity: 'rare',
  }),
  item({
    id: 'boots_elvenkind',
    name: 'Boots of Elvenkind',
    kind: 'wondrous',
    description: 'Soft boots that make no sound.',
    cost: 200,
    slot: 'feet',
    rarity: 'uncommon',
    magicBonus: 0,
  }),
  item({
    id: 'potion_of_flying',
    name: 'Potion of Flying',
    kind: 'consumable',
    description: 'You hover above the ground for a while.',
    cost: 120,
    consumable: { effect: 'timed', passives: [{ type: 'flight' }], fights: 3, hover: true },
  }),
];

const EFFECTS: Record<string, string[]> = {
  cloak_protection: ['+1 to Armor Class', '+1 to all saving throws'],
  ring_fire_resistance: ['Resistance to fire damage'],
  boots_elvenkind: ['Advantage on stealth checks'],
  potion_of_flying: ['Flies for 3 fights'],
  potion_healing: ['Restores 2d4+2 hit points'],
};

/** Adds the pack data the game will supply, and recomputes notes from the character after each intent. */
export function withPack(m: HubModel): HubModel {
  for (const it of PACK_ITEMS) m.items[it.id] = it;
  const ch = m.character;
  const have = (id: string): boolean => ch.inventory.some((s) => s.itemId === id);
  for (const id of ['cloak_protection', 'ring_fire_resistance', 'boots_elvenkind', 'potion_of_flying']) {
    if (!have(id)) ch.inventory.push({ itemId: id, quantity: id === 'potion_of_flying' ? 2 : 1 });
  }
  ch.worn ??= { cloak: 'cloak_protection', feet: 'boots_elvenkind', ring: 'ring_fire_resistance' };
  ch.attuned ??= ['cloak_protection'];
  m.quickSlots ??= [{ itemId: 'potion_healing', count: 2 }, null, null, null];
  return refreshPack(m);
}

export function refreshPack(m: HubModel): HubModel {
  const ch = m.character;
  const worn = ch.worn ?? {};
  const attuned = ch.attuned ?? [];
  const wornIds = Object.values(worn);
  const notes: Record<string, HubItemNote> = {};
  for (const st of ch.inventory) {
    const def = m.items[st.itemId];
    if (!def) continue;
    const slotKey = Object.entries(worn).find(([, id]) => id === st.itemId)?.[0] as HubItemNote['wornIn'];
    const needs = !!def.attunement;
    const isAtt = attuned.includes(st.itemId);
    const wornNow = wornIds.includes(st.itemId);
    notes[st.itemId] = {
      effects: EFFECTS[st.itemId] ?? [],
      wornIn: slotKey,
      canEquip: true,
      needsAttunement: needs,
      attuned: isAtt,
      canAttune: needs && !isAtt && attuned.length < 3,
      inert: needs && wornNow && !isAtt,
      quickable: def.kind === 'consumable',
    };
  }
  m.itemNotes = notes;
  m.attunement = { used: attuned.length, limit: 3 };
  m.quickSlots = (m.quickSlots ?? [null, null, null, null]).map((q) => {
    if (!q) return null;
    const st = ch.inventory.find((x) => x.itemId === q.itemId);
    return st ? { itemId: q.itemId, count: st.quantity } : null;
  });
  return m;
}

// ---------------------------------------------------------------------------
// Hub: the apothecary and the smith
// ---------------------------------------------------------------------------

/** A level 9 hero at the hub with 2500 gold: upgrades that are ready, short of gold, short of level, a magic item, and things to sell. */
export function makeSmithHubModel(): HubModel {
  const m = makeHubModel();
  delete m.levelUp;
  m.nextDepth = 10;
  const ch = m.character;
  ch.level = 9;
  ch.gold = 2500;
  const defs: ItemDef[] = [
    item({ id: 'longsword_plus1', name: 'Longsword +1', kind: 'weapon', description: 'A finely balanced blade. +1 to attack and damage rolls.', cost: 315, magicBonus: 1, baseId: 'longsword', rarity: 'uncommon', weapon: { category: 'martial', melee: true, damage: { dice: '1d8', type: 'slashing' }, versatileDice: '1d10', properties: ['versatile'] } }),
    item({ id: 'studded_leather_plus1', name: 'Studded Leather +1', kind: 'armor', description: 'Tough leather reinforced with rivets. +1 to Armor Class.', cost: 345, magicBonus: 1, baseId: 'studded_leather', rarity: 'rare', armor: { category: 'light', baseAc: 12 } }),
    item({ id: 'runed_shortsword_guiding_bolt', baseId: 'shortsword', name: 'Runed Shortsword of Guiding Bolt', kind: 'weapon', description: 'A rune glows in the blade.', cost: 400, rarity: 'uncommon', weapon: { category: 'martial', melee: true, damage: { dice: '1d6', type: 'piercing' }, properties: ['finesse', 'light'] } }),
    item({ id: 'ring_of_protection', name: 'Ring of Protection', kind: 'wondrous', description: '+1 to AC and saving throws.', cost: 1500, rarity: 'rare', slot: 'ring', attunement: true }),
    item({ id: 'potion_greater_healing', name: 'Potion of Greater Healing', kind: 'consumable', description: 'A deep red draught.', cost: 150, consumable: { effect: 'heal', dice: '4d4+4' } }),
    item({ id: 'cloak_of_protection', name: 'Cloak of Protection', kind: 'wondrous', description: '+1 to AC and saving throws.', cost: 400, rarity: 'uncommon', slot: 'cloak', attunement: true }),
  ];
  for (const d of defs) m.items[d.id] = d;
  ch.inventory = [
    { itemId: 'longsword_plus1', quantity: 1 },
    { itemId: 'shield', quantity: 1 },
    { itemId: 'chain_mail', quantity: 1 },
    { itemId: 'studded_leather_plus1', quantity: 1 },
    { itemId: 'runed_shortsword_guiding_bolt', quantity: 1 },
    { itemId: 'ring_of_protection', quantity: 1 },
    { itemId: 'potion_healing', quantity: 2 },
  ];
  ch.equipped = { mainHand: 'longsword_plus1', offHand: 'shield', armor: 'chain_mail' };
  m.shop = [
    { item: m.items['potion_healing'] as ItemDef, price: 50, affordable: true },
    { item: m.items['potion_greater_healing'] as ItemDef, price: 150, affordable: true },
    { item: m.items['cloak_of_protection'] as ItemDef, price: 400, affordable: true, curio: true },
  ];
  m.smith = {
    level: 9,
    entries: [
      { key: 'armor:chain_mail:tier', itemId: 'chain_mail', name: 'Chain Mail', step: 'tier', to: 'splint', toName: 'Splint', slot: 'armor', price: 125, needLevel: 3, ok: true, change: 'AC 16 → 17' },
      { key: 'armor:chain_mail:bonus', itemId: 'chain_mail', name: 'Chain Mail', step: 'bonus', to: 'chain_mail_plus1', toName: 'Chain Mail +1', slot: 'armor', price: 1500, needLevel: 5, ok: true, change: 'AC 16 → 17' },
      { key: 'mainHand:longsword_plus1:bonus', itemId: 'longsword_plus1', name: 'Longsword +1', step: 'bonus', to: 'longsword_plus2', toName: 'Longsword +2', slot: 'mainHand', price: 3000, needLevel: 9, ok: false, reason: 'Not enough gold', change: '+1 → +2 to attack and damage' },
      { key: 'offHand:shield:bonus', itemId: 'shield', name: 'Shield', step: 'bonus', to: 'shield_plus1', toName: 'Shield +1', slot: 'offHand', price: 700, needLevel: 8, ok: true, change: 'AC 16 → 17' },
      { key: 'pack:studded_leather_plus1:bonus', itemId: 'studded_leather_plus1', name: 'Studded Leather +1', step: 'bonus', to: 'studded_leather_plus2', toName: 'Studded Leather +2', price: 4000, needLevel: 10, ok: false, reason: 'Needs level 10', change: 'AC 15 → 16 if worn' },
    ],
    notes: [{ itemId: 'runed_shortsword_guiding_bolt', name: 'Runed Shortsword of Guiding Bolt', reason: 'Magic item: cannot be changed' }],
    sell: [
      { itemId: 'runed_shortsword_guiding_bolt', name: 'Runed Shortsword of Guiding Bolt', price: 200, count: 1, spare: 1, inUse: false },
      { itemId: 'studded_leather_plus1', name: 'Studded Leather +1', price: 172, count: 1, spare: 1, inUse: false },
      { itemId: 'longsword_plus1', name: 'Longsword +1', price: 157, count: 1, spare: 0, inUse: true },
    ],
  };
  return m;
}
