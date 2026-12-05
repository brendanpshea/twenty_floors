import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = (f: string): string => readFileSync(new URL(`./${f}`, import.meta.url), 'utf8');
const rule = (src: string, sel: string): string => {
  const m = src.match(new RegExp(`(?:^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`));
  return m?.[1] ?? '';
};

// Regression: the title's z-index:1 children painted over the confirm layer, so Delete/Overwrite could not be tapped.
describe('confirm dialog layering', () => {
  it('screens form their own stacking context', () => {
    expect(rule(css('ui.css'), '.tf-screen')).toMatch(/isolation:\s*isolate/);
  });
  it('the confirm layer has an explicit z-index above the screens', () => {
    expect(rule(css('screens.css'), '.tf-layer--confirm')).toMatch(/z-index:\s*\d+/);
  });
  it('the screen is made inert while a confirm is open', () => {
    expect(readFileSync(new URL('./index.ts', import.meta.url), 'utf8')).toMatch(/screenLayer\.inert\s*=\s*confirmOpen/);
  });
  it('phones get a bottom sheet with 48px buttons', () => {
    const s = css('screens.css');
    expect(s).toMatch(/@media \(max-width: 500px\)[^{]*\{\s*\.tf-confirm \{\s*place-items: end center/);
    expect(s).toMatch(/\.tf-confirm-row \.tf-btn \{\s*min-height: 48px/);
  });
});
