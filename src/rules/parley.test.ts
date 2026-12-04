import { afterEach, describe, expect, it } from 'vitest';
import { Rng, floorSeed, hashSeed } from '../core/rng';
import { BARKS, DEFAULT_POOLS } from '../data/companionBarks';
import { COMPANIONS } from '../data/companions';
import { MONSTERS } from '../data/monsters';
import { generateFloor } from '../gen';
import { THEMES, themeForDepth } from '../core/themes';
import { PACK } from '../puzzles/knights/pack';
import { FACTS, MAX_ISLANDERS, dress, makeKnights, solve, UNKNOWN, worlds, type KnightsData } from '../puzzles/knights';
import { explainWrong, nextHint, rowReason, look } from '../puzzles/knights/explain';
import { fits, renderTexts, statementText, type Claim, type Slot, type World } from '../puzzles/knights/logic';
import { buildEncounters } from './encounters';
import { NEVER_TALKERS, PARLEY_CONTROL, PARLEY_TALKERS, PARLEY_TUNING, botWinChance, isTalkerDef, parleyFloor, planParleyCarrier } from './parley';
import { generateName } from './bossNames';

afterEach(() => {
  PARLEY_CONTROL.mode = 'auto';
});

const planFor = (runSeed: number, depth: number) => generateFloor({ seed: floorSeed(runSeed, depth), depth, theme: themeForDepth(depth) });

describe('parley floors (placement)', () => {
  it('is decided from the seed: the same floor, the same answer; none above the cap or below the floor', () => {
    let some = 0;
    for (let seed = 1; seed <= 40; seed++) {
      for (let depth = 1; depth <= 20; depth++) {
        const a = planFor(seed, depth);
        const b = planFor(seed, depth);
        expect(a.parley, `${seed}:${depth}`).toBe(b.parley);
        if (a.parley) {
          some++;
          expect(depth).toBeGreaterThanOrEqual(PARLEY_TUNING.minFloor);
          expect(depth).toBeLessThanOrEqual(PARLEY_TUNING.maxFloor);
          expect(a.lock?.key.in).toBe('carrier');
          expect(a.lair).toBeUndefined();
        }
      }
    }
    expect(some).toBeGreaterThan(10);
  });

  it('the master switch and the control turn it off; on makes every floor with a foe-carried key one', () => {
    PARLEY_CONTROL.mode = 'off';
    for (let seed = 1; seed <= 12; seed++) expect(planFor(seed, 6).parley).toBeUndefined();
    PARLEY_CONTROL.mode = 'on';
    for (let seed = 1; seed <= 12; seed++) {
      const p = planFor(seed, 6);
      expect(!!p.parley).toBe(p.lock?.key.in === 'carrier');
    }
  });

  it('a parley floor has no bane; the same floor without parley has one (when its boss has a kit)', () => {
    let compared = 0;
    for (let seed = 1; seed <= 60 && compared < 6; seed++) {
      for (const depth of [4, 6, 8, 10]) {
        PARLEY_CONTROL.mode = 'on';
        const on = planFor(seed, depth);
        if (!on.parley) continue;
        PARLEY_CONTROL.mode = 'off';
        const off = planFor(seed, depth);
        expect((on.caches ?? []).filter((c) => c.bane)).toHaveLength(0);
        // Nothing else moved: the same caches in the same places.
        expect((on.caches ?? []).map((c) => c.pos)).toEqual((off.caches ?? []).map((c) => c.pos));
        if ((off.caches ?? []).some((c) => c.bane)) compared++;
      }
    }
    expect(compared).toBeGreaterThan(0);
  });

  it('the key-carrier of a parley floor is a talker (never a beast, ooze, construct or mindless undead), the same every time', () => {
    PARLEY_CONTROL.mode = 'on';
    let swapped = 0;
    let kept = 0;
    for (let seed = 1; seed <= 40; seed++) {
      for (let depth = 3; depth <= 18; depth++) {
        const plan = planFor(seed, depth);
        if (!plan.parley) continue;
        const build = () => buildEncounters(plan, MONSTERS, new Rng(hashSeed(floorSeed(seed, depth), 'encounters')));
        const placed = build();
        const before = JSON.stringify(placed.map((p) => p.creature.defId));
        const id = planParleyCarrier(plan, placed, MONSTERS);
        expect(id, `${seed}:${depth}`).not.toBeNull();
        const m = placed.find((p) => p.creature.id === id)!;
        const def = MONSTERS.find((d) => d.id === m.creature.defId)!;
        expect(isTalkerDef(def.id), def.id).toBe(true);
        expect(NEVER_TALKERS).not.toContain(def.type);
        expect(m.creature.resources['_boss']).toBeUndefined();
        expect(m.roomId).toBe(plan.lock!.key.in === 'carrier' ? plan.lock!.key.room : -1);
        if (JSON.stringify(placed.map((p) => p.creature.defId)) === before) kept++;
        else {
          swapped++;
          expect(m.creature.epithet).toBeTruthy();
        }
        const again = build();
        expect(planParleyCarrier(plan, again, MONSTERS)).toBe(id);
        expect(again.find((p) => p.creature.id === id)!.creature.name).toBe(m.creature.name);
      }
    }
    expect(swapped + kept).toBeGreaterThan(10);
    expect(swapped).toBeGreaterThan(0);
  });

  it('the talker list exists in the monster list and holds no beast, ooze, plant, construct or elemental', () => {
    for (const id of PARLEY_TALKERS) {
      const d = MONSTERS.find((m) => m.id === id);
      expect(d, id).toBeDefined();
      expect(NEVER_TALKERS, id).not.toContain(d!.type);
      expect(['skeleton', 'zombie', 'ogre_zombie', 'minotaur_skeleton', 'swarm_of_crawling_claws']).not.toContain(id);
    }
  });
});

