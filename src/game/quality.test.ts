import { describe, expect, it } from 'vitest';
import type { QualityLevel } from '../core/types';
import type { StorageLike } from './deps';
import { QUALITY_KEY } from './deps';
import { AUTO_QUALITY_KEY, QualityController, QualityProbe, pickQuality } from './quality';
import type { DeviceHints, QualityTarget } from './quality';

function memStorage(init: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(init));
  return { data, get: (k) => data.get(k) ?? null, set: (k, v) => void data.set(k, v), remove: (k) => void data.delete(k) };
}

describe('pickQuality', () => {
  const table: [string, DeviceHints, QualityLevel, boolean][] = [
    ['nothing known', {}, 'medium', true],
    ['2 GB', { deviceMemory: 2 }, 'low', false],
    ['0.5 GB', { deviceMemory: 0.5 }, 'low', false],
    ['4 GB', { deviceMemory: 4 }, 'medium', false],
    ['8 GB', { deviceMemory: 8 }, 'high', false],
    ['8 GB, 4 cores: the weaker signal wins', { deviceMemory: 8, hardwareConcurrency: 4 }, 'medium', false],
    ['cores only: 2', { hardwareConcurrency: 2 }, 'low', false],
    ['cores only: 12', { hardwareConcurrency: 12 }, 'high', false],
    ['cores only: 6 says nothing', { hardwareConcurrency: 6 }, 'medium', true],
    ['software renderer beats a big machine', { deviceMemory: 8, hardwareConcurrency: 16, gpu: 'Google SwiftShader' }, 'low', false],
    ['llvmpipe', { gpu: 'llvmpipe (LLVM 15.0.7, 256 bits)' }, 'low', false],
    ['real GPU', { gpu: 'ANGLE (NVIDIA GeForce RTX 4070)', deviceMemory: 8 }, 'high', false],
    ['tablet capped at medium', { deviceMemory: 8, hardwareConcurrency: 8, coarsePointer: true, screenShort: 820 }, 'medium', false],
    ['tablet, weak memory stays low', { deviceMemory: 2, coarsePointer: true, screenShort: 800 }, 'low', false],
    ['tablet with no hints', { coarsePointer: true, screenShort: 834 }, 'medium', false],
    ['touch desktop (large screen) is not capped', { deviceMemory: 8, coarsePointer: true, screenShort: 1440 }, 'high', false],
    ['small window with a mouse is not mobile', { deviceMemory: 8, coarsePointer: false, screenShort: 700 }, 'high', false],
  ];
  it.each(table)('%s', (_name, hints, level, tentative) => {
    expect(pickQuality(hints)).toEqual({ level, tentative });
  });
});

/** Frames of `ms` each, as many as `seconds` of play. */
function feed(probe: QualityProbe, ms: number, seconds: number, busy = false) {
  let verdict = null as ReturnType<QualityProbe['sample']>;
  for (let t = 0; t < seconds * 1000 && !verdict; t += ms) verdict = probe.sample(ms, busy);
  return verdict;
}

describe('QualityProbe', () => {
  it('says down for a slow device, up for a fast one, ok in between', () => {
    expect(feed(new QualityProbe(), 50, 10)).toBe('down');
    expect(feed(new QualityProbe(), 16.7, 10)).toBe('up');
    expect(feed(new QualityProbe(), 33, 10)).toBe('ok');
  });
  it('ignores the first frames', () => {
    const p = new QualityProbe();
    for (let i = 0; i < 45; i++) expect(p.sample(400, false)).toBeNull();
    expect(feed(p, 16.7, 10)).toBe('up');
  });
  it('restarts its window while busy and on stalls', () => {
    const p = new QualityProbe();
    expect(feed(p, 100, 20, true)).toBeNull();
    p.sample(5000, false);
    expect(feed(p, 100, 10)).toBe('down');
  });
  it('answers once', () => {
    const p = new QualityProbe();
    feed(p, 50, 10);
    expect(p.done).toBe(true);
    expect(feed(p, 50, 10)).toBeNull();
  });
});

