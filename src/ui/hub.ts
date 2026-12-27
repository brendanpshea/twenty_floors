import type { Ability, ChoiceSlot, FeatOffer, GearIntent, GearModel, HubIntent, HubModel } from '../core/types';
import { COMPANION_NAME_MAX } from '../core/types';
import { button, clear, h, prettifyId, rebuildPreserving } from './dom';
import { termify } from './glossary';
import { GearView, itemGlyph, itemStat, rarityClass } from './gearView';
import { createIcon } from './icons';
import { isSpellChoice, spellIconEl } from './spellIcons';
import { companionPortraitBase, loadAtlas, portraitEl } from './portraits';
import { inputText } from '../input/device';
import { HUB_TAB_LABEL, hubDots, hubTabForKey, hubTabs, initialHubTab, loadHubTab, saveHubTab, unseenGear, validHubTab } from './hubTabs';
import type { HubTabId } from './hubTabs';

/** Pack items the player has looked at in a Gear tab, kept across hub visits in this session so the dot means "found since". */
const seenGear = new Set<string>();

/** Two panes (shop and pack side by side) when the screen is wide and tall enough to show both without scrolling to reach the shop. */
const WIDE = '(min-width: 1100px) and (min-height: 640px)';
function isWide(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia(WIDE).matches;
  } catch {
    return false;
  }
}

