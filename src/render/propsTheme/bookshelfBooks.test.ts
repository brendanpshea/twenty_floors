import { BufferAttribute, BufferGeometry, Group } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import type { PropPlacement, ThemeId } from '../../core/types';
import { generateFloor } from '../../gen';
import { Bake } from '../bake';
import { Fow } from '../fow';
import { injectPropPack, resetPropModels } from '../propModels';
import { buildProps } from '../props';
import { LOOKS } from '../themeLooks';
import { BOOK_BUDGET, BOOK_VARIANTS, bookTris, buildBookGeometry, hasBooks } from './bookshelfBooks';

const key = (g: ReturnType<typeof buildBookGeometry>): string => Array.from(g!.getAttribute('position').array, (x) => x.toFixed(4)).join(',');
const tris = (g: ReturnType<typeof buildBookGeometry>): number => g!.getAttribute('position').count / 3;

describe('bookshelf books', () => {
  it('only for the open bookcase models', () => {
    expect(hasBooks('Bookcase_2')).toBe(true);
    expect(hasBooks('Bookcase_2_lo')).toBe(true);
    expect(hasBooks('Cabinet')).toBe(false);
    expect(buildBookGeometry('library', 'Cabinet', 0, 'high')).toBeNull();
  });

  it('are deterministic and the variants differ', () => {
    for (const q of ['low', 'medium', 'high'] as const) {
      const keys = new Set<string>();
      for (let v = 0; v < BOOK_VARIANTS[q]; v++) {
        expect(key(buildBookGeometry('library', 'Bookcase_2', v, q))).toBe(key(buildBookGeometry('library', 'Bookcase_2', v, q)));
        keys.add(key(buildBookGeometry('library', 'Bookcase_2', v, q)));
      }
      expect(keys.size, q).toBe(BOOK_VARIANTS[q]);
    }
    expect(BOOK_VARIANTS.high).toBeGreaterThanOrEqual(6);
    expect(BOOK_VARIANTS.high).toBeLessThanOrEqual(8);
    expect(BOOK_VARIANTS.low).toBe(2);
  });

  it('stay within the triangle budget, and are richer at high than at low', () => {
    const themes: ThemeId[] = ['library', 'crypt', 'ice', 'hell', 'hold'];
    for (const theme of themes) {
      for (const q of ['low', 'medium', 'high'] as const) {
        for (let v = 0; v < BOOK_VARIANTS[q]; v++) expect(tris(buildBookGeometry(theme, 'Bookcase_2', v, q)), `${theme} ${q} ${v}`).toBeLessThanOrEqual(BOOK_BUDGET[q]);
      }
    }
    expect(BOOK_BUDGET.low).toBeLessThanOrEqual(150);
    expect(BOOK_BUDGET.high).toBeLessThanOrEqual(350);
    expect(bookTris('library', 'Bookcase_2', 'high')).toBeGreaterThan(bookTris('library', 'Bookcase_2', 'low'));
    expect(bookTris('library', 'Bookcase_2', 'medium')).toBeGreaterThan(150);
  });

  it('stay inside the shelf openings', () => {
    for (let v = 0; v < BOOK_VARIANTS.high; v++) {
      const g = buildBookGeometry('library', 'Bookcase_2', v, 'high')!;
      g.computeBoundingBox();
      const b = g.boundingBox!;
      expect(b.min.x).toBeGreaterThan(-0.5);
      expect(b.max.x).toBeLessThan(0.5);
      expect(b.min.y).toBeGreaterThan(0.6);
      expect(b.max.y).toBeLessThan(1.75);
      expect(b.min.z).toBeGreaterThan(-0.1);
      expect(b.max.z).toBeLessThan(0.13);
    }
  });

  it('take the theme palette', () => {
    expect(key(buildBookGeometry('library', 'Bookcase_2', 0, 'high'))).toBe(key(buildBookGeometry('library', 'Bookcase_2', 0, 'high')));
    const a = Array.from(buildBookGeometry('library', 'Bookcase_2', 0, 'high')!.getAttribute('color').array).join();
    const b = Array.from(buildBookGeometry('ice', 'Bookcase_2', 0, 'high')!.getAttribute('color').array).join();
    expect(a).not.toBe(b);
  });
});

describe('books in the floor build', () => {
  afterEach(() => resetPropModels());
  const stub = (tris: number): BufferGeometry => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(tris * 9), 3));
    return g;
  };
  const build = (n: number, q: 'medium' | 'high') => {
    injectPropPack('q_fantasy', new Map([['Bookcase_2_lo', stub(255)], ['Bookcase_2', stub(548)], ['Cabinet', stub(898)]]));
    const plan = generateFloor({ seed: 7, depth: 10, theme: 'library' });
    const cells: { x: number; y: number }[] = [];
    for (let y = 0; y < plan.height; y++) for (let x = 0; x < plan.width; x++) if (plan.kinds[y * plan.width + x] === 1) cells.push({ x, y });
    plan.props = cells.slice(0, n).map((pos, i): PropPlacement => ({ type: 'bookshelf', pos, rotation: i % 4, blocking: true }));
    const look = LOOKS.library;
    const f = buildProps(plan, look, new Fow(plan.width, plan.height), new Bake(plan, look), new Float32Array(plan.width * plan.height), new Group(), q);
    const groups = f.stats.groups;
    const out = { tris: f.stats.tris, books: groups.filter((g) => g.label.startsWith('bookshelf+books')), shelves: groups.filter((g) => g.label.startsWith('bookshelf:')) };
    f.dispose();
    return out;
  };

  it('draw one books mesh per variant on top of the shelves, counted in the stats', () => {
    const r = build(30, 'medium');
    expect(r.books.length).toBeGreaterThan(1);
    expect(r.books.length).toBeLessThanOrEqual(BOOK_VARIANTS.medium);
    expect(r.books.reduce((n, g) => n + g.count, 0)).toBe(r.shelves.filter((g) => g.label.endsWith('Bookcase_2_lo')).reduce((n, g) => n + g.count, 0));
    expect(r.books.reduce((n, g) => n + g.tris, 0)).toBeGreaterThan(30 * 150);
  });

  it('are dropped, shelves kept, when a floor is over the tablet cap', () => {
    const r = build(400, 'medium');
    expect(r.shelves.reduce((n, g) => n + g.count, 0)).toBe(400);
    expect(r.books.length).toBe(0);
  });
});
