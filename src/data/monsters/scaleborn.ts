import type { ActionDef, MonsterDef, VisualPart, VisualSpec } from '../../core/types';

/**
 * HOUSE RULE: the Scaleborn, five original dragonborn soldiers, one for each chromatic colour and one for a class no other humanoid
 * of the bestiary plays (ranger, bard, barbarian, monk, sorcerer). Names, stat blocks and wording are our own; the numbers follow the
 * SRD's challenge-rating guidelines (AC, hit points, attack bonus, save DC; docs/SCALEBORN.md has the table and the balance check).
 *
 * All five are humanoids (dragonborn) that resist their own element and carry a breath weapon (Recharge 5-6, which takes the whole
 * action here) and a Death Throe (`MonsterDef.deathBurst`): at 0 hit points they glow their colour for a beat, then burst.
 * Their class features are the engine's generic monster features: Hunter's Mark and Volley, Cutting Words and Bardic Inspiration,
 * Rage, Reckless Attack and Relentless, Flurry of Blows, Stunning Strike and Deflect Missiles, Twinned and Quickened spells.
 */

const none = (): Pick<MonsterDef, 'resistances' | 'vulnerabilities' | 'immunities' | 'conditionImmunities'> => ({ resistances: [], vulnerabilities: [], immunities: [], conditionImmunities: [] });

const breath = (id: string, name: string, description: string, shape: 'cone' | 'line', size: number, ability: 'con' | 'dex', dc: number, dice: string, type: 'cold' | 'poison' | 'fire' | 'lightning' | 'acid'): ActionDef => ({
  id,
  name,
  description,
  icon: 'breath',
  cost: 'action',
  targeting: { kind: 'point', range: 0, area: { shape, size } },
  recharge: 5,
  save: { ability, dc, halfOnSave: true },
  damage: [{ dice, type }],
});

/** Scale colours: the body (`tint`), a darker shade for ridges and the jaw line, the pale throat, the horn colour and the eye. Bright but not cartoon. */
const SCALES = {
  white: { tint: 0xdcecf6, dark: 0x8fb0c6, belly: 0xf6fbff, horn: 0xf2ecd8, eye: 0x7fe0ff },
  green: { tint: 0x3fae55, dark: 0x1d6a33, belly: 0xc8dc8a, horn: 0xe6dfae, eye: 0xffd83a },
  red: { tint: 0xd8452c, dark: 0x8a1f14, belly: 0xf0b070, horn: 0xe8dcc0, eye: 0xffc83a },
  blue: { tint: 0x3f78d8, dark: 0x1c3f8c, belly: 0xa8c8f0, horn: 0xe4e0c8, eye: 0xfff070 },
  black: { tint: 0x426a5a, dark: 0x16201c, belly: 0x7aa88a, horn: 0xc6c4b4, eye: 0x7dff3c },
} as const;
type Scale = keyof typeof SCALES;

/** Options for `dragonHead`: horn size, a neck frill or a row of crest spines. */
interface HeadOpts {
  horns?: number;
  frill?: boolean;
  crest?: boolean;
}

/**
 * A whole dragonborn head from parts (the rig's own head is hidden): domed skull, a long chunky snout over a pale lower jaw with a dark mouth
 * line, brow ridges, glowing eyes, cheek spines, big swept-back horns, and an optional neck frill or crest. Head-bone space: +y up, +z forward.
 */
