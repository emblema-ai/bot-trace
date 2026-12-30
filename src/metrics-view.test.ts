// The Metrics tab's HTML, from the made-up mail and items of test/fixtures/report.ts, whose totals
// src/metrics.test.ts works out by hand, and from the made-up numbers of test/demo-metrics.ts.
import { assert, test } from 'orca/testing'
import { NOW, SECRET, ZONE, fakeOrca, type FakeOptions } from '../test/fixtures/report'
import { METRICS_NOW, demoMetrics } from '../test/demo-metrics'
import { readHistory } from './history'
import type { GitHubStatus, MergedCounts } from './merged'
import { metricsData, type MetricsData } from './metrics'
import { NO_METRICS, reportFor, took, type MetricsState } from './metrics-view'
import { DEFAULT_UI, normalizeUi, renderApp, type UiState } from './view'

const WEEK = 7 * 86_400_000
const rows = async (options: FakeOptions = {}): Promise<MetricsData> => {
  const since = NOW - 2 * WEEK
  return metricsData(await readHistory(fakeOrca(options).run, { since, now: NOW, retryWaitMs: 0 }), { now: NOW, since })
}
const tab = (state: Partial<MetricsState>, ui: Partial<UiState> = {}, more: { folds?: string[]; now?: number } = {}) =>
  renderApp({
    answer: null, busy: false, requestError: null, detail: undefined, width: 432, timeZone: ZONE,
    now: more.now ?? NOW + 5 * 60_000, folds: new Set(more.folds ?? []),
    ui: { ...DEFAULT_UI, tab: 'metrics', window: '7d', ...ui }, metrics: { ...NO_METRICS, ...state }
  })
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').replace(/ ([,.])/g, '$1').trim()
/** One group as text. */
const part = (html: string, name: string) => words(new RegExp(`data-metric="${name}">(.*?)</section>`).exec(html)?.[1] ?? '')
const GROUPS = ['answers', 'done', 'load', 'still', 'rest']
const FOLDS = ['metrics answers', 'metrics done', 'metrics load', 'metrics unchanged', 'metrics stuck', 'metrics items', 'metrics how']

