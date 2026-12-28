import { Rng } from '../core/rng';
import { hpBand } from '../core/hpBand';
import type { ActionDef, CombatApi, HudFeatureSource, Condition, Creature, Hazard, HelpMode, HudAction, HudInitiativeEntry, HudModel } from '../core/types';
import { GROUP_INITIATIVE_MIN, bondHeroLevel, getItem, itemEffectLines, timedView, advise, adviseExplore, SHOVE_PUSH_ID, SHOVE_TRIP_ID, attacksLeft, companionPrayer, concentratingOn, TERRAIN_TUNING, coverFor, flankHelps, creatureTactic, pushPreview, getCreationOptions, getSpell, isHiddenResource, isSlotKey, recallBlock, recallCostText, recallFeature, slotCounts, slotsLeft, riderHint, longRestGain, outOfCombatSpells, healOptions, prepOptions, preparedNames,  shortRestGain, spellPoolKey, syncFromCreature } from '../rules';
import { featPools } from '../rules/character';
import { isSummon } from '../rules/summon';
import { epitaphInfo, pickEpitaph } from '../data/monsterLore';
import { objectTip } from '../rules/objects';
import { anchorKindFor } from '../core/objects';
import { getSpecies, speciesResources } from '../rules/species';
import type { FloorState, RestSiteState } from './floorState';
import { cellDistance } from './fog';
import { companionWantsLongRest, companionWantsShortRest } from './party';
import { carrierShown, hasKey } from './lock';
import { questGoal } from './npc';
import { characterFace, characterOf } from './npcPlan';
import { SHOVE_ID } from './combatController';
import { creatureLine } from './bossIntro';
import { creatureById, isEntityVisible, livingMonsters, monsterDef } from './floorState';

let classNames: Map<string, string> | null = null;
let classDice: Map<string, number> | null = null;
function hitDieOf(id: string): number {
  if (!classDice) classDice = new Map(getCreationOptions().classes.map((c) => [c.id, c.hitDie]));
  return classDice.get(id) ?? 8;
}
function classNameOf(id: string): string {
  if (!classNames) classNames = new Map(getCreationOptions().classes.map((c) => [c.id, c.name]));
  return classNames.get(id) ?? id;
}

/** Which source a limited-use pool belongs under in the expanded hero panel: species trait, feat, house rule or class. */
export function featureSources(state: FloorState): (key: string) => { source: HudFeatureSource; sourceName?: string } {
  const build = state.pc.build;
  const species = getSpecies(build.speciesId);
  const speciesKeys = new Set(species ? Object.keys(speciesResources(species, state.pc.level)) : []);
  const featKeys = new Set(Object.keys(featPools(build)));
  return (key) => {
    if (key === 'lastStand') return { source: 'house' };
    if (speciesKeys.has(key)) return { source: 'species', ...(species ? { sourceName: species.info.name } : {}) };
    if (featKeys.has(key) || key.startsWith('spell:')) return { source: 'feat' };
    return { source: 'class', sourceName: classNameOf(build.classId) };
  };
}

/** The explore action for the companion's Prayer of Healing. */
export const PRAYER_ID = 'companion_prayer';

/** Whether Prayer of Healing is on offer (the companion knows it) and would do something right now. */
export function prayerAvailability(state: FloorState): { ok: boolean; uses: number; reason?: string } | null {
  const rt = state.companion;
  if (!rt || rt.dispersed) return null;
  const probe = companionPrayer(syncFromCreature(state.pc, state.player), rt.state, rt.def, bondHeroLevel(state.pc), new Rng(1));
  if ('error' in probe) {
    if (probe.error.includes('does not know')) return null;
    return { ok: false, uses: rt.state.resources['spell:prayer_of_healing']?.current ?? 0, reason: probe.error };
  }
  return { ok: true, uses: rt.state.resources['spell:prayer_of_healing']?.current ?? 0 };
}

/** Action-id prefix of a spell cast between fights (the explore HUD). */
export const CAST_PREFIX = 'cast_';

/** Past this many creatures in a fight the initiative strip drops the defeated. */
export const MAX_STRIP_WITH_DEAD = 8;

