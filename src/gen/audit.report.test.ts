import { writeFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import { composeSwitch } from './compose';
import { carryOver, summarize } from './audit';
import { ALL_THEMES, sweep } from './auditSweep';

/** Writes the ranked worst-rooms report when AUDIT_OUT is set (AUDIT_OUT=/path/report.txt npx vitest run src/gen/audit.report.test.ts). */
const out = process.env.AUDIT_OUT;
describe.skipIf(!out)('composition audit report', () => {
  it('writes the report', () => {
    if (process.env.COMPOSE_OFF) composeSwitch.enabled = false;
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
    const res = sweep(ALL_THEMES, seeds, [0, 1, 4]);
    const f = (n: number, d = 2): string => n.toFixed(d);
    const lines: string[] = [];
    const sums = summarize(res.map((r) => r.score));
    lines.push(`floors ${res.length}, rooms ${sums.reduce((a, s) => a + s.rooms, 0)}`);
    lines.push('', 'PER THEME (means per room)');
    for (const s of sums) lines.push(`${s.theme.padEnd(8)} rooms=${String(s.rooms).padStart(3)} clear=${f(s.clear * 100, 0)}% types=${f(s.types)} strag=${f(s.stragglers)} crowded=${f(s.crowded)} dens=${f(s.density)} layer=${f(s.layering)} rep=${f(s.repeated * 100, 0)}% worst=${f(s.worst, 1)}`);
    const all = res.flatMap((r) => r.score.rooms.map((room) => ({ ...room, theme: r.score.theme, seed: r.score.seed, depth: r.score.depth })));
    const mean = (g: (r: (typeof all)[number]) => number): number => all.reduce((a, r) => a + g(r), 0) / all.length;
    lines.push(`ALL      clear=${f(mean((r) => r.clear) * 100, 0)}% types=${f(mean((r) => r.types))} strag=${f(mean((r) => r.stragglers))} crowded=${f(mean((r) => r.crowded))} dens=${f(mean((r) => r.density))} rep=${f(mean((r) => (r.repeated ? 1 : 0)) * 100, 0)}%`);
    let shared = 0;
    let total = 0;
    for (const a of res.filter((r) => r.off === 0)) {
      const b = res.find((r) => r.off === 1 && r.score.theme === a.score.theme && r.score.seed === a.score.seed);
      if (!b || b.score.depth === a.score.depth) continue;
      const c = carryOver(a.score, b.score);
      shared += c.shared;
      total += c.total;
    }
    lines.push(`consecutive-floor carry-over of identical type sets: ${shared}/${total} (${f((shared / Math.max(1, total)) * 100, 0)}%)`);
    lines.push('', 'WORST 60 ROOMS');
    all.sort((a, b) => b.score - a.score);
    for (const r of all.slice(0, 60)) lines.push(`${f(r.score, 1).padStart(5)} seed=${r.seed} d=${r.depth} ${r.theme} room=${r.id} ${r.role}/${r.purpose} | clear=${f(r.clear * 100, 0)}% t=${r.types} s=${r.stragglers} c=${r.crowded} dOd=${r.decalOnDecal} dUp=${r.decalUnderProp} pRug=${r.propOnRug} pLiq=${r.propOnLiquid} rep=${r.repeated ? 1 : 0} | ${r.sig}`);
    writeFileSync(out!, lines.join('\n') + '\n');
    writeFileSync(out!.replace(/\.txt$/, '.json'), JSON.stringify(all.slice(0, 200).map((r) => ({ theme: r.theme, seed: r.seed, depth: r.depth, room: r.id, score: r.score }))));
  }, 600_000);
});
