/** Music settings (localStorage JSON), playlist resolution and the custom-MIDI store. Small and always bundled. */
import type { KeyValueStorage } from '../helpers';
import { MIX } from '../mix';
import { ASSIGNMENT, PIECES, SLOTS, type Slot } from './pieces';
import type { QualityTier } from './types';

export const MUSIC_PREFS_KEY = 'tf-music-prefs';
export const MAX_CUSTOM_BYTES = 512 * 1024;
export const MAX_CUSTOM_PIECES = 12;

export interface MusicSettings {
  /** null = the tier's default (on for medium/high, off for low). */
  enabled: boolean | null;
  volume: number;
  sfxVolume: number;
  humanize: boolean;
  /** Toast with the title when a piece starts. */
  showTrackNames: boolean;
  pianoSet: 'piano' | 'pianoFluid';
  /** Per slot: 'auto' (its default list plus shuffled customs), 'shuffle' (everything), or one piece id. */
  assign: Partial<Record<Slot, string>>;
  /** Custom piece ids that join the shuffle. */
  shuffleCustom: string[];
}

export const DEFAULT_SETTINGS: MusicSettings = { enabled: null, volume: MIX.musicVolume, sfxVolume: MIX.sfxVolume, humanize: true, showTrackNames: true, pianoSet: 'piano', assign: {}, shuffleCustom: [] };

export const musicEnabled = (s: MusicSettings, tier: QualityTier): boolean => s.enabled ?? tier !== 'low';

const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);

export function loadSettings(storage: KeyValueStorage | undefined): MusicSettings {
  const s: MusicSettings = { ...DEFAULT_SETTINGS, assign: {}, shuffleCustom: [] };
  if (!storage) return s;
  try {
    const raw = storage.get(MUSIC_PREFS_KEY);
    if (!raw) return s;
    const j = JSON.parse(raw) as Partial<MusicSettings>;
    if (typeof j.enabled === 'boolean') s.enabled = j.enabled;
    s.volume = num(j.volume, s.volume);
    s.sfxVolume = num(j.sfxVolume, s.sfxVolume);
    if (typeof j.humanize === 'boolean') s.humanize = j.humanize;
    if (typeof j.showTrackNames === 'boolean') s.showTrackNames = j.showTrackNames;
    if (j.pianoSet === 'pianoFluid') s.pianoSet = 'pianoFluid';
    if (j.assign && typeof j.assign === 'object') {
      for (const slot of SLOTS) {
        const v = (j.assign as Record<string, unknown>)[slot];
        if (typeof v === 'string' && v.length < 80) s.assign[slot] = v;
      }
    }
    if (Array.isArray(j.shuffleCustom)) s.shuffleCustom = j.shuffleCustom.filter((x): x is string => typeof x === 'string').slice(0, MAX_CUSTOM_PIECES);
  } catch {
    /* corrupt or unavailable: defaults */
  }
  return s;
}

