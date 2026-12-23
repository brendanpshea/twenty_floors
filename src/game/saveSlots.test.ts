import { afterEach, describe, expect, it, vi } from 'vitest';
import { LEGACY_SAVE_KEY, slotKey } from './deps';
import type { RunState } from './deps';
import { Game } from './game';
import { quickCharacter } from './quickBuild';
import { deleteSave, describeSlots, loadSave, migrateLegacySave, parseSave, writeSave } from './save';
import { MemoryStorage, makeHarness, until } from './testing/fakes';

function run(slot: 1 | 2 | 3, name: string, depth = 3, level = 4): RunState {
  const pc = quickCharacter(level);
  pc.build.name = name;
  return { slot, runSeed: 7, depth, pc, shortRestsLeft: 1 };
}

const hero = (raw: string | null): string | undefined => parseSave(raw)?.character.build.name;

afterEach(() => vi.restoreAllMocks());

describe('save slots: storage', () => {
  it('slot keys', () => {
    expect(slotKey(1)).toBe('twenty-floors.save.1');
    expect(slotKey(3)).toBe('twenty-floors.save.3');
  });

  it('a write goes only to the run slot, and carries savedAt', () => {
    const s = new MemoryStorage();
    writeSave(s, run(2, 'Brenna'));
    expect([...s.data.keys()]).toEqual([slotKey(2)]);
    const save = parseSave(s.get(slotKey(2)));
    expect(save?.savedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
  });

  it('two slots do not interfere', () => {
    const s = new MemoryStorage();
    writeSave(s, run(1, 'Aldric'));
    writeSave(s, run(2, 'Brenna'));
    writeSave(s, run(1, 'Aldric', 5));
    expect(loadSave(s, 1)?.depth).toBe(5);
    expect(loadSave(s, 2)?.depth).toBe(3);
    deleteSave(s, 1);
    expect(s.get(slotKey(1))).toBeNull();
    expect(hero(s.get(slotKey(2)))).toBe('Brenna');
    expect(s.get(slotKey(3))).toBeNull();
  });

  it('an old save without savedAt still loads', () => {
    const s = new MemoryStorage();
    writeSave(s, run(1, 'Old'));
    const raw = JSON.parse(s.get(slotKey(1)) as string) as Record<string, unknown>;
    delete raw['savedAt'];
    s.set(slotKey(1), JSON.stringify(raw));
    expect(loadSave(s, 1)?.savedAt).toBeUndefined();
    expect(describeSlots(s)[0]?.state).toBe('filled');
  });

  it('describes empty, filled and damaged slots without deleting anything', () => {
    const s = new MemoryStorage();
    writeSave(s, run(1, 'Brenna', 8, 7));
    s.set(slotKey(3), '{broken');
    const v = describeSlots(s);
    expect(v[0]).toMatchObject({ slot: 1, state: 'filled', hero: 'Brenna', level: 7, depth: 8 });
    expect(v[0]?.theme).toBeTruthy();
    expect(v[0]?.savedAt).toBeTruthy();
    expect(v[1]).toEqual({ slot: 2, state: 'empty' });
    expect(v[2]).toEqual({ slot: 3, state: 'damaged' });
    expect(s.get(slotKey(3))).toBe('{broken');
  });
});

describe('legacy save migration', () => {
  function legacy(s: MemoryStorage, name = 'Legacy'): string {
    writeSave(s, run(1, name));
    const raw = s.get(slotKey(1)) as string;
    s.remove(slotKey(1));
    s.set(LEGACY_SAVE_KEY, raw);
    return raw;
  }

  it('does nothing without a legacy save', () => {
    const s = new MemoryStorage();
    migrateLegacySave(s);
    expect(s.data.size).toBe(0);
  });

  it('copies into empty slot 1, then removes the legacy key', () => {
    const s = new MemoryStorage();
    const raw = legacy(s);
    migrateLegacySave(s);
    expect(s.get(slotKey(1))).toBe(raw);
    expect(s.get(LEGACY_SAVE_KEY)).toBeNull();
  });

  it('is idempotent', () => {
    const s = new MemoryStorage();
    legacy(s);
    migrateLegacySave(s);
    const before = [...s.data.entries()];
    migrateLegacySave(s);
    expect([...s.data.entries()]).toEqual(before);
  });

  it('uses the first empty slot when slot 1 is taken (a damaged slot counts as taken)', () => {
    const s = new MemoryStorage();
    const raw = legacy(s);
    s.set(slotKey(1), '{broken');
    migrateLegacySave(s);
    expect(s.get(slotKey(1))).toBe('{broken');
    expect(s.get(slotKey(2))).toBe(raw);
    expect(s.get(LEGACY_SAVE_KEY)).toBeNull();
    const t = new MemoryStorage();
    const raw2 = legacy(t);
    writeSave(t, run(1, 'A'));
    writeSave(t, run(2, 'B'));
    migrateLegacySave(t);
    expect(t.get(slotKey(3))).toBe(raw2);
  });

  it('with no empty slot leaves the legacy key and warns', () => {
    const s = new MemoryStorage();
    const raw = legacy(s);
    for (const n of [1, 2, 3] as const) writeSave(s, run(n, `H${n}`));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    migrateLegacySave(s);
    expect(s.get(LEGACY_SAVE_KEY)).toBe(raw);
    expect(hero(s.get(slotKey(1)))).toBe('H1');
    expect(warn).toHaveBeenCalled();
  });

  it('keeps the legacy key when the copy does not read back', () => {
    const s = new MemoryStorage();
    const raw = legacy(s);
    s.set = () => undefined; // writes silently lost
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    migrateLegacySave(s);
    expect(s.get(LEGACY_SAVE_KEY)).toBe(raw);
    expect(warn).toHaveBeenCalled();
  });

  it('leaves an unreadable legacy value alone', () => {
    const s = new MemoryStorage();
    s.set(LEGACY_SAVE_KEY, '{broken');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    migrateLegacySave(s);
    expect(s.get(LEGACY_SAVE_KEY)).toBe('{broken');
    expect(s.get(slotKey(1))).toBeNull();
  });

  it('boot migrates', async () => {
    const h = makeHarness({}, {});
    const raw = legacy(h.storage);
    h.ui.onIdle = () => undefined;
    const game = new Game(h.deps);
    void game.boot();
    expect(await until(() => h.ui.titles === 1)).toBe(true);
    expect(h.storage.get(slotKey(1))).toBe(raw);
    expect(h.storage.get(LEGACY_SAVE_KEY)).toBeNull();
    game.stop();
  });
});

describe('title flow', () => {
  it('continue plays the picked slot and saves only there', async () => {
    const h = makeHarness({}, { title: [{ action: 'continue', slot: 2 }] });
    writeSave(h.storage, run(1, 'Aldric'));
    writeSave(h.storage, run(2, 'Brenna'));
    const one = h.storage.get(slotKey(1));
    const game = new Game(h.deps);
    void game.boot();
    expect(await until(() => game.session?.entered === true)).toBe(true);
    expect(hero(h.storage.get(slotKey(2)))).toBe('Brenna');
    expect(h.storage.get(slotKey(1))).toBe(one);
    expect(h.storage.get(slotKey(3))).toBeNull();
    game.stop();
  });

  it('new game in an empty slot writes only that slot, no question', async () => {
    const h = makeHarness({ seed: 5 }, { title: [{ action: 'new', slot: 3 }] });
    const game = new Game(h.deps);
    void game.boot();
    expect(await until(() => game.session?.entered === true)).toBe(true);
    expect(h.ui.confirms).toHaveLength(0);
    expect(h.storage.get(slotKey(3))).not.toBeNull();
    expect(h.storage.get(slotKey(1))).toBeNull();
    expect(h.storage.get(slotKey(2))).toBeNull();
    game.stop();
  });

  it('overwrite asks first; cancelling keeps the old save and shows the title again', async () => {
    const h = makeHarness({ seed: 5 }, { title: [{ action: 'new', slot: 2 }, { action: 'new', slot: 3 }], confirm: [{ ok: false, remember: false }] });
    writeSave(h.storage, run(2, 'Brenna', 8, 7));
    const before = h.storage.get(slotKey(2));
    const game = new Game(h.deps);
    void game.boot();
    expect(await until(() => game.session?.entered === true)).toBe(true);
    const q = h.ui.confirms[0] as { title: string; lines: string[]; confirmLabel: string; danger?: boolean; defaultCancel?: boolean };
    expect(q.title).toBe('Start a new game in slot 2?');
    expect(q.lines).toEqual(['Brenna, level 7, floor 8 will be lost.']);
    expect(q.confirmLabel).toBe('Overwrite');
    expect(q.danger).toBe(true);
    expect(q.defaultCancel).toBe(true);
    expect(h.storage.get(slotKey(2))).toBe(before);
    expect(h.storage.get(slotKey(3))).not.toBeNull(); // the next pick went to slot 3
    game.stop();
  });

  it('overwrite: backing out of creation keeps the old save', async () => {
    const h = makeHarness({ seed: 5 }, { title: [{ action: 'new', slot: 2 }], creation: ['back'] });
    writeSave(h.storage, run(2, 'Brenna', 8, 7));
    const before = h.storage.get(slotKey(2));
    const game = new Game(h.deps);
    void game.boot();
    expect(await until(() => h.ui.titles === 2)).toBe(true); // confirmed, backed out, title again
    expect(h.ui.confirms).toHaveLength(1);
    expect(h.ui.creations).toBe(1);
    expect(h.storage.get(slotKey(2))).toBe(before);
    expect(game.session).toBeNull();
    game.stop();
  });

  it('overwrite: the old save is replaced once the new hero enters the dungeon', async () => {
    const h = makeHarness({ seed: 5 }, { title: [{ action: 'new', slot: 2 }] });
    writeSave(h.storage, run(2, 'Brenna', 8, 7));
    const game = new Game(h.deps);
    void game.boot();
    expect(await until(() => game.session?.entered === true)).toBe(true);
    expect(loadSave(h.storage, 2)?.depth).toBe(1);
    game.stop();
  });

  it('delete asks first; cancel keeps the save, confirm removes only that slot', async () => {
    const h = makeHarness({}, {
      title: [{ action: 'delete', slot: 1 }, { action: 'delete', slot: 1 }],
      confirm: [{ ok: false, remember: false }, { ok: true, remember: false }],
    });
    writeSave(h.storage, run(1, 'Aldric', 8, 7));
    writeSave(h.storage, run(2, 'Brenna'));
    const game = new Game(h.deps);
    void game.boot();
    expect(await until(() => h.ui.titles === 2)).toBe(true);
    expect(h.ui.confirms).toHaveLength(2);
    const q = h.ui.confirms[0] as { title: string; lines: string[]; confirmLabel: string; danger?: boolean; defaultCancel?: boolean };
    expect(q.title).toBe('Delete Aldric (level 7, floor 8)?');
    expect(q.lines).toEqual(["This can't be undone."]);
    expect(q.confirmLabel).toBe('Delete');
    expect(q.danger && q.defaultCancel).toBe(true);
    expect(h.storage.get(slotKey(1))).toBeNull();
    expect(hero(h.storage.get(slotKey(2)))).toBe('Brenna');
    game.stop();
  });

  it('a damaged slot is shown, kept, and deletable', async () => {
    const h = makeHarness({}, { title: [{ action: 'delete', slot: 2 }] });
    h.storage.set(slotKey(2), '{broken');
    const game = new Game(h.deps);
    void game.boot();
    expect(await until(() => h.ui.titles === 2)).toBe(true);
    expect(h.ui.titleSlots[0]?.[1]?.state).toBe('damaged');
    expect(h.ui.confirms).toHaveLength(1);
    expect(h.storage.get(slotKey(2))).toBeNull();
    expect(h.ui.titleSlots[1]?.[1]?.state).toBe('empty');
    game.stop();
  });

  it('a damaged slot is not deleted unless confirmed', async () => {
    const h = makeHarness({}, { title: [{ action: 'delete', slot: 2 }], confirm: [{ ok: false, remember: false }] });
    h.storage.set(slotKey(2), '{broken');
    const game = new Game(h.deps);
    void game.boot();
    expect(await until(() => h.ui.titles === 1 && h.ui.confirms.length === 1)).toBe(true);
    expect(h.storage.get(slotKey(2))).toBe('{broken');
    game.stop();
  });

  it('dev start uses slot 1, or ?slot=', async () => {
    const h = makeHarness({ depth: 2, seed: 3, slot: 3 }, {});
    const game = new Game(h.deps);
    void game.boot();
    expect(await until(() => game.session?.entered === true)).toBe(true);
    expect([...h.storage.data.keys()].filter((k) => k.includes('.save'))).toEqual([slotKey(3)]);
    game.stop();
    const h2 = makeHarness({ depth: 2, seed: 3 }, {});
    const g2 = new Game(h2.deps);
    void g2.boot();
    expect(await until(() => g2.session?.entered === true)).toBe(true);
    expect([...h2.storage.data.keys()].filter((k) => k.includes('.save'))).toEqual([slotKey(1)]);
    g2.stop();
  });
});

describe('the helmet choice', () => {
  it('is kept by a save and a reload', () => {
    const storage = new MemoryStorage();
    const r = run(1, 'Bare');
    r.pc = { ...r.pc, build: { ...r.pc.build, hideHelm: true } };
    writeSave(storage, r);
    expect(loadSave(storage, 1)?.character.build.hideHelm).toBe(true);
  });
});
