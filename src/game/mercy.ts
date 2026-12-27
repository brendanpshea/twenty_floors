import { theName } from '../rules/bossNames';
import { canPlead } from '../rules/morale';
import { meanChestGold } from '../rules';
import { hasFlag } from '../rules/util';
import { livingMonsters, type SessionCtx } from './floorState';

/**
 * HOUSE RULE (mercy): the first time on a floor that foes who can speak lose their nerve (src/rules/morale.ts), the last of them begs for its life and the
 * hero chooses (never after the boss fight) what it is worth: its purse, or what it knows (every group on the floor shows on the map and through the walls, as if scouted).
 */
export const MERCY = {
  /** The purse, as a share of the floor's chest gold. */
  goldShare: 0.12,
};

/** Remembered with the floor's other one-time notes, so a reload does not ask again. */
const ASKED = 'mercy';
/** What the hero did about it: somebody keeps a record (src/rules/characters.ts `Deeds`). */
export const MERCY_FREE = 'mercy:free';
export const MERCY_SOLD = 'mercy:sold';

export async function offerMercy(ctx: SessionCtx, fought: readonly string[]): Promise<void> {
  const { state, deps } = ctx;
  if (state.noticed.has(ASKED)) return;
  // The boss's fall has its own ending.
  if (state.monsters.some((m) => m.boss && fought.includes(m.creature.id))) return;
  const beggar = state.monsters.filter((m) => fought.includes(m.creature.id) && hasFlag(m.creature, 'fled') && canPlead(m.creature)).pop();
  if (!beggar) return;
  state.noticed.add(ASKED);
  const gold = Math.max(1, Math.round(meanChestGold(state.depth) * MERCY.goldShare));
  const unseen = livingMonsters(state).filter((m) => !state.scouted.has(m.roomId));
  const talk = unseen.length > 0;
  const who = theName(beggar.creature).replace(/ [A-Z]$/, '').replace(/^the (.*)$/, (_, n: string) => `The ${n.toLowerCase()}`);
  ctx.hud();
  const answer = deps.options.autoplay
    ? { ok: true }
    : await deps.ui.confirm({
        title: 'Mercy!',
        lines: [`${who} gives up the fight and begs for its life.`],
        confirmLabel: `Take its purse (${gold} gold)`,
        cancelLabel: 'Let it go',
        even: true,
        ...(talk ? { altLabel: 'Ask where the others are' } : {}),
      });
  if (answer.ok) {
    state.pc = { ...state.pc, gold: state.pc.gold + gold };
    deps.renderer.floatText('player', `+${gold} gold`, 'info');
    if (!deps.options.autoplay) state.noticed.add(MERCY_SOLD);
    ctx.say(`You take ${gold} gold and let it run.`);
  } else if ('alt' in answer && answer.alt) {
    for (const m of unseen) state.scouted.add(m.roomId);
    ctx.say('It tells you where every group on this floor waits. They are on your map.');
    ctx.reveal();
  } else {
    state.noticed.add(MERCY_FREE);
    ctx.say('You let it go.');
  }
  ctx.hud();
}
