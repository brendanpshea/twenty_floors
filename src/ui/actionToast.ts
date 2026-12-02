import { h } from './dom';
import { setMonsterPortrait } from './monsterPortraits';

/**
 * Small, short-lived notes of blows that landed out of view ("Goblin hits Pip for 5", "Goblin misses you"), with the attacker's
 * woodcut portrait. At most two show at once (a new one pushes the oldest out), each for about two seconds; the layer takes no
 * taps, and nothing shows while a dialog or screen is open.
 */

export interface ActionToastInfo {
  text: string;
  defId?: string;
  id?: string;
  depth?: number;
}

export const TOAST_MS = 2000;
export const TOAST_MAX = 2;

export interface ShownToast extends ActionToastInfo {
  key: number;
  until: number;
}

/** The stack after `info` arrives at time `now`: expired ones gone, the oldest dropped past the limit. Pure. */
export function pushToast(stack: readonly ShownToast[], info: ActionToastInfo, now: number, key: number): ShownToast[] {
  const live = stack.filter((t) => t.until > now);
  live.push({ ...info, key, until: now + TOAST_MS });
  return live.slice(Math.max(0, live.length - TOAST_MAX));
}

export class ActionToasts {
  private stack: ShownToast[] = [];
  private seq = 0;
  private readonly els = new Map<number, HTMLElement>();

  constructor(
    private readonly layer: HTMLElement,
    private readonly blocked: () => boolean = () => false,
  ) {}

  show(info: ActionToastInfo): void {
    if (this.blocked()) return;
    const key = this.seq++;
    this.stack = pushToast(this.stack, info, performance.now(), key);
    const last = this.stack[this.stack.length - 1] as ShownToast;
    const el = h('div', 'tf-atoast');
    el.setAttribute('role', 'status');
    const face = h('span', 'tf-mport tf-mport--tile');
    const has = info.defId ? setMonsterPortrait(face, info.defId, info.id ?? info.defId, info.depth ?? 1, 'tile') : false;
    const box = h('span', 'tf-atoast__face');
    box.hidden = !has;
    box.append(face);
    el.append(box, h('span', 'tf-atoast__text', info.text));
    this.els.set(last.key, el);
    this.layer.append(el);
    // Drop the elements of toasts that were pushed out.
    for (const [k, e] of this.els) {
      if (!this.stack.some((t) => t.key === k)) {
        e.remove();
        this.els.delete(k);
      }
    }
    window.setTimeout(() => {
      this.els.get(last.key)?.remove();
      this.els.delete(last.key);
      this.stack = this.stack.filter((t) => t.key !== last.key);
    }, TOAST_MS);
  }
}