describe('knights and knaves (the puzzle)', () => {
  const PACK_NAMES = ['Abel', 'Bob', 'Alice', 'Bess', 'Agnes', 'Beatrice', 'Arthur', 'Basil', 'Clara', 'Carol', 'Conrad', 'Cedric'];
  const others = Array.from({ length: MAX_ISLANDERS - 1 }, (_, i) => generateName('humanoid', new Rng(hashSeed(5, `n${i}`))));
  const dressed = PACK.map((row) => dress(row, [...others.slice(0, row.n - 1), 'Velmoth'].slice(0, row.n), row.n - 1));

  it('the trimmed pack keeps every type and a spread of ratings', () => {
    const types = new Set(PACK.map((p) => p.t));
    expect([...types].sort()).toEqual(['conditional', 'duo', 'fact', 'meta', 'partial', 'report', 'spy', 'trio']);
    for (const t of types) {
      const r = PACK.filter((p) => p.t === t).map((p) => p.r);
      expect(r.length).toBeGreaterThanOrEqual(8);
      if (t !== 'duo') expect(Math.max(...r) - Math.min(...r)).toBeGreaterThan(100);
    }
    expect(Math.min(...PACK.map((p) => p.r))).toBeLessThan(600);
    expect(Math.max(...PACK.map((p) => p.r))).toBeGreaterThan(2000);
  });

  it('no name or fact of the pack leaks into a sentence: islanders are the made-up names, the island questions are the dungeon', () => {
    for (const p of dressed) {
      const all = [...p.data.statements.map((s) => s.text), ...(p.data.facts ?? []).flatMap((f) => [f.label, f.yes, f.no, f.ask])].join(' ');
      for (const n of PACK_NAMES) expect(all, n).not.toMatch(new RegExp(`\\b${n}\\b`));
      expect(all).not.toMatch(/\b(gold|well|bridge|dragon|poisoned)\b/i);
    }
    for (const f of Object.values(FACTS)) expect(f.ask.endsWith('?')).toBe(true);
    const fact = dressed.find((p) => p.type === 'fact')!;
    expect(fact.data.facts!.every((f) => Object.values(FACTS).includes(f))).toBe(true);
  });

  it('makeKnights: the sub-boss is one of the islanders, deterministic, and the rating picks the puzzle', () => {
    for (const d of [1, 3, 5, 8, 10]) {
      const a = makeKnights(77, d, 'Velmoth', others);
      const b = makeKnights(77, d, 'Velmoth', others);
      expect(a).toEqual(b);
      expect(a.data.names[a.bossIndex]).toBe('Velmoth');
      expect(new Set(a.data.names).size).toBe(a.data.names.length);
    }
    const easy = makeKnights(3, 1, 'Velmoth', others);
    const hard = makeKnights(3, 10, 'Velmoth', others);
    expect(hard.elo).toBeGreaterThan(easy.elo);
    expect(easy.elo).toBeLessThan(900);
  });

  it('the sentences match the claim trees: every islander a claim mentions is named in it, and the truth check agrees', () => {
    const mentioned = (c: Claim): number[] => {
      switch (c[0]) {
        case 'is':
        case 'said':
          return c[0] === 'said' ? [c[1], ...mentioned(c[2])] : [c[1]];
        case 'same':
        case 'diff':
          return [c[1], c[2]];
        case 'count':
          return [];
        default:
          return [...mentioned(c[1]), ...mentioned(c[2])];
      }
    };
    for (const p of dressed) {
      const d = p.data;
      const re = renderTexts(d.names, d.statements, d);
      expect(re.map((s) => s.text)).toEqual(d.statements.map((s) => s.text));
      for (const s of d.statements) {
        if (!s.says) continue;
        for (const i of mentioned(s.says)) {
          if (i < d.names.length && i !== s.by) expect(s.text, `${p.type}: ${s.text}`).toContain(d.names[i] as string);
        }
        expect(s.text).toBe(statementText(s.says, s.by, d.names, d));
      }
      // The truth: the puzzle has an answer, and the world(s) that survive make every statement fit.
      const ans = solve(d.names.length, d.statements, d);
      expect(ans, p.type).not.toBeNull();
      const left = worlds(d.names.length, d).filter((_, i) => look(d).broken[i] === -1);
      expect(left.length).toBeGreaterThan(0);
      for (const w of left) for (const s of d.statements) if (!s.ask) expect(fits(s, w as World)).toBe(true);
      if (p.type === 'duo' || p.type === 'trio') expect(ans).not.toContain(UNKNOWN);
      // The right answer explains nothing; every wrong one gets a reason, and the hint and the table reasons are words.
      expect(explainWrong(d, ans as Slot[])).toBeNull();
      const wrong = (ans as string[]).map((a) => (a === 'knight' ? 'knave' : a === 'knave' ? 'knight' : a === 'yes' ? 'no' : a === 'no' ? 'yes' : 'knight')) as Slot[];
      const why = explainWrong(d, wrong);
      expect(why?.text.length ?? 0, p.type).toBeGreaterThan(10);
      expect(nextHint(d).text.length).toBeGreaterThan(5);
      const a = look(d);
      a.rows.forEach((_, i) => expect(rowReason(a, d, i).length).toBeGreaterThan(0));
    }
  });

  it('the data is plain: a puzzle round-trips through JSON', () => {
    const p = makeKnights(9, 6, 'Velmoth', others);
    expect(JSON.parse(JSON.stringify(p.data)) as KnightsData).toEqual(p.data);
  });
});

describe('the bot and the barks', () => {
  it('the bot wins more often at a lower puzzle rating', () => {
    expect(botWinChance(2)).toBeGreaterThan(botWinChance(6));
    expect(botWinChance(6)).toBeGreaterThan(botWinChance(10));
    expect(botWinChance(PARLEY_TUNING.botRating)).toBeCloseTo(0.5, 5);
  });

  it('every companion has its own spoken line (not a sound) for the offer, a win and a loss, 28 characters at most', () => {
    for (const c of COMPANIONS) {
      for (const k of ['parleyOffer', 'parleyWin', 'parleyLose'] as const) {
        const pool = BARKS[c.id]?.[k] ?? [];
        expect(pool.length, `${c.id} ${k}`).toBeGreaterThan(0);
        for (const l of pool) {
          expect(l.length, l).toBeLessThanOrEqual(28);
          expect(l, `${c.id} ${k}`).not.toMatch(/^(!|\*[^*]+\*)$/);
        }
      }
    }
    for (const k of ['parleyOffer', 'parleyWin', 'parleyLose'] as const) expect(DEFAULT_POOLS.speech[k]?.length).toBeGreaterThan(0);
  });
});
