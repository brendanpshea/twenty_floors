import type { CellHighlight, EffectElement, FloorPlan, GridPos, QualityLevel, ThemeId } from '../core/types';
import { CellKind } from '../core/types';
import { planRunThemes, themeForDepth } from '../core/themes';
import { MONSTERS } from '../data/monsters';
import { generateFloorReport } from '../gen/generate';
import { placeTraps } from '../gen';
import { trapVariant } from '../data/traps';
import { dressEncounters } from '../gen/dress';
import { deathDecalFor } from '../core/decals';
import type { ProjectileShape } from '../core/projectileShape';
import { buildEncounters } from '../rules/encounters';
import { Rng } from '../core/rng';
import { Draft, autoLights, makeFixture } from './fixtures';
import { PROP_TYPES, variantCount } from './props';
import { hash2 } from './util';
import { MODEL_PROPS, setPropModelsEnabled } from './propModels';
import { createRenderer } from './index';
import { BIND_STATUS, SPELL_FX, bindOf } from './spellFx';
import { LOOK_TUNING } from './creatureLook';
import { SURFACE_TUNING } from './surfaceGen';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('c') as HTMLCanvasElement;
const statsEl = document.getElementById('stats') as HTMLPreElement;
const barEl = document.getElementById('bar') as HTMLDivElement;
if (params.get('shot') === '1') document.body.classList.add('shot');

const THEMES: ThemeId[] = ['warrens', 'crypt', 'depths', 'sewers', 'fungal', 'hold', 'library', 'foundry', 'ice', 'ruin', 'hell', 'lair', 'forest', 'marsh', 'peaks', 'necropolis', 'drowned'];
const THEME_DEPTH: Record<ThemeId, number> = { warrens: 1, crypt: 2, depths: 3, sewers: 4, fungal: 6, hold: 8, library: 10, foundry: 12, ice: 14, ruin: 16, hell: 18, lair: 20, forest: 3, marsh: 6, peaks: 9, necropolis: 17, drowned: 13 };
const QUALITIES: QualityLevel[] = ['low', 'medium', 'high'];
let theme: ThemeId = (THEMES.includes(params.get('theme') as ThemeId) ? params.get('theme') : 'crypt') as ThemeId;
let quality: QualityLevel = (QUALITIES.includes(params.get('quality') as QualityLevel) ? params.get('quality') : 'medium') as QualityLevel;

if (params.get('propmodels') === '0') setPropModelsEnabled(false);
if (params.get('look') === '0') LOOK_TUNING.enabled = false;
if (params.get('surfaces') === '0') SURFACE_TUNING.enabled = false;
if (params.get('grade') === '0') SURFACE_TUNING.grade = false;
const renderer = createRenderer(canvas, { quality });
(window as unknown as { __renderer: unknown }).__renderer = renderer;
(window as unknown as { __renderer: unknown; __dbg: () => unknown }).__renderer = renderer;
(window as unknown as { __dbg: () => unknown }).__dbg = () => ({ hero: heroCell, monsters: [...monsters].map(([k, v]) => [k, v.cell]), plan: { w: plan.width, h: plan.height, lights: plan.lights.length, props: plan.props.length, lightSample: plan.lights.slice(0, 12).map((l) => [l.color.toString(16), l.intensity, l.radius]), propTypes: plan.props.reduce((a: Record<string, number>, p) => { a[p.type] = (a[p.type] ?? 0) + 1; return a; }, {}), elevRange: [Math.min(...plan.elevation), Math.max(...plan.elevation)] } });

let useGen = params.get('gen') === '1';
let seed = Number(params.get('seed') ?? 1);
let depth = Number(params.get('depth') ?? 1);
// run=<seed> walks a randomized run: each depth shows the theme that run puts there.
const runThemes = params.has('run') ? planRunThemes(Number(params.get('run')), { fixedFloors: 0 }) : undefined;
const themeAt = (d: number): typeof theme => runThemes?.[Math.max(1, Math.min(20, d)) - 1] ?? themeForDepth(d);
if (runThemes) useGen = true;
if (useGen && (runThemes || params.has('depth')) && !params.has('theme')) theme = themeAt(depth);
let plan: FloorPlan = makeFixture(theme);
/** `enc=2`: the floor's own monsters, as the game places them (the last floor's dragon, brood and kobolds). */
let encPlaced: ReturnType<typeof buildEncounters> = [];
let buildMs = 0;
let genMs = 0;
let setPiece = '';
/** `?piece=moat` steps the seed forward (at most 200 times) to the next floor built around that set piece. */
let wantPiece = params.get('piece');
let overview = params.get('overview') === '1';
let hazFocus: GridPos | undefined;
let heroCell: GridPos = { x: 0, y: 0 };
let trapSpots: ReturnType<typeof placeTraps> = [];
let chestCellG: GridPos = { x: 0, y: 0 };
let fogOn = params.get('fog') === '1';
let revealed = new Uint8Array(0);
let busy = false;
let follow = params.get('follow') !== '0';
const monsters = new Map<string, { hp: number; max: number; cell: GridPos }>();

// ---- navigation helpers (preview only; the game uses src/gen's NavGrid) ----
const walkable = (x: number, y: number): boolean => {
  if (x < 0 || y < 0 || x >= plan.width || y >= plan.height) return false;
  const k = plan.kinds[y * plan.width + x];
  return k === CellKind.Floor || k === CellKind.Door || k === CellKind.Water;
};
const elev = (x: number, y: number): number => plan.elevation[y * plan.width + x] ?? 0;
const occupied = (x: number, y: number): boolean => {
  for (const p of plan.props) if (p.blocking && p.pos.x === x && p.pos.y === y) return true;
  for (const m of monsters.values()) if (m.cell.x === x && m.cell.y === y) return true;
  return false;
};

function bfs(from: GridPos, maxCost = 999): Map<number, number> {
  const dist = new Map<number, number>();
  const start = from.y * plan.width + from.x;
  dist.set(start, 0);
  const queue = [start];
  for (let qi = 0; qi < queue.length; qi++) {
    const cur = queue[qi]!;
    const cx = cur % plan.width;
    const cy = (cur / plan.width) | 0;
    const cd = dist.get(cur)!;
    if (cd >= maxCost) continue;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (!walkable(nx, ny) || occupied(nx, ny)) continue;
        if (Math.abs(elev(nx, ny) - elev(cx, cy)) > 1) continue;
        if (dx && dy && (!walkable(cx + dx, cy) || !walkable(cx, cy + dy))) continue;
        const ni = ny * plan.width + nx;
        if (dist.has(ni)) continue;
        dist.set(ni, cd + 1);
        queue.push(ni);
      }
    }
  }
  return dist;
}

function pathTo(from: GridPos, to: GridPos): GridPos[] | null {
  const dist = bfs(from);
  const goal = to.y * plan.width + to.x;
  if (!dist.has(goal)) return null;
  const path: GridPos[] = [];
  let cx = to.x;
  let cy = to.y;
  while (cx !== from.x || cy !== from.y) {
    path.push({ x: cx, y: cy });
    const d = dist.get(cy * plan.width + cx)!;
    let found = false;
    for (let dy = -1; dy <= 1 && !found; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (dist.get(ny * plan.width + nx) === d - 1) {
          cx = nx;
          cy = ny;
          found = true;
          break;
        }
      }
    }
    if (!found) return null;
  }
  return path.reverse();
}

// ---- fog of war demo --------------------------------------------------------
function reveal(center: GridPos, radius = 7): void {
  if (!fogOn) return;
  for (let y = Math.max(0, center.y - radius); y <= Math.min(plan.height - 1, center.y + radius); y++) {
    for (let x = Math.max(0, center.x - radius); x <= Math.min(plan.width - 1, center.x + radius); x++) {
      if ((x - center.x) ** 2 + (y - center.y) ** 2 <= radius * radius) revealed[y * plan.width + x] = 1;
    }
  }
  const t0 = performance.now();
  renderer.setRevealed(revealed);
  lastRevealMs = performance.now() - t0;
  for (const [id, m] of monsters) renderer.setEntityState(id, { visible: revealed[m.cell.y * plan.width + m.cell.x] === 1 });
}
let lastRevealMs = 0;

