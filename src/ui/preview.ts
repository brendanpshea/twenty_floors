/** Dev harness for the UI. Open dev/ui-preview.html; see the `?screen=` values in SCREENS. */
import type { GearModel, HubIntent, HubModel, HudModel, ItemDef, SaveSlotView, UiIntent } from '../core/types';
import { createUi } from './index';
import { visitInn } from '../game/inn';
import { getCreationOptions } from '../rules';
import { casterHud, combatHud, crowdedInitiative, levelUpFor, refreshPack, withComparisons, withPack, exploreHud, rangerHud, makeCompanionHubModel, makeHubModel, makeSmithHubModel, withCompanion } from './mocks';
import { inputText } from '../input/device';
import { MusicController } from '../audio/music/controller';
import { warmPortraits } from './portraits';
import { OffscreenMarks } from './offscreenMarks';
import { memoryStore } from '../audio/music/settings';

const rootEl = document.getElementById('ui-root');
if (!rootEl) throw new Error('#ui-root missing');
const ui = createUi(rootEl);
warmPortraits();
const params = new URLSearchParams(location.search);
// The creation screen shows the real rules data. ?fake=1 adds a second Fighter subclass, a Paladin and a Ranger (cloned from the Fighter) to check the layout.
const creationOptions = structuredClone(getCreationOptions());
if (params.get('fake')) {
  const fighter = creationOptions.classes[0];
  if (fighter) {
    fighter.subclasses = [...(fighter.subclasses ?? []), { id: 'wizard_knight', name: 'Wizard Knight', summary: 'Spells in armor.', castingAbility: 'int' }];
    creationOptions.classes.push(
      { ...structuredClone(fighter), id: 'paladin', name: 'Paladin', description: 'A holy warrior.', subclasses: [{ id: 'devotion', name: 'Oath of Devotion', summary: 'Light and honor.' }], castingAbility: 'cha' },
      { ...structuredClone(fighter), id: 'ranger', name: 'Ranger', description: 'A hunter of the wild.', subclasses: [{ id: 'hunter', name: 'Hunter', summary: 'Marks and tracks.' }], castingAbility: 'wis' },
    );
  }
}
const bgFirst = params.get('bgfirst');
if (bgFirst) creationOptions.backgrounds.sort((a, b) => Number(b.id === bgFirst) - Number(a.id === bgFirst));

// ---------------------------------------------------------------------------
// Status line and toolbar
// ---------------------------------------------------------------------------

const status = document.createElement('div');
status.className = 'pv-status';
const w = window as unknown as { __log: string[] };
w.__log = [];
function say(msg: string): void {
  status.textContent = msg;
  w.__log.push(msg);
}

document.getElementById('fake-canvas')?.addEventListener('pointerdown', () => say('click reached the canvas'));

// ---------------------------------------------------------------------------
// HUD state
// ---------------------------------------------------------------------------

let hud: HudModel = combatHud();
let enemyTimer = 0;

function pushHud(): void {
  const heroName = params.get('hero');
  if (heroName) hud.player.name = heroName;
  ui.setHud(structuredClone(hud));
}

function log(line: string): void {
  hud.log = [...hud.log, line];
}

ui.onIntent((i: UiIntent) => {
  say(`intent: ${JSON.stringify(i)}`);
  switch (i.type) {
    case 'selectAction':
      hud.actions = hud.actions.map((a) => ({ ...a, selected: a.id === i.actionId }));
      hud.prompt = 'Choose a target';
      break;
    case 'cancel':
      if (hud.concentration) delete hud.concentration; // preview: Escape ends concentration so the exit animation can be seen
      hud.actions = hud.actions.map((a) => ({ ...a, selected: false }));
      hud.prompt = undefined;
      break;
    case 'endTurn': {
      const c = hud.combat;
      if (!c || !c.playerTurn) return;
      c.playerTurn = false;
      hud.prompt = undefined;
      hud.actions = hud.actions.map((a) => ({ ...a, selected: false, enabled: false, disabledReason: 'Not your turn.' }));
      c.initiative = c.initiative.map((e) => ({ ...e, active: e.id === 'boss' }));
      log('Goblin Boss attacks Hero with Scimitar: 15 vs AC 18, miss.');
      window.clearTimeout(enemyTimer);
      enemyTimer = window.setTimeout(() => {
        const cc = hud.combat;
        if (!cc) return;
        cc.playerTurn = true;
        cc.round += 1;
        cc.movementLeft = cc.speed;
        cc.actionAvailable = true;
        cc.bonusAvailable = true;
        cc.initiative = cc.initiative.map((e) => ({ ...e, active: e.id === 'player' }));
        hud.player.hp = Math.max(1, hud.player.hp - 3);
        hud.actions = combatHud().actions;
        log(`Round ${cc.round}.`);
        pushHud();
      }, 1600);
      break;
    }
    case 'shortRest':
      hud.player.hp = hud.player.maxHp;
      hud.shortRestsLeft = Math.max(0, hud.shortRestsLeft - 1);
      hud.canShortRest = false;
      hud.shortRestBlockedReason = 'Nothing to recover.';
      hud.hitDice = { ...hud.hitDice, current: Math.max(0, hud.hitDice.current - 1) };
      log('You rest and bind your wounds.');
      break;
    case 'selectCreature':
      if (hud.target) hud.target = { ...hud.target, name: i.creatureId };
      break;
    case 'longRest':
      hud.player.hp = hud.player.maxHp;
      hud.canLongRest = false;
      hud.restSitesLeft = Math.max(0, hud.restSitesLeft - 1);
      hud.hitDice = { ...hud.hitDice, current: hud.hitDice.max };
      log('You rest by the fire and wake fully restored.');
      break;
    case 'setStance':
      if (hud.companion) hud.companion = { ...hud.companion, stance: i.stance };
      break;
    case 'openMenu':
      run('menu');
      return;
  }
  pushHud();
});

