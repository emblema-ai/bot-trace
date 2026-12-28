// A made-up GitHub behind a made-up `gh`, for the tests of the pull requests and commits: it knows when each pull
// request was merged and how many commits it has, and answers the one search Bot Trace sends, in pages of 100 and
// never more than 1,000 of them. Nothing here ever runs a command or reaches GitHub.
import type { Runner } from '../../src/cli'
import type { Merged } from '../../src/merged'

export type Merge = { at: number; commits: number }

/** Pull requests merged every `minutes`, from `from` until just before `to`: 1 to 7 commits each. */
export const mergesEvery = (minutes: number, from: number, to: number): Merge[] =>
  Array.from({ length: Math.ceil((to - from) / (minutes * 60_000)) }, (_, i) => ({ at: from + i * minutes * 60_000, commits: 1 + ((i * 5) % 7) }))

/** What there is to count from `from` until just before `to`: of one with over 250 commits only that it was merged. */
export const mergedIn = (merges: readonly Merge[], from: number, to: number): Merged => {
  const some = merges.filter((m) => m.at >= from && m.at < to)
  return { prs: some.length, commits: some.reduce((sum, m) => sum + (m.commits > 250 ? 0 : m.commits), 0) }
}

export type FakeGitHub = {
  merges: readonly Merge[]
  run: Runner
  /** The arguments of each call, and the period each asked for. */
  calls: string[][]
  asked: { from: number; to: number; page: number }[]
  /** The most that ran at the same time. */
  most: number
  /** Before a call is answered: it may throw, or wait. */
  before?: (call: number) => void | Promise<void>
}

export function fakeGitHub(merges: readonly Merge[]): FakeGitHub {
  let running = 0
  const github: FakeGitHub = {
    merges,
    calls: [],
    asked: [],
    most: 0,
    run: async (args) => {
      github.calls.push([...args])
      running++
      github.most = Math.max(github.most, running)
      try {
        const fields = new Map(args.flatMap((a, i) => (args[i - 1] === '-f' ? [[a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)] as const] : [])))
        const period = / merged:(\S+)\.\.(\S+)$/.exec(fields.get('q') ?? '')
        if (args[0] !== 'api' || args[1] !== 'graphql' || !period) throw new Error('not the search')
        // GitHub counts both ends, in whole seconds.
        const [from, to] = [Date.parse(period[1]), Date.parse(period[2]) + 1000]
        const page = Number(fields.get('after') ?? 0)
        github.asked.push({ from, to, page })
        await Promise.resolve()
        await github.before?.(github.calls.length)
        const all = merges.filter((m) => m.at >= from && m.at < to)
        const shown = all.slice(0, 1000).slice(page * 100, page * 100 + 100)
        const more = Math.min(all.length, 1000) > page * 100 + 100
        return JSON.stringify({
          data: { search: { issueCount: all.length, pageInfo: { hasNextPage: more, endCursor: more ? String(page + 1) : null }, nodes: shown.map((m) => ({ commits: { totalCount: m.commits } })) } }
        })
      } finally {
        running--
      }
    }
  }
  return github
}
