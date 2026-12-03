import { afterEach, describe, expect, it } from 'vitest';
import { MONSTERS } from '../data/monsters';
import { ESCAPES, keyholderRoom, reachableWithoutKey } from '../rules/escape';
import { newCompanionState } from '../rules';
import { escapeSpec, escaperId, noteRoom, settleEscape, shortRestEscape } from './escape';
import { FloorSession } from './floorSession';
import { carrierShown } from './lock';
import { quickCharacter } from './quickBuild';
import { parseResume, type FloorSnapshot } from './resume';
import { makeHarness } from './testing/fakes';
import type { SessionCtx } from './floorState';

async function enter(seed: number, depth: number, snap: FloorSnapshot | null = null) {
  const h = makeHarness({ reveal: true, peace: true, depth, seed });
  const run = { slot: 1 as const, runSeed: seed, depth, pc: quickCharacter(Math.max(4, depth)), shortRestsLeft: 1, companion: newCompanionState('sphinx_of_wonder', 4) };
  const s = new FloorSession(h.deps, run, snap?.attempt ?? 1, snap);
  await s.enter();
  const ctx = (s as unknown as { ctx: SessionCtx }).ctx;
  return { h, s, st: s.state, ctx, run };
}
const stored = (s: FloorSession): FloorSnapshot => parseResume(JSON.stringify(s.snapshot())) as FloorSnapshot;

const vampireDef = MONSTERS.find((m) => m.id === 'vampire')!;
const savedFeatures = new Map<string, unknown>();
afterEach(() => {
  ESCAPES.enabled = true;
  for (const [id, f] of savedFeatures) (MONSTERS.find((m) => m.id === id) as { features?: unknown }).features = f;
  savedFeatures.clear();
});

/** Find a floor whose boss is the vampire. */
async function vampireFloor() {
  for (let seed = 1; seed <= 40; seed++) {
    const f = await enter(seed, 13);
    if (f.st.escape?.plan.kind === 'vampire') return f;
  }
  throw new Error('no vampire floor');
}

describe('the vampire floor', () => {
  it('has a coffin prop away from the boss room, the same every time', async () => {
    const a = await vampireFloor();
    const plan = a.st.escape!.plan;
    if (plan.kind !== 'vampire') throw new Error();
    expect(a.st.plan.props.some((p) => p.type === 'coffin' && p.pos.x === plan.coffin.x && p.pos.y === plan.coffin.y)).toBe(true);
    expect(a.st.plan.rooms.find((r) => r.id === plan.room)?.role).not.toBe('boss');
    expect(reachableWithoutKey(a.st.plan, a.st.nav, plan.coffin)).toBe(true);
    const b = await enter(a.run.runSeed, 13);
    expect(b.st.escape?.plan).toEqual(plan);
  });

  it('master switch off: no coffin, nobody may escape', async () => {
    ESCAPES.enabled = false;
    for (let seed = 1; seed <= 40; seed++) expect((await enter(seed, 13)).st.escape).toBeNull();
  });

  it('the boss fight may be left; mist reaches the coffin, regains per room, and survives a reload', async () => {
    const f = await vampireFloor();
    const { st, ctx } = f;
    const esc = st.escape!;
    if (esc.plan.kind !== 'vampire') throw new Error();
    const boss = st.monsters.find((m) => m.boss)!;
    expect(escapeSpec(st, [boss])).toEqual({ id: boss.creature.id, kind: 'vampire' });
    // It turned to mist (what the engine leaves behind): away at 1 hit point.
    boss.creature.away = true;
    boss.creature.hp = ESCAPES.vampire.startHp;
    expect(settleEscape(ctx)).toBe(true);
    expect(esc.escaped).toBe(true);
    expect(boss.roomId).toBe(esc.plan.room);
    expect(st.plan.roomIds[boss.creature.pos.y * st.plan.width + boss.creature.pos.x]).toBe(esc.plan.room);
    expect(boss.creature.away).toBeUndefined();
    expect(boss.creature.dead).toBe(false);
    expect(st.stairsOpen).toBe(false); // sealed while it lives
    // Each new room the hero enters, it regains hit points (not the same room twice).
    const before = boss.creature.hp;
    const other = st.plan.rooms.find((r) => r.id !== esc.lastRoom && r.role !== 'boss')!;
    st.player.pos = { ...other.center };
    noteRoom(ctx);
    expect(boss.creature.hp).toBeGreaterThan(before);
    const once = boss.creature.hp;
    noteRoom(ctx);
    expect(boss.creature.hp).toBe(once);
    // A reload keeps it all.
    const snap = stored(f.s);
    const g = await enter(f.run.runSeed, 13, snap);
    const b2 = g.st.monsters.find((m) => m.boss)!;
    expect(g.st.escape?.escaped).toBe(true);
    expect(b2.roomId).toBe(esc.plan.room);
    expect(b2.creature.hp).toBe(once);
    expect(b2.creature.pos).toEqual(boss.creature.pos);
    expect(b2.creature.resources['_mistyEscape']?.current).toBe(boss.creature.resources['_mistyEscape']?.current);
    // Meeting it again starts the fight at the coffin, with no second escape.
    expect(escapeSpec(g.st, [b2])).toBeUndefined();
    expect(g.st.escape?.met).toBe(true);
  });
});

