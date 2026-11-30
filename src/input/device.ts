/**
 * Which kind of input the player used last: 'touch', 'mouse' or 'keyboard'. It is written to
 * `<html data-input="...">` so the stylesheet can show key badges and keyboard hints for mouse and keyboard
 * players and leave touch players with what they have always seen.
 */
export type InputKind = 'touch' | 'mouse' | 'keyboard';

let current: InputKind | null = null;
const listeners = new Set<(k: InputKind) => void>();

/** The last-used input, or null before any has been detected (tests, the first frame). */
export function currentInput(): InputKind | null {
  return current;
}

/** True when a mouse or keyboard has been used: wording for the pointer ("Click", "Right-click") instead of the finger. */
export function usesPointer(): boolean {
  return current === 'mouse' || current === 'keyboard';
}

/** "Tap" for touch, "Click" for a mouse or keyboard. */
export function tapWord(): string {
  return usesPointer() ? 'Click' : 'Tap';
}

/**
 * Player-facing text written for touch ("Tap a tile", "two taps") in the wording of the device in use: a mouse or keyboard
 * player reads "Click". Text that already names both ("Tap or click the floor") becomes the one that fits. Touch text is returned as is.
 */
export function inputText(text: string): string {
  if (!usesPointer()) return text;
  return text
    .replace(/\b(T|t)ap or click\b/g, (_m, c: string) => (c === 'T' ? 'Click' : 'click'))
    .replace(/\b(T|t)ap(s|ping)?\b/g, (_m, c: string, suf: string | undefined) => `${c === 'T' ? 'C' : 'c'}lick${suf === 'ping' ? 'ing' : (suf ?? '')}`);
}

/** How to back out of aiming, in the wording of the device in use. */
export function cancelHow(): string {
  return usesPointer() ? 'Right-click or press Esc to cancel.' : 'Tap empty floor or press Esc to cancel.';
}

export function onInputChange(cb: (k: InputKind) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function setInput(kind: InputKind, doc: Document | null = typeof document === 'undefined' ? null : document): void {
  if (kind === current && doc?.documentElement.dataset['input'] === kind) return;
  current = kind;
  if (doc) doc.documentElement.dataset['input'] = kind;
  for (const l of listeners) l(kind);
}

/** What a pointer event says about the device: touch and pen-on-touch screens are 'touch', a mouse is 'mouse'. */
export function kindOfPointer(pointerType: string): InputKind {
  return pointerType === 'mouse' ? 'mouse' : 'touch';
}

/** Start following the last-used input. Returns a function that stops. */
export function installInputDetection(win: Window = window): () => void {
  let fine = true;
  try {
    fine = win.matchMedia('(hover: hover) and (pointer: fine)').matches;
  } catch {
    /* keep the default */
  }
  setInput(fine ? 'mouse' : 'touch', win.document);
  const onPointer = (e: PointerEvent): void => {
    // Pen counts as touch; the mouse-compat events that follow a touch carry pointerType 'touch' too.
    if (e.pointerType) setInput(kindOfPointer(e.pointerType), win.document);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
    setInput('keyboard', win.document);
  };
  win.addEventListener('pointerdown', onPointer, true);
  win.addEventListener('pointermove', onPointer, true);
  win.addEventListener('keydown', onKey, true);
  return () => {
    win.removeEventListener('pointerdown', onPointer, true);
    win.removeEventListener('pointermove', onPointer, true);
    win.removeEventListener('keydown', onKey, true);
  };
}
