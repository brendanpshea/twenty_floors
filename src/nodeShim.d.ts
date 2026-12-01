// The project carries no @types/node. vite.config.ts runs in Node and tests read asset files from disk: declare just those calls.
declare module 'node:child_process' {
  export function execSync(command: string, options?: { stdio?: unknown[] }): { toString(): string };
}

declare module 'node:fs' {
  export function readdirSync(path: string): string[];
  export function readFileSync(path: string): Uint8Array;
  export function existsSync(path: string | URL): boolean;
  export function statSync(path: string | URL): { size: number };
}
