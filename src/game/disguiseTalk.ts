import type { Rng } from '../core/rng';
import type { GridPos, TalkChoice, TalkOfferInfo } from '../core/types';
import { plural } from '../rules/stealth';
import { flagPool } from '../rules/util';
import {
  ASK_LABEL, BRAWL_FLAG, FOUND_FLAG, IGNORED_FLAG, TALKED_FLAG, TALK_LINES, askChance, asksOffered, botAsk, talkMode, foundOutChance, groupTalkable, hasTalkFlag,
  nearestOtherGroup, RECRUIT_FLAG, isBeastGroup, recruitOf, rollTalk, talkSkill, talkDc, wakesFor, type TalkAsk, type TalkMode,
} from '../rules/disguise';
import { giveKey, settleKey } from './lock';
import { joinHero, openCarrier } from './parley';
import { livingMonsters, samePos, setEntityVisible, type MonsterState, type SessionCtx } from './floorState';

/**
 * The talk before a fight (HOUSE RULE: the Warlock's disguise talk, and plain talk for every other hero; rules and numbers in src/rules/disguise.ts). It runs as a fight is about to begin (CombatController.begin):
 * a group that has not noticed the disguised hero is offered a talk. Ends in one of: 'fight' (the fight as it was, perhaps with the foes' surprise round
 * when the hero was found out), 'done' (no fight: the group was talked round, or the hero backed off), 'brawl' (the group went to fight the other one).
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

/** Most steps of a walk that is drawn (the rest of the way is taken as read). */
const WALK_STEPS = 16;

const groupWords = (ms: readonly MonsterState[]): { lead: MonsterState; label: string; the: string } => {
  const counts = new Map<string, number>();
  for (const m of ms) counts.set(m.creature.name, (counts.get(m.creature.name) ?? 0) + 1);
  let best = '';
  let n = 0;
  for (const [k, v] of counts) if (v > n) [best, n] = [k, v];
  const lower = best.toLowerCase();
  const label = ms.length === 1 ? `${/^[aeiou]/.test(lower) ? 'an' : 'a'} ${lower}` : `${ms.length} ${plural(lower)}`;
  return { lead: ms.find((m) => m.creature.name === best) ?? (ms[0] as MonsterState), label, the: ms.length === 1 ? `The ${lower}` : `The ${plural(lower)}` };
};