test('shut, the tab says what waits, what got done, where the load sits and what stands still, one main number a group', async () => {
  const html = tab({ data: await rows() })
  assert.match(html, /data-tab="metrics" aria-selected="true"[^>]*>Metrics</)
  assert.match(words(html), /read 5m ago/)
  assert.deepEqual([...html.matchAll(/data-metric="(\w+)"/g)].map((m) => m[1]), GROUPS)
  assert.equal(part(html, 'answers'), '1 item waiting for you the oldest for 1d Analyze it Typical wait 1h down from 2h in the 7 days before By day and at night, slowest quarter')
  assert.equal(part(html, 'done'), 'What got done 1 item done was 1 Docs Bot 1 Items done, all bots')
  // Questions only: the handoffs are behind the line below them.
  assert.equal(part(html, 'load'), 'Who gets asked 3 questions between bots Docs Bot 3 Busiest pairs Release Desk → Docs Bot 3 All bots and pairs, first reply, handoffs')
  assert.equal(part(html, 'still'), 'What stands still Unchanged items 2 for over 7 days Stuck workers 3 times in 7 days, 1 still stuck now')
  assert.equal(part(html, 'rest'), 'Items opened and closed How these numbers are counted')
  // One large number in the lead, one for what got done, one in the load, none below; no table, and no number
  // of the period before but for what got done.
  assert.deepEqual([...html.matchAll(/<b class="main[^"]*">(\d+)<\/b>/g)].map((m) => m[1]), ['1', '1', '3'])
  assert.ok(!html.includes('<table'))
  assert.equal([...html.matchAll(/class="was"/g)].length, 1)
  assert.equal([...html.matchAll(/data-action="fold"[^>]* aria-expanded="false"/g)].length, FOLDS.length)
})

test('opened, every number is there beside the period before', async () => {
  const html = tab({ data: await rows() }, {}, { folds: FOLDS })
  assert.equal([...html.matchAll(/aria-expanded="true"/g)].length, FOLDS.length)
  // Answered after 60 and 20 min by day and 510 min at night; the week before, once after 120 min.
  const answers = part(html, 'answers')
  assert.match(answers, /typical wait slowest quarter answers All your answers 1h was 2h over 4h 45m was 2h 3 was 1/)
  assert.match(answers, /Asked by day 40m was 2h over 50m was 2h 2 was 1/)
  assert.match(answers, /Asked at night 8h 30m was – over 8h 30m was – 1 was 0/)
  assert.match(answers, /Waits not in these times Ended by a bot 1 was 0 Ended by you without an answer 1 was 0 Asked then and still open 1 was 0/)
  assert.match(part(html, 'done'), /By the bot an item belongs to Docs Bot 1 was 0 Release Desk 0 was 1 2 more bots with none in these 7 days or in the 7 days before\.$/)
  // Three questions, all to Docs Bot: 100%. Handoffs stand apart and are no part of the share.
  const load = part(html, 'load')
  assert.match(load, /questions share first reply handoffs Docs Bot 3 was 1 100% was 100% 7m was 2m 2 was 1/)
  assert.match(load, /Release Desk 0 was 0 0% was 0% – was – 1 was 0/)
  assert.match(load, /Release Desk → Docs Bot 3 was 1 0 was 0/)
  // Each time beside a stuck worker says it is an estimate.
  const still = part(html, 'still')
  assert.match(still, /times typical, estimated longest, estimated still stuck/)
  assert.match(still, /Usage limit 1 was 0 ≈ 4h was – ≈ 4h was – 0 was 0/)
  const rest = part(html, 'rest')
  assert.match(rest, /Opened \d+ was \d+ Closed 2 was 1 Open now \d+ Of the open ones: /)
  assert.match(rest, /&quot;was&quot; is the number of the 7 days before\. Items done are the ones in the state done, by the time they were closed\. Canceled ones do not count\./)
  assert.match(rest, /Night is 23:00 to 08:00/)
  assert.match(rest, /It may only say &quot;on it&quot;/)
  assert.ok(!html.includes(SECRET))
})

test('every worker still stuck now is counted, whenever it got stuck; the times are of the period', async () => {
  const read = await rows()
  const ago = (days: number, more: Partial<MetricsData['stuck'][number]> = {}) => ({ server: 'Build Box', bot: 'Docs Bot', kind: 'stopped' as const, since: NOW - days * 86_400_000, clearedAt: null, ended: false, ...more })
  // One from the week before, one a day and a half old; of two others one moved on and one ended.
  let stuck = [ago(0.1), ago(1.5), ago(9), ago(9, { clearedAt: NOW - 8 * 86_400_000 }), ago(9, { ended: true })]
  const still = (window: '24h' | '7d', folds: string[] = [], only = {}) => part(tab({ data: { ...read, stuck } }, { window, ...only }, { folds }), 'still')
  assert.match(still('7d'), /Stuck workers 2 times in 7 days, 3 still stuck now$/)
  assert.match(still('24h'), /Stuck workers 1 time in 24 hours, 3 still stuck now$/)
  // Opened, the count is split by when they got stuck.
  assert.match(still('7d', ['metrics stuck']), /Still stuck now, by when they got stuck In these 7 days 2 In the 7 days before 1$/)
  assert.match(still('24h', ['metrics stuck']), /In these 24 hours 1 In the 24 hours before 1 Earlier, up to 14 days ago 1$/)
  // None in either period, and one all the same.
  stuck = [ago(9)]
  assert.match(still('24h', ['metrics stuck']), /Stuck workers 0 times in 24 hours, 1 still stuck now Still stuck now, by when they got stuck Earlier, up to 14 days ago 1$/)
  assert.match(still('24h', [], { bot: 'Test Bench' }), /Stuck workers none$/)
  stuck = [ago(0.1, { ended: true })]
  assert.match(still('24h'), /Stuck workers 1 time in 24 hours$/)
})

test('mail that begins inside a period is remarked beside the numbers it makes unfair', async () => {
  const data = await rows()
  data.servers[0].mailFrom = NOW - 3 * 86_400_000
  const html = tab({ data }, {}, { folds: ['metrics load', 'metrics stuck'] })
  for (const name of ['load', 'still']) assert.match(part(html, name), /Laptop: its mail begins 2026-12-12, inside this period, so the two periods do not compare fairly\./, name)
})

test('each line opens its own part, in its place', async () => {
  const data = await rows()
  for (const fold of FOLDS) {
    const html = tab({ data }, {}, { folds: [fold] })
    assert.equal([...html.matchAll(/class="part"/g)].length, 1, fold)
    assert.match(html, new RegExp(`data-key="${fold}" aria-expanded="true">[^\u0000]*?</button><div class="part">`), fold)
  }
})

test('what got done: five bots as bars, all in the fold; one bot has its number only', () => {
  const data = demoMetrics()
  const done = (ui: Partial<UiState> = {}, more = data) => part(tab({ data: more }, ui, { now: METRICS_NOW }), 'done')
  assert.equal(done(), 'What got done 37 items done was 29 Infra Keeper 7 Docs Bot 6 Data Loader 5 Inbox Sorter 5 Test Bench 4 Items done, all bots')
  assert.match(tab({ data }, {}, { now: METRICS_NOW }), /title="Infra Keeper">Infra Keeper<\/span><span class="track" aria-hidden="true"><i style="width:100\.0%"/)
  assert.equal(done({ bot: 'Docs Bot' }), 'What got done 6 items done was 5')
  assert.match(done({ mac: 'Laptop' }), /^What got done \d+ items? done was \d+ /)
  // Nothing now, some before: the fold has them. Nothing at all: a true zero, and nothing to open.
  const before = data.items.filter((i) => (i.closedAt ?? 0) < METRICS_NOW - WEEK)
  assert.equal(done({}, { ...data, items: before }), 'What got done 0 items done was 29 Items done, all bots')
  assert.equal(done({}, { ...data, items: [] }), 'What got done 0 items done was 0')
  const many = Array.from({ length: 1234 }, (_, i) => ({ ...data.items[0], number: i, status: 'done', closedAt: METRICS_NOW - 5 }))
  assert.match(done({}, { ...data, items: many }), /^What got done 1,234 items done was 0 /)
})

const COUNTS: MergedCounts = { at: METRICS_NOW - 4 * 60_000, '24h': { now: { prs: 1, commits: 45 }, before: { prs: 0, commits: 0 } }, '7d': { now: { prs: 1064, commits: 4480 }, before: { prs: 41, commits: 505 } } }
const github = (status: Partial<GitHubStatus> = {}): GitHubStatus => ({ on: true, reading: false, counts: COUNTS, error: null, ...status })
const ITEMS = '37 items done was 29'
const REST = 'Infra Keeper 7 Docs Bot 6 Data Loader 5 Inbox Sorter 5 Test Bench 4 Items done, all bots'
// Under words on pull requests the bars say what they count.
const BARS = `Items done by bot ${REST}`

test('pull requests and commits: first what the button does, then the numbers, where they come from and the way to stop', () => {
  const html = (status: GitHubStatus | null, ui: Partial<UiState> = {}) => tab({ data: demoMetrics(), github: status }, ui, { now: METRICS_NOW })
  const done = (status: GitHubStatus | null, ui: Partial<UiState> = {}) => part(html(status, ui), 'done')
  // Before the worker answered, and on the tab as a whole, nothing waits for them.
  assert.equal(done(null), `What got done ${ITEMS} ${REST}`)
  const off = github({ on: false, counts: null })
  assert.equal(done(off), `What got done ${ITEMS} Pull requests and commits come from GitHub. If you count them, Bot Trace asks GitHub, with the login of gh on this computer, how many of your pull requests were merged and how many commits are in them, and sends nothing else. Count them ${BARS}`)
  assert.match(html(off), /<button class="btn" data-action="github" data-on="yes">Count them<\/button>/)
  const from = 'Pull requests and commits come from GitHub, asked 4m ago. Stop asking GitHub'
  assert.equal(done(github()), `What got done ${ITEMS} 1,064 pull requests merged was 41 4,480 commits in them was 505 ${from} ${BARS}`)
  assert.match(html(github()), /<button class="quiet" data-action="github" data-on="no">Stop asking GitHub<\/button>/)
  assert.ok(done(github(), { window: '24h' }).includes(`1 pull request merged was 0 45 commits in it was 0 ${from}`))
  assert.match(done(github({ reading: true })), /asked 4m ago and again now\. Stop/)
  assert.equal(done(github({ reading: true, counts: null })), `What got done ${ITEMS} Asking GitHub for the pull requests and commits. The first time can take a minute. Stop asking GitHub ${BARS}`)
  // The 24 hours are there first.
  assert.match(done(github({ reading: true, counts: { ...COUNTS, '7d': null } })), /Asking GitHub/)
})

test('without an answer of GitHub there is one plain sentence and never a 0', () => {
  const done = (status: Partial<GitHubStatus>, ui: Partial<UiState> = {}) => part(tab({ data: demoMetrics(), github: github(status) }, ui, { now: METRICS_NOW }), 'done')
  for (const [error, why] of [
    ['no-gh', 'the command gh of GitHub is not on this computer. Install it and sign in, and Bot Trace counts them.'],
    ['signed-out', 'the command gh is not signed in to GitHub on this computer. Run "gh auth login" in a terminal, and Bot Trace counts them.'],
    ['no-answer', 'GitHub did not give a complete answer. Bot Trace asks again after 15 minutes.']
  ] as const) {
    const said = why.replace(/"/g, '&quot;')
    assert.equal(done({ error, counts: null }), `What got done ${ITEMS} Pull requests and commits are not counted: ${said} Stop asking GitHub ${BARS}`)
    // Numbers from before stay, with their age and the reason.
    assert.ok(done({ error, counts: { ...COUNTS, at: METRICS_NOW - 3 * 3600_000 } }).includes(`1,064 pull requests merged was 41 4,480 commits in them was 505 Pull requests and commits come from GitHub and are from 3h ago: ${said} Stop asking GitHub`))
  }
})

test('with a bot or a server picked nobody can take the pull requests for theirs', () => {
  const done = (status: Partial<GitHubStatus>, ui: Partial<UiState>) => part(tab({ data: demoMetrics(), github: github(status) }, ui, { now: METRICS_NOW }), 'done')
  const left = 'Pull requests and commits are left out here. GitHub does not know which bot made a pull request, so these numbers are for all bots together only. Stop asking GitHub'
  assert.equal(done({}, { bot: 'Docs Bot' }), `What got done 6 items done was 5 ${left}`)
  assert.match(done({ error: 'no-gh', counts: null }, { mac: 'Laptop' }), new RegExp(`^What got done \\d+ items? done was \\d+ ${left} Items done by bot `))
  // Switched off, nobody is asked to switch on what would not show.
  assert.equal(done({ on: false, counts: null }, { bot: 'Docs Bot' }), 'What got done 6 items done was 5')
  // Items that were not read say so; the numbers of GitHub stand on their own.
  const data = { ...demoMetrics(), servers: demoMetrics().servers.map((s) => ({ ...s, items: null })) }
  assert.match(part(tab({ data, github: github() }, {}, { now: METRICS_NOW }), 'done'), /^What got done Not read items done 1,064 pull requests merged was 41 /)
})

test('how these numbers are counted says whose pull requests, which commits, and what their number does not say', () => {
  const how = part(tab({ data: demoMetrics() }, {}, { now: METRICS_NOW, folds: ['metrics how'] }), 'rest')
  for (const words of ['the ones of the account that gh is signed in with on the computer Bot Trace runs on', 'Commits are the ones in those merged pull requests, no others.', 'A pull request with more than 250 commits counts as a release or a sync that carries on work which is already counted, so its commits are left out.', 'says little about how much was done, as one pull request can have 1 or 45.', 'at most every 15 minutes']) assert.ok(how.includes(words), words)
})

test('the typical wait says how it changed', () => {
  const data = demoMetrics()
  const wait = (minutes: number, ago: number) => ({ server: 'Laptop', bot: 'Design Desk', item: 1, asked: METRICS_NOW - ago * 86_400_000, end: METRICS_NOW - ago * 86_400_000 + minutes * 60_000, how: 'answer' as const })
  const typical = (waits: MetricsData['waits']) => /Typical wait .*? (?=By day)/.exec(part(tab({ data: { ...data, waits } }, {}, { now: METRICS_NOW }), 'answers'))?.[0].trim()
  assert.equal(typical([wait(40, 1), wait(20, 8)]), 'Typical wait 40m up from 20m in the 7 days before')
  assert.equal(typical([wait(20, 1), wait(40, 8)]), 'Typical wait 20m down from 40m in the 7 days before')
  assert.equal(typical([wait(20, 1), wait(20, 8)]), 'Typical wait 20m the same as in the 7 days before')
  assert.equal(typical([wait(20, 1)]), 'Typical wait 20m no answers in the 7 days before')
  assert.equal(typical([wait(20, 8)]), 'Typical wait – no answers in these 7 days, was 20m in the 7 days before')
  assert.equal(typical([]), 'Typical wait – no answers in these 7 days, or in the 7 days before')
})

test('the period, server and bot picked on the other tabs count here too', async () => {
  const data = await rows()
  assert.match(part(tab({ data }, { window: '24h' }), 'answers'), /in the 24 hours before/)
  assert.match(part(tab({ data }, { mac: 'Laptop' }, { folds: FOLDS }), 'answers'), /All your answers 20m was – over 20m was – 1 was 0/)
  assert.match(part(tab({ data }, { bot: 'Test Bench' }), 'load'), /^Who gets asked 0 questions between bots All bots and pairs/)
  // One this tab does not know picks nothing, and the filter says so.
  const html = tab({ data }, { mac: 'Old Box', bot: 'Old Bot' })
  assert.match(html, /<option value="all" selected>Every server<\/option>/)
  assert.match(html, /<option value="all" selected>Every bot<\/option>/)
  assert.match(part(html, 'load'), /3 questions/)
})

test('open items without a change unfold by bot, each with Open item', async () => {
  const data = await rows()
  assert.ok(!tab({ data }).includes('data-action="open-item"'))
  const open = tab({ data }, {}, { folds: ['metrics unchanged'] })
  assert.match(part(open, 'still'), /Release Desk 1 on Build Box #48 Automate the tags planned, 15 days unchanged/)
  assert.match(part(open, 'still'), /Test Bench 1 on Build Box #46 Speed up the suite planned, 13 days unchanged/)
  // The fixture's bot ids are names with a space, which Orca's link does not take: no button.
  assert.ok(!open.includes('data-action="open-item"'))
  const demo = tab({ data: demoMetrics() }, {}, { folds: ['metrics unchanged'], now: METRICS_NOW })
  assert.match(demo, /<button class="open-item inline" data-action="open-item" data-key="Build Box:12" title="Open Roadmap Bot&#39;s item 12 in Orca">/)
})

test('the first start says it is reading, and a failed one says why', () => {
  const reading = tab({ reading: true })
  assert.match(words(reading), /Reading the history for the first time\. Bot Trace reads every inbox/)
  assert.match(reading, /data-action="refresh" disabled/)
  const failed = tab({ error: 'Laptop: no <answer>' })
  assert.match(failed, /The last read failed: Laptop: no &lt;answer&gt;/)
  assert.match(failed, /No numbers yet\. Refresh tries again\./)
  assert.ok(!tab({}).includes('data-metric'))
})

test('the last numbers stay while the history is read again, and after a failed read', async () => {
  const data = await rows()
  const html = tab({ data, reading: true, error: null })
  assert.match(words(html), /read 5m ago · reading…/)
  assert.match(part(html, 'load'), /3 questions/)
  const failed = tab({ data, error: 'gone' })
  assert.match(failed, /The last read failed: gone/)
  assert.match(part(failed, 'load'), /3 questions/)
})

test('a server that was not read is named at the top and on every group, with nothing opened', async () => {
  const data = await rows({ spare: true })
  const html = tab({ data })
  assert.match(html, /<div class="callout warn"><b>Spare Box<\/b> was not read: inbox: Spare Box did not answer/)
  for (const name of ['answers', 'done', 'load', 'still']) assert.match(part(html, name), /Spare Box was not read: these numbers are not complete\./, name)
  assert.match(part(html, 'rest'), /Items opened and closed not complete/)
  // The numbers of the servers that were read stand.
  assert.match(part(html, 'load'), /3 questions/)
})

test('what was not read says so, never zero', async () => {
  const html = tab({ data: await rows({ spare: true }) }, { mac: 'Spare Box' }, { folds: FOLDS })
  assert.equal(part(html, 'answers'), 'Waiting for you Not read Analyze it')
  assert.equal(part(html, 'done'), 'What got done Not read items done')
  assert.equal(part(html, 'load'), 'Who gets asked Not read')
  assert.equal(part(html, 'still'), 'What stands still Unchanged items Not read Stuck workers Not read')
  assert.match(part(html, 'rest'), /^Items opened and closed Not read How/)
})

test('nothing found on the servers that were read is not called nothing', async () => {
  assert.match(part(tab({ data: { ...(await rows({ spare: true })), stuck: [] } }), 'still'), /Stuck workers none found$/)
  assert.match(part(tab({ data: { ...(await rows()), stuck: [] } }), 'still'), /Stuck workers none$/)
  assert.match(part(tab({ data: { ...(await rows()), asks: [], mail: [] } }), 'load'), /0 questions between bots None in the 7 days before either\.$/)
})

test('one bot whose items were not read shows them as not read', async () => {
  const data = await rows({ fail: (args) => { if (args[2] === 'list' && args.includes('Test Bench')) throw new Error('busy') } })
  assert.match(part(tab({ data }, { bot: 'Test Bench' }), 'still'), /Unchanged items Not read/)
  assert.match(part(tab({ data }, { bot: 'Test Bench' }), 'rest'), /^Items opened and closed Not read/)
  assert.match(part(tab({ data }, { bot: 'Docs Bot' }), 'still'), /Build Box was not fully read: these numbers are not complete\./)
})

test('five bots and three pairs show, all of them behind a line, and a pair leads to the graph', () => {
  const data = demoMetrics()
  const shut = tab({ data }, {}, { now: METRICS_NOW })
  const open = tab({ data }, {}, { now: METRICS_NOW, folds: ['metrics load'] })
  const pairs = (html: string) => [...html.matchAll(/data-pair="([^"]+)"/g)].map((m) => m[1])
  const load = /data-metric="load">.*?<\/section>/.exec(shut)![0]
  assert.equal([...load.matchAll(/<li><span class="nm"/g)].length, 5)
  assert.deepEqual(pairs(shut), ['Release Desk→Infra Keeper', 'Release Desk→Docs Bot', 'Data Loader→Infra Keeper'])
  assert.equal(new Set(pairs(open)).size, 11)
  // A pair with asks only in the period before has no arrow on the graph: no button.
  const before = { ...data, asks: data.asks.filter((a) => a.at < METRICS_NOW - WEEK || a.from !== 'Release Desk') }
  const html = tab({ data: before }, {}, { now: METRICS_NOW, folds: ['metrics load'] })
  assert.ok(html.includes('Release Desk → Docs Bot'))
  assert.ok(!pairs(html).some((id) => id.startsWith('Release Desk→')))
})

test('titles, names and errors are shown as text', () => {
  const data = demoMetrics()
  const bad = '<img src=x onerror=alert(1)>'
  const item = data.items.find((i) => i.number === 12)!
  item.title = bad
  item.bot = bad
  data.asks[0].from = bad
  data.missing.push({ server: bad, part: 'servers', bot: null, item: null, error: bad })
  const html = tab({ data }, {}, { now: METRICS_NOW, folds: FOLDS })
  assert.ok(!html.includes('<img'))
  assert.ok(html.includes('&lt;img src=x'))
})

test('the tab is remembered, and drawing it again does not count again', () => {
  assert.equal(normalizeUi({ tab: 'metrics' }).tab, 'metrics')
  assert.equal(normalizeUi({ tab: 'other' }).tab, 'graph')
  const data = demoMetrics()
  const f = { mac: 'all', bot: 'all', window: '7d' } as const
  assert.ok(reportFor(data, f, ZONE) === reportFor(data, f, ZONE))
  assert.ok(reportFor(data, f, ZONE) !== reportFor(data, { ...f, window: '24h' }, ZONE))
})

test('times are short', () => {
  assert.deepEqual([null, 0.4, 4.24, 9, 18.4, 60, 190, 1560, 2880].map(took), ['–', '<1m', '4.2m', '9m', '18m', '1h', '3h 10m', '1d 2h', '2d'])
})
