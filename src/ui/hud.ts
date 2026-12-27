import type { CompanionStance, Condition, MonsterTactic, HudAction, HudInitiativeEntry, HudModel, UiIntent } from '../core/types';
import { POLICY_LABEL, nextRiderPolicy } from '../core/riderPolicy';
import { CELL_FEET } from '../core/types';
import type { HpBand } from '../core/hpBand';
import { hpBand, hpBandOf, hpCritical } from '../core/hpBand';
import {
  COST_LABEL,
  KeyedList,
  clamp,
  costMarker,
  h,
  prettifyId,
  setAttr,
  setText,
} from './dom';
import { attachTerm, lookup, setTermText, termSpan } from './glossary';
import { createIcon, swapIcon } from './icons';
import { setSpellIcon, spellIdOfAction } from './spellIcons';
import { QUICK_ACTIONS, SLOT_ACTIONS, actionFor, isTypingTarget, keyLabel } from '../input/keymap';
import { DODGE_KEY, MORE_ACTION_IDS, MORE_KEY, dodgeHintText, splitBarActions } from './actionBar';
import type { Tooltip, TipContent } from './tooltip';
import { getItem } from '../rules';
import { itemGlyph } from './gearView';
import { itemIconFor } from './itemIcons';
import { companionPortraitId, heroPortraitId, setPortrait } from './portraits';
import { ensureMonsterAtlas, setMonsterPortrait, warmMonsterAtlas } from './monsterPortraits';
import { HERO_PANEL_PREF, LOG_PREF, readPref, writePref } from './hudPrefs';

// ---------------------------------------------------------------------------
// Small reusable pieces
// ---------------------------------------------------------------------------

interface Bar {
  el: HTMLElement;
  fill: HTMLElement;
  ghost: HTMLElement;
}

function makeBar(cls: string): Bar {
  const el = h('div', `tf-bar ${cls}`);
  const ghost = h('div', 'tf-bar-ghost');
  const fill = h('div', 'tf-bar-fill');
  el.append(ghost, fill);
  return { el, fill, ghost };
}

/**
 * Fill a bar to `fraction`. An HP bar passes its band (green, amber, red; src/core/hpBand.ts) and whether it is
 * one of the hero's side, whose red bar pulses gently; any other bar (movement) only marks itself low below 30%.
 */
function setBar(bar: Bar, fraction: number, band?: HpBand, ally = false): void {
  const f = `${(clamp(fraction, 0, 1) * 100).toFixed(1)}%`;
  if (bar.fill.style.width !== f) {
    bar.fill.style.width = f;
    bar.ghost.style.width = f;
  }
  if (band === undefined) {
    bar.el.classList.toggle('is-low', fraction <= 0.3);
    return;
  }
  bar.el.classList.toggle('is-hurt', band === 'hurt');
  bar.el.classList.toggle('is-low', band === 'low' && fraction > 0);
  bar.el.classList.toggle('is-ally', ally);
}

/** "Low" next to an HP number, so the band is not told by colour alone. */
function setHpTag(tag: HTMLElement, band: HpBand, shown: boolean): void {
  const on = shown && band === 'low';
  tag.hidden = !on;
  setText(tag, on ? 'Low' : '');
}

/** The plain word on a rider chip: auto (the game decides when it is worth it), always, off. */
export function riderWord(policy: import('../core/types').RiderPolicy): string {
  return POLICY_LABEL[policy].toLowerCase();
}

/** A row of pips for a limited-use feature; past eight uses, plain "n/m". */
function makePips(current: number, max: number): HTMLElement {
  if (max > 8) return h('span', 'tf-res-pips is-numeric', `${current}/${max}`);
  const el = h('span', 'tf-res-pips');
  for (let i = 0; i < max; i++) el.append(h('span', i < current ? 'tf-pip is-full' : 'tf-pip'));
  return el;
}

const BAND_WORD: Record<HpBand, string> = { ok: 'recovered', hurt: 'hurt', low: 'low' };

interface ChipItem {
  el: HTMLElement;
}

function chipList(parent: HTMLElement): KeyedList<Condition, ChipItem> {
  return new KeyedList<Condition, ChipItem>(
    parent,
    (c) => c,
    (c) => {
      const el = h('span', `tf-chip tf-chip--${c}`, prettifyId(c));
      if (lookup(c)) attachTerm(el, c);
      return { el };
    },
    () => undefined,
  );
}

// ---------------------------------------------------------------------------
// Action bar
// ---------------------------------------------------------------------------

interface ActionItem extends ChipItem {
  el: HTMLButtonElement;
  hotkey: HTMLElement;
  icon: HTMLElement;
  name: HTMLElement;
  cost: HTMLElement;
  uses: HTMLElement;
  costKind: string;
  /** The item whose painted icon the button shows ('' for a line-drawn glyph). */
  iconKey: string;
  action: HudAction;
}

interface TileItem extends ChipItem {
  el: HTMLButtonElement;
  letter: HTMLElement;
  glyph: HTMLElement;
  /** An enemy's woodcut portrait in place of its letter (hidden for a monster with none). */
  face: HTMLElement;
  count: HTMLElement;
  /** A gold key badge on a foe that carries the floor's key. */
  key: HTMLElement;
  bar: Bar;
  entry: HudInitiativeEntry;
}

interface PipItem extends ChipItem {
  label: HTMLElement;
  pips: HTMLElement;
  count: number;
}

const STANCES: { id: CompanionStance; label: string; tip: string }[] = [
  { id: 'close', label: 'Close', tip: 'Fights beside you and guards you' },
  { id: 'back', label: 'Back', tip: 'Keeps its distance, avoids melee' },
  { id: 'focus', label: 'Focus', tip: 'Attacks what you attacked last' },
  { id: 'guard', label: 'Guard', tip: 'Holds the gap between you and the enemy.' },
];

/** "Young White Dragon A" -> "YW\u00b7A", "Goblin Boss" -> "GB", "Wyvern A" -> "W\u00b7A". */
/** Phone HUD: a narrow portrait screen, or a short landscape one. The same queries as the phone block in hud.css. */
function phoneHud(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 500px), (max-height: 500px) and (orientation: landscape)').matches;
}

export function tileLabel(name: string, faction: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (faction === 'player') return (words[0]?.charAt(0) ?? '?').toUpperCase();
  let suffix = '';
  if (words.length > 1 && /^[A-Za-z]$/.test(words[words.length - 1] ?? '')) suffix = (words.pop() ?? '').toUpperCase();
  const base = words
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('');
  return suffix ? `${base}\u00b7${suffix}` : base;
}

const TACTICS: Record<MonsterTactic, { label: string; icon: string; tip: string }> = {
  brute: { label: 'Brute', icon: 'slam', tip: 'Closes in, hits hard, shoves you toward edges' },
  skirmisher: { label: 'Skirmisher', icon: 'dash', tip: 'Strikes and withdraws' },
  archer: { label: 'Archer', icon: 'ranged', tip: 'Keeps its distance and uses cover' },
  caster: { label: 'Caster', icon: 'spell', tip: 'Spells and area attacks from the back' },
  leader: { label: 'Leader', icon: 'star', tip: 'Stays behind its guards' },
  controller: { label: 'Controller', icon: 'spell', tip: 'Hides behind its allies and holds, blinds or blesses from afar' },
  lurker: { label: 'Lurker', icon: 'eye', tip: 'Waits unseen and ambushes' },
  guard: { label: 'Guard', icon: 'shield', tip: 'Holds its post' },
};

const ROLE_LABEL = { healer: 'Healer', blaster: 'Blaster', skirmisher: 'Skirmisher' } as const;

/** A bar or menu button's icon: the painted spell icon when the action casts a spell that has one, else the line-drawn glyph. */
/** The painted weapon icon for a weapon attack, else the painted spell icon, else the SVG glyph. */
function setActionIcon(holder: HTMLElement, a: HudAction, weaponPx = 34): void {
  const wdef = a.itemId ? getItem(a.itemId) : undefined;
  if (wdef && itemIconFor(wdef) !== undefined) {
    holder.replaceChildren(itemGlyph(wdef, weaponPx));
    return;
  }
  setSpellIcon(holder, spellIdOfAction(a.id), () => swapIcon(holder, a.icon));
}

export class Hud {
  readonly el: HTMLElement;

  private model: HudModel | null = null;
  private visible = false;

  // top
  private readonly floorLabel = h('span', 'tf-floor');
  private readonly floorNum = h('span', 'tf-floor-n');
  private readonly floorTheme = h('span', 'tf-floor-theme');
  /** The key slot by the floor label: an empty outline while the floor's lock is shut and the key not yet earned, gold once held. */
  private readonly keySlot = h('span', 'tf-keyslot');
  private readonly initWrap = h('div', 'tf-init');
  private readonly initRound = h('div', 'tf-init-round');
  private readonly initList = h('div', 'tf-init-list');
  private readonly tiles: KeyedList<HudInitiativeEntry, TileItem>;

  // target
  private readonly targetEl = h('aside', 'tf-target');
  /** The enemy's woodcut portrait beside its name (hidden for a monster with none). */
  private readonly targetPortrait = h('span', 'tf-mport tf-mport--target');
  private portraitDepth = -1;
  private readonly targetName = h('div', 'tf-target-name');
  private readonly targetKind = h('div', 'tf-target-kind');
  /** The quest in hand, by the floor label: gold once its goal is met. A tap opens the map, where it is marked. */
  private readonly questSlot = h('button', 'tf-keyslot tf-questslot');
  /** "Key" badge on the card of the foe that carries the floor's key. */
  private readonly targetKey = h('span', 'tf-target-key');
  private readonly targetAc = h('div', 'tf-ac tf-ac--small');
  private readonly targetAcNum = h('span', 'tf-ac-num');
  private readonly targetBar = makeBar('tf-bar--hp');
  private readonly targetHpText = h('div', 'tf-target-hp');
  private readonly targetConds = h('div', 'tf-chips');
  private readonly targetCondList: KeyedList<Condition, ChipItem>;
  private readonly targetDesc = h('div', 'tf-target-desc');
  private readonly targetLore = h('figure', 'tf-target-lore');
  private readonly targetHit = h('div', 'tf-target-hit');
  private readonly targetTags = h('div', 'tf-target-tags');
  private readonly flankChip = h('span', 'tf-tag-chip tf-tag-chip--flank');
  private readonly flankText = h('span', '');
  private readonly coverChip = h('span', 'tf-tag-chip tf-tag-chip--cover');
  private readonly coverText = h('span', 'tf-cover-full');
  private readonly coverShort = h('span', 'tf-cover-short');
  private readonly tacticChip = h('span', 'tf-tag-chip tf-tag-chip--tactic');
  private readonly tacticIcon = h('span', 'tf-tag-icon');
  private readonly tacticText = h('span');
  private tacticKey: MonsterTactic | '' = '';
  private readonly pushLine = h('div', 'tf-target-push');
  private readonly pushText = h('span');

