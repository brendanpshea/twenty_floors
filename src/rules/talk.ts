import { Rng, hashSeed } from '../core/rng';
import type { Creature, MonsterDef, PlayerCharacter, Skill } from '../core/types';
import { BEAST_MOODS, DISGUISE_ASKS, FAMILY_TALK, SKILL_ASKS, VERMIN, isWarband, type BeastMood, type TalkFamily, type TalkSkillId } from '../data/talk';
import { MONSTERS } from '../data/monsters';
import { cageSpell, checkOdds, friendshipOdds, handlingBonus } from './cage';
import { effectiveAbilities } from './character';
import {
  DISGUISE_CONTROL, DISGUISE_TUNING, PLAIN_TALK, canDisguise, checkChance, deceptionBonus, disguiseSaveDc, groupInvestigation, groupTalkable, hasTalkFlag, isBeastGroup, talkDc, type TalkAsk,
} from './disguise';
import { skillProficiency } from './expertise';
import { trainedSkills } from './perks';
import { spendSlot } from './slots';
import { abilityMod, flagPool } from './util';

/**
 * TALKING BEFORE A FIGHT (HOUSE RULE, after the SRD's Influence action). What a hero may try with a group that has not noticed it, what it costs and
 * how likely it is. Pure rules; the flow is src/game/disguiseTalk.ts, the words are src/data/talk.ts.
 *
 *   Plain talk  One group a floor is open to it (OPEN_FLAG, from the floor seed). It takes training in Persuasion, Deception or Intimidation (Insight
 *               counts as Persuasion, with Wisdom), and the bonus opens the asks: TALK_GATE. One try. Every family gives way to one skill more easily.
 *   Disguise    The Warlock from level 2: any group that can speak, no training needed, two tries, and one ask of its own (send them against the others).
 *   Beasts      Animal Handling, not talk: the group's mood says which one thing works. Training and TALK_GATE again; a Ranger needs neither for the
 *               first step and has a second try. Speak with Animals gives Advantage; Animal Friendship wins them with a saving throw and no check.
 */
export type TalkMode = 'disguise' | 'plain' | 'beast';

/** The skill bonus each ask needs. */
export const TALK_GATE: Record<Exclude<TalkAsk, 'attack'>, number> = { ignore: 5, leave: 7, join: 9 };
/** Gold a floor of depth, and the share of the hero's hit points, that persuading them costs. Food is half the gold. */
export const TALK_PRICE = { gold: { ignore: 3, leave: 5, join: 8 }, blood: { ignore: 0.1, leave: 0.15, join: 0.25 } } as const;
/** A wary group of beasts turns on a hero this close. */
export const WARY_CELLS = 2;

/** The one group of a floor that is willing to talk. It rides on the creatures, so the resume snapshot keeps it. */
export const OPEN_FLAG = '_open';

export interface TalkPrice {
  gold?: number;
  hp?: number;
  slot?: number;
}
export interface TalkOption {
  id: string;
  ask: TalkAsk;
  label: string;
  hint: string;
  /** Shown before the hint; empty where no skill is rolled. */
  skill: string;
  bonus: number;
  dc: number;
  chance: number;
  advantage?: boolean;
  /** Animal Friendship: they save instead of the hero rolling a check. */
  save?: boolean;
  price?: TalkPrice;
}
export interface TalkPlan {
  mode: TalkMode;
  mood?: BeastMood;
  /** What the card says about them. */
  line: string;
  tries: number;
  options: TalkOption[];
}
export interface TalkSituation {
  /** The floor's seed (a group of beasts has the same mood however often one looks). */
  seed: number;
  depth: number;
  fails: number;
  /** There is another group to send them against. */
  haveTarget: boolean;
  /** No recruit yet on this floor. */
  canJoin: boolean;
}

const HINT: Record<TalkAsk, string> = {
  ignore: 'They let you pass. They wake if you fight close by.',
  leave: 'They leave this floor.',
  join: 'The strongest fights beside you on this floor. The rest leave.',
  attack: 'They go and fight the nearest other group.',
};
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const defOf = (c: Creature): MonsterDef | undefined => MONSTERS.find((d) => d.id === c.defId);

