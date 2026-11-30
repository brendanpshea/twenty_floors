import type { ActionDef, DamageType, MonsterDef, VisualPart } from '../../core/types';
import { DRAGON_COLOURS, lairSpec, type DragonColour } from '../../core/lair';

/**
 * HOUSE RULE monsters: the dragon-worshipping kobolds of the last floor's war bands. Original names, stats and wording (they are not in
 * the SRD), scaled to a level 20 hero: the Kobold Warrior of the ordinary bestiary (CR 1/8) would never touch one. Four kinds in the
 * five colours of the chromatic dragons (the colour sets the element of their magic, the tint of their scales and the horns they wear);
 * only the floor-20 lair builder (src/rules/lairEncounters.ts) places them, and only in numbers with support, never alone.
 *
 *  - Kobold Scalewarden (CR 7): the front line. Shield and spear, Pack Tactics, and the Shield Wall: allies next to it have half cover.
 *  - Kobold Wyrmcaller (CR 8): the support caster (controller). Faerie Fire, Dread Word (a Wisdom save that frightens), Bless on its allies, a wyrmfire bolt and a small breath of its colour.
 *  - Kobold Trapwright (CR 7): throws pots of acid, fire and sticky tar from behind the line.
 *  - Dragonblessed Kobold (CR 10): an elite, touched by the dragon's blood. Multiattack and the colour breath.
 *
 * No new models: they are the goblin bodies of the bestiary tinted in the dragon's colour, with horns, tail and spines kit-bashed on.
 */

type Kind = 'scalewarden' | 'wyrmcaller' | 'trapwright' | 'dragonblessed';

const SCALE: Record<DragonColour, { tint: number; dark: number; horn: number }> = {
  red: { tint: 0xe0583a, dark: 0x7a1c14, horn: 0xe8d8b0 },
  blue: { tint: 0x5a86e0, dark: 0x1e3a78, horn: 0xe8e0c0 },
  green: { tint: 0x6cc05a, dark: 0x234a1c, horn: 0xd8d8a0 },
  black: { tint: 0x56606a, dark: 0x14181c, horn: 0xc8c8b8 },
  white: { tint: 0xc8e4f8, dark: 0x5a7a96, horn: 0xffffff },
};

/** The save a dragon of the colour breathes against (SRD: red, blue, black Dexterity; green, white Constitution). */
const BREATH_SAVE: Record<DragonColour, 'dex' | 'con'> = { red: 'dex', blue: 'dex', green: 'con', black: 'dex', white: 'con' };

// The goblin rigs are Quaternius armatures at a scale of 100: a bone's local unit is a hundredth of a metre, so parts are written in
// the heroes' bone units (a head about 0.5 wide) and scaled down by G.
const G = 0.0055;
const scaled = (p: VisualPart): VisualPart => ({ ...p, pos: p.pos.map((v) => v * G) as [number, number, number], size: p.size.map((v) => v * G) as [number, number, number] });

const horns = (c: DragonColour, size: number): VisualPart[] => [
  { shape: 'cone', bone: 'head', pos: [0.28, 0.5, -0.05], size: [0.09 * size, 0.5 * size, 0.09 * size], rot: [-0.35, 0, -0.35], color: SCALE[c].horn, mirror: true },
];

const dmg = (dice: string, type: DamageType) => ({ dice, type });

function visual(kind: Kind, c: DragonColour): MonsterDef['visual'] {
  const v = visualRaw(kind, c);
  return { ...v, parts: (v.parts ?? []).map(scaled) };
}