function setFog(on: boolean): void {
  fogOn = on;
  revealed = new Uint8Array(plan.width * plan.height);
  if (on) reveal(heroCell);
  else {
    renderer.setRevealed(new Uint8Array(plan.width * plan.height).fill(1));
    for (const id of monsters.keys()) renderer.setEntityState(id, { visible: true });
  }
  refreshButtons();
}

/** `gallery=1`: a flat lit room with every prop type in a grid (8 per row, 2 cells apart, in PROP_TYPES order, starting at cell 3,3). */
function galleryPlan(t: ThemeId): FloorPlan {
  // `only=models`: just the model-backed types, each repeated 4 times so every variant shows (cells are picked by hash)
  // `only=lm` the landmarks (x3), `only=a,b,c` named types (x4); `cols=` and `gap=` set the grid (cells apart).
  const only = params.get('only');
  const rep = (k: string, n: number): string[] => Array.from({ length: n }, () => k);
  const types =
    only === 'models' ? Object.keys(MODEL_PROPS).flatMap((k) => rep(k, 4)) : only === 'lm' ? PROP_TYPES.filter((k) => k.startsWith('lm_')).flatMap((k) => rep(k, 3)) : only ? only.split(',').flatMap((k) => rep(k, 4)) : PROP_TYPES;
  const cols = Number(params.get('cols') ?? 8);
  const gap = Number(params.get('gap') ?? 2);
  if (params.get('variants') === '1' && only) {
    // `variants=1&only=a,b`: one band per type, one placement per procedural variant: a column each, the row nudged until the variant hash picks it
    const bands = only.split(',').map((type, bi) => {
      const n = Math.max(1, variantCount(type, quality));
      const base = 3 + bi * (gap + 4);
      const cells = Array.from({ length: n }, (_, v) => {
        const x = 3 + v * gap;
        let y = base;
        while (n > 1 && y < base + gap + 3 && Math.min(n - 1, Math.floor(hash2(x, y, 47) * n)) !== v) y++;
        return { x, y };
      });
      return { type, cells };
    });
    const w = Math.max(...bands.flatMap((r) => r.cells.map((c) => c.x))) + 4;
    const h = bands.length * (gap + 4) + 4;
    const d = new Draft(w, h);
    d.rect(1, 1, w - 2, h - 2);
    d.wallsAround();
    bands.forEach((r) => r.cells.forEach((c) => d.prop(r.type, c.x, c.y, Number(params.get('rot') ?? 0), false)));
    autoLights(d, t);
    return d.toPlan(t, { x: 2, y: 2 }, { x: w - 3, y: h - 3 }, 1);
  }
  const w = cols * gap + 4;
  const h = Math.ceil(types.length / cols) * gap + 4;
  const d = new Draft(w, h);
  d.rect(1, 1, w - 2, h - 2);
  d.wallsAround();
  types.forEach((type, i) => d.prop(type, 3 + (i % cols) * gap, 3 + Math.floor(i / cols) * gap, Number(params.get('rot') ?? 0), false));
  autoLights(d, t);
  return d.toPlan(t, { x: 2, y: 2 }, { x: w - 3, y: h - 3 }, 1);
}

/**
 * `bestiary=1`: every monster on a flat lit floor, 6 per row, 3 cells apart, in CR then id order; `from=` and `n=` pick a batch (default 24),
 * `wide=1` plus `dist=` frames it. Used for the model audit contact sheets (see docs/STATUS.md).
 */
const bestiary = params.get('bestiary') === '1';
const bestiaryCast = (): typeof MONSTERS =>
  params.has('ids') ? params.get('ids')!.split(',').flatMap((id) => MONSTERS.filter((m) => m.id === id)) : [...MONSTERS].sort((a, b) => a.cr - b.cr || a.id.localeCompare(b.id)).slice(Number(params.get('from') ?? 0), Number(params.get('from') ?? 0) + Number(params.get('n') ?? 24));
function bestiaryPlan(t: ThemeId): FloorPlan {
  const cols = 6;
  const w = cols * 3 + 4;
  const h = Math.ceil(bestiaryCast().length / cols) * 3 + 4;
  const d = new Draft(w, h);
  d.rect(1, 1, w - 2, h - 2);
  d.wallsAround();
  autoLights(d, t);
  return d.toPlan(t, { x: 2, y: 2 }, { x: w - 3, y: h - 3 }, 1);
}

