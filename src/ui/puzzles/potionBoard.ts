/**
 * The Potion Lock board: a flask of curse motes, the whole queue of capsules beside it, a ghost that shows where the capsule will
 * land, rotate and undo, and a short pop when potions clear (with a "Chain xN" note when one clear sets off another).
 */
import { canDrop, colourOf, ghostOf, isMote, maxX, spanOf } from '../../puzzles';
import type { PotionDrop } from '../../puzzles';
import type { PotionDropInstance, PotionDropState } from '../../puzzles/types';
import type { Board, BoardHost } from './boards';
import { capsuleEl, hueOf, potionName, potionPiece } from './potionArt';
import { btn, h, reducedMotion } from './util';
import { inputText } from '../../input/device';

const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

export function createPotionBoard(inst: PotionDropInstance, host: BoardHost): Board {
  const { w, h: rowsN } = inst.data;
  const queue = inst.data.queue;
  const el = h('div', 'tf-pz-board tf-pz-board--pd');
  const wrap = h('div', 'tf-pd-wrap');
  el.appendChild(wrap);

  // ----- the flask -----
  const flask = h('div', 'tf-pd-flask');
  flask.setAttribute('role', 'group');
  flask.setAttribute('aria-label', 'Flask. Tap a column to place the potion.');
  flask.style.gridTemplateColumns = `repeat(${w}, var(--pz-cell))`;
  flask.style.gridTemplateRows = `repeat(${rowsN}, var(--pz-cell))`;
  const cellEls: HTMLElement[] = [];
  for (let i = 0; i < w * rowsN; i++) {
    const c = h('div', 'tf-pd-cell');
    c.style.gridArea = `${Math.floor(i / w) + 1} / ${(i % w) + 1}`;
    cellEls.push(c);
    flask.appendChild(c);
  }
  const ghostEls = [h('div', 'tf-pd-ghost'), h('div', 'tf-pd-ghost')];
  for (const g of ghostEls) {
    g.hidden = true;
    g.setAttribute('aria-hidden', 'true');
    flask.appendChild(g);
  }
  const colBtns: HTMLButtonElement[] = [];
  for (let c = 0; c < w; c++) {
    const b = h('button', 'tf-pd-col');
    b.type = 'button';
    b.tabIndex = c === 0 ? 0 : -1;
    b.dataset.spot = `col:${c}`;
    b.dataset.col = String(c);
    b.style.gridArea = `1 / ${c + 1} / ${rowsN + 1} / ${c + 2}`;
    b.setAttribute('aria-label', `Column ${c + 1}`);
    colBtns.push(b);
    flask.appendChild(b);
  }
  const fx = h('div', 'tf-pd-fx');
  fx.setAttribute('aria-hidden', 'true');
  fx.style.gridArea = `1 / 1 / ${rowsN + 1} / ${w + 1}`;
  fx.style.gridTemplateColumns = `repeat(${w}, var(--pz-cell))`;
  fx.style.gridTemplateRows = `repeat(${rowsN}, var(--pz-cell))`;
  flask.appendChild(fx);

  // ----- the queue -----
  const side = h('aside', 'tf-pd-queue');
  side.setAttribute('aria-label', 'Potion queue');
  const nowLabel = h('div', 'tf-pd-qlabel', 'Now');
  const nowBtn = h('button', 'tf-pd-now');
  nowBtn.type = 'button';
  nowBtn.dataset.spot = 'queue:0';
  nowBtn.setAttribute('aria-label', 'Current potion. Tap to turn it.');
  nowBtn.addEventListener('click', () => rotate(1));
  const thenLabel = h('div', 'tf-pd-qlabel', 'Then');
  const thenList = h('div', 'tf-pd-then');
  thenList.setAttribute('role', 'list');
  const count = h('div', 'tf-pd-qcount');
  side.append(nowLabel, nowBtn, thenLabel, thenList, count);

  wrap.append(flask, side);

  // ----- the controls under the board -----
  const tools = h('div', 'tf-pz-tools-pd');
  const row = h('div', 'tf-pd-toolrow');
  const rotBtn = btn('tf-pd-tool', 'Turn', () => rotate(1), inputText('Turn the potion'));
  rotBtn.dataset.spot = 'act:rotate';
  const undoBtn = btn('tf-pd-tool', 'Undo', () => host.dispatch({ type: 'undo' }), 'Take the last potion back');
  undoBtn.dataset.spot = 'act:undo';
  const dropBtn = btn('tf-pd-tool tf-pd-tool--drop', 'Drop', () => drop(), 'Drop the potion here');
  dropBtn.dataset.spot = 'act:drop';
  row.append(rotBtn, undoBtn, dropBtn);
  const status = h('p', 'tf-pd-status');
  status.setAttribute('role', 'status');
  const tip = h('p', 'tf-pz-pc-tip tf-pd-tip');
  tools.append(row, status, tip);

  // ----- view state -----
  let rot: 0 | 1 | 2 | 3 = 0;
  let x = 2;
  let last: PotionDropState | null = null;
  const shown: number[] = new Array<number>(w * rowsN).fill(-1);
  let lastTrace: PotionDropState['trace'] = null;
  let lastNext = -1;

  const drop0 = (): PotionDrop => ({ x, rot });
  const clampX = (): void => {
    x = Math.max(0, Math.min(maxX(rot), x));
  };

  function state(): PotionDropState | null {
    const s = host.state();
    return s.kind === 'potiondrop' ? s : null;
  }

  function setCursor(nx: number, focus = false): void {
    x = nx;
    clampX();
    colBtns.forEach((b, i) => {
      b.tabIndex = i === x ? 0 : -1;
    });
    if (focus) colBtns[x]?.focus({ preventScroll: true });
    paintGhost();
  }

  function rotate(dir: 1 | -1): void {
    const s = state();
    if (!s || s.solved) return;
    rot = ((rot + dir + 4) % 4) as 0 | 1 | 2 | 3;
    clampX();
    paintGhost();
    paintNow();
  }

  function drop(): void {
    const s = state();
    if (!s || s.solved) return;
    if (!canDrop(s, drop0())) {
      host.say(s.next >= queue.length ? 'No potions are left. Undo or reset.' : 'That potion does not fit there: the flask is full.');
      return;
    }
    host.dispatch({ type: 'drop', x, rot });
  }

  function paintGhost(): void {
    const s = last;
    const at = s && !s.solved ? ghostOf(s, drop0()) : null;
    const cap = s ? queue[s.next] : undefined;
    ghostEls.forEach((g, k) => {
      if (!at || !cap) {
        g.hidden = true;
        return;
      }
      const i = at[k] as number;
      g.hidden = false;
      g.style.gridArea = `${Math.floor(i / w) + 1} / ${(i % w) + 1}`;
      g.style.setProperty('--pd-c', hueOf(k === 0 ? cap[0] : cap[1]).c);
      g.replaceChildren();
      g.appendChild(potionPiece(k === 0 ? cap[0] : cap[1]));
    });
    // The columns the capsule covers glow.
    colBtns.forEach((b, c) => b.classList.toggle('is-aim', !!s && !s.solved && c >= x && c < x + spanOf(rot)));
    const flatTxt = spanOf(rot) === 2 ? `columns ${x + 1} and ${x + 2}` : `column ${x + 1}`;
    dropBtn.setAttribute('aria-label', `Drop the potion in ${flatTxt}`);
  }

  function paintNow(): void {
    nowBtn.replaceChildren();
    const s = last;
    const cap = s ? queue[s.next] : undefined;
    nowBtn.disabled = !cap;
    if (cap) nowBtn.appendChild(capsuleEl(cap, rot, 'tf-pd-capsule--now'));
    else nowBtn.appendChild(h('span', 'tf-pd-empty', 'none'));
  }

  function paintQueue(s: PotionDropState): void {
    if (lastNext === s.next) return;
    lastNext = s.next;
    aimed = false;
    thenList.replaceChildren();
    for (let i = s.next + 1; i < queue.length; i++) {
      const item = h('div', 'tf-pd-item');
      item.setAttribute('role', 'listitem');
      item.dataset.spot = `queue:${i - s.next}`;
      item.appendChild(capsuleEl(queue[i] as [number, number], 0, 'tf-pd-capsule--small'));
      thenList.appendChild(item);
    }
    const left = queue.length - s.next;
    count.textContent = left <= 0 ? 'No potions left' : `${left} potion${left === 1 ? '' : 's'} left`;
  }

  function popFx(s: PotionDropState): void {
    const t = s.trace;
    if (!t || t === lastTrace) return;
    lastTrace = t;
    if (reducedMotion()) return;
    // Both halves fall in from above to where they came to rest.
    t.landed.forEach((i) => {
      const c = cellEls[i];
      if (!c) return;
      const piece = c.firstElementChild as HTMLElement | null;
      if (!piece) return;
      const rowAt = Math.floor(i / w);
      piece.style.setProperty('--pd-fall', String(-(rowAt + 1)));
      piece.classList.remove('is-landing');
      void piece.offsetWidth;
      piece.classList.add('is-landing');
    });
    t.steps.forEach((step, n) => {
      step.cleared.forEach((i, k) => {
        const v = step.values[k] as number;
        const pop = h('span', `tf-pd-pop${isMote(v) ? ' is-mote' : ''}`);
        pop.style.gridArea = `${Math.floor(i / w) + 1} / ${(i % w) + 1}`;
        pop.style.animationDelay = `${n * 320}ms`;
        pop.style.setProperty('--pd-c', hueOf(colourOf(v)).c);
        pop.style.setProperty('--pd-hi', hueOf(colourOf(v)).hi);
        fx.appendChild(pop);
        window.setTimeout(() => pop.remove(), 900 + n * 320);
      });
    });
    if (t.chain >= 2) {
      const note = h('div', 'tf-pd-chain', `Chain ×${t.chain}`);
      note.style.animationDelay = '320ms';
      fx.appendChild(note);
      window.setTimeout(() => note.remove(), 1900);
    }
  }

  // ----- input -----
  let lastPointer = 'mouse';
  /** A finger has placed the ghost since the last drop (a second tap on it then drops). */
  let aimed = false;
  flask.addEventListener('pointerdown', (e) => {
    lastPointer = e.pointerType;
  });
  colBtns.forEach((b, c) => {
    b.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse') setCursor(spanOf(rot) === 2 ? Math.min(c, w - 2) : c);
    });
    b.addEventListener('click', () => {
      const covered = c >= x && c < x + spanOf(rot);
      const at = spanOf(rot) === 2 ? Math.min(c, w - 2) : c;
      // A mouse click drops where the ghost is; a finger first aims the ghost, and a second tap on it drops.
      if (lastPointer === 'mouse') {
        setCursor(at);
        drop();
      } else if (aimed && covered) drop();
      else {
        aimed = true;
        setCursor(at);
      }
    });
  });

  setCursor(2);
  tip.textContent = inputText('Tap a column to aim the potion, tap it again to drop. Tap the potion to turn it.');

  return {
    el,
    tools,
    cols: w + 2.7,
    rows: rowsN,
    toolRows: 3.4,
    minCell: 30,
    setCell(px) {
      el.style.setProperty('--pz-cell', `${px}px`);
      tools.style.setProperty('--pz-cell', `${px}px`);
    },
    update(state) {
      if (state.kind !== 'potiondrop') return;
      last = state;
      state.cells.forEach((v, i) => {
        if (shown[i] === v) return;
        shown[i] = v;
        const c = cellEls[i] as HTMLElement;
        c.replaceChildren();
        if (v) {
          c.appendChild(potionPiece(v));
          c.setAttribute('aria-label', `Row ${Math.floor(i / w) + 1}, column ${(i % w) + 1}: ${isMote(v) ? 'curse mote, ' : ''}${potionName(colourOf(v))}`);
        } else c.removeAttribute('aria-label');
      });
      paintQueue(state);
      popFx(state);
      paintNow();
      clampX();
      paintGhost();
      const out = state.next >= queue.length && !state.solved;
      undoBtn.disabled = state.history.length === 0 || state.solved;
      dropBtn.disabled = state.solved || out;
      rotBtn.disabled = state.solved || out;
      flask.classList.toggle('is-solved', state.solved);
      flask.classList.toggle('is-dead', state.dead && !state.solved);
      status.classList.toggle('is-dead', state.dead && !state.solved);
      status.textContent = state.solved
        ? 'Every curse is lifted.'
        : out
          ? 'Out of potions with curses left. Undo, or reset.'
          : state.dead
            ? 'No way to win from here. Undo the last potion.'
            : '';
    },
    focus() {
      colBtns[x]?.focus({ preventScroll: true });
    },
    hinted(move) {
      if (move.type === 'undo') {
        undoBtn.classList.remove('is-hint');
        void undoBtn.offsetWidth;
        undoBtn.classList.add('is-hint');
        window.setTimeout(() => undoBtn.classList.remove('is-hint'), 1200);
        return;
      }
      if (move.type !== 'drop') return;
      rot = move.rot;
      setCursor(move.x);
      paintNow();
    },
    onKey(e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return false;
      const onTool = e.target instanceof HTMLElement && e.target.closest('.tf-pd-tool, .tf-pd-now') !== null;
      if (onTool && (e.key === 'Enter' || e.key === ' ')) return false;
      const k = e.key.toLowerCase();
      if (e.key === 'ArrowLeft') {
        aimed = true;
        setCursor(x - 1, true);
        return true;
      }
      if (e.key === 'ArrowRight') {
        aimed = true;
        setCursor(x + 1, true);
        return true;
      }
      if (e.key === 'ArrowUp' || k === 'x') {
        rotate(1);
        return true;
      }
      if (k === 'z') {
        rotate(-1);
        return true;
      }
      if (e.key === 'ArrowDown' || e.key === ' ' || e.key === 'Enter') {
        drop();
        return true;
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        host.dispatch({ type: 'undo' });
        return true;
      }
      return ARROWS.includes(e.key);
    },
  };
}
