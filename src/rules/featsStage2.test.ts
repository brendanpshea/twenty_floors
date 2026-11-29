import { describe, expect, it } from 'vitest';
import { casterBuild, heroBuild, paladinBuild, rangerBuild, wizardKnightBuild } from '../balance/builds';
import type { ActionDef, CharacterBuild, Creature, GameEvent, GridPos, PlayerCharacter } from '../core/types';
import { applyLevelUp, createCharacter, finalAbilities, longRest, previewLevelUp, suggestedLevelChoices, takeShortRest, toCreature, validateBuild } from './character';
import { createCombat } from './combat';
import { FEAT_PREFIX, featBlock, featOffers, getFeat, suggestedFeatIds } from './feats';
import { runAiTurn } from './ai';
import { heroUpkeep } from './sim';
import { instantiateMonster } from './monster';
import { Rng } from '../core/rng';
import { ScriptedRng, mon } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';
import { withItems } from './testing/heroes';
import { hasFlag } from './util';

const ABILITY_LIST = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

function levelled(build: CharacterBuild, level: number): PlayerCharacter {
  let pc = createCharacter(build);
  while (pc.level < level && previewLevelUp(pc)) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  return pc;
}
function withChoices(pc: PlayerCharacter, choices: Record<string, string>): PlayerCharacter {
  return { ...pc, build: { ...pc.build, choices: { ...pc.build.choices, ...choices } } };
}
/** The hero with a feat stored at the level 4 slot. */
const withFeat = (pc: PlayerCharacter, id: string, ability?: string): PlayerCharacter => withChoices(pc, { asi4: FEAT_PREFIX + id, ...(ability ? { asi4_ability: ability } : {}) });
const asiPicks = (pc: PlayerCharacter): string[] => Object.entries(pc.build.choices).filter(([k]) => /^asi\d+$/.test(k)).sort((a, b) => Number(a[0].slice(3)) - Number(b[0].slice(3))).map(([, v]) => v);
const featsTaken = (pc: PlayerCharacter): string[] => asiPicks(pc).filter((v) => v.startsWith(FEAT_PREFIX));

/** Heroes for fights: a background without dice of its own (Savage Attacker rolls damage twice), and no feat picks unless given. */
const quiet = <T extends CharacterBuild>(b: T): T => ({ ...b, choices: { ...b.choices } });
const neutral = (pc: PlayerCharacter): PlayerCharacter => {
  const choices = { ...pc.build.choices };
  for (const [k, v] of Object.entries(choices)) if (/^asi\d+$/.test(k) && v.startsWith(FEAT_PREFIX)) {
    choices[k] = 'str+2';
    delete choices[`${k}_ability`];
  }
  return { ...pc, build: { ...pc.build, choices } };
};
const hb = (kit: string): CharacterBuild => quiet(heroBuild(kit, 'human', undefined, 'criminal'));
const fighter = (kit: string, level: number): PlayerCharacter => neutral(levelled(hb(kit), level));

const STAGE2 = ['heavy_hitter', 'long_reach', 'bulwark', 'warden', 'steady_focus', 'guarded_mind', 'ghost'];

// ------------------------------------------------------------------------------ registry and picks

