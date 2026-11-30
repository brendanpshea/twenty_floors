/**
 * Arrow-key focus movement for menus and dialogs: Left/Right/Up/Down move focus to the nearest control in that
 * direction on screen. Tab still works as before; this only adds the arrows, for players using a keyboard.
 */

export type Dir = 'left' | 'right' | 'up' | 'down';

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * The index of the box nearest to `from` in direction `dir`, or -1. Boxes must lie ahead of the edge of `from`
 * (by their centre); among those the one with the smallest distance wins, with sideways drift counted double so
 * Down prefers the control straight below over one far to the side.
 */
export function nearestInDirection(from: Box, boxes: readonly Box[], dir: Dir): number {
  const cx = from.left + from.width / 2;
  const cy = from.top + from.height / 2;
  let best = -1;
  let bestScore = Infinity;
  boxes.forEach((b, i) => {
    const bx = b.left + b.width / 2;
    const by = b.top + b.height / 2;
    const dx = bx - cx;
    const dy = by - cy;
    let along: number;
    let across: number;
    switch (dir) {
      case 'right':
        along = dx;
        across = dy;
        break;
      case 'left':
        along = -dx;
        across = dy;
        break;
      case 'down':
        along = dy;
        across = dx;
        break;
      default:
        along = -dy;
        across = dx;
    }
    if (along <= 1) return;
    const score = along + Math.abs(across) * 2;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const ARROWS: Record<string, Dir> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };

/** Make the arrow keys move focus between the controls inside `root`. */
export function enableArrowFocus(root: HTMLElement): void {
  root.addEventListener('keydown', (e) => {
    const dir = ARROWS[e.key];
    if (!dir || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const from = e.target;
    if (!(from instanceof HTMLElement)) return;
    // Fields that use the arrows themselves (text, sliders, lists, menus) keep them.
    if (from instanceof HTMLTextAreaElement || from instanceof HTMLSelectElement) return;
    if (from instanceof HTMLInputElement && !['button', 'checkbox', 'radio'].includes(from.type)) return;
    if (from.closest('[role="menu"], [role="listbox"], [role="slider"]')) return;
    const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el !== from && !el.closest('[hidden], [inert]') && el.getClientRects().length > 0 && el.getAttribute('aria-disabled') !== 'true');
    const r = from.getBoundingClientRect();
    const i = nearestInDirection(
      { left: r.left, top: r.top, width: r.width, height: r.height },
      items.map((el) => {
        const b = el.getBoundingClientRect();
        return { left: b.left, top: b.top, width: b.width, height: b.height };
      }),
      dir,
    );
    const next = items[i];
    if (!next) return;
    e.preventDefault();
    next.focus({ preventScroll: false });
    next.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  });
}
