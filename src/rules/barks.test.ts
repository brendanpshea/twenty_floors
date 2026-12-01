import { describe, expect, it } from 'vitest';
import { BARKS, BARK_KINDS, SPECIES_BARKS, poolFor, DEFAULT_POOLS, TEACH_ORDER, type BarkKind, type BarkLine } from '../data/companionBarks';
import { COMPANIONS } from '../data/companions';
import { BARK_RULES, newBarkMemory, tryBark, type BarkMemory, type BarkRequest } from './barks';

const sphinx = { id: 'sphinx_of_wonder', voice: 'speech' as const };
/** Kinds every companion has a plain pool for (the species remark has its own table). */
const KINDS = (Object.keys(BARK_KINDS) as BarkKind[]).filter((k) => k !== 'meetSpecies');

function req(over: Partial<BarkRequest> & { mem: BarkMemory }): BarkRequest {
  return { kind: 'spotTrap', companion: sphinx, mode: 'on', now: 100_000, inCombat: false, taught: [], roll: 0, ...over };
}

describe('bark data', () => {
  const lines = (pool: BarkLine[] | undefined): { say: string }[] => (pool ?? []).map((l) => ({ say: l }));

  it('every companion has a pool for every kind, with a voice', () => {
    for (const c of COMPANIONS) {
      expect(['speech', 'beast']).toContain(c.voice);
      for (const k of KINDS) expect(BARKS[c.id]?.[k]?.length, `${c.id} ${k}`).toBeGreaterThan(0);
    }
    for (const v of ['speech', 'beast'] as const) for (const k of KINDS) expect(DEFAULT_POOLS[v][k]?.length, `${v} ${k}`).toBeGreaterThan(0);
  });

  it('species remarks: every companion has 1-2 short lines for each fur-folk species', () => {
    for (const c of COMPANIONS) {
      for (const sp of ['hopling', 'whiskerfolk']) {
        const pool = SPECIES_BARKS[c.id]?.[sp] ?? [];
        expect(pool.length, `${c.id} ${sp}`).toBeGreaterThanOrEqual(1);
        for (const l of pool) expect(l.length, l).toBeLessThanOrEqual(28);
      }
    }
    expect(poolFor('sphinx_of_wonder', 'speech', 'meetSpecies', 'human')).toEqual([]);
  });

  it('bubble lines are 1 to 6 words', () => {
    const pools = [...Object.values(BARKS), DEFAULT_POOLS.speech, DEFAULT_POOLS.beast];
    for (const p of pools) for (const k of KINDS) for (const l of lines(p[k])) expect(l.say.split(/\s+/).length, l.say).toBeLessThanOrEqual(6);
  });

  it('beasts never talk: only a "!" and sound words in *stars*', () => {
    for (const c of COMPANIONS.filter((x) => x.voice === 'beast')) {
      for (const k of KINDS) for (const l of lines(BARKS[c.id]?.[k])) expect(l.say, `${c.id} ${k}`).toMatch(/^(!|\*[a-z]+[!?]?\*|! \*[a-z]+\*)$/);
    }
    for (const k of KINDS) for (const l of lines(DEFAULT_POOLS.beast[k])) expect(l.say, `default ${k}`).toMatch(/^(!|\*[a-z]+[!?]?\*|! \*[a-z]+\*)$/);
  });

  it('who is a beast: the Sphinx speaks, the Blink Dog and the Pseudodragon do not', () => {
    const voice = Object.fromEntries(COMPANIONS.map((c) => [c.id, c.voice]));
    expect(voice).toEqual({ sphinx_of_wonder: 'speech', pseudodragon: 'beast', blink_dog: 'beast' });
  });

  it('lessons come in the order stance, ability, dispersal, rest', () => {
    expect(TEACH_ORDER).toEqual(['teachStance', 'teachAbility', 'teachDisperse', 'teachRest']);
  });
});

describe('bubble text', () => {
  it('a bark carries only the bubble text (no log line), and fits a bubble: at most 2 lines of 28 characters', () => {
    const mem = newBarkMemory(0);
    const b = tryBark(req({ mem }));
    expect(b).not.toBeNull();
    expect(Object.keys(b!).sort()).toEqual(['kind', 'say']);
    const pools = [...Object.values(BARKS), DEFAULT_POOLS.speech, DEFAULT_POOLS.beast];
    for (const p of pools) for (const k of KINDS) for (const l of p[k] ?? []) expect(l.length, l).toBeLessThanOrEqual(56);
  });
});