describe('the key-holder caster', () => {
  /** A floor whose key-carrier is a mage-like caster: the carrier's def is given Dimension Door for the test. */
  async function keyholderFloor(kind?: 'boss' | 'vault') {
    for (let seed = 1; seed <= 60; seed++) {
      for (let depth = 3; depth <= 12; depth++) {
        const probe = await enter(seed, depth);
        const id = probe.st.lock?.carrierId;
        const m = probe.st.monsters.find((x) => x.creature.id === id);
        if (!m || m.boss || !probe.st.plan.lock || (kind && probe.st.plan.lock.kind !== kind)) continue;
        if (keyholderRoom(probe.st.plan, probe.st.nav, [m.roomId]) === undefined) continue;
        const d = MONSTERS.find((x) => x.id === m.creature.defId) as { features?: unknown };
        if (!savedFeatures.has(m.creature.defId)) savedFeatures.set(m.creature.defId, d.features);
        d.features = { ...(d.features as object), dimensionDoor: { uses: 1 } };
        return enter(seed, depth);
      }
    }
    throw new Error('no floor');
  }

  it('a carrier with the door may escape, but never in a fight with the boss', async () => {
    const f = await keyholderFloor();
    const { st } = f;
    const esc = st.escape!;
    expect(esc.plan.kind).toBe('keyholder');
    const m = st.monsters.find((x) => x.creature.id === escaperId(esc))!;
    expect(escapeSpec(st, [m])).toEqual({ id: m.creature.id, kind: 'keyholder' });
    const boss = st.monsters.find((x) => x.boss);
    if (boss) expect(escapeSpec(st, [m, boss])).toBeUndefined();
    ESCAPES.enabled = false;
    expect(escapeSpec(st, [m])).toBeUndefined();
  });

  for (const kind of ['boss', 'vault'] as const) it(`${kind} key: it lands where the hero can follow; a short rest heals it; a reload keeps it`, async () => {
    const f = await keyholderFloor(kind);
    expect(f.st.plan.lock!.kind).toBe(kind);
    const { st, ctx } = f;
    const esc = st.escape!;
    const m = st.monsters.find((x) => x.creature.id === escaperId(esc))!;
    const from = m.roomId;
    expect(escapeSpec(st, [m])).toBeDefined();
    m.creature.hp = Math.floor(m.creature.maxHp * 0.3);
    m.creature.away = true;
    expect(settleEscape(ctx)).toBe(true);
    expect(m.roomId).not.toBe(from);
    expect(m.roomId).toBe(esc.pending);
    if (st.plan.lock!.kind === 'boss') {
      // The boss-door key: it ran to its master and the door is open, so the hero can follow.
      expect(st.plan.rooms.find((r) => r.id === m.roomId)!.role).toBe('boss');
      expect(st.lock!.opened).toBe(true);
      expect(st.nav.findPath(st.plan.entrance, m.creature.pos)).not.toBeNull();
      // It stands in the boss room: a fight there takes the boss and it together.
      const inRoom = st.monsters.filter((x) => x.roomId === m.roomId && !x.creature.dead).map((x) => x.creature.id);
      expect(inRoom).toEqual(expect.arrayContaining([m.creature.id, st.monsters.find((x) => x.boss)!.creature.id]));
    } else {
      expect(m.roomId).not.toBe(st.plan.lock!.room);
      expect(st.plan.rooms.find((r) => r.id === m.roomId)!.role).not.toBe('boss');
      expect(reachableWithoutKey(st.plan, st.nav, m.creature.pos)).toBe(true);
      expect(st.lock!.opened).toBe(false);
      expect(carrierShown(st, m.creature.id)).toBe(true);
    }
    expect(st.lock!.carrierId).toBe(m.creature.id);
    // Short rest while it is away: it recovers a share of its hit points.
    const hp = m.creature.hp;
    shortRestEscape(ctx);
    expect(m.creature.hp).toBe(Math.min(m.creature.maxHp, hp + Math.round(m.creature.maxHp * ESCAPES.keyholder.shortRestShare)));
    // A reload keeps it where it is.
    const snap = stored(f.s);
    const g = await enter(f.run.runSeed, st.depth, snap);
    const m2 = g.st.monsters.find((x) => x.creature.id === m.creature.id)!;
    expect(g.st.escape?.escaped).toBe(true);
    expect(m2.roomId).toBe(m.roomId);
    expect(m2.creature.pos).toEqual(m.creature.pos);
    expect(m2.creature.hp).toBe(m.creature.hp);
    expect(g.st.lock!.opened).toBe(st.lock!.opened);
    // Met again: no more short rests for it, and no second escape (the door is spent).
    escapeSpec(g.st, [m2]);
    expect(g.st.escape?.met).toBe(true);
  });
});
