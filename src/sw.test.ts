import { describe, expect, it } from 'vitest';
import source from '../public/sw.js?raw';

// The worker file is plain script with a CommonJS tail for exactly this: run it with a stand-in `module`.
const mod: { exports: unknown } = { exports: {} };
new Function('module', source)(mod);
const sw = mod.exports as {
  buildIdOf(url: string): string;
  cacheNameFor(id: string): string;
  staleCaches(names: string[], current: string): string[];
  shouldCache(method: string, url: string, origin: string, hasRange: boolean): boolean;
};

describe('service worker helpers', () => {
  it('names the cache after the build id in its URL', () => {
    expect(sw.cacheNameFor(sw.buildIdOf('https://x.test/sw.js?b=abc123'))).toBe('tf-assets-abc123');
    expect(sw.buildIdOf('https://x.test/sw.js')).toBe('dev');
    expect(sw.buildIdOf('https://x.test/sw.js?b=../evil')).toBe('dev');
  });

  it('deletes only older caches of this worker', () => {
    expect(sw.staleCaches(['tf-assets-old', 'tf-assets-new', 'other-app'], 'tf-assets-new')).toEqual(['tf-assets-old']);
  });

  it('caches same-origin asset data GETs without Range, and nothing else', () => {
    const o = 'https://x.test';
    expect(sw.shouldCache('GET', `${o}/repo/assets/portraits/a.webp`, o, false)).toBe(true);
    expect(sw.shouldCache('GET', `${o}/assets/music/a.ogg`, o, true)).toBe(false);
    expect(sw.shouldCache('POST', `${o}/assets/a.webp`, o, false)).toBe(false);
    expect(sw.shouldCache('GET', `${o}/index.html`, o, false)).toBe(false);
    expect(sw.shouldCache('GET', `${o}/assets/index-abc.js`, o, false)).toBe(false);
    expect(sw.shouldCache('GET', 'https://cdn.test/assets/a.webp', o, false)).toBe(false);
  });
});
