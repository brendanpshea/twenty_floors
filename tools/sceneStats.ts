/** Authoring helper: counts of scenes by mode, kind and side, and duplicate display names. */
import { SCENES, isIconKey } from '../src/puzzles/scenes';

const c: Record<string, number> = {};
const names = new Map<string, string[]>();
for (const s of SCENES) {
  const k = `${s.colors ? 'colour' : 'bw'} ${isIconKey(s.key) ? 'icon' : 'scene'} ${s.side}`;
  c[k] = (c[k] ?? 0) + 1;
  const n = `${s.name}|${s.colors ? 'c' : 'b'}`;
  names.set(n, [...(names.get(n) ?? []), s.key]);
}
console.log(c);
for (const [n, k] of names) if (k.length > 1) console.log('duplicate name', n, k);
