import type { Rng } from '../core/rng';
import type { GridPos, TalkChoice, TalkOfferInfo } from '../core/types';
import { plural } from '../rules/stealth';
import { flagPool } from '../rules/util';
import { BRAWL_FLAG, FOUND_FLAG, IGNORED_FLAG, TALKED_FLAG, TALK_LINES, groupTalkable, hasTalkFlag, isBeastGroup, nearestOtherGroup, RECRUIT_FLAG, recruitOf, talkSkill, wakesFor, type TalkAsk } from '../rules/disguise';
import { OPEN_FLAG, WARY_CELLS, angerChance, botPick, payFor, rollOption, talkPlan, type TalkPlan } from '../rules/talk';
import { syncFromCreature } from '../rules/character';
import { canDisguise } from '../rules/disguise';
import { floorHint } from './cage';
import { giveKey, settleKey } from './lock';
import { joinHero, openCarrier } from './parley';
import { livingMonsters, samePos, setEntityVisible, type MonsterState, type SessionCtx } from './floorState';

/**
 * The talk before a fight (HOUSE RULE; who may try what is src/rules/talk.ts). It runs as a fight is about to begin (CombatController.begin). A hero
 * with nothing to try never sees it: the fight starts. Otherwise a small bar offers it beside Fight (src/ui/talk.ts). Ends in one of: 'fight' (the
 * fight as it was, perhaps with the foes' surprise round), 'done' (no fight: the group was talked round, or the hero backed off), 'brawl' (the group
 * went to fight the other one).
 */

export interface TalkOutcome {
  kind: 'fight' | 'done' | 'brawl';
  /** The foes of the fight that follows ('brawl': the other group; the talked-to group is on the hero's side). */
  monsters: MonsterState[];
}

export interface TalkTools {
  rng: Rng;
  /** Walk the hero away from these monsters until they pull no fight (Explore.retreatFrom). */
  retreat?: (ids: string[]) => Promise<boolean>;
}

/** A group of beasts that stays put unless the hero comes right up to it. */
export const WARY_FLAG = '_wary';

/** Most steps of a walk that is drawn (the rest of the way is taken as read). */
const WALK_STEPS = 16;

/** Who they are, for the card and the log: "3 goblins", "a guard and 2 mages", and the subject of a sentence ("The goblins", "The group"; `one`: it takes a singular verb). */
export const groupWords = (ms: readonly MonsterState[]): { lead: MonsterState; label: string; the: string; one: boolean } => {
  const counts = new Map<string, number>();
  for (const m of ms) counts.set(m.creature.name, (counts.get(m.creature.name) ?? 0) + 1);
  const kinds = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const best = kinds[0]?.[0] ?? '';
  const lower = best.toLowerCase();
  const parts = kinds.map(([k, n]) => (n === 1 ? `${/^[aeiou]/i.test(k) ? 'an' : 'a'} ${k.toLowerCase()}` : `${n} ${plural(k.toLowerCase())}`));
  const label = parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  const mixed = kinds.length > 1;
  return { lead: ms.find((m) => m.creature.name === best) ?? (ms[0] as MonsterState), label, the: mixed ? 'The group' : `The ${ms.length === 1 ? lower : plural(lower)}`, one: mixed || ms.length === 1 };
};

/** What the hero may try with this group now, or null. */
function planFor(ctx: SessionCtx, foes: readonly MonsterState[], fails: number, haveTarget: boolean): TalkPlan | null {
  const { state } = ctx;
  return talkPlan(syncFromCreature(state.pc, state.player), foes.map((m) => m.creature), { seed: state.plan.seed, depth: state.depth, fails, haveTarget, canJoin: canRecruit(ctx) });
}

/** Whether this group may be talked to now, and there is something to try. */
export function talkEligible(ctx: SessionCtx, foes: readonly MonsterState[], alerted: (id: string) => boolean): boolean {
  const { state, deps } = ctx;
  if (deps.options.peace || foes.length === 0) return false;
  const mode = isBeastGroup(foes.map((m) => m.creature)) ? 'beast' : canDisguise(state.pc) ? 'disguise' : 'plain';
  // Plain talk leaves the floor's talker to its own offer, a game (src/game/parley.ts).
  if (mode !== 'disguise' && openCarrier(ctx, [...foes])) return false;
  if (state.player.dead || state.player.hp <= 0) return false;
  // A big companion breaks cover (a small one is kept out of sight).
  const comp = state.companion && !state.companion.dispersed ? state.companion.creature : null;
  if (mode === 'disguise' && comp && (comp.size === 'large' || comp.size === 'huge')) return false;
  return groupTalkable(foes, (c) => alerted(c.id)) && planFor(ctx, foes, 0, false) !== null;
}

