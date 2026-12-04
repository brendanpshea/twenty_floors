import { describe, expect, it } from 'vitest';
import { PACK_NAMES, practiceNames } from '../../rules/parley';
import { UNKNOWN, analyse, renderTexts, solve, worlds } from './logic';
import { LESSON_PEOPLE, basicCourse, buildLessons, lessonFor } from './lessons';

const names = practiceNames(LESSON_PEOPLE);
const lessons = buildLessons(names);

/** The answer each lesson states: per person, then per question about the dungeon. */
const STATED: Record<string, string[]> = {
  knight: ['knight', 'knave'],
  knave: ['knave', 'knight'],
  table: ['knave', 'knight'],
  'at-least': ['knight', 'knave'],
  'two-speakers': ['knight', 'knave'],
  'cannot-tell': [UNKNOWN, 'knight'],
  three: ['knave', 'knight', 'knave'],
  if: ['knight', 'knight'],
  report: [UNKNOWN, 'knave', 'knight'],
  spy: ['knight', 'spy', 'knave'],
  fact: [UNKNOWN, 'yes'],
  meta: ['knight', 'knave'],
};

describe('knights practice lessons', () => {
  it("uses made-up names, never the pack's", () => {
    expect(names).toHaveLength(LESSON_PEOPLE);
    expect(new Set(names).size).toBe(LESSON_PEOPLE);
    for (const n of names) expect(PACK_NAMES.has(n)).toBe(false);
  });

  it('has a basic course and one lesson for each new idea', () => {
    expect(basicCourse(lessons).map((l) => l.id)).toEqual(['knight', 'knave', 'table', 'at-least', 'two-speakers', 'cannot-tell', 'three']);
    for (const t of ['conditional', 'report', 'spy', 'fact', 'meta']) expect(lessonFor(lessons, t), t).toBeDefined();
    expect(lessons.map((l) => l.id).sort()).toEqual(Object.keys(STATED).sort());
  });

  for (const l of lessons) {
    it(`${l.id}: the puzzle agrees with the logic and has the stated answer`, () => {
      const n = l.data.names.length;
      expect(l.data.statements).toEqual(renderTexts(l.data.names, l.data.statements, l.data));
      expect(l.data.statements.every((s) => s.text.length > 0)).toBe(true);
      const a = analyse(n, l.data.statements, l.data);
      expect(a.rows).toEqual(worlds(n, l.data));
      expect(a.broken.some((k) => k < 0), 'some row survives').toBe(true);
      if (l.requireTable) expect(a.broken.some((k) => k >= 0), 'something to cross off').toBe(true);
      expect(l.answer).toEqual(solve(n, l.data.statements, l.data));
      expect(l.answer).toEqual(STATED[l.id]);
      for (const text of [l.title, l.text, l.prompt, l.done]) expect(text).not.toMatch(/\{[ABC]\}|Alice|Bob|Abel/);
    });
  }
});