// ---------------------------------------------------------------------------
// Hub state
// ---------------------------------------------------------------------------

function hubHandler(model: { current: HubModel }): (i: HubIntent) => HubModel {
  return (i) => {
    say(`hub intent: ${JSON.stringify(i)}`);
    const m = model.current;
    const ch = m.character;
    switch (i.type) {
      case 'buy': {
        const entry = m.shop.find((s) => s.item.id === i.itemId);
        if (entry && ch.gold >= entry.price) {
          ch.gold -= entry.price;
          m.items[i.itemId] = entry.item;
          const stack = ch.inventory.find((s) => s.itemId === i.itemId);
          if (stack) stack.quantity += 1;
          else ch.inventory.push({ itemId: i.itemId, quantity: 1 });
        }
        break;
      }
      case 'smithUpgrade': {
        // A rough stand-in for the rules: pay, swap the item for its upgrade (named by the entry), drop the entry.
        const e = m.smith?.entries.find((x) => x.itemId === i.itemId && x.step === i.step && x.slot === i.slot);
        if (e && e.ok && m.smith) {
          ch.gold -= e.price;
          m.items[e.to] = { ...(m.items[e.itemId] as ItemDef), id: e.to, name: e.toName };
          const stack = ch.inventory.find((s) => s.itemId === e.itemId);
          if (stack) stack.itemId = e.to;
          if (e.slot) ch.equipped[e.slot] = e.to;
          m.smith.entries = m.smith.entries.filter((x) => x.key !== e.key);
          for (const x of m.smith.entries) {
            x.ok = ch.gold >= x.price && m.smith.level >= x.needLevel;
            if (x.ok) delete x.reason;
            else x.reason = m.smith.level < x.needLevel ? `Needs level ${x.needLevel}` : 'Not enough gold';
          }
        }
        break;
      }
      case 'sell': {
        const e = m.smith?.sell.find((x) => x.itemId === i.itemId);
        if (e && m.smith && (!e.inUse || i.confirm)) {
          ch.gold += e.price;
          ch.inventory = ch.inventory.filter((s) => s.itemId !== i.itemId);
          for (const k of Object.keys(ch.equipped) as (keyof typeof ch.equipped)[]) if (ch.equipped[k] === i.itemId) delete ch.equipped[k];
          m.smith.sell = m.smith.sell.filter((x) => x.itemId !== i.itemId);
        }
        break;
      }
      case 'equip': {
        const kind = m.items[i.itemId]?.kind;
        const wslot = m.items[i.itemId]?.slot;
        if (wslot) {
          const key = wslot === 'ring' ? (ch.worn?.ring ? 'ring2' : 'ring') : wslot;
          ch.worn = { ...(ch.worn ?? {}), [key]: i.itemId };
          break;
        }
        if (kind === 'armor') ch.equipped.armor = i.itemId;
        else if (kind === 'shield') ch.equipped.offHand = i.itemId;
        else if (m.items[i.itemId]?.weapon?.melee === false) ch.equipped.ranged = i.itemId;
        else ch.equipped.mainHand = i.itemId;
        break;
      }
      case 'confirmLevelUp':
        if (m.levelUp) {
          ch.level = m.levelUp.toLevel;
          ch.maxHp += m.levelUp.hpGain;
          ch.hp = ch.maxHp;
          m.levelUp = undefined;
        }
        break;
      case 'unequip': {
        for (const k of Object.keys(ch.worn ?? {}) as (keyof NonNullable<typeof ch.worn>)[]) if (ch.worn?.[k] === i.itemId) delete ch.worn[k];
        for (const k of Object.keys(ch.equipped) as (keyof typeof ch.equipped)[]) if (ch.equipped[k] === i.itemId) delete ch.equipped[k];
        ch.attuned = (ch.attuned ?? []).filter((x) => x !== i.itemId);
        break;
      }
      case 'attune':
        if ((ch.attuned ?? []).length < 3 && !(ch.attuned ?? []).includes(i.itemId)) ch.attuned = [...(ch.attuned ?? []), i.itemId];
        break;
      case 'unattune':
        ch.attuned = (ch.attuned ?? []).filter((x) => x !== i.itemId);
        break;
      case 'setQuickSlot': {
        const q = [...(m.quickSlots ?? [null, null, null, null])];
        q[i.slot] = i.itemId ? { itemId: i.itemId, count: 1 } : null;
        m.quickSlots = q;
        break;
      }
      case 'chooseCompanion':
        if (m.companions && m.companions.chosenId !== i.id) {
          m.companions = { ...m.companions, chosenId: i.id };
          delete m.companionName;
        }
        break;
      case 'nameCompanion': {
        // The game sanitizes; the preview does a rough version of it.
        const name = i.name.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 20);
        if (name) m.companionName = name;
        else delete m.companionName;
        break;
      }
      case 'equipCollar': {
        const st = ch.inventory.find((x) => x.itemId === i.itemId);
        if (st) st.quantity -= 1;
        ch.inventory = ch.inventory.filter((x) => x.quantity > 0);
        if (m.companionCollar) ch.inventory.push({ itemId: m.companionCollar, quantity: 1 });
        m.companionCollar = i.itemId;
        break;
      }
      case 'removeCollar':
        if (m.companionCollar) ch.inventory.push({ itemId: m.companionCollar, quantity: 1 });
        delete m.companionCollar;
        break;
      case 'chooseStairs':
        if (m.stairs) m.stairs = { ...m.stairs, chosen: i.id };
        m.nextThemeName = m.stairs?.options.find((o) => o.id === i.id)?.themeName ?? m.nextThemeName;
        break;
      case 'descend':
        break;
    }
    m.shop = m.shop.map((s) => ({ ...s, affordable: s.price <= ch.gold }));
    if (m.itemNotes) refreshPack(m);
    return m;
  };
}

