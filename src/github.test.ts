// How the worker asks GitHub for the pull requests and commits: not before it is switched on, one request at a
// time, at most every 15 minutes, nothing but one search, and only numbers are kept.
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { fakeGitHub, mergedIn, mergesEvery, type FakeGitHub, type Merge } from '../test/fixtures/github'
import type { Runner } from './cli'
import { GITHUB_EVERY_MS, GITHUB_KEY, GitHubFailure, SEARCH, countMerged, findGh, ghFailure, ghRunner, githubReader, normalizeGitHub, pageOf, piecesOf, searchArgs, searchFor, type GitHubReader } from './github'
import { mergedFor, type GitHubStatus } from './merged'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
/** 14 December 2026, 16:20 UTC. */
const NOW = Date.UTC(2026, 11, 14, 16, 20)
/** A pull request about every 50 minutes, for longer than anything looks back. */
const MERGES = mergesEvery(50, NOW - 20 * DAY, NOW + 5 * DAY)

type Kept = Record<string, unknown>
type Desk = {
  reader: GitHubReader
  github: FakeGitHub
  kept: Kept
  told: GitHubStatus[]
  logs: string[]
  clock: number
  gh: Runner | null
  /** Until the count that runs is over. */
  over(): Promise<GitHubStatus>
}
function desk({ merges = MERGES, kept = {}, clock = NOW }: { merges?: readonly Merge[]; kept?: Kept; clock?: number } = {}): Desk {
  const github = fakeGitHub(merges)
  const d: Desk = {
    github,
    kept,
    told: [],
    logs: [],
    clock,
    gh: github.run,
    reader: null as never,
    async over() {
      for (let i = 0; i < 5000; i++) {
        const last = d.told[d.told.length - 1]
        if (last && !last.reading) return last
        await new Promise((go) => setTimeout(go, 0))
      }
      throw new Error('the count did not end')
    }
  }
  d.reader = githubReader({
    gh: () => d.gh,
    now: () => d.clock,
    storage: {
      get: async (key) => (kept[key] === undefined ? null : JSON.parse(JSON.stringify(kept[key]))) as never,
      set: async (key, value) => void (kept[key] = JSON.parse(JSON.stringify(value))),
      delete: async (key) => void delete kept[key]
    },
    done: (status) => void d.told.push(JSON.parse(JSON.stringify(status)) as GitHubStatus),
    log: (line) => void d.logs.push(line)
  })
  return d
}
const both = (merges: readonly Merge[], at: number, days: number) => ({ now: mergedIn(merges, at - days * DAY, at), before: mergedIn(merges, at - 2 * days * DAY, at - days * DAY) })
/** Moves the clock and has the tab ask, as it does each minute while it shows. */
async function later(d: Desk, ms: number): Promise<GitHubStatus> {
  d.clock += ms
  d.told.length = 0
  const status = await d.reader.get()
  return status.reading ? d.over() : status
}

test('it sends one search and nothing else, and asks for no title, link or name', () => {
  assert.equal(searchFor(NOW - DAY, NOW), 'author:@me is:pr is:merged merged:2026-12-13T16:20:00Z..2026-12-14T16:19:59Z')
  assert.deepEqual(searchArgs('x', null), ['api', 'graphql', '-f', `query=${SEARCH}`, '-f', 'q=x'])
  assert.deepEqual(searchArgs('x', 'abc').slice(-2), ['-f', 'after=abc'])
  assert.deepEqual(SEARCH.match(/[A-Za-z]+/g)!.filter((w) => !['q', 'after', 'String', 'type', 'first', 'on'].includes(w)), ['query', 'search', 'query', 'ISSUE', 'issueCount', 'pageInfo', 'hasNextPage', 'endCursor', 'nodes', 'PullRequest', 'commits', 'totalCount'])
})