// ---- scene setup -------------------------------------------------------------
async function setup(): Promise<void> {
  if (useGen) {
    const t0 = performance.now();
    let report = generateFloorReport({ seed, depth, theme });
    for (let k = 0; wantPiece && report.setPiece !== wantPiece && k < 200; k++) report = generateFloorReport({ seed: ++seed, depth, theme });
    wantPiece = null;
    plan = report.plan;
    // `enc=1`: roll the floor's encounters as the game does and dress rooms after their monsters.
    if (params.get('enc') === '1' || params.get('enc') === '2') {
      const placed = buildEncounters(plan, MONSTERS, new Rng(plan.seed).fork('encounters'));
      encPlaced = placed;
      const defs = new Map(MONSTERS.map((m) => [m.id, m]));
      dressEncounters(plan, placed.map((p) => ({ roomId: p.roomId, def: defs.get(p.creature.defId), pos: p.creature.pos })));
    }
    setPiece = report.fallback ? 'fallback layout' : (report.setPiece ?? '');
    genMs = performance.now() - t0;
  } else plan = bestiary ? bestiaryPlan(theme) : params.get('gallery') === '1' ? galleryPlan(theme) : makeFixture(theme);
  monsters.clear();
  (window as unknown as { __plan: FloorPlan }).__plan = plan;
  const t1 = performance.now();
  await renderer.loadFloor(plan);
  buildMs = performance.now() - t1;
  const reach = bfs(plan.entrance);
  const cells = [...reach.entries()].sort((a, b) => a[1] - b[1]);
  const pick = (minD: number, skip = 0): GridPos => {
    let n = 0;
    for (const [i, d] of cells) {
      if (d >= minD && !occupied(i % plan.width, (i / plan.width) | 0)) {
        if (n++ < skip) continue;
        return { x: i % plan.width, y: (i / plan.width) | 0 };
      }
    }
    return plan.entrance;
  };
  heroCell = { ...plan.entrance };
  renderer.spawnEntity('hero', { model: params.get('hero') ?? 'hero_knight' }, heroCell, { faction: 'player', size: 'medium' });
  // ?say=<text> puts a companion (the Sphinx) next to the hero with a speech bubble over it; &sayby=hero lets the hero speak instead.
  if (params.has('say')) {
    const near = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }, { x: 1, y: 1 }]
      .map((d) => ({ x: heroCell.x + d.x, y: heroCell.y + d.y }))
      .find((c) => walkable(c.x, c.y) && !occupied(c.x, c.y)) ?? { ...heroCell };
    renderer.spawnEntity('companion', { model: 'proc_sphinx', scale: 1.4 }, near, { faction: 'player', size: 'tiny' });
    const speaker = params.get('sayby') ?? 'companion';
    const text = params.get('say') || 'Trap ahead.';
    // Said again every 2 s so a shot can catch it (a new line replaces the old); the bubble itself lasts about 2.5 s.
    const speak = (): void => renderer.say(speaker, text);
    setTimeout(speak, 600);
    setInterval(speak, 2000);
  }
  // The floor's own cast (every monster only for the scripted demo, which names some directly).
  const noMon = params.get('nomon') === '1';
  const cast = noMon ? [] : bestiary ? bestiaryCast() : params.get('gallery') === '1' ? [] : params.get('demo') === '1' ? MONSTERS : MONSTERS.filter((m) => m.themes.includes(plan.theme));
  cast.forEach((m, i) => {
    const cell = bestiary ? { x: 4 + (i % 6) * 3, y: 4 + Math.floor(i / 6) * 3 } : pick(3 + i, 0);
    monsters.set(m.id, { hp: 20, max: 20, cell: { ...cell } });
    renderer.spawnEntity(m.id, m.visual, cell, { faction: 'enemy', size: m.size, defId: m.id });
  });
  if (params.get('enc') === '2') {
    const defs = new Map(MONSTERS.map((m) => [m.id, m]));
    for (const p of encPlaced) {
      const d = defs.get(p.creature.defId);
      if (d) renderer.spawnEntity(p.creature.id, d.visual, p.creature.pos, { faction: 'enemy', size: d.size, defId: d.id });
    }
    // `marks=1`: the dragon's lair effects as the fight shows them: strikes announced and a lingering zone, round the dragon's room.
    const lair = plan.lair;
    if (params.get('marks') === '1' && lair) {
      const room = plan.rooms[lair.bossRoom];
      const c = room?.center ?? plan.entrance;
      const el = ({ red: 'fire', blue: 'lightning', green: 'poison', black: 'acid', white: 'cold' } as const)[lair.colour];
      const put = (dx: number, dy: number, kind: 'strike' | 'zone', element: string, primed: boolean): void => {
        const cell = { x: c.x + dx, y: c.y + dy };
        renderer.setHazard?.(`m_${kind}_${dx}_${dy}`, cell, { kind: 'mark', markKind: kind, element: element as never, primed, label: kind });
      };
      put(-3, 2, 'strike', 'bludgeoning', true);
      put(4, -1, 'strike', 'bludgeoning', true);
      if (lair.colour === 'blue') for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) put(-5 + dx, -2 + dy, 'strike', 'lightning', true);
      if (lair.colour === 'green' || lair.colour === 'black' || lair.colour === 'white') for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) put(-5 + dx, -2 + dy, 'zone', el, false);
      if (lair.colour === 'green' || lair.colour === 'black' || lair.colour === 'white') for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) put(5 + dx, 3 + dy, 'zone', el, true);
      for (const h of plan.hazards ?? []) renderer.setHazard?.(h.id, h.pos, { kind: h.kind, label: h.label, ...(h.patch !== undefined ? { patch: h.patch } : {}), ...(h.element ? { element: h.element } : {}), primed: h.kind === 'vent' && h.id.endsWith('0') });
      heroCell = { x: c.x - 4, y: c.y + 4 };
      renderer.placeEntity('hero', heroCell);
    }
  }
  if (params.has('mid')) {
    const want = Number(params.get('mid'));
    const c = pick(want, 0);
    heroCell = { ...c };
    renderer.placeEntity('hero', c);
  }
  // ?rough=1: stand the hero in the room with the most difficult terrain and show a 6-step movement highlight (difficult cells cost 2).
  if (params.get('rough') === '1' && plan.difficult?.length) {
    const w = plan.width;
    const byRoom = new Map<number, number[]>();
    for (const i of plan.difficult) byRoom.set(plan.roomIds[i] as number, [...(byRoom.get(plan.roomIds[i] as number) ?? []), i]);
    const best = [...byRoom.values()].sort((a, b) => b.length - a.length)[0]!;
    const mx = best.reduce((a, i) => a + (i % w), 0) / best.length;
    const my = best.reduce((a, i) => a + ((i / w) | 0), 0) / best.length;
    const diff = new Set(plan.difficult);
    let bestCell = heroCell;
    let bestD = 1e9;
    for (const [i] of bfs(plan.entrance)) {
      if (diff.has(i) || occupied(i % w, (i / w) | 0) || plan.roomIds[i] !== plan.roomIds[best[0]!]) continue;
      const d = Math.hypot((i % w) - mx - 1.5, ((i / w) | 0) - my);
      if (d < bestD) { bestD = d; bestCell = { x: i % w, y: (i / w) | 0 }; }
    }
    heroCell = bestCell;
    renderer.placeEntity('hero', bestCell);
    const dist = new Map<number, number>([[bestCell.y * w + bestCell.x, 0]]);
    const q = [bestCell.y * w + bestCell.x];
    for (let qi = 0; qi < q.length; qi++) {
      const cur = q[qi]!;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = (cur % w) + dx, ny = ((cur / w) | 0) + dy;
        if ((!dx && !dy) || !walkable(nx, ny) || occupied(nx, ny)) continue;
        if (dx && dy && (!walkable((cur % w) + dx, (cur / w) | 0) || !walkable(cur % w, ((cur / w) | 0) + dy))) continue;
        const ni = ny * w + nx;
        const nd = dist.get(cur)! + (diff.has(ni) ? 2 : 1);
        if (nd > 6 || (dist.get(ni) ?? 99) <= nd) continue;
        dist.set(ni, nd);
        q.push(ni);
      }
    }
    const cells: CellHighlight[] = [];
    for (const [i, d] of dist) if (d > 0) cells.push({ pos: { x: i % w, y: (i / w) | 0 }, style: 'move' });
    renderer.setHighlights(cells);
    renderer.focusCamera(bestCell, { instant: true });
  }
  if (params.get('herolm') === '1') {
    // `herolm=1&at=landmark`: stand the hero two cells from the floor's landmark (a free cell, toward the camera).
    const lmc = plan.props.find((p) => p.type.startsWith('lm_'))?.pos;
    if (lmc) {
      let best: GridPos | null = null;
      let bestS = -Infinity;
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const c = { x: lmc.x + dx, y: lmc.y + dy };
          const d = Math.max(Math.abs(dx), Math.abs(dy));
          if (d < 2 || !walkable(c.x, c.y) || plan.props.some((p) => p.pos.x === c.x && p.pos.y === c.y)) continue;
          const score = -d * 2 + (dx + dy) * 0.3;
          if (score > bestS) {
            bestS = score;
            best = c;
          }
        }
      }
      if (best) {
        heroCell = best;
        renderer.placeEntity('hero', heroCell);
      }
    }
  }
  if (params.get('herodecal') === '1') {
    // `herodecal=1&at=decal&decalId=...`: stand the hero one cell beside that decal, for scale.
    const want = params.get('decalId');
    const d = (plan.decals ?? []).filter((x) => !want || x.id === want)[Number(params.get('decalN') ?? 0)];
    if (d) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]] as const) {
        const c = { x: Math.floor(d.x) + dx, y: Math.floor(d.y) + dy };
        if (walkable(c.x, c.y) && !plan.props.some((p) => p.pos.x === c.x && p.pos.y === c.y)) {
          heroCell = c;
          renderer.placeEntity('hero', heroCell);
          break;
        }
      }
    }
  }
  if (params.get('fight') === '1' && params.get('enc') === '2') {
    // `fight=1&enc=2`: the aftermath, as the game leaves it: every monster of the floor's rooms near the hero dies where it stands
    // (the death decal by creature type), and a Fireball lands in the middle of the first group.
    const defs = new Map(MONSTERS.map((m) => [m.id, m]));
    for (const p of encPlaced) {
      const d = defs.get(p.creature.defId);
      const id = deathDecalFor(d?.type);
      if (id) renderer.addDecal?.(id, p.creature.pos);
      renderer.setEntityState(p.creature.id, { dead: true });
    }
    const g0 = encPlaced[0]?.creature.pos;
    if (g0) {
      const cells: GridPos[] = [];
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (dx * dx + dy * dy <= 5) cells.push({ x: g0.x + dx, y: g0.y + dy });
      void renderer.playEffect({ kind: 'area', origin: g0, cells, element: 'fire' });
    }
  }
  if (params.get('herorug') === '1') {
    // `herorug=1&at=rug|bossrug|landmark`: stand the hero on the rug's near end, for scale.
    const lmc = plan.props.find((p) => p.type.startsWith('lm_'))?.pos;
    const bossId = plan.rooms.find((r) => r.role === 'boss')?.id;
    const rs = plan.rugs ?? [];
    const at = params.get('at');
    const rug = at === 'bossrug' ? rs.find((r) => plan.roomIds[Math.floor(r.y) * plan.width + Math.floor(r.x)] === bossId) : at === 'landmark' && lmc ? rs.find((r) => Math.abs(r.x - (lmc.x + 0.5)) <= r.ex / 2 && Math.abs(r.y - (lmc.y + 0.5)) <= r.ey / 2) : rs[Number(params.get('rugN') ?? 0)];
    if (rug) {
      const c = { x: Math.floor(rug.x + rug.ex / 2 - 0.5), y: Math.floor(rug.y + rug.ey / 2 - 0.5) };
      if (walkable(c.x, c.y) && !plan.props.some((p) => p.pos.x === c.x && p.pos.y === c.y)) {
        heroCell = c;
        renderer.placeEntity('hero', heroCell);
      }
    }
  }
  if (!noMon) plan.restSpots.forEach((c, i) => renderer.spawnEntity(`rest${i}`, { model: 'rest_site' }, c, { faction: 'ally', size: 'small' }));
  if (params.get('spent') === '1') plan.restSpots.forEach((_, i) => renderer.setEntityState(`rest${i}`, { dead: true }));
  const chestCell = params.get('gallery') === '1' || bestiary ? { x: 1, y: 1 } : pick(2, 3);
  chestCellG = { ...chestCell };
  if (!noMon) renderer.spawnEntity('chest', { model: params.get('chest') === 'boss' ? 'chest_boss' : 'chest' }, chestCell, { faction: 'ally', size: 'small' });
  if (params.get('chestopen') === '1') renderer.setEntityState('chest', { dead: true });
  if (params.get('chestappear') === '1') {
    renderer.setEntityState('chest', { visible: false });
    window.setTimeout(() => {
      renderer.setEntityState('chest', { visible: true });
      void renderer.playAnim('chest', 'cast');
      const fr = Number(params.get('freeze') ?? -1);
      if (fr >= 0) window.setTimeout(() => renderer.stop(), fr * 1000);
    }, 2500);
  }
  monsters.set('chest', { hp: 1, max: 1, cell: chestCell });
  revealed = new Uint8Array(plan.width * plan.height);
  setFog(fogOn);
  // `traps=1`: the floor's traps, shown as spotted (`at=trap&trapN=<n>` points the camera at one).
  trapSpots = [];
  if (params.get('traps') === '1') {
    trapSpots = placeTraps(plan, new Rng(seed).fork('traps'));
    trapSpots.forEach((t, i) => renderer.setTrap?.(`trap_${i}`, t.pos, { kind: t.kind, damageType: trapVariant(t.kind, theme).damageType, sprung: false }));
  }
  // `search=1`: glints over the plan's first caches (the second one trapped) and a fallen goblin's body (src/render/searchMarks.ts).
  if (params.get('search') === '1') {
    const cs = plan.caches ?? [];
    const first = cs[0];
    if (first) {
      const near = bfs(first.pos, 4);
      let spot = first.pos;
      for (const [i, d] of near) if (d === 2 && !occupied(i % plan.width, (i / plan.width) | 0)) { spot = { x: i % plan.width, y: (i / plan.width) | 0 }; break; }
      heroCell = spot;
      renderer.placeEntity('hero', spot);
      cs.slice(0, 3).forEach((c, i) => renderer.setSearchMark?.(`cache_${i}`, c.pos, { kind: 'cache', trapped: i === 1 }));
      // Two more glints beside the hero, so one frame shows a plain one and a trapped one.
      const beside = [...bfs(spot, 3)].filter(([i, d]) => d === 2 && !occupied(i % plan.width, (i / plan.width) | 0)).slice(0, 2);
      beside.forEach(([i], k) => renderer.setSearchMark?.(`demo_${k}`, { x: i % plan.width, y: (i / plan.width) | 0 }, { kind: 'cache', trapped: k === 1 }));
      let bodyCell = first.pos;
      for (const [i, d] of near) if (d === 3 && !occupied(i % plan.width, (i / plan.width) | 0)) { bodyCell = { x: i % plan.width, y: (i / plan.width) | 0 }; break; }
      renderer.spawnEntity('body', { model: 'goblin_warrior' }, bodyCell, { faction: 'enemy', size: 'medium' });
      renderer.setEntityState('body', { dead: true, searchable: true });
      renderer.setSearchMark?.('body_0', bodyCell, { kind: 'body', trapped: false, height: 0.4 });
      renderer.followEntity('hero');
    }
  }
  // `lock=1` (or `lock=open`): the floor's locked side room (src/gen/lock.ts): the shut door with the hero outside it (or the door gone, the
  // room's chests inside). Needs a generated floor with a lock: `gen=1&seed=1&depth=5`.
  const lockMode = params.get('lock');
  if (lockMode && plan.lock) {
    const lk = plan.lock;
    const w = plan.width;
    plan.spawns.filter((sp) => sp.role === 'chest' && sp.roomId === lk.room).forEach((sp, i) => renderer.spawnEntity(`lockchest${i}`, { model: 'chest' }, sp.pos, { faction: 'ally', size: 'small' }));
    if (lk.chest) renderer.spawnEntity('vault', { model: 'chest_boss' }, lk.chest, { faction: 'ally', size: 'small' });
    const g = lk.gate[0]!;
    let spot = plan.entrance;
    // Shut: two cells outside the door. Open: inside, two cells from the vault chest.
    const inside = lockMode === 'open';
    for (const [i, d] of bfs(inside && lk.chest ? lk.chest : g, 4)) if (d === 2 && (plan.roomIds[i] === lk.room) === inside && !occupied(i % w, (i / w) | 0)) { spot = { x: i % w, y: (i / w) | 0 }; break; }
    heroCell = spot;
    renderer.placeEntity('hero', spot);
    renderer.followEntity('hero');
    if (lockMode !== 'open') renderer.setGate?.(lk.gate);
  }
  if (params.get('sel') === '1') renderer.setEntityState('hero', { selected: true });
  if (params.get('demo') === '1') {
    renderer.setEntityState('goblin_warrior', { hpFraction: 0.45, targetable: true });
    renderer.setEntityState('ogre', { hpFraction: 0.8 });
    renderer.setEntityState('skeleton', { hpFraction: 0.2, targetable: true });
    renderer.setEntityState('shadow', { dead: true });
    renderer.setEntityState('wolf', { hpFraction: 0.5 });
    renderer.setEntityState('hero', { selected: true });
    void renderer.playAnim('wolf', 'attack');
    void renderer.playAnim('goblin_warrior', 'cast');
    const g = monsters.get('goblin_warrior')!.cell;
    renderer.floatText('goblin_warrior', '12', 'damage');
    renderer.floatText('skeleton', '24', 'crit');
    renderer.floatText('hero', '+7', 'heal');
    renderer.floatText('ogre', 'Miss', 'miss');
    renderer.floatText(g, 'Goblin spotted', 'info');
    const cells: CellHighlight[] = [];
    for (const [i, d] of bfs(heroCell, 4)) {
      if (d > 0) cells.push({ pos: { x: i % plan.width, y: (i / plan.width) | 0 }, style: d <= 4 ? 'move' : 'area' });
    }
    const m = monsters.get('skeleton')!.cell;
    cells.push({ pos: m, style: 'target' });
    for (const o of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) cells.push({ pos: { x: m.x + o[0], y: m.y + o[1] }, style: 'area' });
    for (const o of [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const) cells.push({ pos: { x: m.x + o[0], y: m.y + o[1] }, style: 'danger' });
    const walk = pathTo(heroCell, m);
    if (walk) for (let i = 0; i < Math.min(4, walk.length - 1); i++) cells.push({ pos: walk[i]!, style: 'path' });
    renderer.setHighlights(cells);
  }
  // ?waterhl=1: stand the hero on the shore of the biggest pool and show move, dash and threat highlights across the water.
  if (params.get('waterhl') === '1') {
    const w = plan.width;
    let best = -1;
    let bestN = 0;
    for (let i = 0; i < plan.kinds.length; i++) {
      if (plan.kinds[i] !== CellKind.Water) continue;
      let n = 0;
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (plan.kinds[(((i / w) | 0) + dy) * w + (i % w) + dx] === CellKind.Water) n++;
      if (n > bestN) { bestN = n; best = i; }
    }
    if (best >= 0) {
      const cx = best % w;
      const cy = (best / w) | 0;
      const cells: CellHighlight[] = [];
      for (let y = cy - 4; y <= cy + 4; y++) for (let x = cx - 4; x <= cx + 4; x++) {
        if (x < 0 || y < 0 || x >= w || y >= plan.height || plan.kinds[y * w + x] !== CellKind.Water) continue;
        const style = Math.hypot(x - cx, y - cy) > 3 ? 'dash' : Math.abs(x - (cx - 2)) <= 1 && Math.abs(y - (cy + 1)) <= 1 ? 'target' : 'move';
        cells.push({ pos: { x, y }, style });
      }
      heroCell = { x: cx - 4, y: cy };
      for (let k = 0; k < 8 && !walkable(heroCell.x, heroCell.y); k++) heroCell = { x: heroCell.x + 1, y: heroCell.y };
      renderer.placeEntity('hero', heroCell);
      renderer.setHighlights(cells);
      renderer.focusCamera({ x: cx, y: cy }, { instant: true });
    }
  }
  // `lairshot=<json>`: a lair action as the fight shows it (see src/balance/lairShot.test.ts, which writes the json from a real fight): the boss and
  // hero, the marks announced or left on the floor, and (`effect`) the landing effect a moment after load.
  const lairShot = params.get('lairshot');
  if (lairShot) {
    const d = JSON.parse(lairShot) as { boss: { id: string; cell: GridPos }; hero: GridPos; marks: { cell: GridPos; kind: 'strike' | 'zone'; element: string; primed: boolean; label: string }[]; effect?: { cells: GridPos[]; element: string; at: number } };
    const def = MONSTERS.find((m) => m.id === d.boss.id);
    if (def) renderer.spawnEntity('lair_boss', def.visual, d.boss.cell, { faction: 'enemy', size: def.size });
    heroCell = d.hero;
    renderer.placeEntity('hero', heroCell);
    d.marks.forEach((m, i) => renderer.setHazard?.(`ls_${i}`, m.cell, { kind: 'mark', markKind: m.kind, element: m.element as never, primed: m.primed, label: m.label }));
    if (d.effect) {
      const fx = d.effect;
      window.setTimeout(() => {
        if (fx.cells.length > 0) void renderer.hazardEffect?.(fx.cells.length === 1 ? 'collapse' : 'ventErupt', fx.cells, { element: fx.element });
      }, fx.at);
    }
    renderer.focusCamera({ x: Math.round((d.boss.cell.x + d.hero.x) / 2), y: Math.round((d.boss.cell.y + d.hero.y) / 2) }, { instant: true });
  }
  // `hazards=1`: the plan's floor hazards (green slime on the damp floors, vents, cracks, ice) drawn as the game shows them; the camera goes to the first slime cell.
  if (params.get('hazards') === '1') {
    for (const h of plan.hazards ?? []) renderer.setHazard?.(h.id, h.pos, { kind: h.kind, label: h.label, ...(h.patch !== undefined ? { patch: h.patch } : {}), ...(h.element ? { element: h.element } : {}), primed: h.kind === 'vent' && h.id.endsWith('0') });
    hazFocus = (plan.hazards ?? []).find((h) => h.kind === 'slime')?.pos;
  }
  if (params.get('hazard') === '1') {
    // Danger markers on every chasm / lava cell near the hero, plus a few water cells.
    const cells: CellHighlight[] = [];
    for (let y = heroCell.y - 6; y <= heroCell.y + 6; y++) {
      for (let x = heroCell.x - 6; x <= heroCell.x + 6; x++) {
        if (x < 0 || y < 0 || x >= plan.width || y >= plan.height) continue;
        const k = plan.kinds[y * plan.width + x];
        if (k === CellKind.Chasm && (x + y) % 2 === 0) cells.push({ pos: { x, y }, style: 'danger' });
        if (k === CellKind.Water) cells.push({ pos: { x, y }, style: 'move' });
      }
    }
    renderer.setHighlights(cells);
  }
  applyCamera();
  if (params.has('fx')) setupFx();
  refreshButtons();
}