  // player
  private readonly playerName = h('div', 'tf-player-name');
  private readonly playerSub = h('div', 'tf-player-sub');
  /** Compact view: one row of small pips (spell slots, then limited-use features). */
  private readonly pipRow = h('div', 'tf-pips');
  /** Expanded view: class line, "Slots" row and the features grouped by source. */
  private readonly detailEl = h('div', 'tf-player-detail');
  private featKey = '';
  private heroOpen = false;
  private readonly playerBar = makeBar('tf-bar--hp');
  private readonly playerHpText = h('div', 'tf-bar-text');
  private readonly playerHpNum = h('span', 'tf-hp-num');
  private readonly playerHpTag = h('span', 'tf-hp-tag');
  /** The soft red edge of the screen while the hero is badly hurt. */
  private readonly vignette = h('div', 'tf-vignette');
  /** Polite screen-reader announcements of the hero's HP band ("HP low: 9 of 40"). */
  private readonly hpLive = h('div', 'tf-sr-only');
  private lastBand: HpBand | null = null;
  private readonly playerTemp = h('div', 'tf-temp');
  private readonly playerTempFill = h('div', 'tf-temp-fill');
  private readonly playerAcNum = h('span', 'tf-ac-num');
  private readonly playerConds = h('div', 'tf-chips');
  private readonly playerCondList: KeyedList<Condition, ChipItem>;
  /** The policy chips of the automatic riders (Smite: Smart), by the action bar. */
  private readonly riderEl = h('div', 'tf-riders');
  private riderKey = '';
  private readonly riderBtns = new Map<string, HTMLButtonElement>();

  // companion
  private readonly compEl = h('section', 'tf-comp');
  private readonly compPortrait = h('span', 'tf-comp-portrait');
  /** The companion's painted face inside the portrait slot (hidden for a companion with none: the role icon shows). */
  private readonly compFace = h('span');
  private readonly compIcon = h('span', 'tf-comp-role');
  private readonly playerFace = h('span', 'tf-player-face');
  private readonly compName = h('span', 'tf-comp-name');
  private readonly compLv = h('span', 'tf-comp-lv');
  private readonly compBar = makeBar('tf-bar--hp tf-bar--thin');
  private readonly compHpText = h('div', 'tf-bar-text');
  private readonly compHpNum = h('span', 'tf-hp-num');
  private readonly compHpTag = h('span', 'tf-hp-tag');
  private readonly compConds = h('div', 'tf-chips');
  private readonly compCondList: KeyedList<Condition, ChipItem>;
  private readonly compResEl = h('div', 'tf-resources');
  private readonly compResList: KeyedList<{ name: string; current: number; max: number }, PipItem>;
  private readonly compDowned = h('div', 'tf-comp-downed', 'Dispersed \u2014 returns on a long rest');
  private readonly compRecall = h('button', 'tf-comp-recall');
  private compRecallHint = '';
  private readonly compCollar = h('div', 'tf-comp-collar');
  private compCollarTip: { name: string; effects: string[] } | null = null;
  /** The one chip that shows the stance and opens the companion menu (stances, then spells cast on it). */
  private readonly stanceChip = h('button', 'tf-stance-chip');
  private readonly stanceChipIcon = h('span', 'tf-stance-chip-icon');
  private readonly stanceChipText = h('span', 'tf-stance-chip-text');
  private readonly compMenu = h('div', 'tf-comp-menu');
  private readonly stanceEl = h('div', 'tf-stance');
  private readonly stanceBtns = new Map<CompanionStance, HTMLButtonElement>();
  private readonly compSpellBox = h('div', 'tf-comp-spells');
  private compSpells: HudAction[] = [];
  private compSpellSig = '';
  private stanceTaught: boolean | null = null;
  private lastActiveTile = '';
  private readonly timedEl = h('div', 'tf-chips tf-timed');
  /** Vanish: "Hidden" while every enemy has lost track of the hero. */
  private readonly hiddenChip = h('span', 'tf-chip tf-chip--hidden');
  /** HOUSE RULE (flight): "Flying" while the hero is aloft. */
  private readonly flyChip = h('span', 'tf-chip tf-chip--hidden');
  /** HOUSE RULE (Downed, not dead): "Down" with the death save pips, or "Stable". */
  private readonly downChip = h('div', 'tf-down');
  private readonly downLabel = h('span', 'tf-down-label');
  private readonly downPips = h('span', 'tf-down-pips');
  private downDown = false;
  private timedKey = '';
  private playerEl: HTMLElement = document.createElement('div');
  private readonly suggestEl = h('div', 'tf-suggest');
  private readonly suggestText = h('span', 'tf-suggest-text');
  private readonly hitLabel = h('span', 'tf-hit-label');
  private readonly hitVal = h('span', 'tf-hit-val');
  private readonly atkEl = h('span', 'tf-atk');
  private atkMax = -1;
  private readonly concEl = h('div', 'tf-conc');
  private readonly concName = h('span', 'tf-conc-name');
  private readonly concRounds = h('span', 'tf-conc-rounds');

  // log
  private readonly logEl = h('section', 'tf-log');
  private readonly logToggle = h('button', 'tf-log-toggle');
  private readonly logList = h('div', 'tf-log-list');
  /** Collapsed log: the latest entry on one line. */
  private readonly logTicker = h('span', 'tf-log-ticker');
  private logRendered: string[] = [];
  private logStick = true;
  private logUserToggled = false;

  // bottom centre
  private readonly promptEl = h('div', 'tf-prompt');
  /** Keyboard players only (CSS): what the keys do while an action is being aimed. */
  private readonly keyHintEl = h('div', 'tf-keyhint');
  private readonly turnRes = h('div', 'tf-turnres');
  private readonly pipAction = h('div', 'tf-tpip tf-tpip--action');
  private readonly pipBonus = h('div', 'tf-tpip tf-tpip--bonus');
  private readonly moveText = h('span', 'tf-move-text');
  private readonly moveBar = makeBar('tf-bar--move');
  private readonly actionsEl = h('div', 'tf-actions');
  private readonly actions: KeyedList<HudAction, ActionItem>;
  private fitKey = '';
  // The "More" menu: rare generic actions (Dodge, Dash, Disengage...) behind one button at the end of the bar.
  private readonly moreBtn = h('button', 'tf-act tf-act--more');
  private readonly morePop = h('div', 'tf-more-pop');
  private moreActions: HudAction[] = [];
  private moreSig = '';

  /**
   * Shrink the buttons (down to a compact size) so all actions fit one row;
   * if they cannot, keep them mid-size and let the bar wrap to more rows.
   */
  private fitActions(n: number): void {
    const a = this.actionsEl;
    const avail = (a.parentElement?.clientWidth ?? 0) - 22;
    const key = `${n}|${avail}`;
    if (n === 0 || key === this.fitKey) return;
    this.fitKey = key;
    a.style.setProperty('--tf-s', '1');
    const first = a.firstElementChild as HTMLElement | null;
    if (!first) return;
    const w1 = first.offsetWidth;
    const gap = 5;
    let pick = 1;
    for (const s of [1, 0.88, 0.76]) {
      if (n * (Math.max(44, w1 * s) + gap) <= avail) {
        pick = s;
        break;
      }
    }
    a.style.setProperty('--tf-s', String(pick));
  }

  private updateOverflowHint: () => void = () => undefined;

  // bottom right
  private readonly endTurn = h('button', 'tf-endturn');
  private readonly endLabel = h('span', 'tf-endturn-label');
  private readonly endHint = h('span', 'tf-endturn-hint');
  private readonly restBtn = h('button', 'tf-rest'); // long rest, Rest here
  private readonly shortBtn = h('button', 'tf-shortrest');
  private readonly mapBtn = h('button', 'tf-iconbtn tf-mapbtn');
  private readonly bagBtn = h('button', 'tf-iconbtn tf-bag');
  private readonly shortBadge = h('span', 'tf-rest-badge');
  private readonly hdEl = h('div', 'tf-hd');
  private readonly hdText = h('span', 'tf-hd-text');
  private readonly hdDie = h('span', 'tf-hd-die');
  private readonly sites = h('div', 'tf-sites');
  private readonly sitesNum = h('span', 'tf-sites-num');

