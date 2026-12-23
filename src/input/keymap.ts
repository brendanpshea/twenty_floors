/**
 * The keyboard map: one table, read by the game, the HUD, the camera and the Controls help.
 *
 * A key is written as a token: a lower-case letter or digit ("w", "3"), a named key as the browser spells it
 * ("Tab", "ArrowUp", "Escape", "Home", "Enter"), "Space", a numpad key ("Numpad8"), or punctuation as typed
 * ("+", "?"). "Shift+" in front means Shift must be held; for letters, digits and named keys Shift not being
 * listed means it must NOT be held. Punctuation ignores Shift (it is how "?" and "+" are typed).
 *
 * Rebinding later: build the lookup from `BINDINGS` with overrides applied (see `buildKeyIndex` and
 * `setOverrides`); nothing else reads the tokens directly.
 */

export type KeyGroup = 'Move' | 'Fight' | 'Explore' | 'Panels' | 'Camera';

export type KeyAction =
  | 'moveUp'
  | 'moveDown'
  | 'moveLeft'
  | 'moveRight'
  | 'moveUpLeft'
  | 'moveUpRight'
  | 'moveDownLeft'
  | 'moveDownRight'
  | 'confirm'
  | 'cancel'
  | 'targetNext'
  | 'targetPrev'
  | 'slot1'
  | 'slot2'
  | 'slot3'
  | 'slot4'
  | 'slot5'
  | 'slot6'
  | 'slot7'
  | 'slot8'
  | 'slot9'
  | 'slot10'
  | 'quick1'
  | 'quick2'
  | 'quick3'
  | 'quick4'
  | 'more'
  | 'dodge'
  | 'stance'
  | 'log'
  | 'interact'
  | 'rest'
  | 'inventory'
  | 'map'
  | 'character'
  | 'help'
  | 'camLeft'
  | 'camRight'
  | 'camZoomIn'
  | 'camZoomOut'
  | 'camPanUp'
  | 'camPanDown'
  | 'camPanLeft'
  | 'camPanRight'
  | 'camRecenter';

export interface Binding {
  id: KeyAction;
  keys: readonly string[];
  /** Controls list: the group, the line, and (when the line should not list every token) the keys as shown. */
  help?: { group: KeyGroup; text: string; keys?: string };
}

export const BINDINGS: readonly Binding[] = [
  { id: 'moveUp', keys: ['w', 'ArrowUp', 'Numpad8'], help: { group: 'Move', text: 'Step one tile (two keys for a diagonal; the numpad does all eight ways)', keys: 'W A S D or arrows' } },
  { id: 'moveDown', keys: ['s', 'ArrowDown', 'Numpad2'] },
  { id: 'moveLeft', keys: ['a', 'ArrowLeft', 'Numpad4'] },
  { id: 'moveRight', keys: ['d', 'ArrowRight', 'Numpad6'] },
  { id: 'moveUpLeft', keys: ['Numpad7'] },
  { id: 'moveUpRight', keys: ['Numpad9'] },
  { id: 'moveDownLeft', keys: ['Numpad1'] },
  { id: 'moveDownRight', keys: ['Numpad3'] },

  { id: 'confirm', keys: ['Space', 'Enter'], help: { group: 'Fight', text: 'Confirm the aimed action, otherwise end your turn' } },
  { id: 'cancel', keys: ['Escape'], help: { group: 'Fight', text: 'Cancel aiming, close a panel, or open the pause menu' } },
  { id: 'targetNext', keys: ['Tab'], help: { group: 'Fight', text: 'Next target (enemies you can hit come first)' } },
  { id: 'targetPrev', keys: ['Shift+Tab'], help: { group: 'Fight', text: 'Previous target' } },
  { id: 'slot1', keys: ['1'], help: { group: 'Fight', text: 'Action bar slots, left to right', keys: '1 to 9, 0' } },
  { id: 'slot2', keys: ['2'] },
  { id: 'slot3', keys: ['3'] },
  { id: 'slot4', keys: ['4'] },
  { id: 'slot5', keys: ['5'] },
  { id: 'slot6', keys: ['6'] },
  { id: 'slot7', keys: ['7'] },
  { id: 'slot8', keys: ['8'] },
  { id: 'slot9', keys: ['9'] },
  { id: 'slot10', keys: ['0'] },
  { id: 'quick1', keys: ['Shift+1'], help: { group: 'Fight', text: 'Quick slots: use the first four potions', keys: 'Shift+1 to Shift+4' } },
  { id: 'quick2', keys: ['Shift+2'] },
  { id: 'quick3', keys: ['Shift+3'] },
  { id: 'quick4', keys: ['Shift+4'] },
  { id: 'more', keys: ['m'], help: { group: 'Fight', text: 'The More menu (Dash, Help, Ready, Hide...)' } },
  { id: 'dodge', keys: ['x'], help: { group: 'Fight', text: 'Dodge' } },
  { id: 'stance', keys: ['b', 'g'], help: { group: 'Fight', text: 'Change the companion stance' } },

  { id: 'interact', keys: ['f'], help: { group: 'Explore', text: 'Use what is next to you (chest, campfire, trap, stairs); else walk to the nearest' } },
  { id: 'rest', keys: ['r'], help: { group: 'Explore', text: 'Rest: at a campfire a long rest, elsewhere a short rest' } },
  { id: 'map', keys: ['v'], help: { group: 'Panels', text: 'Floor map (M outside a fight)', keys: 'M or V' } },
  { id: 'inventory', keys: ['i'], help: { group: 'Panels', text: 'Inventory' } },
  { id: 'character', keys: ['c'], help: { group: 'Panels', text: 'Character and gear' } },
  { id: 'help', keys: ['h', '?'], help: { group: 'Panels', text: 'How to play and this list' } },
  { id: 'log', keys: ['l'], help: { group: 'Panels', text: 'Show or hide the message log' } },

  { id: 'camLeft', keys: ['q'], help: { group: 'Camera', text: 'Turn the camera', keys: 'Q / E' } },
  { id: 'camRight', keys: ['e'] },
  { id: 'camZoomIn', keys: ['+', '='], help: { group: 'Camera', text: 'Zoom in (the mouse wheel also zooms)', keys: '+' } },
  { id: 'camZoomOut', keys: ['-', '_'], help: { group: 'Camera', text: 'Zoom out (or scroll the wheel the other way)', keys: '-' } },
  { id: 'camPanUp', keys: ['Shift+w', 'Shift+ArrowUp'], help: { group: 'Camera', text: 'Slide the camera', keys: 'Shift+W A S D or arrows' } },
  { id: 'camPanDown', keys: ['Shift+s', 'Shift+ArrowDown'] },
  { id: 'camPanLeft', keys: ['Shift+a', 'Shift+ArrowLeft'] },
  { id: 'camPanRight', keys: ['Shift+d', 'Shift+ArrowRight'] },
  { id: 'camRecenter', keys: ['Home'], help: { group: 'Camera', text: 'Centre the camera on your hero' } },
];

