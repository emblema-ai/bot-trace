// The worker's part of the pull requests and commits in the Metrics tab: it asks GitHub, through the user's own
// `gh` command, how many of their pull requests were merged and how many commits each has. It asks nothing
// before the user presses "Count them", only while that tab asks for it, one request at a time and at most every
// 15 minutes, and sends nothing but the search below. Of the answer it keeps two numbers a day and their sums.
//
// A search gives at most 1,000 pull requests, so it asks day by day (UTC). A day that is over does not change
// any more: it is asked for once. The periods of the tab end now and not at midnight, so the days they cut
// through are asked for in parts, each time anew.
//
// It never touches the login itself: `gh` keeps it, and what `gh` prints about an error is not shown or logged.
import { execFile } from 'node:child_process'
import { win32 } from 'node:path'
import { homeOf, pathFolders, type Runner } from './cli'
import { GITHUB_WHY, MOST_COMMITS, type GitHubError, type GitHubStatus, type Merged, type MergedCounts } from './merged'
import type { Periods } from './metrics'
import type { StorageLike } from './store'

export const GITHUB_EVERY_MS = 15 * 60_000
/** Its presence is the switch: there is nothing under this key while it is off. */
export const GITHUB_KEY = 'github.v1'
const HOUR = 3600_000
const DAY = 24 * HOUR
/** GitHub's search needs a moment to know of a merge, so a day counts as over this long after its end. */
const SETTLED = HOUR
/** As far back as the tab goes: two periods of 7 days. */
const KEEP_DAYS = 15
/** What GitHub gives of one search. */
const MOST = 1000

export const SEARCH =
  'query($q: String!, $after: String) { search(query: $q, type: ISSUE, first: 100, after: $after) { issueCount pageInfo { hasNextPage endCursor } nodes { ... on PullRequest { commits { totalCount } } } } }'

const stamp = (at: number) => `${new Date(at).toISOString().slice(0, 19)}Z`
/** The user's own pull requests merged from `from` until just before `to`. GitHub takes whole seconds, and counts both ends. */
export const searchFor = (from: number, to: number): string => `author:@me is:pr is:merged merged:${stamp(from)}..${stamp(to - 1000)}`
export const searchArgs = (q: string, after: string | null): string[] => ['api', 'graphql', '-f', `query=${SEARCH}`, '-f', `q=${q}`, ...(after === null ? [] : ['-f', `after=${after}`])]

/** `asked`: GitHub may have got a request, so the next one waits. */
export class GitHubFailure extends Error {
  constructor(
    readonly why: GitHubError,
    readonly asked: boolean,
    detail = ''
  ) {
    super(`${why}${detail && ` (${detail})`}`)
  }
}

// ---------------------------------------------------------------------------------------------
// The gh command

