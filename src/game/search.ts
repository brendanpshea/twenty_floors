import type { GameEvent, GridPos } from '../core/types';
import {
  CACHE_RULE,
  DETECT_RANGE,
  cacheFind,
  cacheLabel,
  cacheTrapText,
  createTrap,
  detectTrap,
  foundBy,
  getItem,
  heroNoticeScore,
  heroTrapSense,
  noticed,
  oneShot,
  pickBodies,
  rollDisarm,
  rollSearch,
  syncFromCreature,
  trapDefOf,
  type TrapInstance,
} from '../rules';
import type { TrapId } from '../data/traps';
import { companionPassive } from './companionSenses';
import { cellDistance } from './fog';
import { isSeen, type CacheState, type FloorState, type SessionCtx } from './floorState';
import { KEY_ITEM_ID } from '../data/keys';
import { gateShut, hasKey } from './lock';
import { springOnWalker } from './traps';

/**
 * Searchable caches and bodies in play (rules: src/rules/search.ts; placement: src/gen/caches.ts). A cache is noticed from a few
 * cells away by passive Perception (the hero's, or the companion's), then searched out of a fight: one Investigation check, a
 * glint above it until it is empty. A rigged one shows a warning once its trap is detected and offers Disarm or Leave.
 */

/** The floor's caches from its plan, none noticed yet. A trap is a one-shot TrapInstance kept on the cache (not on the floor's trap list). */
export function makeCaches(plan: FloorState['plan'], theme: FloorState['plan']['theme']): CacheState[] {
  return (plan.caches ?? []).map((c, i) => ({
    id: `cache_${i}`,
    kind: 'cache' as const,
    index: i,
    pos: { x: c.pos.x, y: c.pos.y },
    label: cacheLabel(c),
    dc: c.dc,
    noticed: false,
    searched: false,
    ...(c.holds === 'key' ? { holdsKey: true } : {}),
    ...(c.trap ? { trap: oneShot(createTrap(`cachetrap_${i}`, c.trap as TrapId, c.pos, plan.depth, theme)) } : {}),
  }));
}

/** A cache or body the hero can search right now (noticed, not yet emptied). */
export function searchable(c: CacheState): boolean {
  return c.noticed && !c.searched;
}

/** The searchable cache or body on a cell, or the body whose creature id was picked. */
export function cacheAtPick(state: FloorState, pick: { entityId?: string | null; cell?: GridPos | null }): CacheState | undefined {
  const byEntity = pick.entityId ? state.caches.find((c) => c.id === pick.entityId || c.monsterId === pick.entityId) : undefined;
  if (byEntity && searchable(byEntity)) return byEntity;
  const cell = pick.cell;
  return cell ? state.caches.find((c) => searchable(c) && c.pos.x === cell.x && c.pos.y === cell.y) : undefined;
}