// ---- effects gallery (?fx=1, or ?fx=<name>[&freeze=<seconds>] to auto-play one effect and stop the loop at that moment) ----
let fxTarget = '';
function fxCells(kind: 'cone' | 'burst' | 'line'): GridPos[] {
  const t = monsters.get(fxTarget)!.cell;
  const out: GridPos[] = [];
  const dx = Math.sign(t.x - heroCell.x) || 1;
  const dy = Math.sign(t.y - heroCell.y);
  if (kind === 'burst') {
    for (let y = t.y - 3; y <= t.y + 3; y++) for (let x = t.x - 3; x <= t.x + 3; x++) if ((x - t.x) ** 2 + (y - t.y) ** 2 <= 10 && walkable(x, y)) out.push({ x, y });
  } else if (kind === 'cone') {
    for (let y = heroCell.y - 6; y <= heroCell.y + 6; y++) {
      for (let x = heroCell.x - 6; x <= heroCell.x + 6; x++) {
        if (!walkable(x, y)) continue;
        if (dy === 0) {
          const rx = (x - heroCell.x) * dx;
          if (rx >= 1 && rx <= 6 && Math.abs(y - heroCell.y) <= rx / 2 + 0.5) out.push({ x, y });
        } else {
          const ry = (y - heroCell.y) * dy;
          if (ry >= 1 && ry <= 6 && Math.abs(x - heroCell.x) <= ry / 2 + 0.5) out.push({ x, y });
        }
      }
    }
  } else {
    const n = Math.max(Math.abs(t.x - heroCell.x), Math.abs(t.y - heroCell.y));
    for (let i = 1; i <= n; i++) out.push({ x: Math.round(heroCell.x + ((t.x - heroCell.x) * i) / n), y: Math.round(heroCell.y + ((t.y - heroCell.y) * i) / n) });
  }
  return out;
}
type Elem = EffectElement;
const fxTable = (): Record<string, () => Promise<unknown>> => {
  const T = fxTarget;
  const pr = (shape: ProjectileShape, element: Elem, hit = true, count = 1, extra: { crit?: boolean; glance?: boolean; kills?: boolean; trail?: Elem; plus?: number; marked?: boolean } = {}) => () => renderer.playEffect({ kind: 'projectile', from: 'hero', to: T, shape, element, hit, count, ...extra });
  const area = (el: Elem, kind: 'cone' | 'burst' | 'line', origin: 'hero' | 'target') => () => renderer.playEffect({ kind: 'area', origin: origin === 'hero' ? heroCell : monsters.get(T)!.cell, cells: fxCells(kind), element: el });
  const aura = (style: 'heal' | 'shield' | 'bless' | 'buff' | 'debuff' | 'teleport') => () => renderer.playEffect({ kind: 'aura', on: 'hero', style });
  const imp = (strength: number) => () => renderer.playEffect({ kind: 'impact', on: T, from: 'hero', strength, element: 'physical' });
  const anim = (id: string, a: 'shoot' | 'block' | 'dodge' | 'attack' | 'cast') => () => renderer.playAnim(id, a, { facing: id === 'hero' ? monsters.get(T)!.cell : heroCell });
  return {
    'projectile-arrow': pr('arrow', 'physical'),
    'miss-arrow': pr('arrow', 'physical', false),
    'projectile-bolt': pr('bolt', 'physical'),
    'projectile-javelin': pr('javelin', 'physical'),
    'projectile-rock': pr('rock', 'physical'),
    'projectile-dagger': pr('dagger', 'physical'),
    'projectile-axe': pr('axe', 'physical'),
    'projectile-dart': pr('dart', 'physical'),
    'miss-axe': pr('axe', 'physical', false),
    'miss-bolt': pr('bolt', 'physical', false),
    'glance-arrow': pr('arrow', 'physical', false, 1, { glance: true }),
    'crit-arrow': pr('arrow', 'physical', true, 1, { crit: true }),
    'kill-arrow': pr('arrow', 'physical', true, 1, { kills: true }),
    'volley-arrow': pr('arrow', 'physical', true, 3),
    'volley-miss': pr('arrow', 'physical', false, 3),
    'orb-fire': pr('orb', 'fire'),
    'orb-cold': pr('orb', 'cold'),
    'orb-necrotic': pr('orb', 'necrotic'),
    'volley-force': pr('dart', 'force', true, 3),
    // Variety: other shapes by weapon and attack name (src/core/projectileShape.ts).
    'shot-longbow': pr('arrow', 'physical'),
    'shot-shortbow': pr('arrowS', 'physical'),
    'shot-goblin': pr('arrowG', 'physical'),
    'shot-pistol': pr('shot', 'physical'),
    'shot-pistol-miss': pr('shot', 'physical', false),
    'shot-sling': pr('rock', 'physical'),
    'shot-glob': pr('glob', 'physical'),
    'shot-glob-miss': pr('glob', 'physical', false),
    'shot-spit': pr('spit', 'acid'),
    'shot-spit-miss': pr('spit', 'acid', false),
    'shot-shard': pr('shard', 'physical'),
    'shot-feather': pr('feather', 'physical'),
    'shot-spikes': pr('spike', 'physical', true, 5),
    'shot-spikes-miss': pr('spike', 'physical', false, 4),
    'shot-boulder': pr('boulder', 'physical'),
    'shot-boulder-miss': pr('boulder', 'physical', false),
    'shot-flame': pr('flame', 'fire'),
    // Magic and runes: element trails, +N glow, Hunter's Mark glint, Magic Missile darts.
    'rune-fire': pr('arrow', 'physical', true, 1, { trail: 'fire', plus: 1 }),
    'rune-cold': pr('arrow', 'physical', true, 1, { trail: 'cold', plus: 1 }),
    'rune-lightning': pr('bolt', 'physical', true, 1, { trail: 'lightning', plus: 1 }),
    'rune-force': pr('arrow', 'physical', true, 1, { trail: 'force', plus: 2 }),
    'rune-poison': pr('arrow', 'physical', true, 1, { trail: 'poison', plus: 1 }),
    'rune-radiant': pr('arrow', 'physical', true, 1, { trail: 'radiant', plus: 2 }),
    'plus-1': pr('arrow', 'physical', true, 1, { plus: 1 }),
    'plus-3': pr('arrow', 'physical', true, 1, { plus: 3 }),
    'mark-arrow': pr('arrow', 'physical', true, 1, { marked: true }),
    'magic-missile': pr('dart', 'force', true, 3),
    'beam-cold': () => renderer.playEffect({ kind: 'beam', from: 'hero', to: T, element: 'cold' }),
    'beam-lightning': () => renderer.playEffect({ kind: 'beam', from: 'hero', to: T, element: 'lightning' }),
    'beam-radiant': () => renderer.playEffect({ kind: 'beam', from: 'hero', to: T, element: 'radiant' }),
    smite: () => renderer.playEffect({ kind: 'smite', from: 'hero', on: T }),
    'smite-crit': () => renderer.playEffect({ kind: 'smite', from: 'hero', on: T, big: true }),
    tether: () => renderer.playEffect({ kind: 'tether', from: 'hero', to: T }),
    // Hunter's Mark: the rune goes up over the target (and stays) with the tether from the hunter.
    'mark-on': () => {
      renderer.setEntityState(T, { marked: true });
      return renderer.playEffect({ kind: 'tether', from: 'hero', to: T });
    },
    'cone-fire': area('fire', 'cone', 'hero'),
    'cone-cold': area('cold', 'cone', 'hero'),
    'line-lightning': area('lightning', 'line', 'hero'),
    'burst-fire': area('fire', 'burst', 'target'),
    'burst-cold': area('cold', 'burst', 'target'),
    'burst-acid': area('acid', 'burst', 'target'),
    'burst-radiant': area('radiant', 'burst', 'target'),
    'burst-necrotic': area('necrotic', 'burst', 'target'),
    'burst-thunder': area('thunder', 'burst', 'target'),
    'burst-force': area('force', 'burst', 'target'),
    'aura-heal': aura('heal'),
    'aura-shield': aura('shield'),
    'aura-bless': aura('bless'),
    'aura-buff': aura('buff'),
    'aura-debuff': aura('debuff'),
    'aura-teleport': aura('teleport'),
    // Runed weapon and armor spells (src/render/spellFx.ts): `spell-<id>` plays one on the target, `armor-<id>` on the hero.
    ...spellTable(),
    'mark-held': () => Promise.resolve(renderer.setEntityState(T, { statuses: ['held'] })),
    'mark-confused': () => Promise.resolve(renderer.setEntityState(T, { statuses: ['confused'] })),
    'mark-blinded': () => Promise.resolve(renderer.setEntityState(T, { statuses: ['blinded'] })),
    'mark-guardians': () => Promise.resolve(renderer.setEntityState('hero', { statuses: ['guardians'] })),
    'mark-none': () => Promise.resolve(renderer.setEntityState(T, { statuses: [] })),
    'impact-0.3': imp(0.3),
    'impact-0.7': imp(0.7),
    'impact-1': imp(1),
    'anim-shoot': anim('hero', 'shoot'),
    'anim-block': anim('hero', 'block'),
    'anim-dodge': anim('hero', 'dodge'),
    'anim-attack': anim('hero', 'attack'),
    'anim-cast': anim('hero', 'cast'),
    'mon-shoot': anim(T, 'shoot'),
    'mon-block': anim(T, 'block'),
    'mon-dodge': anim(T, 'dodge'),
    'mon-attack': anim(T, 'attack'),
  };
};
/** One gallery entry per spell in the spell-effect table; area spells get a burst of cells, chains get hops. */
function spellTable(): Record<string, () => Promise<unknown>> {
  const T = fxTarget;
  const out: Record<string, () => Promise<unknown>> = {};
  const hopCells = (): GridPos[] => {
    const t = monsters.get(T)!.cell;
    const found: GridPos[] = [];
    for (let r = 2; r <= 4 && found.length < 3; r++) {
      for (let dy = -r; dy <= r && found.length < 3; dy++) {
        for (let dx = -r; dx <= r && found.length < 3; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || (dx + dy) % 2 !== 0) continue;
          const c = { x: t.x + dx, y: t.y + dy };
          const prev = found[found.length - 1] ?? t;
          if (walkable(c.x, c.y) && Math.max(Math.abs(c.x - prev.x), Math.abs(c.y - prev.y)) >= 2) found.push(c);
        }
      }
    }
    return found;
  };
  const ARMOR = new Set(['blade_ward', 'shield_of_faith', 'protection', 'armor_of_agathys', 'armor_of_agathys_3', 'blur', 'mirror_image', 'aid', 'protection_from_energy', 'greater_invisibility', 'death_ward']);
  for (const id of Object.keys(SPELL_FX)) {
    const spec = SPELL_FX[id]!;
    if (ARMOR.has(id) || id === 'freedom_of_movement') {
      out[`armor-${id}`] = () => {
        if (spec.mark) renderer.setEntityState('hero', { statuses: [spec.mark] });
        return renderer.playEffect({ kind: 'spell', id, from: 'hero', on: 'hero' });
      };
      continue;
    }
    const area = ['fireball', 'ice_storm', 'flame_strike', 'entangle', 'web', 'binding_glyph', 'faerie_fire', 'sleep', 'hypnotic_pattern'].includes(id);
    const bind = bindOf(id);
    out[`spell-${id}`] = () => {
      const t = monsters.get(T)!.cell;
      const cells = area ? fxCells('burst') : id === 'lightning_bolt' ? fxCells('line').concat([{ x: t.x + Math.sign(t.x - heroCell.x) * 2, y: t.y }]) : undefined;
      if (bind && cells) {
        renderer.setSpellGround?.('preview', { kind: bind, centre: t, cells });
        renderer.setEntityState(T, { statuses: [BIND_STATUS[bind]] });
      }
      return renderer.playEffect({ kind: 'spell', id, from: 'hero', on: T, ...(cells ? { cells } : {}), ...(id === 'chain_lightning' ? { hops: hopCells() } : {}) });
    };
  }
  return out;
}
function setupFx(): void {
  const ids = [...monsters.keys()].filter((k) => k !== 'chest');
  // The target stands 5 cells from the hero in a straight line if possible.
  const gap = Number(params.get('gap') ?? 5);
  const cands: GridPos[] = [{ x: gap, y: 0 }, { x: -gap, y: 0 }, { x: 0, y: gap }, { x: 0, y: -gap }, { x: gap - 1, y: 3 }, { x: gap - 1, y: -3 }, { x: 3, y: gap - 1 }].map((o) => ({ x: heroCell.x + o.x, y: heroCell.y + o.y }));
  const spot = cands.find((c) => walkable(c.x, c.y) && !occupied(c.x, c.y)) ?? { x: heroCell.x + 1, y: heroCell.y };
  fxTarget = params.get('target') && monsters.has(params.get('target')!) ? params.get('target')! : ids[0] ?? 'chest';
  for (const id of ids) if (id !== fxTarget) renderer.setEntityState(id, { visible: false });
  monsters.get(fxTarget)!.cell = { ...spot };
  renderer.placeEntity(fxTarget, spot);
  const tbl = fxTable();
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:fixed;left:6px;bottom:6px;right:6px;display:flex;flex-wrap:wrap;gap:3px';
  for (const name of Object.keys(tbl)) {
    const b = document.createElement('button');
    b.textContent = name;
    b.style.cssText = 'font:11px system-ui;padding:2px 5px';
    b.addEventListener('click', () => void tbl[name]!());
    wrap.appendChild(b);
  }
  for (const sp of ['normal', 'fast', 'skip'] as const) {
    const b = document.createElement('button');
    b.textContent = `speed ${sp}`;
    b.style.cssText = 'font:11px system-ui;padding:2px 5px;background:#335';
    b.addEventListener('click', () => renderer.setAnimationSpeed(sp));
    wrap.appendChild(b);
  }
  if (params.get('shot') !== '1') document.body.appendChild(wrap);
  const auto = params.get('fx')!;
  if (auto !== '1' && tbl[auto]) {
    const freeze = params.has('freeze') ? Number(params.get('freeze')) : -1;
    if (params.has('speed')) renderer.setAnimationSpeed(params.get('speed') as 'normal' | 'fast' | 'skip');
    const atSec = params.has('at') && !Number.isNaN(Number(params.get('at'))) ? Number(params.get('at')) : -1;
    window.setTimeout(() => {
      if (atSec >= 0) {
        // Deterministic frame: start the effect, hold the effect clock, then step it to `at` seconds.
        (renderer as unknown as { debugEffects(p: boolean, a?: number): void }).debugEffects(true);
        void tbl[auto]!();
        (renderer as unknown as { debugEffects(p: boolean, a?: number): void }).debugEffects(true, atSec);
        return;
      }
      void tbl[auto]!();
      if (freeze >= 0) window.setTimeout(() => { renderer.stop(); (window as unknown as { __frozen: boolean }).__frozen = true; }, freeze * 1000);
    }, 2500);
  }
  // Frame the hero and the target together.
  renderer.focusCamera({ x: Math.round((heroCell.x + spot.x) / 2), y: Math.round((heroCell.y + spot.y) / 2) }, { instant: true });
  renderer.followEntity(null);
}

