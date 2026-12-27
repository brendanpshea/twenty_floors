import type {
  CharacterBuild,
  CreationOptions,
  GameUi,
  GearIntent,
  GearModel,
  HubIntent,
  HelpMode,
  PuzzleKind,
  HubModel,
  HudModel,
  MenuResult,
  InnAfter,
  InnChoice,
  TitleChoice,
  UiIntent,
} from '../core/types';
import './ui.css';
import './screens.css';
import './hud.css';
import { buildCreation } from './creation';
import { createPuzzleView } from './puzzles/view';
import { setGlossaryTooltip } from './glossary';
import { HintManager, buildConfirm, buildHelpChoice, buildHowTo } from './help';
import { h } from './dom';
import { Hud } from './hud';
import { buildHub } from './hub';
import { buildFloorMap } from './floorMap';
import { buildInventory } from './inventory';
import { BossIntroCard } from './bossIntro';
import { TalkOfferCard } from './talk';
import { CageCard } from './cage';
import { NpcCard } from './npc';
import { ParleyOfferCard, createParleyView } from './parley';
import { buildInn, buildInnResult } from './inn';
import { LoadingVeil, buildDeath, buildMenu, buildTitle, buildVictory, showBanner } from './screens';
import { LootToast } from './lootToast';
import { TrackToast } from './trackToast';
import { ActionToasts } from './actionToast';
import { Tooltip } from './tooltip';
import { enableArrowFocus } from './focusNav';

/**
 * Build the DOM overlay inside `root` (the fixed, pointer-events:none #ui-root).
 * Layers, bottom to top: HUD, full-screen screens, banner, tooltip, loading veil.
 *
 * Screen promises: only one full-screen screen exists at a time. Showing a new
 * one while an earlier screen's promise is still pending removes the old DOM
 * immediately and disarms its callbacks; that earlier promise never settles.
 */
