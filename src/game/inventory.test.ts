import { describe, expect, it } from 'vitest';
import type { GearIntent, GridPos, PlayerCharacter } from '../core/types';
import { hubQuickSlots, newCompanionState } from '../rules';
import { withItems } from '../rules/testing/heroes';
import { slotKey } from './deps';
import type { RunState } from './deps';
import { FloorSession } from './floorSession';
import { quickCharacter } from './quickBuild';
import { parseSave } from './save';
import { makeHarness, until } from './testing/fakes';
import type { FakeUiScript } from './testing/fakes';

const COLLAR = 'collar_of_protection_1';
const COLLAR2 = 'collar_of_protection_2_fire';

async function floor(opts: { pc?: PlayerCharacter; companion?: boolean; script?: FakeUiScript; seed?: number } = {}) {
  const h = makeHarness({ reveal: true, peace: true }, opts.script ?? {});
  const pc = opts.pc ?? quickCharacter(4);
  const run: RunState = { slot: 1, runSeed: opts.seed ?? 5, depth: 3, pc, shortRestsLeft: 2, help: 'standard' };
  if (opts.companion) run.companion = newCompanionState('blink_dog', pc.level);
  const s = new FloorSession(h.deps, run, 1);
  await s.enter();
  return { h, s, run };
}

/** Open the bag and wait for it to close again. */
async function bag(s: FloorSession): Promise<void> {
  s.handleIntent({ type: 'openInventory' });
  await until(() => s.canOpenInventory);
}

const saved = (h: { storage: { get(k: string): string | null } }) => parseSave(h.storage.get(slotKey(1)));
const count = (pc: PlayerCharacter, id: string): number => pc.inventory.find((x) => x.itemId === id)?.quantity ?? 0;
const give = (s: FloorSession, id: string): void => {
  const pc = s.currentCharacter();
  const stack = pc.inventory.find((x) => x.itemId === id);
  if (stack) stack.quantity += 1;
  else pc.inventory.push({ itemId: id, quantity: 1 });
  s.state.pc = pc;
};

function neighbour(s: FloorSession, p: GridPos): GridPos {
  const st = s.state;
  for (let r = 1; r <= 4; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const c = { x: p.x + dx, y: p.y + dy };
        if ((dx || dy) && st.nav.inBounds(c) && st.nav.isWalkable(c) && !st.monsters.some((m) => m.creature.pos.x === c.x && m.creature.pos.y === c.y)) return c;
      }
    }
  }
  throw new Error('no free cell');
}

describe('in-dungeon inventory: opening', () => {
  it('opens while exploring, with the live hero and potions drinkable', async () => {
    const { h, s } = await floor();
    expect(s.canOpenInventory).toBe(true);
    await bag(s);
    expect(h.ui.inventoryModels).toHaveLength(1);
    const m = h.ui.inventoryModels[0]!;
    expect(m.canDrink).toBe(true);
    expect(m.character.build.name).toBe(s.state.pc.build.name);
    expect(m.characterSummary.ac).toBe(s.state.player.ac);
    expect(m.companion).toBeUndefined();
  });

  it('does not open in a fight, while the menu is up, or once the floor is over', async () => {
    const { h, s } = await floor();
    s.state.mode = 'combat';
    expect(s.canOpenInventory).toBe(false);
    s.handleIntent({ type: 'openInventory' });
    await Promise.resolve();
    expect(h.ui.inventoryModels).toHaveLength(0);
    s.state.mode = 'explore';
    s.state.finished = true;
    s.handleIntent({ type: 'openInventory' });
    await Promise.resolve();
    expect(h.ui.inventoryModels).toHaveLength(0);
  });

  it('holds the floor still while open: no input reaches it, and it can be opened again after', async () => {
    let during = true;
    const { h, s } = await floor();
    h.ui.script.inventory = () => {
      during = s.acceptsKeys;
      return [];
    };
    await bag(s);
    expect(during).toBe(false);
    expect(s.acceptsKeys).toBe(true);
    await bag(s);
    expect(h.ui.inventoryModels).toHaveLength(2);
  });
});

