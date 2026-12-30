// How Bot Trace writes a file: the metrics report (tools/report.ts) and the picture of right now.
import { renameSync, rmSync, writeFileSync } from 'node:fs'

/** Windows does not replace a file that a reader or a virus scanner has open, which takes them moments. So it is tried
 * again after so many ms, half a second in all. */
const WAITS = [10, 50, 150, 300]
const IN_USE = ['EPERM', 'EACCES', 'EBUSY']

/**
 * Writes a file only this user can read. It goes to a new file first, which then takes the place of
 * whatever is at `path`: an old file's wider permissions do not stay, and a link is replaced, not
 * followed to where it points. Windows knows no such mode: there a file has the rights of its folder.
 */
export function writePrivate(path: string, text: string, platform: string = process.platform, rename: typeof renameSync = renameSync): void {
  const fresh = `${path}.${crypto.randomUUID()}.tmp`
  try {
    writeFileSync(fresh, text, { mode: 0o600, flag: 'wx' })
    for (const wait of [...(platform === 'win32' ? WAITS : []), null]) {
      try {
        return rename(fresh, path)
      } catch (error) {
        if (wait === null || !IN_USE.includes(String((error as { code?: unknown }).code))) throw error
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait)
      }
    }
  } catch (error) {
    rmSync(fresh, { force: true })
    throw error
  }
}
