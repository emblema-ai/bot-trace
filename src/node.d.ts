// The few Node APIs the worker and tools/ use. Orca's plugin typings do not include Node's, and the plugin
// has no package.json to pull in @types/node.
declare module 'node:child_process' {
  export function spawn(
    file: string,
    args: string[],
    options: { env?: Record<string, string>; stdio?: 'ignore'; detached?: boolean }
  ): {
    on(event: 'error', heard: (error: Error & { code?: unknown }) => void): void
    on(event: 'exit', heard: (code: number | null) => void): void
    unref(): void
  }
  export function execFile(
    file: string,
    args: string[],
    options: {
      env?: Record<string, string>
      maxBuffer?: number
      timeout?: number
      windowsHide?: boolean
    },
    callback: (error: (Error & { code?: unknown; killed?: boolean; signal?: string | null }) | null, stdout: string, stderr: string) => void
  ): unknown
}

declare module 'node:fs' {
  export const constants: { X_OK: number }
  export function accessSync(path: string, mode?: number): void
  export function existsSync(path: string): boolean
  export function realpathSync(path: string): string
  export function mkdirSync(path: string, options?: { recursive?: boolean }): void
  export function mkdtempSync(prefix: string): string
  export function readFileSync(path: string | URL, encoding: 'utf8'): string
  export function renameSync(from: string, to: string): void
  export function rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void
  export function statSync(path: string): { mode: number }
  export function statfsSync(path: string): { bsize: number; blocks: number; bavail: number }
  export function lstatSync(path: string): { isSymbolicLink(): boolean }
  export function readdirSync(path: string | URL): string[]
  export function symlinkSync(target: string, path: string): void
  export function writeFileSync(path: string | URL, text: string, options?: { mode?: number; flag?: string }): void
}

declare module 'node:os' {
  export function cpus(): { times: { user: number; nice: number; sys: number; idle: number; irq: number } }[]
  export function tmpdir(): string
  export function uptime(): number
}

declare module 'node:path' {
  export function basename(path: string): string
  export function dirname(path: string): string
  export function join(...parts: string[]): string
  export function resolve(...parts: string[]): string
  export const win32: { dirname(path: string): string; join(...parts: string[]): string }
}

declare const process: {
  execPath: string
  env: Record<string, string | undefined>
  platform: string
  argv: string[]
  exitCode?: number
  stdout: { write(text: string): unknown }
  stderr: { write(text: string): unknown }
}
