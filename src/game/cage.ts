import type { Rng } from '../core/rng';
import { OBJECT_DEBRIS } from '../core/objects';
import type { CageChoice, CageOfferInfo, CageOptionId, GridPos } from '../core/types';
import { MONSTERS } from '../data/monsters';
import {
  CAGE, CAGE_BREAK_FLAG, befriendDc, befriendOdds, botCageStep, cageSaveDc, cageSpell, calmDc, calmOdds, compass, forceBonus, forceOdds, friendshipOdds, handlingBonus, handlingMode, heldDefs,
  pickMode, pickOdds, prisonerReward, rollCheck, rollPick, type CageHow, type CageRuntime, type CageSpell,
} from '../rules/cage';
import { getItem, syncFromCreature } from '../rules';
import { instantiateMonster } from '../rules/monster';
import { makeParleyAlly } from '../rules/parley';
import { spendSlot } from '../rules/slots';
import { abilityMod, flagPool } from '../rules/util';
import { cellDistance } from './fog';
import { leaveLevel } from './disguiseTalk';
import { allySpot } from './parley';
import { settleQuest } from './npc';
import { BOY } from './npcPlan';
import { blockedAt, isSeen, livingMonsters, samePos, setEntityVisible, type MonsterState, type ObjectState, type SessionCtx } from './floorState';

/**
 * The locked cage between fights (rules and numbers in src/rules/cage.ts; the card is src/ui/cage.ts). Tapping a cage walks the hero next to it and
 * shows the card: Pick the lock, Force the bars, Break it, Knock, Calm it, Befriend it, Animal Friendship, Speak with Animals, or Leave it. A try that
 * leaves the cage shut shows the card again. A cage that opens loose its beasts hostile (a fight), unless they were calmed (a quiet opening: they
 * leave the floor) or befriended (they join the hero for the floor), or its prisoner (thanks, a reward, leaves). A loud opening (Force, Break, Knock)
 * wakes the groups within NOISE cells, and they join the fight.
 */

/** Hidden mark of a beast that left through the way out (it is not kept in the resume snapshot). */
export const LEFT_FLAG = '_left';

export interface CageTools {
  /** Start a fight with these monsters (Explore's hook: the combat controller). */
  beginCombat(monsters: MonsterState[]): Promise<void>;
  /** These monsters are awake and know the hero (no Stealth contest against them). */
  alert?(ids: string[]): void;
}

/** The out-of-combat tip over a cage. */
export const CAGE_TIP = 'Locked cage: something is inside. Tap to try the lock.';

/** The living cage at a pick (its entity or its cell), or undefined. */
export function cageAtPick(state: SessionCtx['state'], pick: { entityId: string | null; cell: GridPos | null }): ObjectState | undefined {
  const live = (o: ObjectState): boolean => o.cage !== undefined && !o.creature.dead && o.creature.hp > 0;
  return state.objects.find((o) => live(o) && o.creature.id === pick.entityId) ?? (pick.cell ? state.objects.find((o) => live(o) && samePos(o.creature.pos, pick.cell as GridPos)) : undefined);
}

const holdsOf = (o: ObjectState): string[] => o.creature.object?.holds ?? [];
const lower = (s: string): string => s.toLowerCase();
const plural = (s: string): string => (/(f|fe)$/.test(s) ? s.replace(/fe?$/, 'ves') : /[sx]$/.test(s) ? `${s}es` : `${s}s`);

/** "wolf", "2 wolves". */
function beastWords(o: ObjectState): { one: string; label: string } {
  const defs = heldDefs(holdsOf(o));
  const one = lower(defs[0]?.name ?? 'beast');
  return { one, label: defs.length > 1 ? `${defs.length} ${plural(one)}` : one };
}

/** Whether a spell option is shown (known) and usable. */
function spellOpt(ctx: SessionCtx, id: CageSpell): { show: boolean; ok: boolean; why?: string } {
  const r = cageSpell(syncFromCreature(ctx.state.pc, ctx.state.player), id);
  return r.ok ? { show: true, ok: true } : { show: !r.reason.startsWith('You do not'), ok: false, why: r.reason };
}