/** Who they are, by the most common kind in the group (the first of them on a tie). */
export function familyOfGroup(group: readonly Creature[]): TalkFamily {
  const one = (c: Creature): TalkFamily => {
    if (isWarband(c.defId ?? '')) return 'warband';
    const t = defOf(c)?.type;
    return t === 'humanoid' ? 'people' : t === 'giant' || t === 'fiend' || t === 'undead' || t === 'dragon' ? t : /^were/.test(c.defId ?? '') ? 'people' : 'other';
  };
  const n = new Map<TalkFamily, number>();
  for (const c of group) n.set(one(c), (n.get(one(c)) ?? 0) + 1);
  return [...n.entries()].reduce((b, e) => (e[1] > b[1] ? e : b), ['other', 0] as [TalkFamily, number])[0];
}

/** The mood of a group of beasts: from the floor seed and who they are. */
export function moodOf(seed: number, group: readonly Creature[]): BeastMood {
  const moods = Object.keys(BEAST_MOODS) as BeastMood[];
  return new Rng(hashSeed(seed, `mood:${group.map((c) => c.id).sort()[0] ?? ''}`)).pick(moods);
}

/** Mark the one group of the floor that is willing to talk. Beasts, bosses and those that cannot be talked to are never it. */
export function markOpenGroup(monsters: readonly { roomId: number; creature: Creature; def?: MonsterDef | undefined }[], seed: number, skipId?: string | null): string[] {
  const rooms = new Map<number, (typeof monsters)[number][]>();
  for (const m of monsters) rooms.set(m.roomId, [...(rooms.get(m.roomId) ?? []), m]);
  const able = [...rooms.entries()]
    .filter(([, g]) => !g.some((m) => m.creature.id === skipId) && !isBeastGroup(g.map((m) => m.creature)) && groupTalkable(g.map((m) => ({ creature: m.creature, def: m.def ?? defOf(m.creature) })), () => false))
    .sort((a, b) => a[0] - b[0]);
  if (able.length === 0) return [];
  const [, group] = new Rng(hashSeed(seed, 'talk:open')).pick(able);
  for (const m of group) m.creature.resources[OPEN_FLAG] = flagPool('open');
  return group.map((m) => m.creature.id);
}

/** The bonus of a hero trained in a skill, or null. Insight does Persuasion's work with Wisdom: reading people is half of it. */
export function talkBonus(pc: PlayerCharacter, skill: TalkSkillId): number | null {
  const trained = trainedSkills(pc);
  const ab = effectiveAbilities(pc);
  const ways: number[] = [];
  if (trained.has(skill)) ways.push(abilityMod(ab.cha) + skillProficiency(pc, skill));
  if (skill === 'persuasion' && trained.has('insight')) ways.push(abilityMod(ab.wis) + skillProficiency(pc, 'insight' as Skill));
  return ways.length > 0 ? Math.max(...ways) : null;
}

const goldPrice = (depth: number, ask: 'ignore' | 'leave' | 'join', half: boolean): number => Math.max(1, Math.round(TALK_PRICE.gold[ask] * depth * (half ? 0.5 : 1)));
const affordable = (pc: PlayerCharacter, p?: TalkPrice): boolean => !p || ((p.gold ?? 0) <= pc.gold && (p.hp ?? 0) < pc.hp);
const priceText = (p?: TalkPrice): string => (p?.gold ? ` Costs ${p.gold} gold if it works.` : p?.hp ? ` Costs ${p.hp} hit points if it works.` : p?.slot ? ' Uses a spell slot.' : '');

/** What this hero may try with this group now, or null: then the fight simply starts. `group` must have passed `groupTalkable`. */
export function talkPlan(pc: PlayerCharacter, group: readonly Creature[], s: TalkSituation): TalkPlan | null {
  if (!DISGUISE_TUNING.enabled || DISGUISE_CONTROL.mode === 'off' || group.length === 0) return null;
  const plan = isBeastGroup(group) ? beastPlan(pc, group, s) : canDisguise(pc) ? disguisePlan(pc, group, s) : plainPlan(pc, group, s);
  return plan && plan.options.length > 0 && s.fails < plan.tries ? plan : null;
}

function option(ask: TalkAsk, label: string, skill: string, bonus: number, dc: number, price?: TalkPrice, hint = HINT[ask], advantage = false): TalkOption {
  return { id: ask, ask, label, hint: `${hint}${priceText(price)}`, skill, bonus, dc, chance: checkOdds(bonus, dc, advantage ? 'advantage' : 'normal'), ...(price ? { price } : {}), ...(advantage ? { advantage } : {}) };
}