export interface HudInputs {
  state: FloorState;
  combat: CombatApi | null;
  selectedActionId: string | null;
  /** The action a plain tap on the hovered creature would use (for the hit chance readout). */
  previewActionId?: string | null;
  /** Input is locked (playback, enemy turn). */
  busy: boolean;
  /** Guided mode shows the adviser's suggestion; standard never does. */
  help?: HelpMode;
}

/**
 * A swarm shares one Initiative count (GROUP_INITIATIVE_MIN or more of a kind), so its tiles sit side by side: show the run as one
 * tile ("Giant Rat x6", the living ones, health as their average) instead of ten portraits. Tapping it selects the first of them.
 */
/** The boss's lair acts on count 20: a small "Lair" chip stands where it falls in the order (after `lairAt` creatures of it). */
function withLairChip(combat: CombatApi, entries: HudInitiativeEntry[]): HudInitiativeEntry[] {
  // A fight objective (src/rules/objectives.ts) stands in the order on the same count 20 ("Ritual 2/4", "Alarm!").
  const objective = combat.objective;
  const at = combat.lairAt ?? objective?.at;
  if (at === undefined) return entries;
  const chip: HudInitiativeEntry = { id: 'lair', name: objective && combat.lairAt === undefined ? objective.chip : 'Lair', faction: 'enemy', hpFraction: 0, active: false, dead: false, lair: (combat.lairAt === undefined ? objective?.tip : undefined) ?? combat.lairNext ?? 'The lair acts on count 20, once a round.', ...(objective && combat.lairAt === undefined ? { chip: objective.chip } : {}) };
  const at0 = combat.order.length > 0 ? combat.order : combat.creatures().map((x) => x.id);
  const rank = new Map(at0.map((id, i) => [id, i] as const));
  const k = entries.findIndex((e) => (rank.get(e.id) ?? 0) >= at);
  const out = entries.slice();
  out.splice(k < 0 ? out.length : k, 0, chip);
  return out;
}

function collapseCrowds(combat: CombatApi, entries: HudInitiativeEntry[]): HudInitiativeEntry[] {
  const kinds = new Map<string, number>();
  for (const c of combat.creatures()) if (c.faction === 'enemy') kinds.set(c.defId, (kinds.get(c.defId) ?? 0) + 1);
  const defOf = (e: HudInitiativeEntry): string | undefined => {
    const c = combat.creature(e.id);
    return c && c.faction === 'enemy' && (kinds.get(c.defId) ?? 0) >= GROUP_INITIATIVE_MIN ? c.defId : undefined;
  };
  const out: HudInitiativeEntry[] = [];
  let i = 0;
  while (i < entries.length) {
    const e = entries[i] as HudInitiativeEntry;
    const def = defOf(e);
    let j = i + 1;
    if (def) while (j < entries.length && defOf(entries[j] as HudInitiativeEntry) === def) j++;
    const run = entries.slice(i, j);
    const alive = run.filter((x) => !x.dead);
    if (!def || alive.length < 2) {
      out.push(...run);
    } else {
      const first = alive[0] as HudInitiativeEntry;
      const active = alive.find((x) => x.active);
      out.push({
        ...first,
        id: first.id,
        name: monsterDef(def)?.name ?? first.name,
        hpFraction: alive.reduce((n, x) => n + x.hpFraction, 0) / alive.length,
        active: !!active,
        count: alive.length,
        ...(alive.some((x) => x.surprised) ? { surprised: true } : {}),
        ...(alive.some((x) => x.key) ? { key: true } : {}),
      });
      out.push(...run.filter((x) => x.dead));
    }
    i = j;
  }
  return out;
}

function conditionsOf(c: Creature): Condition[] {
  return [...new Set(c.conditions.map((x) => x.condition))];
}

function usesLeft(c: Creature, a: ActionDef): number | undefined {
  if (a.slot) return slotsLeft(c.resources, a.slot.level);
  if (!a.uses) return undefined;
  const pool = c.resources[a.uses.resource];
  return pool ? Math.floor(pool.current / Math.max(1, a.uses.amount)) : 0;
}

