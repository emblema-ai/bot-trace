// The metrics report's command line, and where and how it may write.
import { existsSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

export const USAGE = `bun tools/report.ts [--days <n>] [--json] [--night <from>-<to>] [--skip <server>] [--out <path>]

Counts how your Orca bots work together and wait on you, in the last days and in as many days
before them. It only reads, through the orca CLI, on this Orca and its paired servers.

  --days <n>            Length of each period in days, 1 to 90 (default 7)
  --json                Print JSON, with every ask listed, instead of the short text
  --night <from>-<to>   Hours that count as night, by this computer's clock (default 23-8)
  --skip <server>       Leave out a server, by name or id; "This Orca" is this one. Repeatable
  --out <path>          Write <path>.json and <path>.txt from one read, and print only their paths
  --help                Show this

The report holds the real names of your bots, subjects and item titles: keep it out of any
repository. --out refuses a path inside one.
`

export type Args = { days: number; json: boolean; night: { from: number; to: number }; skip: string[]; out: string | null; help: boolean }

export function parseArgs(argv: readonly string[]): Args {
  const args: Args = { days: 7, json: false, night: { from: 23, to: 8 }, skip: [], out: null, help: false }
  const rest = [...argv]
  const value = (flag: string): string => {
    const next = rest.shift()
    if (next === undefined || next === '' || next.startsWith('--')) throw new Error(`${flag} needs a value.`)
    return next
  }
  for (let flag = rest.shift(); flag !== undefined; flag = rest.shift()) {
    if (flag === '--json') args.json = true
    else if (flag === '--help') args.help = true
    else if (flag === '--skip') args.skip.push(value(flag))
    else if (flag === '--out') args.out = value(flag)
    else if (flag === '--days') {
      const days = value(flag)
      if (!/^\d{1,2}$/.test(days) || Number(days) < 1 || Number(days) > 90) throw new Error('--days takes a whole number from 1 to 90.')
      args.days = Number(days)
    } else if (flag === '--night') {
      const hours = /^(\d{1,2})-(\d{1,2})$/.exec(value(flag))
      if (!hours || Number(hours[1]) > 23 || Number(hours[2]) > 23 || Number(hours[1]) === Number(hours[2])) throw new Error('--night takes two different hours from 0 to 23, such as 23-8.')
      args.night = { from: Number(hours[1]), to: Number(hours[2]) }
    } else throw new Error(`Unknown option ${flag}.`)
  }
  return args
}

/** The git repository a file at `path` would be in, or null. Links in its folder are followed. */
export function repositoryOf(path: string): string | null {
  const folder = dirname(resolve(path))
  if (!existsSync(folder)) throw new Error(`There is no folder ${folder}.`)
  for (let at = realpathSync(folder); ; at = dirname(at)) {
    if (existsSync(join(at, '.git'))) return at
    if (dirname(at) === at) return null
  }
}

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