/** The mouse, for the Controls list (the keyboard half is generated from `BINDINGS`). */
export const MOUSE_HELP: readonly { keys: string; text: string }[] = [
  { keys: 'Left click', text: 'Walk to a tile; attack, open or use what you click' },
  { keys: 'Hover', text: 'Preview the path and its cost; see an enemy’s card' },
  { keys: 'Right click', text: 'Cancel aiming or clear the selected target' },
  { keys: 'Left drag', text: 'Slide the camera' },
  { keys: 'Right drag', text: 'Turn and tilt the camera' },
  { keys: 'Middle drag', text: 'Slide the camera' },
  { keys: 'Wheel', text: 'Zoom' },
];

/** Direction of each move action as (screen right, screen up). */
export const MOVE_VECTORS: Partial<Record<KeyAction, readonly [number, number]>> = {
  moveUp: [0, 1],
  moveDown: [0, -1],
  moveLeft: [-1, 0],
  moveRight: [1, 0],
  moveUpLeft: [-1, 1],
  moveUpRight: [1, 1],
  moveDownLeft: [-1, -1],
  moveDownRight: [1, -1],
};

export function isMoveAction(a: KeyAction | null): a is KeyAction {
  return a !== null && MOVE_VECTORS[a] !== undefined;
}

/** Camera actions that act for as long as the key is held. */
export const CAMERA_HOLD: ReadonlySet<KeyAction> = new Set<KeyAction>(['camLeft', 'camRight', 'camZoomIn', 'camZoomOut', 'camPanUp', 'camPanDown', 'camPanLeft', 'camPanRight']);

/** Slot actions in order, and the quick-slot actions. */
export const SLOT_ACTIONS: readonly KeyAction[] = ['slot1', 'slot2', 'slot3', 'slot4', 'slot5', 'slot6', 'slot7', 'slot8', 'slot9', 'slot10'];
export const QUICK_ACTIONS: readonly KeyAction[] = ['quick1', 'quick2', 'quick3', 'quick4'];

// ---------------------------------------------------------------------------

/** The parts of a KeyboardEvent the keymap reads (so tests need no DOM). */
export interface KeyLike {
  key: string;
  code?: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  repeat?: boolean;
}

const SHIFT_SIGNIFICANT = /^([a-z0-9]|Tab|Arrow\w+|F\d+|Enter|Space|Home|End|Page\w+|Numpad\d)$/;

/** The token for a key event, or null for a pure modifier or a key we cannot name. */
export function tokenOf(e: KeyLike): string | null {
  let base: string;
  if (e.code && /^Numpad\d$/.test(e.code)) base = e.code;
  else if (e.code && /^Digit\d$/.test(e.code)) base = e.code.slice(5);
  else if (e.code && /^Key[A-Z]$/.test(e.code)) base = e.code.slice(3).toLowerCase();
  else if (e.key === ' ' || e.key === 'Spacebar') base = 'Space';
  else if (e.key.length === 1) base = e.key.toLowerCase();
  else base = e.key;
  if (base === 'Shift' || base === 'Control' || base === 'Alt' || base === 'Meta' || base === 'Unidentified' || base === 'Dead') return null;
  return e.shiftKey && SHIFT_SIGNIFICANT.test(base) ? `Shift+${base}` : base;
}

