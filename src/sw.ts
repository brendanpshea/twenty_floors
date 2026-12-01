declare const __BUILD_ID__: string;

/** Register public/sw.js in production builds only (never in dev or tests). Any failure is ignored: the game does not need it. */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const id = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';
  const go = (): void => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js?b=${encodeURIComponent(id)}`).catch(() => {});
  };
  // After load, so it never competes with the game's first requests.
  if (document.readyState === 'complete') go();
  else window.addEventListener('load', go, { once: true });
}
