import * as nodeFs from 'node:fs';
import { describe, it } from 'vitest';
import { Rng, floorSeed, hashSeed } from '../core/rng';
import type { Creature, GameEvent, GridPos, ThemeId } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { createNavGrid, generateFloor } from '../gen';
import { applyLevelUp, createCharacter, suggestedLevelChoices, toCreature } from '../rules/character';
import { createCombat } from '../rules/combat';
import { buildEncounters } from '../rules/encounters';
import { resetItemCatalog, setItemCatalog } from '../rules/items';
import { FIXTURE_ITEMS, makeBuild } from '../rules/testing/fixtures';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

/**
 * Opt-in (LAIRSHOT=1, LAIRSHOT_OUT=<file>): plays a few rounds of a real lair boss fight (a hero that never moves) on a generated floor and writes
 * what the board shows (the boss and hero cells, the marks of the lair turn that announced, and those after it landed) as JSON for
 * dev/render-preview.html (`?lairshot=<file>`), so the screenshots are drawn from the real engine's data.
 */
describe('lair screenshots', () => {
  it.skipIf(!env['LAIRSHOT'])('REPORT lair marks', () => {
    setItemCatalog(FIXTURE_ITEMS);
    try {
      const theme = (env['LAIRSHOT_THEME'] ?? 'ice') as ThemeId;
      const depth = Number(env['LAIRSHOT_DEPTH'] ?? 16);
      const bossId = env['LAIRSHOT_BOSS'] ?? 'adult_white_dragon';
      const wantAction = env['LAIRSHOT_ACTION'];
      const seed = floorSeed(Number(env['LAIRSHOT_SEED'] ?? 701), depth);
      const plan = generateFloor({ seed, depth, theme });
      const nav = createNavGrid(plan);
      const placed = buildEncounters(plan, MONSTERS, new Rng(hashSeed(seed, 'encounters')));
      const boss = placed.find((m) => m.creature.defId === bossId)?.creature as Creature;
      const room = plan.rooms.find((r) => r.role === 'boss')!;
      const cells = (nav.bossRoomCells ?? []).filter((c) => nav.isWalkable(c));
      const dist = (a: GridPos, b: GridPos): number => Math.hypot(a.x - b.x, a.y - b.y);
      const at = cells.reduce((b, c) => (Math.abs(dist(c, boss.pos) - 5) < Math.abs(dist(b, boss.pos) - 5) ? c : b), cells[0] as GridPos);
      let pc = createCharacter(makeBuild());
      while (pc.level < 16) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
      const hero = toCreature(pc, at);
      hero.maxHp = hero.hp = 4000;
      delete hero.resources['lastStand'];
      boss.maxHp = boss.hp = 40000;
      const combat = createCombat([hero, ...placed.filter((m) => m.roomId === room.id && m.creature.id === boss.id).map((m) => m.creature)], nav, new Rng(Number(env['LAIRSHOT_RNG'] ?? 3)), { depth });
      const events: GameEvent[] = [...combat.begin()];
      let telegraph: unknown;
      let resolved: unknown;
      let pending: { label?: string; marks: unknown[] } | undefined;
      for (let i = 0; i < 300 && !combat.isOver && !resolved; i++) {
        const before = events.length;
        events.push(...combat.execute({ type: 'endTurn' }));
        for (const e of events.slice(before)) {
          if (e.type !== 'lairFx') continue;
          if (e.fx === 'strike' && pending) {
            resolved = { cells: e.cells, element: e.element, label: e.label, marks: [] as unknown[] };
          } else if (e.fx === 'show' && resolved) {
            (resolved as { marks: unknown[] }).marks = e.marks ?? [];
          } else if (e.fx === 'show' && e.label && !pending && (e.marks ?? []).length > 0 && (!wantAction || (e.marks ?? []).some((m) => m.label === wantAction))) {
            pending = { label: e.label, marks: e.marks ?? [] };
            telegraph = pending;
          }
        }
        // Keep the first announced action that matches; a later announcement is the next round's.
        if (pending && !resolved && events.slice(before).some((e) => e.type === 'roundStart')) continue;
      }
      // The marks that stand after it landed come with the next 'show'.
      for (let i = 0; i < 4 && !combat.isOver; i++) {
        const before = events.length;
        events.push(...combat.execute({ type: 'endTurn' }));
        const shows = events.slice(before).filter((e) => e.type === 'lairFx' && e.fx === 'show');
        if (shows.length > 0 && resolved) (resolved as { marks: unknown[] }).marks = (shows[0] as Extract<GameEvent, { type: 'lairFx' }>).marks ?? [];
        if (shows.length > 0) break;
      }
      const out = { seed, theme, depth, boss: { id: bossId, cell: boss.pos }, hero: hero.pos, telegraph, resolved };
      const file = env['LAIRSHOT_OUT'];
      if (file) (nodeFs as unknown as { writeFileSync(f: string, d: string): void }).writeFileSync(file, JSON.stringify(out));
      console.log(JSON.stringify(out).slice(0, 600));
    } finally {
      resetItemCatalog();
    }
  });
});
