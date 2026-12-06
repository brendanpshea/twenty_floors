/**
 * The Strongbox Lock board: a box with dark wooden planks, a tray of treasure pieces, a ghost that shows whether a piece fits where it
 * is aimed, and four ways to move: drag a piece onto the box, tap a piece and then tap a spot, the keyboard, and the Turn / Flip /
 * Remove / Undo buttons. All rules are in src/puzzles/strongbox.ts; this file only draws the state and sends moves.
 */
import { boxGrid, canPlace, trayOf, turned } from '../../puzzles';
import type { StrongboxInstance, StrongboxMove, StrongboxPlacement, StrongboxState } from '../../puzzles/types';
import type { Board, BoardHost } from './boards';
import { edgeClasses, keyCell, lookOf, paintCell, pieceLabel, shapeEl } from './strongboxArt';
import { btn, h, reducedMotion } from './util';
import { inputText } from '../../input/device';

interface Turn {
  rot: 0 | 1 | 2 | 3;
  flip: boolean;
}
type Cell2 = readonly [number, number];

const DRAG_START = 7;

export function createStrongboxBoard(inst: StrongboxInstance, host: BoardHost): Board {
  const { w, h: rowsN, pieces, flips } = inst.data;
  const el = h('div', 'tf-pz-board tf-pz-board--sb');
  const wrap = h('div', 'tf-sb-wrap');
  el.style.setProperty('--sb-cols', String(w));
  el.appendChild(wrap);

  // ----- the box -----
  const frame = h('div', 'tf-sb-box');
  const grid = h('div', 'tf-sb-grid');
  grid.tabIndex = 0;
  grid.setAttribute('role', 'group');
  grid.dataset.spot = 'box';
  grid.setAttribute('aria-label', 'Strongbox. Arrow keys aim the piece, R turns it, F flips it, Enter places it, Backspace takes a piece out.');
  grid.style.gridTemplateColumns = `repeat(${w}, var(--pz-cell))`;
  grid.style.gridTemplateRows = `repeat(${rowsN}, var(--pz-cell))`;
  const cellEls: HTMLElement[] = [];
  for (let i = 0; i < w * rowsN; i++) {
    const c = h('div', 'tf-sb-cell');
    c.dataset.spot = `cell:${i}`;
    c.dataset.i = String(i);
    c.style.gridArea = `${Math.floor(i / w) + 1} / ${(i % w) + 1}`;
    cellEls.push(c);
    grid.appendChild(c);
  }
  const ghostEls: HTMLElement[] = [];
  for (let k = 0; k < 5; k++) {
    const g = h('div', 'tf-sb-ghost');
    g.hidden = true;
    g.setAttribute('aria-hidden', 'true');
    ghostEls.push(g);
    grid.appendChild(g);
  }
  frame.appendChild(grid);

  // ----- the tray -----
  const tray = h('div', 'tf-sb-tray');
  tray.setAttribute('role', 'group');
  tray.setAttribute('aria-label', 'Pieces still to place');
  const slots = new Map<number, HTMLButtonElement>();
  const trayIdx = pieces.map((p, i) => (p.fixed ? -1 : i)).filter((i) => i >= 0);
  for (const i of trayIdx) {
    const b = h('button', 'tf-sb-slot');
    b.type = 'button';
    b.dataset.spot = `piece:${i}`;
    b.dataset.piece = String(i);
    b.tabIndex = 0;
    slots.set(i, b);
    tray.appendChild(b);
  }
  const count = h('div', 'tf-sb-count');
  wrap.append(frame, tray);

  // ----- the controls -----
  const tools = h('div', 'tf-pz-tools-sb');
  const row = h('div', 'tf-sb-toolrow');
  const turnBtn = btn('tf-sb-tool', 'Turn', () => rotate(1), inputText('Turn the piece a quarter (R)'));
  turnBtn.dataset.spot = 'act:rotate';
  const flipBtn = btn('tf-sb-tool', 'Flip', () => flip(), inputText('Flip the piece over (F)'));
  flipBtn.dataset.spot = 'act:flip';
  flipBtn.hidden = !flips;
  const removeBtn = btn('tf-sb-tool', 'Remove', () => removePicked(), 'Take the chosen piece out of the box (Backspace)');
  removeBtn.dataset.spot = 'act:remove';
  const undoBtn = btn('tf-sb-tool', 'Undo', () => host.dispatch({ type: 'undo' }), 'Take the last change back (U)');
  undoBtn.dataset.spot = 'act:undo';
  row.append(turnBtn, ...(flips ? [flipBtn] : []), removeBtn, undoBtn);
  const status = h('p', 'tf-sb-status');
  status.setAttribute('role', 'status');
  const tip = h('p', 'tf-pz-pc-tip tf-sb-tip');
  tip.textContent = inputText(
    flips
      ? 'Drag a piece into the box, or tap it and then tap a spot. Tap a piece again, or right-click it, to turn it; Flip turns it over.'
      : 'Drag a piece into the box, or tap it and then tap a spot. Tap a piece again, or right-click it, to turn it.',
  );
  tools.append(count, row, status, tip);

  // ----- view state -----
  const view: Turn[] = pieces.map(() => ({ rot: 0, flip: false }));
  let last: StrongboxState | null = null;
  let picked: number | null = null;
  /** The box cell the chosen piece's middle cell is aimed at. */
  let aim: { r: number; c: number } | null = null;
  let cellPx = 40;
  let trayPx = 20;
  /** The last input was the keyboard: aim exactly, no snapping to a nearby fit. */
  let precise = false;
  let hintTimer = 0;
  let hintCells: number[] = [];
  let hintSlot = -1;

  const state = (): StrongboxState | null => {
    const s = host.state();
    return s.kind === 'strongbox' ? s : null;
  };
  const turnOf = (i: number): Turn => view[i] as Turn;
  const orientedOf = (i: number): [number, number][] => turned(pieces[i]!.cells, turnOf(i).rot, turnOf(i).flip);
  const handleOf = (i: number): Cell2 => {
    const cs = orientedOf(i);
    return cs[keyCell(cs)] as Cell2;
  };
  const placedAt = (i: number): StrongboxPlacement | null => last?.placed[i] ?? null;
  const placementAt = (i: number, r: number, c: number): StrongboxPlacement => ({ piece: i, r, c, rot: turnOf(i).rot, flip: turnOf(i).flip });
  const fits = (p: StrongboxPlacement): boolean => !!last && canPlace(last, p);
  /** The placement that puts the piece's middle cell at (pr, pc). */
  const aimedAt = (i: number, pr: number, pc: number): StrongboxPlacement => {
    const hd = handleOf(i);
    return placementAt(i, pr - hd[0], pc - hd[1]);
  };
  /** The nearest placement that fits and covers or touches (pr, pc): a forgiving drop for fingers. */
  function snapped(i: number, pr: number, pc: number): StrongboxPlacement | null {
    const exact = aimedAt(i, pr, pc);
    if (fits(exact)) return exact;
    let best: StrongboxPlacement | null = null;
    let bestD = Infinity;
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const p = placementAt(i, exact.r + dr, exact.c + dc);
        if (!fits(p)) continue;
        const covers = orientedOf(i).some(([r, c]) => Math.abs(p.r + r - pr) + Math.abs(p.c + c - pc) <= 1);
        if (!covers) continue;
        const d = Math.abs(dr) + Math.abs(dc);
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
    }
    return best;
  }

  // ----- drawing -----
  const shown: string[] = new Array<string>(w * rowsN).fill('');

  function paintBox(s: StrongboxState): void {
    const owner = boxGrid(s);
    const lift = drag?.moved && drag.fromBox ? drag.piece : -1;
    const sel = picked !== null && s.placed[picked] ? picked : -1;
    const marks = new Map<number, number>();
    pieces.forEach((p, i) => {
      const pl = s.placed[i];
      if (!pl) return;
      const cells = turned(p.cells, pl.rot, pl.flip).map(([r, c]) => (pl.r + r) * w + pl.c + c);
      // The cell carrying the glyph: the oriented shape's middle cell.
      const oriented = turned(p.cells, pl.rot, pl.flip);
      const k = keyCell(oriented);
      marks.set(i, cells[k] as number);
    });
    for (let i = 0; i < owner.length; i++) {
      const o = owner[i] as number;
      const c = cellEls[i] as HTMLElement;
      const r = Math.floor(i / w);
      const col = i % w;
      const edges = o < 0 ? '' : edgeClasses((rr, cc) => rr >= 0 && cc >= 0 && rr < rowsN && cc < w && owner[rr * w + cc] === o, r, col);
      const mark = o >= 0 && marks.get(o) === i;
      const key = `${o}|${edges}|${mark ? 1 : 0}|${o === sel ? 1 : 0}|${o === lift ? 1 : 0}`;
      if (shown[i] !== key) {
        shown[i] = key;
        if (o < 0) {
          c.className = 'tf-sb-cell';
          c.replaceChildren();
          c.removeAttribute('aria-label');
        } else {
          paintCell(c, pieces[o]!, edges, mark);
          c.setAttribute('aria-label', `Row ${r + 1}, column ${col + 1}: ${pieceLabel(pieces[o]!)}`);
          if (o === sel) c.classList.add('is-sel');
          if (o === lift) c.classList.add('is-lifted');
          c.dataset.piece = String(o);
        }
      }
      c.classList.toggle('is-hint', hintCells.includes(i));
    }
  }

  function paintSlot(i: number): void {
    const b = slots.get(i);
    if (!b) return;
    const placed = !!placedAt(i);
    b.replaceChildren(shapeEl(orientedOf(i), pieces[i]!, trayPx));
    b.tabIndex = placed ? -1 : 0;
    b.classList.toggle('is-placed', placed);
    b.classList.toggle('is-picked', picked === i);
    b.setAttribute('aria-pressed', picked === i ? 'true' : 'false');
    b.setAttribute('aria-label', `${pieceLabel(pieces[i]!)}${placed ? ', in the box' : ''}${picked === i ? ', chosen' : ''}`);
  }
  const paintTray = (): void => {
    for (const i of trayIdx) paintSlot(i);
  };

  function paintGhost(): void {
    const s = last;
    const show = !!s && !s.solved && picked !== null && aim !== null && !(drag && !drag.moved);
    ghostEls.forEach((g) => {
      g.hidden = true;
    });
    if (!show || picked === null || aim === null || !s) return;
    const p = (!precise && snapped(picked, aim.r, aim.c)) || aimedAt(picked, aim.r, aim.c);
    const ok = fits(p);
    orientedOf(picked).forEach(([r, c], k) => {
      const g = ghostEls[k] as HTMLElement;
      const rr = p.r + r;
      const cc = p.c + c;
      if (rr < 0 || cc < 0 || rr >= rowsN || cc >= w) return;
      g.hidden = false;
      g.className = `tf-sb-ghost ${ok ? 'is-fit' : 'is-nofit'}`;
      g.style.gridArea = `${rr + 1} / ${cc + 1}`;
      g.style.setProperty('--sb-c', lookOf(pieces[picked as number]!).c);
    });
    cellEls.forEach((c, i) => c.classList.toggle('is-aim', aim !== null && i === aim.r * w + aim.c));
  }
  let noteKind: '' | 'dead' | 'solved' = '';
  function say(text: string, kind: '' | 'dead' | 'solved' = ''): void {
    status.textContent = text;
    noteKind = kind;
  }

  // ----- actions -----
  function pick(i: number | null): void {
    picked = i;
    if (i !== null) {
      const pl = placedAt(i);
      if (pl) {
        view[i] = { rot: pl.rot, flip: pl.flip };
      }
    }
    if (last) update(last);
  }

  function rotate(dir: 1 | -1): void {
    if (picked === null || !last || last.solved) {
      say('Choose a piece first.');
      return;
    }
    const i = picked;
    const t = turnOf(i);
    const next: Turn = { rot: ((t.rot + dir + 4) % 4) as Turn['rot'], flip: t.flip };
    reorient(i, next);
  }

  function flip(): void {
    if (!flips) return;
    if (picked === null || !last || last.solved) {
      say('Choose a piece first.');
      return;
    }
    const i = picked;
    const t = turnOf(i);
    // A flip mirrors the piece left to right as it is shown: the turn count mirrors with it.
    reorient(i, { rot: ((4 - t.rot) % 4) as Turn['rot'], flip: !t.flip });
  }

  /** Show the piece in a new orientation; a piece already in the box is turned in place around its middle cell, if there is room. */
  function reorient(i: number, next: Turn): void {
    const pl = placedAt(i);
    if (!pl || !last) {
      view[i] = next;
      paintSlot(i);
      paintGhost();
      return;
    }
    const old = turned(pieces[i]!.cells, pl.rot, pl.flip);
    const oh = old[keyCell(old)] as Cell2;
    const abs = [pl.r + oh[0], pl.c + oh[1]];
    const before = view[i] as Turn;
    view[i] = next;
    const nh = handleOf(i);
    const p = placementAt(i, (abs[0] as number) - nh[0], (abs[1] as number) - nh[1]);
    if (!fits(p)) {
      view[i] = before;
      say('No room to turn it here. Drag it out first, or take it out.');
      host.say('No room to turn it here.');
      return;
    }
    send({ type: 'pack', ...p });
  }

  function send(m: StrongboxMove): boolean {
    const before = host.state();
    host.dispatch(m);
    return host.state() !== before;
  }

  function placeAt(i: number, pr: number, pc: number, forgiving = true): boolean {
    const p = forgiving ? snapped(i, pr, pc) : aimedAt(i, pr, pc);
    const here = placedAt(i);
    if (p && here && p.r === here.r && p.c === here.c && p.rot === here.rot && p.flip === here.flip) {
      // Dropped back where it was.
      picked = null;
      if (last) update(last);
      return true;
    }
    if (!p || !fits(p)) {
      say('That does not fit there.');
      host.say('That piece does not fit there.');
      aim = { r: pr, c: pc };
      paintGhost();
      return false;
    }
    const ok = send({ type: 'pack', ...p });
    if (ok) {
      say('');
      picked = null;
      if (last) update(last);
    }
    return ok;
  }

  function removePicked(): void {
    if (picked === null || !placedAt(picked)) {
      say('Tap a piece in the box first.');
      return;
    }
    const i = picked;
    if (send({ type: 'unpack', piece: i })) {
      picked = i;
      say('');
      if (last) update(last);
    }
  }

  // ----- pointer input -----
  interface Drag {
    piece: number;
    fromBox: boolean;
    id: number;
    sx: number;
    sy: number;
    moved: boolean;
    float: HTMLElement | null;
    type: string;
    target: HTMLElement;
  }
  let drag: Drag | null = null;

  function hoverCell(x: number, y: number, margin = 0): { r: number; c: number; inside: boolean } {
    const rect = grid.getBoundingClientRect();
    const px = rect.width / w || 1;
    const c = Math.floor((x - rect.left) / px);
    const r = Math.floor((y - rect.top) / px);
    const inside = x >= rect.left - margin * px && x <= rect.right + margin * px && y >= rect.top - margin * px && y <= rect.bottom + margin * px;
    return { r: Math.max(0, Math.min(rowsN - 1, r)), c: Math.max(0, Math.min(w - 1, c)), inside };
  }

  function placeFloat(d: Drag, x: number, y: number): void {
    if (!d.float) return;
    const rect = el.getBoundingClientRect();
    const hd = handleOf(d.piece);
    const lift = d.type === 'touch' ? cellPx * 1.3 : 0;
    d.float.style.left = `${x - rect.left - (hd[1] + 0.5) * cellPx}px`;
    d.float.style.top = `${y - rect.top - lift - (hd[0] + 0.5) * cellPx}px`;
  }

  function beginDrag(d: Drag): void {
    d.moved = true;
    if (!d.fromBox) pick(d.piece);
    else {
      picked = d.piece;
      view[d.piece] = { rot: placedAt(d.piece)?.rot ?? 0, flip: placedAt(d.piece)?.flip ?? false };
    }
    d.float = shapeEl(orientedOf(d.piece), pieces[d.piece]!, cellPx, 'tf-sb-float');
    el.appendChild(d.float);
    wrap.classList.add('is-dragging');
    if (last) update(last);
  }

  function onMove(e: PointerEvent): void {
    const d = drag;
    if (!d || e.pointerId !== d.id) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < DRAG_START) return;
    if (!d.moved) beginDrag(d);
    placeFloat(d, e.clientX, e.clientY);
    const lift = d.type === 'touch' ? cellPx * 1.3 : 0;
    const hv = hoverCell(e.clientX, e.clientY - lift);
    const inside = hoverCell(e.clientX, e.clientY - lift).inside;
    aim = inside ? { r: hv.r, c: hv.c } : null;
    // Over the box the ghost shows where the piece would go, so the loose copy steps aside.
    if (d.float) d.float.style.visibility = inside ? 'hidden' : 'visible';
    paintGhost();
    e.preventDefault();
  }

  function endDrag(): void {
    wrap.classList.remove('is-dragging');
    drag?.float?.remove();
    drag = null;
  }

  function onUp(e: PointerEvent): void {
    const d = drag;
    if (!d || e.pointerId !== d.id) return;
    try {
      d.target.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
    d.target.removeEventListener('pointermove', onMove);
    d.target.removeEventListener('pointerup', onUp);
    d.target.removeEventListener('pointercancel', onCancel);
    if (!d.moved) {
      endDrag();
      tapped(d);
      return;
    }
    const lift = d.type === 'touch' ? cellPx * 1.3 : 0;
    const hv = hoverCell(e.clientX, e.clientY - lift, 0.25);
    const piece = d.piece;
    const fromBox = d.fromBox;
    endDrag();
    if (hv.inside) {
      if (!placeAt(piece, hv.r, hv.c)) {
        // A piece dragged within the box that does not fit stays where it was.
        if (last) update(last);
      }
    } else if (fromBox) {
      // Dropped outside the box: back to the tray.
      if (send({ type: 'unpack', piece })) {
        picked = null;
        say('');
      }
    }
    aim = null;
    if (last) update(last);
  }

  function onCancel(e: PointerEvent): void {
    const d = drag;
    if (!d || e.pointerId !== d.id) return;
    d.target.removeEventListener('pointermove', onMove);
    d.target.removeEventListener('pointerup', onUp);
    d.target.removeEventListener('pointercancel', onCancel);
    endDrag();
    if (last) update(last);
  }

  /** A press that did not move: choose, turn, or place. */
  function tapped(d: Drag): void {
    if (!last || last.solved) return;
    const piece = pieces[d.piece] as { fixed: boolean };
    if (d.fromBox) {
      if (piece.fixed) {
        say('That piece is already in the box and stays.');
        host.say('That piece is already in the box and stays.');
        return;
      }
      if (picked === d.piece) rotate(1);
      else pick(d.piece);
      return;
    }
    if (picked === d.piece) rotate(1);
    else pick(d.piece);
    slots.get(d.piece)?.focus({ preventScroll: true });
  }

  function pressPiece(e: PointerEvent, piece: number, fromBox: boolean, target: HTMLElement): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    precise = false;
    if (drag || !last || last.solved) return;
    drag = { piece, fromBox, id: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false, float: null, type: e.pointerType, target };
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      /* not capturable: the press still works as a tap */
    }
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onCancel);
  }

  for (const [i, b] of slots) {
    b.addEventListener('pointerdown', (e) => {
      if (placedAt(i)) return;
      pressPiece(e, i, false, b);
    });
    // Enter and Space press the button: handled by the key handler so the focus can move into the box.
    b.addEventListener('click', (e) => {
      if (e.detail === 0 && !placedAt(i)) pick(picked === i ? null : i);
    });
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (placedAt(i)) return;
      if (picked !== i) pick(i);
      rotate(1);
    });
  }

  grid.addEventListener('pointerdown', (e) => {
    const cell = (e.target as HTMLElement).closest<HTMLElement>('.tf-sb-cell');
    if (!cell || !last) return;
    const i = Number(cell.dataset.i);
    const o = boxGrid(last)[i] as number;
    if (o >= 0) {
      pressPiece(e, o, true, cell);
      return;
    }
    // An empty cell: place the chosen piece there.
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    precise = false;
    if (picked === null) {
      say('Choose a piece from the tray first.');
      return;
    }
    const r = Math.floor(i / w);
    const c = i % w;
    placeAt(picked, r, c);
  });
  grid.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || picked === null || drag?.moved) return;
    precise = false;
    const hv = hoverCell(e.clientX, e.clientY);
    if (!hv.inside) return;
    if (!aim || aim.r !== hv.r || aim.c !== hv.c) {
      aim = { r: hv.r, c: hv.c };
      paintGhost();
    }
  });
  grid.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse' && !drag?.moved) {
      ghostEls.forEach((g) => {
        g.hidden = true;
      });
    }
  });
  grid.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const cell = (e.target as HTMLElement).closest<HTMLElement>('.tf-sb-cell');
    const o = cell?.dataset.piece;
    if (cell && o !== undefined && last?.placed[Number(o)] && !pieces[Number(o)]!.fixed && picked !== Number(o)) pick(Number(o));
    rotate(1);
  });

  // ----- keyboard -----
  function trayList(): number[] {
    return last ? trayOf(last) : [];
  }
  function cycle(dir: 1 | -1, focus: boolean): void {
    const list = trayList();
    if (!list.length) return;
    const at = picked !== null ? list.indexOf(picked) : -1;
    const next = list[(at + dir + list.length * 2) % list.length] as number;
    pick(next);
    if (focus) slots.get(next)?.focus({ preventScroll: true });
  }
  function startAim(): void {
    if (aim || !last) return;
    const g = boxGrid(last);
    const first = Array.from(g).findIndex((v) => v === -1);
    const at = first < 0 ? 0 : first;
    aim = { r: Math.floor(at / w), c: at % w };
  }
  function pieceUnderAim(): number {
    if (!aim || !last) return -1;
    return boxGrid(last)[aim.r * w + aim.c] as number;
  }

  return {
    el,
    tools,
    get cols() {
      return sideBySide() ? w + 0.7 + trayUnits() : w;
    },
    get rows() {
      return sideBySide() ? Math.max(rowsN, 3) : rowsN + trayRowsStacked();
    },
    toolRows: 3.1,
    get minCell() {
      // The panel scrolls rather than shrink the pieces below a fingertip: a tall box gives a little.
      return rowsN >= 8 ? 38 : 46;
    },
    setCell(px) {
      cellPx = px;
      trayPx = Math.max(15, Math.round(px * 0.55));
      el.style.setProperty('--pz-cell', `${px}px`);
      tools.style.setProperty('--pz-cell', `${px}px`);
      wrap.classList.toggle('is-side', sideBySide());
      tray.style.setProperty('--sb-tray', `${trayPx}px`);
      paintTray();
    },
    update(s) {
      if (s.kind !== 'strongbox') return;
      update(s);
    },
    focus() {
      grid.focus({ preventScroll: true });
    },
    hinted(move) {
      window.clearTimeout(hintTimer);
      if (move.type === 'pack') {
        view[move.piece] = { rot: move.rot, flip: move.flip };
        picked = null;
        const p: StrongboxPlacement = { piece: move.piece, r: move.r, c: move.c, rot: move.rot, flip: move.flip };
        hintCells = turned(pieces[move.piece]!.cells, move.rot, move.flip).map(([r, c]) => (p.r + r) * w + p.c + c);
        hintSlot = -1;
      } else if (move.type === 'unpack') {
        const pl = last?.placed[move.piece];
        hintCells = pl ? turned(pieces[move.piece]!.cells, pl.rot, pl.flip).map(([r, c]) => (pl.r + r) * w + pl.c + c) : [];
        hintSlot = move.piece;
        picked = move.piece;
      } else {
        undoBtn.classList.add('is-hint');
        hintTimer = window.setTimeout(() => undoBtn.classList.remove('is-hint'), 1200);
        return;
      }
      if (reducedMotion()) hintCells = [];
      hintTimer = window.setTimeout(() => {
        hintCells = [];
        hintSlot = -1;
        slots.forEach((b) => b.classList.remove('is-hint'));
        if (last) paintBox(last);
      }, 1400);
    },
    pointed(move) {
      window.clearTimeout(hintTimer);
      if (move.type === 'unpack') {
        const pl = last?.placed[move.piece];
        hintCells = pl ? turned(pieces[move.piece]!.cells, pl.rot, pl.flip).map(([r, c]) => (pl.r + r) * w + pl.c + c) : [];
      } else if (move.type === 'pack') {
        hintCells = [];
      } else return;
      hintSlot = move.piece;
      if (last) paintBox(last);
      slots.get(hintSlot)?.classList.add('is-hint');
      if (reducedMotion()) hintCells = [];
      hintTimer = window.setTimeout(() => {
        hintCells = [];
        hintSlot = -1;
        slots.forEach((b) => b.classList.remove('is-hint'));
        if (last) paintBox(last);
      }, 2600);
    },
    onKey(e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return false;
      const t = e.target instanceof HTMLElement ? e.target : null;
      const k = e.key.toLowerCase();
      const onTool = t?.closest('.tf-sb-tool') != null;
      if (onTool && (e.key === 'Enter' || e.key === ' ')) return false;
      const inTray = t?.closest('.tf-sb-slot') != null;
      if (k === 'r') {
        rotate(e.shiftKey ? -1 : 1);
        return true;
      }
      if (k === 'f') {
        flip();
        return true;
      }
      if (k === 'u') {
        host.dispatch({ type: 'undo' });
        return true;
      }
      if (e.key === ']' || e.key === 'PageDown') {
        cycle(1, inTray);
        return true;
      }
      if (e.key === '[' || e.key === 'PageUp') {
        cycle(-1, inTray);
        return true;
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        const under = pieceUnderAim();
        const target = picked !== null && placedAt(picked) ? picked : under >= 0 && !pieces[under]!.fixed ? under : (last?.order[last.order.length - 1] ?? -1);
        if (target >= 0 && send({ type: 'unpack', piece: target })) {
          picked = target;
          say('');
        }
        return true;
      }
      if (inTray) {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          cycle(-1, true);
          return true;
        }
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          cycle(1, true);
          return true;
        }
        if (e.key === 'Enter' || e.key === ' ') {
          const i = Number(t?.dataset.piece);
          if (!Number.isNaN(i)) pick(i);
          startAim();
          paintGhost();
          grid.focus({ preventScroll: true });
          return true;
        }
        return false;
      }
      // Focus on the box.
      precise = true;
      if (e.key.startsWith('Arrow')) {
        startAim();
        const a = aim as { r: number; c: number };
        const dr = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
        const dc = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
        aim = { r: Math.max(0, Math.min(rowsN - 1, a.r + dr)), c: Math.max(0, Math.min(w - 1, a.c + dc)) };
        if (picked === null) {
          const under = pieceUnderAim();
          if (under >= 0 && !pieces[under]!.fixed) say(`${pieceLabel(pieces[under]!)}. Enter chooses it.`);
        }
        paintGhost();
        return true;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        startAim();
        const a = aim as { r: number; c: number };
        if (picked === null) {
          const under = pieceUnderAim();
          if (under >= 0 && !pieces[under]!.fixed) pick(under);
          else cycle(1, false);
          paintGhost();
          return true;
        }
        const i = picked;
        const wasTray = !placedAt(i);
        if (placeAt(i, a.r, a.c, false) && wasTray) {
          cycle(1, false);
          paintGhost();
        }
        return true;
      }
      if (e.key === 'Tab') return false;
      return e.key.startsWith('Arrow');
    },
  };

  // ----- layout helpers (hoisted) -----
  function sideBySide(): boolean {
    return window.innerWidth / Math.max(1, window.innerHeight) >= 1.2 && trayIdx.length > 4;
  }
  /** Width of the side tray in box cells. */
  function trayUnits(): number {
    return trayIdx.length > 8 ? 6.4 : 4.6;
  }
  /** Rows of box-cell height the tray takes under the box. */
  function trayRowsStacked(): number {
    // Pieces flow in rows as wide as the box; a tray piece is half a box cell per square, plus padding.
    const limit = Math.max(w * 2, 14);
    let rowsUnits = 0;
    let used = 0;
    let rowH = 0;
    for (const i of trayIdx) {
      const cs = pieces[i]!.cells;
      const pw = Math.max(...cs.map((c) => c[1])) + 1.8;
      const ph = Math.max(...cs.map((c) => c[0])) + 1.8;
      if (used + pw > limit && used > 0) {
        rowsUnits += rowH;
        used = 0;
        rowH = 0;
      }
      used += pw;
      rowH = Math.max(rowH, ph);
    }
    rowsUnits += rowH;
    return rowsUnits * 0.55 + 0.5;
  }

  function update(s: StrongboxState): void {
    last = s;
    if (s.solved) picked = null;
    if (picked !== null && pieces[picked]!.fixed) picked = null;
    paintBox(s);
    paintTray();
    paintGhost();
    const left = trayOf(s).length;
    count.textContent = left === 0 ? 'Every piece is in the box' : `${left} piece${left === 1 ? '' : 's'} to place`;
    const sel = picked !== null ? picked : -1;
    const inBox = sel >= 0 && !!s.placed[sel];
    turnBtn.disabled = s.solved || sel < 0;
    flipBtn.disabled = s.solved || sel < 0;
    removeBtn.disabled = s.solved || !inBox;
    undoBtn.disabled = s.solved || s.history.length === 0;
    grid.classList.toggle('is-solved', s.solved);
    // No automatic warning that the box is stuck: only the Stuck? hint says so.
    if (s.solved) say('The strongbox is full.', 'solved');
    else if (noteKind !== '') say('');
    if (hintSlot >= 0) slots.get(hintSlot)?.classList.add('is-hint');
  }
}
