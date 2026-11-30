// Test-only additions to the minimal node:fs shim in src/game/testing/nodeShim.d.ts.
declare module 'node:fs' {
  export function readFileSync(path: URL | string): Uint8Array;
  export function readdirSync(path: URL | string): string[];
}
