import { Rng, hashSeed } from '../core/rng';
import type { GridPos, ParleyOfferInfo, ParleyRequest, PuzzleResult } from '../core/types';
import { MAX_ISLANDERS, makeKnights, promptFor, type KnightsPuzzle } from '../puzzles/knights';
import { makeChess, promptFor as chessPrompt, TYPE_LABEL, type ChessPuzzle } from '../puzzles/chess';
import { nextDifficulty, updateSkill } from '../puzzles/skill';
import { PACK_NAMES, PARLEY_TUNING, isParleyAlly, parleyCheck, allyLeaves, chessParleyLine, parleyGame, botWinChance, makeParleyAlly, parleyLine, parleyLoseLine, parleyWinLine, type ParleyGame } from '../rules/parley';
import { familyOf, generateName, shortName, type BossFamily } from '../rules/bossNames';
import { CHEST_RULE, drawConsumable, effectiveAbilities, syncFromCreature } from '../rules/character';
import { getItem } from '../rules/items';
import { socialSkill } from '../rules/perks';
import { cellDistance } from './fog';
import { giveKey } from './lock';
import { Prefs } from './prefs';
import { companionSpot } from './party';
import { samePos, setEntityVisible, type MonsterState, type ParleyState, type SessionCtx } from './floorState';


/** The companion that gives the hints in the puzzle and the lessons: the travelling one, while it is with the hero and chatter is on. */
function companionFor(ctx: SessionCtx): { companion?: { id: string; name: string } } {
  const comp = ctx.state.companion;
  if (!comp || comp.dispersed || comp.creature.dead || new Prefs(ctx.deps.storage).chatter() === 'off') return {};
  return { companion: { id: comp.def.id, name: comp.creature.name } };
}

/** The hero's ally of this floor: the talker that won the game and joined, while it stands. */
export function parleyAlly(state: SessionCtx['state']): MonsterState | undefined {
  if (state.parley?.phase !== 'won') return undefined;
  return state.monsters.find((m) => m.creature.id === state.parley?.carrierId && m.creature.faction === 'ally' && !m.creature.dead && m.creature.hp > 0);
}

/**
 * Every ally of this floor that joined through a parley or a locked cage (src/game/cage.ts): the talker that won the game and the beasts a hero
 * charmed or befriended. They all carry PARLEY_FLAG; the floor's end takes them with it (a floor is built fresh). In a stable order (the talker first).
 */
export function parleyAllies(state: SessionCtx['state']): MonsterState[] {
  return state.monsters.filter((m) => isParleyAlly(m.creature) && m.creature.faction === 'ally' && !m.creature.dead && m.creature.hp > 0);
}

/** The names of the islanders besides the sub-boss: made up from the sub-boss's family, once per floor, in a fixed order. */
export function islanderNames(seed: number, family: BossFamily, bossName: string): string[] {
  const out: string[] = [];
  const taken = new Set<string>([bossName]);
  for (let i = 0; out.length < MAX_ISLANDERS - 1 && i < 200; i++) {
    const name = generateName(family, new Rng(hashSeed(seed, `parley:island:${i}`)));
    if (taken.has(name) || PACK_NAMES.has(name)) continue;
    taken.add(name);
    out.push(name);
  }
  return out;
}

/** The puzzle of a floor's parley, at the player's rating (1..10, nudged up a little with depth). Same floor, same rating: the same puzzle. */
export function parleyPuzzle(ctx: SessionCtx, carrier: MonsterState): { puzzle: KnightsPuzzle; difficulty: number } {
  const { state } = ctx;
  const difficulty = nextDifficulty(ctx.puzzleSkill(), 'knights', state.depth);
  const family = familyOf(carrier.creature.defId, carrier.def?.type);
  const boss = shortName(carrier.creature);
  const seed = hashSeed(state.plan.seed, 'parley:puzzle');
  return { puzzle: makeKnights(seed, difficulty, boss, islanderNames(state.plan.seed, family, boss)), difficulty };
}

/** The game this floor's talker offers (chess or knights and knaves), from the floor seed and who it is. */
export const gameOf = (ctx: SessionCtx, carrier: MonsterState): ParleyGame => parleyGame(ctx.state.plan.seed, carrier.creature.defId);

