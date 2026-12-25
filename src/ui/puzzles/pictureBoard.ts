/** The Picture Lock board (a nonogram): clue numbers, three-state tiles, drag painting, and the picture that fades in on a solve. */
import { clueWords, colourName, lineDone, lineDoneColor, READY_MAX_DIFFICULTY, readyLines } from '../../puzzles';
import { pcColorOf, pcFillValue } from '../../puzzles/types';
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

/** A glyph per colour: colour-blind players tell the colours apart by the shape on the tile and in the clue chip. */
const GLYPHS = ['●', '▲', '■'];

/** Text colour that reads on a hex background. */
function inkOn(hex: string): string {
  const v = parseInt(hex.replace('#', ''), 16);
  const lum = (0.2126 * ((v >> 16) & 255) + 0.7152 * ((v >> 8) & 255) + 0.0722 * (v & 255)) / 255;
  return lum > 0.55 ? '#14110c' : '#fffaf0';
}

/** Width of a clue's numbers in em (a digit is about 0.62 em, plus the gap; a colour chip adds its padding and glyph). */
function clueEm(clue: readonly number[], colour = false): number {
  const list = clue.length ? clue : [0];
  return list.reduce((a, n) => a + String(n).length * 0.62 + (colour ? 1.0 : 0.42), 0) + 0.3;
}

