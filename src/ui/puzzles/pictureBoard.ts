/** The Picture Lock board (a nonogram): clue numbers, three-state tiles, drag painting, and the picture that fades in on a solve. */
import { lineDone } from '../../puzzles';
import type { PictureCrossInstance } from '../../puzzles/types';
import type { Board, BoardHost, BoardSkin } from './boards';
import { lazyImage } from './dress';
import { btn, h, reducedMotion } from './util';
import { inputText } from '../../input/device';

const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

function moveIndex(idx: number, key: string, cols: number, rows: number): number {
  const r = Math.floor(idx / cols);
  const c = idx % cols;
  switch (key) {
    case 'ArrowLeft':
      return r * cols + Math.max(0, c - 1);
    case 'ArrowRight':
      return r * cols + Math.min(cols - 1, c + 1);
    case 'ArrowUp':
      return Math.max(0, r - 1) * cols + c;
    case 'ArrowDown':
      return Math.min(rows - 1, r + 1) * cols + c;
    default:
      return idx;
  }
}

/** Width of a clue's numbers in em (a digit is about 0.62 em, plus the gap). */
function clueEm(clue: readonly number[]): number {
  const list = clue.length ? clue : [0];
  return list.reduce((a, n) => a + String(n).length * 0.62 + 0.42, 0) + 0.3;
}