/** The card for a cage as it stands. */
export function cageInfo(ctx: SessionCtx, o: ObjectState): CageOfferInfo {
  const { state } = ctx;
  const c = o.cage as CageRuntime;
  const pc = syncFromCreature(state.pc, state.player);
  const holds = holdsOf(o);
  const captive = c.captive;
  const def = captive ? MONSTERS.find((m) => m.id === captive) : heldDefs(holds)[0];
  const words = beastWords(o);
  const options: CageOfferInfo['options'] = [];
  const jammed = c.status === 'jammed';
  if (c.quest) {
    const guards = livingMonsters(state).some((m) => m.roomId === o.roomId);
    options.push({ id: 'key', label: 'Use their key', hint: 'It hangs where they left it.', enabled: !guards, ...(guards ? { why: 'The guards have it.' } : {}) });
  }
  options.push({
    id: 'pick', label: 'Pick the lock', hint: c.picks > 0 ? 'Second try, at Disadvantage. A miss jams it.' : 'Dexterity. A big miss jams it.', chance: pickOdds(pc, c), enabled: !jammed, ...(jammed ? { why: 'Jammed. Force it, break it or Knock.' } : {}),
  });
  const forceLeft = CAGE.forceTries - c.forces;
  options.push({
    id: 'force', label: captive ? 'Bend the bars' : 'Force it', hint: captive ? 'Strength (Athletics).' : 'Strength (Athletics). The beast comes out angry.', chance: forceOdds(pc), loud: true, enabled: forceLeft > 0, ...(forceLeft > 0 ? {} : { why: 'The bars will not bend.' }),
  });
  if (!captive) options.push({ id: 'break', label: 'Break it', hint: 'Smash it open. The fight starts, and you go first.', loud: true, enabled: true });
  const knock = spellOpt(ctx, 'knock');
  if (knock.show) options.push({ id: 'knock', label: 'Cast Knock', hint: captive ? 'Opens at once. A slot.' : 'Opens at once. The beast comes out angry. A slot.', loud: true, enabled: knock.ok, ...(knock.why ? { why: knock.why } : {}) });
  if (!captive) {
    if (c.mood === 'wild') {
      options.push({
        id: 'calm', label: 'Calm it', hint: 'Animal Handling. A calm beast leaves when the lock is picked quietly.', chance: calmOdds(pc, c, holds), enabled: !c.calmTried, ...(c.calmTried ? { why: 'It will not settle.' } : {}),
      });
    }
    if (c.mood !== 'friend') {
      options.push({
        id: 'befriend', label: 'Befriend it', hint: 'Animal Handling. A friend joins you for this floor.', chance: befriendOdds(pc, c, holds), enabled: !c.befriendTried, ...(c.befriendTried ? { why: 'It does not trust you.' } : {}),
      });
      const fr = spellOpt(ctx, 'animal_friendship');
      const odds = friendshipOdds(pc, holds);
      if (fr.show) {
        const bad = odds === null ? 'Too clever for it.' : c.friendshipTried ? 'Already tried.' : fr.why;
        options.push({ id: 'friendship', label: 'Cast Animal Friendship', hint: 'A beast joins you for this floor. A slot.', ...(odds !== null ? { chance: odds } : {}), enabled: fr.ok && odds !== null && !c.friendshipTried, ...(bad ? { why: bad } : {}) });
      }
    }
    const sp = spellOpt(ctx, 'speak_with_animals');
    if (sp.show) options.push({ id: 'speak', label: 'Speak with Animals', hint: 'Advantage on Animal Handling. It tells you something. No slot.', enabled: sp.ok && !c.speak, ...(c.speak ? { why: 'Already speaking.' } : sp.why ? { why: sp.why } : {}) });
  }
  const mood = c.mood === 'friend' ? ' It is your friend.' : c.mood === 'calm' ? ' It is calm.' : '';
  const line = captive
    ? `${c.quest ? 'A boy sits inside, sorting pebbles by size.' : 'Someone is locked in.'}${jammed ? ' The lock is jammed.' : ''}`
    : `${words.label === words.one ? `A ${words.one}` : `${words.label[0]?.toUpperCase()}${words.label.slice(1)}`} ${words.label === words.one ? 'growls' : 'growl'} inside.${jammed ? ' The lock is jammed.' : ''}${mood}`;
  return { defId: def?.id ?? 'wolf', key: o.creature.id, depth: state.depth, name: 'Locked cage', ...(c.quest ? { face: BOY.face } : {}), typeLabel: c.quest ? 'Prisoner' : captive ? def?.name ?? 'Prisoner' : `${def?.name ?? 'Beast'}${holds.length > 1 ? ` x${holds.length}` : ''}`, line, options };
}

