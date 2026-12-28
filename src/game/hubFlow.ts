import { blessingRows } from '../rules/blessings';
import type { GameAudio } from '../audio';
import { THEMES, forkThemes } from '../core/themes';
import { COMPANION_JOIN_LEVEL } from '../core/types';
import type { CompanionState, HubIntent, HubSave, HubShopEntry, HubModel, StairsOption, ThemeId, ItemDef, PlayerCharacter, GameUi } from '../core/types';
import {
  applyLevelUp,
  attuneItem,
  hubAttunement,
  hubItemNotes,
  tomesRead,
  hubQuickSlots,
  isWonder,
  removeWorn,
  setQuickSlot,
  unattuneItem,
  bestPotion,
  buyItem,
  shopPrice,
  perksOf,
  haggleTooltip,
  canAttune,
  canEquip,
  compareItem,
  companionFeats,
  applyRally,
  companionLongRest,
  companionOptions,
  equipCollar,
  removeCollar,
  computeAc,
  featSummaries,
  equipItem,
  floorReward,
  getCreationOptions,
  getCompanion,
  getItem,
  longRest,
  migrateEquipment,
  newCompanionState,
  previewLevelUp,
  sanitizeCompanionName,
  shopStock,
  curioFor,
  smithModel,
  smithUpgrade,
  smithAutoBuy,
  sellItem,
  bondHeroLevel,
  bondLevelAt,
} from '../rules';
import { applyGearIntent, helmModel, itemDefs } from './gear';
import { defaultCompanionId } from './party';
import { defaultLevelChoices } from './quickBuild';
import { floorTheme, routeAfter, runThemes } from './runPlan';
import { stairsOption } from './stairs';

/** Mutable hub state: the character as the player shapes it between floors. */
export class HubFlow {
  pc: PlayerCharacter;
  private levelTaken = false;
  private readonly classNames = new Map(getCreationOptions().classes.map((c) => [c.id, c.name]));
  private readonly speciesNames = new Map(getCreationOptions().species.map((s) => [s.id, s.name]));

  /** `cleared` is the floor just finished: it grants the long rest and the gold. */
  constructor(
    character: PlayerCharacter,
    private readonly cleared: number,
    private readonly audio: GameAudio,
    private readonly runSeed: number,
    /** Tells the player what an equip did (the hub has no confirm dialog). */
    private readonly notify: (text: string) => void = () => undefined,
    /** The companion that travelled with the hero, if any. */
    companion?: CompanionState,
    /**
     * Reopened from a hub save (a reload in the hub): `character` and `companion` are the hub's as saved, the rest and
     * the floor's gold were granted when the hub first opened and are NOT granted again.
     */
    resumed?: HubSave,
    /** The run's themes so far (absent: the seed's plan). */
    private readonly route?: readonly ThemeId[],
  ) {
    this.fork = resumed?.fork === true;
    if (resumed) {
      this.pc = migrateEquipment(JSON.parse(JSON.stringify(character)) as PlayerCharacter);
      this.levelTaken = resumed.levelTaken;
      if (companion && getCompanion(companion.id)) this.companion = JSON.parse(JSON.stringify(companion)) as CompanionState;
      return;
    }
    this.pc = { ...longRest(migrateEquipment(character)) };
    this.pc.gold = Math.round((this.pc.gold + floorReward(cleared)) * 100) / 100;
    if (companion && getCompanion(companion.id)) this.companion = { ...companion };
    this.restCompanion();
  }

  /** What a hub save holds besides the hero and the companion. */
  get saveState(): HubSave {
    return { cleared: this.cleared, levelTaken: this.levelTaken, ...(this.fork ? { fork: true } : {}) };
  }

  /** The side stairs are picked. */
  private fork = false;
  private stairs: StairsOption[] = [];

  /** Look down both stairs (both floors are generated, so only for a player who will see them). Without this there is one way down. */
  scoutStairs(): void {
    const side = forkThemes(this.runSeed, this.route ?? runThemes(this.runSeed), this.nextDepth);
    const theme = side?.[this.nextDepth - 1];
    if (!theme) {
      this.fork = false;
      return;
    }
    this.stairs = [stairsOption('main', this.runSeed, this.nextDepth, floorTheme(this.runSeed, this.nextDepth, {}, this.route)), stairsOption('side', this.runSeed, this.nextDepth, theme)];
  }