describe('in-dungeon inventory: gear', () => {
  it('equips from the bag onto the live hero: the creature changes, hit points stay, and the save has it', async () => {
    const pc = withItems(quickCharacter(4), 'plate');
    const equip: GearIntent = { type: 'equip', itemId: 'plate' };
    const { h, s } = await floor({ pc, script: { inventory: () => [equip] } });
    s.state.player.hp -= 5;
    const hp = s.state.player.hp;
    const ac = s.state.player.ac;
    await bag(s);
    expect(s.state.pc.equipped.armor).toBe('plate');
    expect(s.state.player.ac).toBeGreaterThan(ac);
    expect(s.state.player.hp).toBe(hp);
    expect(s.currentCharacter().equipped.armor).toBe('plate');
    // The panel was handed the updated model.
    expect(h.ui.inventoryModels[1]?.characterSummary.ac).toBe(s.state.player.ac);
    // And the HUD shows the new Armor Class.
    expect(h.ui.hud?.player.ac).toBe(s.state.player.ac);
    // Saved: a reload restores the floor with the plate on.
    expect(saved(h)?.character.equipped.armor).toBe('plate');
  });

  it('a find from this floor can be equipped and stays on the hero, but is not in the save (the floor restarts from its entry)', async () => {
    const { h, s } = await floor({ script: { inventory: () => [{ type: 'equip', itemId: 'plate' }] } });
    give(s, 'plate');
    await bag(s);
    expect(s.state.pc.equipped.armor).toBe('plate');
    expect(saved(h)?.character.equipped.armor).toBe('chain_mail');
    expect(count(saved(h)!.character, 'plate')).toBe(0);
  });

  it('refuses what the rules refuse, with a note, and changes nothing', async () => {
    const { h, s } = await floor({ script: { inventory: () => [{ type: 'equip', itemId: 'plate' }, { type: 'unequip', itemId: 'cloak_protection' }] } });
    const before = s.state.pc.equipped.armor;
    await bag(s);
    expect(s.state.pc.equipped.armor).toBe(before);
    expect(h.ui.inventoryModels[1]?.notice).toMatch(/do not own/i);
    expect(h.ui.inventoryModels[2]?.notice).toBeTruthy();
  });

  it('assigns a quick slot, and the HUD gets it', async () => {
    const { h, s } = await floor({ script: { inventory: () => [{ type: 'setQuickSlot', slot: 0, itemId: null }, { type: 'setQuickSlot', slot: 0, itemId: 'potion_healing' }] } });
    await bag(s);
    expect(h.ui.inventoryModels[1]?.quickSlots?.some((q) => q?.itemId === 'potion_healing')).toBe(false);
    expect(h.ui.inventoryModels[2]?.quickSlots?.[0]?.itemId).toBe('potion_healing');
    expect(hubQuickSlots(saved(h)!.character)[0]?.itemId).toBe('potion_healing');
  });
});

describe('in-dungeon inventory: potions', () => {
  it('drinks a healing potion from the pack out of combat', async () => {
    const { h, s } = await floor({ script: { inventory: () => [{ type: 'drink', itemId: 'potion_healing' }] } });
    s.state.player.hp = Math.max(1, s.state.player.maxHp - 12);
    const hp = s.state.player.hp;
    const potions = count(s.currentCharacter(), 'potion_healing');
    await bag(s);
    expect(s.state.player.hp).toBeGreaterThan(hp);
    expect(count(s.currentCharacter(), 'potion_healing')).toBe(potions - 1);
    expect(h.ui.inventoryModels[1]?.character.hp).toBe(s.state.player.hp);
    expect(h.audio.plays).toContain('potion');
  });

  it('does not waste a potion at full health', async () => {
    const { h, s } = await floor({ script: { inventory: () => [{ type: 'drink', itemId: 'potion_healing' }] } });
    const potions = count(s.currentCharacter(), 'potion_healing');
    await bag(s);
    expect(count(s.currentCharacter(), 'potion_healing')).toBe(potions);
    expect(h.ui.inventoryModels[1]?.notice).toMatch(/full health/i);
  });
});