test('gh is looked for where the shell finds it, then where package managers put it', () => {
  const at = (...paths: string[]) => (path: string) => paths.includes(path)
  assert.equal(findGh({ PATH: '/usr/bin:/opt/tools' }, at('/opt/tools/gh', '/opt/homebrew/bin/gh'), 'darwin'), '/opt/tools/gh')
  assert.equal(findGh({ PATH: '/usr/bin:/bin' }, at('/opt/homebrew/bin/gh'), 'darwin'), '/opt/homebrew/bin/gh')
  assert.equal(findGh({ PATH: '', HOME: '/home/someone' }, at('/home/someone/.local/bin/gh'), 'darwin'), '/home/someone/.local/bin/gh')
  // Nothing from a folder that depends on where Orca was started.
  assert.equal(findGh({ PATH: '.:bin' }, at('./gh', 'bin/gh'), 'darwin'), null)
  assert.equal(findGh({}, () => false, 'darwin'), null)
})

test('why gh failed: not there, not signed in, or no answer, and never in the words of gh', async () => {
  const why = (error: { code?: unknown; killed?: boolean }, stderr = '') => { const f = ghFailure(error, stderr); return [f.why, f.asked] }
  assert.deepEqual(why({ code: 4 }, 'To get started with GitHub CLI, please run: gh auth login'), ['signed-out', false])
  assert.deepEqual(why({ code: 1 }, 'gh: Bad credentials (HTTP 401)'), ['signed-out', true])
  assert.deepEqual(why({ code: 1 }, 'error connecting to api.github.com'), ['no-answer', true])
  assert.deepEqual(why({ code: 'ENOENT' }), ['no-gh', false])
  assert.deepEqual(why({ killed: true }), ['no-answer', true])
  // A stand-in for gh: it says what it was given, and ends as it is told. Without a Node on this computer, Orca runs the
  // tests, and it would open instead.
  if (process.env.ELECTRON_RUN_AS_NODE) return
  const gh = `const { env, argv: [, how, more] } = process
    if (how === 'env') console.log([env.GH_PROMPT_DISABLED, env.GH_TELEMETRY, env.GH_NO_UPDATE_NOTIFIER, env.GH_DEBUG, env.GH_HOST, more].join(' '))
    else console.error('gh: secret-words'), process.exitCode = Number(how)`
  const run = ghRunner(process.execPath, { PATH: process.env.PATH, GH_DEBUG: 'api', GH_HOST: 'github.com' })
  assert.equal(await run(['-e', gh, 'env', '$(id) "x"']), '1 false 1  github.com $(id) "x"\n')
  for (const [code, want] of [['4', 'signed-out'], ['1', 'no-answer']]) {
    const failure = await run(['-e', gh, code]).then(() => null, (e: unknown) => e)
    assert.ok(failure instanceof GitHubFailure && failure.why === want, code)
    assert.ok(!String((failure as Error).stack).includes('secret-words'), (failure as Error).message)
  }
  const gone = await ghRunner(join(tmpdir(), 'bot-trace-has-no-such-gh'), {})(['env']).then(() => null, (e: unknown) => e)
  assert.equal((gone as GitHubFailure).why, 'no-gh')
})

test('an answer that is not whole is none', () => {
  const page = (search: unknown) => JSON.stringify({ data: { search } })
  const pageInfo = { hasNextPage: false, endCursor: null }
  assert.deepEqual(pageOf(page({ issueCount: 2, pageInfo, nodes: [{ commits: { totalCount: 45 } }, { commits: { totalCount: 1 } }] })), { prs: 2, found: { prs: 2, commits: 46 }, next: null })
  // A pull request that gh may not see is counted as missing, not as one without commits.
  assert.deepEqual(pageOf(page({ issueCount: 2, pageInfo, nodes: [null, {}] })).found, { prs: 0, commits: 0 })
  for (const bad of ['', '[]', '{"data":null}', '{"message":"Bad credentials"}', page({ issueCount: 1, nodes: null }), page({ issueCount: '1', nodes: [] }), page({ issueCount: 200, pageInfo: { hasNextPage: true, endCursor: null }, nodes: [] })])
    assert.throws(() => pageOf(bad), (e) => e instanceof GitHubFailure)
})