  /** The run's themes as the hero leaves by the picked stairs. */
  get routeTaken(): readonly ThemeId[] | undefined {
    return routeAfter(this.runSeed, this.nextDepth, this.route, this.fork);
  }

  /** The travelling companion: rested at every hub visit, sized for the hero's level. */
  companion: CompanionState | undefined;

  /** The level the hero will have on the next floor (a level-up still to take counts). */
  private get nextLevel(): number {
    return this.pc.level + (!this.levelTaken && previewLevelUp(this.pc) ? 1 : 0);
  }

  /** `nextLevel` as the companion functions take it: with the Ranger's Beast Bond (a level-up to 11 counts). */
  private get nextBondLevel(): number {
    return bondLevelAt(this.pc.build, this.nextLevel);
  }

  /** A hub visit is a long rest for the companion too, after the level-up (so it is sized for the new level). */
  private restCompanion(): void {
    const c = this.companion;
    const def = c ? getCompanion(c.id) : undefined;
    if (c && def) this.companion = companionLongRest(c, def, bondHeroLevel(this.pc), companionFeats(this.pc));
  }

  get nextDepth(): number {
    return this.cleared + 1;
  }

  model(): HubModel {
    const pc = this.pc;
    const items = itemDefs(pc, this.companion);
    const curio = curioFor(this.nextDepth, this.runSeed);
    const model: HubModel = {
      nextDepth: this.nextDepth,
      nextThemeName: THEMES[floorTheme(this.runSeed, this.nextDepth, {}, this.routeTaken)].name,
      ...(this.stairs.length > 1 ? { stairs: { options: this.stairs, chosen: this.fork ? ('side' as const) : ('main' as const) } } : {}),
      character: pc,
      items,
      characterSummary: {
        name: pc.build.name,
        className: this.classNames.get(pc.build.classId) ?? pc.build.classId,
        speciesName: this.speciesNames.get(pc.build.speciesId) ?? pc.build.speciesId,
        ac: computeAc(pc),
        feats: featSummaries(pc.build),
      blessings: blessingRows(pc),
      },
      shop: shopStock(this.nextDepth, pc, this.runSeed).map((item) => {
        const price = shopPrice(pc, item);
        const entry: HubShopEntry = { item, price, affordable: pc.gold >= price };
        if (item.id === curio?.id) entry.curio = true;
        if (price !== item.cost) entry.listPrice = item.cost;
        // Weapons, armor and shields come with a comparison against what the hero has on, for this hero's real build.
        if (item.kind === 'weapon' || item.kind === 'armor' || item.kind === 'shield') {
          try {
            const compare = compareItem(pc, item.id);
            if (compare) entry.compare = compare;
          } catch (err) {
            // The comparison is a courtesy: a rules error must not stop the shop.
            console.warn(`compareItem failed for ${item.id}`, err);
          }
        }
        return entry;
      }),
    };
    model.smith = smithModel(pc);
    const haggle = perksOf(pc).haggle;
    model.haggle = { percent: haggle.percent, tooltip: haggleTooltip(haggle) };
    model.itemNotes = hubItemNotes(pc);
    model.tomes = tomesRead(pc);
    const { helm } = helmModel(pc);
    if (helm) model.helm = helm;
    model.attunement = hubAttunement(pc);
    model.quickSlots = hubQuickSlots(pc);
    const preview = this.levelTaken ? null : previewLevelUp(pc);
    if (preview) model.levelUp = preview;
    if (this.nextLevel >= COMPANION_JOIN_LEVEL) {
      model.companions = { options: companionOptions(this.nextBondLevel), chosenId: this.companion?.id ?? null, required: !this.companion };
      if (this.companion?.name) model.companionName = this.companion.name;
      if (this.companion?.collar) model.companionCollar = this.companion.collar;
    }
    return model;
  }

