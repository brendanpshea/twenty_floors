/** Character creation: class cards, fighting style (sets the kit), species, background, name. */
import type {
  Ability,
  AbilityScores,
  BackgroundInfo,
  CharacterBuild,
  ChoiceSlot,
  ClassInfo,
  CreationOptions,
  FeatInfo,
  Skill,
  SpeciesInfo,
  VisualSpec,
} from '../core/types';
import {
  ABILITIES,
  ABILITY_NAMES,
  abilityMod,
  button,
  clamp,
  fmtSigned,
  h,
  prettifyId,
  rebuildPreserving,
} from './dom';
import { faceFor, skinChoiceFor, KIT_KEY, STYLE_KEY, SUBCLASS_KEY, classCards, kitIdsForStyle, kitsOf, planFor, stylesOf, type ClassCard } from './creationModel';
import { coatForFace, coatFor, furKindOf } from '../core/fur';
import { SKIN_KEY, skinPaletteOf } from '../core/skin';
import { createIcon } from './icons';
import { FUR_KEY } from '../rules/species';
import { isSpellChoice, spellIconEl } from './spellIcons';
import { heroFaces, largePortraitEl, loadAtlas, portraitEl, speciesSample } from './portraits';
import type { Tooltip } from './tooltip';

const STEP_LABELS = ['Class', 'Style', 'Species', 'Background', 'Name'] as const;
const LAST = STEP_LABELS.length - 1;
const NAME_MAX = 24;
/** Key in `build.choices` holding the origin feat id (see src/rules/backgrounds.ts). */
const FEAT_KEY = 'originFeat';
const RANDOM_NAMES = [
  'Aldric',
  'Brenna',
  'Caelum',
  'Dara',
  'Edric',
  'Fenna',
  'Garrick',
  'Hale',
  'Isolde',
  'Joren',
  'Kestrel',
  'Lyra',
  'Maren',
  'Orin',
  'Petra',
  'Rowan',
  'Sable',
  'Tamsin',
  'Ulric',
  'Wren',
];

interface CardSpec {
  key: string;
  /** A spell id: its painted icon replaces the letter glyph. */
  spell?: string;
  title: string;
  description: string;
  bullets?: string[];
  meta?: string;
  selected: boolean;
  onPick: () => void;
  /** Small chips under the description (e.g. the kit a style gives). */
  chips?: string[];
  /** Small status tag in the card header. */
  badge?: string;
  /** A portrait id for the header, in place of the initial. */
  portrait?: string;
  /** One-line feat summary shown under the title. */
  feat?: string;
  /** Compact card for long option lists: description clamps to two lines (full text in the tooltip). */
  compact?: boolean;
  /** When set the card cannot be picked, and this note says why. */
  disabled?: string;
}

function skillName(s: Skill): string {
  return prettifyId(s);
}

