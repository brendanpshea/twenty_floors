import { describe, expect, it } from 'vitest';
import {
  BINDINGS,
  CAMERA_HOLD,
  MOVE_VECTORS,
  QUICK_ACTIONS,
  SLOT_ACTIONS,
  actionFor,
  buildKeyIndex,
  chordVector,
  controlsSections,
  formatToken,
  isMoveAction,
  isTypingTarget,
  keyLabel,
  screenToGrid,
  tokenOf,
} from './keymap';
import type { KeyLike } from './keymap';

const k = (key: string, extra: Partial<KeyLike> = {}): KeyLike => ({ key, ...extra });

describe('the keymap table', () => {
  it('gives every key to exactly one action', () => {
    const seen = new Map<string, string>();
    for (const b of BINDINGS) {
      expect(b.keys.length).toBeGreaterThan(0);
      for (const t of b.keys) {
        expect(seen.get(t), `${t} is bound to both ${seen.get(t)} and ${b.id}`).toBeUndefined();
        seen.set(t, b.id);
      }
    }
  });

  it('lists each action once', () => {
    const ids = BINDINGS.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps move keys and camera keys apart (WASD steps the hero, Shift+WASD slides the camera)', () => {
    expect(actionFor(k('w'))).toBe('moveUp');
    expect(actionFor(k('W', { shiftKey: true }))).toBe('camPanUp');
    expect(actionFor(k('ArrowLeft'))).toBe('moveLeft');
    expect(actionFor(k('ArrowLeft', { shiftKey: true }))).toBe('camPanLeft');
    expect(CAMERA_HOLD.has('camPanUp')).toBe(true);
    expect(isMoveAction('camPanUp')).toBe(false);
  });

  it('uses Q and E for the camera, so they are not diagonals', () => {
    expect(actionFor(k('q'))).toBe('camLeft');
    expect(actionFor(k('e'))).toBe('camRight');
  });
});

describe('reading key events', () => {
  it('ignores events with Ctrl, Alt or Meta held (browser shortcuts stay)', () => {
    expect(actionFor(k('r', { ctrlKey: true }))).toBeNull();
    expect(actionFor(k('i', { metaKey: true }))).toBeNull();
    expect(actionFor(k('1', { altKey: true, code: 'Digit1' }))).toBeNull();
    expect(actionFor(k('Tab', { ctrlKey: true }))).toBeNull();
  });

  it('maps the number row to the action slots in order, and Shift+number to the quick slots', () => {
    const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
    digits.forEach((d, i) => expect(actionFor(k(d, { code: `Digit${d}` }))).toBe(SLOT_ACTIONS[i]));
    // With Shift the browser reports "!" or "@": the physical key still decides.
    ['1', '2', '3', '4'].forEach((d, i) => expect(actionFor(k('!', { code: `Digit${d}`, shiftKey: true }))).toBe(QUICK_ACTIONS[i]));
    expect(actionFor(k('5', { code: 'Digit5', shiftKey: true }))).toBeNull();
  });

  it('reads the numpad by position: all eight ways', () => {
    const dirs: [string, [number, number]][] = [
      ['Numpad8', [0, 1]],
      ['Numpad2', [0, -1]],
      ['Numpad4', [-1, 0]],
      ['Numpad6', [1, 0]],
      ['Numpad7', [-1, 1]],
      ['Numpad9', [1, 1]],
      ['Numpad1', [-1, -1]],
      ['Numpad3', [1, -1]],
    ];
    for (const [code, v] of dirs) {
      const a = actionFor(k('x', { code }));
      expect(a).not.toBeNull();
      expect([...(MOVE_VECTORS[a as keyof typeof MOVE_VECTORS] as readonly number[])]).toEqual(v);
    }
  });

  it('knows Tab, Shift+Tab, Space, Enter, Escape, ? and +', () => {
    expect(actionFor(k('Tab'))).toBe('targetNext');
    expect(actionFor(k('Tab', { shiftKey: true }))).toBe('targetPrev');
    expect(actionFor(k(' ', { code: 'Space' }))).toBe('confirm');
    expect(actionFor(k('Enter'))).toBe('confirm');
    expect(actionFor(k('Escape'))).toBe('cancel');
    expect(actionFor(k('?', { shiftKey: true, code: 'Slash' }))).toBe('help');
    expect(actionFor(k('+', { shiftKey: true }))).toBe('camZoomIn');
    expect(actionFor(k('-'))).toBe('camZoomOut');
    expect(actionFor(k('Home'))).toBe('camRecenter');
  });

  it('ignores a bare modifier key', () => {
    expect(tokenOf(k('Shift', { shiftKey: true }))).toBeNull();
    expect(actionFor(k('Control'))).toBeNull();
  });

  it('does not fire game hotkeys for letters typed in a text field', () => {
    expect(isTypingTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(isTypingTarget({ tagName: 'TEXTAREA' } as unknown as EventTarget)).toBe(true);
    expect(isTypingTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget)).toBe(true);
    expect(isTypingTarget({ tagName: 'BUTTON' } as unknown as EventTarget)).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });

  it('can be rebound by building another index', () => {
    const idx = buildKeyIndex({ interact: ['e'], camRight: ['t'] });
    expect(actionFor(k('e'), idx)).toBe('interact');
    expect(actionFor(k('f'), idx)).toBeNull();
    expect(actionFor(k('t'), idx)).toBe('camRight');
  });
});