describe('stage 2 feats: registry, prerequisites, suggestions', () => {
  it('are all offered with short real summaries and valid abilities', () => {
    for (const id of STAGE2) {
      const f = getFeat(id);
      expect(f?.implemented, id).toBe(true);
      expect(f?.summary.length, id).toBeGreaterThan(30);
      expect(f?.summary.length, id).toBeLessThanOrEqual(110);
      expect(f?.summary, id).not.toMatch(/stage 2|placeholder/i);
      for (const a of f?.abilityOptions ?? []) expect(ABILITY_LIST).toContain(a);
    }
    expect(getFeat('heavy_hitter')?.abilityOptions).toEqual(['str']);
    expect(getFeat('long_reach')?.abilityOptions).toEqual(['str']);
    expect(getFeat('bulwark')?.abilityOptions).toEqual(['str']);
    expect(getFeat('warden')?.abilityOptions).toEqual(['str', 'dex']);
    expect(getFeat('guarded_mind')?.abilityOptions).toEqual(['str', 'dex']);
    expect(getFeat('ghost')?.abilityOptions).toEqual(['dex']);
  });

  it('Steady Focus needs a casting ability and its +1 goes to it', () => {
    const fighter = levelled(heroBuild('a'), 3);
    const offers = featOffers(fighter.build, 'asi4');
    expect(offers.find((o) => o.id === 'steady_focus')?.disabled).toBe('Needs a spellcasting ability.');
    expect(featBlock(fighter.build, getFeat('steady_focus')!)).toBeDefined();
    // Class or subclass casting.
    expect(featOffers(levelled(wizardKnightBuild('a'), 3).build, 'asi4').find((o) => o.id === 'steady_focus')).toMatchObject({ abilityOptions: ['int'], abilityKey: 'asi4_ability' });
    expect(featOffers(levelled(paladinBuild('a'), 3).build, 'asi4').find((o) => o.id === 'steady_focus')?.abilityOptions).toEqual(['cha']);
    expect(featOffers(levelled(rangerBuild('a'), 3).build, 'asi4').find((o) => o.id === 'steady_focus')?.abilityOptions).toEqual(['wis']);
    // Magic Initiate counts, with its own ability.
    const initiate = levelled(casterBuild('acolyte'), 3);
    expect(featOffers(initiate.build, 'asi4').find((o) => o.id === 'steady_focus')).toMatchObject({ abilityOptions: ['cha'] });
    expect(featOffers(initiate.build, 'asi4').find((o) => o.id === 'steady_focus')?.disabled).toBeUndefined();
  });

  it('Steady Focus raises the casting ability by 1, and a wrong ability is refused', () => {
    const wk = levelled(wizardKnightBuild('a'), 3);
    const taken = applyLevelUp(wk, { ...suggestedLevelChoices(wk), asi4: 'feat:steady_focus', asi4_ability: 'int' });
    expect(finalAbilities(taken.build).int).toBe(finalAbilities(wk.build).int + 1);
    expect(() => applyLevelUp(wk, { ...suggestedLevelChoices(wk), asi4: 'feat:steady_focus', asi4_ability: 'wis' })).toThrow();
    const bad = withFeat(wk, 'steady_focus', 'wis');
    expect(validateBuild(bad.build).join(' ')).toMatch(/Steady Focus/);
    expect(validateBuild(withFeat(wk, 'steady_focus', 'int').build)).toEqual([]);
    // A fighter without casting cannot have it at all.
    expect(validateBuild(withFeat(levelled(heroBuild('a'), 3), 'steady_focus', 'int').build).join(' ')).toMatch(/Needs a spellcasting ability/);
  });

  it('each feat applies its +1 to the chosen ability', () => {
    const pc = levelled(heroBuild('a'), 3);
    const base = finalAbilities(pc.build);
    for (const [id, ab] of [['heavy_hitter', 'str'], ['long_reach', 'str'], ['bulwark', 'str'], ['warden', 'dex'], ['guarded_mind', 'dex'], ['ghost', 'dex']] as const) {
      const after = finalAbilities(withFeat(pc, id, ab).build);
      expect(after[ab], id).toBe(Math.min(20, base[ab] + 1));
      expect(validateBuild(withFeat(pc, id, ab).build), id).toEqual([]);
    }
    expect(validateBuild(withFeat(pc, 'ghost', 'str').build).join(' ')).toMatch(/invalid ability/);
  });

  it('are suggested per build: shield Fighter Bulwark then Warden, Wizard Knight Steady Focus then Bulwark', () => {
    const offered = (b: CharacterBuild): string[] => suggestedFeatIds(b, featOffers(b, 'asi4'));
    expect(offered(heroBuild('a'))).toEqual(['bulwark', 'warden']);
    expect(offered(wizardKnightBuild('a'))).toEqual(['steady_focus', 'bulwark']);
    expect(offered(heroBuild('b'))).toEqual(['heavy_hitter', 'enduring']);
    expect(offered(rangerBuild('a'))).toEqual(['deadeye', 'ghost']);
    expect(offered(rangerBuild('b'))).toEqual(['twin_blades', 'warden']);
    expect(offered(paladinBuild('a'))).toEqual(['rally', 'steady_focus']);
    // The suggested first pick of each is taken by the level-up helper.
    expect(levelled(heroBuild('a'), 4).build.choices['asi4']).toBe('feat:bulwark');
    expect(levelled(wizardKnightBuild('a'), 4).build.choices['asi4']).toBe('feat:steady_focus');
    expect(levelled(heroBuild('b'), 4).build.choices['asi4']).toBe('feat:heavy_hitter');
  });

  it('suggested heroes take their stage 2 feats later and stay valid builds', () => {
    expect(featsTaken(levelled(heroBuild('a'), 20)).slice(0, 2)).toEqual(['feat:bulwark', 'feat:warden']);
    expect(featsTaken(levelled(wizardKnightBuild('a'), 20)).slice(0, 2)).toEqual(['feat:steady_focus', 'feat:bulwark']);
    expect(featsTaken(levelled(rangerBuild('a'), 20)).slice(0, 2)).toEqual(['feat:deadeye', 'feat:ghost']);
    expect(featsTaken(levelled(rangerBuild('b'), 20)).slice(0, 2)).toEqual(['feat:twin_blades', 'feat:warden']);
    expect(featsTaken(levelled(paladinBuild('a'), 20)).slice(0, 2)).toEqual(['feat:rally', 'feat:steady_focus']);
    for (const b of [heroBuild('a'), heroBuild('b'), wizardKnightBuild('a'), rangerBuild('a'), rangerBuild('b'), paladinBuild('a')]) {
      expect(validateBuild(levelled(b, 20).build)).toEqual([]);
    }
  });

  it('are taken once', () => {
    const pc = withFeat(levelled(heroBuild('a'), 5), 'warden', 'str');
    expect(featOffers(pc.build, 'asi6').find((o) => o.id === 'warden')?.disabled).toBe('Already taken.');
  });
});

// ------------------------------------------------------------------------------ arena helpers

const nav = createOpenRoomNav(50, 9);
const dummy = mon({ id: 'dummy', ac: 1, hp: 500, hpDice: '3d6' });
const poke: ActionDef = { id: 'poke', name: 'Poke', description: '', cost: 'action', targeting: { kind: 'creature', melee: true, range: 1 }, attack: { bonus: 30 }, damage: [{ dice: '5', type: 'piercing' }] };
const foeAt = (id: string, x: number, y = 4, over: Partial<Creature> = {}): Creature => Object.assign(instantiateMonster({ ...dummy, actions: [poke] }, id, { x, y }), over);

interface Arena {
  hero: Creature;
  combat: ReturnType<typeof createCombat>;
  rng: ScriptedRng;
  events: GameEvent[];
}
function arena(pc: PlayerCharacter, foes: Creature[], opts: { nav?: ReturnType<typeof createOpenRoomNav>; at?: GridPos; heroStealth?: { bonus: number; mode: 'normal' | 'advantage' | 'disadvantage' } } = {}): Arena {
  const hero = toCreature(pc, opts.at ?? { x: 3, y: 4 });
  hero.maxHp = hero.hp = 500;
  delete hero.resources['lastStand'];
  const rng = new ScriptedRng(7);
  const combat = createCombat([hero, ...foes], opts.nav ?? nav, rng, opts.heroStealth ? { heroStealth: opts.heroStealth } : {});
  const events: GameEvent[] = [...combat.begin()];
  for (let i = 0; i < 60 && combat.activeId !== 'player'; i++) events.push(...combat.execute({ type: 'endTurn' }));
  return { hero, combat, rng, events };
}
const act = (a: Arena, actionId: string, targetId: string, d20: number[] = []): GameEvent[] => {
  a.rng.queue = d20;
  return a.combat.execute({ type: 'action', actionId, targetId });
};
const feature = (ev: GameEvent[], id: string): GameEvent[] => ev.filter((e) => e.type === 'feature' && e.id === id);
const used = (ev: GameEvent[], prefix: string): GameEvent[] => ev.filter((e) => e.type === 'actionUsed' && e.name.startsWith(prefix));
/** Ends the hero's turn and runs every other creature's turn with the scripted queue, back to the hero. */
function passRound(a: Arena, d20: number[] = []): GameEvent[] {
  a.rng.queue = d20;
  const out = [...a.combat.execute({ type: 'endTurn' })];
  while (!a.combat.isOver && a.combat.activeId !== 'player') out.push(...runAiTurn(a.combat, nav));
  return out;
}
const mainAttack = (hero: Creature): ActionDef => hero.actions.find((x) => x.id.startsWith('atk_')) as ActionDef;