/** The floor's group that is willing to talk, while it is there and the hero has something to say to it (the map's speech bubble). A disguise needs no willing group. */
export function willingGroup(ctx: Pick<SessionCtx, 'state'>): MonsterState[] {
  const { state } = ctx;
  const group = livingMonsters(state).filter((m) => m.creature.faction === 'enemy' && hasTalkFlag(m.creature, OPEN_FLAG));
  if (group.length === 0 || canDisguise(state.pc) || !groupTalkable(group, () => false)) return [];
  return planFor(ctx as SessionCtx, group, 0, false) ? group : [];
}

/** Say so once, when the hero first sees them. */
export function noticeTalkers(ctx: SessionCtx): void {
  const { state } = ctx;
  if (state.noticed.has('talkers')) return;
  const group = willingGroup(ctx);
  if (!group.some((m) => state.entityVisible.get(m.creature.id) === true)) return;
  state.noticed.add('talkers');
  const { the, one } = groupWords(group);
  ctx.prompt(`${the} ${one ? 'looks' : 'look'} willing to talk.`, 4000);
}

/** The other groups the talked-to one could be sent against: living, not the boss's, within reach by walking. Keyed by room id. */
export function otherGroups(ctx: SessionCtx, foes: readonly MonsterState[]): { key: number; members: MonsterState[]; centre: GridPos }[] {
  const { state } = ctx;
  const mine = new Set(foes.map((m) => m.creature.id));
  const rooms = new Map<number, MonsterState[]>();
  for (const m of livingMonsters(state)) {
    if (mine.has(m.creature.id)) continue;
    const list = rooms.get(m.roomId) ?? [];
    list.push(m);
    rooms.set(m.roomId, list);
  }
  const from = foes[0] as MonsterState;
  const out: { key: number; members: MonsterState[]; centre: GridPos }[] = [];
  for (const [key, members] of rooms) {
    if (members.some((m) => m.boss || m.creature.resources['_boss'] !== undefined)) continue;
    if (!members.some((m) => state.nav.findPath(from.creature.pos, m.creature.pos) !== null)) continue;
    const centre = { x: Math.round(members.reduce((s, m) => s + m.creature.pos.x, 0) / members.length), y: Math.round(members.reduce((s, m) => s + m.creature.pos.y, 0) / members.length) };
    out.push({ key, members, centre });
  }
  return out;
}

/** The nearest other group to the foes (straight distance between centres), or null. */
export function brawlTarget(ctx: SessionCtx, foes: readonly MonsterState[]): { members: MonsterState[]; centre: GridPos } | null {
  const groups = otherGroups(ctx, foes);
  if (groups.length === 0) return null;
  const centre = { x: Math.round(foes.reduce((s, m) => s + m.creature.pos.x, 0) / foes.length), y: Math.round(foes.reduce((s, m) => s + m.creature.pos.y, 0) / foes.length) };
  const key = nearestOtherGroup(centre, groups);
  return groups.find((g) => g.key === key) ?? null;
}

function cardInfo(ctx: SessionCtx, foes: readonly MonsterState[], fails: number, plan: TalkPlan): TalkOfferInfo {
  const { state } = ctx;
  const cs = foes.map((m) => m.creature);
  const { lead, label, the, one } = groupWords(foes);
  const bar = plan.mode === 'beast' ? `${the} ${one ? 'looks' : 'look'} ${plan.line.replace(/^They look /, '')}` : plan.mode === 'disguise' ? `${the} ${one ? 'has' : 'have'} not noticed you.` : `${the} ${one ? 'looks' : 'look'} willing to talk.`;
  return {
    defId: lead.creature.defId,
    key: lead.creature.id,
    depth: state.depth,
    name: label,
    typeLabel: lead.def?.name ?? lead.creature.name,
    mode: plan.mode,
    bar,
    line: `${plan.line}${plan.tries - fails === 1 ? ' You get one try.' : ''}`,
    asks: plan.options.map((o) => ({ id: o.id, ask: o.ask, label: o.label, hint: `${o.skill ? `${o.skill}. ` : ''}${o.hint}`, chance: o.chance, dc: o.dc })),
    risk: Math.max(...plan.options.map((o) => angerChance(state.pc, cs, plan, o))),
    fails,
  };
}