function hudAction(
  c: Creature,
  a: ActionDef,
  enabled: boolean,
  reason: string | undefined,
  selected: boolean,
): HudAction {
  const out: HudAction = {
    id: a.id,
    name: a.name,
    description: a.description,
    cost: a.cost,
    enabled,
    selected,
  };
  if (a.icon !== undefined) out.icon = a.icon;
  if (a.menu !== undefined) out.menu = a.menu;
  if (reason !== undefined && !enabled) out.disabledReason = reason;
  const left = usesLeft(c, a);
  if (left !== undefined) out.usesLeft = left;
  // A consumable from a quick slot is named with its stack: "Potion of Healing ×3".
  if ((a.id.startsWith('drink_') || a.id.startsWith('use_')) && left !== undefined) out.name = `${a.name} ×${left}`;
  // A wand's spell shows the charges left in its pool (a cast may spend more than one): "Fireball (wand), 4 charges".
  if (a.id.startsWith('itemspell_') && a.uses) {
    const charges = c.resources[a.uses.resource]?.current ?? 0;
    out.name = `${a.name}, ${charges} charge${charges === 1 ? '' : 's'}`;
    out.usesLeft = charges;
  }
  if (a.id.startsWith('drink_')) out.itemId = a.id.slice(6);
  else if (a.id.startsWith('use_')) out.itemId = a.id.slice(4);
  else {
    const w = weaponItemIdOf(a.id);
    if (w) out.itemId = w;
  }
  return out;
}

const WEAPON_ACTION_PREFIXES = ['atk_', 'throw_', 'offhand_', 'speed_', 'butt_'];

/** The weapon an attack action is made with (atk_/throw_/offhand_/speed_/butt_ + item id), so the bar can show its painted icon. */
export function weaponItemIdOf(actionId: string): string | undefined {
  for (const p of WEAPON_ACTION_PREFIXES) {
    if (!actionId.startsWith(p)) continue;
    const id = actionId.slice(p.length);
    return getItem(id)?.kind === 'weapon' ? id : undefined;
  }
  return undefined;
}

/**
 * Shove: Push and Shove: Trip come from the engine as two actions; the bar shows one "Shove" after the weapon
 * attacks. Pressing it aims a push, pressing it again switches to Trip (see CombatController.selectAction).
 */
export function mergeShove(actions: HudAction[], selectedActionId: string | null): HudAction[] {
  const push = actions.find((a) => a.id === SHOVE_PUSH_ID);
  const trip = actions.find((a) => a.id === SHOVE_TRIP_ID);
  if (!push && !trip) return actions;
  const rest = actions.filter((a) => a.id !== SHOVE_PUSH_ID && a.id !== SHOVE_TRIP_ID);
  const base = (push ?? trip) as HudAction;
  const pushing = selectedActionId === SHOVE_PUSH_ID;
  const tripping = selectedActionId === SHOVE_TRIP_ID;
  const merged: HudAction = {
    id: SHOVE_ID,
    name: pushing ? 'Shove: Push' : tripping ? 'Shove: Trip' : 'Shove',
    description:
      'Push: the target (up to one size larger) makes a Strength or Dexterity save or is pushed one cell. Press again for Trip, which knocks it Prone. Each replaces one attack (Push is a bonus action with the blessing of Heracles).',
    cost: tripping || (!pushing && push?.enabled === false && trip?.enabled) ? 'action' : (push ?? base).cost,
    enabled: (push?.enabled ?? false) || (trip?.enabled ?? false),
    selected: pushing || tripping,
  };
  if (base.icon !== undefined) merged.icon = base.icon;
  if (!merged.enabled) {
    const why = base.disabledReason;
    if (why !== undefined) merged.disabledReason = why;
  }
  let at = -1;
  rest.forEach((a, i) => {
    if (a.id.startsWith('atk_') || a.id.startsWith('throw_') || a.id.startsWith('offhand_')) at = i;
  });
  if (at < 0) at = actions.indexOf(base) - 1;
  rest.splice(at + 1, 0, merged);
  return rest;
}

