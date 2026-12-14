// The few Node APIs the worker uses. Orca's plugin typings do not include Node's, and the plugin
// has no package.json to pull in @types/node.
declare module 'node:child_process' {
  export function execFile(
    file: string,
    args: string[],
    options: {
      env?: Record<string, string>
      maxBuffer?: number
      timeout?: number
      windowsHide?: boolean
    },
    callback: (error: (Error & { code?: unknown }) | null, stdout: string, stderr: string) => void
  ): unknown
}

declare module 'node:fs' {
  export const constants: { X_OK: number }
  export function accessSync(path: string, mode?: number): void
}

declare const process: {
  execPath: string
  env: Record<string, string | undefined>
  platform: string
}