// ------------------------------------------------------------------------------ Heavy Hitter

describe('Heavy Hitter', () => {
  const great = fighter('b', 5); // Extra Attack: two attacks per Attack action
  const hitter = withFeat(great, 'heavy_hitter', 'str');

  it('sets its flag and a follow-up attack on a Heavy melee weapon, and nothing without the feat', () => {
    const hero = toCreature(hitter, { x: 0, y: 0 });
    expect(hasFlag(hero, 'heavyHitter')).toBe(true);
    expect(mainAttack(hero).effects).toContain('heavyWeapon');
    expect(hero.actions.some((a) => a.id.startsWith('heavy_'))).toBe(true);
    const plain = toCreature(great, { x: 0, y: 0 });
    expect(hasFlag(plain, 'heavyHitter')).toBe(false);
    expect(plain.actions.some((a) => a.id.startsWith('heavy_'))).toBe(false);
  });

  it('adds the proficiency bonus once per turn on a hit with a Heavy weapon', () => {
    const a = arena(hitter, [foeAt('f0', 4)]);
    const first = act(a, mainAttack(a.hero).id, 'f0', [12, 4, 4]);
    const second = act(a, mainAttack(a.hero).id, 'f0', [12, 4, 4]);
    const f = feature(first, 'heavyHitter');
    expect(f).toHaveLength(1);
    expect((f[0] as { amount: number }).amount).toBe(a.hero.proficiencyBonus);
    expect(feature(second, 'heavyHitter')).toHaveLength(0);
    const dmg = (ev: GameEvent[]): number => ev.filter((e): e is Extract<GameEvent, { type: 'damage' }> => e.type === 'damage').reduce((n, e) => n + e.amount, 0);
    expect(dmg(first) - dmg(second)).toBe(a.hero.proficiencyBonus);
    // It comes back the next turn.
    passRound(a);
    expect(feature(act(a, mainAttack(a.hero).id, 'f0', [12, 4, 4]), 'heavyHitter')).toHaveLength(1);
  });

  it('does not apply to a weapon without the Heavy property', () => {
    const pc = withFeat(fighter('a', 5), 'heavy_hitter', 'str');
    const a = arena(pc, [foeAt('f0', 4)]);
    expect(mainAttack(a.hero).effects ?? []).not.toContain('heavyWeapon');
    expect(feature(act(a, mainAttack(a.hero).id, 'f0', [12, 4, 4]), 'heavyHitter')).toHaveLength(0);
  });

  it('a critical hit opens a bonus-action melee attack, usable once', () => {
    const a = arena(hitter, [foeAt('f0', 4)]);
    const follow = a.hero.actions.find((x) => x.id.startsWith('heavy_')) as ActionDef;
    expect(a.combat.canUse(follow.id)).toMatchObject({ ok: false });
    act(a, mainAttack(a.hero).id, 'f0', [12, 4, 4]); // an ordinary hit
    expect(a.combat.canUse(follow.id).ok).toBe(false);
    const crit = act(a, mainAttack(a.hero).id, 'f0', [20, 4, 4, 4, 4]);
    expect(feature(crit, 'heavyFollowReady')).toHaveLength(1);
    expect(a.combat.canUse(follow.id).ok).toBe(true);
    const ev = act(a, follow.id, 'f0', [12, 4, 4]);
    expect(ev.some((e) => e.type === 'attackRoll')).toBe(true);
    expect(a.combat.turn.bonusUsed).toBe(true);
    expect(a.combat.canUse(follow.id).ok).toBe(false);
  });

  it('reducing a creature to 0 HP with a melee weapon opens it too; the grant ends with the turn', () => {
    const a = arena(hitter, [foeAt('f0', 4, 4, { hp: 1 }), foeAt('f1', 4, 5)]);
    const follow = a.hero.actions.find((x) => x.id.startsWith('heavy_')) as ActionDef;
    act(a, mainAttack(a.hero).id, 'f0', [12, 4, 4]);
    expect(a.combat.creature('f0')?.hp).toBe(0);
    expect(a.combat.canUse(follow.id).ok).toBe(true);
    passRound(a);
    expect(a.combat.canUse(follow.id).ok).toBe(false);
  });

  it('a kill with a ranged weapon does not open it', () => {
    const archer = withFeat(fighter('c', 5), 'heavy_hitter', 'str');
    const a = arena(archer, [foeAt('f0', 6, 4, { hp: 1 })]);
    const follow = a.hero.actions.find((x) => x.id.startsWith('heavy_'));
    const bow = a.hero.actions.find((x) => x.targeting.kind === 'creature' && !x.targeting.melee && x.id.startsWith('atk_')) as ActionDef;
    act(a, bow.id, 'f0', [12, 4, 4]);
    expect(a.combat.creature('f0')?.hp).toBe(0);
    if (follow) expect(a.combat.canUse(follow.id).ok).toBe(false);
  });

  it('the scripted hero takes the follow-up when it is available, and not before', () => {
    const a = arena(hitter, [foeAt('f0', 4, 4, { hp: 1 }), foeAt('f1', 4, 5)]);
    expect(heroUpkeep(a.combat, a.hero)).toBeNull();
    act(a, mainAttack(a.hero).id, 'f0', [12, 4, 4]);
    const cmd = heroUpkeep(a.combat, a.hero);
    expect(cmd).toMatchObject({ type: 'action', targetId: 'f1' });
    expect((cmd as { actionId: string }).actionId.startsWith('heavy_')).toBe(true);
  });
});