test('all pages are counted, and a search with over 1,000 is cut in two until each part is whole', async () => {
  const from = NOW - DAY
  for (const minutes of [600, 14.4, 5, 1, 0.5]) {
    const merges = mergesEvery(minutes, from - DAY, NOW + DAY)
    const github = fakeGitHub(merges)
    assert.deepEqual(await countMerged(github.run, from, NOW), mergedIn(merges, from, NOW), `one every ${minutes} minutes`)
    assert.equal(github.most, 1)
  }
  // 1,440 in the day: one search that finds too many, then two halves with 8 pages each.
  const github = fakeGitHub(mergesEvery(1, from, NOW))
  await countMerged(github.run, from, NOW)
  assert.equal(github.calls.length, 1 + 2 * 8)
  // Some that GitHub counts and does not give: no number, rather than one that is too low.
  const part = fakeGitHub(mergesEvery(60, from, NOW))
  await assert.rejects(countMerged(async (args) => (await part.run(args)).replace('{"commits":{"totalCount":1}}', 'null'), from, NOW), /23? of 24 pull requests/)
})

test('the commits of a pull request with more than 250 are left out, and it still counts as merged', async () => {
  const sizes = [250, 251, 3, 2815, 1]
  // One a day, the last of them 2 hours ago.
  const merges = sizes.map((commits, i) => ({ at: NOW - 2 * HOUR - i * DAY, commits }))
  assert.deepEqual(await countMerged(fakeGitHub(merges).run, NOW - 7 * DAY, NOW), { prs: 5, commits: 254 })
  // Through the reader too, and in what it keeps of a day.
  const d = desk({ merges })
  await d.reader.turn(true)
  const { counts } = await d.over()
  assert.deepEqual([counts!['24h'], counts!['7d']], [{ now: { prs: 1, commits: 250 }, before: { prs: 1, commits: 0 } }, { now: { prs: 5, commits: 254 }, before: { prs: 0, commits: 0 } }])
  assert.deepEqual((d.kept[GITHUB_KEY] as { days: Record<string, unknown> }).days['2026-12-13'], [1, 0])
})

test('a period is asked for by day, cut only at its two ends', () => {
  const iso = (from: number, to: number) => piecesOf(from, to).map((p) => p.map((t) => new Date(t).toISOString().slice(5, 16)).join(' '))
  assert.deepEqual(iso(NOW - DAY, NOW), ['12-13T16:20 12-14T00:00', '12-14T00:00 12-14T16:20'])
  assert.equal(iso(NOW - 7 * DAY, NOW).length, 8)
  const midnight = Date.UTC(2026, 11, 14)
  assert.deepEqual(iso(midnight - DAY, midnight), ['12-13T00:00 12-14T00:00'])
})

test('it is off at first: nothing is asked, however long the tab is open', async () => {
  const d = desk()
  for (let i = 0; i < 10; i++) assert.deepEqual(await later(d, 20 * MINUTE), { on: false, reading: false, counts: null, error: null })
  assert.deepEqual([d.github.calls, d.kept, d.logs], [[], {}, []])
})

test('switched on, it counts both periods and the ones before, 24 hours first, one request at a time', async () => {
  const d = desk()
  assert.deepEqual(await d.reader.turn(true), { on: true, reading: true, counts: null, error: null })
  const status = await d.over()
  assert.deepEqual(status, { on: true, reading: false, counts: { at: NOW, '24h': both(MERGES, NOW, 1), '7d': both(MERGES, NOW, 7) }, error: null })
  assert.ok(status.counts!['7d']!.now.prs > 180)
  const first = d.told.find((s) => s.counts)!
  assert.deepEqual([first.reading, first.counts!['24h'], first.counts!['7d']], [true, both(MERGES, NOW, 1), null])
  assert.equal(d.github.most, 1)
  // 24 hours touch 2 days, and so do the 24 before. The 7 days: 6 whole ones and a part, today is known already. The
  // 7 before: 6 whole ones and 2 parts.
  assert.equal(d.github.calls.length, 2 + 2 + 7 + 8)
})