export function buildHub(
  initial: HubModel,
  send: (intent: HubIntent) => HubModel,
  done: () => void,
): HTMLElement {
  let model = initial;
  let picks: Record<string, string> = {};
  let pickFor = -1;
  /** Which tab an ability score / feat slot shows (default: the one the current pick is on, else ability scores). */
  const tabs: Record<string, 'asi' | 'feat'> = {};
  let finished = false;
  let showAll = false;
  const expanded = new Set<string>();
  /** Companion cards with their Details open. */
  const compDetails = new Set<string>();
  /** The open section, and what is waiting for a Confirm (a smith upgrade by its key, a sale of something in use by its item id). */
  let tab: HubTabId = initialHubTab(initial, loadHubTab());
  let pendingUpgrade: string | null = null;
  let pendingSell: string | null = null;

  const root = h('div', 'tf-screen tf-screen--hub');
  const frame = h('div', 'tf-hub');
  const head = h('header', 'tf-hub-head');
  const body = h('main', 'tf-hub-body');
  const foot = h('footer', 'tf-hub-foot');
  frame.append(head, body, foot);
  root.append(frame);

  function intent(i: HubIntent): void {
    if (finished) return;
    model = send(i);
    render();
  }

  /** The hub's model as the shared pack view reads it (the companion's collar rides on the companion block). */
  function gearOf(): GearModel {
    const co = model.companions;
    const chosen = co?.options.find((c) => c.id === co.chosenId);
    const g: GearModel = { ...model };
    if (chosen) {
      g.companion = { name: model.companionName ?? chosen.name, species: chosen.name, dispersed: false, ...(model.companionCollar ? { collar: model.companionCollar } : {}) };
    }
    return g;
  }
  const gear = new GearView({ model: gearOf, intent: (i: GearIntent) => { if (i.type !== 'drink') intent(i); }, rerender: () => render(), collarWhere: 'in the Companion section' });

  /** Title on the left, a compact character summary (who, HP, AC, gold) on the right: always visible. */
  function renderHead(): void {
    clear(head);
    const t = h('div', 'tf-hub-titles');
    t.append(h('h1', 'tf-hub-title', 'A Moment of Rest'), h('p', 'tf-hub-sub', `Before floor ${model.nextDepth}`));
    const ch = model.character;
    const sum = model.characterSummary;
    const who = h('div', 'tf-hub-who');
    who.append(h('span', 'tf-hub-who-name', sum.name), h('span', 'tf-hub-who-sub', `${sum.speciesName} ${sum.className} \u00b7 Lv ${ch.level}`));
    const chips = h('div', 'tf-hub-chips');
    const chip = (k: string, v: string, cls = ''): HTMLElement => {
      const e = h('span', `tf-hub-chip ${cls}`.trim());
      e.append(h('span', 'tf-hub-chip-k', k), h('span', 'tf-hub-chip-v', v));
      return e;
    };
    const gold = chip('', String(ch.gold), 'tf-gold');
    gold.setAttribute('aria-label', `${ch.gold} gold`);
    gold.prepend(createIcon('coin', 'tf-icon tf-gold-icon'));
    gold.querySelector('.tf-hub-chip-k')?.remove();
    chips.append(chip('HP', `${ch.hp}/${ch.maxHp}`), chip('AC', String(sum.ac)), gold);
    const card = h('div', 'tf-hub-summary');
    card.append(who, chips);
    head.append(t, card);
  }

  function section(title: string, cls = ''): { el: HTMLElement; body: HTMLElement } {
    const el = h('section', `tf-panel tf-hub-sec ${cls}`.trim());
    el.append(h('h2', 'tf-panel-title', title));
    const b = h('div', 'tf-hub-sec-body');
    el.append(b);
    return { el, body: b };
  }

  /** A keeper's portrait in the header of a merchant section. */
  function withKeeper(s: { el: HTMLElement }, id: string, label: string): void {
    const title = s.el.querySelector('.tf-panel-title');
    if (!title) return;
    // The idle warm-up (main.ts) may not have run yet when the hub opens, and the dev preview never runs it: ask now (a no-op if started).
    void loadAtlas('core');
    title.classList.add('tf-panel-title--keeper');
    title.prepend(portraitEl(id, 44, { round: true, label }));
  }

  type Taken = (slot: ChoiceSlot, optionId: string) => 'above' | 'below' | null;

  /** Up to six options: cards. */
  function cardPicker(slot: ChoiceSlot, taken: Taken): HTMLElement {
    const g = h('div', 'tf-cards tf-cards--compact');
    g.setAttribute('role', 'radiogroup');
    g.setAttribute('aria-label', slot.name);
    const isSpellSlot = isSpellChoice(slot);
    for (const o of slot.options) {
      const on = picks[slot.key] === o.id;
      const where = taken(slot, o.id);
      const c = h('button', `tf-card${on ? ' is-selected' : ''}${where ? ' is-taken' : ''}`);
      c.type = 'button';
      c.setAttribute('role', 'radio');
      c.setAttribute('aria-checked', String(on));
      if (where) c.setAttribute('aria-disabled', 'true');
      c.dataset['key'] = `lu-${slot.key}-${o.id}`;
      const hd = h('div', 'tf-card-head');
      const tick = h('span', 'tf-card-tick');
      tick.append(createIcon('check'));
      const ico = isSpellSlot ? spellIconEl(o.id, 'tf-spell-icon--card') : null;
      if (ico) hd.append(ico);
      hd.append(h('span', 'tf-card-title', o.name), tick);
      const dsc = h('p', 'tf-card-desc');
      dsc.append(termify(o.description));
      c.append(hd, dsc);
      if (where) c.append(h('div', 'tf-card-note', `Chosen ${where}`));
      c.addEventListener('click', () => {
        if (where) return;
        picks[slot.key] = o.id;
        render();
      });
      g.append(c);
    }
    return g;
  }

  /** More than six options: a searchable, scrollable list of 44 px rows with the chosen option described below. */
  function listPicker(slot: ChoiceSlot, taken: Taken): HTMLElement {
    const wrap = h('div', 'tf-picker');
    const rows: { el: HTMLButtonElement; name: string }[] = [];
    const isSpellSlot = isSpellChoice(slot);
    if (slot.options.length > 12) {
      const input = h('input', 'tf-input tf-picker-search');
      input.type = 'search';
      input.placeholder = `Search ${slot.options.length} options`;
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.setAttribute('aria-label', `Search ${slot.name}`);
      input.dataset['key'] = `lu-search-${slot.key}`;
      input.addEventListener('input', () => {
        const q = input.value.trim().toLowerCase();
        let shown = 0;
        for (const r of rows) {
          const match = q === '' || r.name.includes(q);
          r.el.hidden = !match;
          if (match) shown++;
        }
        empty.hidden = shown > 0;
      });
      wrap.append(input);
    }
    const list = h('div', 'tf-picker-list');
    list.setAttribute('role', 'radiogroup');
    list.setAttribute('aria-label', slot.name);
    const empty = h('div', 'tf-hint tf-picker-empty', 'No matches.');
    empty.hidden = true;
    for (const o of slot.options) {
      const on = picks[slot.key] === o.id;
      const where = taken(slot, o.id);
      const r = h('button', `tf-picker-row${on ? ' is-selected' : ''}${where ? ' is-taken' : ''}`);
      r.type = 'button';
      r.setAttribute('role', 'radio');
      r.setAttribute('aria-checked', String(on));
      if (where) r.setAttribute('aria-disabled', 'true');
      r.dataset['key'] = `lu-${slot.key}-${o.id}`;
      const tick = h('span', 'tf-picker-tick');
      tick.append(createIcon('check'));
      const nameBox = h('span', 'tf-picker-label');
      const ico = isSpellSlot ? spellIconEl(o.id, 'tf-spell-icon--row') : null;
      if (ico) nameBox.append(ico);
      nameBox.append(h('span', 'tf-picker-name', o.name));
      r.append(nameBox, where ? h('span', 'tf-picker-note', `Chosen ${where}`) : tick);
      r.addEventListener('click', () => {
        if (where) return;
        picks[slot.key] = o.id;
        render();
      });
      list.append(r);
      rows.push({ el: r, name: o.name.toLowerCase() });
    }
    list.append(empty);
    wrap.append(list);
    const chosen = slot.options.find((o) => o.id === picks[slot.key]);
    const pdesc = h('div', `tf-picker-desc${chosen ? '' : ' is-empty'}`);
    pdesc.append(chosen ? termify(chosen.description) : document.createTextNode('Select an option to read it.'));
    wrap.append(pdesc);
    // Bring the chosen row into view after a re-render.
    queueMicrotask(() => {
      const sel = list.querySelector<HTMLElement>('.is-selected');
      if (sel) list.scrollTop = Math.max(0, sel.offsetTop - list.clientHeight / 2 + sel.offsetHeight / 2);
    });
    return wrap;
  }

  const abShort = (a: Ability): string => a.charAt(0).toUpperCase() + a.slice(1);
  const FEAT_PREFIX = 'feat:';
  const pickedFeat = (slot: ChoiceSlot): FeatOffer | undefined => (picks[slot.key]?.startsWith(FEAT_PREFIX) ? slot.feats?.find((f) => FEAT_PREFIX + f.id === picks[slot.key]) : undefined);

  /** Take a feat: its ability (the first allowed) and sub-choices start filled, so the pick is complete at once. */
  function chooseFeat(slot: ChoiceSlot, offer: FeatOffer): void {
    clearFollowUps(slot);
    picks[slot.key] = FEAT_PREFIX + offer.id;
    if (offer.abilityKey && offer.abilityOptions?.[0]) picks[offer.abilityKey] = offer.abilityOptions[0];
    for (const sub of offer.slots ?? []) {
      const used = (offer.slots ?? []).filter((x) => x.group && x.group === sub.group && picks[x.key] !== undefined).map((x) => picks[x.key]);
      const first = sub.options.find((o) => !used.includes(o.id)) ?? sub.options[0];
      if (first) picks[sub.key] = first.id;
    }
    render();
  }

  /** Forget the follow-up picks of every feat in a slot (the player switched to another feat or to the ability scores). */
  function clearFollowUps(slot: ChoiceSlot): void {
    for (const f of slot.feats ?? []) {
      if (f.abilityKey) delete picks[f.abilityKey];
      for (const sub of f.slots ?? []) delete picks[sub.key];
    }
  }

  /** Whether a slot is fully chosen: an option, or a feat with its ability and sub-choices. */
  function slotDone(slot: ChoiceSlot): boolean {
    if (picks[slot.key] === undefined) return false;
    const feat = pickedFeat(slot);
    if (!feat) return true;
    if (feat.abilityKey && feat.abilityOptions && !feat.abilityOptions.includes(picks[feat.abilityKey] as Ability)) return false;
    return (feat.slots ?? []).every((s) => picks[s.key] !== undefined);
  }

  /** The feats as compact cards: name, one line, a "+1 Dex" chip, "Suggested"; the follow-up choice shows inline under the chosen card. */
  function featPicker(slot: ChoiceSlot): HTMLElement {
    const g = h('div', 'tf-cards tf-cards--compact tf-feats');
    g.setAttribute('role', 'radiogroup');
    g.setAttribute('aria-label', 'Feats');
    for (const o of slot.feats ?? []) {
      const on = picks[slot.key] === FEAT_PREFIX + o.id;
      const c = h('div', `tf-card tf-feat${on ? ' is-selected' : ''}${o.disabled ? ' is-taken' : ''}`);
      c.setAttribute('role', 'radio');
      c.setAttribute('aria-checked', String(on));
      if (o.disabled) c.setAttribute('aria-disabled', 'true');
      else c.tabIndex = 0;
      c.dataset['key'] = `lu-${slot.key}-feat-${o.id}`;
      const hd = h('div', 'tf-card-head');
      const tick = h('span', 'tf-card-tick');
      tick.append(createIcon('check'));
      hd.append(h('span', 'tf-card-title', o.name), tick);
      const chips = h('div', 'tf-feat-chips');
      if (o.suggested) chips.append(h('span', 'tf-tag tf-feat-sug', 'Suggested'));
      if (o.abilityOptions && !o.abilityLabel) chips.append(h('span', 'tf-chip tf-feat-plus', `+1 ${o.abilityOptions.map(abShort).join(' / ')}`));
      const dsc = h('p', 'tf-card-desc');
      dsc.append(termify(o.summary));
      c.append(hd, dsc);
      if (chips.childElementCount) c.append(chips);
      if (o.disabled) c.append(h('div', 'tf-card-note', o.disabled));
      if (on) {
        // The small follow-up choices: which ability gets the +1 (or the save), and the sub-choices of the feat.
        if (o.abilityKey && o.abilityOptions && (o.abilityOptions.length > 1 || o.abilityLabel)) {
          const row = h('div', 'tf-feat-follow');
          row.append(h('span', 'tf-feat-label', o.abilityLabel ?? '+1 to'));
          for (const a of o.abilityOptions) {
            const sel = picks[o.abilityKey] === a;
            const b = h('button', `tf-chip tf-feat-pick${sel ? ' is-selected' : ''}`, o.abilityLabel ? `${abShort(a)} save, +1 ${abShort(a)}` : abShort(a));
            b.type = 'button';
            b.setAttribute('aria-pressed', String(sel));
            b.dataset['key'] = `lu-${o.abilityKey}-${a}`;
            const key = o.abilityKey;
            b.addEventListener('click', (e) => {
              e.stopPropagation();
              picks[key] = a;
              render();
            });
            row.append(b);
          }
          c.append(row);
        }
        for (const sub of o.slots ?? []) {
          const row = h('label', 'tf-feat-follow');
          row.append(h('span', 'tf-feat-label', sub.name));
          const sel = h('select', 'tf-input tf-feat-select');
          sel.dataset['key'] = `lu-${sub.key}`;
          for (const opt of sub.options) {
            const taken = sub.group && (o.slots ?? []).some((x) => x !== sub && x.group === sub.group && picks[x.key] === opt.id);
            const el = h('option', undefined, opt.name);
            el.value = opt.id;
            if (taken) el.disabled = true;
            if (picks[sub.key] === opt.id) el.selected = true;
            sel.append(el);
          }
          sel.addEventListener('click', (e) => e.stopPropagation());
          sel.addEventListener('change', () => {
            picks[sub.key] = sel.value;
            render();
          });
          row.append(sel);
          c.append(row);
        }
      }
      const pick = (): void => {
        if (o.disabled || on) return;
        chooseFeat(slot, o);
      };
      c.addEventListener('click', pick);
      c.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          pick();
        }
      });
      g.append(c);
    }
    return g;
  }

  /** An ability score / feat slot: two tabs, "Ability scores" (the picker) and "Feats". */
  function asiOrFeatPicker(slot: ChoiceSlot, taken: Taken): HTMLElement {
    const wrap = h('div', 'tf-asifeat');
    const tab = tabs[slot.key] ?? (pickedFeat(slot) ? 'feat' : 'asi');
    const bar = h('div', 'tf-tabs');
    bar.setAttribute('role', 'tablist');
    for (const [id, label] of [['asi', 'Ability scores'], ['feat', 'Feats']] as const) {
      const b = h('button', `tf-tab${tab === id ? ' is-selected' : ''}`, label);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(tab === id));
      b.dataset['key'] = `lu-tab-${slot.key}-${id}`;
      b.addEventListener('click', () => {
        tabs[slot.key] = id;
        render();
      });
      bar.append(b);
    }
    wrap.append(bar);
    if (tab === 'feat') wrap.append(featPicker(slot));
    else if (slot.options.length === 0) wrap.append(h('p', 'tf-hint', 'Every ability score is at 20. Take a feat.'));
    else {
      // Choosing an ability score drops a feat pick and its follow-ups (the picker below sets picks[slot.key] itself).
      if (pickedFeat(slot)) {
        clearFollowUps(slot);
        delete picks[slot.key];
      }
      wrap.append(slot.options.length > 6 ? listPicker(slot, taken) : cardPicker(slot, taken));
    }
    return wrap;
  }

  function levelUpSection(): HTMLElement | null {
    const lu = model.levelUp;
    if (!lu) return null;
    if (pickFor !== lu.toLevel) {
      pickFor = lu.toLevel;
      picks = {};
    }
    const s = section('Level Up', 'tf-levelup');
    const top = h('div', 'tf-lu-top');
    const lv = h('div', 'tf-lu-levels');
    lv.append(h('span', 'tf-lu-from', `Level ${lu.fromLevel}`), createIcon('up', 'tf-icon tf-lu-arrow'), h('span', 'tf-lu-to', `Level ${lu.toLevel}`));
    top.append(lv, h('span', 'tf-lu-hp', `+${lu.hpGain} max HP`));
    s.body.append(top);
    if (lu.featureSummaries.length) {
      const ul = h('ul', 'tf-card-list');
      for (const f of lu.featureSummaries) {
        const li = h('li');
        li.append(termify(f));
        ul.append(li);
      }
      s.body.append(ul);
    }
    const slots = lu.choices;
    const taken = (slot: ChoiceSlot, optionId: string): 'above' | 'below' | null => {
      if (!slot.group) return null;
      const idx = slots.indexOf(slot);
      for (let i = 0; i < slots.length; i++) {
        const o = slots[i];
        if (!o || o === slot || o.group !== slot.group) continue;
        if (picks[o.key] === optionId) return i < idx ? 'above' : 'below';
      }
      return null;
    };
    for (const slot of slots) {
      const grp = h('div', 'tf-lu-choice');
      const head = h('div', 'tf-lu-choice-head');
      const feat = pickedFeat(slot);
      const chosen = feat ?? slot.options.find((o) => o.id === picks[slot.key]);
      head.append(h('h3', 'tf-sub-title', slot.name));
      head.append(h('span', `tf-lu-status${chosen && slotDone(slot) ? ' is-done' : ''}`, chosen ? chosen.name : 'Choose one'));
      grp.append(head);
      if (slot.feats) grp.append(asiOrFeatPicker(slot, taken));
      else if (slot.options.length > 6) grp.append(listPicker(slot, taken));
      else grp.append(cardPicker(slot, taken));
      s.body.append(grp);
    }
    const missing = lu.choices.filter((c) => !slotDone(c));
    const ready = missing.length === 0;
    const confirm = button('tf-btn tf-btn--primary', 'Confirm Level Up', () => {
      intent({ type: 'confirmLevelUp', choices: { ...picks } });
    });
    confirm.dataset['key'] = 'confirm-levelup';
    confirm.disabled = !ready;
    s.body.append(confirm);
    if (!ready) s.body.append(h('p', 'tf-hint', `Still to choose: ${missing.map((c) => c.name).join(', ')}.`));
    return s.el;
  }

  const ROLE: Record<string, string> = { healer: 'Healer', blaster: 'Blaster', skirmisher: 'Skirmisher' };

  function companionSection(): HTMLElement | null {
    const co = model.companions;
    if (!co) return null;
    const s = section('Companion', 'tf-comp-sec');
    s.body.append(
      h(
        'p',
        'tf-hint',
        co.chosenId === null
          ? 'Pick a companion. You can swap at any hub.'
          : inputText('Tap another card to swap. It joins next floor.'),
      ),
    );
    const chosen = co.options.find((c) => c.id === co.chosenId);
    if (chosen) s.body.append(companionNameField(chosen.name));
    const collar = chosen ? gear.collar() : null;
    if (collar) s.body.append(collar);
    const g = h('div', 'tf-cards tf-cards--compact tf-comp-cards');
    g.setAttribute('role', 'radiogroup');
    g.setAttribute('aria-label', 'Companion');
    for (const c of co.options) {
      const on = c.id === co.chosenId;
      const open = compDetails.has(c.id);
      const wrap = h('div', `tf-card tf-comp-card${on ? ' is-selected' : ''}`);
      const pick = h('button', 'tf-comp-pick');
      pick.type = 'button';
      pick.setAttribute('role', 'radio');
      pick.setAttribute('aria-checked', String(on));
      pick.dataset['key'] = `companion-${c.id}`;
      pick.title = `${c.name}: ${c.summaries.join(' ')}`;
      const hd = h('div', 'tf-card-head');
      const glyph = h('span', 'tf-card-glyph tf-comp-glyph');
      const face = companionPortraitBase(c.id);
      if (face) {
        glyph.classList.add('has-face');
        glyph.append(portraitEl(face, 40, { round: true }));
      }
      else glyph.append(createIcon(`role-${c.role}`));
      const tick = h('span', 'tf-card-tick');
      tick.append(createIcon('check'));
      const given = on ? model.companionName : undefined;
      hd.append(glyph, h('span', 'tf-card-title', given ? `${given} (${c.name})` : c.name), tick);
      const chips = h('div', 'tf-comp-chips');
      chips.append(
        h('span', 'tf-comp-chip tf-comp-chip--role', ROLE[c.role] ?? c.role),
        h('span', 'tf-comp-chip', `HP ${c.maxHp}`),
        h('span', 'tf-comp-chip', `AC ${c.ac}`),
        h('span', 'tf-comp-chip tf-comp-chip--sig', c.signature),
      );
      pick.append(hd, chips, h('p', 'tf-card-desc', c.blurb));
      pick.addEventListener('click', () => {
        if (!on) intent({ type: 'chooseCompanion', id: c.id });
      });
      const toggle = h('button', 'tf-comp-toggle', open ? 'Hide details' : 'Details');
      toggle.type = 'button';
      toggle.setAttribute('aria-expanded', String(open));
      toggle.dataset['key'] = `companion-details-${c.id}`;
      toggle.addEventListener('click', () => {
        if (open) compDetails.delete(c.id);
        else compDetails.add(c.id);
        render();
      });
      wrap.append(pick, toggle);
      if (open) {
        const det = h('div', 'tf-comp-details');
        det.append(h('p', 'tf-card-desc', c.description));
        if (c.summaries.length) {
          const ul = h('ul', 'tf-card-list');
          for (const t of c.summaries) ul.append(h('li', undefined, t));
          det.append(ul);
        }
        if (c.nextUnlock) det.append(h('div', 'tf-card-feat', `At level ${c.nextUnlock.level}: ${c.nextUnlock.summary}`));
        wrap.append(det);
      }
      g.append(wrap);
    }
    s.body.append(g);
    return s.el;
  }

  /**
   * The chosen companion's name. Sent on change (blur or Enter) without a re-render, so a click on Descend that
   * blurs the field still lands on its button; the field then shows the name as the game cleaned it.
   */
  function companionNameField(species: string): HTMLElement {
    const row = h('div', 'tf-comp-naming');
    const id = 'tf-comp-name-input';
    const label = h('label', 'tf-comp-naming-label', 'Name');
    label.htmlFor = id;
    const input = h('input', 'tf-input');
    input.id = id;
    input.type = 'text';
    input.maxLength = COMPANION_NAME_MAX;
    input.placeholder = species;
    input.value = model.companionName ?? '';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.dataset['key'] = 'companion-name';
    input.setAttribute('aria-label', 'Companion name');
    input.setAttribute('aria-describedby', `${id}-hint`);
    const commit = (): void => {
      if (finished) return;
      model = send({ type: 'nameCompanion', name: input.value });
      input.value = model.companionName ?? '';
      const title = root.querySelector<HTMLElement>(`[data-key="companion-${CSS.escape(model.companions?.chosenId ?? '')}"] .tf-card-title`);
      if (title) title.textContent = model.companionName ? `${model.companionName} (${species})` : species;
    };
    input.addEventListener('change', commit);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commit();
      }
    });
    const hint = h('span', 'tf-comp-naming-hint', `Blank: it goes by ${species}.`);
    hint.id = `${id}-hint`;
    row.append(label, input, hint);
    return row;
  }

  function gearSection(): HTMLElement {
    const s = section('Gear and pack');
    gear.character(s.body, { summary: false, figure: true });
    return s.el;
  }

  const VERDICT: Record<string, string> = {
    upgrade: 'Upgrade',
    tradeoff: 'Trade-off',
    sidegrade: 'Sidegrade',
    downgrade: 'Downgrade',
    unsuitable: 'Not for your build',
    owned: 'Owned',
  };

  /** Upgrades, trade-offs, sidegrades, consumables, other gear; then (hidden by default) downgrades, unsuitable and owned. */
  function shopRank(e: HubModel['shop'][number]): number {
    switch (e.compare?.verdict) {
      case 'upgrade':
        return 0;
      case 'tradeoff':
        return 1;
      case 'sidegrade':
        return 2;
      case 'downgrade':
        return 5;
      case 'unsuitable':
        return 6;
      case 'owned':
        return 7;
      default:
        return e.item.kind === 'consumable' ? 3 : 4;
    }
  }

  function compareBlock(e: HubModel['shop'][number]): HTMLElement | null {
    const cmp = e.compare;
    if (!cmp) return null;
    const wrap = h('div', 'tf-cmp');
    const open = expanded.has(e.item.id);
    const detail = cmp.changes.length > 0 || cmp.replaces.length > 0;
    const row = h(detail ? 'button' : 'div', `tf-cmp-row${detail ? ' is-button' : ''}`);
    if (row instanceof HTMLButtonElement) {
      row.type = 'button';
      row.setAttribute('aria-expanded', String(open));
      row.dataset['key'] = `cmp-${e.item.id}`;
      row.addEventListener('click', () => {
        if (expanded.has(e.item.id)) expanded.delete(e.item.id);
        else expanded.add(e.item.id);
        render();
      });
    }
    const sum = h('span', 'tf-cmp-summary');
    sum.append(termify(cmp.summary));
    row.append(h('span', `tf-verdict tf-verdict--${cmp.verdict}`, VERDICT[cmp.verdict] ?? cmp.verdict), sum);
    if (detail) row.append(createIcon('chevron', `tf-icon tf-cmp-chev${open ? ' is-open' : ''}`));
    wrap.append(row);
    if (open && detail) {
      const tbl = h('div', 'tf-cmp-table');
      for (const c of cmp.changes) {
        if (c.label.toLowerCase() === 'effect') {
          const eff = h('div', 'tf-cmp-effect');
          eff.append(termify(c.to || c.from));
          tbl.append(eff);
          continue;
        }
        const r = h('div', 'tf-cmp-line');
        const mark = c.better === true ? '\u25b2' : c.better === false ? '\u25bc' : '\u00b7';
        r.append(
          h('span', 'tf-cmp-label', c.label),
          h('span', 'tf-cmp-from', c.from),
          h('span', 'tf-cmp-arrow', '\u2192'),
          h('span', `tf-cmp-to ${c.better === true ? 'is-better' : c.better === false ? 'is-worse' : ''}`.trim(), c.to),
          h('span', `tf-cmp-mark ${c.better === true ? 'is-better' : c.better === false ? 'is-worse' : ''}`.trim(), mark),
        );
        tbl.append(r);
      }
      if (cmp.replaces.length) tbl.append(h('div', 'tf-cmp-puts', `Puts away: ${cmp.replaces.join(', ')}`));
      wrap.append(tbl);
    }
    return wrap;
  }

  function shopSection(): HTMLElement {
    const s = section('Apothecary');
    withKeeper(s, 'apothecary', 'The apothecary');
    if (model.haggle && model.haggle.percent > 0) {
      const chip = h('span', 'tf-chip tf-haggle', `Haggling: ${model.haggle.percent}% off`);
      chip.title = model.haggle.tooltip;
      chip.tabIndex = 0;
      chip.setAttribute('aria-label', `Haggling: ${model.haggle.percent}% off. ${model.haggle.tooltip}`);
      s.el.querySelector('.tf-panel-title')?.append(' ', chip);
    }
    s.body.append(h('p', 'tf-hint', 'Potions, scrolls and arrows. Gear is found in the dungeon or upgraded at the smith.'));
    if (model.shop.length === 0) s.body.append(h('p', 'tf-hint', 'Nothing for sale.'));
    const sorted = model.shop.map((e, i) => ({ e, i, r: shopRank(e) })).sort((a, b) => a.r - b.r || a.i - b.i);
    const hiddenCount = sorted.filter((x) => x.r >= 5).length;
    const shown = showAll ? sorted : sorted.filter((x) => x.r < 5);
    const grid = h('div', 'tf-shop tf-shop--cols');
    for (const { e } of shown) {
      const c = h('div', `tf-shop-item${e.affordable ? '' : ' is-unaffordable'}${rarityClass(e.item)}`);
      const ic = h('span', 'tf-inv-icon');
      ic.append(itemGlyph(e.item));
      const info = h('div', 'tf-shop-info');
      const nameRow = h('div', 'tf-inv-name', e.item.name);
      if (e.curio) nameRow.append(' ', h('span', 'tf-tag tf-curio', 'Curio'));
      info.append(nameRow);
      const stat = itemStat(e.item);
      if (stat) info.append(h('div', 'tf-shop-stat', stat));
      info.append(h('div', 'tf-inv-desc', e.item.description));
      const cmp = compareBlock(e);
      if (cmp) info.append(cmp);
      const buy = h('button', 'tf-btn tf-btn--small tf-buy');
      buy.type = 'button';
      buy.dataset['key'] = `buy-${e.item.id}`;
      buy.setAttribute('aria-label', `Buy ${e.item.name} for ${e.price} gold`);
      buy.append(createIcon('coin', 'tf-icon tf-buy-icon'), h('span', undefined, String(e.price)));
      if (e.listPrice !== undefined) buy.title = `List price ${e.listPrice} gold, less Haggling`;
      buy.disabled = !e.affordable;
      if (!e.affordable) buy.title = 'Not enough gold';
      buy.addEventListener('click', () => intent({ type: 'buy', itemId: e.item.id }));
      c.append(ic, info, buy);
      grid.append(c);
    }
    s.body.append(grid);
    if (hiddenCount > 0) {
      const t = button(
        'tf-btn tf-btn--small tf-shop-toggle',
        showAll ? 'Hide unsuitable items' : `Show everything (${hiddenCount} more)`,
        () => {
          showAll = !showAll;
          render();
        },
      );
      t.dataset['key'] = 'shop-toggle';
      t.setAttribute('aria-expanded', String(showAll));
      s.body.append(t);
    }
    return s.el;
  }

  const GEAR_WHERE: Record<string, string> = { armor: 'Worn', mainHand: 'In hand', offHand: 'Off hand', ranged: 'Ranged' };

  function closePending(): void {
    pendingUpgrade = null;
    pendingSell = null;
  }

  /** One line of the smith's list: icon, what it is, what it becomes, and (added by the caller) the action or why not. */
  function smithRow(name: string, itemId: string, lines: string[], cls = ''): { row: HTMLElement; info: HTMLElement } {
    const row = h('div', `tf-shop-item tf-smith-row ${cls}`.trim());
    const ic = h('span', 'tf-inv-icon');
    const def = model.items[itemId];
    ic.append(def ? itemGlyph(def) : createIcon('melee'));
    const info = h('div', 'tf-shop-info');
    info.append(h('div', 'tf-inv-name', name));
    for (const l of lines) info.append(h('div', 'tf-shop-stat', l));
    row.append(ic, info);
    return { row, info };
  }

  function priceButton(label: string, price: number, aria: string, key: string, onClick: () => void, disabled = false): HTMLButtonElement {
    const b = h('button', 'tf-btn tf-btn--small tf-buy');
    b.type = 'button';
    b.dataset['key'] = key;
    b.setAttribute('aria-label', aria);
    b.append(createIcon('coin', 'tf-icon tf-buy-icon'), h('span', undefined, `${label}${label ? ' ' : ''}${price}`));
    b.disabled = disabled;
    b.addEventListener('click', onClick);
    return b;
  }

  /** The confirm step: what changes, what it costs, Confirm and Cancel (Esc cancels too). */
  function confirmBox(title: string, lines: string[], confirmLabel: string, keyBase: string, onConfirm: () => void): HTMLElement {
    const box = h('div', 'tf-smith-confirm');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', title);
    box.append(h('div', 'tf-smith-confirm-title', title));
    for (const l of lines) box.append(h('div', 'tf-smith-confirm-line', l));
    const row = h('div', 'tf-smith-confirm-btns');
    const ok = h('button', 'tf-btn tf-btn--primary tf-btn--small', confirmLabel);
    ok.type = 'button';
    ok.dataset['key'] = `${keyBase}-confirm`;
    ok.addEventListener('click', onConfirm);
    const no = h('button', 'tf-btn tf-btn--small', 'Cancel');
    no.type = 'button';
    no.dataset['key'] = `${keyBase}-cancel`;
    no.addEventListener('click', () => {
      closePending();
      render();
    });
    row.append(ok, no);
    box.append(row);
    queueMicrotask(() => ok.focus());
    return box;
  }

  function smithSection(): HTMLElement {
    const s = section('Smith');
    withKeeper(s, 'smith', 'The smith');
    const sm = model.smith;
    if (!sm) {
      s.body.append(h('p', 'tf-hint', 'The smith is away.'));
      return s.el;
    }
    s.body.append(h('p', 'tf-hint', `The smith upgrades gear you own, for gold. Your level: ${sm.level}. Magic items stay as found.`));
    const cols = h('div', 'tf-smith-cols');
    const ups = h('div', 'tf-smith-col');
    const sells = h('div', 'tf-smith-col');
    ups.append(h('h3', 'tf-sub-title', 'Upgrades'));
    if (sm.entries.length === 0) ups.append(h('p', 'tf-hint', 'Nothing to upgrade.'));
    const list = h('div', 'tf-shop');
    for (const e of sm.entries) {
      const where = e.slot ? (GEAR_WHERE[e.slot] ?? '') : 'Pack';
      const what = e.step === 'tier' ? 'Better armor' : 'Enchant';
      const { row, info } = smithRow(`${e.name} → ${e.toName}`, e.itemId, [`${where}. ${what}: ${e.change}`], e.ok ? '' : 'is-locked');
      if (e.reason) info.append(h('div', 'tf-smith-reason', e.reason));
      const act = priceButton(
        '',
        e.price,
        `Upgrade ${e.name} to ${e.toName} for ${e.price} gold${e.reason ? `. ${e.reason}` : ''}`,
        `smith-${e.key}`,
        () => {
          closePending();
          pendingUpgrade = e.key;
          render();
        },
        !e.ok,
      );
      if (e.listPrice !== undefined) act.title = `List price ${e.listPrice} gold, less Haggling`;
      row.append(act);
      list.append(row);
      if (pendingUpgrade === e.key) {
        const left = Math.round((model.character.gold - e.price) * 100) / 100;
        list.append(
          confirmBox(`Make ${e.name} into ${e.toName}?`, [e.change, `Cost ${e.price} gold. You have ${model.character.gold}; ${left} left.`], `Pay ${e.price}`, 'smith-up', () => {
            closePending();
            intent({ type: 'smithUpgrade', itemId: e.itemId, step: e.step, ...(e.slot ? { slot: e.slot } : {}) });
          }),
        );
      }
    }
    ups.append(list);
    if (sm.notes.length > 0) {
      ups.append(h('h3', 'tf-sub-title', 'Not for the smith'));
      const notes = h('div', 'tf-shop');
      for (const n of sm.notes) {
        const { row, info } = smithRow(n.name, n.itemId, [n.slot ? (GEAR_WHERE[n.slot] ?? '') : 'Pack'], 'is-locked');
        info.append(h('div', 'tf-smith-reason', n.reason));
        notes.append(row);
      }
      ups.append(notes);
    }
    sells.append(h('h3', 'tf-sub-title', 'Sell to the smith'));
    sells.append(h('p', 'tf-hint', 'The smith pays half the value.'));
    if (sm.sell.length === 0) sells.append(h('p', 'tf-hint', 'Nothing the smith would buy.'));
    const sell = h('div', 'tf-shop');
    for (const e of sm.sell) {
      const { row } = smithRow(e.name, e.itemId, [e.inUse ? 'In use' : e.spare > 1 ? `${e.spare} spare` : 'Spare']);
      row.append(
        priceButton('Sell', e.price, `Sell ${e.name} for ${e.price} gold`, `sell-${e.itemId}`, () => {
          if (e.inUse) {
            closePending();
            pendingSell = e.itemId;
            render();
          } else intent({ type: 'sell', itemId: e.itemId });
        }),
      );
      sell.append(row);
      if (pendingSell === e.itemId) {
        sell.append(
          confirmBox(`Sell ${e.name} that you are using?`, ['It is taken off you.', `You get ${e.price} gold.`], `Sell for ${e.price}`, 'sell', () => {
            closePending();
            intent({ type: 'sell', itemId: e.itemId, confirm: true });
          }),
        );
      }
    }
    sells.append(sell);
    cols.append(ups, sells);
    s.body.append(cols);
    return s.el;
  }

  function selectTab(id: HubTabId, focus = false): void {
    if (tab === id) return;
    tab = id;
    saveHubTab(id);
    closePending();
    render();
    if (focus) root.querySelector<HTMLElement>(`[data-key="hub-tab-${id}"]`)?.focus();
  }

  /** The section bar: one button per section, a dot where something new is waiting. Arrows, Home/End and 1 to 9 switch. */
  function tabBar(): HTMLElement {
    const bar = h('div', 'tf-tabs tf-hub-tabs');
    bar.setAttribute('role', 'tablist');
    bar.setAttribute('aria-label', 'Rest sections');
    const ids = hubTabs(model);
    const dots = hubDots(model, seenGear, tab);
    ids.forEach((id, n) => {
      const on = tab === id;
      const b = h('button', `tf-tab${on ? ' is-selected' : ''}`);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      b.dataset['key'] = `hub-tab-${id}`;
      b.append(h('span', 'tf-tab-label', HUB_TAB_LABEL[id]));
      if (dots.has(id)) {
        const dot = h('span', 'tf-tab-dot');
        dot.setAttribute('role', 'img');
        dot.setAttribute('aria-label', 'something new');
        b.append(dot);
      }
      b.title = inputText(`${HUB_TAB_LABEL[id]} (${n + 1})`);
      b.addEventListener('click', () => selectTab(id));
      bar.append(b);
    });
    return bar;
  }

  // Number keys switch sections unless a text field has the keys; arrows, Home and End on the bar itself (the arrow-focus helper stays out of it).
  root.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const t = e.target as HTMLElement | null;
    const onBar = !!t?.closest?.('[role="tablist"]');
    const typing = t instanceof HTMLInputElement ? !['button', 'checkbox', 'radio'].includes(t.type) : t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
    const isDigit = /^[1-9]$/.test(e.key);
    if (typing || (!onBar && !isDigit)) return;
    const next = hubTabForKey(hubTabs(model), tab, e.key);
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    selectTab(next, onBar);
  });

  // Esc cancels a smith confirmation (with none open, Esc goes on to the screen's own handling).
  // Esc also closes a companion's open Details when focus is inside that card.
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || compDetails.size === 0) return;
    const card = (e.target as HTMLElement | null)?.closest?.('.tf-comp-card');
    const id = card?.querySelector<HTMLElement>('.tf-comp-toggle')?.dataset['key']?.replace('companion-details-', '');
    if (!id || !compDetails.has(id)) return;
    e.preventDefault();
    e.stopPropagation();
    compDetails.delete(id);
    render();
  });
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || (pendingUpgrade === null && pendingSell === null)) return;
    e.preventDefault();
    e.stopPropagation();
    closePending();
    render();
  });

  /** Two ways down: a pair of radio cards over the Descend button. */
  function stairsChoice(s: NonNullable<HubModel['stairs']>): HTMLElement {
    const box = h('div', 'tf-stairs');
    box.setAttribute('role', 'radiogroup');
    box.setAttribute('aria-label', 'Choose your stairs');
    for (const o of s.options) {
      const on = o.id === s.chosen;
      const b = button(`tf-stairs-card${on ? ' is-on' : ''}`, '', () => {
        if (finished || o.id === s.chosen) return;
        model = send({ type: 'chooseStairs', id: o.id });
        renderFoot();
        foot.querySelector<HTMLElement>('.tf-stairs-card.is-on')?.focus({ preventScroll: true });
      });
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(on));
      b.dataset['key'] = `stairs-${o.id}`;
      const facts = h('span', 'tf-stairs-facts');
      for (const f of o.features) facts.append(h('span', 'tf-stairs-chip', f));
      b.append(h('span', 'tf-stairs-name', o.themeName), h('span', 'tf-stairs-line', o.tagline), h('span', 'tf-stairs-foes', o.foes ? `Mostly ${o.foes}` : ''), facts);
      box.append(b);
    }
    return box;
  }

  function renderFoot(): void {
    clear(foot);
    const levelPending = !!model.levelUp;
    const compPending = !levelPending && !!model.companions?.required && model.companions.chosenId === null;
    const pending = levelPending || compPending;
    foot.classList.toggle('is-pending', pending);
    const hint = h(
      'p',
      'tf-hub-hint',
      levelPending
        ? 'Finish your level up first.'
        : compPending
          ? 'Pick a companion first.'
          : 'Fully rested.',
    );
    const label = `Descend to Floor ${model.nextDepth}: ${model.nextThemeName}`;
    const go = button('tf-btn tf-btn--primary tf-btn--xl tf-descend', label, () => {
      if (finished || model.levelUp || (model.companions?.required && model.companions.chosenId === null)) return;
      finished = true;
      send({ type: 'descend' });
      done();
    });
    go.dataset['key'] = 'descend';
    go.disabled = pending;
    const quit = button('tf-btn tf-btn--quiet tf-hub-savequit', 'Save and quit', () => {
      if (finished) return;
      finished = true;
      send({ type: 'saveQuit' });
      done();
    });
    quit.dataset['key'] = 'savequit';
    if (model.stairs) foot.append(stairsChoice(model.stairs));
    foot.append(hint, go, quit);
  }

  function renderPane(id: HubTabId): HTMLElement {
    switch (id) {
      case 'levelup':
        return levelUpSection() ?? h('div');
      case 'smith':
        return smithSection();
      case 'gear':
        return gearSection();
      case 'companion':
        return companionSection() ?? h('div');
      default:
        return shopSection();
    }
  }

  function render(): void {
    tab = validHubTab(model, tab);
    if (tab === 'gear') for (const id of unseenGear(model, seenGear)) seenGear.add(id);
    renderHead();
    rebuildPreserving(body, root, () => {
      clear(body);
      body.append(tabBar());
      // Wide and landscape: a shop beside the pack. Otherwise one section at a time.
      const split = isWide() && (tab === 'apothecary' || tab === 'smith');
      if (split) {
        const grid = h('div', 'tf-hub-split');
        const left = h('div', 'tf-hub-pane');
        left.append(renderPane(tab));
        const right = h('div', 'tf-hub-pane');
        right.append(gearSection());
        grid.append(left, right);
        body.append(grid);
      } else {
        const one = h('div', 'tf-hub-single');
        one.append(renderPane(tab));
        body.append(one);
      }
    });
    renderFoot();
  }

  // Cross the wide/narrow line (rotate, resize): redraw.
  try {
    const mq = typeof matchMedia === 'function' ? matchMedia(WIDE) : null;
    mq?.addEventListener?.('change', () => {
      if (!finished) render();
    });
  } catch {
    /* no matchMedia */
  }

  render();
  return root;
}