export function saveSettings(storage: KeyValueStorage | undefined, s: MusicSettings): void {
  try {
    storage?.set(MUSIC_PREFS_KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

export interface CustomMeta {
  /** 'custom:<n>' */
  id: string;
  name: string;
  bytes: number;
}

/** Candidates for a slot given the user's choices. Unknown ids (a deleted custom file) are dropped. */
export function resolvePlaylist(slot: Slot, s: MusicSettings, customs: readonly CustomMeta[], builtin: readonly string[] = PIECES.map((p) => p.id)): string[] {
  const known = new Set<string>([...builtin, ...customs.map((c) => c.id)]);
  const choice = s.assign[slot] ?? 'auto';
  const shuffled = s.shuffleCustom.filter((id) => customs.some((c) => c.id === id));
  if (choice === 'shuffle') return [...builtin, ...customs.map((c) => c.id)];
  if (choice !== 'auto' && known.has(choice)) return [choice];
  const base = ASSIGNMENT[slot].filter((id) => known.has(id));
  return slot === 'boss' || slot === 'finale' ? base : [...base, ...shuffled];
}

// ----------------------------------------------------------------- custom MIDI store

export interface CustomStore {
  list(): Promise<CustomMeta[]>;
  get(id: string): Promise<ArrayBuffer | null>;
  put(meta: CustomMeta, bytes: ArrayBuffer): Promise<void>;
  remove(id: string): Promise<void>;
}

export function memoryStore(): CustomStore {
  const m = new Map<string, { meta: CustomMeta; bytes: ArrayBuffer }>();
  return {
    list: async () => [...m.values()].map((x) => x.meta),
    get: async (id) => m.get(id)?.bytes ?? null,
    put: async (meta, bytes) => void m.set(meta.id, { meta, bytes }),
    remove: async (id) => void m.delete(id),
  };
}

/** IndexedDB-backed store (this browser only, never uploaded). Every call resolves or rejects; none throws synchronously. */
export function idbStore(factory: IDBFactory | undefined = typeof indexedDB === 'undefined' ? undefined : indexedDB): CustomStore {
  const open = (): Promise<IDBDatabase> =>
    new Promise((resolve, reject) => {
      if (!factory) return reject(new Error('IndexedDB unavailable'));
      try {
        const req = factory.open('tf-music', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('midi', { keyPath: 'id' });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('IndexedDB error'));
      } catch (e) {
        reject(e);
      }
    });
  const run = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction('midi', mode);
        const r = fn(tx.objectStore('midi'));
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error ?? new Error('IndexedDB error'));
      });
    } finally {
      db.close();
    }
  };
  return {
    async list() {
      const all = await run<{ id: string; name: string; bytes: number }[]>('readonly', (s) => s.getAll() as IDBRequest<{ id: string; name: string; bytes: number }[]>);
      return all.map(({ id, name, bytes }) => ({ id, name, bytes }));
    },
    async get(id) {
      const r = await run<{ data?: ArrayBuffer } | undefined>('readonly', (s) => s.get(id) as IDBRequest<{ data?: ArrayBuffer } | undefined>);
      return r?.data ?? null;
    },
    async put(meta, bytes) {
      await run('readwrite', (s) => s.put({ ...meta, data: bytes }));
    },
    async remove(id) {
      await run('readwrite', (s) => s.delete(id));
    },
  };
}

export interface ImportResult {
  ok: boolean;
  message: string;
  meta?: CustomMeta;
}

/** Validates (size, header, parseable) and stores a user's file. `parse` throws on garbage. */
export async function importCustom(
  store: CustomStore,
  name: string,
  bytes: ArrayBuffer,
  parse: (b: ArrayBuffer) => { notes: { length: number }; duration: number } | Promise<{ notes: { length: number }; duration: number }>,
  existing: readonly CustomMeta[],
  now: () => number = Date.now,
): Promise<ImportResult> {
  if (bytes.byteLength > MAX_CUSTOM_BYTES) return { ok: false, message: `That file is over ${MAX_CUSTOM_BYTES / 1024} KB.` };
  if (existing.length >= MAX_CUSTOM_PIECES) return { ok: false, message: `You can keep up to ${MAX_CUSTOM_PIECES} files. Remove one first.` };
  const head = new Uint8Array(bytes.slice(0, 4));
  if (String.fromCharCode(...head) !== 'MThd') return { ok: false, message: 'That does not look like a MIDI file.' };
  try {
    const s = await parse(bytes);
    if (s.notes.length === 0) return { ok: false, message: 'That MIDI file has no notes.' };
    if (s.duration > 20 * 60) return { ok: false, message: 'That piece is longer than 20 minutes.' };
  } catch {
    return { ok: false, message: 'Could not read that MIDI file.' };
  }
  let n = now();
  while (existing.some((e) => e.id === `custom:${n}`)) n++;
  const meta: CustomMeta = { id: `custom:${n}`, name: name.replace(/\.midi?$/i, '').slice(0, 60) || 'Custom piece', bytes: bytes.byteLength };
  try {
    await store.put(meta, bytes);
  } catch {
    return { ok: false, message: 'This browser would not store the file (private window or storage blocked).' };
  }
  return { ok: true, message: `Added ${meta.name}.`, meta };
}