// ------------------------------------------------------------------ the flow

/** The hero's turn at a cage: the card (or the bot's rule) until the cage is opened or left. */
export async function runCage(ctx: SessionCtx, o: ObjectState, tools: CageTools): Promise<void> {
  const { state, deps } = ctx;
  const cage = o.cage;
  if (!cage || cage.status === 'open' || o.creature.dead || state.mode !== 'explore') return;
  const bot = deps.options.autoplay === true;
  if (!bot && typeof deps.ui.cageOffer !== 'function') return;
  try {
    for (let n = 0; n < 16 && !o.creature.dead && state.mode === 'explore'; n++) {
      let id: CageOptionId | null;
      if (bot) id = botCageStep(syncFromCreature(state.pc, state.player), cage, holdsOf(o));
      else {
        const choice: CageChoice = await (deps.ui.cageOffer as NonNullable<typeof deps.ui.cageOffer>)(cageInfo(ctx, o));
        deps.ui.cageOfferEnd?.();
        id = choice.kind === 'do' ? choice.id : null;
      }
      if (!id) return;
      if (await apply(ctx, o, id, tools)) return;
    }
  } finally {
    deps.ui.cageOfferEnd?.();
    ctx.hud();
  }
}

const rngFor = (ctx: SessionCtx, o: ObjectState): Rng => ctx.state.floorRng.fork(`cage:${o.creature.id}:${(o.cage as CageRuntime).rolls++}`);

/** Spend a slot (or none) for a cage spell, say it, and keep the hero. */
function castCost(ctx: SessionCtx, id: CageSpell): boolean {
  const { state } = ctx;
  const next = syncFromCreature(state.pc, state.player);
  const r = cageSpell(next, id);
  if (!r.ok) {
    ctx.prompt(r.reason, 2500);
    return false;
  }
  if (r.slot !== null) spendSlot(next.resources, r.slot);
  state.pc = next;
  ctx.rebuildPlayer();
  ctx.deps.audio.play('spellCast');
  return true;
}

