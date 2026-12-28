import type { BlessingId, GridPos, Renderer3D } from '../core/types';
import { blessingDef } from '../data/blessings';
import { syncFromCreature } from '../rules';
import { BLESSING_RULE, blessingOffers, blessingText, grantBlessing } from '../rules/blessings';
import { isSeen, samePos, setEntityVisible, type FloorState, type SessionCtx } from './floorState';
import { quietCell } from './npcPlan';

/**
 * The shrine of a floor (HOUSE RULE; docs/DESIGN.md "Blessings"): three old names, and one gift for the hero to choose. It keeps until the hero chooses or
 * leaves the floor. Without a conversation card (the bot, bare tests) no floor has one; the balance harness hands the gifts out itself.
 */
export interface ShrineState {
  pos: GridPos;
  offers: BlessingId[];
  taken: BlessingId | null;
}

export const SHRINE_ENTITY = 'shrine';
const NUMBER = ['no', 'one', 'two', 'three'];

export function planShrine(state: FloorState): ShrineState | null {
  if (!BLESSING_RULE.floors.includes(state.depth)) return null;
  const offers = blessingOffers(state.pc, state.plan.seed);
  if (offers.length === 0) return null;
  const pos = quietCell(state, state.npc ? [state.npc.pos] : [], state.npc ? [state.npc.roomId] : []);
  return pos ? { pos, offers, taken: null } : null;
}

export const shrineHere = (state: FloorState): boolean => !!state.shrine && isSeen(state, state.shrine.pos);

export const shrineAtPick = (state: FloorState, pick: { entityId: string | null; cell: GridPos | null }): boolean =>
  shrineHere(state) && (pick.entityId === SHRINE_ENTITY || (pick.cell !== null && samePos(pick.cell, (state.shrine as ShrineState).pos)));

export const shrineTip = (state: FloorState): string => (state.shrine?.taken ? 'A shrine. It has given you its gift.' : 'A shrine. Tap to see who is listening.');

/** A gift the hero has seen and would leave behind. */
export const shrineWaiting = (state: FloorState): string | null => (shrineHere(state) && !state.shrine?.taken ? 'The shrine still has a gift for you.' : null);

export function showShrine(ctx: SessionCtx, spawn: (id: string, visual: Parameters<Renderer3D['spawnEntity']>[1], pos: GridPos, opts: Parameters<Renderer3D['spawnEntity']>[3]) => void): void {
  const { state, deps } = ctx;
  if (!state.shrine) return;
  spawn(SHRINE_ENTITY, { model: 'obj_shrine', tint: 0xffd27a }, state.shrine.pos, { faction: 'object', size: 'medium' });
  deps.renderer.setEntityState(SHRINE_ENTITY, { visible: false });
  state.entityVisible.set(SHRINE_ENTITY, false);
}

/** The shrine comes into view: shown, and pointed out once. */
export function noticeShrine(ctx: SessionCtx): void {
  const { state } = ctx;
  if (!state.shrine) return;
  const seen = isSeen(state, state.shrine.pos);
  setEntityVisible(ctx, SHRINE_ENTITY, seen);
  if (!seen || state.shrine.taken || state.noticed.has('shrine')) return;
  state.noticed.add('shrine');
  ctx.say('There is a shrine here, and someone has left fresh flowers.');
  ctx.prompt('A shrine. It has a gift for you.', 4000);
}

/** The card: choose a gift, then what the giver has to say about it. */
export async function runShrine(ctx: SessionCtx): Promise<void> {
  const { state, deps } = ctx;
  const s = state.shrine;
  const show = deps.ui.npcTalk;
  if (!s || !show) return;
  if (s.taken) return ctx.prompt(shrineTip(state), 2500);
  const card = { icon: 'star', key: SHRINE_ENTITY, depth: state.depth };
  const level = state.pc.level;
  try {
    const id = await show({
      ...card,
      name: 'A shrine',
      role: 'Choose one blessing',
      told: true,
      line: s.offers.length === 1 ? 'Most of the names carved here have worn away. Somebody has left fresh flowers under the last of them.' : `Most of the names carved here have worn away. Somebody has left fresh flowers under the other ${NUMBER[s.offers.length]}.`,
      options: s.offers.map((o) => ({ id: o, label: `${blessingDef(o)?.name}, ${blessingDef(o)?.of}`, hint: blessingText(o, level), kind: 'act' as const })),
      leave: 'Not now',
    });
    const got = s.offers.find((o) => o === id);
    const def = got && blessingDef(got);
    if (!got || !def) return;
    s.taken = got;
    state.pc = grantBlessing(syncFromCreature(state.pc, state.player), got);
    ctx.rebuildPlayer();
    deps.audio.play('levelUp');
    ctx.say(`You have the blessing of ${def.name}.`);
    ctx.hud();
    await show({ ...card, name: def.name, role: def.of, line: def.line, got: `Blessing, for the rest of the run: ${blessingText(got, level)}`, options: [], leave: 'Thank you' });
  } finally {
    deps.ui.npcTalkEnd?.();
  }
}

/** The snapshot: '' while the gift is still there. */
export const shrineBits = (s: ShrineState): { offers: BlessingId[]; taken: string } => ({ offers: [...s.offers], taken: s.taken ?? '' });

export function applyShrineBits(s: ShrineState, b: { offers?: string[]; taken?: string }): void {
  // The offers are the ones made on arrival: the hero may own one of them by now.
  const offers = (Array.isArray(b.offers) ? b.offers : []).filter((x): x is BlessingId => blessingDef(x) !== undefined);
  if (offers.length > 0) s.offers = offers;
  s.taken = (blessingDef(String(b.taken))?.id ?? null) as BlessingId | null;
}