describe('screen directions', () => {
  it('maps straight up to grid north with the camera at yaw 0, and quarter turns rotate it', () => {
    expect(screenToGrid(0, 1, 0)).toEqual([0, -1]);
    expect(screenToGrid(1, 0, 0)).toEqual([1, 0]);
    expect(screenToGrid(0, -1, 0)).toEqual([0, 1]);
    expect(screenToGrid(-1, 0, 0)).toEqual([-1, 0]);
    // Turned a quarter: up is now grid west.
    expect(screenToGrid(0, 1, Math.PI / 2)).toEqual([-1, 0]);
    expect(screenToGrid(0, 1, Math.PI)).toEqual([0, 1]);
    expect(screenToGrid(0, 1, -Math.PI / 2)).toEqual([1, 0]);
  });

  it('snaps the default three-quarter view (yaw 0.55) to the nearest straight direction', () => {
    expect(screenToGrid(0, 1, 0.55)).toEqual([0, -1]);
    expect(screenToGrid(1, 0, 0.55)).toEqual([1, 0]);
  });

  it('makes true diagonals from two keys', () => {
    expect(screenToGrid(1, 1, 0)).toEqual([1, -1]);
    expect(screenToGrid(-1, -1, 0)).toEqual([-1, 1]);
    expect(screenToGrid(0, 0, 1)).toEqual([0, 0]);
  });

  it('adds held move keys into one direction and cancels opposites', () => {
    expect(chordVector(['moveUp'])).toEqual([0, 1]);
    expect(chordVector(['moveUp', 'moveRight'])).toEqual([1, 1]);
    expect(chordVector(['moveUp', 'moveDown'])).toEqual([0, 0]);
    expect(chordVector(['moveLeft', 'moveRight', 'moveDown'])).toEqual([0, -1]);
  });
});

describe('the Controls list', () => {
  it('is generated from the table, mouse first, with no empty rows', () => {
    const sections = controlsSections();
    expect(sections[0]?.title).toBe('Mouse');
    expect(sections.length).toBeGreaterThanOrEqual(6);
    for (const s of sections) {
      expect(s.rows.length).toBeGreaterThan(0);
      for (const r of s.rows) {
        expect(r.keys.length).toBeGreaterThan(0);
        expect(r.text.length).toBeGreaterThan(0);
      }
    }
    const all = sections.flatMap((s) => s.rows.map((r) => `${r.keys} ${r.text}`)).join('\n');
    for (const needle of ['W A S D', 'Shift+Tab', 'Esc', 'Right click', 'Wheel', '1 to 9, 0', 'Shift+1 to Shift+4']) expect(all).toContain(needle);
  });

  it('writes keys as they are on a keycap', () => {
    expect(formatToken('ArrowUp')).toBe('↑');
    expect(formatToken('Shift+Tab')).toBe('Shift+Tab');
    expect(formatToken('Numpad8')).toBe('Num 8');
    expect(formatToken('Escape')).toBe('Esc');
    expect(formatToken('w')).toBe('W');
    expect(keyLabel('confirm')).toBe('Space');
    expect(keyLabel('dodge')).toBe('X');
    expect(keyLabel('slot10')).toBe('0');
  });
});