// ---------------------------------------------------------------------------
// Screens
// ---------------------------------------------------------------------------

type Runner = () => void;

const filledSlots: SaveSlotView[] = [
  { slot: 1, state: 'filled', hero: 'Brenna', className: 'Fighter', level: 7, depth: 8, theme: 'The Stonebound Hold', themeId: 'hold', speciesId: 'dwarf', portrait: 'hero_dwarf_6', savedAt: '2026-11-27T19:42:00Z' },
  { slot: 2, state: 'empty' },
  { slot: 3, state: 'empty' },
];

const SCREENS: Record<string, Runner> = {
  title: () => {
    ui.hideHud();
    void ui.showTitle({ slots: filledSlots }).then((r) => say(`title -> ${JSON.stringify(r)}`));
  },
  'title-nosave': () => {
    ui.hideHud();
    void ui.showTitle({ slots: [1, 2, 3].map((slot) => ({ slot: slot as 1 | 2 | 3, state: 'empty' as const })) }).then((r) => say(`title -> ${JSON.stringify(r)}`));
  },
  'title-three': () => {
    ui.hideHud();
    void ui
      .showTitle({
        slots: [
          { slot: 1, state: 'filled', hero: 'Brenna', className: 'Fighter', level: 7, depth: 8, theme: 'The Stonebound Hold', themeId: 'hold', speciesId: 'dwarf', portrait: 'hero_dwarf_6', companion: 'Pip', savedAt: '2026-11-27T19:42:00Z' },
          { slot: 2, state: 'filled', hero: 'Whisk', className: 'Rogue', level: 3, depth: 3, theme: 'The Sundered Depths', themeId: 'depths', speciesId: 'whiskerfolk', portrait: 'hero_whiskerfolk_2', savedAt: '2026-11-20T10:05:00Z' },
          { slot: 3, state: 'filled', hero: 'Thistle', className: 'Wizard', level: 12, depth: 13, theme: 'The Foundry', themeId: 'foundry', speciesId: 'hopling', portrait: 'hero_hopling_3', companion: 'Sphinx of Wonder', savedAt: '2026-11-25T08:30:00Z', victories: 1 },
        ],
        confirmAction: async () => true,
      })
      .then((r) => say(`title -> ${JSON.stringify(r)}`));
  },
  'title-slots': () => {
    ui.hideHud();
    void ui
      .showTitle({
        slots: [
          { slot: 1, state: 'filled', hero: 'Brenna', className: 'Fighter', level: 7, depth: 8, theme: 'The Sunken Crypt', themeId: 'crypt', speciesId: 'elf', portrait: 'hero_elf_3', companion: 'Pip', savedAt: '2026-11-27T19:42:00Z' },
          { slot: 2, state: 'empty' },
          { slot: 3, state: 'damaged' },
        ],
        confirmAction: async () => true,
      })
      .then((r) => say(`title -> ${JSON.stringify(r)}`));
  },
  // The inn, with the real flow over the real puzzle and parley screens (ratings kept in memory only): ?screen=inn
  inn: () => {
    ui.hideHud();
    const store = new Map<string, string>();
    void visitInn({
      ui,
      storage: { get: (k) => store.get(k) ?? null, set: (k, v) => void store.set(k, v), remove: (k) => void store.delete(k) },
      newSeed: () => Math.floor(Math.random() * 2_000_000_000),
    }).then(() => say('inn -> back to the title'));
  },
  'inn-result': () => {
    ui.hideHud();
    void ui.showInnResult?.({ game: 'Rune Lock', headline: 'Solved', won: true, detail: '1:12, 1 hint', levelBefore: 3, levelAfter: 4, played: 3 }).then((r) => say(`inn result -> ${r}`));
  },
  creation: () => {
    ui.hideHud();
    void ui.showCreation(creationOptions).then((b) => say(`creation -> ${JSON.stringify(b)}`));
  },
  'hud-explore': () => {
    hud = exploreHud();
    pushHud();
  },
  // The "now playing" note over exploring: ?screen=hud-nowplaying
  'hud-nowplaying': () => {
    hud = exploreHud();
    pushHud();
    ui.nowPlaying?.({ title: 'Gnossienne No. 2', composer: 'Erik Satie' });
  },
  // The owner's screen: level-2 Orc Ranger, pseudodragon, potions, Hunter's Mark.
  'hud-ranger': () => {
    hud = rangerHud('explore');
    pushHud();
  },
  'hud-caster-combat': () => {
    hud = casterHud();
    pushHud();
  },
  'hud-ranger-combat': () => {
    hud = rangerHud('combat');
    pushHud();
  },
  'hud-rest': () => {
    hud = exploreHud();
    hud.canShortRest = true;
    hud.canLongRest = true;
    pushHud();
  },
  // Combat with a chosen enemy targeted and in the strip: ?screen=hud-monster&m=bandit&name=Bandit&id=m_3_1&depth=5
  'hud-monster': () => {
    hud = combatHud();
    const defId = params.get('m') ?? 'goblin_warrior';
    const name = params.get('name') ?? 'Goblin';
    const id = params.get('id') ?? 'm_1_0';
    hud.floor = { ...hud.floor, depth: Number(params.get('depth') ?? 2) };
    if (hud.combat) {
      hud.combat.initiative = [
        { id: 'player', name: 'Grukk', faction: 'player', hpFraction: 0.7, active: true, dead: false },
        { id, name, faction: 'enemy', hpFraction: 0.6, active: false, dead: false, defId },
        { id: 'm_1_1', name, faction: 'enemy', hpFraction: 1, active: false, dead: false, defId },
        { id: 'm_1_2', name: 'Dragon', faction: 'enemy', hpFraction: 1, active: false, dead: false, defId: 'young_red_dragon' },
      ];
    }
    hud.target = { name, hp: 11, maxHp: 18, ac: 14, conditions: [], description: 'A mocked enemy.', defId, instanceId: id, ...(params.get('kind') ? { kind: params.get('kind') as string } : {}) };
    pushHud();
  },
  'hud-companion': () => {
    hud = withCompanion(exploreHud(), params.get('c') ?? 'sphinx_of_wonder');
    pushHud();
  },
  'hud-companion-combat': () => {
    hud = withCompanion(combatHud(), params.get('c') ?? 'sphinx_of_wonder');
    const c = hud.companion;
    if (c && params.get('target') === 'companion') {
      hud.target = { name: c.name, hp: c.hp, maxHp: c.maxHp, ac: 13, conditions: [], description: 'Your companion.' };
    }
    pushHud();
  },
  'hud-companion-downed': () => {
    hud = withCompanion(combatHud(), params.get('c') ?? 'pseudodragon', { downed: true, stance: 'back' });
    pushHud();
  },
  'hud-concentration': () => {
    hud = combatHud();
    hud.concentration = { spellName: 'Bless', roundsLeft: 8 };
    pushHud();
  },
  // Faerie Fire on the hero: the Outlined chip, and no Hidden chip beside it.
  'hud-outlined': () => {
    hud = combatHud();
    hud.player.conditions = ['outlined'];
    delete hud.player.hidden;
    pushHud();
  },
  'hud-target-cover': () => {
    hud = combatHud();
    if (hud.target) hud.target = { ...hud.target, name: 'Goblin Archer', faction: 'enemy', cover: 2, tactic: 'archer', description: 'Keeps behind the pillar and picks its shots.' };
    pushHud();
  },
  'hud-target-shove': () => {
    hud = combatHud();
    const shove = { id: 'shove', name: 'Shove', description: 'Push a creature up to 5 feet away. A creature shoved off an edge falls.', icon: 'shove', cost: 'action' as const, enabled: true, selected: true };
    hud.actions = [...hud.actions.slice(0, 3), shove, ...hud.actions.slice(3)];
    hud.prompt = 'Choose a creature to shove';
    if (hud.target) {
      hud.target = { ...hud.target, faction: 'enemy', cover: 5, tactic: 'brute', pushInto: { hazard: 'fall', damage: '3d6' } };
      delete hud.target.hitChance;
    }
    pushHud();
  },
  // Low HP cues: ?screen=hud-lowhp-combat (&hp=2 for the critical beat), hud-lowhp-explore.
  'hud-lowhp-combat': () => {
    hud = withCompanion(combatHud(), params.get('c') ?? 'pseudodragon');
    const hp = Number(params.get('hp') ?? 5);
    hud.player = { ...hud.player, hp, tempHp: 0, hpBand: 'low' };
    const potion = { id: 'drink_potion_healing', name: 'Potion of Healing \u00d72', description: 'Drink to regain 2d4+2 hit points.', icon: 'potion', cost: 'bonus' as const, enabled: true, selected: false, usesLeft: 2, urgent: true };
    hud.actions = [...hud.actions.slice(0, 4), potion, ...hud.actions.slice(4)];
    if (hud.companion) hud.companion = { ...hud.companion, hp: 3, hpBand: 'low' };
    if (hud.combat) {
      hud.combat.initiative = hud.combat.initiative.map((e) =>
        e.id === 'player' ? { ...e, hpFraction: hp / hud.player.maxHp } : e.id === 'wolf' ? { ...e, name: hud.companion?.name ?? e.name, hpFraction: 0.2 } : e,
      );
    }
    hud.prompt = 'Low HP \u2014 consider a potion or retreat';
    pushHud();
  },
  'hud-lowhp-explore': () => {
    hud = withCompanion(exploreHud(), params.get('c') ?? 'sphinx_of_wonder');
    hud.player = { ...hud.player, hp: 5, hpBand: 'low' };
    const potion = { id: 'drink_potion_healing', name: 'Potion of Healing \u00d72', description: 'Drink to regain 2d4+2 hit points.', icon: 'potion', cost: 'action' as const, enabled: true, selected: false, usesLeft: 2, urgent: true };
    hud.actions = [potion];
    if (hud.companion) hud.companion = { ...hud.companion, hp: Math.round(hud.companion.maxHp * 0.4), hpBand: 'hurt' };
    hud.prompt = "You're badly hurt: drink a potion or rest at a campsite";
    pushHud();
  },
  'hud-blocked': () => {
    hud = exploreHud();
    hud.canShortRest = false;
    hud.shortRestBlockedReason = 'An enemy is in view.';
    pushHud();
  },
  'hud-combat': () => {
    hud = combatHud();
    if (params.get('attacks') && hud.combat) hud.combat.attacksLeft = { current: Number(params.get('attacks')), max: 2 };
    const n = Number(params.get('n') ?? 0);
    if (n > 0 && hud.combat) {
      const act = Number(params.get('active') ?? 0);
      hud.combat.initiative = crowdedInitiative(n, act);
      if (act !== 0) hud.combat.playerTurn = false;
      if (params.get('companion') === '1') hud = withCompanion(hud, 'pseudodragon');
    }
    pushHud();
  },
  // The boss's lair on Initiative count 20: ?screen=hud-lair (a "Lair" chip stands in the order; &warn=0 for no announcement, &round=n).
  'hud-lair': () => {
    hud = combatHud();
    if (hud.combat) {
      const warn = params.get('warn') === '0' ? undefined : 'Ice cracks overhead…';
      hud.combat.round = Number(params.get('round') ?? 3);
      hud.combat.initiative = [
        { id: 'lair', name: 'Lair', faction: 'enemy', hpFraction: 0, active: false, dead: false, lair: warn ?? 'The lair acts on count 20, once a round.' },
        ...hud.combat.initiative,
      ];
    }
    if (params.get('warn') !== '0') hud.log = [...hud.log, 'Ice cracks overhead…'];
    pushHud();
  },
  // The action bar with the More menu open: ?screen=hud-more&click=.tf-act--more
  'hud-more': () => {
    hud = combatHud();
    hud.actions.splice(3, 0, { id: 'disengage', name: 'Disengage', description: 'Your movement provokes no opportunity attacks this turn.', icon: 'disengage', cost: 'action', enabled: true, selected: false });
    hud.combat = hud.combat ? { ...hud.combat, dodgeHint: true } : hud.combat;
    pushHud();
  },
  'hud-targeting': () => {
    hud = combatHud();
    hud.actions = hud.actions.map((a) => ({ ...a, selected: a.id === 'longsword' }));
    hud.prompt = 'Choose a target for Longsword';
    pushHud();
  },
  'hud-enemy': () => {
    hud = combatHud();
    const c = hud.combat;
    if (c) {
      c.playerTurn = false;
      c.initiative = c.initiative.map((e) => ({ ...e, active: e.id === 'boss' }));
    }
    hud.actions = hud.actions.map((a) => ({ ...a, enabled: false, disabledReason: 'Not your turn.' }));
    pushHud();
  },
  'hud-many': () => {
    hud = combatHud();
    const n = Number(params.get('n') ?? 9);
    const pool = [
      { name: 'Disengage', icon: 'disengage', cost: 'action' as const },
      { name: 'Healing Potion', icon: 'potion', cost: 'bonus' as const, usesLeft: 2 },
      { name: 'Shield Bash', icon: 'slam', cost: 'action' as const },
      { name: 'Fire Bolt', icon: 'spell', cost: 'action' as const },
      { name: 'Bite', icon: 'bite', cost: 'action' as const },
      { name: 'Claw', icon: 'claw', cost: 'action' as const },
    ];
    const base = hud.actions.slice(0, n);
    for (let i = base.length; i < n; i++) {
      const p = pool[(i - 6) % pool.length];
      if (!p) break;
      base.push({ id: `extra${i}`, description: 'An extra preview action.', enabled: true, selected: false, ...p });
    }
    hud.actions = base;
    pushHud();
  },
  hub: () => {
    ui.hideHud();
    const state = { current: withComparisons(makeHubModel()) };
    void ui.showHub(structuredClone(state.current), hubHandler(state)).then(() => say('hub -> descended'));
  },
  'hub-smith': () => {
    ui.hideHud();
    const state = { current: makeSmithHubModel() };
    void ui.showHub(structuredClone(state.current), hubHandler(state)).then(() => say('hub -> descended'));
  },
  'hub-levelup': () => {
    ui.hideHud();
    const m = makeHubModel();
    m.levelUp = levelUpFor(Number(params.get('level') ?? 4));
    const state = { current: m };
    void ui.showHub(structuredClone(m), hubHandler(state)).then(() => say('hub -> descended'));
  },
  // Level 4 level-up with the Feats tab open and Warden picked with its +1 on Dexterity (the shield Fighter's second suggestion).
  'hub-levelup-feats': () => {
    ui.hideHud();
    const m = makeHubModel();
    m.levelUp = levelUpFor(4);
    const state = { current: m };
    void ui.showHub(structuredClone(m), hubHandler(state)).then(() => say('hub -> descended'));
    const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
    void (async () => {
      for (const sel of ['[data-key="lu-tab-asi-feat"]', '[data-key="lu-asi-feat-warden"]', '[data-key="lu-asi_ability-dex"]']) {
        await wait(350);
        document.querySelector<HTMLElement>(sel)?.click();
      }
      await wait(150);
      document.querySelector('[data-key="lu-asi-feat-warden"]')?.scrollIntoView({ block: 'center' });
    })();
  },
  'hud-explore-actions': () => {
    hud = exploreHud();
    const prayer = { id: 'prayer', name: 'Prayer of Healing', description: 'Heal up to six allies in range for 2d8 each.', icon: 'heal', cost: 'action' as const, enabled: true, selected: false, usesLeft: 1 };
    hud.actions = [...hud.actions.slice(0, 3), prayer].slice(0, Number(params.get('n') ?? 4));
    pushHud();
  },
  'hub-pack': () => {
    ui.hideHud();
    const m = withPack(withComparisons(makeHubModel()));
    m.levelUp = undefined;
    const state = { current: m };
    void ui.showHub(structuredClone(m), hubHandler(state)).then(() => say('hub -> descended'));
  },
  // The in-dungeon bag over the exploring HUD: ?screen=inventory (&hurt=1 to enable Drink on a healing potion).
  inventory: () => {
    hud = exploreHud();
    pushHud();
    const m = withPack(withComparisons(makeCompanionHubModel(false)));
    m.levelUp = undefined;
    const collar: ItemDef = {
      id: 'collar_of_protection_2_fire',
      name: 'Collar of Protection +2 (Fire)',
      kind: 'wondrous',
      description: 'A collar that turns blows aside.',
      cost: 0,
      companionOnly: true,
      magicBonus: 2,
      rarity: 'rare',
    };
    m.items[collar.id] = collar;
    m.character.inventory.push({ itemId: collar.id, quantity: 1 });
    if (params.get('hurt') !== '0') m.character.hp = Math.max(1, m.character.maxHp - 9);
    refreshPack(m);
    const state = { current: m };
    const handle = hubHandler(state);
    const atRest = params.get('attune') === 'rest'; // ?attune=rest: the rest screen's attunement step
    const toGear = (): GearModel => ({ ...state.current, canDrink: !atRest, attuneNow: atRest, restStep: atRest, companion: { name: 'Ember', species: 'Pseudodragon', dispersed: false, ...(state.current.companionCollar ? { collar: state.current.companionCollar } : {}) } });
    void ui
      .showInventory(toGear(), (i) => {
        if (i.type === 'drink') {
          const st = state.current.character.inventory.find((x) => x.itemId === i.itemId);
          if (st) st.quantity -= 1;
          state.current.character.inventory = state.current.character.inventory.filter((x) => x.quantity > 0);
          state.current.character.hp = state.current.character.maxHp;
          refreshPack(state.current);
        } else handle(i as HubIntent);
        return toGear();
      })
      .then(() => say('inventory -> closed'));
  },
  'hud-timed': () => {
    hud = exploreHud();
    hud.player.timed = [
      { name: 'Flying', fightsLeft: 1, detail: 'You hover and cross pits and lava. It wears off after this fight.' },
      { name: 'Bless', fightsLeft: 3 },
    ];
    pushHud();
  },
  'hub-compare': () => {
    ui.hideHud();
    const m = withComparisons(makeHubModel());
    m.levelUp = undefined;
    const state = { current: m };
    void ui.showHub(structuredClone(m), hubHandler(state)).then(() => say('hub -> descended'));
  },
  puzzle: () => {
    void ui
      .playPuzzle({
        spec: { kind: (params.get('kind') ?? 'runes') as 'runes', seed: 7, difficulty: Number(params.get('d') ?? 4) },
        title: params.get('boss') === '1' ? "The Warden's Hoard" : 'Ironbound Chest',
        flavor: 'Rusted hinges and a stubborn lock.',
        rewards: { gold: '120 gp and a potion', silver: '60 gp', bronze: '25 gp', skip: 'Nothing' },
        boss: params.get('boss') === '1',
      })
      .then((r) => say(`puzzle -> ${JSON.stringify(r)}`));
  },
  'help-choice': () => {
    ui.hideHud();
    void ui.showHelpChoice().then((r) => say(`help -> ${r}`));
  },
  howto: () => {
    void ui.showHowToPlay().then(() => say('howto -> closed'));
  },
  'hud-hint': () => {
    hud = combatHud();
    pushHud();
    const a = params.get('anchor') ?? 'actionBar';
    const anchor = a.startsWith('action:') ? { actionId: a.slice(7) } : (a as 'actionBar');
    window.setTimeout(() => {
      ui.showHint(
        { id: 'demo', title: 'Tip', text: inputText('Armor Class is how hard you are to hit. Tap an action to choose it, then tap an enemy.'), anchor },
        (r) => say(`hint -> ${r}`),
      );
    }, 250);
  },
  // The tip banner and the off-screen enemy arrows together (they must not overlap).
  'hud-hint-arrows': () => {
    SCREENS['hud-hint']?.();
    const marks = new OffscreenMarks(rootEl);
    marks.setMarks([
      { id: 'a', threat: 'normal', defId: 'goblin_warrior', depth: 2, name: 'Goblin' },
      { id: 'b', threat: 'elite', defId: 'skeleton', depth: 2, name: 'Skeleton' },
      { id: 'c', threat: 'normal', defId: 'goblin_warrior', depth: 2, name: 'Goblin' },
      { id: 'd', threat: 'normal', defId: 'goblin_warrior', depth: 2, name: 'Goblin' },
      { id: 'e', threat: 'boss', defId: 'skeleton', depth: 2, name: 'Boss' },
      { id: 'f', threat: 'normal', defId: 'goblin_warrior', depth: 2, name: 'Goblin' },
    ]);
    const tick = (): void => {
      const w = window.innerWidth;
      marks.update([{ id: 'a', x: w * 0.5, y: -300 }, { id: 'b', x: w + 200, y: 220 }, { id: 'c', x: -200, y: 300 }, { id: 'd', x: -200, y: 340 }, { id: 'e', x: -200, y: 400 }, { id: 'f', x: w * 0.8, y: 2000 }], w, window.innerHeight);
      requestAnimationFrame(tick);
    };
    tick();
  },
  'hud-suggest': () => {
    hud = combatHud();
    hud.suggestion = 'Suggested: Shove the Skeleton (60%) \u2014 it falls for 3d6';
    hud.actions = hud.actions.map((a) => (a.id === 'javelin' ? { ...a, suggested: true } : a));
    pushHud();
  },
  'confirm-rest': () => {
    hud = exploreHud();
    hud.canLongRest = true;
    pushHud();
    void ui
      .confirm({
        title: 'Rest here?',
        lines: ['Restores 14 HP and 2 Hit Dice', 'Second Wind and Magic Missile restored', 'Your Blink Dog recovers 9 HP', 'This site cannot be used again', '1 rest site left on this floor'],
        confirmLabel: 'Rest',
        rememberKey: 'rest',
      })
      .then((r) => say(`confirm -> ${JSON.stringify(r)}`));
  },
  'confirm-rest-wasteful': () => {
    hud = exploreHud();
    hud.canLongRest = true;
    pushHud();
    void ui
      .confirm({
        title: 'Rest here?',
        lines: ['Restores 3 HP', 'This site cannot be used again', '1 rest site left on this floor'],
        warning: 'You would only recover 3 HP. Save it for later?',
        confirmLabel: 'Rest anyway',
        cancelLabel: 'Save it',
        rememberKey: 'rest',
      })
      .then((r) => say(`confirm -> ${JSON.stringify(r)}`));
  },
  'hub-companion': () => {
    ui.hideHud();
    const state = { current: makeCompanionHubModel(true) };
    void ui.showHub(structuredClone(state.current), hubHandler(state)).then(() => say('hub -> descended'));
  },
  'hub-nolevel': () => {
    ui.hideHud();
    const m = makeHubModel();
    m.levelUp = undefined;
    const state = { current: m };
    void ui.showHub(structuredClone(m), hubHandler(state)).then(() => say('hub -> descended'));
  },
  menu: () => {
    // A real controller over an in-memory store and no engine: the Music page is live (settings, own MIDI files).
    // ?np=1 plays a pretend piece so the page shows its "Now playing" line (np=liszt shows a credit line).
    const np = params.get('np');
    const layer = { stop: () => undefined, duck: () => undefined, setIntensity: () => undefined };
    const engine = { startPiece: async () => layer, startCombat: async () => layer, startSting: async () => layer, setVolume: () => undefined, setReverb: () => undefined, setPianoSet: () => undefined, duckForSfx: () => undefined, preload: async () => undefined, stats: () => ({}), dispose: () => undefined };
    const controller = new MusicController({ now: () => 0, tier: () => 'medium', store: memoryStore(), rng: () => (np === 'liszt' ? 0.4 : np === 'gno' ? 0.7 : 0.99), makeEngine: () => (np ? Promise.resolve(engine as never) : Promise.reject(new Error('preview'))) });
    if (np) {
      controller.director.setEnabled(true, 0);
      controller.setTheme(np === 'liszt' ? null : 'crypt');
      controller.director.update(100);
    }
    const music = controller.panel();
    void ui.showMenu({ quality: 'medium', auto: true, depth: 3, muted: false, help: 'guided', speed: 'normal', chatter: 'on', music }).then((r) => say(`menu -> ${JSON.stringify(r)}`));
  },
  death: () => {
    ui.hideHud();
    void ui.showDeath({ depth: 7, killedBy: 'Goblin Boss' }).then((r) => say(`death -> ${r}`));
  },
  victory: () => {
    ui.hideHud();
    void ui
      .showVictory({
        floorsCleared: 20,
        summary: { hero: 'Aldric', className: 'Fighter', speciesName: 'Human', level: 20, companion: 'Pip the Blink Dog', playMs: 5_040_000, floorsCleared: 20, firstTryFloors: 16, deaths: 5, gold: 18420, bestItem: { name: 'Frostbrand Longsword', rarity: 'very rare' }, dragon: 'Red', victories: 2 },
      })
      .then((r) => say(`victory -> ${r}`));
  },
  banner: () => ui.banner('Floor 3: The Sundered Depths', 'Beware the bridges', { text: 'Fee-fi-fo-fum, / I smell the blood of an Englishman, / Be he alive, or be he dead / I\'ll have his bones to grind my bread.', attribution: 'Jack and the Beanstalk' }),
  'boss-intro': () => {
    pushHud();
    void ui.bossIntro?.({ defId: 'goblin_boss', key: 'm_4_0', depth: 4, name: 'Grisk', epithet: 'the Red-Handed', typeLabel: 'Goblin Boss', kindLine: 'Medium Humanoid, CR 1', family: 'goblinoid', line: 'Come closer. I am already angry.', epitaph: { text: "One had a cat's face, / One whisked a tail, / One tramped at a rat's pace, / One crawled like a snail", attribution: 'Christina Rossetti, Goblin Market' }, bane: { itemId: 'potion_of_stoneskin', name: 'Potion of Stoneskin' }, talk: false }, { short: false, reducedMotion: false });
  },
  'boss-intro-hint': () => {
    pushHud();
    void ui.bossIntro?.({ defId: 'night_hag', key: 'm_9_0', depth: 9, name: 'Wishmoreth', epithet: 'the Sour Tongue', typeLabel: 'Night Hag', kindLine: 'Medium Fiend, CR 5', family: 'hag', line: 'Bad luck follows you in here.', hint: 'Notes warn the boss curses its foes, so they fail more. A blessing cancels it.', talk: false }, { short: false, reducedMotion: false });
  },
  loot: () => {
    pushHud();
    ui.loot({ source: 'chest', gold: 64, items: [{ itemId: 'potion_healing', quantity: 2 }, { itemId: 'longsword_plus1', quantity: 1 }] });
  },
  'loot-boss': () => {
    pushHud();
    ui.loot({ source: 'boss', gold: 480, items: [{ itemId: 'ring_of_protection', quantity: 1 }, { itemId: 'plate_plus1', quantity: 1 }, { itemId: 'potion_greater_healing', quantity: 3 }, { itemId: 'dagger', quantity: 1 }] });
  },
  'loot-queue': () => {
    pushHud();
    ui.loot({ source: 'chest', gold: 40, items: [] });
    ui.loot({ source: 'chest', gold: 25, items: [{ itemId: 'potion_healing', quantity: 1 }] });
    ui.loot({ source: 'chest', gold: 30, items: [{ itemId: 'potion_healing', quantity: 1 }] });
  },
  loading: () => {
    ui.setLoading('Descending…');
    window.setTimeout(() => ui.setLoading(null), 2500);
  },
  'loading-hold': () => ui.setLoading('Carving the dungeon…'),
};