/** Whether this group may be talked to now. */
export function talkEligible(ctx: SessionCtx, foes: readonly MonsterState[], alerted: (id: string) => boolean): boolean {
  const { state, deps } = ctx;
  const mode = talkMode(state.pc, foes.map((m) => m.creature));
  if (deps.options.peace || mode === null || foes.length === 0) return false;
  // Plain talk leaves the floor's talker to its own offer, a game (src/game/parley.ts).
  if (mode !== 'disguise' && openCarrier(ctx, [...foes])) return false;
  if (state.player.dead || state.player.hp <= 0) return false;
  // A big companion breaks cover (a small one is kept out of sight).
  const comp = state.companion && !state.companion.dispersed ? state.companion.creature : null;
  if (mode === 'disguise' && comp && (comp.size === 'large' || comp.size === 'huge')) return false;
  return groupTalkable(foes, (c) => alerted(c.id));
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

const ASK_HINT: Record<TalkAsk, string> = {
  ignore: 'They let you pass. They may turn on you later.',
  leave: 'They leave this floor.',
  join: 'The strongest fights beside you on this floor. The rest leave.',
  attack: 'They go and fight the other group.',
};

function cardInfo(ctx: SessionCtx, foes: readonly MonsterState[], fails: number, haveTarget: boolean): TalkOfferInfo {
  const { state } = ctx;
  const cs = foes.map((m) => m.creature);
  const { lead, label } = groupWords(foes);
  const mode = talkMode(state.pc, cs) ?? 'disguise';
  const asks = asksOffered(haveTarget, mode, canRecruit(ctx));
  return {
    defId: lead.creature.defId,
    key: lead.creature.id,
    depth: state.depth,
    name: label,
    typeLabel: lead.def?.name ?? lead.creature.name,
    line: mode === 'beast' ? 'Calm the beasts? You get one try.' : mode === 'plain' ? 'Talk to them? You get one try.' : 'Talk to them? You look like one of them.',
    ...(mode !== 'disguise' ? { plain: true } : {}),
    asks: asks.map((ask) => ({ ask, label: askLabel(ask, mode), hint: ASK_HINT[ask], chance: askChance(state.pc, cs, ask, fails), dc: talkDc(cs, ask, fails, mode) })),
    risk: Math.max(...asks.map((ask) => foundOutChance(state.pc, cs, ask))),
    fails,
  };
}

const askLabel = (ask: TalkAsk, mode: TalkMode): string =>
  mode === 'disguise' ? ASK_LABEL[ask] : { ignore: 'Let me pass', leave: mode === 'beast' ? 'Shoo' : 'Clear out', join: mode === 'beast' ? 'Come along' : 'Join me', attack: ASK_LABEL.attack }[ask];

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
  let fails = 0;
  if (!bot) deps.renderer.focusCamera(foes[0]?.creature.pos ?? state.player.pos);
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      let choice: TalkChoice;
      if (bot) {
        const ask = botAsk(state.pc, cs, target !== null, fails, canRecruit(ctx));
        choice = ask ? { kind: 'ask', ask } : { kind: 'fight' };
      } else choice = await (deps.ui.talkOffer as NonNullable<typeof deps.ui.talkOffer>)(cardInfo(ctx, foes, fails, target !== null));
      deps.ui.talkOfferEnd?.();
      if (choice.kind === 'fight') {
        flagAll(foes, TALKED_FLAG);
        return { kind: 'fight', monsters: foes };
      }
      if (choice.kind === 'back') break;
      const roll = rollTalk(tools.rng.fork(`talk:${attempt}`), state.pc, cs, choice.ask, fails);
      ctx.say(`${askLabel(roll.ask, talkMode(state.pc, cs) ?? 'disguise')}: ${roll.skill} ${roll.total} vs DC ${roll.dc}${roll.success ? '.' : ': no.'}`);
      if (roll.success) {
        flagAll(foes, TALKED_FLAG);
        return await applyAsk(ctx, foes, choice.ask, who.the, target);
      }
      if (roll.angered !== undefined) {
        // Plain talk: one try. A bad miss and they strike first.
        ctx.say(roll.angered ? 'They take it badly and strike first!' : isBeastGroup(cs) ? 'They bare their teeth.' : 'They reach for their weapons.');
        flagAll(foes, TALKED_FLAG);
        if (roll.angered) (foes[0] as MonsterState).creature.resources[FOUND_FLAG] = flagPool('foundout');
        return { kind: 'fight', monsters: foes };
      }
      if (roll.seen?.found) {
        ctx.say(`Investigation ${roll.seen.total} vs DC ${roll.seen.dc}. ${TALK_LINES.seen}`);
        flagAll(foes, TALKED_FLAG);
        (foes[0] as MonsterState).creature.resources[FOUND_FLAG] = flagPool('foundout');
        return { kind: 'fight', monsters: foes };
      }
      ctx.say('They are not sure about you.');
      fails++;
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

async function applyAsk(ctx: SessionCtx, foes: MonsterState[], ask: TalkAsk, the: string, target: { members: MonsterState[]; centre: GridPos } | null): Promise<TalkOutcome> {
  const { state } = ctx;
  if (ask === 'ignore') {
    flagAll(foes, IGNORED_FLAG);
    ctx.say(TALK_LINES.ignore(the));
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
    ctx.say(TALK_LINES.leave(the));
    await leaveLevel(ctx, foes);
    return { kind: 'done', monsters: [] };
  }
  ctx.say(TALK_LINES.attack(the, groupWords(target.members).the.replace(/^The /, 'the ')));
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
  for (const m of monsters) delete m.creature.resources[IGNORED_FLAG];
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