/** Orca starts a worker with a short PATH, so it also looks where installers and package managers put `gh`. */
export function findGh(env: Record<string, string | undefined>, exists: (path: string) => boolean, platform: string = process.platform): string | null {
  const [dirs, home] = [pathFolders(env, platform), homeOf(env, platform)]
  if (platform === 'win32') {
    // Its own installer, winget and Scoop. Not that of Chocolatey, which is in the PATH: where it is not installed, any
    // user of the computer could make its folder and put another gh.exe there.
    dirs.push(`${env.SYSTEMDRIVE ?? 'C:'}\\Program Files\\GitHub CLI`)
    if (env.LOCALAPPDATA) dirs.push(win32.join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links'))
    if (home) dirs.push(win32.join(home, 'scoop', 'shims'))
    return dirs.map((dir) => win32.join(dir, 'gh.exe')).find(exists) ?? null
  }
  dirs.push('/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/home/linuxbrew/.linuxbrew/bin', '/snap/bin', ...(home ? [`${home}/.local/bin`, `${home}/bin`] : []))
  return dirs.map((dir) => `${dir}/gh`).find(exists) ?? null
}

/** No question to the user, no look for a newer version, no telemetry of its own, and nothing of the request in its output. */
const QUIET = { GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_NO_EXTENSION_UPDATE_NOTIFIER: '1', GH_TELEMETRY: 'false', NO_COLOR: '1' }
const LOUD = ['GH_DEBUG', 'DEBUG', 'GH_FORCE_TTY', 'ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS']

/** Why `gh` failed. It ends with 4 when it is not signed in, before it asks GitHub anything. */
export function ghFailure(error: { code?: unknown; killed?: boolean }, stderr: string): GitHubFailure {
  if (error.code === 4) return new GitHubFailure('signed-out', false)
  if (error.code === 'ENOENT' || error.code === 'EACCES') return new GitHubFailure('no-gh', false)
  if (/\bHTTP 401\b/.test(stderr)) return new GitHubFailure('signed-out', true, 'login refused')
  return new GitHubFailure('no-answer', true, error.killed ? 'no answer in time' : `gh ended with ${String(error.code ?? 'a signal')}`)
}

export function ghRunner(bin: string, env: Record<string, string | undefined>, timeout = 30_000): Runner {
  const childEnv: Record<string, string> = {}
  for (const [key, value] of Object.entries(env)) if (value !== undefined && !LOUD.includes(key)) childEnv[key] = value
  Object.assign(childEnv, QUIET)
  return (args) =>
    new Promise((resolve, reject) => {
      execFile(bin, [...args], { env: childEnv, maxBuffer: 8 * 1024 * 1024, timeout, windowsHide: true }, (error, stdout, stderr) =>
        error ? reject(ghFailure(error, String(stderr))) : resolve(String(stdout))
      )
    })
}

// ---------------------------------------------------------------------------------------------
// Counting

const plus = (a: Merged, b: Merged): Merged => ({ prs: a.prs + b.prs, commits: a.commits + b.commits })
const NONE: Merged = { prs: 0, commits: 0 }

type Page = { prs: number; found: Merged; next: string | null }
/** One page of a search; it throws when that is not all in the answer. */
export function pageOf(text: string): Page {
  type Answer = { data?: { search?: { issueCount?: unknown; pageInfo?: { hasNextPage?: unknown; endCursor?: unknown }; nodes?: unknown } } }
  let search: NonNullable<Answer['data']>['search']
  try {
    search = (JSON.parse(text) as Answer).data?.search
  } catch {
    // No JSON: no answer.
  }
  const more = search?.pageInfo?.hasNextPage === true
  const next = more ? search?.pageInfo?.endCursor : null
  if (typeof search?.issueCount !== 'number' || !Array.isArray(search.nodes) || (next !== null && typeof next !== 'string') || (more && !next)) throw new GitHubFailure('no-answer', true, 'another answer than expected')
  const commits = search.nodes.map((n: { commits?: { totalCount?: unknown } } | null) => n?.commits?.totalCount).filter((n) => typeof n === 'number')
  return { prs: search.issueCount, found: { prs: commits.length, commits: commits.reduce((sum, n) => sum + (n > MOST_COMMITS ? 0 : n), 0) }, next }
}

/** All pull requests merged from `from` until just before `to`, or an error: never a part of them as if it were all. */
export async function countMerged(ask: Runner, from: number, to: number): Promise<Merged> {
  const q = searchFor(from, to)
  let sum = NONE
  let after: string | null = null
  for (;;) {
    const page: Page = pageOf(await ask(searchArgs(q, after)))
    if (page.prs > MOST && to - from > 1000) {
      const middle = from + Math.ceil((to - from) / 2000) * 1000
      return plus(await countMerged(ask, from, middle), await countMerged(ask, middle, to))
    }
    sum = plus(sum, page.found)
    if (page.next === null || page.next === after) {
      if (sum.prs !== page.prs) throw new GitHubFailure('no-answer', true, `${sum.prs} of ${page.prs} pull requests`)
      return sum
    }
    after = page.next
  }
}

/** The days (UTC) from `from` to `to`, cut where the time begins and ends. */
export function piecesOf(from: number, to: number): [from: number, to: number][] {
  const out: [number, number][] = []
  for (let day = Math.floor(from / DAY) * DAY; day < to; day += DAY) out.push([Math.max(day, from), Math.min(day + DAY, to)])
  return out
}

// ---------------------------------------------------------------------------------------------
// The reader

/** What is stored. `days`: pull requests and commits of each day that is over, by its date, as `Merged` has them. */
type Held = { askedAt: number; days: Record<string, [prs: number, commits: number]>; counts: MergedCounts | null; error: GitHubError | null }

/** What was stored, or null: off. A value of another shape switches it off, never on. */
export function normalizeGitHub(value: unknown): Held | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const v = value as Partial<Held>
  if (typeof v.askedAt !== 'number' || !v.days || typeof v.days !== 'object') return null
  const days = Object.entries(v.days).filter(([, n]) => Array.isArray(n) && n.length === 2 && n.every((x) => typeof x === 'number'))
  const both = (p: Periods<Merged> | null | undefined) => [p?.now, p?.before].every((m) => typeof m?.prs === 'number' && typeof m.commits === 'number')
  const { counts } = v
  return {
    askedAt: v.askedAt,
    days: Object.fromEntries(days),
    counts: typeof counts?.at === 'number' && both(counts['24h']) ? { at: counts.at, '24h': counts['24h'], '7d': both(counts['7d']) ? counts['7d'] : null } : null,
    error: v.error && Object.keys(GITHUB_WHY).includes(v.error) ? v.error : null
  }
}

