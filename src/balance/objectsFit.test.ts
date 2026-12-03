import { describe, it } from 'vitest';
import type { ThemeId } from '../core/types';
import { OBJECT_KINDS } from '../core/objects';
import { creatureKit } from '../rules/bossKits';
import { LAIR_ACTIONS } from '../rules/lairActions';
import { measureRooms } from './rooms';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const pct = (x: number): string => `${Math.round(x * 100)}%`;

/**
 * Anchors on vs off in the boss room (opt-in: OBJECTFIT=1; src/core/objects.ts): the lair-action harness cells for the lich (floors 17-18) and the mummy lord
 * (14-16), same seeds in every column: no objects, anchors with no bane in the pack, anchors with the boss's first creature bane. OBJ_N fights a cell (default 40),
 * OBJ_REGEN a lich regen per jar, OBJ_HP an anchor's hit points per floor.
 */
describe('anchors in the boss room', () => {
  if (env['OBJ_REGEN']) OBJECT_KINDS.find((k) => k.id === 'soul_jar')!.anchor!.regen = Number(env['OBJ_REGEN']);
  if (env['OBJ_HP']) for (const k of OBJECT_KINDS) if (k.anchor) k.anchor.hpPerDepth = Number(env['OBJ_HP']);
  const cells: Array<{ theme: ThemeId; depth: number; boss: string }> = [
    { theme: 'necropolis', depth: 14, boss: 'mummy_lord' },
    { theme: 'necropolis', depth: 16, boss: 'mummy_lord' },
    { theme: 'necropolis', depth: 17, boss: 'lich' },
    { theme: 'necropolis', depth: 18, boss: 'lich' },
  ];
  it.skipIf(!env['OBJECTFIT'])('REPORT anchors on vs off', () => {
    const n = Number(env['OBJ_N'] ?? 40);
    const rate = (c: (typeof cells)[number], objects: boolean, bane?: string): number => {
      LAIR_ACTIONS.mode = 'on';
      const r = measureRooms(c.theme, c.depth, { floors: n, seed0: 700, only: 'boss', objects, ...(bane ? { bane } : {}) });
      const boss = r.outcomes.filter((o) => o.role === 'boss');
      return boss.length === 0 ? NaN : boss.filter((o) => !o.heroDied).length / boss.length;
    };
    for (const c of cells) {
      if (env['OBJ_ONLY'] && env['OBJ_ONLY'] !== c.boss) continue;
      const bane = creatureKit(c.boss)?.banes[0];
      const off = rate(c, false);
      const offBane = rate(c, false, bane);
      const on = rate(c, true);
      const onBane = rate(c, true, bane);
      console.log(`${c.boss.padEnd(11)} d${c.depth}  objects off ${pct(off).padStart(4)} (bane ${pct(offBane).padStart(4)})   anchors on ${pct(on).padStart(4)} (bane ${pct(onBane).padStart(4)})  [${bane ?? 'no bane'}]`);
    }
  }, 1_800_000);
});
