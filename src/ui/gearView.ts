import type { GearIntent, GearModel, ItemDef, VisualSpec } from '../core/types';
import { button, h, prettifyId } from './dom';
import { termify } from './glossary';
import { createIcon } from './icons';
import { itemImg } from './keyIcon';
import { inputText } from '../input/device';

/**
 * The hero's gear and pack, and the companion's collar: one rendering for the hub (between floors) and the
 * in-dungeon inventory. The owner re-renders when `rerender` is called and answers each `intent`.
 */

/** Magic items get a subtle rarity colour; mundane items stay plain. */
export function rarityClass(item: ItemDef | undefined): string {
  if (!item || item.magicBonus === undefined) return '';
  return ` tf-rar tf-rar--${item.rarity ?? 'common'}`;
}

export function iconForItem(item: ItemDef): string {
  if (item.icon) return item.icon;
  switch (item.kind) {
    case 'armor':
      return 'armor';
    case 'shield':
      return 'shield';
    case 'consumable':
      return 'potion';
    default:
      return 'melee';
  }
}

/** The glyph for an item row: its painted icon if it has one, else the line-drawn SVG. `px` is the painted size. */
export function itemGlyph(def: ItemDef | undefined, px = 36): Node {
  return (def && itemImg(def, px)) || createIcon(def ? iconForItem(def) : undefined);
}

export function itemStat(item: ItemDef): string {
  if (item.weapon) {
    const w = item.weapon;
    const props = w.properties.length ? ` · ${w.properties.map(prettifyId).join(', ')}` : '';
    return `${w.damage.dice} ${w.damage.type}${props}`;
  }
  if (item.armor) {
    const a = item.armor;
    const dex = a.dexCap === undefined ? ' + Dex' : a.dexCap === 0 ? '' : ` + Dex (max ${a.dexCap})`;
    return `${prettifyId(a.category)} armor · AC ${a.baseAc}${dex}`;
  }
  if (item.shieldBonus !== undefined) return `Shield · +${item.shieldBonus} AC`;
  if (item.consumable?.effect === 'heal') return `Restores ${item.consumable.dice} hit points`;
  if (item.consumable?.effect === 'scroll') return 'One casting, in a fight';
  if (item.consumable?.effect === 'rest') return 'A Short Rest at once';
  if (item.consumable?.effect === 'timed') return `Lasts ${item.consumable.fights} fight${item.consumable.fights === 1 ? '' : 's'}`;
  return '';
}

const TOME_LABEL: Record<string, string> = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };

export interface GearViewOptions {
  model: () => GearModel;
  intent: (i: GearIntent) => void;
  rerender: () => void;
  /** Where a companion-only item is put on, for the pack's hint ("in the Companion section", "below"). */
  collarWhere: string;
}

export class GearView {
  /** The quick slot waiting for a consumable to be picked. */
  private armedSlot: number | null = null;
  /** The tome whose "Read" is waiting for its yes (an inline question, so the keys and the focus stay in the pack). */
  private confirmRead: string | null = null;

  constructor(private readonly o: GearViewOptions) {}

  private figure: { canvas: HTMLCanvasElement; key: string; view?: { show(v: VisualSpec[]): Promise<void>; dispose(): void }; failed?: boolean } | null = null;

  /** The hero figure canvas (shared across re-renders); (re)draws the look of this character's gear and frees the GL context once the view is gone. */
  private figureCanvas(ch: GearModel['character']): HTMLCanvasElement {
    const fig = (this.figure ??= { canvas: h('canvas', 'tf-char-figure') as HTMLCanvasElement, key: '' });
    fig.canvas.setAttribute('aria-hidden', 'true');
    void (async () => {
      try {
        const { heroVisual, heroVisualKey } = await import('../game/heroLook');
        const state = { build: ch.build, equipped: ch.equipped };
        const key = heroVisualKey(state);
        if (fig.failed || key === fig.key || !fig.canvas.isConnected) return;
        fig.key = key;
        if (!fig.view) {
          const { HeroPreview } = await import('../render/heroPreview');
          const view = new HeroPreview(fig.canvas, { turntable: true, minDist: 3.6 });
          fig.view = { show: (v) => view.show(v), dispose: () => view.dispose() };
          // Free the GL context when the screen is gone (a re-render re-attaches the canvas within a moment).
          const watch = new MutationObserver(() => {
            if (fig.canvas.isConnected) return;
            window.setTimeout(() => {
              if (fig.canvas.isConnected || !fig.view) return;
              watch.disconnect();
              fig.view.dispose();
              fig.view = undefined;
              fig.key = '';
              this.figure = null;
            }, 1500);
          });
          watch.observe(document.body, { childList: true, subtree: true });
        }
        await fig.view.show([heroVisual(state)]);
      } catch (err) {
        console.warn('Hero figure unavailable', err);
        fig.failed = true;
      }
    })();
    return fig.canvas;
  }