export function createPictureBoard(inst: PictureCrossInstance, host: BoardHost, skin?: BoardSkin): Board {
  const { w, h: rowsN, rowClues, colClues } = inst.data;
  const el = h('div', 'tf-pz-board tf-pz-board--pc');
  const grid = h('div', 'tf-pz-grid tf-pz-grid--pc');
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', 'Picture grid. Numbers give the runs of filled tiles of each row and column.');
  grid.style.gridTemplateColumns = `var(--pc-rw) repeat(${w}, var(--pz-cell))`;
  grid.style.gridTemplateRows = `var(--pc-ch) repeat(${rowsN}, var(--pz-cell))`;
  el.appendChild(grid);

  const clueText = (clue: readonly number[]): string => (clue.length ? clue.join(' ') : 'none');
  const rowEm = Math.max(...rowClues.map(clueEm));
  const colN = Math.max(...colClues.map((c) => Math.max(1, c.length)));
  const colEm = colN * 1.2 + 0.5;

  grid.appendChild(h('div', 'tf-pz-pc-corner'));
  const colEls: HTMLElement[] = colClues.map((clue, c) => {
    const d = h('div', 'tf-pz-pc-clue tf-pz-pc-cc');
    for (const n of clue.length ? clue : [0]) d.appendChild(h('span', `tf-pz-pc-n${clue.length ? '' : ' is-zero'}`, String(n)));
    d.setAttribute('aria-label', `Column ${c + 1}: ${clueText(clue)}`);
    if ((c + 1) % 5 === 0 && c < w - 1) d.classList.add('tf-pz-pc-r5');
    d.style.gridArea = `1 / ${c + 2}`;
    grid.appendChild(d);
    return d;
  });
  // Row by row: its clue, then its tiles (the tiles are the .tf-pz-cell elements, in cell order).
  const rowEls: HTMLElement[] = [];
  const cells: HTMLButtonElement[] = [];
  let sel = 0;
  const selectCell = (i: number, focus = true): void => {
    sel = i;
    cells.forEach((b, k) => {
      b.tabIndex = k === sel ? 0 : -1;
    });
    paintGuides();
    if (focus) (cells[i] as HTMLButtonElement).focus();
  };
  for (let r = 0; r < rowsN; r++) {
    const clue = rowClues[r] as number[];
    const d = h('div', 'tf-pz-pc-clue tf-pz-pc-rc');
    for (const n of clue.length ? clue : [0]) d.appendChild(h('span', `tf-pz-pc-n${clue.length ? '' : ' is-zero'}`, String(n)));
    d.setAttribute('aria-label', `Row ${r + 1}: ${clueText(clue)}`);
    if ((r + 1) % 5 === 0 && r < rowsN - 1) d.classList.add('tf-pz-pc-b5');
    d.style.gridArea = `${r + 2} / 1`;
    rowEls.push(d);
    grid.appendChild(d);
    for (let c = 0; c < w; c++) {
      const i = r * w + c;
      const b = h('button', 'tf-pz-cell tf-pz-cell--pc');
      b.type = 'button';
      b.tabIndex = -1;
      b.dataset.spot = `cell:${i}`;
      b.dataset.i = String(i);
      b.style.gridArea = `${r + 2} / ${c + 2}`;
      if ((c + 1) % 5 === 0 && c < w - 1) b.classList.add('tf-pz-pc-r5');
      if ((r + 1) % 5 === 0 && r < rowsN - 1) b.classList.add('tf-pz-pc-b5');
      b.addEventListener('focus', () => {
        if (sel !== i) selectCell(i, false);
      });
      cells.push(b);
      grid.appendChild(b);
    }
  }

  // The picture the filled tiles become when the lock opens.
  let art: HTMLElement | null = null;
  if (skin?.pictureUrl) {
    art = h('div', 'tf-pz-pc-art');
    art.style.gridArea = '2 / 2 / -1 / -1';
    art.setAttribute('aria-hidden', 'true');
    const url = skin.pictureUrl;
    const target = art;
    lazyImage(url, () => {
      target.style.backgroundImage = `url("${url}")`;
      grid.classList.add('has-art');
    });
    grid.appendChild(art);
  }

  let mode: 'fill' | 'cross' = 'fill';
  const shown: number[] = new Array<number>(w * rowsN).fill(-1);
  let lastFixed = 0;

  const tools = h('div', 'tf-pz-tools-pc');
  const seg = h('div', 'tf-pz-seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', inputText('Tap action'));
  const fillBtn = btn('tf-pz-segbtn', 'Fill', () => setMode('fill'), inputText('Tap fills a tile'));
  const crossBtn = btn('tf-pz-segbtn', 'Cross out', () => setMode('cross'), inputText('Tap crosses a tile out'));
  fillBtn.dataset.spot = 'act:fill';
  crossBtn.dataset.spot = 'act:cross';
  seg.append(fillBtn, crossBtn);
  tools.append(seg, h('p', 'tf-pz-pc-tip', inputText('Drag to paint a line. Tap a marked tile again to clear it.')));

  function setMode(m: 'fill' | 'cross'): void {
    mode = m;
    fillBtn.setAttribute('aria-pressed', String(m === 'fill'));
    crossBtn.setAttribute('aria-pressed', String(m === 'cross'));
    fillBtn.classList.toggle('is-on', m === 'fill');
    crossBtn.classList.toggle('is-on', m === 'cross');
    grid.classList.toggle('is-crossmode', m === 'cross');
  }
  setMode('fill');

  function paintGuides(): void {
    const sr = Math.floor(sel / w);
    const sc = sel % w;
    rowEls.forEach((d, r) => d.classList.toggle('is-on', r === sr));
    colEls.forEach((d, c) => d.classList.toggle('is-on', c === sc));
    cells.forEach((b, i) => {
      b.classList.toggle('is-sel', i === sel);
      b.classList.toggle('is-peer', i !== sel && (Math.floor(i / w) === sr || i % w === sc));
    });
  }

  const cellAt = (e: PointerEvent): number => {
    const t = document.elementFromPoint(e.clientX, e.clientY);
    const b = t instanceof HTMLElement ? t.closest<HTMLElement>('.tf-pz-cell--pc') : null;
    return b ? Number(b.dataset.i) : -1;
  };

  interface Drag {
    /** Tiles with this mark get painted. */
    from: number;
    paint: 0 | 1 | 2;
    start: number;
    axis: 'row' | 'col' | null;
    last: number;
  }
  let drag: Drag | null = null;

  function paintCell(i: number, d: Drag): void {
    const s = host.state();
    if (s.kind !== 'picturecross' || s.fixed[i] || s.cells[i] !== d.from) return;
    host.dispatch({ type: 'mark', cell: i, value: d.paint });
  }

  grid.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
    const i = cellAt(e);
    if (i < 0) return;
    e.preventDefault();
    const s = host.state();
    if (s.kind !== 'picturecross') return;
    selectCell(i, false);
    if (s.fixed[i]) {
      host.say('That tile has been corrected: it is fixed.');
      return;
    }
    const v: 1 | 2 = e.button === 2 || mode === 'cross' ? 2 : 1;
    const cur = s.cells[i] as number;
    drag = { from: cur, paint: cur === v ? 0 : v, start: i, axis: null, last: i };
    paintCell(i, drag);
    try {
      grid.setPointerCapture(e.pointerId);
    } catch {
      /* the pointer is already gone */
    }
  });
  grid.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const j = cellAt(e);
    if (j < 0 || j === drag.last) return;
    const sr = Math.floor(drag.start / w);
    const sc = drag.start % w;
    if (!drag.axis) {
      if (j === drag.start) return;
      drag.axis = Math.abs((j % w) - sc) >= Math.abs(Math.floor(j / w) - sr) ? 'row' : 'col';
    }
    const target = drag.axis === 'row' ? sr * w + (j % w) : Math.floor(j / w) * w + sc;
    const step = drag.axis === 'row' ? 1 : w;
    const dir = target > drag.last ? 1 : -1;
    for (let k = drag.last + dir * step; dir > 0 ? k <= target : k >= target; k += dir * step) paintCell(k, drag);
    drag.last = target;
    selectCell(target, false);
  });
  const endDrag = (): void => {
    drag = null;
  };
  grid.addEventListener('pointerup', endDrag);
  grid.addEventListener('pointercancel', endDrag);
  grid.addEventListener('contextmenu', (e) => e.preventDefault());

  /** Toggle one tile from the keyboard. */
  function toggle(value: 1 | 2): void {
    const s = host.state();
    if (s.kind !== 'picturecross') return;
    if (s.fixed[sel]) {
      host.say('That tile has been corrected: it is fixed.');
      return;
    }
    host.dispatch({ type: 'mark', cell: sel, value: s.cells[sel] === value ? 0 : value });
  }

  return {
    el,
    tools,
    cols: w + rowEm * 0.46 + 0.2,
    rows: rowsN + colEm * 0.46 + 0.2,
    toolRows: 2.2,
    minCell: 28,
    setCell(px) {
      const font = Math.max(11, Math.min(20, Math.round(px * 0.46)));
      el.style.setProperty('--pz-cell', `${px}px`);
      tools.style.setProperty('--pz-cell', `${px}px`);
      el.style.setProperty('--pc-font', `${font}px`);
      el.style.setProperty('--pc-rw', `${Math.ceil(rowEm * font)}px`);
      el.style.setProperty('--pc-ch', `${Math.ceil(colEm * font)}px`);
    },
    update(state) {
      if (state.kind !== 'picturecross') return;
      state.cells.forEach((v, i) => {
        const key = v + (state.fixed[i] ? 10 : 0);
        if (shown[i] === key) return;
        const b = cells[i] as HTMLButtonElement;
        shown[i] = key;
        b.classList.toggle('is-fill', v === 1);
        b.classList.toggle('is-cross', v === 2);
        b.classList.toggle('is-fixed', state.fixed[i] === true);
        if (!state.fixed[i]) b.classList.remove('is-wrong');
        const r = Math.floor(i / w) + 1;
        const c = (i % w) + 1;
        const what = v === 1 ? 'filled' : v === 2 ? 'crossed out' : 'empty';
        b.setAttribute('aria-label', `Row ${r}, column ${c}: ${what}${state.fixed[i] ? ', corrected' : ''}`);
      });
      // A clue lights up when its line already shows exactly those runs.
      rowEls.forEach((d, r) => d.classList.toggle('is-done', lineDone(rowClues[r] as number[], state.cells.slice(r * w, r * w + w))));
      colEls.forEach((d, c) =>
        d.classList.toggle('is-done', lineDone(colClues[c] as number[], Array.from({ length: rowsN }, (_, r) => state.cells[r * w + c] as number))),
      );
      const fixedNow = state.fixed.filter(Boolean).length;
      if (fixedNow > lastFixed) {
        // Say what happened on the board: the wrong tile flashes red and shows the truth.
        const at = state.fixed.findIndex((f, i) => f && !cells[i]?.classList.contains('is-wrong'));
        const b = at >= 0 ? (cells[at] as HTMLButtonElement) : null;
        if (b) {
          b.classList.add('is-wrong');
          if (!reducedMotion()) {
            b.classList.remove('is-nope');
            void b.offsetWidth;
            b.classList.add('is-nope');
          }
          host.say(state.cells[at] === 2 ? 'That tile is empty. Counts as a mistake.' : 'That tile is part of the picture. Counts as a mistake.');
        }
      }
      lastFixed = fixedNow;
      grid.classList.toggle('is-solved', state.solved);
      if (state.solved) art?.classList.add('is-in');
    },
    focus() {
      selectCell(sel, true);
    },
    onKey(e) {
      if (ARROWS.includes(e.key)) {
        selectCell(moveIndex(sel, e.key, w, rowsN));
        return true;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return false;
      const k = e.key.toLowerCase();
      if (e.key === ' ' || e.key === 'Enter' || k === 'f') {
        toggle(1);
        return true;
      }
      if (k === 'x' || k === 'c') {
        toggle(2);
        return true;
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        const s = host.state();
        if (s.kind === 'picturecross' && !s.fixed[sel]) host.dispatch({ type: 'mark', cell: sel, value: 0 });
        return true;
      }
      if (k === 'm') {
        setMode(mode === 'fill' ? 'cross' : 'fill');
        return true;
      }
      return false;
    },
  };
}