// ------------------------------------------------------------------------------ Long Reach

describe('Long Reach', () => {
  const polearm = (id: string, feat = true): PlayerCharacter => {
    const base = withItems(fighter('b', 5), id);
    const pc: PlayerCharacter = { ...base, equipped: { armor: base.equipped.armor, mainHand: id } };
    return feat ? withFeat(pc, 'long_reach', 'str') : pc;
  };

  it('gives a butt strike with a spear, glaive, halberd, pike or quarterstaff, and not with a longsword', () => {
    for (const id of ['spear', 'glaive', 'halberd', 'pike', 'quarterstaff']) {
      const hero = toCreature(polearm(id), { x: 0, y: 0 });
      const butt = hero.actions.find((a) => a.id === `butt_${id}`);
      expect(butt, id).toBeDefined();
      expect(butt).toMatchObject({ cost: 'bonus' });
      expect(butt?.damage?.[0]?.type).toBe('bludgeoning');
      expect(butt?.damage?.[0]?.dice.startsWith('1d4')).toBe(true);
      expect(mainAttack(hero).effects).toContain('reachMain');
      expect(butt?.attack?.bonus).toBe(mainAttack(hero).attack?.bonus);
      expect(toCreature(polearm(id, false), { x: 0, y: 0 }).actions.some((a) => a.id.startsWith('butt_'))).toBe(false);
    }
    const sword = withFeat(fighter('a', 5), 'long_reach', 'str');
    expect(toCreature(sword, { x: 0, y: 0 }).actions.some((a) => a.id.startsWith('butt_'))).toBe(false);
  });

  it('the butt strike needs an attack with the weapon first, and costs the bonus action', () => {
    const a = arena(polearm('glaive'), [foeAt('f0', 4)]);
    expect(a.combat.canUse('butt_glaive')).toMatchObject({ ok: false });
    act(a, 'atk_glaive', 'f0', [12, 4, 4]);
    expect(a.combat.canUse('butt_glaive').ok).toBe(true);
    const ev = act(a, 'butt_glaive', 'f0', [12, 3]);
    const hit = ev.find((e) => e.type === 'damage') as Extract<GameEvent, { type: 'damage' }>;
    expect(hit.damageType).toBe('bludgeoning');
    expect(hit.amount).toBe(3 + Math.floor((finalAbilities(polearm('glaive').build).str - 10) / 2));
    expect(a.combat.turn.bonusUsed).toBe(true);
    expect(a.combat.canUse('butt_glaive').ok).toBe(false);
  });

  /** Foes start 4 cells away (glaive reach is 2 cells) and walk in; returns the events of the round. */
  function approach(pc: PlayerCharacter, foes: Creature[]): GameEvent[] {
    const a = arena(pc, foes);
    return passRound(a, [10, 10, 10, 10]);
  }

  it('a creature entering the reach draws one Reaction attack; two foes entering cost only one', () => {
    const ev = approach(polearm('glaive'), [foeAt('f0', 8), foeAt('f1', 8, 5)]);
    const reach = used(ev, 'Reach Attack');
    expect(reach).toHaveLength(1);
    expect((reach[0] as { creatureId: string }).creatureId).toBe('player');
    // It happened before the foe got to attack.
    const firstAttack = ev.findIndex((e) => e.type === 'attackRoll' && e.attackerId !== 'player');
    expect(ev.indexOf(reach[0] as GameEvent)).toBeLessThan(firstAttack);
  });

  it('the scripted hero makes the butt strike after its attack', () => {
    const a = arena(polearm('glaive'), [foeAt('f0', 4)]);
    expect(heroUpkeep(a.combat, a.hero)).toBeNull();
    act(a, 'atk_glaive', 'f0', [12, 4, 4]);
    expect(heroUpkeep(a.combat, a.hero)).toMatchObject({ type: 'action', actionId: 'butt_glaive', targetId: 'f0' });
  });

  it('works with a spear (range 1) when the foe steps adjacent, and does nothing without the feat', () => {
    expect(used(approach(polearm('spear'), [foeAt('f0', 6)]), 'Reach Attack')).toHaveLength(1);
    expect(used(approach(polearm('glaive', false), [foeAt('f0', 8)]), 'Reach Attack')).toHaveLength(0);
  });

  it('is not triggered by a creature already in reach, and is not an opportunity attack (Disengage does not stop it)', () => {
    const a = arena(polearm('glaive'), [foeAt('f0', 5)]); // already within 2 cells
    a.rng.queue = [10];
    const stay = passRound(a, [10, 10]);
    expect(used(stay, 'Reach Attack')).toHaveLength(0);
    // Another creature walks in while Disengaged.
    const b = arena(polearm('glaive'), [foeAt('f1', 8)]);
    b.combat.execute({ type: 'endTurn' });
    b.rng.queue = [10, 10];
    b.combat.execute({ type: 'action', actionId: 'disengage', targetId: undefined as unknown as string });
    const ev = b.combat.execute({ type: 'move', path: [{ x: 7, y: 4 }, { x: 6, y: 4 }, { x: 5, y: 4 }] });
    expect(used(ev, 'Reach Attack')).toHaveLength(1);
  });
});

// ------------------------------------------------------------------------------ Bulwark