function dragonHead(c: Scale, o: HeadOpts = {}): VisualPart[] {
  const s = SCALES[c];
  const h = o.horns ?? 1;
  const g = 0.3;
  const out: VisualPart[] = [
    { shape: 'sphere', bone: 'head', pos: [0, 0.3, -0.02], size: [0.37, 0.34, 0.4], color: s.tint, glow: g },
    // The snout: a wide base and a narrower tip, a dark mouth line, the pale lower jaw, nostrils.
    { shape: 'box', bone: 'head', pos: [0, 0.3, 0.42], size: [0.36, 0.2, 0.34], color: s.tint, glow: g },
    { shape: 'box', bone: 'head', pos: [0, 0.27, 0.7], size: [0.26, 0.16, 0.3], color: s.tint, glow: g },
    { shape: 'box', bone: 'head', pos: [0, 0.175, 0.58], size: [0.3, 0.04, 0.6], color: s.dark },
    { shape: 'box', bone: 'head', pos: [0, 0.12, 0.5], size: [0.28, 0.09, 0.56], color: s.belly, glow: 0.2 },
    { shape: 'box', bone: 'head', pos: [0.07, 0.3, 0.86], size: [0.05, 0.05, 0.04], color: s.dark, mirror: true },
    // Brow ridges over glowing eyes.
    { shape: 'box', bone: 'head', pos: [0.17, 0.46, 0.27], size: [0.17, 0.07, 0.34], rot: [0.1, 0, -0.25], color: s.dark, mirror: true },
    { shape: 'sphere', bone: 'head', pos: [0.2, 0.39, 0.32], size: [0.06, 0.06, 0.05], color: s.eye, glow: 1, mirror: true },
    // Cheek spines and big swept-back horns.
    { shape: 'cone', bone: 'head', pos: [0.33, 0.2, 0.0], size: [0.06, 0.3, 0.06], rot: [0.3, 0, -1.2], color: s.horn, mirror: true },
    { shape: 'cone', bone: 'head', pos: [0.2, 0.62, -0.22], size: [0.11 * h, 0.8 * h, 0.11 * h], rot: [-1.2, 0, -0.4], color: s.horn, glow: 0.15, mirror: true },
    { shape: 'cone', bone: 'head', pos: [0.1, 0.62, 0.12], size: [0.05, 0.3, 0.05], rot: [-0.3, 0, -0.3], color: s.horn, mirror: true },
  ];
  if (o.frill) out.push({ shape: 'box', bone: 'head', pos: [0, 0.36, -0.4], size: [0.7, 0.4, 0.05], rot: [0.5, 0, 0], color: s.dark, glow: 0.2 });
  if (o.crest) for (const z of [-0.2, -0.38, -0.56]) out.push({ shape: 'cone', bone: 'head', pos: [0, 0.6 - (z + 0.2) * 0.1, z], size: [0.07, 0.3, 0.07], rot: [-0.5, 0, 0], color: s.dark });
  return out;
}

/** The thick tapering tail, off the back of the hips and dragging a little. */
function dragonTail(c: Scale, len = 1.4): VisualPart[] {
  const s = SCALES[c];
  return [
    { shape: 'cone', bone: 'hips', pos: [0, -0.08, -0.15 - len * 0.45], size: [0.3, len, 0.3], rot: [-1.78, 0, 0], color: s.tint, glow: 0.3 },
    { shape: 'cone', bone: 'hips', pos: [0, 0.05, -0.15 - len * 0.4], size: [0.07, 0.3, 0.07], rot: [-1.0, 0, 0], color: s.dark },
  ];
}

/** A dragonborn on a humanoid rig: the rig's body, its head hidden and rebuilt from parts, a tail, bare arms in scale colour, and class gear from `extra`. */
const dragonborn = (model: string, c: Scale, scale: number, o: { head?: HeadOpts; hide?: string[]; bare?: string[]; extra?: VisualPart[] } = {}): VisualSpec => ({
  model,
  tint: SCALES[c].tint,
  headTint: SCALES[c].tint,
  scale,
  hide: ['_head', ...(o.hide ?? [])],
  bare: o.bare ?? [],
  parts: [...dragonHead(c, o.head), ...dragonTail(c), ...(o.extra ?? [])],
});