  handle(intent: HubIntent): HubModel {
    try {
      switch (intent.type) {
        case 'confirmLevelUp':
          if (!this.levelTaken && previewLevelUp(this.pc)) {
            this.pc = applyRally(applyLevelUp(this.pc, intent.choices));
            this.levelTaken = true;
            this.restCompanion();
            this.audio.play('levelUp');
          }
          break;
        case 'buy':
          this.pc = buyItem(this.pc, intent.itemId);
          this.audio.play('coins');
          break;
        case 'smithUpgrade': {
          const e = smithModel(this.pc).entries.find((x) => x.itemId === intent.itemId && x.step === intent.step && x.slot === intent.slot);
          this.pc = smithUpgrade(this.pc, intent.itemId, intent.step, intent.slot);
          if (e) this.notify(`The smith makes your ${e.toName} for ${e.price} gold.`);
          this.audio.play('coins');
          break;
        }
        case 'sell': {
          const sold = getItem(intent.itemId)?.name ?? intent.itemId;
          const before = this.pc.gold;
          this.pc = sellItem(this.pc, intent.itemId, intent.confirm === true);
          this.notify(`Sold ${sold} for ${Math.round((this.pc.gold - before) * 100) / 100} gold.`);
          this.audio.play('coins');
          break;
        }
        case 'equip':
        case 'unequip':
        case 'attune':
        case 'unattune':
        case 'setQuickSlot':
        case 'equipCollar':
        case 'removeCollar':
        case 'read':
        case 'showHelm': {
          const done = applyGearIntent(this.pc, this.companion, intent, { resting: true });
          if (done.refused) {
            this.audio.play('uiError');
            this.notify(done.notice ?? 'Cannot do that');
            break;
          }
          this.pc = done.pc;
          this.companion = done.companion;
          this.audio.play(intent.type === 'setQuickSlot' || intent.type === 'showHelm' ? 'uiClick' : 'uiConfirm');
          if (done.notice) this.notify(done.notice);
          break;
        }
        case 'chooseCompanion': {
          const def = getCompanion(intent.id);
          if (!def) throw new Error(`Unknown companion: ${intent.id}`);
          if (this.companion?.id !== def.id) {
            // A swap arrives at full health, in the stance the player had chosen.
            const fresh = newCompanionState(def.id, this.nextBondLevel);
            const rally = companionFeats(this.pc).rallyTemp;
            if (rally > 0) fresh.tempHp = rally;
            if (this.companion) {
              fresh.stance = this.companion.stance;
              // The old companion's collar goes back to the hero's pack, not lost.
              if (this.companion.collar) this.pc = removeCollar(this.pc, this.companion).pc;
            }
            this.companion = fresh;
            this.audio.play('uiConfirm');
          }
          break;
        }
        case 'nameCompanion': {
          if (!this.companion) break;
          const name = sanitizeCompanionName(intent.name);
          if (name === this.companion.name) break;
          const next = { ...this.companion };
          if (name) next.name = name;
          else delete next.name;
          this.companion = next;
          break;
        }
        case 'chooseStairs':
          if (this.stairs.some((s) => s.id === intent.id)) {
            this.fork = intent.id === 'side';
            this.audio.play('uiClick');
          }
          break;
        case 'descend':
        case 'saveQuit':
          break;
      }
    } catch (err) {
      this.audio.play('uiError');
      console.warn('Hub action rejected', intent, err);
      // Show why (an incomplete set of level-up choices, say) instead of failing silently.
      this.notify(err instanceof Error ? err.message : String(err));
    }
    return this.model();
  }

  /**
   * Make sure a pending level-up is taken (suggested choices) and a companion is chosen when one is due, before
   * descending. After this the hero can always go down: nothing the player left unfinished can block the run.
   */
  settle(): PlayerCharacter {
    if (!this.levelTaken && previewLevelUp(this.pc)) {
      this.pc = applyRally(applyLevelUp(this.pc, defaultLevelChoices(this.pc)));
      this.levelTaken = true;
      this.restCompanion();
    }
    if (!this.companion && this.nextLevel >= COMPANION_JOIN_LEVEL) {
      this.companion = newCompanionState(defaultCompanionId(this.runSeed), this.nextBondLevel);
    }
    return this.pc;
  }

