/**
 * The reward preview: the chest's main reward as its painted icon darkened to a silhouette with a plain caption; when the lock is
 * solved it lights up (a short reveal; none with reduced motion). A gold grade also reveals the one extra reward gold adds.
 */
import type { ItemDef, PuzzleGrade, PuzzlePreview, PuzzlePrize } from '../../core/types';
import { GOLD_ICONS, itemIconFor, itemIconUrl } from '../itemIcons';
import type { ItemIconName } from '../itemIcons';
import { h, reducedMotion } from './util';

/** Items with no painted icon keep a generic one of their kind. */
function genericIcon(item: ItemDef): ItemIconName {
  switch (item.kind) {
    case 'consumable':
      return 'potion_tonic';
    case 'wondrous':
      return 'scarab';
    case 'weapon':
      return 'longsword';
    case 'armor':
      return 'chain_mail';
    case 'shield':
      return 'shield_heater';
  }
}

/** The icon of a prize: its item's, or gold (a pouch for a big purse). */
export function prizeIcon(p: PuzzlePrize, goldAmount = 0): ItemIconName {
  if (p.item) return itemIconFor(p.item) ?? genericIcon(p.item);
  return goldAmount >= 150 ? GOLD_ICONS[1] : GOLD_ICONS[0];
}

export interface PrizeView {
  el: HTMLElement;
  /** The lock opened with `grade`: light up what that grade really pays. */
  reveal(grade: PuzzleGrade, solved: boolean): void;
}

function slot(p: PuzzlePrize, cls: string, goldAmount: number, hidden: boolean): { el: HTMLElement; box: HTMLElement; img: HTMLImageElement | null; cap: HTMLElement } {
  const el = h('div', `tf-pz-prize-slot ${cls}`);
  const box = h('div', 'tf-pz-prize-box');
  let img: HTMLImageElement | null = null;
  if (hidden) {
    box.classList.add('is-unknown');
    box.appendChild(h('span', 'tf-pz-prize-q', '?'));
  } else {
    img = document.createElement('img');
    img.className = 'tf-pz-prize-img';
    img.alt = '';
    img.width = 56;
    img.height = 56;
    img.decoding = 'async';
    img.loading = 'lazy';
    img.draggable = false;
    img.src = itemIconUrl(prizeIcon(p, goldAmount));
    box.appendChild(img);
  }
  const cap = h('span', 'tf-pz-prize-cap', hidden ? 'A hidden extra' : p.noun);
  el.append(box, cap);
  return { el, box, img, cap };
}

export function buildPrize(preview: PuzzlePreview): PrizeView {
  const goldAmount = preview.gold;
  const el = h('div', 'tf-pz-prize');
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', 'Reward behind the lock');
  const main = slot(preview.main, 'tf-pz-prize-main', goldAmount, false);
  main.box.classList.add('is-dark');
  el.appendChild(main.el);
  const bonus = preview.bonus ? slot(preview.bonus, 'tf-pz-prize-bonus', goldAmount, true) : null;
  if (bonus) el.appendChild(bonus.el);
  // The silhouette is decoration: its words say what is hidden.
  main.cap.setAttribute('aria-label', `Behind the lock: ${preview.main.noun.toLowerCase()}`);

  let done = false;
  return {
    el,
    reveal(grade, solved) {
      if (done) return;
      done = true;
      const g = preview.grants[grade];
      const calm = reducedMotion();
      const light = (s: ReturnType<typeof slot>, p: PuzzlePrize): void => {
        s.box.classList.remove('is-dark', 'is-unknown');
        s.box.classList.add('is-lit');
        if (!calm) s.box.classList.add('is-reveal');
        if (s.box.firstElementChild?.classList.contains('tf-pz-prize-q') || !s.img) {
          // The hidden extra: its icon appears now.
          s.box.replaceChildren();
          const img = document.createElement('img');
          img.className = 'tf-pz-prize-img';
          img.alt = '';
          img.width = 56;
          img.height = 56;
          img.draggable = false;
          img.src = itemIconUrl(prizeIcon(p, goldAmount));
          s.box.appendChild(img);
        }
        s.cap.textContent = p.item ? p.item.name : p.noun;
      };
      if (solved && g.main) light(main, preview.main);
      else {
        main.box.classList.add('is-missed');
        if (solved) main.cap.textContent = 'Slipped away';
      }
      if (bonus && preview.bonus) {
        if (solved && g.bonus) light(bonus, preview.bonus);
        else bonus.box.classList.add('is-missed');
      }
    },
  };
}