function applyCamera(): void {
  renderer.setOverview(false);
  applyOrbit();
  renderer.setOverview(overview);
}

function setOverview(on: boolean): void {
  overview = on;
  renderer.setOverview(on);
  refreshButtons();
}

function applyOrbit(): void {
  const cam = params.get('cam') ?? 'a';
  const at = params.get('at');
  const bossRoom = plan.rooms.find((r) => r.role === 'boss');
  // `at=landmark`: the floor's landmark prop (a `lm_*` type); `at=dense`: the room holding most props.
  let propRoom: GridPos | undefined;
  if (at === 'landmark') propRoom = plan.props.find((p) => p.type.startsWith('lm_'))?.pos;
  if (at === 'dense' || (at === 'landmark' && !propRoom)) {
    const per = new Map<number, number>();
    for (const p of plan.props) {
      const r = plan.roomIds[p.pos.y * plan.width + p.pos.x] as number;
      if (r >= 0 && p.type !== 'torch') per.set(r, (per.get(r) ?? 0) + 1);
    }
    const best = [...per.entries()].sort((a, b) => b[1] - a[1])[0];
    propRoom = best ? plan.rooms[best[0]]?.center : undefined;
  }
  // `at=rug`: the first floor rug; `at=bossrug`: the boss hall's rug (`rugN=<index>` picks another one).
  const rugs = plan.rugs ?? [];
  const bossRug = rugs.find((r) => plan.roomIds[Math.floor(r.y) * plan.width + Math.floor(r.x)] === bossRoom?.id);
  const rugAt = at === 'bossrug' ? bossRug : at === 'rug' ? rugs[Number(params.get('rugN') ?? 0)] : undefined;
  if (rugAt) propRoom = { x: Math.floor(rugAt.x), y: Math.floor(rugAt.y) };
  // `at=hanging`: the first wall hanging (`hangN=<index>` picks another one).
  if (at === 'hanging') {
    const h = (plan.hangings ?? [])[Number(params.get('hangN') ?? 0)];
    // The camera targets a spot 2 cells in front of the wall (a target right beside a wall lowers it, which hides its hangings).
    if (h) propRoom = { x: h.x + (h.side === 'w' ? 2 : h.side === 'e' ? -2 : 0), y: h.y + (h.side === 'n' ? 2 : h.side === 's' ? -2 : 0) };
  }
  // `at=decal`: the first floor decal (`decalId=moss_patch` picks a sort, `decalN=<index>` the nth of it).
  if (at === 'decal') {
    const want = params.get('decalId');
    const ds = (plan.decals ?? []).filter((d) => !want || d.id === want);
    const d = ds[Number(params.get('decalN') ?? 0)];
    if (d) propRoom = { x: Math.floor(d.x), y: Math.floor(d.y) };
  }
  const atCell: GridPos | undefined = propRoom ?? (at === 'rest0' ? plan.restSpots[0] : at === 'rest1' ? plan.restSpots[1] : at === 'trap' ? trapSpots[Number(params.get('trapN') ?? 0)]?.pos : at === 'exit' ? plan.exit : at === 'entrance' ? plan.entrance : at === 'chest' ? chestCellG : at === 'boss' ? bossRoom?.center : undefined);
  const fx = params.get('focus') ?? (atCell ? `${atCell.x},${atCell.y}` : hazFocus ? `${hazFocus.x},${hazFocus.y}` : null);
  const hero = plan.entrance;
  const presets: Record<string, { yaw: number; pitch: number; dist: number }> = {
    a: { yaw: 0.55, pitch: 0.96, dist: 22 },
    b: { yaw: 0, pitch: 1.35, dist: 38 },
    c: { yaw: -0.5, pitch: 0.7, dist: 12 },
    d: { yaw: 2.4, pitch: 0.8, dist: 26 },
    e: { yaw: 0.2, pitch: 1.0, dist: 32 },
  };
  const p = presets[cam] ?? presets.a!;
  renderer.setView({
    yaw: params.has('yaw') ? Number(params.get('yaw')) : p.yaw,
    pitch: params.has('pitch') ? Number(params.get('pitch')) : p.pitch,
    dist: params.has('dist') ? Number(params.get('dist')) : p.dist,
  });
  if (fx) {
    const [x, y] = fx.split(',').map(Number);
    renderer.focusCamera({ x: x ?? hero.x, y: y ?? hero.y }, { instant: true });
  } else if (params.get('wide') === '1') {
    renderer.focusCamera({ x: plan.width >> 1, y: plan.height >> 1 }, { instant: true });
  } else if (follow) renderer.followEntity('hero');
  else renderer.focusCamera(hero, { instant: true });
}