  /**
   * The bot's shopping: keep two healing potions, buy the best affordable upgrade (armor first, then weapons, then
   * shields) and put it on, repeat while the gold lasts, then top the potions up. Never buys a downgrade or an item
   * that does not suit the build.
   */
  autoShop(): { bought: string[] } {
    const bought: string[] = [];
    // Healing potions of any kind count toward the reserve; what is bought is the best kind the shop stocks.
    const potionCount = (): number => this.pc.inventory.reduce((n, x) => n + (getItem(x.itemId)?.consumable?.effect === 'heal' ? x.quantity : 0), 0);
    const potion = (): HubShopEntry | undefined => {
      const shop = this.model().shop;
      const best = bestPotion(shop.map((e) => e.item));
      return best ? shop.find((e) => e.item.id === best.id) : undefined;
    };
    for (let guard = 0; guard < 40; guard++) {
      const p = potion();
      const reserve = p ? Math.max(0, 2 - potionCount()) * p.price : 0;
      if (p && potionCount() < 2 && this.pc.gold >= p.price) {
        this.pc = buyItem(this.pc, p.item.id);
        bought.push(p.item.id);
        continue;
      }
      // Gear is not on sale: the smith upgrades what is worn (armor, then weapons, then the shield), keeping the gold for two potions.
      const done = smithAutoBuy(this.pc, reserve);
      if (done.bought.length === 0) break;
      this.pc = done.pc;
      bought.push(...done.bought);
    }
    // With gold left: the best affordable wondrous item that is an upgrade, put on (and attuned when it needs it).
    for (let guard = 0; guard < 6; guard++) {
      const pick = this.model()
        .shop.filter((e) => isWonder(e.item) && e.price <= this.pc.gold)
        .map((e) => ({ e, cmp: compareItem(this.pc, e.item.id) }))
        .filter((x) => x.cmp?.verdict === 'upgrade')
        .sort((a, b) => b.e.price - a.e.price)[0];
      if (!pick) break;
      try {
        let owned = buyItem(this.pc, pick.e.item.id);
        if (canEquip(owned, pick.e.item.id).ok) owned = equipItem(owned, pick.e.item.id, { resting: true });
        if (pick.e.item.attunement && canAttune(owned, pick.e.item.id).ok) owned = attuneItem(owned, pick.e.item.id, { resting: true });
        this.pc = owned;
        bought.push(pick.e.item.id);
      } catch {
        break;
      }
    }
    const p = potion();
    while (p && potionCount() < 4 && this.pc.gold >= p.price) {
      this.pc = buyItem(this.pc, p.item.id);
      bought.push(p.item.id);
    }
    return { bought };
  }
}

/** Show the hub (or, headless, take the level-up and descend). Returns the hero and companion that leave it. */
export async function runHub(
  ui: GameUi,
  audio: GameAudio,
  character: PlayerCharacter,
  clearedDepth: number,
  headless: boolean,
  runSeed: number,
  companion?: CompanionState,
  /** Save the hub as it stands (it is called as the hub opens and after each of the player's actions there). */
  persist?: (hub: HubFlow, now?: boolean) => void,
  /** Reopen a hub saved on an earlier page load (nothing granted again). */
  resumed?: HubSave,
  /** The run's themes so far (absent: the seed's plan). */
  route?: readonly ThemeId[],
): Promise<{ pc: PlayerCharacter; companion?: CompanionState; quit?: true; route?: readonly ThemeId[] }> {
  let quit = false;
  const hub = new HubFlow(character, clearedDepth, audio, runSeed, (text) => ui.banner('Hub', text), companion, resumed, route);
  if (!headless) hub.scoutStairs();
  persist?.(hub);
  if (!headless) {
    await ui.showHub(hub.model(), (intent) => {
      if (intent.type === 'saveQuit') {
        quit = true;
        persist?.(hub, true);
        return hub.model();
      }
      const model = hub.handle(intent);
      // Gold changes hands for good: an upgrade, a sale or a purchase is written at once (not after the usual pause), so a reload cannot repeat it.
      if (intent.type !== 'descend') persist?.(hub, intent.type === 'smithUpgrade' || intent.type === 'sell' || intent.type === 'buy');
      return model;
    });
  }
  if (quit) return { pc: hub.pc, quit: true };
  let pc = hub.settle();
  if (headless) {
    hub.autoShop();
    pc = hub.pc;
  }
  const taken = hub.routeTaken;
  return { pc, ...(hub.companion ? { companion: hub.companion } : {}), ...(taken ? { route: taken } : {}) };
}