function rig(opts: { hints?: DeviceHints; url?: QualityLevel; store?: Record<string, string> } = {}) {
  const storage = memStorage(opts.store);
  const applied: QualityLevel[] = [];
  let frameCb: ((dt: number) => void) | null = null;
  const target: QualityTarget = { setQuality: (l) => applied.push(l), onFrame: (cb) => void (frameCb = cb) };
  const qc = new QualityController({ storage, ...(opts.hints ? { hints: opts.hints } : {}), ...(opts.url ? { url: opts.url } : {}) });
  qc.attach(target);
  const play = (ms: number, seconds: number) => {
    for (let t = 0; t < seconds * 1000; t += ms) frameCb?.(ms);
  };
  return { qc, storage, applied, play };
}

describe('QualityController', () => {
  it('steps down once and remembers it', () => {
    const r = rig({ hints: { deviceMemory: 8 } });
    expect(r.qc.level).toBe('high');
    r.qc.startProbe();
    r.play(60, 30);
    expect(r.qc.level).toBe('medium');
    expect(r.applied).toEqual(['high', 'medium']);
    expect(JSON.parse(r.storage.data.get(AUTO_QUALITY_KEY)!)).toEqual({ level: 'medium', tentative: false });
    // Still slow, but the probe is finished: no second step.
    r.play(60, 30);
    expect(r.qc.level).toBe('medium');
  });
  it('steps up once from a tentative medium, never back down', () => {
    const r = rig();
    expect(r.qc.level).toBe('medium');
    r.qc.startProbe();
    r.play(16.7, 10);
    expect(r.qc.level).toBe('high');
    r.play(80, 30);
    expect(r.qc.level).toBe('high');
    expect(r.applied).toEqual(['medium', 'high']);
  });
  it('does not step up when the hints were real', () => {
    const r = rig({ hints: { deviceMemory: 4 } });
    r.qc.startProbe();
    r.play(16.7, 10);
    expect(r.qc.level).toBe('medium');
  });
  it('does not step up on a tablet', () => {
    const r = rig({ hints: { coarsePointer: true, screenShort: 800 } });
    r.qc.startProbe();
    r.play(16.7, 10);
    expect(r.qc.level).toBe('medium');
  });
  it('never steps below low', () => {
    const r = rig({ hints: { deviceMemory: 1 } });
    r.qc.startProbe();
    r.play(100, 30);
    expect(r.qc.level).toBe('low');
    expect(r.storage.data.has(AUTO_QUALITY_KEY)).toBe(false);
  });
  it('a manual choice always wins, saved or from the url', () => {
    const saved = rig({ store: { [QUALITY_KEY]: 'high' } });
    expect(saved.qc.mode).toBe('manual');
    saved.qc.startProbe();
    saved.play(100, 30);
    expect(saved.qc.level).toBe('high');
    const url = rig({ url: 'low', store: { [QUALITY_KEY]: 'high' } });
    expect(url.qc.mode).toBe('url');
    url.qc.startProbe();
    url.play(16.7, 30);
    expect(url.qc.level).toBe('low');
    expect(url.storage.data.has(AUTO_QUALITY_KEY)).toBe(false);
  });
  it('choosing a level turns auto off; Auto turns it back on', () => {
    const r = rig({ hints: { deviceMemory: 8 } });
    r.qc.startProbe();
    r.qc.setManual('low');
    expect(r.storage.data.get(QUALITY_KEY)).toBe('low');
    r.play(16.7, 30);
    expect(r.qc.level).toBe('low');
    r.qc.setAuto();
    expect(r.storage.data.has(QUALITY_KEY)).toBe(false);
    expect(r.qc.mode).toBe('auto');
    expect(r.qc.level).toBe('high');
  });
  it('starts from the remembered automatic result', () => {
    const r = rig({ hints: { deviceMemory: 8 }, store: { [AUTO_QUALITY_KEY]: JSON.stringify({ level: 'medium', tentative: false }) } });
    expect(r.qc.level).toBe('medium');
  });
  it('waits while busy', () => {
    const r = rig({ hints: { deviceMemory: 8 } });
    r.qc.isBusy = () => true;
    r.qc.startProbe();
    r.play(80, 30);
    expect(r.qc.level).toBe('high');
    r.qc.isBusy = () => false;
    r.play(80, 30);
    expect(r.qc.level).toBe('medium');
  });
  it('works with a renderer that has no frames (headless)', () => {
    const qc = new QualityController({ storage: memStorage() });
    qc.attach({ setQuality: () => undefined });
    qc.startProbe();
    expect(qc.level).toBe('medium');
  });
});
