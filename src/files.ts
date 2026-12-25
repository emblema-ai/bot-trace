// How Bot Trace writes a file: the metrics report (tools/report.ts) and the picture of right now.
import { renameSync, rmSync, writeFileSync } from 'node:fs'

/**
 * Writes a file only this user can read. It goes to a new file first, which then takes the place of
 * whatever is at `path`: an old file's wider permissions do not stay, and a link is replaced, not
 * followed to where it points.
 */
export function writePrivate(path: string, text: string): void {
  const fresh = `${path}.${crypto.randomUUID()}.tmp`
  try {
    writeFileSync(fresh, text, { mode: 0o600, flag: 'wx' })
    renameSync(fresh, path)
  } catch (error) {
    rmSync(fresh, { force: true })
    throw error
  }
}