export function buildHudModel(inp: HudInputs): HudModel {
  const { state, combat, selectedActionId, busy } = inp;
  const player = state.player;
  const inCombat = state.mode === 'combat' && combat !== null;
  const shownHp = (c: Creature): number => state.shownHp.get(c.id) ?? c.hp;
  const heroHp = inCombat ? shownHp(player) : player.hp;

  const sourceOf = featureSources(state);
  const model: HudModel = {
    mode: inCombat ? 'combat' : 'explore',
    floor: { depth: state.depth, themeName: state.themeName },
    ...(state.lock && !state.lock.opened ? { key: { held: hasKey(state.pc) } } : {}),
    player: {
      name: state.pc.build.name,
      speciesId: state.pc.build.speciesId,
      ...(state.pc.build.portrait ? { portrait: state.pc.build.portrait } : {}),
      level: state.pc.level,
      className: classNameOf(state.pc.build.classId),
      hp: heroHp,
      maxHp: player.maxHp,
      hpBand: hpBand(heroHp, player.maxHp),
      tempHp: player.tempHp,
      ac: player.ac,
      conditions: conditionsOf(player).filter((c) => !(player.downed && c === 'unconscious')),
      ...(player.downed ? { down: { successes: player.downed.successes, failures: player.downed.failures, stable: player.downed.stable } } : {}),
      // Quick-slot potions ("item:...") live on the action bar with their counts, not in the hero panel.
      resources: Object.entries(player.resources)
        .filter(([key]) => !isHiddenResource(key) && !isSlotKey(key) && !key.startsWith('item:'))
        .map(([key, p]) => ({ name: p.name, current: p.current, max: p.max, ...sourceOf(key) })),
      ...(slotCounts(player.resources).length > 0 ? { slots: slotCounts(player.resources) } : {}),
      ...(player.riders && player.riders.length > 0
        ? { riders: player.riders.map((r) => ({ id: r.def.id, name: r.def.spell ?? r.def.name, policy: r.policy, hint: riderHint(r.def, r.policy) })) }
        : {}),
      ...(timedView(state.pc).length > 0 ? { timed: timedView(state.pc) } : {}),
      ...(state.prepared.length > 0
        ? { prepared: state.prepared.map((p) => ({ name: preparedNames([p]), hint: 'Cast before the fight: takes effect when it starts, with no action. A rest drops it, with no refund.' })) }
        : {}),
      ...(inCombat && player.resources['_aloft'] !== undefined ? { aloft: true } : {}),
      ...(inCombat && combat.heroHidden() && !player.conditions.some((c) => c.condition === 'outlined') ? { hidden: true } : {}),
    },
    actions: [],
    log: [...state.log],
    shortRestsLeft: state.shortRestsLeft,
    canShortRest: canShortRest(state, busy),
    hitDice: { current: state.pc.hitDiceLeft, max: state.pc.level, die: hitDieOf(state.pc.build.classId) },
    restSitesLeft: state.restSites.filter((r) => !r.used).length,
    canLongRest: canLongRest(state, busy),
  };
  const comp = state.companion;
  if (comp) {
    const c = comp.creature;
    // Dispersed at 0 HP (in a fight the moment it drops): away until the next long rest.
    const down = comp.dispersed || (inCombat && state.shownDead.has('companion'));
    const compHp = down ? 0 : inCombat ? Math.max(0, state.shownHp.get('companion') ?? c.hp) : c.hp;
    const collarDef = comp.state.collar ? getItem(comp.state.collar) : undefined;
    model.companion = {
      id: comp.def.id,
      name: c.name,
      ...(c.name !== comp.def.name ? { species: comp.def.name } : {}),
      role: comp.def.role,
      level: c.level,
      hp: compHp,
      maxHp: c.maxHp,
      hpBand: hpBand(compHp, c.maxHp),
      conditions: down ? [] : conditionsOf(c),
      downed: down,
      dispersed: down,
      stance: comp.state.stance,
      stanceTaught: (comp.state.taught ?? []).includes('teachStance'),
      ...(collarDef ? { collar: { name: collarDef.name, effects: itemEffectLines(collarDef) } } : {}),
      resources: Object.entries(c.resources)
        .filter(([key]) => !isHiddenResource(key))
        .map(([, p]) => ({ name: p.name, current: p.current, max: p.max })),
    };
  }
  // A dispersed companion can be called back between fights when a class feature allows it.
  if (model.companion?.dispersed && state.mode === 'explore' && recallFeature(state.pc)) {
    const synced = syncFromCreature(state.pc, player);
    const block = recallBlock(synced);
    model.companion.recall = {
      label: `Recall ${model.companion.name}`,
      enabled: block === null && !busy && !state.finished,
      hint: block === null ? `Costs ${recallCostText(synced)}. ${model.companion.name} returns at full health.` : block,
    };
  }
  const goal = questGoal(state);
  if (goal) model.quest = goal;
  const blocked = shortRestBlock(state);
  if (blocked !== undefined && state.mode === 'explore') model.shortRestBlockedReason = blocked;
  if (state.prompt !== undefined) model.prompt = state.prompt;

  if (inCombat && combat) {
    const activeId = state.shownActive ?? combat.activeId;
    // A hero who has just been struck down is not taking a turn (the defeat is still being played).
    const playerTurn = activeId === 'player' && !busy && !combat.isOver && !state.shownDead.has('player');
    model.combat = {
      round: combat.round,
      playerTurn,
      movementLeft: playerTurn ? combat.turn.movementLeft : 0,
      speed: player.speed,
      actionAvailable: playerTurn && (!combat.turn.actionUsed || attacksLeft(combat) > 0),
      bonusAvailable: playerTurn && !combat.turn.bonusUsed,
      // Before the fight has begun the engine has rolled no order yet: show everyone who is in it.
      initiative: collapseCrowds(combat, withLairChip(combat, (combat.order.length > 0 ? combat.order : combat.creatures().map((x) => x.id)).flatMap((id) => {
        const c = combat.creature(id);
        if (!c) return [];
        const dead = state.shownDead.has(id);
        // A summoned creature that is gone leaves no mark on the strip.
        if (dead && isSummon(c)) return [];
        // In a crowd the strip only has room for the living.
        if (dead && combat.creatures().length > MAX_STRIP_WITH_DEAD) return [];
        return [
          {
            id,
            name: c.name,
            faction: c.faction,
            ...(c.faction === 'enemy' && !isSummon(c) ? { defId: characterFace(c) ?? c.defId } : {}),
            ...(carrierShown(state, id) ? { key: true } : {}),
            hpFraction: c.maxHp > 0 ? Math.max(0, Math.min(1, shownHp(c) / c.maxHp)) : 0,
            active: id === activeId && !dead,
            dead,
            // Surprise only costs Initiative: the marker stays through the first round, so the order reads.
            // Ambush turn (house rule): the hero acts alone, before Initiative order begins: its tile carries the tag.
            ...(combat.ambushTurn && id === 'player' ? { ambush: true } : {}),
            ...(combat.round <= 1 && combat.surprised.includes(id) && !dead ? { surprised: true } : {}),
          },
        ];
      }))),
    };
    const perAction = player.resources['_attacks']?.current ?? 1;
    // Action unused with an enemy next to the hero: End Turn hints at Dodge.
    if (
      playerTurn &&
      !combat.turn.actionUsed &&
      combat.canUse('dodge').ok &&
      combat.creatures().some((x) => x.faction === 'enemy' && !x.dead && x.hp > 0 && cellDistance(x.pos, player.pos) <= 1)
    ) {
      model.combat.dodgeHint = true;
    }
    if (playerTurn && perAction > 1) model.combat.attacksLeft = { current: attacksLeft(combat), max: perAction };
    if (playerTurn) {
      model.actions = mergeShove(
        combat.availableActions().map((a) => {
          const check = combat.canUse(a.id);
          const out = hudAction(player, a, check.ok, check.reason, a.id === selectedActionId);
          // Turn the Unholy lives under More, but comes onto the bar while an undead or a fiend is in range (30 ft).
          if (a.id === 'turn_the_unholy' && combat.creatures().some((o) => o.faction === 'enemy' && !o.dead && o.hp > 0 && cellDistance(o.pos, player.pos) <= 6 && ['undead', 'fiend'].includes(monsterDef(o.defId)?.type ?? ''))) delete out.menu;
          return out;
        }),
        selectedActionId,
      );
    } else {
      model.actions = player.actions.map((a) => hudAction(player, a, false, busy ? 'Wait for your turn' : 'Not your turn', false));
    }
  }

  if (inCombat && combat) {
    const spell = concentratingOn(player);
    if (spell) {
      const roundsLeft = player.resources['_concentration']?.current ?? 0;
      // An hour-long concentration (a form, a summon: 3 fights) reads in fights; a timed chip of the same spell is not shown twice.
      const same = timedView(state.pc).find((t) => t.name === spell);
      model.concentration = { spellName: spell, roundsLeft, ...(roundsLeft >= 100 ? { fightsLeft: same?.fightsLeft ?? 3 } : {}) };
      if (same && model.player.timed) {
        const rest = model.player.timed.filter((t) => t.name !== spell);
        if (rest.length > 0) model.player.timed = rest;
        else delete model.player.timed;
      }
    }
  }

  if (!inCombat) {
    const hurt = player.hp < player.maxHp;
    model.actions = player.actions
      .filter((x) => (x.id.startsWith('drink_') || x.id.startsWith('use_')) && (usesLeft(player, x) ?? 1) > 0)
      // A healing potion needs a wound; a timed one (flying, resistance...) can be drunk any time.
      .map((x) => hudAction(player, x, (hurt || !x.heal) && !busy, busy ? 'Wait' : 'You are at full health', false));
    // The Sphinx's Prayer of Healing, once its level allows and somebody is hurt.
    const prayer = prayerAvailability(state);
    if (prayer) {
      model.actions.push({
        id: PRAYER_ID,
        name: 'Prayer of Healing',
        description: 'Restores 2d8 + casting modifier to you and your companion. Once per long rest.',
        icon: 'spell',
        cost: 'action',
        enabled: prayer.ok && !busy && !state.finished,
        selected: false,
        usesLeft: prayer.uses,
        ...(prayer.ok || busy ? {} : { disabledReason: prayer.reason }),
      });
    }
    // Spells that work between fights (cures, False Life, Mage Armor), next to the potions.
    const synced = syncFromCreature(state.pc, player);
    for (const sp of outOfCombatSpells(synced)) {
      const def = getSpell(sp.id);
      const pool = synced.resources[spellPoolKey(sp.id)];
      const a: HudAction = {
        id: CAST_PREFIX + sp.id,
        name: sp.name,
        description: def?.description ?? sp.name,
        icon: 'spell',
        cost: 'action',
        enabled: sp.available && !busy && !state.finished,
        selected: false,
      };
      if (!a.enabled) a.disabledReason = busy ? 'Wait' : (sp.reason ?? 'Not now');
      if (pool) a.usesLeft = pool.current;
      model.actions.push(a);
    }
    // Healing spells of a class with slots and the Paladin's Lay on Hands, on the hero or the companion; the cost is in the name.
    const rtc = state.companion;
    const party = rtc ? { state: { ...rtc.state, hp: rtc.creature.hp }, def: rtc.def } : undefined;
    for (const o of healOptions(synced, party)) {
      const a: HudAction = {
        id: CAST_PREFIX + o.id,
        name: o.name,
        description: `${o.description} Cost: ${o.cost}.`,
        icon: o.spellId === 'lay_on_hands' ? 'heal' : 'spell',
        cost: o.spellId === 'lay_on_hands' ? 'bonus' : 'action',
        enabled: o.enabled && !busy && !state.finished,
        selected: false,
      };
      if (o.target === 'companion') a.forCompanion = true;
      if (!a.enabled) a.disabledReason = busy ? 'Wait' : (o.reason ?? 'Not now');
      model.actions.push(a);
    }
    // HOUSE RULE (Prepared Hunter): conjure spells and buffs cast before the fight; they take effect when it starts.
    for (const o of prepOptions(synced, state.prepared)) {
      const a: HudAction = {
        id: CAST_PREFIX + o.id,
        name: o.name,
        description: `${o.description} Cost: ${o.cost}.`,
        icon: 'spell',
        cost: 'action',
        enabled: o.enabled && !busy && !state.finished,
        selected: o.prepared,
      };
      if (!a.enabled) a.disabledReason = busy ? 'Wait' : (o.reason ?? 'Not now');
      model.actions.push(a);
    }
  }

  // Badly hurt with a healing potion to hand: the potion button glows (whatever the help level).
  if (model.player.hpBand === 'low') {
    for (const a of model.actions) {
      if (a.enabled && a.id.startsWith('drink_') && player.actions.find((x) => x.id === a.id)?.heal) a.urgent = true;
    }
  }

  // Guided mode: the adviser's suggestion (in combat on the hero's turn, between fights otherwise).
  if (inp.help === 'guided') {
    if (inCombat && combat && model.combat?.playerTurn) {
      const adv = advise(combat, state.nav);
      if (adv) {
        model.suggestion = adv.text;
        const id = adv.actionId === SHOVE_PUSH_ID || adv.actionId === SHOVE_TRIP_ID ? SHOVE_ID : adv.actionId;
        const match = id ? model.actions.find((a) => a.id === id) : undefined;
        if (match) match.suggested = true;
      }
    } else if (!inCombat && !busy && !state.finished) {
      const synced = syncFromCreature(state.pc, player);
      const spells = outOfCombatSpells(synced);
      const nudge = adviseExplore(synced, {
        hpFraction: player.maxHp > 0 ? player.hp / player.maxHp : 1,
        shortRestsLeft: state.shortRestsLeft,
        atRestSite: adjacentRestSite(state) !== undefined,
        canCastHeal: spells.some((x) => (x.id === 'cure_wounds' || x.id === 'healing_word') && x.available),
        potions: synced.inventory.find((x) => x.itemId === 'potion_healing')?.quantity ?? 0,
        enemyInView: enemyInView(state),
        companionHurt: !!state.companion && !state.companion.dispersed && state.companion.creature.hp < state.companion.creature.maxHp,
        companionDispersed: !!state.companion?.dispersed,
      });
      if (nudge) model.suggestion = nudge.text;
    }
  }

  const target = state.targetId ? creatureById(state, state.targetId) : undefined;
  if (target && isEntityVisible(state, target.id)) {
    const species = target.id === 'companion' && state.companion && target.name !== state.companion.def.name ? state.companion.def.name : undefined;
    const t: NonNullable<HudModel['target']> = {
      name: species ? `${target.name} (${species})` : target.name,
      hp: Math.max(0, shownHp(target)),
      maxHp: target.maxHp,
      ac: target.ac,
      conditions: conditionsOf(target),
      faction: target.faction,
    };
    const desc = target.id === 'player' ? undefined : target.object ? objectTip(target.object, state.depth, inCombat ? combat?.hatchLeft?.(target.id) : undefined) : characterOf(target)?.role ?? monsterDef(target.defId)?.description;
    const kind = target.id === 'player' || target.object ? '' : creatureLine(monsterDef(target.defId));
    if (kind) t.kind = kind;
    const isBoss = target.resources['_boss'] !== undefined;
    const lore = target.id === 'player' || target.object ? undefined : epitaphInfo(pickEpitaph(target.defId, state.plan.seed));
    if (lore) t.lore = { text: lore.text, attribution: lore.attribution, ...(lore.original ? { original: lore.original } : {}) };
    if (desc || isBoss) t.description = `${isBoss ? 'Floor boss. ' : ''}${desc ?? ''}`.trim();
    // A boss bound to anchors: what they give it now (src/core/objects.ts).
    const boon = inCombat && combat && target.faction === 'enemy' ? combat.anchorBoonOf?.(target.id) : undefined;
    if (boon && boon.standing > 0) {
      const kind = anchorKindFor(target.defId);
      const what = boon.resistAll ? 'resists all damage' : `regains ${boon.regen} HP a turn`;
      t.description = `${t.description ? `${t.description} ` : ''}Anchored: ${what} while ${boon.standing} ${(kind?.label ?? 'anchor').toLowerCase()}${boon.standing === 1 ? '' : 's'} stand${boon.standing === 1 ? 's' : ''}.`;
    }
    const wornCollar = target.id === 'companion' && state.companion?.state.collar ? getItem(state.companion.state.collar) : undefined;
    if (wornCollar) t.description = `${t.description ? `${t.description} ` : ''}Wears ${wornCollar.name}.`;
    const enemy = target.faction === 'enemy';
    if (enemy) {
      t.defId = characterFace(target) ?? target.defId;
      t.instanceId = target.id;
      if (carrierShown(state, target.id)) t.key = true;
    }
    if (inCombat && combat && enemy) {
      // Cover against the hero from where the hero stands, and how the monster fights.
      const cv = coverFor(state.nav, combat.creatures(), player.pos, target.pos, [player.id, target.id]);
      t.cover = cv >= 5 ? 5 : cv >= 2 ? 2 : 0;
      if (flankHelps(player, target, combat.creatures())) t.flanked = TERRAIN_TUNING.flankBonus;
      const tactic = creatureTactic(target);
      if (tactic) t.tactic = tactic;
      if (selectedActionId) {
        // pushPreview may name hazards beyond fall and lava (water, ice, fire, spikes), with or without damage.
        const push = pushPreview(combat, selectedActionId, target.id) as { hazard: Hazard | 'thinIce'; damage?: string } | null;
        if (push) {
          const into = { hazard: push.hazard } as NonNullable<NonNullable<HudModel['target']>['pushInto']>;
          if (push.damage) into.damage = push.damage;
          t.pushInto = into;
        }
      }
    }
    const chanceAction = selectedActionId ?? inp.previewActionId ?? null;
    // Only attack rolls have a hit chance (a save spell or an area has none to show).
    const chanceDef = chanceAction ? player.actions.find((x) => x.id === chanceAction) : undefined;
    const isShoveAction = chanceAction === SHOVE_PUSH_ID || chanceAction === SHOVE_TRIP_ID;
    if (inCombat && combat && chanceAction && (chanceDef?.attack !== undefined || isShoveAction) && target.id !== 'player' && !busy) {
      const chance = combat.hitChance(chanceAction, target.id);
      if (chance !== null) t.hitChance = chance;
    }
    if (inCombat && combat && chanceAction && target.id !== 'player' && !busy && combat.runePreview) {
      const rp = combat.runePreview(chanceAction, target.id);
      if (rp) t.rune = rp.text;
    }
    model.target = t;
  }
  return model;
}