function visualRaw(kind: Kind, c: DragonColour): MonsterDef['visual'] {
  const s = SCALE[c];
  switch (kind) {
    case 'scalewarden':
      // The front line: the warrior body with its own round shield, a pair of horns in the dragon's colour.
      return { model: 'goblin_warrior', tint: s.tint, headTint: s.tint, scale: 0.95, parts: [...horns(c, 1)] };
    case 'wyrmcaller':
      // The priest: the chieftain body in robes of the colour, tall horns and a skull-white crest.
      return { model: 'goblin_boss', tint: s.tint, headTint: s.tint, scale: 0.8, parts: [...horns(c, 1.5), { shape: 'cone', bone: 'head', pos: [0, 0.7, -0.1], size: [0.16, 0.7, 0.16], color: s.horn }] };
    case 'trapwright':
      // The sapper: the small body, short horns and a pair of goggles on the brow.
      return { model: 'goblin_minion', tint: s.tint, headTint: s.tint, scale: 0.95, parts: [...horns(c, 0.7), { shape: 'box', bone: 'head', pos: [0, 0.3, 0.42], size: [0.5, 0.14, 0.1], color: s.dark }] };
    case 'dragonblessed':
      // The elite: big, tall horns and a frill of scales round the head.
      return { model: 'goblin_boss', tint: s.tint, headTint: s.tint, scale: 1.12, parts: [...horns(c, 2), { shape: 'box', bone: 'head', pos: [0, 0.35, -0.35], size: [0.9, 0.7, 0.08], color: s.tint }, { shape: 'cone', bone: 'head', pos: [0, 0.85, -0.1], size: [0.14, 0.7, 0.14], color: s.dark }] };
  }
}

