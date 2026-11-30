import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Stepper } from './stepper';

describe('Stepper', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const make = (opts = {}) => {
    const steps: [number, number][] = [];
    const s = new Stepper((r, u) => void steps.push([r, u]), { chordMs: 40, firstRepeatMs: 200, repeatMs: 100, ...opts });
    return { s, steps };
  };

  it('takes one step for a tap', async () => {
    const { s, steps } = make();
    s.press('moveUp');
    s.release('moveUp');
    await vi.advanceTimersByTimeAsync(500);
    expect(steps).toEqual([[0, 1]]);
    expect(s.idle).toBe(true);
  });

  it('turns two keys pressed together into a diagonal, even when one is let go at once', async () => {
    const { s, steps } = make();
    s.press('moveUp');
    await vi.advanceTimersByTimeAsync(10);
    s.press('moveRight');
    s.release('moveUp');
    s.release('moveRight');
    await vi.advanceTimersByTimeAsync(500);
    expect(steps).toEqual([[1, 1]]);
  });

  it('repeats while held, after the first delay, and stops on release', async () => {
    const { s, steps } = make();
    s.press('moveLeft');
    await vi.advanceTimersByTimeAsync(41); // first step
    expect(steps.length).toBe(1);
    await vi.advanceTimersByTimeAsync(150);
    expect(steps.length).toBe(1); // still inside the first repeat delay
    await vi.advanceTimersByTimeAsync(60);
    expect(steps.length).toBe(2);
    await vi.advanceTimersByTimeAsync(210);
    expect(steps.length).toBe(4);
    s.release('moveLeft');
    await vi.advanceTimersByTimeAsync(1000);
    expect(steps.length).toBe(4);
    expect(steps.every((v) => v[0] === -1 && v[1] === 0)).toBe(true);
    expect(s.idle).toBe(true);
  });

  it('waits for a slow step before the next repeat (no queue of moves)', async () => {
    const steps: number[] = [];
    let release: () => void = () => undefined;
    const s = new Stepper(
      () => {
        steps.push(1);
        return new Promise<void>((r) => {
          release = r;
        });
      },
      { chordMs: 10, firstRepeatMs: 20, repeatMs: 20 },
    );
    s.press('moveDown');
    await vi.advanceTimersByTimeAsync(500);
    expect(steps.length).toBe(1); // the walk has not finished
    release();
    await vi.advanceTimersByTimeAsync(100);
    expect(steps.length).toBeGreaterThan(1);
    s.stop();
  });

  it('ignores keys that are not move keys and a second press of a held key', async () => {
    const { s, steps } = make();
    s.press('confirm');
    s.press('moveUp');
    s.press('moveUp');
    s.release('moveUp');
    await vi.advanceTimersByTimeAsync(100);
    expect(steps).toEqual([[0, 1]]);
  });

  it('stop() drops a pending step (a menu opened)', async () => {
    const { s, steps } = make();
    s.press('moveUp');
    s.stop();
    await vi.advanceTimersByTimeAsync(500);
    expect(steps).toEqual([]);
  });

  it('opposite keys held together do not move', async () => {
    const { s, steps } = make();
    s.press('moveUp');
    s.press('moveDown');
    await vi.advanceTimersByTimeAsync(100);
    expect(steps).toEqual([]);
    s.stop();
  });
});
