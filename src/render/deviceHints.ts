import type { DeviceHints } from '../game/quality';

/** Read what the browser says about the device. Every piece is optional and any failure just leaves it out. */
export function readDeviceHints(): DeviceHints {
  const hints: DeviceHints = {};
  try {
    const nav = navigator as Navigator & { deviceMemory?: number };
    if (typeof nav.deviceMemory === 'number') hints.deviceMemory = nav.deviceMemory;
    if (typeof nav.hardwareConcurrency === 'number') hints.hardwareConcurrency = nav.hardwareConcurrency;
  } catch {
    /* ignore */
  }
  try {
    hints.coarsePointer = window.matchMedia('(pointer: coarse)').matches;
    const short = Math.min(window.screen.width, window.screen.height);
    if (short > 0) hints.screenShort = short;
  } catch {
    /* ignore */
  }
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null;
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    if (gl && ext) {
      const name = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
      if (typeof name === 'string') hints.gpu = name;
    }
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    /* ignore */
  }
  return hints;
}
