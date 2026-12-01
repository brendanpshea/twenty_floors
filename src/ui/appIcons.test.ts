import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pub = new URL('../../public/', import.meta.url).pathname;
const join = (...p: string[]): string => p.join('/').replace(/\/+/g, '/');
const text = (file: string): string => new TextDecoder().decode(readFileSync(file));
const manifest = JSON.parse(text(join(pub, 'manifest.webmanifest'))) as {
  theme_color: string;
  background_color: string;
  icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
};
const html = text(new URL('../../index.html', import.meta.url).pathname);

/** Width and height from a PNG's IHDR. */
function pngSize(file: string): { w: number; h: number } {
  const b = readFileSync(file);
  expect(String.fromCharCode(b[1]!, b[2]!, b[3]!)).toBe('PNG');
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { w: v.getUint32(16), h: v.getUint32(20) };
}

describe('app icons', () => {
  it('lists a vector icon, 192 and 512 "any" icons and a 512 maskable icon, all present at their stated size', () => {
    const by = (purpose: string, size: string) => manifest.icons.find((i) => (i.purpose ?? 'any') === purpose && i.sizes === size);
    expect(by('any', 'any')?.src).toBe('favicon.svg');
    for (const [purpose, size] of [['any', '192x192'], ['any', '512x512'], ['maskable', '512x512']] as const) {
      const icon = by(purpose, size);
      expect(icon, `${purpose} ${size}`).toBeTruthy();
      expect(icon!.type).toBe('image/png');
      const file = join(pub, icon!.src);
      expect(existsSync(file)).toBe(true);
      const want = Number(size.split('x')[0]);
      expect(pngSize(file)).toEqual({ w: want, h: want });
    }
    for (const i of manifest.icons) expect(existsSync(join(pub, i.src)), i.src).toBe(true);
  });

  it('has an apple-touch icon of 180 px and links every icon from index.html', () => {
    expect(pngSize(join(pub, 'apple-touch-icon.png'))).toEqual({ w: 180, h: 180 });
    expect(html).toContain('rel="apple-touch-icon"');
    expect(html).toContain('./apple-touch-icon.png');
    expect(html).toContain('./favicon.svg');
    expect(html).toContain('./icons/icon-192.png');
  });

  it('keeps the browser chrome colour of the page, the manifest and the icon background the same', () => {
    expect(manifest.theme_color).toBe('#0b0a10');
    expect(manifest.background_color).toBe('#0b0a10');
    expect(html).toContain('<meta name="theme-color" content="#0b0a10" />');
    const svg = text(join(pub, 'favicon.svg'));
    expect(svg).toContain('#0b0a10');
    expect(svg).toContain('viewBox="0 0 64 64"');
  });

  it('keeps the new art small', () => {
    const files = ['favicon.svg', 'apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'];
    const total = files.reduce((n, f) => n + readFileSync(join(pub, f)).length, 0);
    expect(total).toBeLessThan(120 * 1024);
  });
});
