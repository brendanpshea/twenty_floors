import * as nodeFs from 'node:fs';
import { describe, it } from 'vitest';
import type { ThemeId } from '../core/types';
import { BOSS_KITS, KIT_CONTROL, KIT_TUNING, getKit } from '../rules/bossKits';
import { measureRooms } from './rooms';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

/**
 * Boss kit measurement (opt-in: BOSSKITS=1; docs/BOSS_KITS.md has the table). For each kit, on a few of its boss's home floors, the
 * boss room is fought from a fresh, rested party (the room harness, src/balance/rooms.ts, the standard bot hero of kit 'a' and a Blink Dog)
 * three ways on the same seeds: no kit (the old boss), the kit with no bane, the kit with the bane in the pack (the bot drinks it as the fight opens).
 * BOSSKIT_N sets the fights per cell (default 40), BOSSKIT_ONLY a comma list of kit ids, BOSSKIT_OUT a file the JSON lines go to.
 */
export const KIT_FLOORS: Record<string, Array<{ theme: ThemeId; depth: number }>> = {
  berserker: [{ theme: 'depths', depth: 4 }, { theme: 'peaks', depth: 7 }, { theme: 'forest', depth: 7 }],
  assassin: [{ theme: 'depths', depth: 8 }, { theme: 'crypt', depth: 5 }, { theme: 'warrens', depth: 3 }],
  grappler: [{ theme: 'sewers', depth: 6 }, { theme: 'depths', depth: 4 }, { theme: 'fungal', depth: 4 }],
  packalpha: [{ theme: 'crypt', depth: 3 }, { theme: 'forest', depth: 7 }, { theme: 'warrens', depth: 3 }],
  warlord: [{ theme: 'hold', depth: 6 }, { theme: 'hold', depth: 7 }, { theme: 'hold', depth: 9 }],
  darkpriest: [{ theme: 'marsh', depth: 5 }, { theme: 'crypt', depth: 3 }, { theme: 'library', depth: 8 }],
  spiritguard: [{ theme: 'marsh', depth: 5 }, { theme: 'forest', depth: 4 }, { theme: 'hold', depth: 8 }],
  hexer: [{ theme: 'forest', depth: 4 }, { theme: 'library', depth: 8 }, { theme: 'hold', depth: 8 }],
  monk: [{ theme: 'hold', depth: 9 }, { theme: 'warrens', depth: 3 }, { theme: 'hold', depth: 7 }],
  brute: [{ theme: 'depths', depth: 4 }, { theme: 'peaks', depth: 7 }, { theme: 'depths', depth: 6 }],
  duelist: [{ theme: 'hold', depth: 6 }, { theme: 'hold', depth: 9 }, { theme: 'warrens', depth: 3 }],
  warded: [{ theme: 'crypt', depth: 5 }, { theme: 'hold', depth: 8 }, { theme: 'marsh', depth: 5 }],
  summoner: [{ theme: 'crypt', depth: 3 }, { theme: 'forest', depth: 4 }, { theme: 'library', depth: 8 }],
};

export interface KitCell {
  kit: string;
  theme: string;
  depth: number;
  n: number;
  baseline: number;
  noBane: number;
  withBane: number;
  bane: string;
}

function winRate(theme: ThemeId, depth: number, n: number, mode: string, bane?: string): number {
  KIT_CONTROL.mode = mode;
  try {
    const r = measureRooms(theme, depth, { floors: n, seed0: 700, only: 'boss', ...(bane ? { bane } : {}) });
    const boss = r.outcomes.filter((o) => o.role === 'boss');
    return boss.length === 0 ? NaN : boss.filter((o) => !o.heroDied).length / boss.length;
  } finally {
    KIT_CONTROL.mode = 'natural';
  }
}

export function measureKit(kitId: string, floors = KIT_FLOORS[kitId] ?? [], n = 40): KitCell[] {
  const kit = getKit(kitId);
  if (!kit) throw new Error(`no kit ${kitId}`);
  const bane = kit.banes[Number(env['BOSSKIT_BANE'] ?? 0)] ?? (kit.banes[0] as string);
  return floors.map((f) => ({
    kit: kitId,
    theme: f.theme,
    depth: f.depth,
    n,
    baseline: winRate(f.theme, f.depth, n, 'off'),
    noBane: winRate(f.theme, f.depth, n, kitId),
    withBane: winRate(f.theme, f.depth, n, kitId, bane),
    bane,
  }));
}

const pct = (x: number): string => `${Math.round(x * 100)}%`;

describe('boss kit measurement', () => {
  if (env['BOSSKIT_HP']) KIT_TUNING.hpScale = Number(env['BOSSKIT_HP']);
  if (env['BOSSKIT_DC']) KIT_TUNING.dcBonus = Number(env['BOSSKIT_DC']);
  if (env['BOSSKIT_KITHP']) Object.assign(KIT_TUNING.kitHp, JSON.parse(env['BOSSKIT_KITHP']));
  if (env['BOSSKIT_KITDMG']) Object.assign(KIT_TUNING.kitDmg, JSON.parse(env['BOSSKIT_KITDMG']));
  if (env['BOSSKIT_KITDC']) Object.assign(KIT_TUNING.kitDc, JSON.parse(env['BOSSKIT_KITDC']));
  if (env['BOSSKIT_TUNE']) Object.assign(KIT_TUNING, JSON.parse(env['BOSSKIT_TUNE']));
  if (env['BOSSKIT_CASTLEVEL']) Object.assign(KIT_TUNING.castLevel, JSON.parse(env['BOSSKIT_CASTLEVEL']));
  const only = (env['BOSSKIT_ONLY'] ?? '').split(',').filter(Boolean);
  for (const kit of BOSS_KITS) {
    it.skipIf(!env['BOSSKITS'] || (only.length > 0 && !only.includes(kit.id)))(`REPORT ${kit.id}`, () => {
      const cells = measureKit(kit.id, undefined, Number(env['BOSSKIT_N'] ?? 40));
      const out = env['BOSSKIT_OUT'];
      for (const c of cells) {
        const line = `${c.kit.padEnd(11)} ${c.theme.padEnd(8)} d${String(c.depth).padEnd(3)} baseline ${pct(c.baseline).padStart(4)}  no bane ${pct(c.noBane).padStart(4)}  with bane ${pct(c.withBane).padStart(4)}  delta ${Math.round((c.withBane - c.noBane) * 100)}`;
        console.log(line);
        if (out) (nodeFs as unknown as { appendFileSync(f: string, d: string): void }).appendFileSync(out, JSON.stringify(c) + '\n');
      }
    }, 1_200_000);
  }
});