describe('Bulwark', () => {
  const shield = fighter('a', 4);
  const bulwark = withFeat(shield, 'bulwark', 'str');
  const shoveChance = (foe: Creature, queue: number[], pc = bulwark, opts: Parameters<typeof arena>[2] = {}): { a: Arena; ev: GameEvent[] } => {
    const a = arena(pc, [foe], opts);
    const ev = act(a, mainAttack(a.hero).id, foe.id, queue);
    return { a, ev };
  };
  const prone = (c: Creature | undefined): boolean => !!c?.conditions.some((x) => x.condition === 'prone');

  it('sets its flag only while a shield is on the arm', () => {
    expect(hasFlag(toCreature(bulwark, { x: 0, y: 0 }), 'bulwark')).toBe(true);
    expect(hasFlag(toCreature(bulwark, { x: 0, y: 0 }), 'bulwarkSave')).toBe(true);
    const bare = { ...bulwark, equipped: { ...bulwark.equipped } };
    delete bare.equipped.offHand;
    const noShield = toCreature(bare, { x: 0, y: 0 });
    expect(hasFlag(noShield, 'bulwark')).toBe(false);
    expect(hasFlag(noShield, 'bulwarkSave')).toBe(true);
    expect(hasFlag(toCreature(shield, { x: 0, y: 0 }), 'bulwark')).toBe(false);
  });

  it('knocks the target Prone when its Strength save fails, after a melee hit', () => {
    const { a, ev } = shoveChance(foeAt('f0', 4), [12, 4, 1]);
    expect(feature(ev, 'bulwark')).toHaveLength(1);
    expect(prone(a.combat.creature('f0'))).toBe(true);
    const dc = ev.filter((e): e is Extract<GameEvent, { type: 'saveRoll' }> => e.type === 'saveRoll').pop();
    expect(dc?.ability).toBe('str');
    expect(dc?.dc).toBe(8 + Math.floor((finalAbilities(bulwark.build).str - 10) / 2) + a.hero.proficiencyBonus);
    // A saved target stays up.
    const saved = shoveChance(foeAt('f0', 4), [12, 4, 20]);
    expect(prone(saved.a.combat.creature('f0'))).toBe(false);
  });

  it('works once per turn, and not for a feat-less hero', () => {
    const five = withFeat(fighter('a', 5), 'bulwark', 'str');
    const a = arena(five, [foeAt('f0', 4)]);
    const first = act(a, mainAttack(a.hero).id, 'f0', [12, 4, 20]);
    const second = act(a, mainAttack(a.hero).id, 'f0', [12, 4, 20]);
    expect(feature(first, 'bulwark')).toHaveLength(1);
    expect(feature(second, 'bulwark')).toHaveLength(0);
    expect(feature(shoveChance(foeAt('f0', 4), [12, 4, 1], shield).ev, 'bulwark')).toHaveLength(0);
  });

  it('needs the target to be no more than one size larger', () => {
    expect(feature(shoveChance(foeAt('f0', 4, 4, { size: 'large' }), [12, 4, 1]).ev, 'bulwark')).toHaveLength(1);
    expect(feature(shoveChance(foeAt('f0', 4, 4, { size: 'huge' }), [12, 4, 1]).ev, 'bulwark')).toHaveLength(0);
  });

  it('is not used after a miss, or on a reaction attack', () => {
    expect(feature(shoveChance(foeAt('f0', 4, 4, { ac: 99 }), [3, 1]).ev, 'bulwark')).toHaveLength(0);
    // The foe walks away: the hero's opportunity attack hits (and could not shove).
    const a = arena(bulwark, [foeAt('f0', 4)]);
    a.combat.execute({ type: 'endTurn' });
    a.rng.queue = [12, 4, 1, 1];
    const away = a.combat.execute({ type: 'move', path: [{ x: 5, y: 4 }] });
    expect(used(away, 'Opportunity Attack')).toHaveLength(1);
    expect(feature(away, 'bulwark')).toHaveLength(0);
  });

  it('pushes instead of knocking Prone when the push sends the target into a pit', () => {
    const pit = createOpenRoomNav(50, 9, { chasms: [{ x: 5, y: 4 }] });
    const { a, ev } = shoveChance(foeAt('f0', 4), [12, 4, 1, 3], bulwark, { nav: pit });
    expect(ev.some((e) => e.type === 'hazard')).toBe(true);
    expect((feature(ev, 'bulwark')[0] as { label: string }).label).toBe('Bulwark: Push');
    expect(a.combat.creature('f0')?.hp).toBeLessThan(500);
  });

  it('pushes 5 ft instead of Prone when the hero\'s next attacks are ranged', () => {
    const arch = withFeat(fighter('c', 5), 'bulwark', 'str'); // an archer with a shield and a sword in hand
    const a = arena(arch, [foeAt('f0', 4)]);
    const sword = a.hero.actions.find((x) => x.id.startsWith('atk_') && x.targeting.kind === 'creature' && x.targeting.melee) as ActionDef;
    // Make the bow clearly the better weapon for the rest of the Attack action.
    for (const x of a.hero.actions) if (x.targeting.kind === 'creature' && !x.targeting.melee && x.id.startsWith('atk_')) x.damage = [{ dice: '4d12', type: 'piercing' }];
    act(a, sword.id, 'f0', [12, 4, 1]);
    expect(a.combat.creature('f0')?.pos.x).toBe(5);
    expect(prone(a.combat.creature('f0'))).toBe(false);
  });

  it('a Dexterity save that succeeds against a half-damage effect takes no damage; a failure takes full', () => {
    const blast: ActionDef = { id: 'blast', name: 'Blast', description: '', cost: 'action', targeting: { kind: 'creature', melee: false, range: 6 }, save: { ability: 'dex', dc: 1, halfOnSave: true }, damage: [{ dice: '20', type: 'fire' }] };
    const lost = (pc: PlayerCharacter, dc: number): number => {
      const foe = foeAt('f0', 4);
      foe.actions = [{ ...blast, save: { ability: 'dex', dc, halfOnSave: true } }];
      const a = arena(pc, [foe]);
      a.combat.execute({ type: 'endTurn' });
      a.rng.queue = [10];
      const hp = a.hero.hp;
      a.combat.execute({ type: 'action', actionId: 'blast', targetId: 'player' });
      return hp - a.hero.hp;
    };
    expect(lost(shield, 1)).toBe(10);
    expect(lost(bulwark, 1)).toBe(0);
    expect(lost(bulwark, 40)).toBe(20);
    // Other abilities are unchanged, and the shield is not needed for this half.
    const noShield = { ...bulwark, equipped: { ...bulwark.equipped } };
    delete noShield.equipped.offHand;
    expect(lost(noShield, 1)).toBe(0);
  });
});

