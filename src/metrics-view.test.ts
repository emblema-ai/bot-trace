// The Metrics tab's HTML, from the made-up mail and items of test/fixtures/report.ts, whose totals
// src/metrics.test.ts works out by hand, and from the made-up numbers of test/demo-metrics.ts.
import { assert, test } from 'orca/testing'
import { NOW, SECRET, ZONE, fakeOrca, type FakeOptions } from '../test/fixtures/report'
import { METRICS_NOW, demoMetrics } from '../test/demo-metrics'
import { readHistory } from './history'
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
/** One section as text. */
const part = (html: string, name: string) => words(new RegExp(`data-metric="${name}">(.*?)</section>`).exec(html)?.[1] ?? '')
const SECTIONS = ['answers', 'asked', 'pairs', 'items', 'stuck']

test('the tab: your answers, who gets asked, busiest pairs, items and stuck workers, each beside the period before', async () => {
  const html = tab({ data: await rows() })
  assert.match(html, /data-tab="metrics" aria-selected="true">Metrics</)
  assert.match(words(html), /read 5m ago/)
  assert.deepEqual([...html.matchAll(/data-metric="(\w+)"/g)].map((m) => m[1]).slice(0, 5), SECTIONS)
  assert.match(words(html), /In grey beside each number: the 7 days before\./)
  // Answered after 60 and 20 min by day and 510 min at night; the week before, once after 120 min.
  const answers = part(html, 'answers')
  assert.match(answers, /3 answers \(was 1\)/)
  assert.match(answers, /Typical wait 1h was 2h Slowest quarter over 4h 45m was 2h Waiting now 1 oldest 1d/)
  assert.match(answers, /Asked by day 40m was 2h over 50m was 2h 2 was 1/)
  assert.match(answers, /Asked at night 8h 30m was – over 8h 30m was – 1 was 0/)
  assert.match(answers, /Not in these times: 1 ended by a bot \(was 0\), 1 ended by you without an answer \(was 0\), 1 asked then and still open \(was 0\)\./)
  // Three questions, all to Docs Bot: 100%. Handoffs stand apart and are no part of the share.
  const asked = part(html, 'asked')
  assert.match(asked, /3 questions \(was 1\)/)
  assert.match(asked, /Docs Bot 3 was 1 100% was 100% 7m was 2m 2 was 1/)
  assert.match(asked, /Release Desk 0 was 0 0% was 0% – was – 1 was 0/)
  assert.match(asked, /first reply/)
  assert.match(part(html, 'pairs'), /Release Desk → Docs Bot 3 was 1 0 was 0/)
  assert.match(part(html, 'items'), /Opened \d+ was \d+ Closed 2 was 1 Open now \d+/)
  // Each time beside a stuck worker says it is an estimate.
  const stuck = part(html, 'stuck')
  assert.match(stuck, /times typical, estimated longest, estimated still stuck/)
  assert.match(stuck, /Usage limit 1 was 0 ≈ 4h was – ≈ 4h was – 0 was 0/)
  assert.ok(!html.includes(SECRET))
})

test('the period, server and bot picked on the other tabs count here too', async () => {
  const data = await rows()
  assert.match(words(tab({ data }, { window: '24h' })), /the 24 hours before/)
  assert.match(part(tab({ data }, { mac: 'Laptop' }), 'answers'), /1 answer \(was 0\)/)
  assert.match(part(tab({ data }, { bot: 'Test Bench' }), 'asked'), /0 questions/)
  // One this tab does not know picks nothing, and the filter says so.
  const html = tab({ data }, { mac: 'Old Box', bot: 'Old Bot' })
  assert.match(html, /<option value="all" selected>Every server<\/option>/)
  assert.match(html, /<option value="all" selected>Every bot<\/option>/)
  assert.match(part(html, 'answers'), /3 answers/)
})