export function createUi(root: HTMLElement): GameUi {
  const ui = h('div', 'tf-ui');
  const hudLayer = h('div', 'tf-layer tf-layer--hud');
  const screenLayer = h('div', 'tf-layer tf-layer--screen');
  const bannerLayer = h('div', 'tf-layer tf-layer--banner');
  const introLayer = h('div', 'tf-layer tf-layer--bossintro');
  const lootLayer = h('div', 'tf-layer tf-layer--loot');
  const toastLayer = h('div', 'tf-layer tf-layer--atoast');
  const trackLayer = h('div', 'tf-layer tf-layer--track');
  const hintLayer = h('div', 'tf-layer tf-layer--hint');
  const confirmLayer = h('div', 'tf-layer tf-layer--confirm');
  const puzzleLayer = h('div', 'tf-layer tf-layer--puzzle');
  const tipLayer = h('div', 'tf-layer tf-layer--tip');
  const loading = new LoadingVeil();
  ui.append(hudLayer, hintLayer, screenLayer, bannerLayer, introLayer, lootLayer, toastLayer, trackLayer, confirmLayer, puzzleLayer, tipLayer, loading.el);
  root.append(ui);

  // Arrow keys move focus between controls in screens and dialogs (Tab works as before).
  enableArrowFocus(screenLayer);
  enableArrowFocus(confirmLayer);

  // Block the browser's own gestures on our UI (pinch/double-tap zoom, text selection).
  ui.addEventListener('dblclick', (e) => e.preventDefault());

  const tooltip = new Tooltip(tipLayer);
  setGlossaryTooltip(tooltip);
  let intentCb: (i: UiIntent) => void = () => undefined;
  let screenOpen = false;

  const bossIntroCard = new BossIntroCard(introLayer);
  const parleyCard = new ParleyOfferCard(introLayer, async (info) => {
    // "How to play" on the offer card: the practice course over it (the card's own choice stays to be made).
    puzzleOpen = true;
    syncInert();
    try {
      await parleyView.practice(info.companion, info.game, info.theme);
    } finally {
      puzzleOpen = false;
      syncInert();
    }
  });
  const talkCard = new TalkOfferCard(introLayer);
  const cageCard = new CageCard(introLayer);
  const npcCard = new NpcCard(introLayer);
  const lootToast = new LootToast(lootLayer, () => screenOpen || confirmOpen || puzzleOpen);
  const actionToasts = new ActionToasts(toastLayer, () => screenOpen || confirmOpen || puzzleOpen);
  const trackToast = new TrackToast(trackLayer, () => screenOpen || confirmOpen || puzzleOpen);
  const hud = new Hud(
    tooltip,
    (i) => intentCb(i),
    () => !screenOpen && !confirmOpen && !puzzleOpen && !loading.el.classList.contains('is-open'),
  );
  hudLayer.append(hud.el);
  const hints = new HintManager(
    hintLayer,
    (a) => hud.anchorEl(a),
    () => hud.topBottom(),
  );
  let confirmOpen = false;
  let puzzleOpen = false;
  const puzzleView = createPuzzleView(puzzleLayer);
  const parleyView = createParleyView(puzzleLayer);
  // Kinds of lock the player has met (the first time shows the explainer); kept across sessions when storage works.
  const seenKinds = new Set<PuzzleKind>();
  try {
    for (const k of JSON.parse(localStorage.getItem('tf-pz-seen') ?? '[]') as PuzzleKind[]) seenKinds.add(k);
  } catch {
    /* storage unavailable: session only */
  }
  // While a puzzle is open Escape always reaches it, even if focus slipped outside the dialog.
  document.addEventListener(
    'keydown',
    (e) => {
      if (puzzleOpen && e.key === 'Escape' && !puzzleLayer.contains(e.target as Node)) {
        e.preventDefault();
        e.stopPropagation();
        puzzleView.debug.openSkipConfirm();
      }
    },
    true,
  );
  // Esc with focus outside the open screen (a click on the dim area, say) still reaches the screen.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !screenOpen || confirmOpen || puzzleOpen) return;
    const top = screenLayer.firstElementChild;
    if (!top || top.contains(e.target as Node)) return;
    e.preventDefault();
    top.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  });
  let cancelConfirm: (() => void) | null = null;

  /** Disarms the screen currently mounted (so late callbacks cannot fire). */
  let disarm: (() => void) | null = null;

  /** HUD buttons are inert (unfocusable, unclickable) while a screen or the loading veil is up. */
  function syncInert(): void {
    const blocked = screenOpen || confirmOpen || puzzleOpen || loading.el.classList.contains('is-open');
    hudLayer.inert = blocked;
    screenLayer.inert = confirmOpen;
    hintLayer.inert = screenOpen || puzzleOpen || loading.el.classList.contains('is-open');
  }

  function mount(el: HTMLElement, onReplaced: () => void): void {
    tooltip.hide();
    disarm?.();
    disarm = onReplaced;
    screenLayer.replaceChildren(el); // drops the old screen's DOM and its listeners
    screenOpen = true;
    ui.classList.add('has-screen');
    syncInert();
    el.classList.add('is-entering');
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('is-entering')));
    // Keys need a home: a screen that did not take focus itself gets its main button focused.
    queueMicrotask(() => {
      if (!el.isConnected || el.contains(document.activeElement)) return;
      el.querySelector<HTMLElement>('.tf-btn--primary, button:not([disabled])')?.focus({ preventScroll: true });
    });
  }

  function unmount(el: HTMLElement): void {
    if (el.parentElement !== screenLayer) return;
    el.classList.add('is-leaving');
    screenOpen = false;
    disarm = null;
    ui.classList.remove('has-screen');
    syncInert();
    const remove = (): void => el.remove();
    el.addEventListener('transitionend', remove, { once: true });
    window.setTimeout(remove, 400);
  }

  function modal<T>(build: (resolve: (v: T) => void) => HTMLElement): Promise<T> {
    return new Promise<T>((resolve) => {
      let live = true;
      const el = build((v) => {
        if (!live) return; // replaced by a newer screen, or already resolved
        live = false;
        unmount(el);
        resolve(v);
      });
      mount(el, () => {
        live = false;
      });
    });
  }

  return {
    showTitle: (opts) => modal<TitleChoice>((done) => buildTitle(opts.slots, done, opts.confirmAction)),

    setTitleLive: (on: boolean) => {
      for (const el of screenLayer.querySelectorAll('.tf-screen--title')) el.classList.toggle('is-live', on);
    },

    showCreation: (options: CreationOptions) =>
      modal<CharacterBuild | null>((done) => buildCreation(options, done, tooltip, () => done(null))),

    setHud: (model: HudModel) => hud.setHud(model),
    hideHud: () => hud.hide(),
    onIntent: (cb) => {
      intentCb = cb;
    },

    showHub: (model: HubModel, onIntent: (intent: HubIntent) => HubModel) =>
      modal<void>((done) => buildHub(model, onIntent, () => done())),

    showInventory: (model: GearModel, onIntent: (intent: GearIntent) => GearModel) =>
      modal<void>((done) => buildInventory(model, onIntent, () => done())),

    showMap: (model) => modal((done) => buildFloorMap(model, done)),

    showMenu: (state) => modal<MenuResult>((done) => buildMenu(state, done)),

    showHelpChoice: () => modal<HelpMode>((done) => buildHelpChoice(done)),

    showHowToPlay: (opts) =>
      modal<void>((done) => {
        const r = h('div', 'tf-screen tf-screen--creation');
        r.append(buildHowTo(() => done(), 'Done', opts?.controls === true));
        return r;
      }),

    showHint: (hint, onClose) => hints.show(hint, onClose),

    clearHint: (id) => hints.clear(id),

    dismissHint: () => hints.dismiss(),

    modalOpen: () => screenOpen || confirmOpen || puzzleOpen,

    /** A small modal over the running game; it does not replace the current screen. */
    confirm: (q) =>
      new Promise((resolve) => {
        cancelConfirm?.();
        const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        let live = true;
        const finish = (r: { ok: boolean; remember: boolean; alt?: boolean }): void => {
          if (!live) return;
          live = false;
          el.classList.remove('is-in');
          window.setTimeout(() => el.remove(), 180);
          confirmOpen = false;
          cancelConfirm = null;
          syncInert();
          prev?.focus({ preventScroll: true });
          resolve(r);
        };
        const el = buildConfirm(q, finish);
        cancelConfirm = () => finish({ ok: false, remember: false });
        tooltip.hide();
        confirmLayer.replaceChildren(el);
        confirmOpen = true;
        syncInert();
        requestAnimationFrame(() => el.classList.add('is-in'));
      }),

    /** A chest's lock puzzle over the paused game. Always resolves (forcing the lock gives 'skipped'). */
    playPuzzle: async (req) => {
      tooltip.hide();
      puzzleOpen = true;
      syncInert();
      try {
        return await puzzleView.play(req.spec, {
          title: req.title,
          flavor: req.flavor,
          rewards: req.rewards,
          boss: req.boss,
          ...(req.lock ? { lock: req.lock } : {}),
          ...(req.preview ? { preview: req.preview } : {}),
          ...(req.dressing ? { dressing: req.dressing } : {}),
          ...(req.companion ? { companion: req.companion } : {}),
          ...(req.inn ? { inn: true, allowSkip: true } : {}),
          seenKinds: [...seenKinds],
          onExplainerShown: (k) => {
            seenKinds.add(k);
            try {
              localStorage.setItem('tf-pz-seen', JSON.stringify([...seenKinds]));
            } catch {
              /* ignore */
            }
          },
        });
      } finally {
        puzzleOpen = false;
        syncInert();
      }
    },

    /** The parley's knights and knaves puzzle over the paused floor. Always resolves. */
    playParley: async (req) => {
      tooltip.hide();
      puzzleOpen = true;
      syncInert();
      try {
        return await parleyView.play(req);
      } finally {
        puzzleOpen = false;
        syncInert();
      }
    },

    /** The inn: a board of the games, then the card after each. */
    showInn: (model) => modal<InnChoice>((done) => buildInn(model, done)),

    showInnResult: (view) => modal<InnAfter>((done) => buildInnResult(view, done)),

    parleyOffer: (info) => parleyCard.show(info),

    parleyOfferEnd: () => parleyCard.close(),

    talkOffer: (info) => talkCard.show(info),

    talkOfferEnd: () => talkCard.close(),

    cageOffer: (info) => cageCard.show(info),

    cageOfferEnd: () => cageCard.close(),

    npcTalk: (info) => npcCard.show(info),

    npcTalkEnd: () => npcCard.close(),

    showDeath: (info) => modal<'retry' | 'quit'>((done) => buildDeath(info, done)),

    showVictory: (info) => modal<'new' | 'title'>((done) => buildVictory(info, done)),

    banner: (text, subtext, epitaph) => showBanner(bannerLayer, text, subtext, epitaph),

    bossIntro: (info, opts) => bossIntroCard.show(info, opts),

    bossIntroEnd: () => bossIntroCard.close(),

    loot: (event) => lootToast.show(event),

    actionToast: (toast) => actionToasts.show(toast),

    nowPlaying: (info) => void trackToast.show(info.title, info.composer),

    setLoading: (message) => {
      loading.set(message);
      syncInert();
    },
  };
}
