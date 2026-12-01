import { describe, expect, it } from 'vitest';
import { avoidBox, edgeMark, insideRect, spreadMarks } from './offscreenMarks';
import { shouldPanToEnemy } from '../game/playback';
import { Prefs } from '../game/prefs';

const R = { left: 20, top: 50, right: 420, bottom: 650 };

describe('edgeMark', () => {
  it('has no arrow for a point inside the rectangle', () => {
    expect(insideRect(200, 300, R)).toBe(true);
    expect(edgeMark(200, 300, R)).toBeNull();
  });

  it('puts the arrow on the right edge for a point far to the right, pointing right', () => {
    const e = edgeMark(1000, 350, R)!;
    expect(e.x).toBeCloseTo(420, 5);
    expect(e.y).toBeCloseTo(350, 5);
    expect(e.angle).toBeCloseTo(0, 5);
  });

  it('puts it on the top edge for a point above, pointing up', () => {
    const e = edgeMark(220, -400, R)!;
    expect(e.y).toBeCloseTo(50, 5);
    expect(e.x).toBeCloseTo(220, 5);
    expect(e.angle).toBeCloseTo(-Math.PI / 2, 5);
  });

  it('lands on the corner side the direction points to, and stays on the border', () => {
    const e = edgeMark(2000, 2000, R)!;
    expect(e.x).toBeGreaterThanOrEqual(R.left);
    expect(e.x).toBeLessThanOrEqual(R.right);
    expect(e.y).toBeGreaterThanOrEqual(R.top);
    expect(e.y).toBeLessThanOrEqual(R.bottom);
    expect(e.x === R.right || e.y === R.bottom).toBe(true);
    expect(e.angle).toBeGreaterThan(0);
    expect(e.angle).toBeLessThan(Math.PI / 2);
  });

  it('keeps the direction toward the target', () => {
    const e = edgeMark(-300, 400, R)!; // left and a little below the middle (350)
    expect(e.x).toBeCloseTo(20, 5);
    expect(Math.cos(e.angle)).toBeLessThan(0);
    expect(Math.sin(e.angle)).toBeGreaterThan(0);
  });
});

describe('spreadMarks', () => {
  it('pushes overlapping arrows on one edge apart, inside the rectangle', () => {
    const m = [
      { x: 420, y: 300 },
      { x: 420, y: 304 },
    ];
    spreadMarks(m, R, 48);
    expect(Math.abs(m[1]!.y - m[0]!.y)).toBeGreaterThanOrEqual(40);
    for (const p of m) expect(p.x).toBe(420);
  });
});

describe('camera follows enemy turns', () => {
  it('pans only to an enemy that is off screen, when the setting is on', () => {
    expect(shouldPanToEnemy(true, false, 3)).toBe(true);
    expect(shouldPanToEnemy(true, true, 30)).toBe(false);
  });

  it('never pans when the setting is off', () => {
    expect(shouldPanToEnemy(false, false, 30)).toBe(false);
    expect(shouldPanToEnemy(false, undefined, 30)).toBe(false);
  });

  it('falls back to distance when the renderer cannot say what is on screen', () => {
    expect(shouldPanToEnemy(true, undefined, 9)).toBe(true);
    expect(shouldPanToEnemy(true, undefined, 3)).toBe(false);
  });

  it('is on by default and remembered', () => {
    const mem = new Map<string, string>();
    const prefs = new Prefs({ get: (k) => mem.get(k) ?? null, set: (k, v) => void mem.set(k, v), remove: (k) => void mem.delete(k) });
    expect(prefs.followEnemyTurns()).toBe(true);
    prefs.setFollowEnemyTurns(false);
    expect(prefs.followEnemyTurns()).toBe(false);
  });
});

describe('avoidBox', () => {
  it('pushes the top below a tip banner in the top half', () => {
    const r = avoidBox(R, { left: 8, top: 60, right: 412, bottom: 140 }, 700, 44);
    expect(r.top).toBe(140 + 26);
    expect(r.bottom).toBe(R.bottom);
  });
  it('pulls the bottom above a tip in the bottom half', () => {
    const r = avoidBox(R, { left: 8, top: 560, right: 412, bottom: 640 }, 700, 44);
    expect(r.bottom).toBe(560 - 26);
    expect(r.top).toBe(R.top);
  });
  it('leaves the rect alone with no tip, or when it would collapse', () => {
    expect(avoidBox(R, null, 700, 44)).toBe(R);
    expect(avoidBox(R, { left: 0, top: 60, right: 400, bottom: 640 }, 1400, 44)).toBe(R);
  });
});