  constructor(
    private readonly tip: Tooltip,
    private readonly emit: (i: UiIntent) => void,
    private readonly isActive: () => boolean,
  ) {
    this.el = h('div', 'tf-hud');
    this.el.hidden = true;

    // ----- top row
    const top = h('div', 'tf-hud-top');
    const tl = h('div', 'tf-tl');
    this.floorLabel.append(this.floorNum, this.floorTheme);
    this.keySlot.hidden = true;
    this.keySlot.append(createIcon('key'));
    this.tip.attach(this.keySlot, () =>
      this.model?.key?.held
        ? { title: 'Key held', sub: "You have this floor's key. Use it on the locked door." }
        : { title: 'Key needed', sub: "This floor has a locked door. Earn its key: clear a guard room, or defeat the foe that carries it." },
    );
    this.questSlot.hidden = true;
    this.questSlot.append(createIcon('flag'));
    this.questSlot.addEventListener('click', () => this.openMap());
    this.tip.attach(this.questSlot, () => ({ title: this.model?.quest?.met ? 'Quest: go back' : 'Quest', sub: `${this.model?.quest?.text ?? ''}.` }));
    tl.append(this.floorLabel, this.keySlot, this.questSlot);
    const menu = h('button', 'tf-iconbtn tf-menu');
    menu.type = 'button';
    menu.setAttribute('aria-label', 'Menu');
    menu.append(createIcon('menu'));
    menu.addEventListener('click', () => this.emit({ type: 'openMenu' }));
    this.tip.attach(menu, () => ({ title: 'Menu', key: 'Esc', body: 'Pause, settings, how to play and controls.' }));
    this.bagBtn.type = 'button';
    this.bagBtn.setAttribute('aria-label', 'Inventory');
    this.bagBtn.dataset['key'] = 'bag';
    this.bagBtn.append(createIcon('bag'));
    this.bagBtn.addEventListener('click', () => this.openBag());
    this.tip.attach(this.bagBtn, () => ({
      title: `Inventory (${keyLabel('inventory')})`,
      body: 'Gear, potions, quick slots, companion collar.',
      warn: this.bagBlocked() ? 'Not during a fight' : undefined,
    }));
    this.mapBtn.type = 'button';
    this.mapBtn.setAttribute('aria-label', 'Floor map');
    this.mapBtn.append(createIcon('map'));
    this.mapBtn.addEventListener('click', () => this.openMap());
    this.tip.attach(this.mapBtn, () => ({ title: 'Floor map', key: 'M', body: 'Where you have been, and what is left there.', warn: this.bagBlocked() ? 'Not during a fight' : undefined }));
    tl.prepend(this.mapBtn);
    tl.prepend(this.bagBtn);
    tl.prepend(menu);

    // Camera buttons (wide screens only; on a phone pinch and drag do the job): zoom in and out, and the camera back on the hero.
    const cam = h('div', 'tf-cam');
    cam.setAttribute('role', 'group');
    cam.setAttribute('aria-label', 'Camera');
    const camBtn = (action: 'zoomIn' | 'zoomOut' | 'recenter', icon: string, label: string, title: string, key: string, body: string): void => {
      const b = h('button', 'tf-iconbtn tf-cam-btn');
      b.type = 'button';
      b.setAttribute('aria-label', label);
      b.append(createIcon(icon));
      b.addEventListener('click', () => this.emit({ type: 'camera', action }));
      this.tip.attach(b, () => ({ title, key, body }));
      cam.append(b);
    };
    camBtn('zoomIn', 'zoomIn', 'Zoom in', 'Zoom in', '+', 'Or scroll the mouse wheel.');
    camBtn('zoomOut', 'zoomOut', 'Zoom out', 'Zoom out', '-', 'Or scroll the mouse wheel.');
    camBtn('recenter', 'recenter', 'Centre on hero', 'Centre on hero', keyLabel('camRecenter'), 'Look at your hero again.');
    this.el.append(cam);

    this.initWrap.append(this.initRound, this.initList);
    this.tiles = new KeyedList<HudInitiativeEntry, TileItem>(
      this.initList,
      (e) => e.id,
      (e) => this.createTile(e),
      (item, e) => this.updateTile(item, e),
    );

    // target
    const tHead = h('div', 'tf-target-head');
    const tAcLabel = h('span', 'tf-ac-label', 'AC');
    attachTerm(tAcLabel, 'armor class');
    this.targetAc.append(tAcLabel, this.targetAcNum);
    this.targetKey.hidden = true;
    this.targetKey.append(createIcon('key'), h('span', 'tf-target-key-text', 'Key'));
    tHead.append(this.targetName, this.targetKey, this.targetAc);
    this.targetBar.el.append(this.targetHpText);
    this.coverChip.append(createIcon('cover'), this.coverText, this.coverShort);
    this.tip.attach(this.coverChip, () => ({
      title: this.coverText.textContent ?? 'Cover',
      body: 'Adds to Armor Class and Dexterity saves against you.',
    }));
    this.tacticChip.append(this.tacticIcon, this.tacticText);
    this.tip.attach(this.tacticChip, () => {
      const t = this.tacticKey ? TACTICS[this.tacticKey] : undefined;
      return t ? { title: t.label, body: t.tip } : null;
    });
    this.flankChip.append(createIcon('melee'), this.flankText);
    this.tip.attach(this.flankChip, () => ({ title: 'Flanked', body: 'An ally stands on its far side. Your melee attacks hit more easily.' }));
    this.targetTags.append(this.flankChip, this.coverChip, this.tacticChip);
    this.pushLine.append(createIcon('warn'), this.pushText);
    this.hitLabel.append(termSpan('Hit chance', 'hit chance'));
    this.targetHit.append(this.hitLabel, this.hitVal);
    this.targetPortrait.hidden = true;
    const tMain = h('div', 'tf-target-main');
    const tCol = h('div', 'tf-target-col');
    tCol.append(tHead, this.targetKind, this.targetBar.el);
    tMain.append(this.targetPortrait, tCol);
    this.targetEl.append(tMain, this.targetConds, this.targetTags, this.pushLine, this.targetDesc, this.targetLore, this.targetHit);
    this.targetCondList = chipList(this.targetConds);

    top.append(tl, this.initWrap, this.targetEl);

    // ----- bottom row
    const bottom = h('div', 'tf-hud-bottom');

    const bl = h('div', 'tf-bl');
    this.logToggle.type = 'button';
    this.logToggle.dataset['key'] = 'log';
    this.logToggle.setAttribute('aria-label', 'Message log');
    const logHead = h('div', 'tf-log-head');
    logHead.append(createIcon('log', 'tf-icon tf-log-icon'), h('span', 'tf-log-title', 'Log'), this.logTicker, createIcon('chevron', 'tf-icon tf-log-chev'));
    this.logToggle.append(logHead);
    this.logToggle.addEventListener('click', () => this.toggleLog());
    this.tip.attach(this.logToggle, () => ({ title: 'Message log', key: keyLabel('log'), body: this.logEl.classList.contains('is-collapsed') ? 'Tap to read more.' : 'Tap to shrink it to one line.' }));
    this.logList.setAttribute('role', 'log');
    this.logList.setAttribute('aria-live', 'off');
    this.logList.addEventListener('scroll', () => {
      const l = this.logList;
      this.logStick = l.scrollHeight - l.scrollTop - l.clientHeight < 10;
    });
    this.logEl.append(this.logToggle, this.logList);
    this.setLogCollapsed(readPref(LOG_PREF) !== true || phoneHud(), false);

    const player = h('section', 'tf-player');
    this.playerEl = player;
    player.tabIndex = 0;
    player.setAttribute('role', 'button');
    player.dataset['key'] = 'hero-panel';
    const pTop = h('div', 'tf-player-top');
    const acBadge = h('div', 'tf-ac');
    acBadge.append(h('span', 'tf-ac-label', 'AC'), this.playerAcNum);
    const pMain = h('div', 'tf-player-main');
    const pHead = h('div', 'tf-player-head');
    pHead.append(this.playerName, this.playerSub, createIcon('chevron', 'tf-icon tf-player-chev'));
    this.playerHpTag.hidden = true;
    this.playerHpText.append(this.playerHpNum, this.playerHpTag);
    this.playerBar.el.append(this.playerHpText);
    this.playerTemp.append(this.playerTempFill);
    this.tip.attach(this.playerTemp, () => ({ title: 'Temporary hit points', body: 'Absorbed before your real hit points. They do not heal and fade at the next rest.' }));
    this.concEl.append(createIcon('stance-focus', 'tf-icon tf-conc-icon'), this.concName, this.concRounds);
    this.tip.attach(this.concEl, () => ({
      title: `Concentrating: ${this.concName.textContent ?? ''}`,
      body: 'Ends if you cast another concentration spell, fail a Constitution save after a hit, or are incapacitated.',
    }));
    this.timedEl.hidden = true;
    this.hiddenChip.append(createIcon('eye-off'), document.createTextNode(' Hidden'));
    this.hiddenChip.hidden = true;
    this.tip.attach(this.hiddenChip, () => ({
      title: 'Hidden',
      body: 'Hidden: end your turn out of sight to hide. Attacking reveals you.',
    }));
    this.flyChip.append(createIcon('eye-off'), document.createTextNode(' Flying'));
    this.flyChip.hidden = true;
    this.tip.attach(this.flyChip, () => ({
      title: 'Flying',
      body: 'About 15 feet up: melee foes without reach or wings cannot hit you, and you cannot melee them. Spells and arrows work as ever. Land from the action bar; under a low ceiling you come down.',
    }));
    this.downChip.append(this.downLabel, this.downPips);
    this.downChip.hidden = true;
    this.tip.attach(this.downChip, () => ({
      title: 'Down',
      body: 'You are unconscious at 0 HP. At the start of your turn roll a death save: 10 or more is a success, less a failure. Three successes: stable. Three failures: you die. Healing gets you up.',
    }));
    pMain.append(pHead, this.playerBar.el, this.playerTemp, this.concEl, this.playerConds, this.downChip, this.hiddenChip, this.flyChip, this.timedEl, this.pipRow, this.detailEl);
    pTop.append(this.playerFace, acBadge, pMain);
    player.append(pTop);
    this.playerCondList = chipList(this.playerConds);
    this.buildCompanion();
    this.compCondList = chipList(this.compConds);
    this.compResList = new KeyedList(
      this.compResEl,
      (r) => r.name,
      (r) => this.createPips(r.name),
      (item, r) => this.updatePips(item, r.current, r.max),
    );
    player.append(this.compEl);
    // Tap the panel to open or close the details (the companion strip has its own controls).
    player.addEventListener('click', (e) => {
      if (e.target instanceof Element && e.target.closest('.tf-comp')) return;
      this.setHeroOpen(!this.heroOpen);
    });
    // Enter and Space on the focused panel are this panel's, not the game's (End Turn).
    player.addEventListener('keydown', (e) => {
      if (e.target !== player || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      e.stopPropagation();
      this.setHeroOpen(!this.heroOpen);
    });
    this.setHeroOpen(readPref(HERO_PANEL_PREF) === true && !phoneHud(), false);
    // Phones: the hero details and the log are sheets; a tap outside puts them away.
    document.addEventListener(
      'pointerdown',
      (e) => {
        const t = e.target;
        if (!phoneHud() || !(t instanceof Node)) return;
        if (this.heroOpen && !this.playerEl.contains(t)) this.setHeroOpen(false);
        if (!this.logEl.classList.contains('is-collapsed') && !this.logEl.contains(t)) this.setLogCollapsed(true);
      },
      true,
    );
    // Phones: the target is a one-line chip; a tap shows or hides the rest.
    this.targetEl.addEventListener('click', () => {
      if (phoneHud()) this.targetEl.classList.toggle('is-expanded');
    });
    bl.append(this.logEl, player);

    const bc = h('div', 'tf-bc');
    this.promptEl.setAttribute('role', 'status');
    const actionPip = h('div', 'tf-tres');
    actionPip.append(this.pipAction, h('span', 'tf-tres-label', 'Action'), this.atkEl);
    this.atkEl.hidden = true;
    this.tip.attach(this.atkEl, () => ({
      title: 'Attacks left this turn',
      sub: this.model?.combat?.attacksLeft ? `${this.model.combat.attacksLeft.current} of ${this.model.combat.attacksLeft.max}` : undefined,
      body: 'Each Attack action attack uses one.',
    }));
    const bonusPip = h('div', 'tf-tres');
    bonusPip.append(this.pipBonus, h('span', 'tf-tres-label', 'Bonus'));
    const move = h('div', 'tf-tres tf-tres--move');
    const moveHead = h('div', 'tf-move-head');
    moveHead.append(h('span', 'tf-tres-label', 'Move'), this.moveText);
    move.append(moveHead, this.moveBar.el);
    this.turnRes.append(actionPip, bonusPip, move);
    this.actionsEl.setAttribute('role', 'toolbar');
    this.actionsEl.setAttribute('aria-label', 'Actions');
    this.buildMore();
    this.actions = new KeyedList<HudAction, ActionItem>(
      this.actionsEl,
      (a) => a.id,
      (a) => this.createAction(a),
      (item, a, i) => this.updateAction(item, a, i),
    );
    this.suggestEl.hidden = true;
    this.suggestEl.append(createIcon('bulb', 'tf-icon tf-suggest-icon'), this.suggestText);
    this.riderEl.hidden = true;
    bc.append(this.suggestEl, this.promptEl, this.keyHintEl, this.turnRes, this.riderEl, this.actionsEl);
    const updateHint = (): void => {
      const a = this.actionsEl;
      a.classList.toggle('can-left', a.scrollLeft > 4);
      a.classList.toggle('can-right', a.scrollLeft + a.clientWidth < a.scrollWidth - 4);
    };
    this.actionsEl.addEventListener('scroll', updateHint, { passive: true });
    window.addEventListener('resize', () => {
      this.fitKey = '';
      if (this.model) this.fitActions(this.model.actions.length);
      updateHint();
    });
    this.updateOverflowHint = updateHint;

    const br = h('div', 'tf-br');
    this.endTurn.type = 'button';
    this.endLabel.textContent = 'End Turn';
    this.endHint.textContent = 'Space';
    this.endTurn.append(this.endLabel, this.endHint);
    this.endTurn.addEventListener('click', () => this.emit({ type: 'endTurn' }));
    this.tip.attach(this.endTurn, () => {
      const text = dodgeHintText(this.model?.combat?.dodgeHint, this.moreActions);
      if (text) return { title: text };
      return { title: 'End Turn', key: keyLabel('confirm'), body: 'Pass to the enemies. Unused movement and actions are lost.' };
    });
    // Long rest: appears only next to a usable rest site, above the (always present) short rest button.
    this.restBtn.type = 'button';
    this.restBtn.hidden = true;
    this.restBtn.append(createIcon('fire'), h('span', 'tf-rest-label', 'Rest here'));
    this.restBtn.addEventListener('click', () => this.emit({ type: 'longRest' }));
    this.tip.attach(this.restBtn, () => ({
      title: 'Rest here',
      body: 'Restores health, Hit Dice and abilities. Once per site.',
    }));

    this.shortBtn.type = 'button';
    this.shortBtn.append(createIcon('rest'), h('span', 'tf-rest-label', 'Short Rest'), this.shortBadge);
    this.shortBtn.addEventListener('click', () => {
      if (this.shortBtn.getAttribute('aria-disabled') === 'true') {
        this.tip.flash(this.shortBtn);
        return;
      }
      this.emit({ type: 'shortRest' });
    });
    this.tip.attach(this.shortBtn, () => {
      const m = this.model;
      if (!m) return null;
      const blocked = this.shortBtn.getAttribute('aria-disabled') === 'true';
      return {
        title: 'Short Rest',
        sub: `${m.shortRestsLeft} left until a long rest`,
        body: `Spend Hit Dice (d${m.hitDice.die}, ${m.hitDice.current} of ${m.hitDice.max} left) to heal. Not with an enemy in view.`,
        warn: blocked ? (m.shortRestBlockedReason ?? 'Not available right now.') : undefined,
      };
    });

    this.sites.setAttribute('role', 'img');
    this.sites.append(createIcon('fire'), this.sitesNum);
    this.tip.attach(this.sites, () => ({
      title: 'Campfires',
      sub: `${this.model?.restSitesLeft ?? 0} left on this floor`,
      body: 'A rest site fully restores you, once.',
    }));
    tl.append(this.sites);
    br.append(this.endTurn, this.restBtn, this.shortBtn);

    bottom.append(bl, bc, br);
    this.vignette.setAttribute('aria-hidden', 'true');
    this.hpLive.setAttribute('aria-live', 'polite');
    this.hpLive.setAttribute('role', 'status');
    this.el.append(this.vignette, top, bottom, this.hpLive, this.morePop, this.compMenu);

    document.addEventListener('keydown', (e) => this.onKey(e));
  }

  // -------------------------------------------------------------------------
  // Companion
  // -------------------------------------------------------------------------

  private buildCompanion(): void {
    this.compEl.hidden = true;
    const head = h('div', 'tf-comp-head');
    this.compFace.hidden = true;
    this.compIcon.append(createIcon('role-healer'));
    this.compPortrait.append(this.compIcon, this.compFace);
    const chip = this.stanceChip;
    chip.type = 'button';
    chip.dataset['key'] = 'stance-chip';
    chip.setAttribute('aria-haspopup', 'menu');
    chip.setAttribute('aria-expanded', 'false');
    chip.append(this.stanceChipIcon, this.stanceChipText, h('span', 'tf-stance-caret', '▾'));
    chip.addEventListener('click', () => {
      chip.classList.remove('is-pulse');
      this.toggleCompMenu();
    });
    chip.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        this.openCompMenu(true);
      }
    });
    this.tip.attach(chip, () => {
      const c = this.model?.companion;
      const s = STANCES.find((x) => x.id === c?.stance);
      return c && s ? { title: `${c.name}: ${s.label}`, key: keyLabel('stance'), body: `${s.tip}. Tap for stances${this.compSpells.length > 0 ? ' and spells' : ''}.` } : null;
    });
    head.append(this.compPortrait, this.compName, this.compLv, chip);
    this.compHpTag.hidden = true;
    this.compHpText.append(this.compHpNum, this.compHpTag);
    this.compBar.el.append(this.compHpText);
    this.compEl.append(head, this.compBar.el, this.compConds, this.compDowned);

    // The menu: the four stances, then what the hero can cast on the companion, then its details.
    const menu = this.compMenu;
    menu.hidden = true;
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Companion');
    this.stanceEl.setAttribute('role', 'group');
    this.stanceEl.setAttribute('aria-label', 'Companion stance');
    for (const st of STANCES) {
      const b = h('button', 'tf-menu-item tf-stance-btn');
      b.type = 'button';
      b.setAttribute('role', 'menuitemradio');
      b.dataset['key'] = `stance-${st.id}`;
      b.append(createIcon(`stance-${st.id}`), h('span', 'tf-menu-name', st.label), h('span', 'tf-menu-sub', st.tip));
      b.setAttribute('aria-label', `${st.label}: ${st.tip}`);
      b.addEventListener('click', () => {
        this.emit({ type: 'setStance', stance: st.id });
        this.closeCompMenu(true);
      });
      this.stanceBtns.set(st.id, b);
      this.stanceEl.append(b);
    }
    this.compCollar.hidden = true;
    this.tip.attach(this.compCollar, () => (this.compCollarTip ? { title: this.compCollarTip.name, body: this.compCollarTip.effects.join('. ') } : null));
    this.compRecall.type = 'button';
    this.compRecall.hidden = true;
    this.compRecall.dataset['key'] = 'recall';
    this.compRecall.addEventListener('click', () => {
      if (!this.compRecall.disabled) {
        this.emit({ type: 'recallCompanion' });
        this.closeCompMenu(false);
      }
    });
    this.tip.attach(this.compRecall, () => ({ title: this.compRecall.textContent ?? 'Recall', body: this.compRecallHint }));
    this.compSpellBox.hidden = true;
    menu.append(h('div', 'tf-menu-head', 'Stance'), this.stanceEl, this.compSpellBox, this.compResEl, this.compCollar, this.compRecall);
    menu.addEventListener('keydown', (e) => {
      const items = [...menu.querySelectorAll<HTMLButtonElement>('button:not([disabled])')];
      const at = items.indexOf(document.activeElement as HTMLButtonElement);
      let next = -1;
      if (e.key === 'ArrowDown') next = (at + 1) % items.length;
      else if (e.key === 'ArrowUp') next = (at - 1 + items.length) % items.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = items.length - 1;
      else if (e.key === 'Tab') {
        this.closeCompMenu(false);
        return;
      }
      if (next >= 0) {
        e.preventDefault();
        items[next]?.focus();
      }
    });
    document.addEventListener(
      'pointerdown',
      (e) => {
        const t = e.target;
        if (menu.hidden || !(t instanceof Node)) return;
        if (menu.contains(t) || this.stanceChip.contains(t)) return;
        this.closeCompMenu(false);
      },
      true,
    );
    window.addEventListener('resize', () => this.closeCompMenu(false));
  }

  private toggleCompMenu(): void {
    if (this.compMenu.hidden) this.openCompMenu(false);
    else this.closeCompMenu(true);
  }

  private openCompMenu(focusFirst: boolean): void {
    if (!this.model?.companion) return;
    this.closeMore(false);
    const menu = this.compMenu;
    menu.hidden = false;
    const r = this.stanceChip.getBoundingClientRect();
    menu.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
    menu.style.bottom = `${Math.max(8, window.innerHeight - r.top + 8)}px`;
    this.stanceChip.setAttribute('aria-expanded', 'true');
    this.tip.hide();
    if (focusFirst) (menu.querySelector<HTMLElement>('.tf-stance-btn.is-active') ?? menu.querySelector<HTMLElement>('button'))?.focus();
  }

  private closeCompMenu(refocus: boolean): void {
    if (this.compMenu.hidden) return;
    this.compMenu.hidden = true;
    this.stanceChip.setAttribute('aria-expanded', 'false');
    if (refocus) this.stanceChip.focus({ preventScroll: true });
  }

  /** The hero's spells that target the companion ("Cure Wounds (Pseudodragon)"), listed in the companion menu. */
  private syncCompSpells(spells: HudAction[]): void {
    this.compSpells = spells;
    this.compSpellBox.hidden = spells.length === 0;
    const sig = spells.map((a) => `${a.id}|${a.name}|${a.enabled}|${a.disabledReason ?? ''}`).join(';');
    if (sig === this.compSpellSig) return;
    this.compSpellSig = sig;
    const focusedKey = this.compSpellBox.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset['key'] : undefined;
    this.compSpellBox.replaceChildren(
      h('div', 'tf-menu-head', 'Cast on companion'),
      ...spells.map((a) => {
        const b = h('button', 'tf-menu-item tf-comp-spell');
        b.type = 'button';
        b.dataset['key'] = a.id;
        b.setAttribute('role', 'menuitem');
        const icon = h('span', 'tf-act-icon');
        setActionIcon(icon, a);
        b.append(icon, h('span', 'tf-menu-name', a.name));
        b.classList.toggle('is-disabled', !a.enabled);
        if (!a.enabled) b.setAttribute('aria-disabled', 'true');
        b.setAttribute('aria-label', `${a.name}${!a.enabled && a.disabledReason ? `, unavailable: ${a.disabledReason}` : ''}`);
        b.addEventListener('click', () => {
          const cur = this.compSpells.find((x) => x.id === a.id) ?? a;
          if (!cur.enabled) {
            this.tip.flash(b);
            return;
          }
          this.closeCompMenu(false);
          this.emit({ type: 'selectAction', actionId: a.id });
        });
        this.tip.attach(b, () => this.actionTip(this.compSpells.find((x) => x.id === a.id) ?? a));
        return b;
      }),
    );
    if (focusedKey) this.compSpellBox.querySelector<HTMLElement>(`[data-key="${CSS.escape(focusedKey)}"]`)?.focus();
  }

  private syncCompanion(m: HudModel): void {
    const c = m.companion;
    this.compEl.hidden = !c;
    this.el.classList.toggle('has-companion', !!c);
    if (!c) {
      this.closeCompMenu(false);
      return;
    }
    this.compEl.classList.toggle('is-downed', c.downed);
    swapIcon(this.compIcon, `role-${c.role}`);
    const face = companionPortraitId(c.id, c.hp, c.maxHp, c.downed || c.dispersed);
    this.compFace.hidden = !face;
    this.compIcon.hidden = !!face;
    this.compPortrait.classList.toggle('has-face', !!face);
    if (face) setPortrait(this.compFace, face, 30, { round: true });
    setText(this.compName, c.name);
    setText(this.compLv, `Lv ${c.level}`);
    const cBand = c.hpBand ?? hpBand(c.hp, c.maxHp);
    setBar(this.compBar, c.downed || c.maxHp <= 0 ? 0 : c.hp / c.maxHp, c.downed ? 'ok' : cBand, true);
    setText(this.compHpNum, c.dispersed ? '' : `${c.hp}/${c.maxHp}`);
    setHpTag(this.compHpTag, cBand, !c.downed && c.hp > 0);
    setAttr(this.compBar.el, 'aria-label', c.dispersed ? `${c.name}: dispersed` : `${c.name} hit points ${c.hp} of ${c.maxHp}`);
    this.compEl.classList.toggle('is-low', !c.downed && c.hp > 0 && cBand === 'low');
    const stance = STANCES.find((x) => x.id === c.stance);
    swapIcon(this.stanceChipIcon, `stance-${c.stance}`);
    setText(this.stanceChipText, stance?.label ?? c.stance);
    setAttr(this.stanceChip, 'aria-label', `${c.name} stance: ${stance?.label ?? c.stance}. Open the companion menu`);
    this.compCondList.sync(c.conditions);
    this.compConds.hidden = c.conditions.length === 0;
    this.compResList.sync(c.resources);
    this.compResEl.hidden = c.resources.length === 0;
    this.compDowned.hidden = !c.downed;
    this.compRecall.hidden = !c.recall;
    if (c.recall) {
      setText(this.compRecall, c.recall.label);
      this.compRecall.disabled = !c.recall.enabled;
      this.compRecallHint = c.recall.hint;
      setAttr(this.compRecall, 'aria-label', `${c.recall.label}. ${c.recall.hint}`);
    }
    this.compCollarTip = c.collar ?? null;
    this.compCollar.hidden = !c.collar;
    setText(this.compCollar, c.collar ? `Collar: ${c.collar.name}` : '');
    setAttr(this.compName, 'title', c.species ? `${c.name} (${c.species})` : null);
    for (const [id, b] of this.stanceBtns) {
      const on = id === c.stance;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-checked', String(on));
    }
    this.syncCompSpells(m.actions.filter((a) => a.forCompanion));
    // The companion has just said "Set my stance below": the chip pulses a few times, once (not on load, not on later floors).
    if (this.stanceTaught === false && c.stanceTaught === true) {
      this.stanceChip.classList.add('is-pulse');
      window.setTimeout(() => this.stanceChip.classList.remove('is-pulse'), 6000);
    }
    this.stanceTaught = c.stanceTaught ?? null;
  }

  /** The element a hint should point at, or null when it is not on screen. */
  anchorEl(a: NonNullable<import('../core/types').HintRequest['anchor']>): HTMLElement | null {
    const visible = (e: HTMLElement | null): HTMLElement | null => (e && !e.hidden && !this.el.hidden && e.getClientRects().length ? e : null);
    if (typeof a === 'object') {
      return visible(this.actions.get(a.actionId)?.el ?? (MORE_ACTION_IDS.has(a.actionId) ? this.moreBtn : null));
    }
    switch (a) {
      case 'actionBar':
        return visible(this.actionsEl);
      case 'bag':
        return visible(this.bagBtn);
      case 'endTurn':
        return visible(this.endTurn) ?? visible(this.restBtn) ?? visible(this.shortBtn);
      case 'player':
        return visible(this.playerEl);
      case 'companion':
        return visible(this.compEl);
      case 'target':
        return visible(this.targetEl);
      case 'rest':
        return visible(this.restBtn) ?? visible(this.shortBtn);
      case 'log':
        return visible(this.logEl);
      case 'initiative':
        return visible(this.initWrap);
      default:
        return null;
    }
  }

  /** Bottom edge of the top row (floor label, initiative strip), for banner-style hints. */
  topBottom(): number {
    let b = 0;
    for (const e of [this.initWrap, this.floorLabel.parentElement]) {
      if (e && e.getClientRects().length) b = Math.max(b, e.getBoundingClientRect().bottom);
    }
    return b;
  }

  // -------------------------------------------------------------------------
  // Visibility
  // -------------------------------------------------------------------------

  show(): void {
    this.visible = true;
    this.el.hidden = false;
  }

  hide(): void {
    this.visible = false;
    this.el.hidden = true;
    this.tip.hide();
  }

  get isVisible(): boolean {
    return this.visible;
  }

  // -------------------------------------------------------------------------
  // Model sync
  // -------------------------------------------------------------------------

  /** The bag is for exploring: not while a fight is on. */
  private bagBlocked(): boolean {
    return this.model?.mode === 'combat';
  }

  private openMap(): void {
    if (this.bagBlocked()) this.tip.flash(this.mapBtn);
    else this.emit({ type: 'openMap' });
  }

  private openBag(): void {
    if (this.bagBlocked()) {
      this.tip.flash(this.bagBtn);
      return;
    }
    this.emit({ type: 'openInventory' });
  }

  setHud(m: HudModel): void {
    this.model = m;
    setAttr(this.bagBtn, 'aria-disabled', m.mode === 'combat' ? 'true' : null);
    setAttr(this.bagBtn, 'aria-label', m.mode === 'combat' ? 'Inventory: not during a fight' : 'Inventory');
    this.bagBtn.classList.toggle('is-disabled', m.mode === 'combat');
    setAttr(this.mapBtn, 'aria-disabled', m.mode === 'combat' ? 'true' : null);
    this.mapBtn.classList.toggle('is-disabled', m.mode === 'combat');
    if (!this.visible) this.show();
    const combat = m.mode === 'combat' && !!m.combat;
    this.el.classList.toggle('is-combat', combat);
    this.el.classList.toggle('is-explore', !combat);

    // Monster portraits: this floor's atlas warms up when the floor starts (idle, low priority); a fight needs it now.
    if (m.floor.depth !== this.portraitDepth) {
      this.portraitDepth = m.floor.depth;
      warmMonsterAtlas(m.floor.depth);
    }
    if (combat) ensureMonsterAtlas(m.floor.depth);
    setText(this.floorNum, `Floor ${m.floor.depth}`);
    setAttr(this.mapBtn, 'data-floor', String(m.floor.depth));
    setText(this.floorTheme, ` · ${m.floor.themeName}`);
    // On a narrow phone the chip has no room: the map button wears the flag (npc.css).
    setAttr(this.mapBtn, 'data-quest', m.quest ? (m.quest.met ? 'met' : 'on') : null);
    this.questSlot.hidden = !m.quest;
    this.questSlot.classList.toggle('is-held', m.quest?.met === true);
    setAttr(this.questSlot, 'aria-label', m.quest ? `Quest: ${m.quest.text}` : null);
    this.keySlot.hidden = !m.key;
    this.keySlot.classList.toggle('is-held', m.key?.held === true);
    setAttr(this.keySlot, 'aria-label', m.key ? (m.key.held ? 'Floor key: held' : 'Floor key: not yet found') : null);

    this.syncPlayer(m);
    this.syncCombat(m);
    this.syncCompanion(m);
    const conc = m.concentration;
    if (conc) {
      setText(this.concName, conc.spellName);
      const left = conc.fightsLeft !== undefined ? `${conc.fightsLeft} fight${conc.fightsLeft === 1 ? '' : 's'}` : `${conc.roundsLeft} round${conc.roundsLeft === 1 ? '' : 's'}`;
      setText(this.concRounds, left);
      setAttr(this.concEl, 'aria-label', `Concentrating on ${conc.spellName}, ${left} left`);
    }
    this.concEl.classList.toggle('is-on', !!conc);
    this.syncTarget(m);
    const { bar, more } = splitBarActions(m.actions.filter((a) => !a.forCompanion));
    this.actions.sync(bar);
    this.syncMore(more);
    this.actionsEl.classList.toggle('is-many', bar.length > 5);
    this.actionsEl.classList.toggle('is-bare', bar.length === 0 && more.length === 0);
    this.updateOverflowHint();
    this.fitActions(bar.length + (more.length > 0 ? 1 : 0));
    this.syncLog(m.log);

    const sug = m.suggestion ?? '';
    this.suggestEl.hidden = sug === '';
    setText(this.suggestText, sug);

    const prompt = m.prompt ?? '';
    setText(this.promptEl, prompt);
    this.promptEl.classList.toggle('is-open', prompt !== '');
    const aiming = m.mode === 'combat' && m.actions.some((a) => a.selected);
    this.keyHintEl.classList.toggle('is-open', aiming);
    if (aiming) setText(this.keyHintEl, `${keyLabel('confirm')} to use it, ${keyLabel('targetNext')} for the next target, Esc to cancel`);

    // Rest controls (exploring only): short rest always present; long rest only beside a usable site.
    setText(this.sitesNum, String(m.restSitesLeft));
    setAttr(this.sites, 'aria-label', `${m.restSitesLeft} rest sites left on this floor`);
    this.sites.classList.toggle('is-none', m.restSitesLeft <= 0);
    this.restBtn.hidden = !(m.canLongRest && !combat);
    setText(this.shortBadge, String(m.shortRestsLeft));
    setAttr(this.shortBtn, 'aria-disabled', m.canShortRest ? null : 'true');
    this.shortBtn.classList.toggle('is-disabled', !m.canShortRest);

    this.tip.refresh();
  }

  private syncPlayer(m: HudModel): void {
    const p = m.player;
    setPortrait(this.playerFace, heroPortraitId({ speciesId: p.speciesId ?? '', ...(p.portrait ? { portrait: p.portrait } : {}) }), 40, { round: true });
    setText(this.playerName, p.name);
    this.playerName.classList.toggle('is-long', p.name.length > 14);
    setAttr(this.playerName, 'title', p.name.length > 14 ? p.name : null);
    setText(this.playerSub, `Lv ${p.level}`);
    setText(this.playerAcNum, String(p.ac));
    const band = p.hpBand ?? hpBand(p.hp, p.maxHp);
    setBar(this.playerBar, p.maxHp > 0 ? p.hp / p.maxHp : 0, band, true);
    setText(this.playerHpNum, `${p.hp} / ${p.maxHp}`);
    setHpTag(this.playerHpTag, band, p.hp > 0);
    this.playerEl.classList.toggle('is-low', band === 'low' && p.hp > 0);
    setAttr(this.playerBar.el, 'aria-label', `Hit points ${p.hp} of ${p.maxHp}${band === 'low' ? ', low' : ''}`);
    // The red edge of the screen: soft while low, beating harder at a tenth or less.
    // (A downed hero keeps the edge at its hardest.)
    const low = (band === 'low' && p.hp > 0) || !!p.down;
    this.vignette.classList.toggle('is-on', low);
    this.vignette.classList.toggle('is-critical', low && (!!p.down || hpCritical(p.hp, p.maxHp)));
    // Tell a screen reader when the band changes (not on the first model, not at 0 HP: the defeat says that).
    if (this.lastBand !== null && band !== this.lastBand && p.hp > 0) {
      setText(this.hpLive, `HP ${BAND_WORD[band]}: ${p.hp} of ${p.maxHp}`);
    }
    this.lastBand = band;
    const hasTemp = p.tempHp > 0;
    this.playerTemp.classList.toggle('is-on', hasTemp);
    this.playerTemp.dataset['label'] = hasTemp ? `+${p.tempHp} temp` : '';
    this.playerTempFill.style.width = `${(clamp(p.maxHp > 0 ? p.tempHp / p.maxHp : 0, 0, 1) * 100).toFixed(1)}%`;
    this.playerCondList.sync(p.conditions);
    this.playerConds.hidden = p.conditions.length === 0;
    this.hiddenChip.hidden = !p.hidden;
    this.flyChip.hidden = !p.aloft;
    this.syncDown(p.down);
    const timed = p.timed ?? [];
    const prepared = p.prepared ?? [];
    const tkey = JSON.stringify([prepared, timed]);
    if (tkey !== this.timedKey) {
      this.timedKey = tkey;
      this.timedEl.replaceChildren();
      // HOUSE RULE (Prepared Hunter): spells cast before the fight, until it starts.
      for (const pr of prepared) {
        const chip = h('span', 'tf-chip tf-chip--timed', `Prepared: ${pr.name}`);
        this.tip.attach(chip, () => ({ title: `Prepared: ${pr.name}`, body: pr.hint }));
        this.timedEl.append(chip);
      }
      for (const t of timed) {
        const chip = h('span', 'tf-chip tf-chip--timed', `${t.name} \u00b7 ${t.fightsLeft} fight${t.fightsLeft === 1 ? '' : 's'}`);
        this.tip.attach(chip, () => ({
          title: t.name,
          sub: `${t.fightsLeft} fight${t.fightsLeft === 1 ? '' : 's'} left`,
          body: t.detail ?? 'Wears off after a few fights.',
        }));
        this.timedEl.append(chip);
      }
      this.timedEl.hidden = timed.length + prepared.length === 0;
    }
    this.syncFeatures(p);
    this.syncRiders(p.riders ?? []);
  }

  private setHeroOpen(open: boolean, persist = true): void {
    this.heroOpen = open;
    this.playerEl.classList.toggle('is-open', open);
    this.playerEl.setAttribute('aria-expanded', String(open));
    this.playerEl.setAttribute('aria-label', open ? 'Hero details, open. Tap to close' : 'Hero details, closed. Tap to open');
    if (persist && !phoneHud()) writePref(HERO_PANEL_PREF, open);
  }

  /**
   * Spell slots and limited-use features. Compact: one row of small pips. Open: a "Slots" row, then the features under
   * a heading for where they come from (class, species, feat, house rule), so a species trait is never read as a class one.
   */
  private syncFeatures(p: HudModel['player']): void {
    const slots = p.slots ?? [];
    const key = JSON.stringify([p.level, p.className, slots, p.resources]);
    if (key === this.featKey) return;
    this.featKey = key;
    const roman = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];
    const row = this.pipRow;
    const detail = this.detailEl;
    row.replaceChildren();
    detail.replaceChildren(h('div', 'tf-player-class', `Level ${p.level} ${p.className}`));
    const group = (label: string, current: number, max: number, body?: string): HTMLElement => {
      const g = h('span', 'tf-pg');
      g.setAttribute('role', 'img');
      g.setAttribute('aria-label', `${label}: ${current} of ${max}`);
      g.append(makePips(current, max));
      this.tip.attach(g, () => ({ title: label, sub: `${current} of ${max}`, body }));
      return g;
    };
    for (const s of slots) row.append(group(`Spell slots, level ${s.level}`, s.current, s.max, 'Casting a spell spends one. A long rest restores them all.'));
    for (const r of p.resources) row.append(group(r.name, r.current, r.max));
    row.hidden = slots.length + p.resources.length === 0;

    if (slots.length > 0) {
      const line = h('div', 'tf-res tf-res--slots');
      line.append(h('span', 'tf-res-label', 'Slots'));
      for (const s of slots) {
        const g = h('span', 'tf-slot-level');
        if (slots.length > 1) g.append(h('span', 'tf-slot-roman', roman[s.level] ?? String(s.level)));
        g.append(makePips(s.current, s.max));
        g.setAttribute('role', 'img');
        g.setAttribute('aria-label', `Level ${s.level} slots: ${s.current} of ${s.max}`);
        line.append(g);
      }
      this.tip.attach(line, () => ({ title: 'Spell slots', body: 'Casting a spell spends one. A long rest restores them all.' }));
      detail.append(line);
    }
    const order: { id: NonNullable<HudModel['player']['resources'][number]['source']>; head: (n?: string) => string }[] = [
      { id: 'class', head: (n) => (n ? `Class · ${n}` : 'Class') },
      { id: 'species', head: (n) => (n ? `Species · ${n}` : 'Species') },
      { id: 'feat', head: () => 'Feat' },
      { id: 'house', head: () => 'House rule' },
    ];
    for (const g of order) {
      const mine = p.resources.filter((r) => (r.source ?? 'class') === g.id);
      if (mine.length === 0) continue;
      detail.append(h('div', 'tf-feat-head', g.head(mine[0]?.sourceName)));
      for (const r of mine) {
        const line = h('div', 'tf-res');
        line.setAttribute('aria-label', `${r.name}: ${r.current} of ${r.max}`);
        line.append(h('span', 'tf-res-label', r.name), makePips(r.current, r.max));
        detail.append(line);
      }
    }
  }

  /** One chip per automatic rider: "Hunter's Mark: auto". Click (or Enter/Space) cycles auto, always, off. */
  private syncRiders(riders: NonNullable<HudModel['player']['riders']>): void {
    const key = riders.map((r) => r.id).join('|');
    if (key !== this.riderKey) {
      this.riderKey = key;
      this.riderEl.replaceChildren();
      this.riderBtns.clear();
      for (const r of riders) {
        const b = h('button', 'tf-rider');
        b.type = 'button';
        b.dataset['key'] = `rider-${r.id}`;
        b.addEventListener('click', () => {
          const cur = this.model?.player.riders?.find((x) => x.id === r.id);
          if (cur) this.emit({ type: 'setRiderPolicy', riderId: r.id, policy: nextRiderPolicy(cur.policy) });
        });
        this.tip.attach(b, () => {
          const cur = this.model?.player.riders?.find((x) => x.id === r.id);
          return cur ? { title: `${cur.name}: ${riderWord(cur.policy)}`, body: cur.hint } : null;
        });
        this.riderBtns.set(r.id, b);
        this.riderEl.append(b);
      }
    }
    this.riderEl.hidden = riders.length === 0;
    for (const r of riders) {
      const b = this.riderBtns.get(r.id);
      if (!b) continue;
      setText(b, `${r.name}: ${riderWord(r.policy)}`);
      b.dataset['policy'] = r.policy;
      setAttr(b, 'aria-label', `${r.name}: ${riderWord(r.policy)}. ${r.hint}`);
    }
  }

  private syncCombat(m: HudModel): void {
    const c = m.combat;
    if (m.mode !== 'combat' || !c) {
      this.tiles.sync([]);
      return;
    }
    setText(this.initRound, `Round ${c.round}`);
    this.tiles.sync(c.initiative);
    this.initList.classList.toggle('is-dense', c.initiative.length > 8);
    const active = c.initiative.find((e) => e.active)?.id ?? '';
    if (active !== this.lastActiveTile) {
      this.lastActiveTile = active;
      const el = this.tiles.get(active)?.el;
      if (el) {
        const list = this.initList;
        list.scrollLeft = el.offsetLeft - (list.clientWidth - el.offsetWidth) / 2;
      }
    }
    const atk = c.attacksLeft;
    this.atkEl.hidden = !atk;
    if (atk) {
      if (this.atkMax !== atk.max) {
        this.atkMax = atk.max;
        this.atkEl.replaceChildren();
        for (let i = 0; i < atk.max; i++) this.atkEl.append(createIcon('melee', 'tf-icon tf-atk-pip'));
      }
      const kids = this.atkEl.children;
      for (let i = 0; i < kids.length; i++) kids[i]?.classList.toggle('is-spent', i >= atk.current);
      setAttr(this.atkEl, 'aria-label', `Attacks left this turn: ${atk.current} of ${atk.max}`);
    }
    this.pipAction.classList.toggle('is-spent', !c.actionAvailable);
    this.pipBonus.classList.toggle('is-spent', !c.bonusAvailable);
    this.pipAction.setAttribute('aria-label', c.actionAvailable ? 'Action available' : 'Action used');
    this.pipBonus.setAttribute('aria-label', c.bonusAvailable ? 'Bonus action available' : 'Bonus action used');
    setText(this.moveText, `${Math.max(0, Math.round(c.movementLeft * CELL_FEET))} ft`);
    setBar(this.moveBar, c.speed > 0 ? c.movementLeft / c.speed : 0);

    const turn = c.playerTurn;
    setText(this.endLabel, turn ? 'End Turn' : this.downDown ? 'You are down.' : 'Enemy turn…');
    this.endHint.hidden = !turn;
    this.endTurn.disabled = !turn;
    this.endTurn.classList.toggle('is-waiting', !turn);
    this.el.classList.toggle('is-enemy-turn', !turn);
  }

  /** The "Down" chip: a word and six pips (check marks for saved, crosses for failed). */
  private syncDown(d: HudModel['player']['down']): void {
    this.downChip.hidden = !d;
    this.downDown = !!d;
    this.playerEl.classList.toggle('is-down', !!d);
    if (!d) return;
    setText(this.downLabel, d.stable ? 'Stable' : 'Down');
    const pips = (n: number, on: string): string => Array.from({ length: 3 }, (_, i) => (i < n ? on : '\u25cb')).join('');
    setText(this.downPips, d.stable ? '' : `${pips(d.successes, '\u2713')} ${pips(d.failures, '\u2717')}`);
    setAttr(this.downChip, 'aria-label', d.stable ? 'Stable' : `Down. Death saves: ${d.successes} saved, ${d.failures} failed`);
  }

  private syncTarget(m: HudModel): void {
    const t = m.target;
    this.targetEl.classList.toggle('is-open', !!t);
    if (!t) {
      this.targetEl.classList.remove('is-expanded');
      return;
    }
    const friendly = t.faction !== undefined ? t.faction === 'ally' || t.faction === 'player' : !!m.companion && m.companion.name === t.name;
    this.targetEl.classList.toggle('is-friendly', friendly);
    setText(this.targetName, t.name);
    setText(this.targetKind, t.kind ?? '');
    this.targetKind.hidden = !t.kind;
    this.targetKey.hidden = !t.key;
    setMonsterPortrait(this.targetPortrait, friendly ? undefined : t.defId, t.instanceId ?? t.name, m.floor.depth, 'target');
    setText(this.targetAcNum, String(t.ac));
    const tFrac = t.maxHp > 0 ? t.hp / t.maxHp : 0;
    setBar(this.targetBar, tFrac, hpBandOf(tFrac));
    setText(this.targetHpText, `${t.hp} / ${t.maxHp}`);
    this.targetCondList.sync(t.conditions);
    this.targetConds.hidden = t.conditions.length === 0;
    setTermText(this.targetDesc, t.description ?? '');
    this.targetDesc.hidden = !t.description;
    this.targetLore.hidden = !t.lore;
    if (t.lore) {
      const lore = t.lore;
      const bits: HTMLElement[] = [h('blockquote', 'tf-epitaph-text', lore.text)];
      if (lore.original) bits.push(h('blockquote', 'tf-epitaph-orig', lore.original));
      bits.push(h('figcaption', 'tf-epitaph-by', `— ${lore.attribution}`));
      this.targetLore.replaceChildren(...bits);
    }
    // Tactical info (enemies only)
    const cover = !friendly && (t.cover === 2 || t.cover === 5) ? t.cover : 0;
    this.coverChip.hidden = cover === 0;
    if (cover) {
      setText(this.coverText, cover === 2 ? 'Half cover +2' : 'Three-quarters cover +5');
      setText(this.coverShort, cover === 2 ? '½ cover +2' : '¾ cover +5');
    }
    const tac = !friendly && t.tactic ? t.tactic : undefined;
    this.tacticChip.hidden = !tac;
    if (tac) {
      this.tacticKey = tac;
      setText(this.tacticText, TACTICS[tac].label);
      swapIcon(this.tacticIcon, TACTICS[tac].icon);
    }
    const flanked = !friendly ? (t.flanked ?? 0) : 0;
    this.flankChip.hidden = flanked === 0;
    if (flanked) setText(this.flankText, `Flanked +${flanked}`);
    this.targetTags.hidden = cover === 0 && !tac && !flanked;
    const push = !friendly ? t.pushInto : undefined;
    const rune = !friendly ? t.rune : undefined;
    this.pushLine.hidden = (!push || push.hazard === 'none') && !rune;
    if (rune && (!push || push.hazard === 'none')) setText(this.pushText, rune);
    if (push && push.hazard !== 'none') {
      const text =
        push.hazard === 'fall'
          ? `Shove \u2192 falls: ${push.damage}`
          : push.hazard === 'lava'
            ? `Shove \u2192 lava: ${push.damage}`
            : push.hazard === 'thinIce'
              ? `Shove \u2192 thin ice: ${push.damage} cold`
              : `Shove \u2192 ${push.hazard}`;
      setText(this.pushText, text);
    }
    const hit = friendly ? undefined : t.hitChance;
    this.targetHit.hidden = hit === undefined;
    if (hit !== undefined) {
      setText(this.hitVal, ` ${Math.round(hit * 100)}%`);
      this.targetHit.dataset['tier'] = hit >= 0.65 ? 'high' : hit >= 0.35 ? 'mid' : 'low';
    }
  }

  // -------------------------------------------------------------------------
  // Log
  // -------------------------------------------------------------------------

  private toggleLog(): void {
    this.setLogCollapsed(!this.logEl.classList.contains('is-collapsed'));
  }

  private setLogCollapsed(collapsed: boolean, persist = true): void {
    this.logEl.classList.toggle('is-collapsed', collapsed);
    this.logToggle.setAttribute('aria-expanded', String(!collapsed));
    if (persist && !phoneHud()) writePref(LOG_PREF, !collapsed);
    this.scrollLogToEnd(true);
  }

  private scrollLogToEnd(force = false): void {
    if (force || this.logStick) {
      this.logList.scrollTop = this.logList.scrollHeight;
      if (force) this.logStick = true;
    }
  }

  private syncLog(log: string[]): void {
    const MAX = 80;
    setText(this.logTicker, log[log.length - 1] ?? '');
    const next = log.length > MAX ? log.slice(log.length - MAX) : log;
    const prev = this.logRendered;
    // Find how many lines were appended: the kept part of `next` must equal a suffix of `prev`.
    let appended = -1;
    for (let a = 0; a <= next.length; a++) {
      const keep = next.length - a;
      if (keep > prev.length) continue;
      let same = true;
      for (let i = 0; i < keep; i++) {
        if (next[i] !== prev[prev.length - keep + i]) {
          same = false;
          break;
        }
      }
      if (same) {
        appended = a;
        break;
      }
    }
    if (appended === 0 && next.length === prev.length) return;
    if (appended < 0) {
      this.logList.replaceChildren();
      for (const line of next) this.logList.append(h('div', 'tf-log-line', line));
    } else {
      const keep = next.length - appended;
      const drop = prev.length - keep;
      for (let i = 0; i < drop; i++) this.logList.firstElementChild?.remove();
      for (let i = next.length - appended; i < next.length; i++) {
        this.logList.append(h('div', 'tf-log-line', next[i] ?? ''));
      }
    }
    this.logRendered = next.slice();
    const force = this.logEl.classList.contains('is-collapsed');
    this.scrollLogToEnd(force);
    // Layout may still settle (fonts, panel width): re-pin on the next frame.
    requestAnimationFrame(() => this.scrollLogToEnd(force));
  }

  // -------------------------------------------------------------------------
  // Initiative
  // -------------------------------------------------------------------------

  private createTile(e: HudInitiativeEntry): TileItem {
    const el = h('button', 'tf-tile');
    el.type = 'button';
    const letter = h('span', 'tf-tile-letter');
    const glyph = h('span', 'tf-tile-glyph');
    glyph.hidden = true;
    const bar = makeBar('tf-bar--mini');
    const count = h('span', 'tf-tile-count');
    count.hidden = true;
    const face = h('span', 'tf-mport tf-mport--tile');
    face.hidden = true;
    const key = h('span', 'tf-tile-key');
    key.hidden = true;
    key.append(createIcon('key'));
    el.append(letter, glyph, face, count, key, bar.el);
    const item: TileItem = { el, letter, glyph, face, count, key, bar, entry: e };
    el.addEventListener('click', () => {
      if (!item.entry.lair) this.emit({ type: 'selectCreature', creatureId: item.entry.id });
    });
    this.tip.attach(el, () => ({
      title: item.entry.count ? `${item.entry.name} \u00d7${item.entry.count}` : item.entry.name,
      sub: item.entry.lair ? item.entry.lair : item.entry.dead ? 'Fallen' : `${Math.round(item.entry.hpFraction * 100)}% health${item.entry.surprised ? ' · Surprised' : ''}${item.entry.ambush ? ' · Ambush turn' : ''}${item.entry.key ? ' · Carries the key' : ''}`,
    }));
    return item;
  }

  private updateTile(item: TileItem, e: HudInitiativeEntry): void {
    item.entry = e;
    const comp = e.faction === 'ally' && this.model?.companion?.name === e.name ? this.model.companion : undefined;
    const cls = `tf-tile tf-tile--${e.faction}${e.lair ? ' tf-tile--lair' : ''}${e.chip ? ' tf-tile--wide' : ''}${comp ? ' is-companion' : ''}${e.active ? ' is-active' : ''}${e.dead ? ' is-dead' : ''}${e.surprised ? ' is-surprised' : ''}`;
    if (item.el.className !== cls) item.el.className = cls;
    const label = e.chip ?? (e.lair ? 'Lair' : tileLabel(e.name, e.faction));
    setText(item.letter, label);
    item.letter.dataset['len'] = String(label.length);
    const hasFace = e.faction === 'enemy' && setMonsterPortrait(item.face, e.defId, e.id, this.model?.floor.depth ?? 1, 'tile');
    if (!hasFace) item.face.hidden = true;
    item.letter.hidden = !!comp || hasFace;
    item.glyph.hidden = !comp;
    item.count.hidden = !e.count;
    item.key.hidden = !e.key || e.dead;
    setText(item.count, e.count ? `\u00d7${e.count}` : '');
    if (comp) swapIcon(item.glyph, `role-${comp.role}`);
    setBar(item.bar, e.dead ? 0 : e.hpFraction, e.dead ? 'ok' : hpBandOf(e.hpFraction), e.faction !== 'enemy');
    setAttr(item.el, 'aria-label', `${e.name}${e.count ? ` x${e.count}` : ''}${e.active ? ', active' : ''}${e.dead ? ', fallen' : ''}${e.surprised ? ', surprised' : ''}${e.key && !e.dead ? ', carries the key' : ''}`);
    setAttr(item.el, 'data-name', e.name);
    setAttr(item.el, 'aria-current', e.active ? 'true' : null);
  }

  // -------------------------------------------------------------------------
  // Resources
  // -------------------------------------------------------------------------

  private createPips(name: string): PipItem {
    const el = h('div', 'tf-res');
    const label = h('span', 'tf-res-label', name);
    const pips = h('span', 'tf-res-pips');
    el.append(label, pips);
    return { el, label, pips, count: -1 };
  }

  private updatePips(item: PipItem, current: number, max: number): void {
    const asNumbers = max > 8;
    if (asNumbers) {
      item.pips.className = 'tf-res-pips is-numeric';
      setText(item.pips, `${current}/${max}`);
      item.count = -1;
      return;
    }
    if (item.count !== max) {
      item.pips.className = 'tf-res-pips';
      item.pips.replaceChildren();
      for (let i = 0; i < max; i++) item.pips.append(h('span', 'tf-pip'));
      item.count = max;
    }
    const kids = item.pips.children;
    for (let i = 0; i < kids.length; i++) kids[i]?.classList.toggle('is-full', i < current);
    setAttr(item.el, 'aria-label', `${item.label.textContent ?? ''}: ${current} of ${max}`);
  }

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------

  private createAction(a: HudAction): ActionItem {
    const el = h('button', 'tf-act');
    el.type = 'button';
    const hotkey = h('span', 'tf-act-key');
    const icon = h('span', 'tf-act-icon');
    const name = h('span', 'tf-act-name');
    const cost = h('span', 'tf-act-cost');
    const uses = h('span', 'tf-act-uses');
    el.append(hotkey, icon, name, cost, uses);
    const item: ActionItem = { el, hotkey, icon, name, cost, uses, costKind: '', iconKey: '', action: a };
    el.addEventListener('click', () => this.activate(item));
    this.tip.attach(el, () => this.actionTip(item.action), () => this.promptEl.parentElement);
    return item;
  }

  private updateAction(item: ActionItem, a: HudAction, index: number): void {
    item.action = a;
    const slotAction = SLOT_ACTIONS[index];
    setText(item.hotkey, slotAction ? keyLabel(slotAction) : '');
    // Items (potions, the weapon of an attack) show their painted icon; anything else, or an item with none, the line-drawn glyph.
    const def = a.itemId ? getItem(a.itemId) : undefined;
    const weaponWithoutIcon = def?.kind === 'weapon' && itemIconFor(def) === undefined;
    if (def && !weaponWithoutIcon) {
      if (item.iconKey !== def.id) {
        item.iconKey = def.id;
        item.icon.replaceChildren(itemGlyph(def, 34));
      }
      if (item.icon.querySelector('.tf-item-img') === null && item.icon.firstElementChild?.tagName === 'svg') item.iconKey = '';
    } else {
      item.iconKey = '';
      setActionIcon(item.icon, a);
    }
    setText(item.name, a.name);
    if (item.costKind !== a.cost) {
      item.costKind = a.cost;
      item.cost.replaceChildren(costMarker(a.cost));
    }
    const hasUses = a.usesLeft !== undefined;
    item.uses.hidden = !hasUses;
    if (hasUses) setText(item.uses, String(a.usesLeft));
    item.el.classList.toggle('is-disabled', !a.enabled);
    item.el.classList.toggle('is-selected', a.selected);
    item.el.classList.toggle('is-suggested', !!a.suggested && a.enabled && !a.selected);
    item.el.classList.toggle('is-urgent', !!a.urgent && a.enabled && !a.selected);
    item.el.classList.toggle('is-empty', hasUses && a.usesLeft === 0);
    setAttr(item.el, 'aria-disabled', a.enabled ? null : 'true');
    setAttr(item.el, 'aria-pressed', String(a.selected));
    const usesText = hasUses ? `, ${a.usesLeft} left` : '';
    const reason = !a.enabled && a.disabledReason ? `, unavailable: ${a.disabledReason}` : '';
    const urgent = a.urgent && a.enabled ? ', recommended: your HP is low' : '';
    setAttr(item.el, 'aria-label', `${a.name}, ${COST_LABEL[a.cost]}${usesText}${reason}${urgent}`);
  }

  private actionTip(a: HudAction): TipContent {
    const slot = this.actionItems().findIndex((it) => it.action.id === a.id);
    const slotAction = slot >= 0 ? SLOT_ACTIONS[slot] : undefined;
    return {
      title: a.name,
      spell: spellIdOfAction(a.id),
      key: slotAction ? keyLabel(slotAction) : a.id === 'dodge' ? DODGE_KEY : undefined,
      cost: a.cost,
      sub: a.usesLeft !== undefined ? `${a.usesLeft} use${a.usesLeft === 1 ? '' : 's'} left` : undefined,
      body: a.description,
      warn: !a.enabled ? (a.disabledReason ?? 'Not available right now.') : undefined,
    };
  }

  // -------------------------------------------------------------------------
  // More menu
  // -------------------------------------------------------------------------

  private buildMore(): void {
    const b = this.moreBtn;
    b.type = 'button';
    b.hidden = true;
    b.dataset['key'] = 'more';
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', 'false');
    b.setAttribute('aria-label', `More actions (${MORE_KEY})`);
    const icon = h('span', 'tf-act-icon', '\u22ef');
    icon.classList.add('tf-act-icon--text');
    b.append(h('span', 'tf-act-key', MORE_KEY), icon, h('span', 'tf-act-name', 'More'));
    b.addEventListener('click', () => this.toggleMore());
    b.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        this.openMore(true);
      }
    });
    this.tip.attach(b, () => ({
      title: 'More actions',
      body: `Press ${MORE_KEY} to open, ${DODGE_KEY} to Dodge. Dash: click a far square. Disengage: walk away.`,
    }));
    this.actionsEl.append(b);

    const pop = this.morePop;
    pop.hidden = true;
    pop.setAttribute('role', 'menu');
    pop.setAttribute('aria-label', 'More actions');
    pop.addEventListener('keydown', (e) => {
      const items = [...pop.querySelectorAll<HTMLButtonElement>('button')];
      const at = items.indexOf(document.activeElement as HTMLButtonElement);
      let next = -1;
      if (e.key === 'ArrowDown') next = (at + 1) % items.length;
      else if (e.key === 'ArrowUp') next = (at - 1 + items.length) % items.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = items.length - 1;
      else if (e.key === 'Tab') {
        this.closeMore(false);
        return;
      }
      if (next >= 0) {
        e.preventDefault();
        items[next]?.focus();
      }
    });
    document.addEventListener(
      'pointerdown',
      (e) => {
        const t = e.target;
        if (pop.hidden || !(t instanceof Node)) return;
        if (pop.contains(t) || this.moreBtn.contains(t)) return;
        this.closeMore(false);
      },
      true,
    );
    window.addEventListener('resize', () => this.closeMore(false));
  }

  private syncMore(more: HudAction[]): void {
    this.moreActions = more;
    const b = this.moreBtn;
    b.hidden = more.length === 0;
    b.classList.toggle('is-suggested', more.some((a) => a.suggested && a.enabled));
    if (more.length === 0) this.closeMore(false);
    const sig = more.map((a) => `${a.id}|${a.name}|${a.enabled}|${a.cost}|${a.disabledReason ?? ''}|${a.suggested ? 1 : 0}`).join(';');
    if (sig === this.moreSig) return;
    this.moreSig = sig;
    const pop = this.morePop;
    const hadFocus = pop.contains(document.activeElement);
    const focusedKey = hadFocus ? (document.activeElement as HTMLElement).dataset['key'] : undefined;
    pop.replaceChildren(...more.map((a) => this.moreItem(a)));
    if (focusedKey) pop.querySelector<HTMLElement>(`[data-key="${CSS.escape(focusedKey)}"]`)?.focus();
  }

  private moreItem(a: HudAction): HTMLButtonElement {
    const el = h('button', 'tf-more-item');
    el.type = 'button';
    el.dataset['key'] = a.id;
    el.setAttribute('role', 'menuitem');
    const icon = h('span', 'tf-act-icon');
    setActionIcon(icon, a, 34);
    const cost = h('span', 'tf-more-cost');
    cost.append(costMarker(a.cost));
    el.append(icon, h('span', 'tf-more-name', a.name), cost);
    if (a.id === 'dodge') el.append(h('span', 'tf-more-key', DODGE_KEY));
    el.classList.toggle('is-disabled', !a.enabled);
    el.classList.toggle('is-suggested', !!a.suggested && a.enabled);
    if (!a.enabled) el.setAttribute('aria-disabled', 'true');
    el.setAttribute('aria-label', `${a.name}, ${COST_LABEL[a.cost]}${!a.enabled && a.disabledReason ? `, unavailable: ${a.disabledReason}` : ''}`);
    el.addEventListener('click', () => this.activateMore(a.id));
    this.tip.attach(el, () => this.actionTip(this.moreActions.find((x) => x.id === a.id) ?? a));
    return el;
  }

  private activateMore(id: string): void {
    const a = this.moreActions.find((x) => x.id === id);
    if (!a) return;
    if (!a.enabled) {
      const el = this.morePop.querySelector<HTMLElement>(`[data-key="${CSS.escape(id)}"]`);
      if (el) this.tip.flash(el);
      return;
    }
    this.closeMore(true);
    this.emit({ type: 'selectAction', actionId: id });
  }

  private toggleMore(): void {
    if (this.morePop.hidden) this.openMore(false);
    else this.closeMore(true);
  }

  private openMore(focusFirst: boolean): void {
    if (this.moreActions.length === 0) return;
    const pop = this.morePop;
    pop.hidden = false;
    const r = this.moreBtn.getBoundingClientRect();
    pop.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
    pop.style.bottom = `${Math.max(8, window.innerHeight - r.top + 8)}px`;
    this.moreBtn.setAttribute('aria-expanded', 'true');
    this.moreBtn.classList.add('is-selected');
    this.tip.hide();
    if (focusFirst) pop.querySelector<HTMLElement>('button')?.focus();
  }

  private closeMore(refocus: boolean): void {
    if (this.morePop.hidden) return;
    this.morePop.hidden = true;
    this.moreBtn.setAttribute('aria-expanded', 'false');
    this.moreBtn.classList.remove('is-selected');
    if (refocus) this.moreBtn.focus({ preventScroll: true });
  }

  private activate(item: ActionItem): void {
    const a = item.action;
    if (a.selected) this.emit({ type: 'cancel' });
    else if (a.enabled) this.emit({ type: 'selectAction', actionId: a.id });
    else this.tip.flash(item.el);
  }

  // -------------------------------------------------------------------------
  // Keyboard
  // -------------------------------------------------------------------------

  private onKey(e: KeyboardEvent): void {
    if (!this.visible || !this.isActive() || !this.model) return;
    if (isTypingTarget(e.target)) return;
    // Esc closes the More menu; with it shut, Esc is the game's (aim, hint, pause menu).
    if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey && !this.morePop.hidden) {
      this.closeMore(true);
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey && !this.compMenu.hidden) {
      this.closeCompMenu(true);
      e.preventDefault();
      return;
    }
    if (e.repeat) return;
    // Keys pressed inside the More menu navigate it.
    if (e.target instanceof Element && e.target.closest('[role="menu"]')) return;
    const action = actionFor(e);
    if (action === null) return;
    const slot = SLOT_ACTIONS.indexOf(action);
    if (slot >= 0) {
      const found = this.actionItems()[slot];
      if (found) {
        this.activate(found);
        e.preventDefault();
      }
      return;
    }
    const quick = QUICK_ACTIONS.indexOf(action);
    if (quick >= 0) {
      const potions = this.model.actions.filter((a) => (a.id.startsWith('drink_') || a.id.startsWith('use_')) && !MORE_ACTION_IDS.has(a.id));
      const a = potions[quick];
      const found = a ? this.actionItems().find((it) => it.action.id === a.id) : undefined;
      if (found) {
        this.activate(found);
        e.preventDefault();
      }
      return;
    }
    switch (action) {
      case 'stance': {
        if (!this.model.companion) return;
        const order = STANCES.map((s) => s.id);
        const next = order[(order.indexOf(this.model.companion.stance) + 1) % order.length];
        if (next) this.emit({ type: 'setStance', stance: next });
        e.preventDefault();
        return;
      }
      case 'log':
        this.toggleLog();
        e.preventDefault();
        return;
      case 'map':
        this.openMap();
        e.preventDefault();
        return;
      case 'more':
        // M is the More menu in a fight and the map outside one.
        if (!this.bagBlocked()) {
          this.openMap();
          e.preventDefault();
          return;
        }
        if (this.moreActions.length > 0) {
          if (this.morePop.hidden) this.openMore(true);
          else this.closeMore(true);
          e.preventDefault();
        }
        return;
      case 'dodge':
        if (this.moreActions.some((a) => a.id === 'dodge')) {
          this.activateMore('dodge');
          e.preventDefault();
        }
        return;
      case 'inventory':
      case 'character':
        this.openBag();
        e.preventDefault();
        return;
      default:
        return;
    }
  }

  /** The action-bar buttons in order (the More button is not one). */
  private actionItems(): ActionItem[] {
    const out: ActionItem[] = [];
    for (const el of this.actionsEl.children) {
      const f = this.findActionByEl(el);
      if (f) out.push(f);
    }
    return out;
  }

  private findActionByEl(el: Element | undefined): ActionItem | undefined {
    if (!el || !this.model) return undefined;
    for (const a of this.model.actions) {
      const it = this.actions.get(a.id);
      if (it && it.el === el) return it;
    }
    return undefined;
  }
}