export type KeyIndex = ReadonlyMap<string, KeyAction>;

/** Token to action. `overrides` replaces the keys of the actions it names (a future rebinding screen). */
export function buildKeyIndex(overrides: Partial<Record<KeyAction, readonly string[]>> = {}): KeyIndex {
  const m = new Map<string, KeyAction>();
  for (const b of BINDINGS) for (const k of overrides[b.id] ?? b.keys) m.set(k, b.id);
  return m;
}

let defaultIndex: KeyIndex = buildKeyIndex();

/** Install overrides (saved rebinds) for every later lookup. */
export function setOverrides(overrides: Partial<Record<KeyAction, readonly string[]>>): void {
  defaultIndex = buildKeyIndex(overrides);
}

/** The action a key press means, or null. Ctrl, Alt and Meta never mean a game action (browser shortcuts stay). */
export function actionFor(e: KeyLike, index: KeyIndex = defaultIndex): KeyAction | null {
  if (e.ctrlKey || e.altKey || e.metaKey) return null;
  const t = tokenOf(e);
  return t === null ? null : (index.get(t) ?? null);
}

/** True when the key was typed into something that wants the letters (a name field). */
export function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as { tagName?: string; isContentEditable?: boolean } | null;
  if (!el || typeof el.tagName !== 'string') return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true;
}

// ---------------------------------------------------------------------------
// Showing keys

const KEY_NAMES: Record<string, string> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Space: 'Space',
  Escape: 'Esc',
  Enter: 'Enter',
};

/** A token as written on a keycap: "W", "↑", "Shift+Tab", "Num 8". */
export function formatToken(token: string): string {
  const shift = token.startsWith('Shift+');
  const base = shift ? token.slice(6) : token;
  const name = /^Numpad\d$/.test(base) ? `Num ${base.slice(6)}` : (KEY_NAMES[base] ?? (base.length === 1 ? base.toUpperCase() : base));
  return shift ? `Shift+${name}` : name;
}

/** The first key of an action, as written on a keycap ("" when it has none). */
export function keyLabel(action: KeyAction): string {
  for (const [token, a] of defaultIndex) if (a === action) return formatToken(token);
  return '';
}

export interface ControlsRow {
  keys: string;
  text: string;
}

export interface ControlsSection {
  title: string;
  rows: ControlsRow[];
}

const GROUP_TITLE: Record<KeyGroup, string> = {
  Move: 'Keyboard: move',
  Fight: 'Keyboard: fight',
  Explore: 'Keyboard: explore',
  Panels: 'Keyboard: panels',
  Camera: 'Keyboard: camera',
};

/** The Controls list for help and the pause menu, generated from the tables above. */
export function controlsSections(): ControlsSection[] {
  const order: KeyGroup[] = ['Move', 'Fight', 'Explore', 'Panels', 'Camera'];
  const out: ControlsSection[] = [{ title: 'Mouse', rows: MOUSE_HELP.map((r) => ({ ...r })) }];
  for (const g of order) {
    const rows: ControlsRow[] = [];
    for (const b of BINDINGS) {
      if (!b.help || b.help.group !== g) continue;
      const keys = b.help.keys ?? b.keys.map(formatToken).join(' or ');
      const prev = rows.find((r) => r.text === b.help?.text);
      if (prev) prev.keys = `${prev.keys} / ${keys}`;
      else rows.push({ keys, text: b.help.text });
    }
    out.push({ title: GROUP_TITLE[g], rows });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Screen directions

/**
 * Turn a screen direction ((1, 0) is right, (0, 1) is up) into one grid step, given the camera's yaw
 * (CameraRig.viewYaw). The yaw is rounded to the nearest quarter turn first, so Up is always a straight grid
 * direction (a corridor runs straight under W) and two keys make a true diagonal. Returns [0, 0] for [0, 0].
 */
export function screenToGrid(right: number, up: number, yaw: number): [number, number] {
  if (right === 0 && up === 0) return [0, 0];
  const q = Math.round(yaw / (Math.PI / 2)) * (Math.PI / 2);
  // Camera right in grid (x, y) is (cos q, -sin q); camera forward is (-sin q, -cos q).
  const gx = Math.round(Math.cos(q) * right - Math.sin(q) * up);
  const gy = Math.round(-Math.sin(q) * right - Math.cos(q) * up);
  return [gx + 0, gy + 0];
}

/** The sum of the screen vectors of the held move actions (opposites cancel), each component clamped to -1..1. */
export function chordVector(held: Iterable<KeyAction>): [number, number] {
  let x = 0;
  let y = 0;
  for (const a of held) {
    const v = MOVE_VECTORS[a];
    if (v) {
      x += v[0];
      y += v[1];
    }
  }
  return [Math.sign(x) + 0, Math.sign(y) + 0];
}