/** One choice. True when the cage is done with (opened). */
async function apply(ctx: SessionCtx, o: ObjectState, id: CageOptionId, tools: CageTools): Promise<boolean> {
  const { state } = ctx;
  const c = o.cage as CageRuntime;
  const pc = (): ReturnType<typeof syncFromCreature> => syncFromCreature(state.pc, state.player);
  const holds = holdsOf(o);
  const words = beastWords(o);
  switch (id) {
    case 'key':
      if (!c.quest || livingMonsters(state).some((m) => m.roomId === o.roomId)) return false;
      await openCage(ctx, o, 'pick', tools);
      return true;
    case 'pick': {
      if (c.status === 'jammed') return false;
      const r = rollPick(rngFor(ctx, o), pc(), c);
      c.picks++;
      if (r.success) {
        ctx.say(`Lock: ${r.total} vs DC ${r.dc}. It clicks open.`);
        await openCage(ctx, o, 'pick', tools);
        return true;
      }
      if (r.jammed) {
        c.status = 'jammed';
        ctx.say(`Lock: ${r.total} vs DC ${r.dc}. The lock jams.`);
      } else ctx.say(`Lock: ${r.total} vs DC ${r.dc}. It holds. One more try, at Disadvantage.`);
      return false;
    }
    case 'force': {
      if (c.forces >= CAGE.forceTries) return false;
      c.forces++;
      const r = rollCheck(rngFor(ctx, o), forceBonus(pc()), CAGE.forceDc);
      if (r.success) {
        ctx.say(`Bars: ${r.total} vs DC ${r.dc}. They bend with a screech.`);
        await openCage(ctx, o, 'force', tools);
        return true;
      }
      ctx.say(`Bars: ${r.total} vs DC ${r.dc}. They hold.`);
      return false;
    }
    case 'break':
      if (c.captive) return false;
      ctx.say('You smash the cage.');
      await openCage(ctx, o, 'break', tools);
      return true;
    case 'knock':
      if (!castCost(ctx, 'knock')) return false;
      ctx.say('Knock! The lock springs open with a loud bang.');
      await openCage(ctx, o, 'knock', tools);
      return true;
    case 'speak': {
      if (c.speak || !castCost(ctx, 'speak_with_animals')) return false;
      c.speak = true;
      ctx.say(`You speak with the ${words.one}.`);
      const hint = floorHint(ctx, o.creature.pos, rngFor(ctx, o));
      if (hint) ctx.say(`The ${words.one} growls toward the ${hint.dir}: ${hint.text}`);
      return false;
    }
    case 'calm': {
      if (c.calmTried || c.mood !== 'wild' || c.captive) return false;
      c.calmTried = true;
      const r = rollCheck(rngFor(ctx, o), handlingBonus(pc()), calmDc(holds), handlingMode(c));
      if (r.success) {
        c.mood = 'calm';
        ctx.say(`Calm: ${r.total} vs DC ${r.dc}. The ${words.one} settles. Open the lock quietly and it will go.`);
      } else ctx.say(`Calm: ${r.total} vs DC ${r.dc}. The ${words.one} snarls.`);
      return false;
    }
    case 'befriend': {
      if (c.befriendTried || c.mood === 'friend' || c.captive) return false;
      c.befriendTried = true;
      const r = rollCheck(rngFor(ctx, o), handlingBonus(pc()), befriendDc(holds), handlingMode(c));
      if (r.success) {
        c.mood = 'friend';
        ctx.say(`Befriend: ${r.total} vs DC ${r.dc}. The ${words.one} trusts you. It will join you.`);
      } else ctx.say(`Befriend: ${r.total} vs DC ${r.dc}. The ${words.one} does not trust you.`);
      return false;
    }
    case 'friendship': {
      if (c.friendshipTried || c.mood === 'friend' || c.captive) return false;
      const odds = friendshipOdds(pc(), holds);
      if (odds === null) {
        ctx.prompt('Too clever for that spell.', 2500);
        return false;
      }
      if (!castCost(ctx, 'animal_friendship')) return false;
      c.friendshipTried = true;
      // The caged group acts as one: one Wisdom save, the weakest will among them (HOUSE RULE).
      const defs = heldDefs(holds);
      const bonus = defs.reduce((m, d) => Math.max(m, abilityMod(d.abilities.wis) + (d.saveProficiencies.includes('wis') ? d.proficiencyBonus : 0)), -5);
      const save = rollCheck(rngFor(ctx, o), bonus, cageSaveDc(pc()));
      if (!save.success) {
        c.mood = 'friend';
        ctx.say(`Animal Friendship: save ${save.total} vs DC ${save.dc}. The ${words.one} is charmed. It will join you.`);
      } else ctx.say(`Animal Friendship: save ${save.total} vs DC ${save.dc}. The ${words.one} shakes it off.`);
      return false;
    }
  }
  return false;
}

// ------------------------------------------------------------------ opening it

/** Free cells around a point, nearest first (not walls, bodies, chests, fire pits, the hero or the stairs). */
export function spotsAround(ctx: SessionCtx, at: GridPos, n: number): GridPos[] {
  const { state } = ctx;
  const blocked = blockedAt(state, { crossTraps: true });
  const out: GridPos[] = [];
  for (let r = 0; r <= 3 && out.length < n; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const p = { x: at.x + dx, y: at.y + dy };
        if (out.length >= n || !state.nav.inBounds(p) || !state.nav.isWalkable(p) || blocked(p) || samePos(p, state.player.pos) || samePos(p, state.plan.exit)) continue;
        if (state.companion && !state.companion.dispersed && samePos(p, state.companion.creature.pos)) continue;
        if (state.monsters.some((m) => !m.creature.dead && m.creature.hp > 0 && samePos(m.creature.pos, p)) || out.some((q) => samePos(q, p))) continue;
        out.push(p);
      }
    }
  }
  return out;
}

/** The beasts of an opened cage, as monsters of the floor (ids `<cage>_f0`, `_f1`). They are kept in the resume snapshot (src/game/floorSession.ts `freed`). */
function releaseBeasts(ctx: SessionCtx, o: ObjectState): MonsterState[] {
  const { state, deps } = ctx;
  const at = o.creature.pos;
  const spots = spotsAround(ctx, at, holdsOf(o).length);
  const out: MonsterState[] = [];
  holdsOf(o).forEach((defId, i) => {
    const def = MONSTERS.find((m) => m.id === defId);
    if (!def) return;
    const pos = spots[i] ?? spots[0] ?? at;
    const creature = instantiateMonster(def, `${o.creature.id}_f${i}`, { ...pos });
    const m: MonsterState = { creature, roomId: o.roomId, def, boss: false };
    state.monsters.push(m);
    deps.renderer.spawnEntity(creature.id, creature.visual, creature.pos, { faction: creature.faction, size: creature.size, defId: creature.defId });
    deps.renderer.setEntityState(creature.id, { visible: true, hpFraction: 1 });
    state.entityVisible.set(creature.id, true);
    out.push(m);
  });
  return out;
}