export function buildCreation(
  options: CreationOptions,
  done: (build: CharacterBuild) => void,
  tip?: Tooltip,
  /** When given, Back on the first step (and Esc) leaves creation. */
  cancel?: () => void,
): HTMLElement {
  // ---------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------
  const stdValues = [...options.standardArray].sort((a, b) => b - a);
  const pb = options.pointBuy;
  const classCardList = classCards(options.classes);
  // Creation needs the faces now: fetch the hero atlas (a warm-up on the title screen may already have it).
  void loadAtlas('heroes');

  let step = 0;
  let speciesId = '';
  /** The hero's face (a portrait id), always one of the species' faces once a species is picked. */
  let portrait = '';
  let classId = '';
  let subclassId = '';
  let backgroundId = '';
  /** House rule: +2 and +1 on any two different abilities. */
  let plus2: Ability = 'str';
  let plus1: Ability = 'con';
  let abMode: 'standard' | 'pointbuy' = 'standard';
  const stdIdx: Record<Ability, number> = { str: 0, dex: 1, con: 2, int: 3, wis: 4, cha: 5 };
  const pbBase: Record<Ability, number> = { str: pb.min, dex: pb.min, con: pb.min, int: pb.min, wis: pb.min, cha: pb.min };
  /** True once the player picks an origin feat by hand (then a background change keeps it). */
  let featTouched = false;
  /** Class skill picks only (never the background's granted skills). */
  const skills = new Set<Skill>();
  const choices: Record<string, string> = {};
  /** True once the player picks a skin tone by hand: then a new face no longer changes it. */
  let skinPicked = false;
  let name = '';

  const species = (): SpeciesInfo | undefined => options.species.find((s) => s.id === speciesId);
  const klass = (): ClassInfo | undefined => options.classes.find((c) => c.id === classId);
  const background = (): BackgroundInfo | undefined => options.backgrounds.find((b) => b.id === backgroundId);
  const originFeat = (): FeatInfo | undefined => options.originFeats.find((f) => f.id === choices[FEAT_KEY]);
  const subclassName = (): string | undefined => klass()?.subclasses?.find((s) => s.id === subclassId)?.name;
  /** "Fighter · Champion" (or just the class name for a class with one subclass). */
  const classTitle = (): string => {
    const c = klass();
    if (!c) return '–';
    return (c.subclasses?.length ?? 0) > 1 && subclassName() ? `${c.name} · ${subclassName()}` : c.name;
  };

  // ---------------------------------------------------------------------
  // Derived values
  // ---------------------------------------------------------------------
  const stdScore = (a: Ability): number => stdValues[stdIdx[a]] ?? 8;
  const baseScore = (a: Ability): number => (abMode === 'standard' ? stdScore(a) : pbBase[a]);
  const costOf = (score: number): number => pb.costs[score] ?? 0;
  const pointsSpent = (): number => ABILITIES.reduce((n, a) => n + costOf(pbBase[a]), 0);
  const pointsLeft = (): number => pb.budget - pointsSpent();

  function increases(): Partial<Record<Ability, number>> {
    return plus2 === plus1 ? { [plus2]: 2 } : { [plus2]: 2, [plus1]: 1 };
  }

  function finalScores(): AbilityScores {
    const inc = increases();
    const out = {} as AbilityScores;
    for (const a of ABILITIES) out[a] = baseScore(a) + (inc[a] ?? 0);
    return out;
  }

  function grantedSkills(): Skill[] {
    return background()?.skills ?? [];
  }

  function skillPool(): Skill[] {
    const c = klass();
    if (!c) return [];
    const granted = new Set(grantedSkills());
    return c.skillChoices.from.filter((s) => !granted.has(s));
  }

  function skillNeed(): number {
    const c = klass();
    if (!c) return 0;
    return Math.min(c.skillChoices.count, skillPool().length);
  }

  const increasesValid = (): boolean => plus2 !== plus1;

  /** Class choices other than the fighting style and the kit (shown under them, if a class has any). */
  const otherSlots = (): ChoiceSlot[] => (klass()?.choices ?? []).filter((s) => s.key !== STYLE_KEY && s.key !== KIT_KEY);

  function choicesValid(): boolean {
    const c = klass();
    if (!c) return false;
    return slotsValid(c.choices);
  }

  function nameValid(): boolean {
    return name.trim().length > 0 && name.trim().length <= NAME_MAX;
  }

  function validStep(i: number): boolean {
    switch (i) {
      case 0:
        return !!klass();
      case 1:
        return choicesValid();
      case 2:
        return !!species();
      case 3:
        return (
          !!background() &&
          !!originFeat() &&
          increasesValid() &&
          slotsValid(featSlots()) &&
          skills.size === skillNeed() &&
          (abMode === 'standard' || pointsLeft() >= 0)
        );
      case 4:
        return nameValid();
      default:
        return false;
    }
  }

  const reachable = (i: number): boolean => {
    for (let k = 0; k < i; k++) if (!validStep(k)) return false;
    return true;
  };

  // ---------------------------------------------------------------------
  // State mutators
  // ---------------------------------------------------------------------
  /** Pick a species: drop the previous species' choices and preselect the new one's defaults. */
  function pickSpecies(id: string): void {
    if (speciesId !== id) {
      for (const slot of species()?.choices ?? []) delete choices[slot.key];
      delete choices[SKIN_KEY];
      skinPicked = false;
    }
    speciesId = id;
    portrait = faceFor(id, portrait);
    syncSkin();
    for (const slot of species()?.choices ?? []) {
      const def = species()?.defaultChoices?.[slot.key] ?? slot.options[0]?.id;
      if (def && !slot.options.some((o) => o.id === choices[slot.key])) choices[slot.key] = def;
    }
    const hint = coatForFace(portrait);
    if (hint && species()?.choices?.some((c) => c.key === FUR_KEY)) choices[FUR_KEY] = hint;
  }

  /** The skin tone follows the face (the tone nearest to the painting) until the player picks one; species without skin (the fur folk) have none. */
  function syncSkin(): void {
    const tone = skinChoiceFor(speciesId, portrait, choices[SKIN_KEY], skinPicked);
    if (tone) choices[SKIN_KEY] = tone;
    else delete choices[SKIN_KEY];
  }

  /** Default abilities for the class, subclass and style: the standard array and 16/16 in the main ability and Constitution. */
  function applyPlan(): void {
    const c = klass();
    if (!c) return;
    const plan = planFor(c, subclassId || undefined, choices[STYLE_KEY], stdValues);
    abMode = 'standard';
    applyRecommended(plan.abilities);
    const two = ABILITIES.find((a) => plan.increases[a] === 2);
    const one = ABILITIES.find((a) => plan.increases[a] === 1);
    if (two) plus2 = two;
    if (one) plus1 = one;
  }

  function pickClassCard(cd: ClassCard): void {
    if (classId !== cd.classId) {
      for (const slot of klass()?.choices ?? []) delete choices[slot.key];
      classId = cd.classId;
      skills.clear();
    } else if (subclassId !== (cd.subclassId ?? '')) {
      // Another subclass of the same class (a Warlock's other patron): its own starting choices.
      for (const slot of otherSlots()) delete choices[slot.key];
    }
    subclassId = cd.subclassId ?? '';
    if (subclassId) choices[SUBCLASS_KEY] = subclassId;
    else delete choices[SUBCLASS_KEY];
    const c = klass();
    if (!c) return;
    const styles = stylesOf(c);
    if (!styles.some((s) => s.id === choices[STYLE_KEY])) {
      const first = styles[0];
      if (first) choices[STYLE_KEY] = first.id;
    }
    const kits = kitIdsForStyle(c, choices[STYLE_KEY], subclassId || undefined);
    if (!kits.includes(choices[KIT_KEY] ?? '')) {
      const kit = kits[0];
      if (kit) choices[KIT_KEY] = kit;
    }
    fillSlots(otherSlots());
    // A subclass may start with choices of its own (the Bound Blade Warlock's Pact of the Blade).
    const own = c.subclasses?.find((x) => x.id === subclassId)?.defaultChoices;
    if (own) for (const [key, id] of Object.entries(own)) if (c.choices.find((sl) => sl.key === key)?.options.some((o) => o.id === id)) choices[key] = id;
    applyPlan();
  }

  /** A fighting style sets the kit (its default) and the default abilities. */
  function pickStyle(id: string): void {
    const c = klass();
    if (!c) return;
    choices[STYLE_KEY] = id;
    const kit = kitIdsForStyle(c, id, subclassId || undefined)[0];
    if (kit) choices[KIT_KEY] = kit;
    applyPlan();
  }

  /** Give the origin feat a pick: drop the old feat's choices and preselect the new one's. */
  function setFeat(id: string): void {
    if (choices[FEAT_KEY] !== id) for (const slot of featSlots()) delete choices[slot.key];
    choices[FEAT_KEY] = id;
    // Spellcasting ability: the highest of the options (usually the one the hero already has).
    const final = finalScores();
    for (const slot of featSlots()) {
      if (slot.key !== 'mi_ability' || slot.options.some((o) => o.id === choices[slot.key])) continue;
      const best = [...slot.options].sort((x, y) => (final[y.id as Ability] ?? 0) - (final[x.id as Ability] ?? 0))[0];
      if (best) choices[slot.key] = best.id;
    }
    fillSlots(featSlots());
  }

  function pickBackground(id: string): void {
    backgroundId = id;
    pruneSkills();
    const bgFeat = background()?.feat?.id ?? options.originFeats[0]?.id;
    if (bgFeat && (!featTouched || !originFeat())) setFeat(bgFeat);
  }

  function pruneSkills(): void {
    const pool = new Set(skillPool());
    for (const s of [...skills]) if (!pool.has(s)) skills.delete(s);
  }

  function featSlots(): ChoiceSlot[] {
    return originFeat()?.choices ?? [];
  }

  /** Where else in the same group this option is already chosen, if anywhere. */
  function takenElsewhere(slots: ChoiceSlot[], slot: ChoiceSlot, optionId: string): 'above' | 'below' | null {
    if (!slot.group) return null;
    const idx = slots.indexOf(slot);
    for (let i = 0; i < slots.length; i++) {
      const o = slots[i];
      if (!o || o === slot || o.group !== slot.group) continue;
      if (choices[o.key] === optionId) return i < idx ? 'above' : 'below';
    }
    return null;
  }

  /** Fill every unset slot with the first option not already taken in its group. */
  function fillSlots(slots: ChoiceSlot[]): void {
    for (const slot of slots) {
      if (slot.options.some((o) => o.id === choices[slot.key]) && !takenElsewhere(slots, slot, choices[slot.key] ?? '')) continue;
      const first = slot.options.find((o) => !takenElsewhere(slots, slot, o.id));
      if (first) choices[slot.key] = first.id;
    }
  }

  function slotsValid(slots: ChoiceSlot[]): boolean {
    return slots.every(
      (slot) => slot.options.some((o) => o.id === choices[slot.key]) && !takenElsewhere(slots, slot, choices[slot.key] ?? ''),
    );
  }

  /** Put the given scores (a standard-array assignment) in place; in point buy, scale them down to the budget. */
  function applyRecommended(rec: AbilityScores): void {
    const order = [...ABILITIES].sort((a, b) => rec[b] - rec[a] || ABILITIES.indexOf(a) - ABILITIES.indexOf(b));
    if (abMode === 'standard') {
      order.forEach((a, i) => {
        stdIdx[a] = Math.min(i, stdValues.length - 1);
      });
    } else {
      for (const a of ABILITIES) pbBase[a] = clamp(rec[a], pb.min, pb.max);
      while (pointsLeft() < 0) {
        const top = [...ABILITIES].sort((a, b) => pbBase[b] - pbBase[a])[0];
        if (!top || pbBase[top] <= pb.min) break;
        pbBase[top] -= 1;
      }
    }
  }

  function stepStd(a: Ability, dir: 1 | -1): void {
    // dir = 1 raises the value (lower index in the descending list).
    const to = stdIdx[a] - dir;
    if (to < 0 || to >= stdValues.length) return;
    const other = ABILITIES.find((o) => o !== a && stdIdx[o] === to);
    if (other) stdIdx[other] = stdIdx[a];
    stdIdx[a] = to;
  }

  function stepPb(a: Ability, dir: 1 | -1): void {
    const next = pbBase[a] + dir;
    if (next < pb.min || next > pb.max) return;
    if (dir > 0 && costOf(next) - costOf(pbBase[a]) > pointsLeft()) return;
    pbBase[a] = next;
  }

  function quickStart(): void {
    const s = options.species[0];
    const first = classCardList[0];
    const b = options.backgrounds[0];
    if (!s || !first || !b) return;
    pickSpecies(s.id);
    classId = '';
    pickClassCard(first);
    pickBackground(b.id);
    for (const sk of skillPool().slice(0, skillNeed())) skills.add(sk);
    fillSlots(klass()?.choices ?? []);
    fillSlots(featSlots());
    if (!name.trim()) name = RANDOM_NAMES[Math.floor(Math.random() * RANDOM_NAMES.length)] ?? 'Hero';
    step = LAST;
    refresh();
  }

  function build(): CharacterBuild {
    const c = klass();
    const bg = background();
    const base = {} as AbilityScores;
    for (const a of ABILITIES) base[a] = baseScore(a);
    // Only the class skill picks; the background's skills are granted by the rules engine.
    const picked = [...skills].filter((s) => !(bg?.skills ?? []).includes(s));
    return {
      name: name.trim(),
      speciesId,
      ...(portrait ? { portrait } : {}),
      classId: c?.id ?? classId,
      backgroundId,
      baseAbilities: base,
      abilityIncreases: increases(),
      skills: picked,
      choices: { ...choices },
    };
  }

  // ---------------------------------------------------------------------
  // Shared DOM builders
  // ---------------------------------------------------------------------
  function card(spec: CardSpec): HTMLButtonElement {
    const b = h('button', `tf-card${spec.selected ? ' is-selected' : ''}${spec.compact ? ' tf-card--compact' : ''}${spec.disabled ? ' is-taken' : ''}`);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(spec.selected));
    b.dataset['key'] = spec.key;
    const head = h('div', 'tf-card-head');
    const glyph = h('span', 'tf-card-glyph', spec.portrait ? undefined : spec.title.charAt(0).toUpperCase());
    if (spec.portrait) {
      glyph.classList.add('has-face');
      glyph.append(portraitEl(spec.portrait, 40, { round: true }));
    }
    const spellImg = spec.spell ? spellIconEl(spec.spell, 'tf-spell-icon--card') : null;
    head.append(spellImg ?? glyph, h('span', 'tf-card-title', spec.title));
    const tick = h('span', 'tf-card-tick');
    tick.append(createIcon('check'));
    head.append(tick);
    if (spec.badge) head.insertBefore(h('span', 'tf-card-badge', spec.badge), tick);
    b.append(head);
    if (spec.meta) b.append(h('div', 'tf-card-meta', spec.meta));
    if (spec.feat) b.append(h('div', 'tf-card-feat', spec.feat));
    b.append(h('p', 'tf-card-desc', spec.description));
    if (spec.disabled) {
      b.append(h('div', 'tf-card-note', spec.disabled));
      b.setAttribute('aria-disabled', 'true');
    }
    if (spec.chips && spec.chips.length) {
      const row = h('div', 'tf-mini-chips');
      for (const t of spec.chips) row.append(h('span', 'tf-mini-chip', t));
      b.append(row);
    }
    if (spec.bullets && spec.bullets.length) {
      const ul = h('ul', 'tf-card-list');
      for (const t of spec.bullets) ul.append(h('li', undefined, t));
      b.append(ul);
    }
    if (spec.compact && tip) {
      tip.attach(b, () => ({ title: spec.title, sub: spec.disabled, body: spec.description }));
    } else if (spec.compact) {
      b.title = spec.description;
    }
    b.addEventListener('click', () => {
      if (!spec.disabled) spec.onPick();
    });
    return b;
  }

  function cardGrid(label: string, cards: HTMLElement[]): HTMLElement {
    const g = h('div', 'tf-cards');
    g.setAttribute('role', 'radiogroup');
    g.setAttribute('aria-label', label);
    g.append(...cards);
    return g;
  }

  function heading(title: string, sub?: string): HTMLElement {
    const w = h('div', 'tf-step-head');
    w.append(h('h2', 'tf-step-title', title));
    if (sub) w.append(h('p', 'tf-step-sub', sub));
    return w;
  }

  function segmented<T extends string>(
    label: string,
    items: { key: T; label: string; disabled?: boolean }[],
    active: T,
    onPick: (k: T) => void,
    dataPrefix: string,
  ): HTMLElement {
    const w = h('div', 'tf-seg');
    w.setAttribute('role', 'radiogroup');
    w.setAttribute('aria-label', label);
    for (const it of items) {
      const b = h('button', `tf-seg-btn${it.key === active ? ' is-active' : ''}`, it.label);
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(it.key === active));
      b.dataset['key'] = `${dataPrefix}-${it.key}`;
      if (it.disabled) {
        b.disabled = true;
      }
      b.addEventListener('click', () => onPick(it.key));
      w.append(b);
    }
    return w;
  }

  function chipToggle(key: string, label: string, state: 'on' | 'off' | 'granted' | 'locked', onClick?: () => void): HTMLButtonElement {
    const b = h('button', `tf-skill is-${state}`);
    b.type = 'button';
    b.dataset['key'] = key;
    if (state === 'on') b.append(createIcon('check', 'tf-icon tf-skill-check'));
    b.append(h('span', undefined, label));
    if (state === 'granted') {
      b.disabled = true;
      b.append(h('span', 'tf-skill-tag', 'Granted'));
    } else if (state === 'locked') {
      b.setAttribute('aria-disabled', 'true');
    }
    b.setAttribute('aria-pressed', String(state === 'on' || state === 'granted'));
    if (onClick && state !== 'granted') b.addEventListener('click', onClick);
    return b;
  }

  // ---------------------------------------------------------------------
  // Step bodies
  // ---------------------------------------------------------------------
  function stepSpecies(): HTMLElement[] {
    const cards: HTMLElement[] = options.species.map((s) =>
      card({
        key: `species-${s.id}`,
        title: s.name,
        portrait: speciesSample(s.id),
        description: s.description,
        bullets: s.traitSummaries,
        selected: s.id === speciesId,
        onPick: () => {
          pickSpecies(s.id);
          refresh();
        },
      }),
    );
    // The faces sit right under the chosen species, so they are in view without scrolling past the other cards.
    const at = options.species.findIndex((x) => x.id === speciesId);
    if (at >= 0) cards.splice(at + 1, 0, facePanel(), ...skinPanel());
    const out = [heading('Choose your species', 'Your hero\'s origin.'), cardGrid('Species', cards)];
    for (const slot of species()?.choices ?? []) out.push(speciesChoicePanel(slot));
    return out;
  }

  /** The faces of the chosen species as a row of small portraits (one atlas image serves them all), the first preselected. */
  function facePanel(): HTMLElement {
    const panel = h('section', 'tf-panel tf-faces-panel');
    panel.append(h('h3', 'tf-panel-title', 'Face'));
    const row = h('div', 'tf-faces');
    row.setAttribute('role', 'radiogroup');
    row.setAttribute('aria-label', 'Face');
    heroFaces(speciesId).forEach((id, i) => {
      const b = h('button', `tf-face${id === portrait ? ' is-selected' : ''}`);
      b.type = 'button';
      b.dataset['key'] = `face-${id}`;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(id === portrait));
      b.setAttribute('aria-label', `Face ${i + 1}`);
      b.append(portraitEl(id, 56));
      b.addEventListener('click', () => {
        portrait = id;
        // A painted face of the fur folk suggests its coat as the default swatch (still changeable below).
        const hint = coatForFace(id);
        if (hint) choices[FUR_KEY] = hint;
        syncSkin();
        refresh();
      });
      row.append(b);
    });
    panel.append(row);
    return panel;
  }

  /** The skin tones of the chosen species as round swatches (none for the fur folk, whose coat is picked below), right under the faces. */
  function skinPanel(): HTMLElement[] {
    const palette = skinPaletteOf(speciesId);
    if (!palette) return [];
    const panel = h('section', 'tf-panel tf-faces-panel tf-skin-panel');
    panel.append(h('h3', 'tf-panel-title', 'Skin'));
    const row = h('div', 'tf-swatches');
    row.setAttribute('role', 'radiogroup');
    row.setAttribute('aria-label', 'Skin');
    for (const t of palette) {
      const on = choices[SKIN_KEY] === t.id;
      const b = h('button', `tf-swatch${on ? ' is-selected' : ''}`);
      b.type = 'button';
      b.dataset['key'] = `skin-${t.id}`;
      b.title = t.name;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(on));
      b.setAttribute('aria-label', t.name);
      b.style.background = `#${t.color.toString(16).padStart(6, '0')}`;
      b.addEventListener('click', () => {
        choices[SKIN_KEY] = t.id;
        skinPicked = true;
        refresh();
      });
      row.append(b);
    }
    panel.append(row);
    return [panel];
  }

  /** A species sub-choice (ancestry, legacy) as a row of compact chips, the default preselected. */
  function speciesChoicePanel(slot: ChoiceSlot): HTMLElement {
    const panel = h('section', 'tf-panel');
    panel.append(h('h3', 'tf-panel-title', slot.name));
    const row = h('div', slot.key === FUR_KEY ? 'tf-swatches' : 'tf-skills');
    const kind = furKindOf(speciesId);
    for (const o of slot.options) {
      if (slot.key === FUR_KEY && kind) {
        const coat = coatFor(kind, o.id);
        const b = h('button', `tf-swatch${choices[slot.key] === o.id ? ' is-selected' : ''}`);
        b.type = 'button';
        b.dataset['key'] = `species-choice-${slot.key}-${o.id}`;
        b.title = o.name;
        b.setAttribute('aria-label', o.name);
        b.setAttribute('aria-pressed', String(choices[slot.key] === o.id));
        const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
        b.style.background = coat.mark2 ? `linear-gradient(135deg, ${hex(coat.base)} 40%, ${hex(coat.mark ?? coat.base)} 40% 70%, ${hex(coat.mark2)} 70%)` : coat.mark && coat.pattern !== 'plain' ? `linear-gradient(135deg, ${hex(coat.base)} 55%, ${hex(coat.mark)} 55%)` : hex(coat.base);
        b.addEventListener('click', () => {
          choices[slot.key] = o.id;
          refresh();
        });
        row.append(b);
        continue;
      }
      row.append(chipToggle(`species-choice-${slot.key}-${o.id}`, o.name, choices[slot.key] === o.id ? 'on' : 'off', () => {
        choices[slot.key] = o.id;
        refresh();
      }));
    }
    panel.append(row);
    const picked = slot.options.find((o) => o.id === choices[slot.key]);
    if (picked) panel.append(h('p', 'tf-hint', picked.description));
    return panel;
  }

  function stepClass(): HTMLElement[] {
    const cards = classCardList.map((cd) => {
      const c = options.classes.find((x) => x.id === cd.classId);
      return card({
        key: cd.key,
        title: cd.title,
        meta: cd.subtitle,
        description: c?.description ?? '',
        chips: c ? [`Hit die d${c.hitDie}`, `Primary: ${c.primaryAbilities.map((a) => ABILITY_NAMES[a]).join(', ')}`] : undefined,
        selected: cd.classId === classId && (cd.subclassId ?? '') === subclassId,
        onPick: () => {
          pickClassCard(cd);
          refresh();
        },
      });
    });
    return [heading('Choose your class', 'How you fight.'), cardGrid('Class', cards)];
  }

  function stepStyle(): HTMLElement[] {
    const c = klass();
    if (!c) return [];
    const styles = stylesOf(c);
    const kits = kitsOf(c);
    const out: HTMLElement[] = [
      heading(styles.length ? 'Choose your fighting style' : 'Choose your starting kit', styles.length ? 'Your style sets your starting gear.' : 'Your starting gear.'),
    ];
    if (styles.length) {
      const cards = styles.map((s) => {
        const kit = kits.find((k) => k.id === kitIdsForStyle(c, s.id, subclassId || undefined)[0]);
        return card({
          key: `style-${s.id}`,
          title: s.name,
          description: s.description,
          chips: kit ? [kit.name] : undefined,
          selected: choices[STYLE_KEY] === s.id,
          onPick: () => {
            pickStyle(s.id);
            refresh();
          },
        });
      });
      const styleGrid = cardGrid('Fighting style', cards);
      styleGrid.classList.add('tf-cards--styles');
      out.push(styleGrid);
    }
    const ids = kitIdsForStyle(c, choices[STYLE_KEY], subclassId || undefined);
    const panel = h('section', 'tf-panel');
    panel.append(h('h3', 'tf-panel-title', 'Starting kit'));
    if (ids.length > 1) panel.append(h('p', 'tf-hint', 'More than one kit fits. Pick one.'));
    const kitCards = ids.flatMap((id) => {
      const k = kits.find((x) => x.id === id);
      if (!k) return [];
      return [
        card({
          key: `kit-${k.id}`,
          title: k.name,
          description: k.description,
          compact: true,
          selected: choices[KIT_KEY] === k.id,
          onPick: () => {
            choices[KIT_KEY] = k.id;
            refresh();
          },
        }),
      ];
    });
    const grid = cardGrid('Starting kit', kitCards);
    grid.classList.add('tf-cards--compact');
    panel.append(grid);
    out.push(panel);
    for (const slot of otherSlots()) out.push(choicePanel(c.choices, slot));
    return out;
  }

  function stepBackground(): HTMLElement[] {
    const cards = options.backgrounds.map((b) =>
      card({
        key: `bg-${b.id}`,
        title: b.name,
        meta: `Skills: ${b.skills.map(skillName).join(', ')}`,
        description: b.description,
        compact: true,
        selected: b.id === backgroundId,
        onPick: () => {
          pickBackground(b.id);
          refresh();
        },
      }),
    );
    const bgGrid = cardGrid('Background', cards);
    bgGrid.classList.add('tf-cards--compact');
    const out = [heading('Choose your background', 'Two skills. You place the ability bonuses and pick the feat.'), bgGrid];
    const cols = h('div', 'tf-bg-grid');
    const left = h('div', 'tf-bg-col');
    left.append(skillsPanel(), featPanel());
    const right = h('div', 'tf-bg-col');
    right.append(abilitiesPanel());
    cols.append(left, right);
    out.push(cols);
    return out;
  }

  /** The +2 and +1: any two different abilities. */
  function increaseRows(): HTMLElement {
    const wrap = h('div', 'tf-inc');
    const pickRow = (label: string, current: Ability, set: (a: Ability) => void, prefix: string): HTMLElement => {
      const row = h('div', 'tf-inc-row');
      row.append(h('span', 'tf-inc-label', label));
      row.append(
        segmented<Ability>(
          label,
          ABILITIES.map((a) => ({ key: a, label: a.toUpperCase() })),
          current,
          (a) => {
            set(a);
            refresh();
          },
          prefix,
        ),
      );
      return row;
    };
    // Choosing the ability the other slot uses swaps the two.
    wrap.append(
      pickRow(
        '+2 to',
        plus2,
        (a) => {
          if (a === plus1) plus1 = plus2;
          plus2 = a;
        },
        'inc2',
      ),
      pickRow(
        '+1 to',
        plus1,
        (a) => {
          if (a === plus2) plus2 = plus1;
          plus1 = a;
        },
        'inc1',
      ),
    );
    return wrap;
  }

  function abilitiesPanel(): HTMLElement {
    const panel = h('section', 'tf-panel tf-ab');
    panel.append(h('h3', 'tf-panel-title', 'Ability scores'));
    const bar = h('div', 'tf-ab-bar');
    bar.append(
      segmented<'standard' | 'pointbuy'>(
        'Method',
        [
          { key: 'standard', label: 'Standard Array' },
          { key: 'pointbuy', label: 'Point Buy' },
        ],
        abMode,
        (k) => {
          abMode = k;
          refresh();
        },
        'mode',
      ),
    );
    const rec = button('tf-btn tf-btn--small', 'Reset', () => {
      applyPlan();
      refresh();
    });
    rec.dataset['key'] = 'recommended';
    rec.title = 'Back to the default for your class and style';
    rec.disabled = !klass();
    bar.append(rec);
    panel.append(bar);
    if (abMode === 'pointbuy') {
      const left = pointsLeft();
      const pts = h('div', 'tf-ab-points');
      pts.append(h('span', 'tf-ab-points-num', String(left)), h('span', undefined, ` of ${pb.budget} points left`));
      pts.classList.toggle('is-over', left < 0);
      panel.append(pts);
    } else {
      panel.append(h('p', 'tf-hint', `Values ${stdValues.join(', ')}. Use + and − to swap scores.`));
    }
    panel.append(increaseRows());
    const inc = increases();
    const final = finalScores();
    const table = h('div', 'tf-ab-table');
    const headRow = h('div', 'tf-ab-row tf-ab-row--head');
    for (const t of ['Ability', 'Base', 'Bonus', 'Score', 'Mod']) headRow.append(h('span', undefined, t));
    table.append(headRow);
    for (const a of ABILITIES) {
      const row = h('div', 'tf-ab-row');
      const nm = h('span', 'tf-ab-name');
      nm.append(h('strong', undefined, a.toUpperCase()), h('span', 'tf-ab-full', ABILITY_NAMES[a]));
      const ctl = h('span', 'tf-ab-ctl');
      const dec = h('button', 'tf-step-btn', '−');
      const incBtn = h('button', 'tf-step-btn', '+');
      dec.type = 'button';
      incBtn.type = 'button';
      dec.setAttribute('aria-label', `Decrease ${ABILITY_NAMES[a]}`);
      incBtn.setAttribute('aria-label', `Increase ${ABILITY_NAMES[a]}`);
      dec.dataset['key'] = `dec-${a}`;
      incBtn.dataset['key'] = `inc-${a}`;
      if (abMode === 'standard') {
        dec.disabled = stdIdx[a] >= stdValues.length - 1;
        incBtn.disabled = stdIdx[a] <= 0;
        dec.addEventListener('click', () => {
          stepStd(a, -1);
          refresh();
        });
        incBtn.addEventListener('click', () => {
          stepStd(a, 1);
          refresh();
        });
      } else {
        dec.disabled = pbBase[a] <= pb.min;
        const nextCost = costOf(pbBase[a] + 1) - costOf(pbBase[a]);
        incBtn.disabled = pbBase[a] >= pb.max || nextCost > pointsLeft();
        dec.addEventListener('click', () => {
          stepPb(a, -1);
          refresh();
        });
        incBtn.addEventListener('click', () => {
          stepPb(a, 1);
          refresh();
        });
      }
      ctl.append(dec, h('span', 'tf-ab-base', String(baseScore(a))), incBtn);
      const bonus = inc[a] ?? 0;
      const bonusEl = h('span', `tf-ab-bonus${bonus ? ' has-bonus' : ''}`, bonus ? `+${bonus}` : '–');
      const fin = h('span', 'tf-ab-final', String(final[a]));
      const mod = h('span', 'tf-ab-mod', fmtSigned(abilityMod(final[a])));
      row.append(nm, ctl, bonusEl, fin, mod);
      table.append(row);
    }
    panel.append(table);
    return panel;
  }

  function skillsPanel(): HTMLElement {
    const sk = h('section', 'tf-panel');
    const c = klass();
    if (!c) return sk;
    const granted = grantedSkills();
    const need = skillNeed();
    const pool = skillPool();
    sk.append(h('h3', 'tf-panel-title', `Class skills: choose ${need}`));
    const counter = h('span', 'tf-counter', `${skills.size} / ${need}`);
    counter.classList.toggle('is-done', skills.size === need);
    sk.firstElementChild?.append(counter);
    const wrap = h('div', 'tf-skills');
    const full = skills.size >= need;
    for (const s of pool) {
      const on = skills.has(s);
      wrap.append(
        chipToggle(`skill-${s}`, skillName(s), on ? 'on' : full ? 'locked' : 'off', () => {
          if (on) skills.delete(s);
          else if (!full) skills.add(s);
          refresh();
        }),
      );
    }
    sk.append(wrap);
    if (granted.length) {
      sk.append(h('h4', 'tf-sub-title', `From your background (${background()?.name ?? ''})`));
      const gw = h('div', 'tf-skills');
      for (const s of granted) gw.append(chipToggle(`granted-${s}`, skillName(s), 'granted'));
      sk.append(gw);
    }
    return sk;
  }

  function slotCards(slots: ChoiceSlot[], slot: ChoiceSlot, compact: boolean, onEdit?: () => void): HTMLElement {
    const spells = isSpellChoice(slot);
    const cards = slot.options.map((o) => {
      const where = takenElsewhere(slots, slot, o.id);
      return card({
        ...(spells ? { spell: o.id } : {}),
        key: `choice-${slot.key}-${o.id}`,
        title: o.name,
        description: o.description,
        compact,
        selected: choices[slot.key] === o.id,
        disabled: where ? `Chosen ${where}` : undefined,
        onPick: () => {
          choices[slot.key] = o.id;
          onEdit?.();
          refresh();
        },
      });
    });
    const g = cardGrid(slot.name, cards);
    if (compact) g.classList.add('tf-cards--compact');
    return g;
  }

  function choicePanel(slots: ChoiceSlot[], slot: ChoiceSlot): HTMLElement {
    const panel = h('section', 'tf-panel');
    panel.append(h('h3', 'tf-panel-title', slot.name));
    panel.append(
      slotCards(slots, slot, slot.options.length > 5),
    );
    return panel;
  }

  /** Origin feat: any of them (the background's own is the default), then its choices. */
  function featPanel(): HTMLElement {
    const panel = h('section', 'tf-panel tf-feat');
    panel.append(h('h3', 'tf-panel-title', 'Origin feat'));
    const row = h('div', 'tf-skills');
    for (const f of options.originFeats) {
      row.append(
        chipToggle(`feat-${f.id}`, f.name, f.id === choices[FEAT_KEY] ? 'on' : 'off', () => {
          featTouched = true;
          setFeat(f.id);
          refresh();
        }),
      );
    }
    panel.append(row);
    const feat = originFeat();
    if (!feat) return panel;
    panel.append(h('p', 'tf-hint', feat.summaries[0] ?? feat.description));
    for (const slot of feat.choices) {
      panel.append(h('h4', 'tf-sub-title', slot.name), slotCards(feat.choices, slot, slot.options.length > 4));
    }
    return panel;
  }

  let nameInput: HTMLInputElement | null = null;

  function stepSummary(): HTMLElement[] {
    const c = klass();
    const sp = species();
    const bg = background();
    const out: HTMLElement[] = [heading('Name your hero', 'Check your choices, then begin.')];

    const nameRow = h('div', 'tf-name-row');
    const input = h('input', 'tf-input');
    input.type = 'text';
    input.maxLength = NAME_MAX;
    input.placeholder = 'Hero name';
    input.value = name;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('aria-label', 'Hero name');
    input.dataset['key'] = 'name';
    input.addEventListener('input', () => {
      name = input.value;
      updateChrome();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && validStep(LAST)) {
        e.preventDefault();
        finish();
      }
    });
    nameInput = input;
    const dice = h('button', 'tf-iconbtn');
    dice.type = 'button';
    dice.setAttribute('aria-label', 'Random name');
    dice.title = 'Random name';
    dice.append(createIcon('dice'));
    dice.addEventListener('click', () => {
      name = RANDOM_NAMES[Math.floor(Math.random() * RANDOM_NAMES.length)] ?? 'Hero';
      input.value = name;
      updateChrome();
      input.focus();
    });
    nameRow.append(input, dice);

    const sheet = h('section', 'tf-panel tf-sheet');
    const kv = (k: string, v: string): HTMLElement => {
      const r = h('div', 'tf-kv');
      r.append(h('span', 'tf-kv-k', k), h('span', 'tf-kv-v', v));
      return r;
    };
    const left = h('div', 'tf-sheet-col');
    left.append(kv('Class', classTitle()));
    if (c) {
      for (const slot of c.choices) {
        const o = slot.options.find((x) => x.id === choices[slot.key]);
        left.append(kv(slot.name, o?.name ?? '–'));
      }
    }
    left.append(
      kv('Species', [sp?.name ?? '–', ...(sp?.choices ?? []).map((slot) => slot.options.find((o) => o.id === choices[slot.key])?.name ?? '')].filter(Boolean).join(', ')),
      kv('Background', bg?.name ?? '–'),
    );
    const chosen = [...skills, ...grantedSkills().filter((s) => !skills.has(s))];
    left.append(kv('Skills', chosen.map(skillName).join(', ') || '–'));
    const feat = originFeat();
    if (feat) {
      const names = feat.choices.map((slot) => slot.options.find((x) => x.id === choices[slot.key])?.name ?? '–');
      const text =
        names.length > 1
          ? `${feat.name}: ${names.slice(0, -1).join(', ')} — ${names[names.length - 1] ?? ''}`
          : names.length === 1
            ? `${feat.name}: ${names[0] ?? ''}`
            : feat.name;
      left.append(kv('Feat', text));
    }
    const right = h('div', 'tf-sheet-col');
    const final = finalScores();
    const grid = h('div', 'tf-scores');
    for (const a of ABILITIES) {
      const t = h('div', 'tf-score');
      t.append(
        h('span', 'tf-score-name', a.toUpperCase()),
        h('span', 'tf-score-val', String(final[a])),
        h('span', 'tf-score-mod', fmtSigned(abilityMod(final[a]))),
      );
      grid.append(t);
    }
    right.append(grid);
    sheet.append(left, right);
    if (portrait) {
      const big = largePortraitEl(portrait, 128, `${sp?.name ?? 'Hero'} portrait`);
      big.classList.add('tf-create-portrait');
      out.push(big);
    }
    out.push(nameRow, sheet);
    return out;
  }

  const STEP_BUILDERS: (() => HTMLElement[])[] = [stepClass, stepStyle, stepSpecies, stepBackground, stepSummary];

  // ---------------------------------------------------------------------
  // Frame
  // ---------------------------------------------------------------------
  const root = h('div', 'tf-screen tf-screen--creation');
  const frame = h('div', 'tf-create');
  const head = h('header', 'tf-create-head');
  head.append(h('h1', 'tf-create-title', 'Create your hero'));
  const stepper = h('ol', 'tf-stepper');
  const stepBtns: HTMLButtonElement[] = STEP_LABELS.map((label, i) => {
    const li = h('li', 'tf-stepper-li');
    const b = h('button', 'tf-stepper-item');
    b.type = 'button';
    b.dataset['key'] = `step-${i}`;
    b.append(h('span', 'tf-stepper-num', String(i + 1)), h('span', 'tf-stepper-label', label));
    b.addEventListener('click', () => {
      if (i <= step || reachable(i)) {
        step = i;
        refresh();
      }
    });
    li.append(b);
    stepper.append(li);
    return b;
  });
  head.append(stepper);
  const body = h('main', 'tf-create-body');
  const foot = h('footer', 'tf-create-foot');
  const back = button('tf-btn tf-back', 'Back', () => goBack());
  const quick = button('tf-btn tf-qs', 'Quick start', () => quickStart());
  quick.title = 'Pick defaults and skip to the summary';
  const next = h('button', 'tf-btn tf-btn--primary tf-next');
  next.type = 'button';
  next.addEventListener('click', () => goNext());
  const spacer = h('div', 'tf-spacer');
  foot.append(back, spacer, quick, next);
  frame.append(head, body, foot);
  root.append(frame);

  // Optional hero preview (wide screens only, via CSS): one model in its own small canvas, updated on species, class and kit picks (the kit sets the gear it wears).
  const lookCanvas = h('canvas', 'tf-create-look') as HTMLCanvasElement;
  lookCanvas.setAttribute('aria-hidden', 'true');
  frame.append(lookCanvas);
  let lookView: { show(v: VisualSpec[]): Promise<void>; dispose(): void } | null = null;
  let lookFailed = false;
  let lookKey = '';
  function updateLook(): void {
    const sp = speciesId || options.species[0]?.id || '';
    const key = `${sp}|${classId}|${choices[KIT_KEY] ?? ''}|${choices[FUR_KEY] ?? ''}|${choices[SKIN_KEY] ?? ''}|${choices['hoplingSize'] ?? ''}|${portrait}`;
    if (lookFailed || key === lookKey || !sp || !classId || !root.isConnected || getComputedStyle(lookCanvas).display === 'none') return;
    lookKey = key;
    void (async () => {
      try {
        if (!lookView) {
          const [{ HeroPreview }, { kitVisual }] = await Promise.all([import('../render/heroPreview'), import('../game/heroLook')]);
          const view = new HeroPreview(lookCanvas, { turntable: true, spacing: 1.8, minDist: 3.8 });
          lookView = {
            show: (v) => view.show(v),
            dispose: () => view.dispose(),
          };
          lookPreviewVisual = kitVisual;
        }
        if (lookPreviewVisual) await lookView.show([lookPreviewVisual(sp, classId, choices[KIT_KEY] ?? '', choices, portrait)]);
      } catch (err) {
        console.warn('Hero preview unavailable', err);
        lookFailed = true;
      }
    })();
  }
  let lookPreviewVisual: ((s: string, c: string, p: string, ch?: Record<string, string>, face?: string) => VisualSpec) | null = null;
  // Free the GL context when the screen leaves the document.
  const lookWatch = new MutationObserver(() => {
    if (root.isConnected) return;
    lookWatch.disconnect();
    lookView?.dispose();
    lookView = null;
    lookFailed = true;
  });
  lookWatch.observe(document.body, { childList: true, subtree: true });

  function goBack(): void {
    if (step > 0) {
      step--;
      refresh();
    } else cancel?.();
  }

  function finish(): void {
    if (validStep(LAST) && reachable(LAST)) done(build());
  }

  function goNext(): void {
    if (!validStep(step)) return;
    if (step === LAST) finish();
    else {
      step++;
      refresh();
    }
  }

  function updateChrome(): void {
    stepBtns.forEach((b, i) => {
      const ok = i <= step || reachable(i);
      b.classList.toggle('is-current', i === step);
      b.classList.toggle('is-done', i < step && validStep(i));
      b.classList.toggle('is-locked', !ok);
      b.setAttribute('aria-disabled', String(!ok));
      if (i === step) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    });
    back.hidden = step === 0 && !cancel;
    quick.hidden = step !== 0;
    next.textContent = step === LAST ? 'Begin' : 'Next';
    next.disabled = !validStep(step);
    // Keep the current step visible when the stepper scrolls (phones).
    const cur = stepBtns[step];
    if (cur) {
      const li = cur.parentElement;
      if (li) stepper.scrollLeft = li.offsetLeft - (stepper.clientWidth - li.offsetWidth) / 2;
    }
  }

  function refresh(): void {
    rebuildPreserving(body, root, () => {
      body.replaceChildren(...(STEP_BUILDERS[step]?.() ?? []));
    });
    updateChrome();
    updateLook();
    focusStart();
  }

  /** Keyboard players start on the picked card (or the name field): the step never opens with focus nowhere. */
  function focusStart(): void {
    const a = document.activeElement;
    if (a instanceof HTMLElement && a !== document.body && root.contains(a) && !a.closest('[hidden]') && !a.matches(':disabled')) return;
    const el =
      body.querySelector<HTMLElement>('[aria-checked="true"]:not([disabled])') ??
      body.querySelector<HTMLElement>('input:not([disabled]), button:not([disabled])') ??
      (next.disabled ? null : next);
    el?.focus({ preventScroll: true });
  }

  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (step > 0 || cancel)) {
      e.preventDefault();
      goBack();
      return;
    }
    // Enter on the picked card (or with nothing focused) goes on to the next step.
    if (e.key === 'Enter' && !e.defaultPrevented && !e.ctrlKey && !e.altKey && !e.metaKey && !next.disabled) {
      const t = e.target;
      const onPicked = t instanceof HTMLElement && body.contains(t) && t.getAttribute('aria-checked') === 'true';
      if (onPicked || t === document.body || t === root) {
        e.preventDefault();
        goNext();
      }
    }
  });

  {
    const first = classCardList[0];
    if (first) pickClassCard(first);
    const bg = options.backgrounds[0];
    if (bg) pickBackground(bg.id);
  }
  refresh();
  queueMicrotask(focusStart);
  void nameInput;
  return root;
}