// ---- interaction ---------------------------------------------------------------
async function walkTo(cell: GridPos): Promise<void> {
  if (busy) return;
  const path = pathTo(heroCell, cell);
  if (!path || path.length === 0) return;
  busy = true;
  renderer.setHighlights([]);
  // Reveal progressively while walking.
  const steps = path.length;
  const promise = renderer.moveEntity('hero', path);
  let i = 0;
  const timer = window.setInterval(() => {
    const c = path[Math.min(i++, steps - 1)]!;
    reveal(c);
  }, 160);
  await promise;
  window.clearInterval(timer);
  heroCell = { ...cell };
  reveal(heroCell);
  busy = false;
}

async function attack(id: string): Promise<void> {
  const m = monsters.get(id);
  if (!m || busy) return;
  busy = true;
  renderer.setHighlights([]);
  if (id === 'chest') {
    await renderer.playAnim('chest', 'attack');
    renderer.floatText('chest', '+25 gp', 'info');
    busy = false;
    return;
  }
  // approach if far
  const dx = Math.abs(m.cell.x - heroCell.x);
  const dy = Math.abs(m.cell.y - heroCell.y);
  if (Math.max(dx, dy) > 1 + (id === 'ogre' || id === 'bugbear_warrior' ? 1 : 0)) {
    const path = pathTo(heroCell, m.cell);
    if (path && path.length > 1) {
      const approach = path.slice(0, path.length - 1);
      await renderer.moveEntity('hero', approach);
      heroCell = { ...approach[approach.length - 1]! };
      reveal(heroCell);
    }
  }
  await renderer.playAnim('hero', 'attack', { facing: m.cell });
  const roll = Math.random();
  if (roll < 0.2) renderer.floatText(id, 'Miss', 'miss');
  else {
    const crit = roll > 0.9;
    const dmg = crit ? 18 : 4 + Math.floor(Math.random() * 6);
    m.hp = Math.max(0, m.hp - dmg);
    renderer.floatText(id, String(dmg), crit ? 'crit' : 'damage');
    renderer.setEntityState(id, { hpFraction: m.hp / m.max });
    if (m.hp <= 0) {
      await renderer.playAnim(id, 'death');
      renderer.setEntityState(id, { dead: true });
    } else {
      await renderer.playAnim(id, 'hit');
      if (m.hp < m.max) {
        // monster hits back
        await renderer.playAnim(id, 'attack', { facing: heroCell });
        renderer.floatText('hero', '3', 'damage');
        await renderer.playAnim('hero', 'hit');
      }
    }
  }
  busy = false;
}