/** The monsters within earshot of a noise (the cage's cell): every living group with a member within NOISE cells wakes as a whole. Never the boss's. */
export function wakeNear(ctx: SessionCtx, at: GridPos, skip: ReadonlySet<string> = new Set()): MonsterState[] {
  const { state } = ctx;
  const live = livingMonsters(state).filter((m) => !skip.has(m.creature.id));
  const rooms = new Set(live.filter((m) => !m.boss && m.creature.resources['_boss'] === undefined && cellDistance(m.creature.pos, at) <= CAGE.noiseCells).map((m) => m.roomId));
  return live.filter((m) => rooms.has(m.roomId) && !m.boss && m.creature.resources['_boss'] === undefined);
}

/** A hint about the floor, said in the beast's or the prisoner's voice: the boss's sleeping place, a trap, or a chest. Null when there is nothing to tell. */
export function floorHint(ctx: SessionCtx, from: GridPos, rng: Rng): { dir: string; text: string } | null {
  const { state } = ctx;
  const cands: { dir: string; text: string }[] = [];
  const boss = state.monsters.find((m) => m.boss && !m.creature.dead && m.creature.hp > 0);
  if (boss) cands.push({ dir: compass(from, boss.creature.pos), text: 'the big one sleeps there.' });
  const trap = state.traps.filter((t) => !t.spotted && !t.spent).sort((a, b) => cellDistance(a.pos, from) - cellDistance(b.pos, from))[0];
  if (trap) cands.push({ dir: compass(from, trap.pos), text: 'the floor is rigged there.' });
  const chest = state.chests.filter((ch) => !ch.opened && !isSeen(state, ch.pos)).sort((a, b) => cellDistance(a.pos, from) - cellDistance(b.pos, from))[0];
  if (chest) cands.push({ dir: compass(from, chest.pos), text: 'something shiny lies there.' });
  return cands.length === 0 ? null : rng.pick(cands);
}

async function openCage(ctx: SessionCtx, o: ObjectState, how: CageHow, tools: CageTools): Promise<void> {
  const { state, deps } = ctx;
  const c = o.cage as CageRuntime;
  const loud = how !== 'pick';
  const cage = o.creature;
  c.status = 'open';
  cage.dead = true;
  cage.hp = 0;
  deps.renderer.setEntityState(cage.id, { dead: true, hpFraction: 0, visible: false });
  state.entityVisible.set(cage.id, false);
  const debris = OBJECT_DEBRIS[cage.defId];
  if (debris && (how === 'force' || how === 'break')) deps.renderer.addDecal?.(debris, cage.pos);
  deps.audio.play(loud ? 'hitBlunt' : 'chestOpen');
  const quiet = new Set<string>();
  let foes: MonsterState[] = [];
  if (c.captive) await freePrisoner(ctx, o);
  else {
    const beasts = releaseBeasts(ctx, o);
    const w = beastWords(o);
    for (const b of beasts) quiet.add(b.creature.id);
    if (c.mood === 'friend') {
      for (const b of beasts) joinHero(ctx, b);
      ctx.say(`The ${w.one} pads out and takes your side.`);
    } else if (c.mood === 'calm' && !loud) {
      ctx.say(`The ${w.one} slips out and trots away.`);
      await leaveLevel(ctx, beasts);
      for (const b of beasts) b.creature.resources[LEFT_FLAG] = flagPool('left');
    } else {
      foes = beasts;
      ctx.say(c.mood === 'calm' ? `The noise startles the ${w.one}!` : `The ${w.one} comes out angry!`);
      if (how === 'break') for (const b of beasts) b.creature.resources[CAGE_BREAK_FLAG] = flagPool('cagebreak');
    }
  }
  // A loud opening wakes the groups nearby (they join the fight).
  const woke = loud ? wakeNear(ctx, cage.pos, quiet) : [];
  if (woke.length > 0) ctx.say('The noise wakes the others!');
  const all = [...foes, ...woke];
  if (all.length > 0) {
    tools.alert?.(all.map((m) => m.creature.id));
    await tools.beginCombat(all);
  }
  ctx.hud();
}