function make(kind: Kind, c: DragonColour): MonsterDef {
  const spec = lairSpec(c);
  const el = spec.element;
  const name = spec.name;
  const stat = {
    resistances: [el] as DamageType[],
    vulnerabilities: [] as DamageType[],
    immunities: [] as DamageType[],
    conditionImmunities: [],
  };
  const base = { size: 'small' as const, type: 'dragon' as const, themes: ['lair' as const], visual: visual(kind, c) };
  switch (kind) {
    case 'scalewarden':
      return {
        ...base,
        id: `kobold_scalewarden_${c}`,
        name: 'Kobold Scalewarden',
        cr: 7,
        xp: 2900,
        ac: 19,
        hp: 105,
        hpDice: '14d6+56',
        speedFt: 30,
        abilities: { str: 18, dex: 14, con: 18, int: 8, wis: 10, cha: 9 },
        proficiencyBonus: 3,
        saveProficiencies: ['con'],
        ...stat,
        passivePerception: 12,
        traits: ['packTactics', 'shieldWall'],
        actions: [
          { id: 'multiattack', name: 'Multiattack', description: 'Two quick spear thrusts from behind the shield.', icon: 'special', cost: 'action', targeting: { kind: 'creature', melee: true, range: 1 }, multiattack: ['spear', 'spear'] },
          { id: 'spear', name: 'Spear', description: 'A thrust from behind the shield.', icon: 'melee', cost: 'action', targeting: { kind: 'creature', melee: true, range: 1 }, attack: { bonus: 14 }, damage: [dmg('2d6+5', 'piercing')] },
          { id: 'javelin', name: 'Javelin', description: 'A javelin thrown over the shield wall.', icon: 'thrown', cost: 'action', targeting: { kind: 'creature', melee: false, range: 6, longRange: 12 }, attack: { bonus: 14 }, damage: [dmg('1d10+5', 'piercing')] },
        ],
        role: 'standard',
        tactic: 'guard',
        description: `A scale-shielded ${name.toLowerCase()}-dragon zealot. Allies at its side shelter behind the shield wall.`,
      };
    case 'wyrmcaller':
      return {
        ...base,
        id: `kobold_wyrmcaller_${c}`,
        name: 'Kobold Wyrmcaller',
        cr: 8,
        xp: 3900,
        ac: 16,
        hp: 104,
        hpDice: '16d6+48',
        speedFt: 30,
        abilities: { str: 8, dex: 14, con: 16, int: 12, wis: 14, cha: 18 },
        proficiencyBonus: 3,
        saveProficiencies: ['wis', 'cha'],
        ...stat,
        passivePerception: 12,
        traits: [],
        actions: [
          { id: 'multiattack', name: 'Multiattack', description: 'Two bolts of dragon-magic.', icon: 'special', cost: 'action', targeting: { kind: 'creature', melee: false, range: 12, longRange: 13 }, multiattack: ['wyrmfire_bolt', 'wyrmfire_bolt'] },
          { id: 'staff', name: 'Draconic Staff', description: 'A bone staff topped with a dragon skull.', icon: 'melee', cost: 'action', targeting: { kind: 'creature', melee: true, range: 1 }, attack: { bonus: 9 }, damage: [dmg('1d6+2', 'bludgeoning'), dmg('1d6', el)] },
          {
            id: 'wyrmfire_bolt',
            name: 'Wyrmfire Bolt',
            description: `A bolt of ${name.toLowerCase()} dragon-magic.`,
            icon: 'ranged',
            cost: 'action',
            targeting: { kind: 'creature', melee: false, range: 12, longRange: 13 },
            attack: { bonus: 14 },
            damage: [dmg('5d8', el)],
          },
          {
            id: 'faerie_fire',
            name: 'Faerie Fire',
            description: 'Violet light outlines everything in an area: attacks against it have advantage, and it cannot hide in the dark or turn unseen.',
            icon: 'spell',
            cost: 'bonus',
            targeting: { kind: 'point', range: 12, area: { shape: 'sphere', size: 2 } },
            recharge: 5,
            save: { ability: 'dex', dc: 19, halfOnSave: false },
            applies: { condition: 'outlined', rounds: 10 },
            effects: ['magic', 'concentration:10'],
          },
          {
            id: 'bless',
            name: 'Bless',
            description: 'A blessing on up to three kobolds: +1d4 to their attack rolls and saving throws while the wyrmcaller concentrates.',
            icon: 'spell',
            cost: 'bonus',
            targeting: { kind: 'creature', melee: false, range: 6, friendly: true },
            uses: { resource: 'Wyrmcall', amount: 1 },
            effects: ['bless', 'magic'],
          },
          {
            id: 'dread_word',
            name: 'Dread Word',
            description: 'A word of the dragon\'s tongue that turns a foe\'s nerve to water: frightened (Wisdom save ends).',
            icon: 'spell',
            cost: 'action',
            targeting: { kind: 'creature', melee: false, range: 12 },
            recharge: 5,
            save: { ability: 'wis', dc: 19, halfOnSave: false },
            applies: { condition: 'frightened', rounds: 10, saveEnds: { ability: 'wis', dc: 19 } },
            effects: ['magic'],
          },
          {
            id: 'wyrm_breath',
            name: `${name} Breath`,
            description: `A small breath of ${el} in the dragon's colour.`,
            icon: 'breath',
            cost: 'action',
            targeting: { kind: 'point', range: 0, area: { shape: 'cone', size: 3 } },
            recharge: 5,
            save: { ability: BREATH_SAVE[c], dc: 19, halfOnSave: true },
            damage: [dmg('8d6', el)],
          },
        ],
        role: 'standard',
        tactic: 'controller',
        description: `A horned kobold priest who calls on the ${name.toLowerCase()} dragon: it lights its foes up and blesses the line.`,
      };
    case 'trapwright':
      return {
        ...base,
        id: `kobold_trapwright_${c}`,
        name: 'Kobold Trapwright',
        cr: 7,
        xp: 2900,
        ac: 17,
        hp: 95,
        hpDice: '14d6+46',
        speedFt: 30,
        abilities: { str: 8, dex: 18, con: 14, int: 14, wis: 12, cha: 8 },
        proficiencyBonus: 3,
        saveProficiencies: ['dex'],
        resistances: [],
        vulnerabilities: [],
        immunities: [],
        conditionImmunities: [],
        passivePerception: 14,
        traits: ['packTactics'],
        actions: [
          { id: 'knife', name: 'Trap Knife', description: 'A hooked knife for snares.', icon: 'melee', cost: 'action', targeting: { kind: 'creature', melee: true, range: 1 }, attack: { bonus: 14 }, damage: [dmg('1d6+5', 'piercing')] },
          { id: 'acid_pot', name: 'Acid Pot', description: 'A clay pot of acid, thrown.', icon: 'thrown', cost: 'action', targeting: { kind: 'creature', melee: false, range: 6, longRange: 12 }, attack: { bonus: 14 }, damage: [dmg('6d6', 'acid')] },
          {
            id: 'fire_pot',
            name: 'Fire Pot',
            description: 'A pot of burning oil that bursts over everyone around the target.',
            icon: 'thrown',
            cost: 'action',
            targeting: { kind: 'point', range: 8, area: { shape: 'sphere', size: 1 } },
            recharge: 5,
            save: { ability: 'dex', dc: 19, halfOnSave: true },
            damage: [dmg('8d6', 'fire')],
          },
          {
            id: 'tar_pot',
            name: 'Sticky Tar Pot',
            description: 'A pot of tar that sets in a heartbeat, holding everyone it splashes.',
            icon: 'thrown',
            cost: 'action',
            targeting: { kind: 'point', range: 8, area: { shape: 'sphere', size: 1 } },
            recharge: 5,
            save: { ability: 'dex', dc: 19, halfOnSave: false },
            applies: { condition: 'restrained', saveEnds: { ability: 'str', dc: 17 } },
          },
        ],
        role: 'standard',
        tactic: 'archer',
        description: 'A kobold sapper with a bandolier of clay pots, and a talent for laying snares where the heroes will walk.',
      };
    case 'dragonblessed':
      return {
        ...base,
        size: 'medium',
        id: `dragonblessed_kobold_${c}`,
        name: 'Dragonblessed Kobold',
        cr: 10,
        xp: 5900,
        ac: 18,
        hp: 168,
        hpDice: '24d8+60',
        speedFt: 30,
        abilities: { str: 20, dex: 14, con: 19, int: 10, wis: 12, cha: 14 },
        proficiencyBonus: 4,
        saveProficiencies: ['dex', 'con'],
        resistances: [el],
        vulnerabilities: [],
        immunities: [],
        conditionImmunities: [],
        passivePerception: 14,
        traits: ['packTactics'],
        actions: [
          { id: 'multiattack', name: 'Multiattack', description: 'Claw, claw and bite.', icon: 'special', cost: 'action', targeting: { kind: 'creature', melee: true, range: 1 }, multiattack: ['claw', 'claw', 'bite'] },
          { id: 'claw', name: 'Claw', description: `A scaled claw crackling with ${el}.`, icon: 'claw', cost: 'action', targeting: { kind: 'creature', melee: true, range: 1 }, attack: { bonus: 15 }, damage: [dmg('1d10+6', 'slashing'), dmg('2d6', el)] },
          { id: 'bite', name: 'Bite', description: 'A snapping bite.', icon: 'bite', cost: 'action', targeting: { kind: 'creature', melee: true, range: 1 }, attack: { bonus: 15 }, damage: [dmg('2d6+6', 'piercing'), dmg('2d6', el)] },
          {
            id: 'dragon_breath',
            name: `${name} Breath`,
            description: `The dragon's breath, in a kobold's chest.`,
            icon: 'breath',
            cost: 'action',
            targeting: { kind: 'point', range: 0, area: { shape: 'cone', size: 6 } },
            recharge: 5,
            save: { ability: BREATH_SAVE[c], dc: 19, halfOnSave: true },
            damage: [dmg('14d6', el)],
          },
        ],
        role: 'elite',
        description: `A kobold the ${name.toLowerCase()} dragon's blood has changed: bigger, winged in miniature, and breathing ${el}.`,
      };
  }
}

const KINDS: Kind[] = ['scalewarden', 'wyrmcaller', 'trapwright', 'dragonblessed'];

/** Every kobold variant, five colours of four kinds. */
export const LAIR_KOBOLDS: MonsterDef[] = DRAGON_COLOURS.flatMap((c) => KINDS.map((k) => make(k, c)));

/** The id of a kobold of the kind and colour. */
export function koboldId(kind: Kind, colour: DragonColour): string {
  return kind === 'dragonblessed' ? `dragonblessed_kobold_${colour}` : `kobold_${kind}_${colour}`;
}