  /** Stats, equipment, worn items, quick slots and the pack, appended to `into`. */
  character(into: HTMLElement, opts: { summary?: boolean; figure?: boolean } = {}): void {
    const model = this.o.model();
    const intent = this.o.intent;
    const ch = model.character;
    const sum = model.characterSummary;
    // Definitions come from the model; prettifying the id is only a last resort for a missing def.
    const nameOf = (id: string): string => model.items[id]?.name ?? prettifyId(id);

    const top = h('div', 'tf-char-top');
    const who = h('div', 'tf-char-who');
    who.append(
      h('div', 'tf-char-name', sum.name),
      h('div', 'tf-char-sub', `${sum.speciesName} ${sum.className} · Level ${ch.level}`),
    );
    const stats = h('div', 'tf-char-stats');
    const stat = (k: string, v: string): HTMLElement => {
      const e = h('div', 'tf-stat');
      e.append(h('span', 'tf-stat-v', v), h('span', 'tf-stat-k', k));
      return e;
    };
    stats.append(stat('HP', `${ch.hp}/${ch.maxHp}`), stat('AC', String(sum.ac)));
    top.append(who, stats);
    // The hub keeps its own always-visible summary, so its Gear tab leaves this block out.
    if (opts.summary !== false) into.append(top);
    // Stat tomes read: a quiet line, "Strength 22 (tome)".
    if (model.tomes && model.tomes.length > 0) {
      const line = h('p', 'tf-hint tf-tomes', model.tomes.map((t) => `${t.name} ${t.score} (tome${t.read > 1 ? ` ×${t.read}` : ''})`).join(' · '));
      line.dataset['key'] = 'tomes-read';
      into.append(line);
    }

    // Gifts of the shrines (src/rules/blessings.ts).
    if (sum.blessings && sum.blessings.length > 0) {
      into.append(h('h3', 'tf-sub-title', 'Blessings'));
      const bl = h('ul', 'tf-feat-list');
      for (const b of sum.blessings) {
        const li = h('li');
        li.append(h('strong', undefined, `${b.name}.`), document.createTextNode(` ${b.summary}`));
        bl.append(li);
      }
      into.append(bl);
    }
    // Feats taken at level-up: one short line each.
    if (sum.feats && sum.feats.length > 0) {
      into.append(h('h3', 'tf-sub-title', 'Feats'));
      const fl = h('ul', 'tf-feat-list');
      for (const f of sum.feats) {
        const li = h('li');
        li.append(h('strong', undefined, f.name), document.createTextNode(` ${f.summary}`));
        fl.append(li);
      }
      into.append(fl);
    }

    const worn = ch.worn;
    const notes = model.itemNotes;
    const eq = h('div', 'tf-equip');
    const slot = (label: string, id: string | undefined): HTMLElement => {
      const r = h('div', 'tf-equip-slot');
      const def = id ? model.items[id] : undefined;
      const img = def ? itemImg(def, 28) : null;
      const val = h('span', `tf-equip-v${id ? '' : ' is-empty'}`, id ? nameOf(id) : 'Empty');
      r.append(h('span', 'tf-equip-k', label));
      if (img) {
        const line = h('span', 'tf-equip-line');
        line.append(img, val);
        r.append(line);
      } else r.append(val);
      return r;
    };
    eq.append(
      slot('Main hand', ch.equipped.mainHand),
      slot('Off hand', ch.equipped.offHand),
      slot('Ranged', ch.equipped.ranged),
      slot('Armor', ch.equipped.armor),
    );
    if (opts.figure) {
      // The hero drawn in what they wear: one canvas kept across re-renders, redrawn when the look changes.
      const row = h('div', 'tf-equip-row');
      row.append(this.figureCanvas(ch), eq);
      into.append(row);
    } else into.append(eq);
    // Looks only: draw the hero with or without the helmet, hat or hood that comes with what they wear.
    const helm = model.helm;
    if (helm) {
      const label = h('label', 'tf-helm-switch');
      const box = h('input') as HTMLInputElement;
      box.type = 'checkbox';
      box.checked = helm.shown;
      box.dataset['key'] = 'show-helm';
      box.addEventListener('change', () => intent({ type: 'showHelm', show: box.checked }));
      label.append(box, document.createTextNode(`Show ${helm.kind}`), h('span', 'tf-hint', 'Looks only'));
      into.append(label);
    }

    // Worn magic items: shown once the game supplies item notes or worn data.
    if (notes || worn) {
      into.append(h('h3', 'tf-sub-title', 'Worn'));
      const weq = h('div', 'tf-equip tf-equip--worn');
      const SLOTS: [string, keyof NonNullable<typeof worn>][] = [
        ['Head', 'head'],
        ['Neck', 'neck'],
        ['Cloak', 'cloak'],
        ['Hands', 'hands'],
        ['Wrists', 'wrists'],
        ['Belt', 'belt'],
        ['Feet', 'feet'],
        ['Ring 1', 'ring'],
        ['Ring 2', 'ring2'],
      ];
      for (const [label, key] of SLOTS) weq.append(slot(label, worn?.[key]));
      into.append(weq);
    }

    // Quick slots: tap an empty slot, then a consumable in the pack; tap a filled slot to clear it.
    if (model.quickSlots) {
      const qs = model.quickSlots;
      into.append(h('h3', 'tf-sub-title', 'Quick slots'));
      const row = h('div', 'tf-quick');
      qs.forEach((q, i) => {
        const armed = this.armedSlot === i;
        const b = h('button', `tf-qslot${q ? ' is-filled' : ''}${armed ? ' is-armed' : ''}`);
        b.type = 'button';
        b.dataset['key'] = `qslot-${i}`;
        const def = q ? model.items[q.itemId] : undefined;
        const ic = h('span', 'tf-qslot-icon');
        ic.append(q && def ? itemGlyph(def, 28) : createIcon(q ? 'potion' : undefined));
        b.append(h('span', 'tf-qslot-num', String(i + 1)), ic);
        if (q) {
          b.append(h('span', 'tf-qslot-name', nameOf(q.itemId)), h('span', 'tf-qslot-count', `×${q.count}`));
          b.setAttribute('aria-label', inputText(`Quick slot ${i + 1}: ${nameOf(q.itemId)}, ${q.count}. Tap to clear.`));
        } else {
          b.append(h('span', 'tf-qslot-name is-empty', armed ? 'Pick below' : 'Empty'));
          b.setAttribute('aria-label', inputText(`Quick slot ${i + 1}, empty. Tap, then choose an item below.`));
        }
        b.addEventListener('click', () => {
          if (q) {
            this.armedSlot = null;
            intent({ type: 'setQuickSlot', slot: i, itemId: null });
          } else {
            this.armedSlot = armed ? null : i;
            this.o.rerender();
          }
        });
        row.append(b);
      });
      into.append(row);
      if (this.armedSlot !== null) into.append(h('p', 'tf-hint', `Choose a consumable below to put in slot ${this.armedSlot + 1}.`));
    }

    const invHead = h('div', 'tf-inv-head');
    invHead.append(h('h3', 'tf-sub-title', 'Inventory'));
    if (model.attunement) {
      const full = model.attunement.used >= model.attunement.limit;
      const chip = h('span', `tf-attune-count${full ? ' is-full' : ''}`, `Attunement ${model.attunement.used} / ${model.attunement.limit}`);
      chip.title = 'Some magic items need attunement. You can attune to a few at once.';
      invHead.append(chip);
      if (model.attuneNow === false) invHead.append(h('span', 'tf-hint', 'Attune during a rest.'));
      else if (model.restStep) invHead.append(h('span', 'tf-hint', 'Rest: choose up to 3 items to attune to.'));
    }
    into.append(invHead);
    const wornCount = (id: string): number =>
      [ch.equipped.mainHand, ch.equipped.offHand, ch.equipped.ranged, ch.equipped.armor, ...Object.values(worn ?? {})].filter((x) => x === id).length;
    if (ch.inventory.length === 0) {
      into.append(h('p', 'tf-hint', 'Your pack is empty.'));
    }
    const list = h('ul', 'tf-inv');
    for (const st of ch.inventory) {
      const def = model.items[st.itemId];
      const note = notes?.[st.itemId];
      const li = h('li', `tf-inv-row${rarityClass(def)}${note?.inert ? ' is-inert' : ''}`);
      li.dataset['item'] = st.itemId;
      const ic = h('span', 'tf-inv-icon');
      ic.append(itemGlyph(def));
      const info = h('span', 'tf-inv-info');
      info.append(h('span', 'tf-inv-name', `${nameOf(st.itemId)}${st.quantity > 1 ? ` ×${st.quantity}` : ''}`));
      if (def) info.append(h('span', 'tf-inv-desc', itemStat(def)));
      if (note && note.effects.length) {
        const ul = h('ul', 'tf-effects');
        for (const e of note.effects) {
          const li2 = h('li');
          li2.append(termify(e));
          ul.append(li2);
        }
        info.append(ul);
      }
      if (note?.inert) info.append(h('span', 'tf-inert', 'Not attuned: does nothing'));
      li.append(ic, info);
      const actions = h('span', 'tf-inv-actions');
      if (def?.companionOnly) {
        info.append(h('span', 'tf-inv-reason', `Worn by your companion — equip it ${this.o.collarWhere}`));
      } else if (def && def.kind !== 'consumable') {
        const n = wornCount(st.itemId);
        if (n > 0) actions.append(h('span', 'tf-tag', n > 1 ? `Equipped ×${n}` : 'Equipped'));
        if (n > 0 && notes) {
          const off = button('tf-btn tf-btn--small', 'Take off', () => intent({ type: 'unequip', itemId: st.itemId }), `Take off ${nameOf(st.itemId)}`);
          off.dataset['key'] = `unequip-${st.itemId}`;
          actions.append(off);
        }
        if (st.quantity > n) {
          const b = button('tf-btn tf-btn--small', 'Equip', () => intent({ type: 'equip', itemId: st.itemId }), `Equip ${nameOf(st.itemId)}`);
          b.dataset['key'] = `equip-${st.itemId}`;
          if (note && !note.canEquip) {
            b.disabled = true;
            if (note.reason) info.append(h('span', 'tf-inv-reason', note.reason));
          }
          actions.append(b);
        }
        if (note?.needsAttunement) {
          const at = note.attuned
            ? button('tf-btn tf-btn--small', 'End attunement', () => intent({ type: 'unattune', itemId: st.itemId }), `End attunement with ${nameOf(st.itemId)}`)
            : button('tf-btn tf-btn--small tf-btn--accent', 'Attune', () => intent({ type: 'attune', itemId: st.itemId }), `Attune to ${nameOf(st.itemId)}`);
          at.dataset['key'] = `attune-${st.itemId}`;
          if (model.attuneNow === false) {
            at.disabled = true;
            info.append(h('span', 'tf-inv-reason', 'Attune during a rest.'));
          } else if (!note.attuned && !note.canAttune) {
            at.disabled = true;
            info.append(h('span', 'tf-inv-reason', 'Attunement is full: end another first.'));
          }
          actions.append(at);
        }
      } else if (def && note?.quickable && this.armedSlot !== null) {
        const slotNo = this.armedSlot;
        const put = button('tf-btn tf-btn--small tf-btn--primary', `Put in slot ${slotNo + 1}`, () => {
          this.armedSlot = null;
          intent({ type: 'setQuickSlot', slot: slotNo, itemId: st.itemId });
        });
        put.dataset['key'] = `put-${st.itemId}`;
        actions.append(put);
      }
      if (def?.tome) {
        const label = TOME_LABEL[def.tome];
        if (this.confirmRead === st.itemId) {
          info.append(h('span', 'tf-inv-reason', `Read the ${def.name}? +2 ${label}.`));
          const yes = button('tf-btn tf-btn--small tf-btn--accent', 'Read it', () => {
            this.confirmRead = null;
            intent({ type: 'read', itemId: st.itemId });
          }, `Read the ${def.name}: +2 ${label}`);
          yes.dataset['key'] = `read-yes-${st.itemId}`;
          const no = button('tf-btn tf-btn--small', 'Not now', () => {
            this.confirmRead = null;
            this.o.rerender();
          });
          no.dataset['key'] = `read-no-${st.itemId}`;
          actions.append(yes, no);
        } else {
          const read = button('tf-btn tf-btn--small tf-btn--accent', 'Read', () => {
            this.confirmRead = st.itemId;
            this.o.rerender();
          }, `Read ${def.name}`);
          read.dataset['key'] = `read-${st.itemId}`;
          actions.append(read);
        }
      }
      if (def?.consumable && def.consumable.effect !== 'scroll' && model.canDrink) {
        const heal = def.consumable.effect === 'heal';
        const drink = button('tf-btn tf-btn--small tf-btn--accent', 'Drink', () => intent({ type: 'drink', itemId: st.itemId }), `Drink ${nameOf(st.itemId)}`);
        drink.dataset['key'] = `drink-${st.itemId}`;
        if (heal && ch.hp >= ch.maxHp) {
          drink.disabled = true;
          drink.title = 'Already at full health';
        }
        actions.append(drink);
      }
      if (actions.childElementCount) li.append(actions);
      list.append(li);
    }
    into.append(list);
  }