/** The chess problem of a floor's parley, at the player's chess rating. Same floor, same rating: the same problem. */
export function parleyChess(ctx: SessionCtx): { puzzle: ChessPuzzle; difficulty: number } {
  const difficulty = nextDifficulty(ctx.puzzleSkill(), 'chess', ctx.state.depth);
  return { puzzle: makeChess(hashSeed(ctx.state.plan.seed, 'parley:chess'), difficulty), difficulty };
}

/** The hostile talker among the foes a fight is about to start with, when its game has not been offered yet. */
export function openCarrier(ctx: SessionCtx, monsters: MonsterState[]): MonsterState | undefined {
  const { state, deps } = ctx;
  const p = state.parley;
  if (!p || p.phase !== 'open' || deps.options.peace) return undefined;
  return monsters.find((m) => m.creature.id === p.carrierId && m.creature.faction === 'enemy' && !m.creature.dead && m.creature.hp > 0);
}

/** How a parley ended, for the fight that may follow. */
export interface ParleyOutcome {
  /** The foes still to fight (the talker is not one of them once it has joined). */
  monsters: MonsterState[];
}

/**
 * The offer (before combat begins): the talker's card with Fight or Play; Play is the knights and knaves puzzle. Win: the key and the talker
 * joins the hero (its guards still fight). Lose: the fight starts at once and the foes get a free surprise round (`state.parley.surprise`).
 * Fight (or no way to offer): the fight as it was. One attempt a floor: the phase leaves 'open' for good as soon as it is answered.
 * The bot always plays, and wins with a chance from the puzzle's rating (src/rules/parley.ts botWinChance).
 */