export const SCALEBORN_MONSTERS: MonsterDef[] = [
  // CR 3, a white-scaled ranger of the ice. Two arrows a round, a marked quarry, and a volley that rains on a whole knot of foes.
  {
    id: 'rimescale_stalker',
    name: 'Rimescale Stalker',
    size: 'medium',
    type: 'humanoid',
    cr: 3,
    xp: 700,
    ac: 15,
    hp: 78,
    hpDice: '12d8+24',
    speedFt: 30,
    abilities: { str: 11, dex: 18, con: 14, int: 11, wis: 14, cha: 10 },
    proficiencyBonus: 2,
    saveProficiencies: ['dex', 'wis'],
    ...none(),
    resistances: ['cold'],
    passivePerception: 14,
    stealth: 7,
    traits: [],
    features: { lightFeet: true },
    actions: [
      {
        id: 'multiattack',
        name: 'Multiattack',
        description: 'Two arrows from a long, pale bow.',
        icon: 'special',
        cost: 'action',
        targeting: { kind: 'creature', melee: false, range: 30, longRange: 120 },
        multiattack: ['longbow', 'longbow'],
      },
      {
        id: 'longbow',
        name: 'Longbow',
        description: 'An arrow with a frost-grey fletching.',
        icon: 'ranged',
        cost: 'action',
        targeting: { kind: 'creature', melee: false, range: 30, longRange: 120 },
        attack: { bonus: 6 },
        damage: [{ dice: '1d8+4', type: 'piercing' }],
      },
      {
        id: 'hunters_mark',
        name: "Hunter's Mark",
        description: 'Bonus action: it fixes on one foe and deals 1d6 more with every arrow that hits it; it moves on when the quarry falls.',
        icon: 'spell',
        cost: 'bonus',
        targeting: { kind: 'creature', melee: false, range: 18 },
        effects: ['monsterMark:1d6', 'magic'],
      },
      {
        id: 'volley',
        name: 'Volley',
        description: 'One arrow at every creature in a 10-foot circle.',
        icon: 'ranged',
        cost: 'action',
        targeting: { kind: 'point', range: 12, area: { shape: 'sphere', size: 2 } },
        recharge: 5,
        attack: { bonus: 6 },
        damage: [{ dice: '1d8+4', type: 'piercing' }],
        effects: ['volley'],
      },
      breath('frost_breath', 'Frost Breath', 'A cone of freezing breath.', 'cone', 3, 'con', 13, '3d6', 'cold'),
    ],
    deathBurst: { label: 'Frost Shatter', radius: 1, save: 'dex', dc: 13, damage: '2d6', type: 'cold', after: 'ice' },
    // A fur-trimmed hood and mantle over the rogue-archer body with its own bow, and a quiver of white-fletched arrows on the back.
    visual: dragonborn('hero_rogue_bow', 'white', 1.18, {
      hide: ['cape'],
      bare: ['arm'],
      extra: [
        { shape: 'sphere', bone: 'head', pos: [0, 0.34, -0.17], size: [0.46, 0.44, 0.44], color: 0x6a5238 },
        { shape: 'sphere', bone: 'head', pos: [0, 0.02, -0.02], size: [0.46, 0.14, 0.44], color: 0xeef3f6, glow: 0.3 },
        { shape: 'sphere', bone: 'chest', pos: [0, 0.2, -0.02], size: [0.52, 0.17, 0.4], color: 0xf0f4f7, glow: 0.3 },
        { shape: 'sphere', bone: 'chest', pos: [0.3, 0.12, 0], size: [0.18, 0.15, 0.2], color: 0xe6ecf0, glow: 0.3, mirror: true },
        { shape: 'box', bone: 'chest', pos: [0, -0.2, -0.2], size: [0.66, 0.9, 0.05], rot: [0.1, 0, 0], color: 0x6a5238 },
        { shape: 'box', bone: 'chest', pos: [0, -0.08, -0.3], size: [0.5, 0.3, 0.12], color: 0x7a5a3a },
        { shape: 'box', bone: 'chest', pos: [0.14, 0.28, -0.3], size: [0.14, 0.5, 0.14], rot: [0, 0, 0.25], color: 0x5a4028 },
        { shape: 'cone', bone: 'chest', pos: [0.2, 0.56, -0.3], size: [0.05, 0.16, 0.05], color: 0xf4f6f8, mirror: true },
      ],
    }),
    themes: ['ice', 'peaks'],
    role: 'standard',
    tactic: 'archer',
    description: 'A white-scaled hunter who follows the cold: it marks one of you and does not look away.',
  },
  // CR 4, a green-scaled bard. Rapier and poison, a word that spoils a blow, and a song that sharpens whoever stands beside it.
  {
    id: 'venomscale_whisperer',
    name: 'Venomscale Whisperer',
    size: 'medium',
    type: 'humanoid',
    cr: 4,
    xp: 1100,
    ac: 14,
    hp: 105,
    hpDice: '14d8+42',
    speedFt: 30,
    abilities: { str: 10, dex: 16, con: 16, int: 12, wis: 12, cha: 16 },
    proficiencyBonus: 2,
    saveProficiencies: ['dex', 'cha'],
    ...none(),
    resistances: ['poison'],
    passivePerception: 11,
    traits: [],
    features: { cuttingWords: { die: 'd6', uses: 4 } },
    parley: true,
    actions: [
      {
        id: 'multiattack',
        name: 'Multiattack',
        description: 'Two quick rapier thrusts.',
        icon: 'special',
        cost: 'action',
        targeting: { kind: 'creature', melee: true, range: 1 },
        multiattack: ['envenomed_rapier', 'envenomed_rapier'],
      },
      {
        id: 'envenomed_rapier',
        name: 'Envenomed Rapier',
        description: 'A thin blade whose edge shines green.',
        icon: 'melee',
        cost: 'action',
        targeting: { kind: 'creature', melee: true, range: 1 },
        attack: { bonus: 5 },
        damage: [
          { dice: '1d8+3', type: 'piercing' },
          { dice: '1d6', type: 'poison' },
        ],
      },
      {
        id: 'bardic_inspiration',
        name: 'Bardic Inspiration',
        description: 'Bonus action, three times a fight: an ally adds 1d6 to one failed attack roll or save.',
        icon: 'spell',
        cost: 'bonus',
        targeting: { kind: 'creature', melee: false, range: 12, friendly: true },
        uses: { resource: 'Bardic Inspiration', amount: 3 },
        effects: ['inspire'],
      },
      {
        id: 'charm_person',
        name: 'Charm Person',
        description: 'A honeyed whisper that makes a humanoid see the Whisperer as a friend.',
        icon: 'spell',
        cost: 'action',
        targeting: { kind: 'creature', melee: false, range: 6 },
        uses: { resource: 'Charm Person', amount: 1 },
        save: { ability: 'wis', dc: 13, halfOnSave: false },
        applies: { condition: 'charmed', saveEnds: { ability: 'wis', dc: 13 } },
        effects: ['magic'],
      },
      breath('venom_breath', 'Venom Breath', 'A cone of green, stinging vapour.', 'cone', 3, 'con', 13, '4d6', 'poison'),
    ],
    deathBurst: { label: 'Choke Cloud', radius: 2, save: 'con', dc: 13, damage: '1d6', type: 'poison', after: 'cloud' },
    // The navy rogue's coat with a rapier, a long green cape and a feathered hat with a wide brim.
    visual: dragonborn('rogue_navy', 'green', 1.18, {
      head: { crest: true },
      hide: ['cape', 'knife'],
      bare: ['arm'],
      extra: [
        { shape: 'box', bone: 'chest', pos: [0, -0.1, -0.24], size: [0.7, 0.95, 0.06], rot: [0.12, 0, 0], color: 0x2a7a3c },
        { shape: 'box', bone: 'chest', pos: [0, 0.22, -0.02], size: [0.68, 0.14, 0.42], color: 0x2a7a3c },
        { shape: 'sphere', bone: 'head', pos: [0, 0.64, -0.02], size: [0.52, 0.05, 0.52], rot: [0.12, 0, 0.1], color: 0x1f6a30 },
        { shape: 'sphere', bone: 'head', pos: [0, 0.74, -0.04], size: [0.3, 0.2, 0.3], color: 0x1f6a30 },
        { shape: 'cone', bone: 'head', pos: [0.2, 0.82, -0.3], size: [0.05, 0.6, 0.05], rot: [-1.2, 0, -0.5], color: 0xe8e0d0 },
        { shape: 'box', bone: 'handR', pos: [0, -0.44, 0.33], size: [0.035, 1.1, 0.035], rot: [2.5, 0, 0], color: 0xe4e8ec, glow: 0.4 },
        { shape: 'box', bone: 'handR', pos: [0, -0.06, 0.04], size: [0.26, 0.05, 0.05], color: 0xd8b84a, glow: 0.3 },
      ],
    }),
    themes: ['ruin', 'peaks', 'hell'],
    role: 'standard',
    tactic: 'leader',
    description: 'A green-scaled singer with a smile like a drawn blade. It would rather talk, and it is very good at it.',
  },
  // CR 5, a red-scaled barbarian. It rages at once, swings a great axe twice and will not go down the first time.
  {
    id: 'cinderscale_ravager',
    name: 'Cinderscale Ravager',
    size: 'medium',
    type: 'humanoid',
    cr: 5,
    xp: 1800,
    ac: 16,
    hp: 85,
    hpDice: '10d8+40',
    speedFt: 30,
    abilities: { str: 18, dex: 14, con: 18, int: 8, wis: 11, cha: 9 },
    proficiencyBonus: 3,
    saveProficiencies: ['str', 'con'],
    ...none(),
    resistances: ['fire'],
    passivePerception: 10,
    traits: [],
    features: { rage: { damage: 2 }, recklessAttack: true, relentless: {} },
    actions: [
      {
        id: 'multiattack',
        name: 'Multiattack',
        description: 'Two heavy swings of a great axe.',
        icon: 'special',
        cost: 'action',
        targeting: { kind: 'creature', melee: true, range: 1 },
        multiattack: ['greataxe', 'greataxe'],
      },
      {
        id: 'greataxe',
        name: 'Greataxe',
        description: 'A heavy axe, blackened with soot.',
        icon: 'melee',
        cost: 'action',
        targeting: { kind: 'creature', melee: true, range: 1 },
        attack: { bonus: 7 },
        damage: [{ dice: '1d12+4', type: 'slashing' }],
      },
      {
        id: 'frenzied_blow',
        name: 'Frenzied Blow',
        description: 'Bonus action while raging: a wild extra swing.',
        icon: 'melee',
        cost: 'bonus',
        targeting: { kind: 'creature', melee: true, range: 1 },
        attack: { bonus: 7 },
        damage: [{ dice: '1d6+4', type: 'slashing' }],
        effects: ['frenzy'],
      },
      breath('ember_breath', 'Ember Breath', 'A cone of roaring flame.', 'cone', 3, 'dex', 14, '3d6', 'fire'),
    ],
    deathBurst: { label: 'Ember Collapse', radius: 1, save: 'dex', dc: 14, damage: '2d6', type: 'fire', after: 'burning' },
    // The barbarian body without shield, hat or cape: bare scaly chest with crossed straps, a loincloth, and a great axe.
    visual: dragonborn('barb_red', 'red', 1.25, {
      head: { horns: 1.15, crest: true },
      hide: ['shield', 'hat', 'cape', 'axe'],
      bare: ['body', 'arm'],
      extra: [
        { shape: 'box', bone: 'chest', pos: [0, 0.08, 0.2], size: [0.12, 0.72, 0.04], rot: [0, 0, 0.7], color: 0x4a2c1a },
        { shape: 'box', bone: 'chest', pos: [0, 0.08, 0.2], size: [0.12, 0.72, 0.04], rot: [0, 0, -0.7], color: 0x4a2c1a },
        { shape: 'box', bone: 'hips', pos: [0, 0.05, 0], size: [0.56, 0.1, 0.4], color: 0x4a2c1a },
        { shape: 'box', bone: 'hips', pos: [0, -0.2, 0.19], size: [0.3, 0.3, 0.04], color: 0x6a3a22 },
        { shape: 'box', bone: 'handR', pos: [0, -0.45, 0], size: [0.08, 1.7, 0.08], color: 0x7a5a34 },
        { shape: 'box', bone: 'handR', pos: [0, -1.15, 0.2], size: [0.07, 0.4, 0.5], color: 0xc8ccd4, glow: 0.25 },
        { shape: 'box', bone: 'handR', pos: [0, -1.15, -0.1], size: [0.09, 0.14, 0.16], color: 0x8a8e96 },
      ],
    }),
    themes: ['peaks', 'ruin', 'hell'],
    role: 'standard',
    tactic: 'brute',
    description: 'A red-scaled axe-bearer who fights bare-chested and wreathed in smoke, and gets up once after you think it is done.',
  },
  // CR 6, a blue-scaled monk. Three strikes, a flurry and stunning blows; it turns arrows aside and is gone before you can corner it.
  {
    id: 'stormscale_windfist',
    name: 'Stormscale Windfist',
    size: 'medium',
    type: 'humanoid',
    cr: 6,
    xp: 2300,
    ac: 17,
    hp: 120,
    hpDice: '16d8+48',
    speedFt: 40,
    abilities: { str: 12, dex: 18, con: 16, int: 10, wis: 16, cha: 10 },
    proficiencyBonus: 3,
    saveProficiencies: ['str', 'dex'],
    ...none(),
    resistances: ['lightning'],
    passivePerception: 13,
    traits: [],
    features: { stunningStrike: { dc: 14, uses: 2 }, deflectMissiles: { reduce: '1d10+10' } },
    actions: [
      {
        id: 'multiattack',
        name: 'Multiattack',
        description: 'Three strikes of wrapped fists.',
        icon: 'special',
        cost: 'action',
        targeting: { kind: 'creature', melee: true, range: 1 },
        multiattack: ['unarmed_strike', 'unarmed_strike', 'unarmed_strike'],
      },
      {
        id: 'unarmed_strike',
        name: 'Unarmed Strike',
        description: 'A fist wrapped in cord, with a crackle of static.',
        icon: 'melee',
        cost: 'action',
        targeting: { kind: 'creature', melee: true, range: 1 },
        attack: { bonus: 7 },
        damage: [{ dice: '1d8+4', type: 'bludgeoning' }],
      },
      {
        id: 'flurry_of_blows',
        name: 'Flurry of Blows',
        description: 'Bonus action, three times a fight: two more unarmed strikes.',
        icon: 'melee',
        cost: 'bonus',
        targeting: { kind: 'creature', melee: true, range: 1 },
        uses: { resource: 'Flurry of Blows', amount: 3 },
        multiattack: ['unarmed_strike', 'unarmed_strike'],
      },
      {
        id: 'dash',
        name: 'Step of the Wind: Dash',
        description: 'Bonus action: gain extra movement equal to its speed.',
        icon: 'dash',
        cost: 'bonus',
        targeting: { kind: 'self' },
        effects: ['dash'],
      },
      {
        id: 'disengage',
        name: 'Step of the Wind: Disengage',
        description: 'Bonus action: its movement provokes no opportunity attacks this turn.',
        icon: 'disengage',
        cost: 'bonus',
        targeting: { kind: 'self' },
        effects: ['disengage'],
      },
      breath('storm_breath', 'Storm Breath', 'A crackling line of lightning.', 'line', 6, 'dex', 14, '4d6', 'lightning'),
    ],
    deathBurst: { label: 'Arc Release', radius: 3, save: 'dex', dc: 14, damage: '2d8', type: 'lightning', after: 'arc' },
    // A bare-headed monk in a simple tunic with wrapped fists; no weapon.
    visual: dragonborn('rogue_brown', 'blue', 1.2, {
      head: { frill: true, horns: 1.1 },
      hide: ['cape', 'knife'],
      bare: ['arm'],
      extra: [
        { shape: 'sphere', bone: 'handR', pos: [0, 0.02, 0.02], size: [0.17, 0.17, 0.17], color: 0xe6d8b4 },
        { shape: 'sphere', bone: 'handL', pos: [0, 0.02, 0.02], size: [0.17, 0.17, 0.17], color: 0xe6d8b4 },
        { shape: 'box', bone: 'hips', pos: [0, 0.14, 0], size: [0.54, 0.1, 0.4], color: 0xc8b890 },
      ],
    }),
    themes: ['peaks', 'ruin', 'hell'],
    role: 'standard',
    tactic: 'brute',
    description: 'A blue-scaled monk in knotted wraps. Hair stands up on your arms when it comes near.',
  },
  // CR 7, a black-scaled sorcerer. Acid bolts at range, a twinned cast once a fight and a quickened arrow on top.
  {
    id: 'mirescale_bloodcaller',
    name: 'Mirescale Bloodcaller',
    size: 'medium',
    type: 'humanoid',
    cr: 7,
    xp: 2900,
    ac: 15,
    hp: 150,
    hpDice: '20d8+60',
    speedFt: 30,
    abilities: { str: 10, dex: 14, con: 16, int: 12, wis: 12, cha: 18 },
    proficiencyBonus: 3,
    saveProficiencies: ['con', 'cha'],
    ...none(),
    resistances: ['acid'],
    passivePerception: 11,
    traits: [],
    actions: [
      {
        id: 'multiattack',
        name: 'Multiattack',
        description: 'A bolt of acid and a spray of it that no armour turns aside.',
        icon: 'special',
        cost: 'action',
        targeting: { kind: 'creature', melee: false, range: 24, longRange: 48 },
        multiattack: ['acid_bolt', 'corrosive_spray'],
      },
      {
        id: 'corrosive_spray',
        name: 'Corrosive Spray',
        description: 'A spatter of black acid at one creature within 120 feet: Dexterity save, half damage on a success (it cares nothing for armour).',
        icon: 'spell',
        cost: 'action',
        targeting: { kind: 'creature', melee: false, range: 24 },
        save: { ability: 'dex', dc: 15, halfOnSave: true },
        damage: [{ dice: '6d8', type: 'acid' }],
        effects: ['magic'],
      },
      {
        id: 'acid_bolt',
        name: 'Acid Bolt',
        description: 'A hissing bolt of black acid.',
        icon: 'ranged',
        cost: 'action',
        targeting: { kind: 'creature', melee: false, range: 24, longRange: 48 },
        attack: { bonus: 7 },
        damage: [{ dice: '5d8', type: 'acid' }],
        effects: ['magic'],
      },
      {
        id: 'twinned_bolts',
        name: 'Twinned Acid Bolts',
        description: 'Once a fight: three bolts, the last at a second target.',
        icon: 'spell',
        cost: 'action',
        targeting: { kind: 'creature', melee: false, range: 24, longRange: 48 },
        uses: { resource: 'Twinned Spell', amount: 1 },
        multiattack: ['acid_bolt', 'acid_bolt', 'acid_bolt'],
        effects: ['spreadLast'],
      },
      {
        id: 'quickened_acid_arrow',
        name: 'Quickened Acid Arrow',
        description: 'Bonus action, once a fight: an arrow of acid.',
        icon: 'ranged',
        cost: 'bonus',
        targeting: { kind: 'creature', melee: false, range: 18, longRange: 36 },
        uses: { resource: 'Quickened Spell', amount: 1 },
        attack: { bonus: 7 },
        damage: [{ dice: '4d4', type: 'acid' }],
        effects: ['magic'],
      },
      breath('acid_breath', 'Acid Breath', 'A line of black, spitting acid.', 'line', 6, 'dex', 15, '5d6', 'acid'),
    ],
    deathBurst: { label: 'Acid Spray', radius: 1, save: 'dex', dc: 15, damage: '2d4', type: 'acid', after: 'corrode' },
    // Dark robes with a high collar, and a glowing acid orb in the hand.
    visual: dragonborn('mage_cultist', 'black', 1.2, {
      head: { horns: 1.2, crest: true },
      hide: ['wand', 'hat'],
      extra: [
        { shape: 'box', bone: 'head', pos: [0, 0.12, -0.2], size: [0.72, 0.6, 0.1], rot: [-0.25, 0, 0], color: 0x1c1626 },
        { shape: 'box', bone: 'head', pos: [0.3, 0.02, 0.0], size: [0.08, 0.4, 0.4], rot: [0, 0, -0.25], color: 0x1c1626, mirror: true },
        { shape: 'sphere', bone: 'handR', pos: [0, 0.1, 0.3], size: [0.2, 0.2, 0.2], color: 0x7dff3c, glow: 1 },
        { shape: 'sphere', bone: 'handR', pos: [0, 0.1, 0.3], size: [0.28, 0.28, 0.28], color: 0x4ad02a, glow: 0.7 },
      ],
    }),
    themes: ['ruin', 'hell', 'peaks'],
    role: 'standard',
    tactic: 'caster',
    description: 'A black-scaled sorcerer whose blood runs thick and sour. It talks to the old dragons and they answer.',
  },
];