/** One recruit a floor (the one that fell counts). */
const canRecruit = (ctx: SessionCtx): boolean => !ctx.state.monsters.some((m) => hasTalkFlag(m.creature, RECRUIT_FLAG));

const flagAll = (foes: readonly MonsterState[], flag: string): void => {
  for (const m of foes) m.creature.resources[flag] = flagPool(flag.slice(1));
};

/** The talk. `foes` are the monsters the fight would start with; they all pass talkEligible. */
export async function runDisguiseTalk(ctx: SessionCtx, foes: MonsterState[], tools: TalkTools): Promise<TalkOutcome> {
  const { state, deps } = ctx;
  const bot = deps.options.autoplay === true;
  if (!bot && typeof deps.ui.talkOffer !== 'function') return { kind: 'fight', monsters: foes };
  const cs = foes.map((m) => m.creature);
  const target = brawlTarget(ctx, foes);
  const who = groupWords(foes);
  if (!bot) deps.renderer.focusCamera(foes[0]?.creature.pos ?? state.player.pos);
  try {
    for (let fails = 0; ; fails++) {
      const plan = planFor(ctx, foes, fails, target !== null);
      if (!plan) break;
      let choice: TalkChoice;
      if (bot) {
        const pick = botPick(state.pc, cs, plan);
        choice = pick ? { kind: 'ask', id: pick.id } : { kind: 'fight' };
      } else choice = await (deps.ui.talkOffer as NonNullable<typeof deps.ui.talkOffer>)(cardInfo(ctx, foes, fails, plan));
      deps.ui.talkOfferEnd?.();
      if (choice.kind === 'back') break;
      const opt = choice.kind === 'ask' ? plan.options.find((o) => o.id === (choice as { kind: 'ask'; id: string }).id) : undefined;
      if (!opt) {
        flagAll(foes, TALKED_FLAG);
        return { kind: 'fight', monsters: foes };
      }
      const roll = rollOption(tools.rng.fork(`talk:${fails}`), state.pc, cs, plan, opt);
      ctx.say(opt.save ? `${opt.label}: ${roll.success ? 'they are charmed.' : 'they shake it off.'}` : `${opt.label}: ${opt.skill} ${roll.total} vs DC ${opt.dc}${roll.success ? '.' : ': no.'}`);
      if (opt.price?.slot || (roll.success && opt.price)) {
        state.pc = payFor(syncFromCreature(state.pc, state.player), opt, roll.success);
        ctx.rebuildPlayer();
        if (opt.price.slot) deps.audio.play('spellCast');
        else ctx.say(opt.price.gold ? `You pay ${opt.price.gold} gold.` : `It costs you ${opt.price.hp} hit points.`);
        ctx.hud();
      }
      if (roll.success) {
        flagAll(foes, TALKED_FLAG);
        if (opt.advantage) {
          const hint = floorHint(ctx, foes[0]?.creature.pos ?? state.player.pos, tools.rng.fork('news'));
          if (hint) ctx.say(`Speak with Animals. To the ${hint.dir}: ${hint.text}`);
        }
        const out = await applyAsk(ctx, foes, opt.ask, who, target);
        if (plan.mood === 'wary' && opt.ask === 'ignore') {
          // It stays where it is; right beside it is too close (explore.ts combatTrigger).
          if (!bot) await tools.retreat?.(foes.map((m) => m.creature.id));
          const p = state.player.pos;
          if (foes.every((m) => Math.max(Math.abs(m.creature.pos.x - p.x), Math.abs(m.creature.pos.y - p.y)) > WARY_CELLS)) flagAll(foes, WARY_FLAG);
        }
        return out;
      }
      if (roll.angered) {
        ctx.say(roll.seen ? `Investigation ${roll.seen.total} vs DC ${roll.seen.dc}. ${TALK_LINES.seen}` : 'They take it badly and strike first!');
        flagAll(foes, TALKED_FLAG);
        (foes[0] as MonsterState).creature.resources[FOUND_FLAG] = flagPool('foundout');
        return { kind: 'fight', monsters: foes };
      }
      if (fails + 1 >= plan.tries) {
        ctx.say(plan.mode === 'beast' ? 'They bare their teeth.' : plan.mode === 'disguise' ? 'They are not sure about you.' : 'They reach for their weapons.');
        flagAll(foes, TALKED_FLAG);
        // Out of tries behind a false face: the hero may still step back unseen, as before.
        if (plan.mode === 'disguise') break;
        return { kind: 'fight', monsters: foes };
      }
      ctx.say('They are not sure about you.');
    }
  } finally {
    deps.ui.talkOfferEnd?.();
  }
  // Backed off (or out of asks): the group stays unaware, but it will not be talked to again.
  flagAll(foes, TALKED_FLAG);
  if (!bot && tools.retreat && (await tools.retreat(foes.map((m) => m.creature.id)))) {
    ctx.say('You back away.');
    return { kind: 'done', monsters: [] };
  }
  return { kind: 'fight', monsters: foes };
}