function run(name: string): void {
  ui.setLoading(null);
  const fn = SCREENS[name];
  if (fn) {
    say(`screen: ${name}`);
    fn();
  }
}

// Toolbar
if (params.get('toolbar') !== '0') {
  const bar = document.createElement('div');
  bar.className = 'pv-bar';
  const toggle = document.createElement('button');
  toggle.textContent = 'dev';
  toggle.className = 'pv-toggle';
  const list = document.createElement('div');
  list.className = 'pv-list';
  list.hidden = true;
  toggle.addEventListener('click', () => {
    list.hidden = !list.hidden;
  });
  for (const name of Object.keys(SCREENS)) {
    const b = document.createElement('button');
    b.textContent = name;
    b.addEventListener('click', () => run(name));
    list.append(b);
  }
  const hide = document.createElement('button');
  hide.textContent = 'hideHud';
  hide.addEventListener('click', () => ui.hideHud());
  list.append(hide, status);
  bar.append(toggle, list);
  document.body.append(bar);
}

// ---------------------------------------------------------------------------
// URL-driven state, for screenshots: ?screen=...&click=sel|sel&hover=sel&bg=checker
// ---------------------------------------------------------------------------

if (params.get('bg') === 'checker') document.getElementById('fake-canvas')?.classList.add('checker');

const startScreen = params.get('screen');
if (startScreen) run(startScreen);

const clicks = (params.get('click') ?? '').split('|').filter(Boolean);
const hover = params.get('hover');
const dispatchAll = async (): Promise<void> => {
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  await wait(400);
  for (const sel of clicks) {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el) {
      say(`click target not found: ${sel}`);
      continue;
    }
    el.click();
    await wait(120);
  }
  const scrollTo = params.get('scrollto');
  if (scrollTo) document.querySelector(scrollTo)?.scrollIntoView({ block: 'start' });
  if (hover) {
    const el = document.querySelector<HTMLElement>(hover);
    el?.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
  }
};
if (clicks.length || hover || params.get("scrollto")) void dispatchAll();