export function createPictureBoard(inst: PictureCrossInstance, host: BoardHost, skin?: BoardSkin): Board {
  const { w, h: rowsN, rowClues, colClues } = inst.data;
  const palette = inst.data.palette;
  const rowColors = inst.data.rowColors;
  const colColors = inst.data.colColors;
  const colour = palette !== undefined && palette.length > 0;
  const paletteName = (c: number): string => colourName(palette?.[c - 1] ?? '#808080');
  const el = h('div', 'tf-pz-board tf-pz-board--pc');
  const grid = h('div', 'tf-pz-grid tf-pz-grid--pc');
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', colour ? 'Picture grid. Coloured numbers give the runs of tiles of each colour in each row and column. Runs of different colours may touch.' : 'Picture grid. Numbers give the runs of filled tiles of each row and column.');
  const paletteVars = (): void => palette?.forEach((hex, i) => {
    for (const t of [el, tools]) {
      t.style.setProperty(`--pc-c${i + 1}`, hex);
      t.style.setProperty(`--pc-i${i + 1}`, inkOn(hex));
    }
  });
  grid.style.gridTemplateColumns = `var(--pc-rw) repeat(${w}, var(--pz-cell))`;
  grid.style.gridTemplateRows = `var(--pc-ch) repeat(${rowsN}, var(--pz-cell))`;
  el.appendChild(grid);

  const clueText = (clue: readonly number[], colors?: readonly number[]): string =>
    clue.length ? clue.map((n, j) => (colour && colors ? `${n} ${paletteName(colors[j] as number)}` : String(n))).join(', ') : 'none';
  /** One number of a clue: in colour mode a chip in the run's colour with its glyph. */
  const chip = (n: number, zero: boolean, c: number): HTMLElement => {
    const sp = h('span', `tf-pz-pc-n${zero ? ' is-zero' : ''}`, String(n));
    if (colour && !zero) {
      sp.classList.add('is-chip', `is-c${c}`);
      sp.dataset.g = GLYPHS[c - 1] ?? '';
    }
    return sp;
  };
  const rowEm = Math.max(...rowClues.map((c) => clueEm(c, colour)));
  const colN = Math.max(...colClues.map((c) => Math.max(1, c.length)));
  const colEm = colN * (colour ? 1.6 : 1.2) + 0.5;

  grid.appendChild(h('div', 'tf-pz-pc-corner'));
  const colEls: HTMLElement[] = colClues.map((clue, c) => {
    const d = h('div', 'tf-pz-pc-clue tf-pz-pc-cc');
    (clue.length ? clue : [0]).forEach((n, j) => d.appendChild(chip(n, !clue.length, (colColors?.[c]?.[j] as number) ?? 1)));
    d.setAttribute('aria-label', `Column ${c + 1}: ${clueText(clue, colColors?.[c])}`);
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
    (clue.length ? clue : [0]).forEach((n, j) => d.appendChild(chip(n, !clue.length, (rowColors?.[r]?.[j] as number) ?? 1)));
    d.setAttribute('aria-label', `Row ${r + 1}: ${clueText(clue, rowColors?.[r])}`);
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
    if (skin.pictureGilded) target.classList.add('is-gilded');
    lazyImage(url, () => {
      if (skin.pictureGilded) target.style.setProperty('--pc-sil', `url("${url}")`);
      else target.style.backgroundImage = `url("${url}")`;
      grid.classList.add('has-art');
    });
    if (skin.pictureName) {
      const cap = h('span', 'tf-pz-pc-name', skin.pictureName);
      cap.dataset.spot = 'picture-name';
      art.appendChild(cap);
    }
    grid.appendChild(art);
  }

  let mode: 'fill' | 'cross' = 'fill';
  /** Colour mode: the colour a tap paints (1..palette.length). */
  let paint = 1;
  const shown: number[] = new Array<number>(w * rowsN).fill(-1);
  let lastFixed = 0;

  const marksReady = !colour && inst.difficulty <= READY_MAX_DIFFICULTY;
  const tools = h('div', 'tf-pz-tools-pc');
  paletteVars();
  const seg = h('div', 'tf-pz-seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', inputText('Tap action'));
  const fillBtn = btn('tf-pz-segbtn', 'Fill', () => setMode('fill'), inputText('Tap fills a tile'));
  // Colour mode: one button per colour replaces Fill (the colour to paint with; keys 1 to 3).
  const swatches: HTMLButtonElement[] = [];
  if (palette) {
    palette.forEach((hex, i) => {
      const c = i + 1;
      const b = btn('tf-pz-segbtn tf-pz-swatch', '', () => setPaint(c), `Paint ${paletteName(c)} (key ${c})`);
      b.classList.add(`is-c${c}`);
      b.dataset.spot = `act:color${c}`;
      b.dataset.g = GLYPHS[i] ?? '';
      b.append(h('span', 'tf-pz-swatch-key', String(c)));
      b.setAttribute('aria-label', `Paint ${paletteName(c)}, key ${c}`);
      swatches.push(b);
    });
  }
  const crossBtn = btn('tf-pz-segbtn', 'Cross out', () => setMode('cross'), inputText('Tap crosses a tile out'));
  fillBtn.dataset.spot = 'act:fill';
  crossBtn.dataset.spot = 'act:cross';
  if (colour) seg.append(...swatches, crossBtn);
  else seg.append(fillBtn, crossBtn);
  // What the numbers of the chosen tile's row and column ask for, in words.
  const read = h('p', 'tf-pz-pc-read');
  read.dataset.spot = 'pc-read';
  const readRow = h('span', 'tf-pz-pc-readline');
  const readCol = h('span', 'tf-pz-pc-readline');
  read.append(readRow, readCol);
  tools.append(seg, read, h('p', 'tf-pz-pc-tip', inputText(marksReady ? 'Drag to paint a line. Green numbers: something there can be worked out now.' : 'Drag to paint a line. Tap a marked tile again to clear it.')));

  function setPaint(c: number): void {
    paint = c;
    setMode('fill');
  }

  function setMode(m: 'fill' | 'cross'): void {
    mode = m;
    swatches.forEach((b, i) => {
      b.setAttribute('aria-pressed', String(m === 'fill' && paint === i + 1));
      b.classList.toggle('is-on', m === 'fill' && paint === i + 1);
    });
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
    const names = (colors?: readonly number[]): string[] | undefined => (colour && colors ? colors.map(paletteName) : undefined);
    readRow.textContent = `Row ${sr + 1}: ${clueWords(rowClues[sr] as number[], names(rowColors?.[sr]))}`;
    readCol.textContent = `Column ${sc + 1}: ${clueWords(colClues[sc] as number[], names(colColors?.[sc]))}`;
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
    paint: 0 | 1 | 2 | 3 | 4;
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
    const v = (e.button === 2 || mode === 'cross' ? 2 : pcFillValue(paint)) as 1 | 2 | 3 | 4;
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
  function toggle(value: 1 | 2 | 3 | 4): void {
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
    toolRows: 2.7,
    minCell: colour && w >= 17 ? 20 : colour && w >= 10 ? 24 : w >= 17 ? 24 : 28,
    setCell(px) {
      const font = Math.max(colour && w >= 17 ? 9 : 11, Math.min(20, Math.round(px * 0.46)));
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
        const pc = pcColorOf(v);
        b.classList.toggle('is-fill', pc > 0);
        if (colour) {
          for (let q = 1; q <= (palette?.length ?? 0); q++) b.classList.toggle(`is-c${q}`, pc === q);
          if (pc > 0) b.dataset.g = GLYPHS[pc - 1] ?? '';
          else delete b.dataset.g;
        }
        b.classList.toggle('is-cross', v === 2);
        b.classList.toggle('is-fixed', state.fixed[i] === true);
        if (!state.fixed[i]) b.classList.remove('is-wrong');
        const r = Math.floor(i / w) + 1;
        const c = (i % w) + 1;
        const what = pc > 0 ? (colour ? paletteName(pc) : 'filled') : v === 2 ? 'crossed out' : 'empty';
        b.setAttribute('aria-label', `Row ${r}, column ${c}: ${what}${state.fixed[i] ? ', corrected' : ''}`);
      });
      // A clue lights up when its line already shows exactly those runs.
      const done = (clue: readonly number[], colors: readonly number[] | undefined, line: number[]): boolean =>
        colour ? lineDoneColor(clue.map((n, j) => ({ n, c: (colors?.[j] as number) ?? 1 })), line) : lineDone(clue, line);
      rowEls.forEach((d, r) => d.classList.toggle('is-done', done(rowClues[r] as number[], rowColors?.[r], state.cells.slice(r * w, r * w + w))));
      colEls.forEach((d, c) =>
        d.classList.toggle('is-done', done(colClues[c] as number[], colColors?.[c], Array.from({ length: rowsN }, (_, r) => state.cells[r * w + c] as number))),
      );
      const ready = readyLines(state);
      rowEls.forEach((d, r) => d.classList.toggle('is-ready', ready?.rows[r] === true));
      colEls.forEach((d, c) => d.classList.toggle('is-ready', ready?.cols[c] === true));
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
          host.say(state.cells[at] === 2 ? 'That tile is empty. Counts as a mistake.' : colour ? 'That tile is another colour. Counts as a mistake.' : 'That tile is part of the picture. Counts as a mistake.');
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
        toggle(colour ? (pcFillValue(paint) as 1 | 3 | 4) : 1);
        return true;
      }
      if (colour && k >= '1' && k <= String(palette?.length ?? 0)) {
        setPaint(Number(k));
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
