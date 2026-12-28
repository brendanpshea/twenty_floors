import { FLIGHT } from '../rules/flight';
import { COMPANION_JOIN_LEVEL } from '../core/types';
import * as nodeFs from 'node:fs';
import type { CompanionState, PlayerCharacter, ThemeId } from '../core/types';
import { applyRally, companionFeats, addTimedEffect, bondHeroLevel, ENCOUNTER_TUNING, bestPotion, shopStock, applyLevelUp, companionLongRest, createCharacter, enterFloor, expertPolicy, expertStance, makeExpertPolicy, playerPolicy, requireCompanion, suggestedLevelChoices, withScheduledCollar, expectedTomesAt, withReadTomes } from '../rules';
import { clericBuild, paladinBuild, rangerBuild, warlockBuild, wizardKnightBuild, heroBuild } from './builds';
import { scheduleGear, simulateFloor } from './index';
import { fitSmith } from './run';
import { arrivalPotions, fitSkills, withBoughtWare, withSmithGear } from './smithEconomy';
import { ATTUNEMENT_LIMIT } from '../core/types';
import { withScheduledBlessings } from '../rules/blessings';
import { GEAR_SCHEDULE } from '../rules/gearSchedule';
import { getItem } from '../rules/items';
import { SKILL_SIM } from './floor';
import { DISGUISE_CONTROL, DISGUISE_TUNING, PLAIN_TALK } from '../rules/disguise';
import { BLADE_TUNING } from '../data/boundBlade';
import { BLADE_BOT } from '../rules/warlockPolicy';

/** Kit a (and the hammer variant h) keeps the Defense style; every other kit takes its own natural style (b great weapon, c archery, d two-weapon fighting). */
function ownStyle(kit: string): string | undefined {
  return kit === 'a' || kit === 'h' ? 'defense' : undefined;
}

/**
 * Experiment knobs of the Bound Blade patron (HOUSE RULE, src/data/boundBlade.ts BLADE_TUNING and the bot BLADE_BOT), set from the environment:
 * FIT_BRAND_USES="1:1,5:2,11:3,17:4" (from level:uses, a short rest), FIT_BRAND_CRIT=19, FIT_BRAND_DMG=1 (times the proficiency bonus), FIT_SHADE="6:1,14:2" or 0 (a long rest),
 * FIT_CURSES=1 (uses a short rest, 0 off), FIT_CURSES_ON=4, FIT_SMITE_KEEP=0 (slots kept in Auto), FIT_BLADE_FIRST=brand|hex, FIT_BLADE_MIN_HP=40.
 */
function applyBladeKnobs(env: Record<string, string | undefined>): void {
  const steps = (v: string): [number, number][] => (v === '0' ? [] : v.split(',').map((p) => p.split(':').map(Number) as [number, number]));
  if (env['FIT_BRAND_USES']) BLADE_TUNING.brandUses = steps(env['FIT_BRAND_USES']);
  if (env['FIT_SHADE']) BLADE_TUNING.shadeUses = steps(env['FIT_SHADE']);
  if (env['FIT_BRAND_CRIT']) BLADE_TUNING.critFrom = Number(env['FIT_BRAND_CRIT']);
  if (env['FIT_BLADE_FLAT']) BLADE_TUNING.weaponBonus = Number(env['FIT_BLADE_FLAT']);
  if (env['FIT_BRAND_DMG']) BLADE_TUNING.damageFactor = Number(env['FIT_BRAND_DMG']);
  if (env['FIT_CURSES']) BLADE_TUNING.cursesUses = Number(env['FIT_CURSES']);
  if (env['FIT_CURSES_ON']) BLADE_TUNING.cursesOn = Number(env['FIT_CURSES_ON']);
  if (env['FIT_SMITE_KEEP']) BLADE_TUNING.smiteKeep = Number(env['FIT_SMITE_KEEP']);
  if (env['FIT_BLADE_FIRST']) BLADE_BOT.first = env['FIT_BLADE_FIRST'] === 'hex' ? 'hex' : 'brand';
  if (env['FIT_BLADE_EB']) BLADE_BOT.blast = env['FIT_BLADE_EB'] !== '0';
  if (env['FIT_BLADE_MIN_HP']) BLADE_BOT.minRoomHp = Number(env['FIT_BLADE_MIN_HP']);
}