test('open items without a change unfold by bot, each with Open item', async () => {
  const data = await rows()
  const shut = tab({ data })
  assert.match(part(shut, 'items'), /2 open, no change for 7 days$/)
  assert.ok(!shut.includes('data-action="open-item"'))
  const open = tab({ data }, {}, { folds: ['metrics unchanged'] })
  assert.match(part(open, 'items'), /Release Desk Build Box · 1 #48 Automate the tags planned · 15 days unchanged/)
  assert.match(part(open, 'items'), /Test Bench Build Box · 1 #46 Speed up the suite planned · 13 days unchanged/)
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
  assert.match(part(html, 'answers'), /3 answers/)
  const failed = tab({ data, error: 'gone' })
  assert.match(failed, /The last read failed: gone/)
  assert.match(part(failed, 'answers'), /3 answers/)
})

test('a server that was not read shows as not read, never as zero', async () => {
  const data = await rows({ spare: true })
  const html = tab({ data })
  assert.match(html, /<div class="callout warn"><b>Spare Box<\/b> was not read: inbox: Spare Box did not answer/)
  for (const name of SECTIONS) assert.match(part(html, name), /Spare Box was not read: these numbers are not complete\./, name)
  // The numbers of the servers that were read stand.
  assert.match(part(html, 'answers'), /3 answers/)
  const only = tab({ data }, { mac: 'Spare Box' })
  for (const name of SECTIONS) assert.match(part(only, name), /^[A-Z][a-z ]+ Not read$/, name)
})

test('nothing found on the servers that were read is not called nothing', async () => {
  const data = { ...(await rows({ spare: true })), stuck: [] }
  assert.match(part(tab({ data }), 'stuck'), /No worker was stuck in either period, as far as was read\./)
  assert.match(part(tab({ data: { ...(await rows()), stuck: [] } }), 'stuck'), /No worker was stuck in either period\.$/)
})

test('one bot whose items were not read shows them as not read', async () => {
  const data = await rows({ fail: (args) => { if (args[2] === 'list' && args.includes('Test Bench')) throw new Error('busy') } })
  assert.equal(part(tab({ data }, { bot: 'Test Bench' }), 'items'), 'Items Not read')
  assert.match(part(tab({ data }, { bot: 'Docs Bot' }), 'items'), /Build Box was not fully read: these numbers are not complete\. Opened/)
})

test('six bots and pairs show, the rest unfold, and a pair leads to the graph', () => {
  const data = demoMetrics()
  const shut = tab({ data }, {}, { now: METRICS_NOW })
  const open = tab({ data }, {}, { now: METRICS_NOW, folds: ['metrics pairs', 'metrics asked', 'metrics how'] })
  const pairs = (html: string) => [...html.matchAll(/data-pair="([^"]+)"/g)].map((m) => m[1])
  assert.equal(pairs(shut).length, 6)
  assert.equal(pairs(open).length, 11)
  assert.equal(pairs(shut)[0], 'Release Desk→Infra Keeper')
  assert.match(open, /A first reply may only say &quot;on it&quot;|A first reply may only say "on it"/)
  // A pair with asks only in the period before has no arrow on the graph: no button.
  const before = { ...data, asks: data.asks.filter((a) => a.at < METRICS_NOW - WEEK || a.from !== 'Release Desk') }
  assert.ok(!pairs(tab({ data: before }, {}, { now: METRICS_NOW, folds: ['metrics pairs'] })).some((id) => id.startsWith('Release Desk→')))
})

test('titles, names and errors are shown as text', () => {
  const data = demoMetrics()
  const bad = '<img src=x onerror=alert(1)>'
  const item = data.items.find((i) => i.number === 12)!
  item.title = bad
  item.bot = bad
  data.asks[0].from = bad
  data.missing.push({ server: bad, part: 'servers', bot: null, item: null, error: bad })
  const html = tab({ data }, {}, { now: METRICS_NOW, folds: ['metrics unchanged', 'metrics pairs'] })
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