describe('cooldowns', () => {
  it('a second bark inside the cooldown is refused; after it, allowed', () => {
    const mem = newBarkMemory(0);
    expect(tryBark(req({ mem, kind: 'hurt50' }))).not.toBeNull();
    expect(tryBark(req({ mem, kind: 'hurt50', now: 100_000 + BARK_RULES.cooldownMs - 1 }))).toBeNull();
    expect(tryBark(req({ mem, kind: 'hurt50', now: 100_000 + BARK_RULES.cooldownMs }))).not.toBeNull();
  });

  it('major kinds use the short cooldown, and "fewer" doubles the long one', () => {
    const mem = newBarkMemory(0);
    expect(tryBark(req({ mem, kind: 'hurt50' }))).not.toBeNull();
    expect(tryBark(req({ mem, kind: 'spotTrap', now: 100_000 + BARK_RULES.majorCooldownMs }))).not.toBeNull();
    const m2 = newBarkMemory(0);
    expect(tryBark(req({ mem: m2, mode: 'fewer', kind: 'hurt50' }))).toBeNull();
    expect(tryBark(req({ mem: m2, mode: 'fewer', kind: 'hurt25' }))).not.toBeNull();
    expect(tryBark(req({ mem: m2, mode: 'fewer', kind: 'hurt25', now: 100_000 + BARK_RULES.majorCooldownMs - 1 }))).toBeNull();
  });

  it('one non-major bark per event key in a row', () => {
    const mem = newBarkMemory(0);
    expect(tryBark(req({ mem, kind: 'hurt50', key: 'room:1' }))).not.toBeNull();
    expect(tryBark(req({ mem, kind: 'heroLow', key: 'room:1', now: 200_000 }))).toBeNull();
    expect(tryBark(req({ mem, kind: 'heroLow', key: 'room:2', now: 200_000 }))).not.toBeNull();
  });
});

describe('no repeat', () => {
  it('does not use the same line again within the last few barks (while the pool has others)', () => {
    const mem = newBarkMemory(0);
    const said: string[] = [];
    for (let i = 0; i < 6; i++) said.push(tryBark(req({ mem, kind: 'spotTrap', now: 100_000 + i * 60_000, roll: 0 }))?.say ?? '');
    expect(said[0]).not.toBe(said[1]);
    expect(said[1]).not.toBe(said[2]);
    expect(said.every((s) => s !== '')).toBe(true);
  });

  it('a one-line pool may repeat (it has nothing else to say)', () => {
    const mem = newBarkMemory(0);
    const c = { id: 'nobody', voice: 'beast' as const };
    const a = tryBark(req({ mem, kind: 'spotTrap', companion: c }));
    const b = tryBark(req({ mem, kind: 'spotTrap', companion: c, now: 300_000 }));
    expect(a?.say).toBe(b?.say);
  });
});

describe('chatter setting', () => {
  it('off says nothing; fewer keeps only spotting, a quarter hurt, a faint and a return', () => {
    const off = newBarkMemory(0);
    for (const k of KINDS) expect(tryBark(req({ mem: off, kind: k, mode: 'off', now: 1e9 })), k).toBeNull();
    for (const k of KINDS) {
      const m = newBarkMemory(0);
      const got = tryBark(req({ mem: m, kind: k, mode: 'fewer', now: 1e9 }));
      expect(got !== null, k).toBe(BARK_KINDS[k].tier === 'core');
    }
  });
});

describe('lessons', () => {
  it('only at calm moments, not before the first delay, one at a time with a gap, never twice', () => {
    const mem = newBarkMemory(0);
    const taught: string[] = [];
    const ask = (kind: BarkKind, now: number, inCombat = false) => tryBark(req({ mem, kind, now, inCombat, taught }));
    expect(ask('teachStance', BARK_RULES.firstTeachMs - 1)).toBeNull();
    expect(ask('teachStance', BARK_RULES.firstTeachMs + 1, true)).toBeNull();
    const first = ask('teachStance', BARK_RULES.firstTeachMs + 1);
    expect(first?.teach).toBe('teachStance');
    taught.push('teachStance');
    expect(ask('teachAbility', BARK_RULES.firstTeachMs + 1 + BARK_RULES.cooldownMs)).toBeNull();
    expect(ask('teachAbility', BARK_RULES.firstTeachMs + 1 + BARK_RULES.teachGapMs)?.teach).toBe('teachAbility');
    expect(ask('teachStance', 1e9)).toBeNull();
  });
});

describe('picker card text', () => {
  it('each card has a 2 to 4 word signature and one short sentence', () => {
    for (const c of COMPANIONS) {
      expect(c.card.signature.split(/\s+/).length, c.id).toBeGreaterThanOrEqual(2);
      expect(c.card.signature.split(/\s+/).length, c.id).toBeLessThanOrEqual(4);
      expect(c.card.blurb.match(/[.!?]/g)?.length, c.id).toBe(1);
      expect(c.card.blurb.split(/\s+/).length, c.id).toBeLessThanOrEqual(8);
    }
  });
});