// ------------------------------------------------------------------------------ Warden

describe('Warden', () => {
  const base = fighter('a', 5);
  const warden = withFeat(base, 'warden', 'str');
  /** A foe next to the hero walks away on its turn. */
  function leave(pc: PlayerCharacter, d20: number[], disengage = false): { a: Arena; ev: GameEvent[] } {
    const a = arena(pc, [foeAt('f0', 4)]);
    a.combat.execute({ type: 'endTurn' });
    expect(a.combat.activeId).toBe('f0');
    a.rng.queue = d20;
    const ev: GameEvent[] = [];
    if (disengage) ev.push(...a.combat.execute({ type: 'action', actionId: 'disengage', targetId: undefined as unknown as string }));
    ev.push(...a.combat.execute({ type: 'move', path: [{ x: 5, y: 4 }, { x: 6, y: 4 }] }));
    return { a, ev };
  }

  it('an opportunity attack that hits stops the creature, speed 0 for the rest of its turn', () => {
    const { a, ev } = leave(warden, [15, 4, 4]);
    expect(used(ev, 'Opportunity Attack')).toHaveLength(1);
    expect(feature(ev, 'wardenHold')).toHaveLength(1);
    expect(a.combat.creature('f0')?.pos).toEqual({ x: 4, y: 4 });
    expect(a.combat.turn.movementLeft).toBe(0);
    expect(() => a.combat.execute({ type: 'move', path: [{ x: 5, y: 4 }] })).toThrow();
    // A Dash does not give it speed back.
    expect(a.combat.canUse('dash').ok).toBe(false);
  });

  it('a missed opportunity attack holds nothing, and without the feat the foe walks on', () => {
    const miss = leave({ ...warden }, [1, 1]);
    expect(feature(miss.ev, 'wardenHold')).toHaveLength(0);
    expect(miss.a.combat.creature('f0')?.pos).toEqual({ x: 6, y: 4 });
    const plain = leave(base, [15, 4, 4]);
    expect(plain.a.combat.creature('f0')?.pos).toEqual({ x: 6, y: 4 });
  });

  it('creatures provoke even if they took Disengage (and not from a hero without the feat)', () => {
    expect(used(leave(warden, [15, 4, 4], true).ev, 'Opportunity Attack')).toHaveLength(1);
    expect(used(leave(base, [15, 4, 4], true).ev, 'Opportunity Attack')).toHaveLength(0);
  });

  /** An ally of the hero (the companion's place) stands next to the foe, which attacks it. */
  function attackAlly(pc: PlayerCharacter, foePos: GridPos, allyPos: GridPos): { a: Arena; ev: GameEvent[] } {
    const ally = instantiateMonster(mon({ id: 'pal', ac: 5, hp: 100 }), 'pal', allyPos);
    ally.faction = 'ally';
    const a = arena(pc, [ally, foeAt('f0', foePos.x, foePos.y)]);
    // Skip to the foe's turn.
    for (let i = 0; i < 6 && a.combat.activeId !== 'f0'; i++) a.combat.execute({ type: 'endTurn' });
    a.rng.queue = [10, 10, 12, 4, 4];
    const ev = a.combat.execute({ type: 'action', actionId: 'poke', targetId: 'pal' });
    return { a, ev };
  }

  it('answers an attack on an ally with a Reaction melee attack, after the attack resolves', () => {
    const { a, ev } = attackAlly(warden, { x: 4, y: 4 }, { x: 4, y: 5 });
    const w = used(ev, 'Warden');
    expect(w).toHaveLength(1);
    expect((w[0] as { creatureId: string }).creatureId).toBe('player');
    const idx = ev.findIndex((e) => e.type === 'attackRoll' && e.attackerId === 'f0');
    expect(ev.indexOf(w[0] as GameEvent)).toBeGreaterThan(idx);
    expect(a.combat.creature('f0')?.hp).toBeLessThan(500);
  });

  it('does not answer an attack on the Warden itself, an enemy out of reach, a spent Reaction, or without the feat', () => {
    const selfHit = arena(warden, [foeAt('f0', 4)]);
    selfHit.combat.execute({ type: 'endTurn' });
    selfHit.rng.queue = [10];
    expect(used(selfHit.combat.execute({ type: 'action', actionId: 'poke', targetId: 'player' }), 'Warden')).toHaveLength(0);
    expect(used(attackAlly(warden, { x: 7, y: 5 }, { x: 7, y: 6 }).ev, 'Warden')).toHaveLength(0);
    expect(used(attackAlly(base, { x: 4, y: 4 }, { x: 4, y: 5 }).ev, 'Warden')).toHaveLength(0);
    // One Reaction per round: a second foe attacking the ally is not answered.
    const ally = instantiateMonster(mon({ id: 'pal', ac: 5, hp: 100 }), 'pal', { x: 4, y: 5 });
    ally.faction = 'ally';
    const a = arena(warden, [ally, foeAt('f0', 4, 4), foeAt('f1', 3, 5)]);
    let answered = 0;
    a.combat.execute({ type: 'endTurn' });
    for (let i = 0; i < 10 && a.combat.activeId !== 'player'; i++) {
      if (a.combat.activeId === 'f0' || a.combat.activeId === 'f1') {
        a.rng.queue = [10, 10, 12, 4, 4, 10, 10];
        answered += used(a.combat.execute({ type: 'action', actionId: 'poke', targetId: 'pal' }), 'Warden').length;
      }
      a.combat.execute({ type: 'endTurn' });
    }
    expect(answered).toBe(1);
  });
});