test('only numbers by day are stored, and a day that is over is asked for once', async () => {
  const d = desk()
  await d.reader.turn(true)
  await d.over()
  const kept = d.kept[GITHUB_KEY] as { days: Record<string, [number, number]> }
  assert.deepEqual(Object.keys(d.kept), [GITHUB_KEY])
  assert.deepEqual(Object.keys(kept).sort(), ['askedAt', 'counts', 'days', 'error'])
  assert.equal(Object.keys(kept.days).length, 12)
  for (const [day, numbers] of Object.entries(kept.days)) {
    const from = Date.parse(day)
    assert.deepEqual(numbers, Object.values(mergedIn(MERGES, from, from + DAY)), day)
  }
  assert.match(JSON.stringify(kept), /^[\d\-"{}[\],:a-zA-Z]+$/)
  // 15 minutes on: today, and the days that the ends of the periods cut through, in two parts each.
  d.github.asked.length = 0
  const next = await later(d, GITHUB_EVERY_MS)
  assert.deepEqual(next.counts, { at: d.clock, '24h': both(MERGES, d.clock, 1), '7d': both(MERGES, d.clock, 7) })
  assert.deepEqual(d.github.asked.map((a) => new Date(a.from).toISOString().slice(5, 16)), ['12-13T16:35', '12-14T00:00', '12-12T16:35', '12-13T00:00', '12-07T16:35', '11-30T16:35', '12-07T00:00'])
})

test('it asks at most every 15 minutes, whoever asks it how often, and the next day too', async () => {
  const d = desk()
  await d.reader.turn(true)
  await d.over()
  const times: number[] = []
  let calls = d.github.calls.length
  for (let minute = 1; minute <= 60; minute++) {
    await Promise.all([d.reader.get(), d.reader.get()])
    await later(d, MINUTE)
    if (d.github.calls.length > calls) times.push(minute)
    calls = d.github.calls.length
  }
  assert.deepEqual(times, [15, 30, 45, 60])
  // At 00:30 yesterday is not settled yet; from 01:00 on it is kept. Every number is right all the time.
  for (const at of [Date.UTC(2026, 11, 15, 0, 30), Date.UTC(2026, 11, 15, 1, 0), Date.UTC(2026, 11, 16, 12)]) {
    const status = await later(d, at - d.clock)
    assert.deepEqual(status.counts, { at, '24h': both(MERGES, at, 1), '7d': both(MERGES, at, 7) })
    assert.equal('2026-12-14' in (d.kept[GITHUB_KEY] as { days: object }).days, at >= Date.UTC(2026, 11, 15, 1))
  }
  // What the tab cannot show any more is forgotten.
  await later(d, 30 * DAY)
  const days = Object.keys((d.kept[GITHUB_KEY] as { days: object }).days)
  assert.ok(days.length <= 15 && days.every((day) => day > '2026-12-28'), days.join(' '))
})

test('after a restart it is still on, shows the last numbers, and waits for the rest of the 15 minutes', async () => {
  const d = desk()
  await d.reader.turn(true)
  const before = await d.over()
  const again = desk({ kept: d.kept, clock: NOW + 10 * MINUTE })
  assert.deepEqual(await again.reader.get(), before)
  assert.deepEqual(await again.reader.counts(), before.counts)
  assert.equal(again.github.calls.length, 0)
  await later(again, 5 * MINUTE)
  assert.equal(again.github.calls.length, 7)
})

test('switched off, it forgets everything, asks nothing more, and stays off after a restart', async () => {
  const d = desk()
  await d.reader.turn(true)
  await d.over()
  assert.deepEqual(await d.reader.turn(false), { on: false, reading: false, counts: null, error: null })
  assert.deepEqual([d.kept, await d.reader.counts()], [{}, null])
  const calls = d.github.calls.length
  await later(d, HOUR)
  assert.equal(d.github.calls.length, calls)
  const again = desk({ kept: d.kept })
  assert.equal((await again.reader.get()).on, false)
  // In the middle of a count: the request that runs is the last one, and what it brings is not kept.
  d.github.before = async (call) => { if (call === calls + 3) await d.reader.turn(false) }
  await d.reader.turn(true)
  for (let i = 0; i < 20; i++) await new Promise((go) => setTimeout(go, 1))
  assert.equal(d.github.calls.length, calls + 3)
  assert.deepEqual([d.kept, await d.reader.get()], [{}, { on: false, reading: false, counts: null, error: null }])
  assert.deepEqual(d.logs, [])
})

test('off and on again while it counts: the new count waits for the last request of the old one', async () => {
  const d = desk()
  let turned = false
  d.github.before = async (call) => {
    if (call !== 2 || turned) return
    turned = true
    await d.reader.turn(false)
    await d.reader.turn(true)
    await new Promise((go) => setTimeout(go, 5))
  }
  await d.reader.turn(true)
  for (let i = 0; i < 500 && d.github.calls.length < 21; i++) await new Promise((go) => setTimeout(go, 1))
  const status = await d.over()
  assert.deepEqual([d.github.most, d.github.calls.length], [1, 2 + 19])
  assert.deepEqual(status.counts!['7d'], both(MERGES, NOW, 7))
})

test('without gh or a login GitHub is not asked, so each look tries again, and it counts as soon as it can', async () => {
  const d = desk()
  d.gh = null
  await d.reader.turn(true)
  assert.deepEqual(await d.over(), { on: true, reading: false, counts: null, error: 'no-gh' })
  d.gh = async () => { throw new GitHubFailure('signed-out', false) }
  assert.equal((await later(d, MINUTE)).error, 'signed-out')
  assert.equal((await later(d, MINUTE)).error, 'signed-out')
  assert.deepEqual(d.logs, ['could not count the pull requests: no-gh', 'could not count the pull requests: signed-out'], 'each reason once')
  d.gh = d.github.run
  const status = await later(d, MINUTE)
  assert.deepEqual([status.error, status.counts!['24h']], [null, both(MERGES, d.clock, 1)])
})

test('no answer: the last numbers stay with their time, it tries again after 15 minutes, and nothing counts as 0', async () => {
  const d = desk()
  d.github.before = (call) => { if (call === 5) throw new Error('error connecting to api.github.com') }
  await d.reader.turn(true)
  const half = await d.over()
  // The 24 hours were there already, the 7 days are not known.
  assert.deepEqual([half.error, half.counts?.['24h'], half.counts?.['7d']], ['no-answer', both(MERGES, NOW, 1), null])
  assert.equal(d.logs.length, 1)
  assert.ok(!d.logs[0].includes('api.github.com'), d.logs[0])
  const calls = d.github.calls.length
  assert.equal((await later(d, 14 * MINUTE)).error, 'no-answer')
  assert.equal(d.github.calls.length, calls)
  const whole = await later(d, MINUTE)
  assert.deepEqual([whole.error, whole.counts], [null, { at: d.clock, '24h': both(MERGES, d.clock, 1), '7d': both(MERGES, d.clock, 7) }])
  d.github.before = () => { throw new GitHubFailure('no-answer', true) }
  const old = await later(d, 20 * MINUTE)
  assert.deepEqual([old.error, old.counts], ['no-answer', whole.counts])
})

test('a stored value of another shape switches it off, never on', () => {
  for (const odd of [null, true, 1, 'on', [], {}, { askedAt: 'x', days: {} }, { askedAt: 1 }]) assert.equal(normalizeGitHub(odd), null, JSON.stringify(odd))
  assert.deepEqual(normalizeGitHub({ askedAt: 5, days: { '2026-12-13': [3, 9], '2026-12-12': [1], '2026-12-11': 'x' }, counts: { at: 1 }, error: 'toString', on: false }), { askedAt: 5, days: { '2026-12-13': [3, 9] }, counts: null, error: null })
  const two = { now: { prs: 1, commits: 2 }, before: { prs: 0, commits: 0 } }
  assert.deepEqual(normalizeGitHub({ askedAt: 5, days: {}, counts: { at: 4, '24h': two, '7d': null }, error: 'no-gh' }), { askedAt: 5, days: {}, counts: { at: 4, '24h': two, '7d': null }, error: 'no-gh' })
})

test('what there is to say: with a filter no numbers, and a reason in place of numbers that are not there', () => {
  const two = { now: { prs: 1, commits: 2 }, before: { prs: 0, commits: 0 } }
  const on: GitHubStatus = { on: true, reading: false, counts: { at: 4, '24h': two, '7d': null }, error: null }
  const kinds = (status: GitHubStatus | null) => [mergedFor(status, '24h', false).kind, mergedFor(status, '7d', false).kind, mergedFor(status, '24h', true).kind]
  assert.deepEqual(kinds(null), ['unknown', 'unknown', 'unknown'])
  assert.deepEqual(kinds({ ...on, on: false, counts: null }), ['off', 'off', 'off'])
  assert.deepEqual(kinds(on), ['numbers', 'counting', 'filtered'])
  assert.deepEqual(kinds({ ...on, error: 'no-answer' }), ['numbers', 'failed', 'filtered'])
})