/** A hero at the floor's level in the design gear schedule, rested, with a Blink Dog of the right level from floor 4. */
export function arriveAt(depth: number, kit = 'a', companionId = 'blink_dog'): { pc: PlayerCharacter; companion?: CompanionState } {
  // Kit 'h' (experiment): the Defender with a warhammer (Push mastery, 1d8 versatile like the longsword) and its mastery.
  // FIT_CLASS=paladin|ranger|warlock|warlock_blade (the Bound Blade patron)|wizard_knight measures another class with the same harness (its kit a).
  const fitClass = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['FIT_CLASS'];
  applyBladeKnobs((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {});
  const fitKit = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['FIT_KIT'];
  // FIT_SPECIES=hopling|whiskerfolk|... measures another species with the same harness (default human).
  const fitSpecies = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['FIT_SPECIES'] ?? 'human';
  let pc = createCharacter(
    fitClass === 'warlock' ? warlockBuild(fitKit ?? 'a', fitSpecies) : fitClass === 'warlock_blade' ? warlockBuild('c', fitSpecies) : fitClass === 'paladin' ? paladinBuild(fitKit ?? 'a', fitSpecies) : fitClass === 'cleric' ? clericBuild(fitKit ?? 'a', fitSpecies) : fitClass === 'ranger' ? rangerBuild(fitKit ?? 'a', fitSpecies) : fitClass === 'wizard_knight' ? wizardKnightBuild(fitKit ?? 'a', fitSpecies) : heroBuild(fitKit ?? (kit === 'h' ? 'a' : kit), fitSpecies, ownStyle(fitKit ?? kit)),
  );
  if (kit === 'h') pc = hammerKit(pc);
  while (pc.level < depth) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  pc = applyRally(pc);
  // FIT_FLY=off|spell|boots (experiment, HOUSE RULE flight): off, the Warlock bot never goes aloft (the baseline); spell, it casts Fly (class level 5) and takes off;
  // boots, it wears Winged Boots from floor 3 (a third attunement: the last one worn is given up) and takes off, with no Fly spell.
  const fitFly = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['FIT_FLY'];
  FLIGHT.lowCeilings = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['FIT_FLY_CEIL'] !== 'none';
  FLIGHT.bootsFights = Number((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['FIT_FLY_CHARGES'] ?? 3);
  if (fitFly) {
    FLIGHT.bot = fitFly !== 'off';
    FLIGHT.castFly = fitFly === 'spell';
  }
  // FIT_POLICY=always: the harness hero uses its riders (Smite, Hunter's Mark) at every chance.
  if ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['FIT_POLICY'] === 'always') pc = { ...pc, riderPolicy: { smite: 'always', mark: 'always' } };
  // FIT_MARK=off|smart|always (experiment): the Ranger's Hunter's Mark policy (it costs the bonus action, so a two-blade Ranger gives up its off-hand attack for it).
  const fitMark = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['FIT_MARK'];
  if (fitMark === 'off' || fitMark === 'smart' || fitMark === 'always') pc = { ...pc, riderPolicy: { ...(pc.riderPolicy ?? {}), mark: fitMark } };
  // FIT_SMITH=1: the plain gear is what the smith's gold bought on the way (withSmithGear); the schedule gives only its treasure.
  if (fitSmith()) pc = withSmithGear(pc, depth);
  const bought = pc.inventory.map((s) => s.itemId);
  pc = scheduleGear(pc);
  if (fitSkills()) pc = withBoughtWare(pc, bought);
  if (fitFly === 'boots' && depth >= 3 && pc.build.classId === 'warlock') {
    // The boots take the feet slot and the third attunement (the last one the schedule worn is given up: `dropped` is printed by the report).
    const attuned = (pc.attuned ?? []).slice(0, 2);
    pc = { ...pc, worn: { ...pc.worn, feet: 'winged_boots' }, attuned: [...attuned, 'winged_boots'] };
  }
  // FIT_NO_SHIELD=1 (experiment): the harness hero carries no shield (an archer by the SRD two-handed bow rule).
  if ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['FIT_NO_SHIELD'] && pc.equipped.offHand && getItem(pc.equipped.offHand)?.kind === 'shield') pc = { ...pc, equipped: { ...pc.equipped, offHand: undefined } };
  // FIT_RUNES=1 (experiment): runed weapons in the place of the scheduled +N ones (see withRunes).
  if ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['FIT_RUNES']) pc = withRunes(pc, depth, fitClass, fitClass === 'ranger' ? (fitKit ?? 'a') === 'a' : (!fitClass || fitClass === 'fighter') && (fitKit ?? kit) === 'c');
  // Stat tomes at the expected pace of real runs (src/rules/tomes.ts expectedTomesAt: 1 from floor 10, 2 from 15, 3 on 20), each of the ability the hero needs most.
  // FIT_NO_TOMES=1 measures without them.
  if (!(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['FIT_NO_TOMES']) pc = withReadTomes(pc, expectedTomesAt(depth));
  // One gift from each shrine on the way (src/rules/blessings.ts). FIT_NO_BLESSINGS=1 measures without them.
  if (!(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['FIT_NO_BLESSINGS']) pc = withScheduledBlessings(pc, depth);
  pc = enterFloor(pc);
  // FIT_WL_AC=B|C|D (experiment, Warlock only): B a shield; C scheduled medium armor and shield (+N on the martial schedule); D is C plus +2 hit points a level.
  const wlAc = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['FIT_WL_AC'];
  if (wlAc && pc.build.classId === 'warlock') pc = withWarlockAc(pc, wlAc);
  // Mask of Many Faces is a free invocation of every Warlock from level 2, so the harness Warlock talks to unaware groups (src/rules/disguise.ts).
  // FIT_NO_DISGUISE=1 turns the talk off (the comparison).
  const env0 = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
  DISGUISE_CONTROL.mode = env0['FIT_NO_DISGUISE'] ? 'off' : 'auto';
  // FIT_NO_TALK=1: no plain talk (every class but the Warlock). FIT_NO_CAGES=1: locked cages are left alone.
  PLAIN_TALK.enabled = !env0['FIT_NO_TALK'];
  SKILL_SIM.cages = !env0['FIT_NO_CAGES'];
  // FIT_TALK_TIERS=0,3,6 and FIT_TALK_NOISE=8 (experiments): the ask tiers (ignore, leave, attack) and the wake-up range of an ignored group.
  if (env0['FIT_TALK_TIERS']) {
    const [i, l, at] = env0['FIT_TALK_TIERS'].split(',').map(Number);
    Object.assign(DISGUISE_TUNING.tier, { ignore: i, leave: l, attack: at });
  }
  if (env0['FIT_TALK_NOISE']) DISGUISE_TUNING.noiseCells = Number(env0['FIT_TALK_NOISE']);
  // FIT_AC=n (experiment): a flat Armor Class bonus on the harness hero.
  const fitAc = Number((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['FIT_AC'] ?? 0);
  if (fitAc) pc = addTimedEffect(pc, { id: 'fit_ac', name: 'Fit AC', passives: [{ type: 'acBonus', amount: fitAc }], fightsLeft: 9999 });
  // What the hub's autoShop leaves a hero with: four of the best healing potion on sale at this depth (the starting two on floor 1).
  const potion = depth > 1 && !(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.['FIT_NO_POTIONS'] ? bestPotion(shopStock(depth, pc)) : undefined;
  if (potion) pc = { ...pc, inventory: [...pc.inventory.filter((s) => !s.itemId.startsWith('potion')), { itemId: potion.id, quantity: fitSkills() ? arrivalPotions(pc, depth) : 4 }] };
  if (pc.level < COMPANION_JOIN_LEVEL) return { pc };
  return { pc, companion: withScheduledCollar(companionLongRest({ id: companionId, hp: 1, resources: {}, stance: 'close' }, requireCompanion(companionId), bondHeroLevel(pc), companionFeats(pc)), depth) };
}

/**
 * FIT_RUNES: each scheduled weapon whose kind has a runed version (both blades of a two-weapon hero, the bow of an archer and not its
 * side blade) becomes a runed one of the class's list: uncommon from floor 4, rare from 9, very rare from 15 (+1, +1, +2 against the
 * schedule's +1, +2, +3). Each needs attunement, so worn items are un-attuned weakest first (GEAR_SCHEDULE.dropFirst) down to the limit.
 */
export function withRunes(pc: PlayerCharacter, depth: number, fitClass?: string, archer = false): PlayerCharacter {
  if (depth < 4) return pc;
  const tier = depth >= 15 ? 2 : depth >= 9 ? 1 : 0;
  const spells = fitClass === 'paladin' || fitClass === 'cleric' ? ['guiding_bolt', 'blindness_deafness', 'inflict_wounds_l4'] : fitClass === 'ranger' ? ['ice_knife', 'call_lightning', 'confusion'] : ['chromatic_orb', 'scorching_ray', 'blight'];
  const next: PlayerCharacter = { ...pc, equipped: { ...pc.equipped }, inventory: [...pc.inventory], attuned: [...(pc.attuned ?? [])] };
  const slots: ('mainHand' | 'offHand' | 'ranged')[] = archer ? ['ranged'] : ['mainHand', 'offHand'];
  const runed: string[] = [];
  for (const slot of slots) {
    const cur = next.equipped[slot] ? getItem(next.equipped[slot] as string) : undefined;
    if (!cur?.weapon) continue;
    const id = `runed_${cur.baseId ?? cur.id}_${spells[tier]}`;
    if (!getItem(id)) continue;
    next.attuned = (next.attuned ?? []).filter((a) => a !== cur.id);
    next.inventory.push({ itemId: id, quantity: 1 });
    next.equipped[slot] = id;
    runed.push(id);
  }
  const keep = [...(next.attuned ?? [])];
  for (const drop of GEAR_SCHEDULE.dropFirst) {
    if (keep.length + runed.length <= ATTUNEMENT_LIMIT) break;
    const i = keep.indexOf(drop);
    if (i >= 0) keep.splice(i, 1);
  }
  while (keep.length + runed.length > ATTUNEMENT_LIMIT) keep.pop();
  next.attuned = [...keep, ...runed];
  return next;
}

/** The Defender's kit with a warhammer in the main hand and Push among the mastered kinds (a Hammer-and-shield variant). */
export function hammerKit(pc: PlayerCharacter): PlayerCharacter {
  const next = JSON.parse(JSON.stringify(pc)) as PlayerCharacter;
  if (!next.inventory.some((s) => s.itemId === 'warhammer')) next.inventory.push({ itemId: 'warhammer', quantity: 1 });
  next.equipped.mainHand = 'warhammer';
  const kinds = (next.build.choices['masteries'] ?? 'longsword').split(',').filter((k) => k && k !== 'longsword');
  next.build.choices['masteries'] = ['warhammer', ...kinds, 'javelin'].join(',');
  return next;
}

export interface FitRow {
  depth: number;
  mult: number;
  runs: number;
  clears: number;
  bossDeaths: number;
  roomDeaths: number;
  downs: number;
  policy: string;
  killers: Record<string, number>;
}

/** First-attempt clear rate of one floor at a budget multiplier (independent floors: no chaining). */
export function measureFloor(depth: number, mult: number, runs: number, seed0: number, policyName = 'expert', kit = 'a', companionId = 'blink_dog', theme?: ThemeId): FitRow {
  const scale = ENCOUNTER_TUNING.depthScale.slice();
  scale[depth - 1] = mult;
  ENCOUNTER_TUNING.depthScale = scale;
  const { pc, companion } = arriveAt(depth, kit, companionId);
  // 'expert-no<flag>' switches one expert behaviour off (ablation on a single floor).
  const policy = policyName === 'naive' ? playerPolicy : policyName.startsWith('expert-no') ? makeExpertPolicy({ [policyName.slice(9)]: false }) : expertPolicy;
  const stance = policyName === 'naive' ? 'close' : expertStance(companionId, pc);
  let clears = 0;
  let boss = 0;
  let room = 0;
  let downs = 0;
  const killers: Record<string, number> = {};
  for (let i = 0; i < runs; i++) {
    const r = simulateFloor(pc, { runSeed: seed0 + i, depth, policy, ...(theme ? { theme } : {}), ...(companion ? { companion: { id: companionId, stance, state: companion } } : {}) });
    if (r.cleared) clears++;
    else if (r.death?.role === 'boss') boss++;
    else room++;
    if (!r.cleared && r.death) {
      const k = r.death.killer === 'timeout' ? 'timeout:' + [...new Set(r.log[r.log.length - 1]?.monsters ?? [])].join('+') : r.death.killer;
      killers[k] = (killers[k] ?? 0) + 1;
    }
    downs += r.companionDowns ?? 0;
  }
  return { depth, mult, runs, clears, bossDeaths: boss, roomDeaths: room, downs, policy: policyName, killers };
}

/** FIT_WL_AC experiment: gives the Warlock a shield (B), medium armor on the schedule and a shield (C), and +2 HP a level besides (D). */
export function withWarlockAc(pc: PlayerCharacter, variant: string): PlayerCharacter {
  const at = (steps: [number, number][]): number => steps.reduce((v, [from, n]) => (pc.level >= from ? n : v), 0);
  const inv = [...pc.inventory];
  const equipped = { ...pc.equipped };
  const give = (id: string): string => {
    if (!getItem(id)) return '';
    if (!inv.some((s) => s.itemId === id)) inv.push({ itemId: id, quantity: 1 });
    return id;
  };
  const sb = at(GEAR_SCHEDULE.shieldBonus);
  const shield = give(sb > 0 && getItem(`shield_plus${sb}`) ? `shield_plus${sb}` : 'shield');
  if (shield) equipped.offHand = shield;
  if (variant === 'C' || variant === 'D') {
    const m = GEAR_SCHEDULE.medium;
    let base = m.base[0] as string;
    m.base.forEach((id, i) => {
      if (pc.level >= (m.from[i] as number)) base = id;
    });
    const ab = at(GEAR_SCHEDULE.armorBonus);
    const armor = give(ab > 0 && getItem(`${base}_plus${ab}`) ? `${base}_plus${ab}` : base);
    if (armor) equipped.armor = armor;
  }
  let out: PlayerCharacter = { ...pc, inventory: inv, equipped };
  if (variant === 'D') out = { ...out, maxHp: out.maxHp + 2 * out.level, hp: out.hp + 2 * out.level };
  return out;
}

export function appendRow(row: FitRow, file: string): void {
  (nodeFs as unknown as { appendFileSync(f: string, d: string): void }).appendFileSync(file, JSON.stringify(row) + '\n');
}