async function applyAsk(ctx: SessionCtx, foes: MonsterState[], ask: TalkAsk, { the, one }: { the: string; one: boolean }, target: { members: MonsterState[]; centre: GridPos } | null): Promise<TalkOutcome> {
  const { state } = ctx;
  if (ask === 'ignore') {
    flagAll(foes, IGNORED_FLAG);
    ctx.say(TALK_LINES.ignore(the, one));
    ctx.hud();
    return { kind: 'done', monsters: [] };
  }
  if (ask === 'join') {
    const ally = recruitOf(foes) as MonsterState;
    const rest = foes.filter((m) => m !== ally);
    ally.creature.resources[RECRUIT_FLAG] = flagPool('recruit');
    delete ally.creature.resources[IGNORED_FLAG];
    // Whoever carries the floor's key hands it over.
    if (state.plan.lock?.key.in === 'carrier' && state.lock?.carrierId === ally.creature.id) giveKey(ctx);
    joinHero(ctx, ally, talkSkill(state.pc, foes.map((m) => m.creature)).bonus);
    ctx.say(TALK_LINES.join(`The ${ally.creature.name.toLowerCase()}`));
    if (rest.length > 0) await leaveLevel(ctx, rest);
    else settleKey(ctx);
    ctx.hud();
    return { kind: 'done', monsters: [] };
  }
  if (ask === 'leave' || !target) {
    ctx.say(TALK_LINES.leave(the, one));
    await leaveLevel(ctx, foes);
    return { kind: 'done', monsters: [] };
  }
  ctx.say(TALK_LINES.attack(the, groupWords(target.members).the.replace(/^The /, 'the '), one));
  await marchToBrawl(ctx, foes, target.members);
  return { kind: 'brawl', monsters: target.members };
}

async function walkTo(ctx: SessionCtx, m: MonsterState, goal: GridPos, stopShort: number, taken: Set<string>): Promise<void> {
  const { state, deps } = ctx;
  const c = m.creature;
  const path = state.nav.findPath(c.pos, goal);
  if (!path || path.length === 0) return;
  const key = (p: GridPos): string => `${p.x},${p.y}`;
  let steps = path.slice(0, Math.min(WALK_STEPS, Math.max(0, path.length - stopShort)));
  while (steps.length > 0 && (taken.has(key(steps[steps.length - 1] as GridPos)) || samePos(steps[steps.length - 1] as GridPos, state.player.pos))) steps = steps.slice(0, -1);
  if (steps.length === 0) return;
  c.pos = { ...(steps[steps.length - 1] as GridPos) };
  taken.add(key(c.pos));
  await ctx.guard(deps.renderer.moveEntity(c.id, steps), 2500);
}

