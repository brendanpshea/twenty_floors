import { h } from './dom';

/** Drifting embers (still, with reduced motion). */
export function emberLayer(): HTMLElement {
  const embers = h('div', 'tf-embers');
  for (let i = 0; i < 14; i++) {
    const e = h('span', 'tf-ember');
    e.style.setProperty('--x', `${(i * 37 + 11) % 100}%`);
    e.style.setProperty('--d', `${7 + ((i * 5) % 9)}s`);
    e.style.setProperty('--delay', `${-((i * 3) % 11)}s`);
    e.style.setProperty('--s', `${2 + (i % 3)}px`);
    embers.append(e);
  }
  return embers;
}