// ------------------------------------------------------------------------------ Steady Focus

describe('Steady Focus', () => {
  const pal = neutral(levelled(quiet(paladinBuild('a', 'human', undefined, 'criminal')), 4));
  const focus = withFeat(pal, 'steady_focus', 'cha');

  /** The paladin concentrates on Shield of Faith, then a foe hits it; the concentration save is scripted. */
  function concentrationHolds(pc: PlayerCharacter, save: number[]): boolean {
    const a = arena(pc, [foeAt('f0', 4)]);
    a.rng.queue = [];
    a.combat.execute({ type: 'action', actionId: 'spell_shield_of_faith', targetId: 'player' });
    expect(a.hero.resources['_concentration']).toBeDefined();
    a.combat.execute({ type: 'endTurn' });
    a.rng.queue = [15, ...save];
    a.combat.execute({ type: 'action', actionId: 'poke', targetId: 'player' });
    return a.hero.resources['_concentration'] !== undefined;
  }

  it('rolls the Constitution save to keep concentration with Advantage', () => {
    // Two d20s are rolled with Advantage and the higher counts; a plain save uses the first.
    expect(concentrationHolds(pal, [2, 19])).toBe(false);
    expect(concentrationHolds(focus, [2, 19])).toBe(true);
    expect(concentrationHolds(focus, [2, 3])).toBe(false);
  });

  it('turns an opportunity attack into the better attack cantrip', () => {
    const wk = neutral(levelled(quiet(wizardKnightBuild('a', 'human', undefined, 'criminal')), 3));
    const run = (pc: PlayerCharacter, weaponDamage: string): string => {
      const a = arena(pc, [foeAt('f0', 4, 4, { ac: 14 })]);
      for (const x of a.hero.actions) if (x.id.startsWith('atk_')) x.damage = [{ dice: weaponDamage, type: 'slashing' }];
      a.combat.execute({ type: 'endTurn' });
      a.rng.queue = [15, 4, 4, 4, 4];
      const ev = a.combat.execute({ type: 'move', path: [{ x: 5, y: 4 }] });
      return (used(ev, 'Opportunity Attack')[0] as { name: string }).name;
    };
    const withFocus = withFeat(wk, 'steady_focus', 'int');
    // A weak weapon: the melee cantrip is better.
    expect(run(withFocus, '1')).toBe('Opportunity Attack (Shocking Grasp)');
    // A strong weapon stays the weapon.
    expect(run(withFocus, '4d12+10')).toMatch(/Opportunity Attack \((?!Shocking Grasp|Fire Bolt)/);
    // Without the feat it is always the weapon.
    expect(run(wk, '1')).not.toMatch(/Shocking Grasp|Fire Bolt/);
  });
});

// ------------------------------------------------------------------------------ Guarded Mind

describe('Guarded Mind', () => {
  const base = fighter('a', 5);
  const guarded = withFeat(base, 'guarded_mind', 'dex');
  const save = (ability: 'int' | 'wis' | 'cha' | 'str', over: Partial<ActionDef>): ActionDef => ({
    id: 'hex', name: 'Hex', description: '', cost: 'action', targeting: { kind: 'creature', melee: false, range: 6 }, save: { ability, dc: 40, halfOnSave: false }, ...over,
  });
  /** The foe casts `a` at the hero `times` times (each a failing save); the result: [times it hurt or applied]. */
  function cast(pc: PlayerCharacter, a: ActionDef, times = 2): { hero: Creature; results: number[] } {
    const foe = foeAt('f0', 4);
    foe.actions = [a];
    const ar = arena(pc, [foe]);
    const results: number[] = [];
    for (let i = 0; i < times; i++) {
      ar.combat.execute({ type: 'endTurn' });
      ar.rng.queue = [10, 10];
      const hp = ar.hero.hp;
      const conds = ar.hero.conditions.length;
      ar.combat.execute({ type: 'action', actionId: 'hex', targetId: 'player' });
      results.push(hp - ar.hero.hp + (ar.hero.conditions.length - conds));
      ar.hero.conditions = [];
      while (ar.combat.activeId !== 'player') ar.combat.execute({ type: 'endTurn' });
    }
    return { hero: ar.hero, results };
  }

  it('is a once-per-rest pool, stored on the hero and refilled by rests', () => {
    const next = applyLevelUp(levelled(heroBuild('a'), 3), { ...suggestedLevelChoices(levelled(heroBuild('a'), 3)), asi4: 'feat:guarded_mind', asi4_ability: 'dex' });
    expect(next.resources['guardedMind']).toMatchObject({ current: 1, max: 1, refresh: 'shortRest' });
    expect(toCreature(guarded, { x: 0, y: 0 }).resources['guardedMind']?.current).toBe(1);
    expect(toCreature(base, { x: 0, y: 0 }).resources['guardedMind']).toBeUndefined();
    const spent = { ...next, resources: { ...next.resources, guardedMind: { ...next.resources['guardedMind']!, current: 0 } } };
    expect(takeShortRest(spent, new Rng(1)).pc.resources['guardedMind']?.current).toBe(1);
    expect(longRest(spent).resources['guardedMind']?.current).toBe(1);
  });

  it('turns a failed Wisdom save that would impose a condition into a success, once', () => {
    const frighten = save('wis', { applies: { condition: 'frightened', rounds: 3 } });
    const { results, hero } = cast(guarded, frighten, 2);
    expect(results).toEqual([0, 1]); // saved, then frightened
    expect(hero.resources['guardedMind']?.current).toBe(0);
    expect(cast(base, frighten, 1).results).toEqual([1]);
  });

  it('also covers Intelligence and Charisma, and a save for 15 or more damage', () => {
    expect(cast(guarded, save('int', { applies: { condition: 'stunned', rounds: 1 } }), 1).results).toEqual([0]);
    expect(cast(guarded, save('cha', { applies: { condition: 'charmed', rounds: 1 } }), 1).results).toEqual([0]);
    expect(cast(guarded, save('wis', { damage: [{ dice: '20', type: 'psychic' }] }), 1).results).toEqual([0]);
  });

  it('is kept for a save that does little, and does not cover other abilities', () => {
    const small = cast(guarded, save('wis', { damage: [{ dice: '5', type: 'psychic' }] }), 1);
    expect(small.results).toEqual([5]);
    expect(small.hero.resources['guardedMind']?.current).toBe(1);
    const strong = cast(guarded, save('str', { applies: { condition: 'prone' } }), 1);
    expect(strong.results).toEqual([1]);
    expect(strong.hero.resources['guardedMind']?.current).toBe(1);
  });

  it('a creature the hero hits has disadvantage on its next concentration save', () => {
    const sg = mon({ id: 'cleric', ac: 1, hp: 500, hpDice: '3d6', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, actions: [
      { id: 'sg', name: 'Spirit Guardians', description: '', cost: 'action', icon: 'spell', targeting: { kind: 'point', range: 0, area: { shape: 'sphere', size: 3 } }, save: { ability: 'wis', dc: 13, halfOnSave: true }, damage: [{ dice: '3d8', type: 'radiant' }], effects: ['spiritGuardians', 'concentration:100'] },
    ] });
    const holds = (pc: PlayerCharacter, queue: number[]): boolean => {
      const foe = instantiateMonster(sg, 'f0', { x: 4, y: 4 });
      const a = arena(pc, [foe]);
      a.combat.execute({ type: 'endTurn' });
      a.rng.queue = [10, 10, 10];
      a.combat.execute({ type: 'action', actionId: 'sg', point: { x: 4, y: 4 } } as never);
      expect(foe.resources['_concentration']).toBeDefined();
      a.combat.execute({ type: 'endTurn' });
      expect(a.combat.activeId).toBe('player');
      a.rng.queue = [12, 4, ...queue];
      a.combat.execute({ type: 'action', actionId: mainAttack(a.hero).id, targetId: 'f0' });
      return foe.resources['_concentration'] !== undefined;
    };
    // Disadvantage takes the lower of the two d20s; a plain save uses the first.
    expect(holds(guarded, [20, 1])).toBe(false);
    expect(holds(base, [20, 1])).toBe(true);
  });
});

// ------------------------------------------------------------------------------ Ghost

describe('Ghost', () => {
  const base = neutral(levelled(quiet(rangerBuild('a', 'human', undefined, 'criminal')), 5));
  const ghost = withFeat(base, 'ghost', 'dex');
  const walls: GridPos[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((y) => ({ x: 8, y })); // a gap at (8, 10)
  const room = createOpenRoomNav(20, 11, { walls });
  const sneak = { bonus: 30, mode: 'normal' as const };

  /** The hero hides behind the wall, then slips through the gap and shoots the lost foe with the given d20s. */
  function strike(pc: PlayerCharacter, d20: number[]): Arena {
    const foe = foeAt('f0', 12, 5, { ac: 25, speed: 0 });
    const a = arena(pc, [foe], { nav: room, at: { x: 3, y: 5 }, heroStealth: sneak });
    a.rng.queue = [10];
    a.combat.execute({ type: 'endTurn' });
    while (a.combat.activeId !== 'player') runAiTurn(a.combat, room);
    expect(a.combat.heroHidden()).toBe(true);
    a.combat.execute({ type: 'move', path: [{ x: 4, y: 6 }, { x: 5, y: 7 }, { x: 6, y: 8 }, { x: 7, y: 9 }, { x: 7, y: 10 }, { x: 8, y: 10 }] });
    const bow = a.hero.actions.find((x) => x.id.startsWith('atk_') && x.targeting.kind === 'creature' && !x.targeting.melee) as ActionDef;
    a.rng.queue = d20;
    a.combat.execute({ type: 'action', actionId: bow.id, targetId: 'f0' });
    return a;
  }

  it('an attack from hiding that misses does not reveal the hero', () => {
    const a = strike(ghost, [2, 3]); // advantage from hiding: both dice low
    expect(a.combat.lostTrack().map((l) => l.id)).toEqual(['f0']);
    expect(a.combat.heroHidden()).toBe(true);
  });

  it('a hit still reveals the hero, and so does a miss without the feat', () => {
    expect(strike(ghost, [18, 18, 4, 4]).combat.heroHidden()).toBe(false);
    expect(strike(base, [2, 3]).combat.heroHidden()).toBe(false);
  });

  it('gives Advantage on the end-of-turn hide check', () => {
    const check = (pc: PlayerCharacter, mode: 'normal' | 'disadvantage'): boolean => {
      const a = arena(pc, [foeAt('f0', 12, 5, { speed: 0 })], { nav: room, at: { x: 3, y: 5 }, heroStealth: { bonus: 5, mode } });
      a.rng.queue = [3, 20]; // against passive Perception 10: 3 + 5 fails, 20 + 5 succeeds
      a.combat.execute({ type: 'endTurn' });
      return a.combat.heroHidden();
    };
    expect(check(base, 'normal')).toBe(false);
    expect(check(ghost, 'normal')).toBe(true);
    // Advantage cancels the Disadvantage of noisy armor: one d20 is rolled.
    const noisy = arena(ghost, [foeAt('f0', 12, 5, { speed: 0 })], { nav: room, at: { x: 3, y: 5 }, heroStealth: { bonus: 5, mode: 'disadvantage' } });
    noisy.rng.queue = [20, 3];
    noisy.combat.execute({ type: 'endTurn' });
    expect(noisy.combat.heroHidden()).toBe(true);
    expect(noisy.rng.queue).toEqual([3]);
  });
});