/** The group walks for the way in and is gone: out of the floor like a foe that fled (dead, hidden, no body). */
export async function leaveLevel(ctx: SessionCtx, foes: MonsterState[], walk = true): Promise<void> {
  const { state, deps } = ctx;
  const exit = state.plan.entrance;
  const taken = new Set<string>();
  if (walk) await Promise.all(foes.map((m) => walkTo(ctx, m, exit, 0, taken)));
  for (const m of foes) {
    const c = m.creature;
    c.hp = 0;
    c.dead = true;
    // Gone, not fallen: no body lies where it was last seen.
    c.resources['_fled'] = flagPool('fled');
    deps.renderer.setEntityState(c.id, { dead: true, visible: false, hpFraction: 0 });
    state.entityVisible.set(c.id, false);
  }
  settleKey(ctx);
  ctx.hud();
}

/** The group walks to the other one and takes the hero's side of the coming fight (survivors turn back to foes when it ends). */
async function marchToBrawl(ctx: SessionCtx, brawlers: MonsterState[], others: MonsterState[]): Promise<void> {
  const { state, deps } = ctx;
  const taken = new Set<string>(state.monsters.filter((m) => !m.creature.dead && m.creature.hp > 0).map((m) => `${m.creature.pos.x},${m.creature.pos.y}`));
  for (const m of brawlers) taken.delete(`${m.creature.pos.x},${m.creature.pos.y}`);
  deps.renderer.focusCamera(others[0]?.creature.pos ?? state.player.pos);
  const dist = (a: GridPos, b: GridPos): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  await Promise.all(
    brawlers.map((m) => {
      const near = others.reduce((b, o) => (dist(o.creature.pos, m.creature.pos) < dist(b.creature.pos, m.creature.pos) ? o : b), others[0] as MonsterState);
      return walkTo(ctx, m, near.creature.pos, 2, taken);
    }),
  );
  for (const m of brawlers) {
    m.creature.faction = 'ally';
    m.creature.resources[BRAWL_FLAG] = flagPool('brawl');
    delete m.creature.resources[IGNORED_FLAG];
    setEntityVisible(ctx, m.creature.id, true);
    deps.renderer.setEntityState(m.creature.id, { statuses: ['turned'] });
  }
}

/** Monsters that were told to ignore the hero wake for a fight that starts near them (noise): they join it, alerted. Returns the foes with them added. */
export function wakeIgnored(ctx: SessionCtx, monsters: MonsterState[], at: GridPos): { monsters: MonsterState[]; woke: MonsterState[] } {
  const { state } = ctx;
  const inFight = new Set(monsters.map((m) => m.creature.id));
  const ignored = livingMonsters(state).filter((m) => !inFight.has(m.creature.id) && hasTalkFlag(m.creature, IGNORED_FLAG));
  // A group wakes as one: any member in earshot brings the whole group.
  const rooms = new Set(ignored.filter((m) => wakesFor(m.creature.pos, at)).map((m) => m.roomId));
  const woke = ignored.filter((m) => rooms.has(m.roomId));
  for (const m of woke) delete m.creature.resources[IGNORED_FLAG];
  for (const m of [...monsters, ...woke]) for (const f of [IGNORED_FLAG, WARY_FLAG, OPEN_FLAG]) delete m.creature.resources[f];
  return { monsters: [...monsters, ...woke], woke };
}

/** After the fight: brawlers that lived turn back into foes (in the room of the group they fought), the found-out mark is cleared. */
export function settleBrawl(ctx: SessionCtx, roomId: number | undefined): string[] {
  const out: string[] = [];
  for (const m of ctx.state.monsters) {
    delete m.creature.resources[FOUND_FLAG];
    if (m.creature.resources[BRAWL_FLAG] === undefined) continue;
    delete m.creature.resources[BRAWL_FLAG];
    if (m.creature.dead || m.creature.hp <= 0) continue;
    m.creature.faction = 'enemy';
    ctx.deps.renderer.setEntityState(m.creature.id, { statuses: [] });
    if (roomId !== undefined) m.roomId = roomId;
    out.push(m.creature.id);
  }
  return out;
}

export const brawlers = (ctx: SessionCtx): MonsterState[] => ctx.state.monsters.filter((m) => m.creature.resources[BRAWL_FLAG] !== undefined && !m.creature.dead && m.creature.hp > 0);