export type GitHubReader = {
  /** Where the numbers stand, at once. Asks GitHub when it is switched on and the last time is long enough ago. */
  get(): Promise<GitHubStatus>
  /** On: asks at once. Off: forgets all of it, and a count that runs stops after the request it is in. */
  turn(on: boolean): Promise<GitHubStatus>
  /** The last numbers, without asking. */
  counts(): Promise<MergedCounts | null>
}

export function githubReader(on: {
  /** Looked for each time, as it may be installed meanwhile. */
  gh(): Runner | null
  now(): number
  storage: StorageLike
  done(status: GitHubStatus): void
  log(line: string): void
}): GitHubReader {
  /** Null: off. Undefined: the storage was not looked at yet. */
  let held: Held | null | undefined
  let reading: Held | null = null
  /** The read before, so that a new one after off and on waits for its last request. */
  let before: Promise<void> = Promise.resolve()

  const status = (): GitHubStatus => ({ on: !!held, reading: !!held && reading === held, counts: held?.counts ?? null, error: held?.error ?? null })

  async function known(): Promise<Held | null> {
    if (held === undefined) {
      const stored = normalizeGitHub(await on.storage.get(GITHUB_KEY))
      if (held === undefined) held = stored
    }
    return held
  }

  async function count(mine: Held, at: number): Promise<void> {
    const run = on.gh()
    if (!run) throw new GitHubFailure('no-gh', false)
    const ask: Runner = (args) => {
      if (held !== mine) throw new GitHubFailure('no-answer', false, 'switched off')
      return run(args)
    }
    const parts = new Map<string, Merged>()
    const between = async (from: number, to: number): Promise<Merged> => {
      let sum = NONE
      for (const [a, b] of piecesOf(from, to)) {
        const day = b - a === DAY && b + SETTLED <= at ? stamp(a).slice(0, 10) : null
        const kept = day === null ? undefined : mine.days[day]
        const key = `${a} ${b}`
        const part = kept ? { prs: kept[0], commits: kept[1] } : (parts.get(key) ?? (await countMerged(ask, a, b)))
        if (day === null) parts.set(key, part)
        else mine.days[day] = [part.prs, part.commits]
        sum = plus(sum, part)
      }
      return sum
    }
    const period = async (days: number): Promise<Periods<Merged>> => ({ now: await between(at - days * DAY, at), before: await between(at - 2 * days * DAY, at - days * DAY) })
    const day = await period(1)
    // The first time, 7 days take a while: the 24 hours show already.
    if (!mine.counts) {
      mine.counts = { at, '24h': day, '7d': null }
      if (held === mine) on.done(status())
    }
    mine.counts = { at, '24h': day, '7d': await period(7) }
  }

  async function read(mine: Held): Promise<void> {
    if (held !== mine) return
    const at = Math.floor(on.now() / 1000) * 1000
    const askedBefore = mine.askedAt
    mine.askedAt = at
    let error: GitHubError | null = null
    try {
      await count(mine, at)
    } catch (err) {
      const failure = err instanceof GitHubFailure ? err : new GitHubFailure('no-answer', true)
      error = failure.why
      if (!failure.asked) mine.askedAt = askedBefore
      if (held === mine && mine.error !== error) on.log(`could not count the pull requests: ${failure.message}`)
    }
    if (reading === mine) reading = null
    if (held !== mine) return
    mine.error = error
    const oldest = stamp(at - KEEP_DAYS * DAY).slice(0, 10)
    for (const day of Object.keys(mine.days)) if (day < oldest) delete mine.days[day]
    await keep(mine)
    if (held === mine) on.done(status())
  }

  async function keep(mine: Held): Promise<void> {
    try {
      await on.storage.set(GITHUB_KEY, mine as never)
      // Switched off while it was written: it must not be on again after a restart.
      if (!held) await forget()
    } catch (err) {
      on.log(`could not store the pull requests: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  async function forget(): Promise<void> {
    try {
      await on.storage.delete?.(GITHUB_KEY)
    } catch {
      await on.storage.set(GITHUB_KEY, null as never)
    }
  }

  function start(mine: Held): void {
    reading = mine
    before = before.then(() => read(mine))
  }

  return {
    async get() {
      const mine = await known()
      if (mine && reading !== mine && Math.abs(on.now() - mine.askedAt) >= GITHUB_EVERY_MS) start(mine)
      return status()
    },
    async turn(to) {
      const now = await known()
      if (to && !now) {
        const mine: Held = { askedAt: 0, days: {}, counts: null, error: null }
        held = mine
        await keep(mine)
        if (held === mine) start(mine)
      } else if (!to) {
        held = null
        await forget()
      }
      on.done(status())
      return status()
    },
    async counts() {
      return (await known())?.counts ?? null
    }
  }
}