describe('in-dungeon inventory: the companion collar', () => {
  it('puts a collar on the companion and takes it off again, rebuilding the companion creature', async () => {
    const pc = withItems(quickCharacter(4), COLLAR);
    const { h, s } = await floor({ pc, companion: true, script: { inventory: () => [{ type: 'equipCollar', itemId: COLLAR }, { type: 'removeCollar' }] } });
    const rt = s.state.companion!;
    const ac = rt.creature.ac;
    // Stop after the first change to look at the live state.
    h.ui.script.inventory = () => [{ type: 'equipCollar', itemId: COLLAR }];
    await bag(s);
    expect(rt.state.collar).toBe(COLLAR);
    expect(rt.creature.ac).toBe(ac + 1);
    expect(count(s.currentCharacter(), COLLAR)).toBe(0);
    expect(h.ui.inventoryModels[1]?.companion?.collar).toBe(COLLAR);
    expect(h.ui.hud?.companion?.collar?.name).toBe('Collar of Protection +1');
    expect(saved(h)?.companion?.collar).toBe(COLLAR);
    expect(count(saved(h)!.character, COLLAR)).toBe(0);

    h.ui.script.inventory = () => [{ type: 'removeCollar' }];
    await bag(s);
    expect(rt.state.collar).toBeUndefined();
    expect(rt.creature.ac).toBe(ac);
    expect(count(s.currentCharacter(), COLLAR)).toBe(1);
    expect(saved(h)?.companion?.collar).toBeUndefined();
  });

  it('a better collar swaps with the one worn, which goes back to the pack', async () => {
    const pc = withItems(quickCharacter(4), COLLAR, COLLAR2);
    const { s } = await floor({ pc, companion: true, script: { inventory: () => [{ type: 'equipCollar', itemId: COLLAR }, { type: 'equipCollar', itemId: COLLAR2 }] } });
    await bag(s);
    expect(s.state.companion?.state.collar).toBe(COLLAR2);
    expect(s.state.companion?.creature.resistances).toContain('fire');
    expect(count(s.currentCharacter(), COLLAR)).toBe(1);
  });

  it('works while the companion is dispersed, and is worn on its return', async () => {
    const pc = withItems(quickCharacter(4), COLLAR);
    const { h, s } = await floor({ pc, companion: true, script: { inventory: () => [{ type: 'equipCollar', itemId: COLLAR }] } });
    const rt = s.state.companion!;
    rt.state = { ...rt.state, hp: 0, dispersed: true };
    rt.creature.hp = 0;
    rt.dispersed = true;
    await bag(s);
    expect(h.ui.inventoryModels[0]?.companion?.dispersed).toBe(true);
    expect(rt.state.collar).toBe(COLLAR);
    expect(rt.dispersed).toBe(true);
    expect(rt.state.dispersed).toBe(true);
  });

  it('with no companion, a collar cannot be put on (a note, nothing lost)', async () => {
    const pc = withItems(quickCharacter(4), COLLAR);
    const { h, s } = await floor({ pc, script: { inventory: () => [{ type: 'equipCollar', itemId: COLLAR }] } });
    await bag(s);
    expect(h.ui.inventoryModels[1]?.notice).toMatch(/no companion/i);
    expect(count(s.currentCharacter(), COLLAR)).toBe(1);
  });
});