/** The beast becomes the hero's ally for the floor (the parley ally: it follows, fights, and is gone when the floor ends). */
function joinHero(ctx: SessionCtx, m: MonsterState): void {
  const { state, deps } = ctx;
  const c = makeParleyAlly(m.creature, handlingBonus(syncFromCreature(state.pc, state.player)));
  deps.renderer.removeEntity(c.id);
  const spot = allySpot(ctx, c.pos);
  if (spot) c.pos = spot;
  deps.renderer.spawnEntity(c.id, c.visual, c.pos, { faction: 'ally', size: c.size, defId: c.defId });
  deps.renderer.setEntityState(c.id, { visible: true, hpFraction: c.maxHp > 0 ? c.hp / c.maxHp : 1, keyed: false });
  state.entityVisible.set(c.id, true);
  setEntityVisible(ctx, c.id, true);
}

/** The boy of a character's quest: he goes home by himself, and what he has to say goes to the one who sent the hero (src/game/npc.ts). */
async function freeBoy(ctx: SessionCtx, o: ObjectState): Promise<void> {
  const { state, deps } = ctx;
  const id = `${o.creature.id}_captive`;
  const spot = spotsAround(ctx, o.creature.pos, 1)[0] ?? o.creature.pos;
  deps.renderer.spawnEntity(id, BOY.visual, spot, { faction: 'ally', size: 'small' });
  deps.renderer.setEntityState(id, { visible: true, hpFraction: 1 });
  ctx.say('The boy climbs out and pockets his pebbles. "Thanks! I have to go, or there\'ll be no supper."');
  settleQuest(ctx);
  const path = state.nav.findPath(spot, state.plan.entrance);
  if (path && path.length > 0) await ctx.guard(deps.renderer.moveEntity(id, path.slice(0, 16)), 2500);
  deps.renderer.removeEntity(id);
}

/** The prisoner steps out, thanks the hero, pays a reward and walks to the way out. Never in a fight. */
async function freePrisoner(ctx: SessionCtx, o: ObjectState): Promise<void> {
  const { state, deps } = ctx;
  const def = MONSTERS.find((m) => m.id === (o.cage as CageRuntime).captive);
  if (!def) return;
  if (o.cage?.quest) return freeBoy(ctx, o);
  const id = `${o.creature.id}_captive`;
  const spot = spotsAround(ctx, o.creature.pos, 1)[0] ?? o.creature.pos;
  const body = instantiateMonster(def, id, { ...spot });
  deps.renderer.spawnEntity(id, body.visual, spot, { faction: 'ally', size: body.size, defId: def.id });
  deps.renderer.setEntityState(id, { visible: true, hpFraction: 1 });
  ctx.say('The prisoner stumbles out. "Thank you!"');
  const reward = prisonerReward(state.plan.seed, o.creature.id, state.depth);
  if (reward.kind === 'hint') {
    const hint = floorHint(ctx, spot, state.floorRng.fork(`cage:hint:${o.creature.id}`));
    ctx.say(hint ? `"Look to the ${hint.dir}: ${hint.text}"` : '"I know nothing of this place."');
  } else {
    const next = syncFromCreature(state.pc, state.player);
    const items: { itemId: string; quantity: number }[] = [];
    let gold = 0;
    if (reward.kind === 'gold') {
      gold = reward.gold;
      next.gold += gold;
      ctx.say(`"Take this." ${gold} gold.`);
    } else {
      const stack = next.inventory.find((x) => x.itemId === reward.itemId);
      if (stack) stack.quantity += 1;
      else next.inventory.push({ itemId: reward.itemId, quantity: 1 });
      items.push({ itemId: reward.itemId, quantity: 1 });
      ctx.say(`"Take this." ${getItem(reward.itemId)?.name ?? 'A potion'}.`);
    }
    state.pc = next;
    ctx.rebuildPlayer();
    deps.ui.loot({ source: 'chest', gold, items });
  }
  // Out of the floor by the way in (the walk is drawn for a few steps, then it is gone).
  const path = state.nav.findPath(spot, state.plan.entrance);
  if (path && path.length > 0) await ctx.guard(deps.renderer.moveEntity(id, path.slice(0, 16)), 2500);
  deps.renderer.removeEntity(id);
}