function disguisePlan(pc: PlayerCharacter, group: readonly Creature[], s: TalkSituation): TalkPlan {
  const asks = (['ignore', 'leave', 'join', 'attack'] as const).filter((a) => (a === 'attack' ? s.haveTarget : a === 'join' ? s.canJoin : true));
  // Deception, trained or not; a better trained skill does as well.
  const best = (['persuasion', 'intimidation'] as const).reduce((b, k) => ((talkBonus(pc, k) ?? -99) > b.bonus ? { skill: cap(k), bonus: talkBonus(pc, k) as number } : b), { skill: 'Deception', bonus: deceptionBonus(pc) });
  return { mode: 'disguise', line: 'You look like one of them.', tries: 2, options: asks.map((a) => option(a, DISGUISE_ASKS[a], best.skill, best.bonus, talkDc(group, a, s.fails))) };
}

function plainPlan(pc: PlayerCharacter, group: readonly Creature[], s: TalkSituation): TalkPlan | null {
  if (!PLAIN_TALK.enabled || !group.some((c) => hasTalkFlag(c, OPEN_FLAG))) return null;
  const family = familyOfGroup(group);
  const f = FAMILY_TALK[family];
  const options: TalkOption[] = [];
  for (const ask of ['ignore', 'leave', 'join'] as const) {
    if (ask === 'join' && !s.canJoin) continue;
    const ways = (['persuasion', 'deception', 'intimidation'] as const).flatMap((skill): TalkOption[] => {
      const bonus = talkBonus(pc, skill);
      const label = skill === 'persuasion' ? f.persuade[ask] : ask === 'join' ? undefined : SKILL_ASKS[skill][ask];
      if (bonus === null || bonus < TALK_GATE[ask] || !label) return [];
      const price: TalkPrice | undefined = skill !== 'persuasion' || !f.price ? undefined : f.price === 'blood' ? { hp: Math.max(1, Math.round(pc.maxHp * TALK_PRICE.blood[ask])) } : { gold: goldPrice(s.depth, ask, f.price === 'food') };
      if (!affordable(pc, price)) return [];
      return [option(ask, label, cap(skill), bonus, talkDc(group, ask, s.fails, 'plain') - (f.likes === skill ? PLAIN_TALK.likes : 0), price)];
    });
    // The likeliest way for each ask; a free one before a paid one when they are even.
    const best = ways.reduce<TalkOption | undefined>((b, w) => (!b || w.chance > b.chance || (w.chance === b.chance && b.price && !w.price) ? w : b), undefined);
    if (best) options.push(best);
  }
  return { mode: 'plain', line: f.line, tries: 1, options };
}

function beastPlan(pc: PlayerCharacter, group: readonly Creature[], s: TalkSituation): TalkPlan | null {
  if (!PLAIN_TALK.enabled || group.some((c) => VERMIN.includes(c.defId ?? ''))) return null;
  const ranger = pc.build.classId === 'ranger';
  const trained = trainedSkills(pc).has('animalHandling');
  const bonus = handlingBonus(pc);
  const mood = moodOf(s.seed, group);
  const m = BEAST_MOODS[mood];
  // The spell speaks to beasts proper.
  const adv = cageSpell(pc, 'speak_with_animals').ok && group.every((c) => defOf(c)?.type === 'beast');
  const options: TalkOption[] = [];
  const food: TalkPrice | undefined = mood === 'hungry' ? { gold: goldPrice(s.depth, 'ignore', true) } : undefined;
  if ((ranger || (trained && bonus >= TALK_GATE.ignore)) && affordable(pc, food)) options.push(option(m.ask, m.label, 'Animal Handling', bonus, talkDc(group, 'ignore', s.fails, 'beast'), food, m.hint, adv));
  if (s.canJoin && (ranger || trained) && bonus >= TALK_GATE.join) options.push(option('join', 'Win one over', 'Animal Handling', bonus, talkDc(group, 'join', s.fails, 'beast'), undefined, HINT.join, adv));
  const spell = s.canJoin ? cageSpell(pc, 'animal_friendship') : null;
  const odds = spell?.ok ? friendshipOdds(pc, group.map((c) => c.defId ?? '')) : null;
  if (spell?.ok && spell.slot !== null && odds !== null) {
    const price = { slot: spell.slot };
    options.push({ id: 'friendship', ask: 'join', label: 'Cast Animal Friendship', hint: `${HINT.join}${priceText(price)}`, skill: '', bonus: 0, dc: 0, chance: odds, save: true, price });
  }
  return { mode: 'beast', mood, line: `They look ${m.line}.`, tries: ranger ? 2 : 1, options };
}