export async function runParley(ctx: SessionCtx, monsters: MonsterState[]): Promise<ParleyOutcome> {
  const { state, deps } = ctx;
  const carrier = openCarrier(ctx, monsters);
  const parley = state.parley;
  if (!carrier || !parley) return { monsters };
  const bot = deps.options.autoplay === true;
  if (!bot && (typeof deps.ui.parleyOffer !== 'function' || typeof deps.ui.playParley !== 'function')) return { monsters };
  const c = carrier.creature;
  const family = familyOf(c.defId, carrier.def?.type);
  const seed = state.plan.seed;
  const game = gameOf(ctx, carrier);
  let win: boolean;
  if (bot) {
    const { difficulty } = game === 'chess' ? parleyChess(ctx) : parleyPuzzle(ctx, carrier);
    win = state.floorRng.fork('parley:bot').next() < botWinChance(difficulty);
  } else {
    ctx.barks?.parley('offer');
    deps.renderer.focusCamera(c.pos);
    const info: ParleyOfferInfo = {
      defId: c.defId,
      key: c.id,
      depth: state.depth,
      name: shortName(c),
      epithet: c.epithet ?? '',
      typeLabel: carrier.def?.name ?? c.name,
      line: game === 'chess' ? chessParleyLine(seed, family) : parleyLine(seed, family),
      game,
      theme: state.plan.theme,
      win: 'the key, and it joins you for the floor.',
      lose: 'it strikes first.',
      ...companionFor(ctx),
    };
    let choice: 'fight' | 'play';
    try {
      choice = await (deps.ui.parleyOffer as NonNullable<typeof deps.ui.parleyOffer>)(info);
    } finally {
      deps.ui.parleyOfferEnd?.();
    }
    if (choice === 'fight') {
      parley.phase = 'declined';
      return { monsters };
    }
    let req: ParleyRequest;
    let difficulty: number;
    if (game === 'chess') {
      const made = parleyChess(ctx);
      difficulty = made.difficulty;
      req = { game: 'chess', title: `Chess with ${shortName(c)}`, foe: shortName(c), prompt: chessPrompt(made.puzzle), chess: made.puzzle.data, theme: state.plan.theme, difficulty, type: made.puzzle.type, ...companionFor(ctx) };
    } else {
      const made = parleyPuzzle(ctx, carrier);
      difficulty = made.difficulty;
      req = { title: `A game with ${shortName(c)}`, foe: shortName(c), prompt: promptFor(made.puzzle), data: made.puzzle.data, bossIndex: made.puzzle.bossIndex, difficulty, type: made.puzzle.type, ...companionFor(ctx) };
    }
    parley.phase = 'declined'; // answered for good, whatever happens next (a closed tab is a forfeit)
    const r = await (deps.ui.playParley as NonNullable<typeof deps.ui.playParley>)(req);
    win = r.solved && !r.backedOut;
    if (r.backedOut) {
      // Left the table: no game, no penalty; the fight as it was.
      return { monsters };
    }
    const grade = r.solved ? (r.hintsUsed === 0 ? 'gold' : 'silver') : 'none';
    const result: PuzzleResult = { outcome: r.solved ? 'solved' : 'failed', grade, seconds: r.seconds, mistakes: r.solved ? 0 : 1, hintsUsed: r.hintsUsed, moves: 0, paceGrade: grade };
    ctx.setPuzzleSkill(updateSkill(ctx.puzzleSkill(), game, difficulty, result));
  }
  const social = socialSkill(state.pc, effectiveAbilities(state.pc));
  const word = social.skill.charAt(0).toUpperCase() + social.skill.slice(1);
  if (win) {
    parley.phase = 'won';
    joinHero(ctx, carrier, social.bonus);
    ctx.say(`${shortName(c)} yields. ${parleyWinLine(seed)}`);
    ctx.say('You get the key. It joins you for this floor.');
    giveKey(ctx);
    const gift = parleyCheck(state.floorRng.fork('parley:gift'), social.bonus, state.depth, 'gift');
    const item = gift.success ? drawConsumable(state.depth, state.floorRng.fork('parley:item'), CHEST_RULE.healingShare) : null;
    if (item) {
      const next = syncFromCreature(state.pc, state.player);
      const stack = next.inventory.find((x) => x.itemId === item.itemId);
      if (stack) stack.quantity += item.quantity;
      else next.inventory.push({ ...item });
      state.pc = next;
      ctx.rebuildPlayer();
      ctx.say(`It likes you (${word} ${gift.total} vs DC ${gift.dc}). A gift: ${getItem(item.itemId)?.name ?? item.itemId}.`);
    }
    ctx.barks?.parley('win');
    ctx.hud();
    return { monsters: monsters.filter((m) => m !== carrier) };
  }
  parley.phase = 'lost';
  const grace = parleyCheck(state.floorRng.fork('parley:grace'), social.bonus, state.depth, 'grace');
  parley.surprise = !grace.success;
  ctx.say(`${shortName(c)}: "${parleyLoseLine(seed)}"`);
  if (grace.success) ctx.say(`You keep it talking and draw your weapon (${word} ${grace.total} vs DC ${grace.dc}). No surprise.`);
  ctx.barks?.parley('lose');
  return { monsters };
}

/** The talker becomes the hero's ally: its creature changes side, its figure is drawn again as one of the party and stands beside the hero. */
export function joinHero(ctx: SessionCtx, m: MonsterState, social = 0): void {
  const { state, deps } = ctx;
  const c = makeParleyAlly(m.creature, social);
  deps.renderer.removeEntity(c.id);
  const spot = allySpot(ctx, c.pos);
  if (spot) c.pos = spot;
  deps.renderer.spawnEntity(c.id, c.visual, c.pos, { faction: 'ally', size: c.size });
  deps.renderer.setEntityState(c.id, { visible: true, hpFraction: c.maxHp > 0 ? c.hp / c.maxHp : 1, keyed: false });
  state.entityVisible.set(c.id, true);
  setEntityVisible(ctx, c.id, true);
}

/** A free cell beside the hero for the ally (not the hero's, the companion's or a foe's). */
export function allySpot(ctx: SessionCtx, from: GridPos): GridPos | null {
  const { state } = ctx;
  const comp = state.companion && !state.companion.dispersed ? state.companion.creature.pos : null;
  for (let r = 1; r <= 4; r++) {
    let best: { p: GridPos; d: number } | null = null;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const p = { x: state.player.pos.x + dx, y: state.player.pos.y + dy };
        if (!state.nav.inBounds(p) || !state.nav.isWalkable(p) || state.nav.hazardAt(p) !== 'none') continue;
        if (samePos(p, state.plan.exit) || (comp && samePos(p, comp)) || state.chests.some((ch) => samePos(ch.pos, p)) || state.restSites.some((s) => samePos(s.pos, p))) continue;
        if (state.monsters.some((o) => o.creature.faction === 'enemy' && !o.creature.dead && samePos(o.creature.pos, p))) continue;
        if (state.traps.some((t) => t.spotted && !t.spent && samePos(t.pos, p))) continue;
        const d = cellDistance(from, p);
        if (!best || d < best.d) best = { p, d };
      }
    }
    if (best) return best.p;
  }
  return null;
}