/** What the hero sees when pointing at a noticed cache: one short line. */
export function cacheInfo(c: CacheState): string {
  if (c.kind === 'body') return `${c.label}: search the body.`;
  const trap = c.trap && !c.trap.spent && c.trap.spotted ? ` Trapped: ${cacheTrapText(c.trap)}` : '';
  return `${cap(c.label)}: search it.${trap}`;
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Push a cache's glint to the renderer (or take it away once it is searched). */
export function showCache(ctx: SessionCtx, c: CacheState): void {
  const r = ctx.deps.renderer;
  if (!searchable(c) || !isSeen(ctx.state, c.pos)) {
    r.removeSearchMark?.(c.id);
    if (c.monsterId && c.searched) r.setEntityState(c.monsterId, { searchable: false });
    return;
  }
  const trapped = c.trap !== undefined && !c.trap.spent && c.trap.spotted;
  r.setSearchMark?.(c.id, c.pos, { kind: c.kind, trapped, ...(c.kind === 'body' ? { height: 0.4 } : {}) });
}

/** Show every cache's current look (a restored floor). */
export function showCaches(ctx: SessionCtx): void {
  for (const c of ctx.state.caches) showCache(ctx, c);
}

/**
 * The hero's (and the companion's) chance to notice each hidden cache nearby: passive Perception against its hide DC, from
 * `noticeRange` cells away in line of sight. No roll: the passive score is the check, so it does not matter where it is looked at
 * from. A rigged cache also gets its one trap check (the trap's own DC, passive Perception) once the hero is within trap range.
 * Called whenever the hero's cell changes.
 */
export function lookForCaches(ctx: SessionCtx): void {
  const { state, deps } = ctx;
  if (state.caches.length === 0 || state.player.dead || state.mode !== 'explore') return;
  const sense = heroTrapSense(state.pc);
  const hero = heroNoticeScore(state.pc);
  const rt = state.companion && !state.companion.dispersed && !state.companion.creature.dead ? state.companion : null;
  const pal = rt ? companionPassive(rt.def) : -1;
  const near = (from: GridPos, c: CacheState): boolean => cellDistance(from, c.pos) <= CACHE_RULE.noticeRange && state.nav.hasLineOfSight(from, c.pos);
  for (const c of state.caches) {
    if (c.searched) continue;
    if (!c.noticed) {
      const byHero = near(state.player.pos, c) && noticed(hero, c.dc);
      const byPal = !byHero && rt !== null && near(rt.creature.pos, c) && noticed(pal, c.dc);
      if (!byHero && !byPal) continue;
      c.noticed = true;
      if (byHero) {
        ctx.say(`You notice something hidden in the ${c.label} (${sense.skill} ${hero} vs DC ${c.dc}).`);
      } else if (rt) {
        const spoke = ctx.barks?.say('spotCache', { key: c.id }) ?? false;
        if (!spoke) ctx.say(`${rt.creature.name} notices something hidden in the ${c.label} (Perception ${pal} vs DC ${c.dc}).`);
      }
      deps.renderer.floatText(c.pos, 'Something here', 'info');
      deps.audio.play('uiConfirm');
      ctx.hint({ id: 'search', kind: 'concept', text: 'A glint marks something to search. Tap it.' });
    }
    // The trap's own check: once, when the hero is close and can see it.
    if (c.trap && !c.trap.checked && !c.trap.spent && cellDistance(state.player.pos, c.pos) <= DETECT_RANGE && state.nav.hasLineOfSight(state.player.pos, c.pos)) {
      const res = detectTrap(c.trap, sense.passive, sense.skill);
      if (res.spotted) {
        ctx.say(`The ${c.label} is trapped (${sense.skill} ${res.passive} vs DC ${res.dc}).`);
        deps.renderer.floatText(c.pos, 'Trapped!', 'info');
      }
    }
    showCache(ctx, c);
  }
}

/**
 * After a won fight: the foes that fell and plausibly carried something stay as searchable bodies (the boss and elites first, at
 * most two a fight, three a floor; a boss's body is always kept). Their models already lie where they fell.
 */
export function markBodies(ctx: SessionCtx, fought: readonly string[]): void {
  const { state } = ctx;
  const fallen = state.monsters.filter((m) => fought.includes(m.creature.id) && (m.creature.dead || m.creature.hp <= 0) && !state.caches.some((c) => c.monsterId === m.creature.id));
  const have = state.caches.filter((c) => c.kind === 'body').length;
  let room = Math.min(CACHE_RULE.bodiesPerFight, CACHE_RULE.bodySlots - have);
  const picks = pickBodies(
    fallen.map((m) => ({ id: m.creature.id, def: m.def, boss: m.boss })),
    Math.max(room, fallen.some((m) => m.boss) ? 1 : 0),
  );
  for (const p of picks) {
    const m = fallen.find((x) => x.creature.id === p.id);
    if (!m) continue;
    room--;
    const body = makeBody(state, m.creature.id, m.creature.name, m.creature.pos, p.boss || p.def?.role === 'boss' || p.def?.role === 'elite');
    state.caches.push(body);
    showCache(ctx, body);
    ctx.deps.renderer.setEntityState(m.creature.id, { searchable: true });
  }
  if (picks.length > 0) ctx.hint({ id: 'search', kind: 'concept', text: 'A glint marks something to search. Tap it.' });
}

export function makeBody(state: FloorState, monsterId: string, name: string, pos: GridPos, big: boolean): CacheState {
  // The floor's key rides with the boss when it is not hidden in a cache.
  const key = state.plan.lock?.key.in === 'boss' && state.monsters.some((m) => m.creature.id === monsterId && m.boss);
  return {
    ...(key ? { holdsKey: true } : {}),
    id: `body_${monsterId}`,
    kind: 'body',
    pos: { x: pos.x, y: pos.y },
    label: `Fallen ${name}`,
    dc: CACHE_RULE.bodyDc(state.depth),
    noticed: true,
    searched: false,
    monsterId,
    big,
  };
}

/** The cache's loot, from its own stream of the floor (the same on a retry of the floor, whatever the order of searches). */
export function findOf(state: FloorState, c: CacheState): ReturnType<typeof cacheFind> {
  const rng = state.floorRng.fork(`cache:${c.id}`);
  return cacheFind(state.depth, rng, { kind: c.kind, caches: Math.max(1, state.plan.caches?.length ?? 1), ...(c.big ? { big: true } : {}) });
}

export interface SearchHooks {
  play(events: readonly GameEvent[]): Promise<void>;
  /** How many disarm tries the floor has made (rng stream), and the counter's step. */
  nextDisarm(): number;
}

/**
 * Search a cache or body next to the hero. A detected trap first asks Disarm or Leave; an undetected one goes off. Then one
 * Investigation check: a success finds everything, a failure the gold only. The cache is empty either way. Returns true when the
 * search was made (the cache is now searched).
 */
export async function searchCache(ctx: SessionCtx, hooks: SearchHooks, c: CacheState): Promise<boolean> {
  const { state, deps } = ctx;
  if (!searchable(c) || state.mode !== 'explore' || state.finished) return false;
  if (cellDistance(state.player.pos, c.pos) > 1) return false;
  const trap = c.trap && !c.trap.spent ? c.trap : undefined;
  if (trap && trap.spotted) {
    if (deps.options.autoplay) return false;
    const dc = trapDefOf(trap).disarmDc;
    const answer = await deps.ui.confirm({
      title: `Trapped ${c.label}`,
      lines: [cacheTrapText(trap), `Disarm: Sleight of Hand DC ${dc}. Fail by 5 or more and it goes off.`],
      confirmLabel: 'Disarm',
      cancelLabel: 'Leave',
    });
    if (!answer.ok || state.finished) return false;
    const r = rollDisarm(trap, syncFromCreature(state.pc, state.player), state.trapRng.fork(`disarm:${trap.id}:${hooks.nextDisarm()}`));
    const roll = `Sleight of Hand ${r.total} vs DC ${r.dc}`;
    if (r.outcome === 'fail') {
      deps.audio.play('uiError');
      ctx.say(`You fail to disarm the trap (${roll}).`);
      ctx.prompt('Failed. Tap it to try again.', 2500);
      return false;
    }
    if (r.outcome === 'trigger') {
      ctx.say(`The trap goes off (${roll}).`);
      await springOnWalker(ctx, (e) => hooks.play(e), trap, state.player, { x: c.pos.x - state.player.pos.x, y: c.pos.y - state.player.pos.y });
      showCache(ctx, c);
      ctx.hud();
      return false;
    }
    trap.spent = true;
    deps.audio.play('uiConfirm');
    deps.renderer.floatText(c.pos, 'Disarmed', 'info');
    ctx.say(`You disarm the trap (${roll}).`);
  } else if (trap) {
    // Not detected: it goes off as the hero starts to search, then the search goes on (unless it ended the floor).
    ctx.say(`A trap in the ${c.label} goes off!`);
    const dead = await springOnWalker(ctx, (e) => hooks.play(e), trap, state.player, { x: c.pos.x - state.player.pos.x, y: c.pos.y - state.player.pos.y });
    if (dead || state.finished) return false;
  }

  const roll = rollSearch(syncFromCreature(state.pc, state.player), c.dc, state.floorRng.fork(`search:${c.id}`));
  const find = foundBy(findOf(state, c), roll.success);
  // The floor's key is never missed by a search (while the door is still shut).
  const key = c.holdsKey === true && gateShut(state) && !hasKey(state.pc);
  if (key) find.items = [...find.items, { itemId: KEY_ITEM_ID, quantity: 1 }];
  c.searched = true;
  showCache(ctx, c);
  const next = syncFromCreature(state.pc, state.player);
  next.gold += find.gold;
  const names: string[] = [`${find.gold} gold`];
  for (const it of find.items) {
    const stack = next.inventory.find((x) => x.itemId === it.itemId);
    if (stack) stack.quantity += it.quantity;
    else next.inventory.push({ ...it });
    names.push(`${it.quantity > 1 ? it.quantity + ' x ' : ''}${getItem(it.itemId)?.name ?? it.itemId}`);
  }
  state.pc = next;
  ctx.rebuildPlayer();
  deps.audio.play('coins');
  deps.renderer.floatText(c.pos, `+${find.gold} gold`, 'info');
  ctx.say(`Found: ${names.join(', ')} (Investigation ${roll.total} vs DC ${roll.dc}).${roll.success || key ? '' : ' Nothing else turned up.'}`);
  deps.ui.loot({ source: 'found', gold: find.gold, items: find.items.map((i) => ({ itemId: i.itemId, quantity: i.quantity })) });
  ctx.hud();
  if (key) ctx.hint({ id: 'key', kind: 'concept', text: 'A key. Tap the locked door to use it.' });
  else if (find.items.length > 0) ctx.hint({ id: 'inventory', kind: 'control', text: 'New item. Press I to open your pack.', anchor: 'bag' });
  return true;
}

// ----------------------------------------------------------------- snapshot

/** [noticed | searched << 1 | trap bits << 2] for one plan cache (a trap that was disarmed or went off is spent). */
export function cacheBits(c: CacheState, trapBits: (t: TrapInstance) => number): number {
  return (c.noticed ? 1 : 0) | (c.searched ? 2 : 0) | ((c.trap ? trapBits(c.trap) : 0) << 2);
}

export function applyCacheBits(c: CacheState, bits: number, applyTrap: (t: TrapInstance, bits: number) => void): void {
  c.noticed = (bits & 1) !== 0;
  c.searched = (bits & 2) !== 0;
  if (c.trap) applyTrap(c.trap, bits >> 2);
}
