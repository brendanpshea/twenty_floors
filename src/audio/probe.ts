/** Optional telemetry for the headless loudness harness (tools/audio/measure.mjs). A no-op unless a page installs a hook. */
export type ProbeFn = (event: string, data: Record<string, unknown>) => void;

export function probe(event: string, data: Record<string, unknown> = {}): void {
  try {
    (globalThis as { __tfAudioProbe?: ProbeFn }).__tfAudioProbe?.(event, data);
  } catch {
    /* telemetry must never reach the game */
  }
}