describe('Equip now on chest finds', () => {
  const offer = (s: FloorSession, ids: string[]): Promise<void> => (s.explore as unknown as { offerEquipNow(ids: string[]): Promise<void> }).offerEquipNow(ids);

  it('offers an upgrade and equips it on yes', async () => {
    const { h, s } = await floor();
    give(s, 'plate');
    const ac = s.state.player.ac;
    await offer(s, ['plate']);
    expect(h.ui.confirms).toHaveLength(1);
    const q = h.ui.confirms[0] as { title: string; confirmLabel: string; cancelLabel: string; lines: string[] };
    expect(q.title).toBe('Equip now?');
    expect(q.confirmLabel).toBe('Equip');
    expect(q.cancelLabel).toBe('Later');
    expect(q.lines[0]).toMatch(/plate/i);
    expect(s.state.pc.equipped.armor).toBe('plate');
    expect(s.state.player.ac).toBeGreaterThan(ac);
    expect(s.state.log.some((l) => /equips the/i.test(l))).toBe(true);
  });

  it('Later leaves it in the pack', async () => {
    const { h, s } = await floor({ script: { confirm: [{ ok: false, remember: false }] } });
    give(s, 'plate');
    await offer(s, ['plate']);
    expect(h.ui.confirms).toHaveLength(1);
    expect(s.state.pc.equipped.armor).toBe('chain_mail');
    expect(count(s.currentCharacter(), 'plate')).toBe(1);
  });

  it('asks about nothing that is not an upgrade (a potion, gear already owned, a sidegrade)', async () => {
    const { h, s } = await floor();
    give(s, 'potion_healing');
    give(s, 'longsword');
    give(s, 'half_plate');
    await offer(s, ['potion_healing', 'longsword', 'half_plate']);
    expect(h.ui.confirms).toHaveLength(0);
  });

  it('a collar: "Put on <name>" for a companion, only when it is a step up, and never without one', async () => {
    const { h, s } = await floor({ companion: true });
    const name = s.state.companion!.creature.name;
    give(s, COLLAR);
    await offer(s, [COLLAR]);
    const q = h.ui.confirms[0] as { title: string; confirmLabel: string };
    expect(q.confirmLabel).toBe(`Put on ${name}`);
    expect(q.title).toContain(name);
    expect(s.state.companion?.state.collar).toBe(COLLAR);
    expect(saved(h)?.companion?.collar).toBeUndefined();
    // A second +1 is no step up; a +2 is.
    give(s, COLLAR);
    await offer(s, [COLLAR]);
    expect(h.ui.confirms).toHaveLength(1);
    give(s, COLLAR2);
    await offer(s, [COLLAR2]);
    expect(h.ui.confirms).toHaveLength(2);
    expect(s.state.companion?.state.collar).toBe(COLLAR2);

    const solo = await floor();
    give(solo.s, COLLAR);
    await offer(solo.s, [COLLAR]);
    expect(solo.h.ui.confirms).toHaveLength(0);
  });

  it('the bot is never asked', async () => {
    const h = makeHarness({ reveal: true, peace: true, autoplay: true });
    const s = new FloorSession(h.deps, { slot: 1, runSeed: 5, depth: 3, pc: quickCharacter(4), shortRestsLeft: 2 }, 1);
    await s.enter();
    give(s, 'plate');
    await (s.explore as unknown as { offerEquipNow(ids: string[]): Promise<void> }).offerEquipNow(['plate']);
    expect(h.ui.confirms).toHaveLength(0);
    expect(s.state.pc.equipped.armor).toBe('chain_mail');
  });
});

describe('first-time inventory hint', () => {
  async function openAll(s: FloorSession, h: { renderer: { placeEntity(id: string, p: GridPos): void } }): Promise<void> {
    for (const chest of s.state.chests) {
      s.state.player.pos = neighbour(s, chest.pos);
      h.renderer.placeEntity('player', s.state.player.pos);
      await s.explore.openChest(chest.id);
    }
  }

  it('fires once, the first time a chest puts an item in the pack, and not again on later chests or floors', async () => {
    let seen = 0;
    for (let seed = 1; seed <= 40 && seen === 0; seed++) {
      const { h, s } = await floor({ seed });
      await openAll(s, h);
      const hints = h.ui.hints.filter((x) => x.id === 'inventory');
      if (hints.length === 0) continue;
      seen = hints.length;
      expect(hints[0]?.text).toBe('New item in your pack — press I (or the bag button) to open your inventory');
      expect(hints[0]?.anchor).toBe('bag');
      // Another floor on the same device does not show it again.
      const again = new FloorSession(h.deps, { slot: 1, runSeed: seed + 100, depth: 3, pc: quickCharacter(4), shortRestsLeft: 2 }, 2);
      await again.enter();
      h.ui.hints.length = 0;
      await openAll(again, h);
      expect(h.ui.hints.filter((x) => x.id === 'inventory')).toHaveLength(0);
    }
    expect(seen).toBe(1);
  });
});
