import { defineConfig } from 'vitest/config';
import { execSync } from 'node:child_process';

/** Identifies this build: the git hash, else the build time. Names the service worker's asset cache. */
function buildId(): string {
  try {
    return execSync('git rev-parse --short=10 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || String(Date.now());
  } catch {
    return String(Date.now());
  }
}

// `base: './'` keeps asset URLs relative so the build works under any
// GitHub Pages project path (https://user.github.io/<repo>/).
export default defineConfig({
  base: './',
  define: { __BUILD_ID__: JSON.stringify(buildId()) },
  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 900,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // The generator and balance sweeps build hundreds of floors per test; on a
    // slow or busy machine the longest take minutes without anything being wrong. This only stops a hung test.
    testTimeout: 600_000,
  },
});
