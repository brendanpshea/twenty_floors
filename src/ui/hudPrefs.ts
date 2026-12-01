/** Per-device HUD choices (hero panel open, log open). localStorage can be missing or throw (private windows), so every use is guarded. */

export const HERO_PANEL_PREF = 'tf.hud.heroOpen';
export const LOG_PREF = 'tf.hud.logOpen';

export function readPref(key: string): boolean | null {
  try {
    const v = globalThis.localStorage?.getItem(key);
    return v === '1' ? true : v === '0' ? false : null;
  } catch {
    return null;
  }
}

export function writePref(key: string, value: boolean): void {
  try {
    globalThis.localStorage?.setItem(key, value ? '1' : '0');
  } catch {
    /* no storage: the choice lasts until the page is closed */
  }
}