renderer.onPick((p) => {
  if (p.entityId?.startsWith('rest')) {
    const id = p.entityId;
    void renderer.playAnim(id, 'cast').then(() => renderer.setEntityState(id, { dead: true }));
    return;
  }
  (window as unknown as { __lastPick: unknown }).__lastPick = p;
  (window as unknown as { __picks: number }).__picks = ((window as unknown as { __picks?: number }).__picks ?? 0) + 1;
  if (p.entityId && p.entityId !== 'hero') void attack(p.entityId);
  else if (p.cell) void walkTo(p.cell);
});

renderer.onHover((p) => {
  (window as unknown as { __lastHover: unknown }).__lastHover = p;
  if (busy) return;
  const cells: CellHighlight[] = [];
  if (p.entityId && p.entityId !== 'hero' && monsters.has(p.entityId)) {
    const m = monsters.get(p.entityId)!;
    cells.push({ pos: m.cell, style: 'target' });
    for (const o of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) cells.push({ pos: { x: m.cell.x + o[0], y: m.cell.y + o[1] }, style: 'danger' });
  } else {
    const reach = bfs(heroCell, 8);
    for (const [i, d] of reach) if (d > 0) cells.push({ pos: { x: i % plan.width, y: (i / plan.width) | 0 }, style: 'move' });
    if (p.cell) {
      const path = pathTo(heroCell, p.cell);
      if (path) for (let i = 0; i < path.length - 1; i++) cells.push({ pos: path[i]!, style: 'path' });
      if (path && path.length) cells.push({ pos: path[path.length - 1]!, style: 'area' });
    }
  }
  renderer.setHighlights(cells);
});