/** The unused rest site next to the hero, if any. */
export function adjacentRestSite(state: FloorState): RestSiteState | undefined {
  const p = state.player.pos;
  return state.restSites.find((r) => !r.used && Math.max(Math.abs(r.pos.x - p.x), Math.abs(r.pos.y - p.y)) <= 1);
}

/** Any living monster within 12 cells that has actual line of sight to the hero. */
export function enemyInView(state: FloorState): boolean {
  const p = state.player.pos;
  return livingMonsters(state).some(
    (m) => Math.max(Math.abs(m.creature.pos.x - p.x), Math.abs(m.creature.pos.y - p.y)) <= 12 && state.nav.hasLineOfSight(p, m.creature.pos),
  );
}

/** Why a short rest is unavailable right now, or undefined if it is allowed. */
export function shortRestBlock(state: FloorState): string | undefined {
  if (state.mode !== 'explore' || state.finished) return 'Not during combat';
  if (state.shortRestsLeft <= 0) return 'No short rests left';
  if (enemyInView(state)) return 'An enemy is in view';
  const gain = shortRestGain(syncFromCreature(state.pc, state.player));
  if (!gain.hp && !gain.resources && !companionWantsShortRest(state)) return 'Nothing to recover';
  return undefined;
}

export function canShortRest(state: FloorState, busy: boolean): boolean {
  return !busy && shortRestBlock(state) === undefined;
}

/** Exploring, adjacent to an unused site, and a long rest would restore something. */
export function canLongRest(state: FloorState, busy: boolean): boolean {
  if (state.mode !== 'explore' || busy || state.finished || !adjacentRestSite(state) || enemyInView(state)) return false;
  return longRestGain(syncFromCreature(state.pc, state.player)) || companionWantsLongRest(state);
}