  /** The collar the companion wears (with a button to take it off) and the collars in the pack it could wear instead; null without a companion. */
  collar(): HTMLElement | null {
    const model = this.o.model();
    const co = model.companion;
    if (!co) return null;
    const box = h('div', 'tf-collar');
    box.dataset['key'] = 'companion-collar';
    box.append(h('h3', 'tf-sub-title', 'Collar'));
    const worn = co.collar ? model.items[co.collar] : undefined;
    const row = h('div', 'tf-collar-row');
    if (worn) {
      const ic = h('span', 'tf-inv-icon');
      ic.append(itemGlyph(worn));
      const info = h('span', 'tf-inv-info');
      info.append(h('span', 'tf-inv-name', worn.name), h('span', 'tf-inv-desc', itemStat(worn)));
      const ul = h('ul', 'tf-effects');
      for (const e of model.itemNotes?.[worn.id]?.effects ?? [worn.description]) ul.append(h('li', undefined, e));
      info.append(ul);
      const off = button('tf-btn tf-btn--small', 'Take off', () => this.o.intent({ type: 'removeCollar' }), `Take the ${worn.name} off ${co.name}`);
      off.dataset['key'] = 'collar-remove';
      row.append(ic, info, off);
    } else {
      row.append(h('span', 'tf-hint', 'No collar. Find a Collar of Protection in a chest.'));
    }
    box.append(row);
    if (co.dispersed) box.append(h('p', 'tf-hint', `${co.name} is away until your next long rest; a collar put on now is worn on its return.`));
    const spare = model.character.inventory.filter((st) => st.quantity > 0 && model.items[st.itemId]?.companionOnly);
    if (spare.length > 0) {
      box.append(h('p', 'tf-hint', worn ? 'In your pack (equipping swaps the current collar):' : 'In your pack:'));
      const list = h('ul', 'tf-inv');
      for (const st of spare) {
        const def = model.items[st.itemId] as ItemDef;
        const li = h('li', `tf-inv-row${rarityClass(def)}`);
        li.dataset['item'] = st.itemId;
        const ic = h('span', 'tf-inv-icon');
        ic.append(itemGlyph(def));
        const info = h('span', 'tf-inv-info');
        info.append(h('span', 'tf-inv-name', `${def.name}${st.quantity > 1 ? ` ×${st.quantity}` : ''}`), h('span', 'tf-inv-desc', itemStat(def)));
        const actions = h('span', 'tf-inv-actions');
        const b = button('tf-btn tf-btn--small tf-btn--accent', 'Equip on companion', () => this.o.intent({ type: 'equipCollar', itemId: st.itemId }), `Put ${def.name} on ${co.name}`);
        b.dataset['key'] = `collar-equip-${st.itemId}`;
        actions.append(b);
        li.append(ic, info, actions);
        list.append(li);
      }
      box.append(list);
    }
    return box;
  }
}