// ---- UI --------------------------------------------------------------------------
const buttons: { el: HTMLButtonElement; isOn: () => boolean }[] = [];
function addButton(label: string, onClick: () => void, isOn: () => boolean = () => false): void {
  const el = document.createElement('button');
  el.textContent = label;
  el.addEventListener('click', onClick);
  barEl.appendChild(el);
  buttons.push({ el, isOn });
}
function refreshButtons(): void {
  for (const b of buttons) b.el.classList.toggle('on', b.isOn());
}
const changeTheme = (t: ThemeId): void => {
  theme = t;
  depth = THEME_DEPTH[t];
  void setup();
};
const changeQuality = (q: QualityLevel): void => {
  quality = q;
  renderer.setQuality(q);
  refreshButtons();
};
THEMES.forEach((t, i) => addButton(`${i < 10 ? `${(i + 1) % 10} ` : ''}${t}`, () => changeTheme(t), () => theme === t));
QUALITIES.forEach((q, i) => addButton(`${'ZXC'[i]} ${q}`, () => changeQuality(q), () => quality === q));
addButton('F fog', () => setFog(!fogOn), () => fogOn);
addButton('P follow', () => {
  follow = !follow;
  renderer.followEntity(follow ? 'hero' : null);
  refreshButtons();
}, () => follow);
addButton('O overview', () => setOverview(!overview), () => overview);
addButton('R reset', () => applyCamera());

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  const ti = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].indexOf(k);
  if (ti >= 0) changeTheme(THEMES[ti]!);
  const qi = ['z', 'x', 'c'].indexOf(k);
  if (qi >= 0) changeQuality(QUALITIES[qi]!);
  if (k === 'f') setFog(!fogOn);
  if (k === 'p') {
    follow = !follow;
    renderer.followEntity(follow ? 'hero' : null);
    refreshButtons();
  }
  if (k === 'o') setOverview(!overview);
  if (k === 'r') applyCamera();
  if (k === 'g') { useGen = !useGen; void setup(); }
  if (k === ']') { seed++; void setup(); }
  if (k === '[') { seed = Math.max(0, seed - 1); void setup(); }
  if (k === '.') { depth++; theme = themeAt(depth); void setup(); }
  if (k === ',') { depth = Math.max(1, depth - 1); theme = themeAt(depth); void setup(); }
});

setInterval(() => {
  const s = renderer.stats();
  statsEl.textContent =
    `${theme} / ${renderer.quality}\n` +
    `fps ${s.fps.toFixed(0)}  calls ${s.drawCalls}  tris ${s.triangles}\n` +
    `${useGen ? `gen seed ${seed} depth ${depth} (${plan.width}x${plan.height}) gen ${genMs.toFixed(0)}ms` : 'fixture'} build ${buildMs.toFixed(0)}ms
` +
    (useGen && setPiece ? `set piece: ${setPiece}\n` : '') +
    `geo ${s.geometries}  tex ${s.textures}  fog-update ${lastRevealMs.toFixed(1)}ms\n` +
    `click: walk / attack. drag: pan, right-drag: rotate,\nwheel: zoom. WASD pan, Q/E rotate, +/- zoom.\n` +
    `1-9, 0 theme (hell, lair, forest, marsh, peaks: buttons only), Z/X/C quality, F fog, P follow, O overview, R reset
G gen/fixture, [ ] seed, , . depth`;
}, 500);

void setup();