export interface TalkRoll {
  roll: number;
  total: number;
  success: boolean;
  /** They strike first. */
  angered: boolean;
  /** The disguise: their Investigation check against the spell save DC. */
  seen?: { total: number; dc: number };
}

/** One try. Plainly, a miss by PLAIN_TALK.angerBy makes them strike first; behind a false face, being seen through does. */
export function rollOption(rng: Rng, pc: PlayerCharacter, group: readonly Creature[], plan: TalkPlan, opt: TalkOption): TalkRoll {
  if (opt.save) {
    const roll = rng.die(20);
    return { roll, total: roll, success: roll <= Math.round(opt.chance * 20), angered: false };
  }
  const a = rng.die(20);
  const roll = opt.advantage ? Math.max(a, rng.die(20)) : a;
  const total = roll + opt.bonus;
  if (total >= opt.dc) return { roll, total, success: true, angered: false };
  if (plan.mode !== 'disguise') return { roll, total, success: false, angered: total <= opt.dc - PLAIN_TALK.angerBy };
  const seen = { total: rng.die(20) + groupInvestigation(group), dc: disguiseSaveDc(pc) };
  return { roll, total, success: false, angered: seen.total >= seen.dc, seen };
}

/** The chance that a failed try makes them strike first. */
export function angerChance(pc: PlayerCharacter, group: readonly Creature[], plan: TalkPlan, opt: TalkOption): number {
  if (plan.mode === 'disguise') return checkChance(groupInvestigation(group), disguiseSaveDc(pc));
  const miss = 1 - opt.chance;
  if (opt.save || miss <= 0) return 0;
  return (1 - checkOdds(opt.bonus, opt.dc - PLAIN_TALK.angerBy + 1, opt.advantage ? 'advantage' : 'normal')) / miss;
}

/** Pay for a try (`won`: gold and blood are paid only when it worked, a spell slot always). Returns a new hero when anything was paid. */
export function payFor(pc: PlayerCharacter, opt: TalkOption, won: boolean): PlayerCharacter {
  const p = opt.price;
  if (!p || (!won && !p.slot)) return pc;
  const next: PlayerCharacter = { ...pc, resources: structuredClone(pc.resources) };
  if (p.slot) spendSlot(next.resources, p.slot);
  if (won && p.gold) next.gold = Math.max(0, pc.gold - p.gold);
  if (won && p.hp) next.hp = Math.max(1, pc.hp - p.hp);
  return next;
}

/** What the bot tries: the best expected value, or null (fight). */
export function botPick(pc: PlayerCharacter, group: readonly Creature[], plan: TalkPlan): TalkOption | null {
  const value: Record<TalkAsk, number> = { ignore: 0.45, leave: 1, join: 2, attack: 1.4 };
  let best: { opt: TalkOption; ev: number } | null = null;
  for (const opt of plan.options) {
    const ev = opt.chance * value[opt.ask] - (1 - opt.chance) * angerChance(pc, group, plan, opt) * 1.5;
    if (!best || ev > best.ev) best = { opt, ev };
  }
  return best && best.ev > 0.2 ? best.opt : null;
}

export interface BotTalk {
  /** What came of it: the ask that worked, a fight as it was, or a fight they open. Null: there was nothing to try. */
  outcome: TalkAsk | 'fight' | 'found' | null;
  tries: number;
  pc: PlayerCharacter;
}

/** The bot's whole talk with a group. */
export function botTalk(rng: Rng, pc: PlayerCharacter, group: readonly Creature[], s: Omit<TalkSituation, 'fails'>): BotTalk {
  let cur = pc;
  for (let fails = 0; ; fails++) {
    const plan = talkPlan(cur, group, { ...s, fails });
    if (!plan) return { outcome: fails === 0 ? null : 'fight', tries: fails, pc: cur };
    const opt = botPick(cur, group, plan);
    if (!opt) return { outcome: 'fight', tries: fails, pc: cur };
    const r = rollOption(rng.fork(`talk:${fails}`), cur, group, plan, opt);
    cur = payFor(cur, opt, r.success);
    if (r.success) return { outcome: opt.ask, tries: fails + 1, pc: cur };
    if (r.angered) return { outcome: 'found', tries: fails + 1, pc: cur };
  }
}