/** Put every ally on a free cell beside the hero as a fight starts (the companion's own rule: close, and not on the hero). */
export function placeAlly(ctx: SessionCtx): void {
  for (const ally of parleyAllies(ctx.state)) {
    const c = ally.creature;
    if (cellDistance(c.pos, ctx.state.player.pos) <= 3 && !samePos(c.pos, ctx.state.player.pos)) continue;
    const spot = companionSpot(ctx.state, ctx.state.player.pos, c.pos, 3) ?? allySpot(ctx, c.pos);
    if (!spot) continue;
    c.pos = spot;
    ctx.deps.renderer.placeEntity(c.id, spot);
  }
}

/** After each step: the allies follow the hero in a line, each taking the cell the one before (or the companion, or the hero) left. Far behind or cut off, one appears beside the hero. */
export function allyFollows(ctx: SessionCtx, heroFrom: GridPos, trail: GridPos): Promise<void> {
  const moves: Promise<void>[] = [];
  let target = samePos(trail, heroFrom) ? heroFrom : trail;
  for (const ally of parleyAllies(ctx.state)) {
    const left = { ...ally.creature.pos };
    moves.push(followOne(ctx, ally.creature, target));
    target = left;
  }
  return moves.length === 0 ? Promise.resolve() : Promise.all(moves).then(() => undefined);
}

function followOne(ctx: SessionCtx, c: MonsterState['creature'], target: GridPos): Promise<void> {
  const { state, deps } = ctx;
  if (samePos(c.pos, target)) return Promise.resolve();
  const d = cellDistance(c.pos, target);
  const path = d <= 3 ? state.nav.findPath(c.pos, target, { maxCost: 4 }) : null;
  if (!path || path.length === 0 || samePos(target, state.player.pos)) {
    if (d <= 1 && !samePos(target, state.player.pos)) {
      c.pos = { ...target };
      return deps.renderer.moveEntity(c.id, [target]);
    }
    const spot = companionSpot(state, state.player.pos, c.pos, 3);
    if (spot) {
      c.pos = spot;
      deps.renderer.placeEntity(c.id, spot);
    }
    return Promise.resolve();
  }
  c.pos = { ...target };
  return deps.renderer.moveEntity(c.id, path);
}

/**
 * After a won fight: an ally at or under PARLEY_TUNING.allyLeavesAt of its hit points leaves (the weakening knob, off unless the harness
 * says so); one that fell stays down. Returns true when one left.
 */
export function afterFightAlly(ctx: SessionCtx): boolean {
  let left = false;
  for (const ally of parleyAllies(ctx.state)) {
    if (!allyLeaves(ally.creature)) continue;
    const c = ally.creature;
    c.dead = true;
    c.hp = 0;
    ctx.deps.renderer.setEntityState(c.id, { dead: true, visible: false, hpFraction: 0 });
    ctx.state.entityVisible.set(c.id, false);
    ctx.say(`${shortName(c)} has had enough and leaves.`);
    left = true;
  }
  return left;
}

export { PARLEY_TUNING };

const PHASES: ParleyState['phase'][] = ['open', 'declined', 'won', 'lost'];

/** The parley as the resume snapshot keeps it: [phase, surprise]. */
export function parleyBits(p: ParleyState): [number, number] {
  return [PHASES.indexOf(p.phase), p.surprise ? 1 : 0];
}

/** Put a snapshot's parley back on a freshly built floor (the talker's side and wounds come from its creature diff). */
export function applyParleyBits(p: ParleyState, bits: [number, number] | undefined): void {
  if (!Array.isArray(bits)) return;
  p.phase = PHASES[bits[0]] ?? 'open';
  p.surprise = bits[1] === 1;
}
