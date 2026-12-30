// Where the picture of right now goes: now.txt and now.json in the folder where Orca keeps this
// plugin's storage. The folder is named after the plugin and not after its version, so an update
// does not move or remove the files; Orca deletes them with the folder when the plugin is removed.
import { readFileSync, readdirSync } from 'node:fs'
import { join, win32 } from 'node:path'
import { writePrivate } from './files'
import { nowText, type Now } from './now'

export const NOW_TEXT = 'now.txt'
export const NOW_JSON = 'now.json'

/**
 * This plugin's own folder in Orca's data (`userData`), or null. Orca does not tell a worker which
 * one it is, and it differs for a plugin loaded from a folder. So it is the one whose storage has
 * `stamp`, the time in what this worker stored last. A check or a test has a stand-in storage: then
 * no folder has it, and nothing is written.
 */
export function ownFolder(userData: string, stamp: number): string | null {
  const all = join(userData, 'plugins-data')
  for (const name of readdirSync(all)) {
    if (!name.endsWith('.bot-trace')) continue
    try {
      if (readFileSync(join(all, name, 'storage.json'), 'utf8').includes(String(stamp))) return join(all, name)
    } catch {
      // No storage there.
    }
  }
  return null
}

/** Where the text will be, until `ownFolder` finds the folder. Only for Windows: the panel, which does not know what
 * it runs on, names the usual place of a Mac. */
export const usualText = (userData: string | undefined, platform: string): string | null =>
  platform === 'win32' && userData ? win32.join(userData, 'plugins-data', 'emblema-ai.bot-trace', NOW_TEXT) : null

export function writeNow(folder: string, now: Now): void {
  writePrivate(join(folder, NOW_JSON), `${JSON.stringify(now, null, 2)}\n`)
  writePrivate(join(folder, NOW_TEXT), nowText(now))
}
