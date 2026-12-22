// How the worker reads the history for the Metrics tab: only when asked, once at a time, only what
// changed, beside the other passes, and without a text of a message or an item in storage.
import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import { NOW, SECRET, ZONE, fakeOrca } from '../test/fixtures/report'
import { LIVE_NOW, LIVE_SECRET, liveSizeOrca } from '../test/live-size'
import { READ_COMMANDS, type Runner } from './cli'
import { HISTORY_COMMANDS, readHistory } from './history'
import { buildReport, metricsData, type MetricsData } from './metrics'
import { METRICS_BACK_MS, METRICS_OLD_MS, METRICS_READS_AT_ONCE } from './metrics-reader'
import { NIGHT, NO_METRICS, reportFor } from './metrics-view'
import type { MetricsStatus } from './protocol'
import { METRICS_KEY, STORAGE_VALUE_MAX, readMetrics, storedBytes } from './store'
import { DEFAULT_UI, renderApp } from './view'
import * as main from './worker'

let worker: TestWorker | undefined
let clock = NOW
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  main.configure({})
})

async function start(run: Runner, more: { urls?: string[]; host?: ReturnType<typeof mockHost>; at?: number } = {}): Promise<TestWorker> {
  clock = more.at ?? NOW
  main.configure({ runner: run, now: () => clock, timer: false, retryWaitMs: 0, openUrl: async (url) => void more.urls?.push(url) })
  worker = await mountWorker(main, { host: more.host ?? mockHost() })
  return worker
}
const updates = (w: TestWorker) => w.posts.filter((p) => p.event === 'metrics.updated').map((p) => p.payload as MetricsStatus)
/** Waits until as many reads are over. */
async function reads(w: TestWorker, n: number): Promise<MetricsStatus> {
  for (let i = 0; updates(w).length < n; i++) {
    if (i > 2000) throw new Error('the read did not end')
    await new Promise((go) => setTimeout(go, 1))
  }
  return updates(w)[n - 1]
}
const stored = async (w: TestWorker): Promise<MetricsData> => {
  const storage = w.host.data().storage
  const data = await readMetrics({ get: async (key) => storage[key] ?? null, set: async () => undefined })
  assert.ok(data)
  return data
}
const isHistory = (c: readonly string[]) => c.join(' ').startsWith('bot item show') || c.includes('--all') || c.includes('100000')

test('the history is read when the tab asks, never by the other passes', async () => {
  const { run, calls } = fakeOrca()
  const w = await start(run)
  await w.request('trace.list')
  await w.request('panel.seen', { visible: true })
  for (let minute = 1; minute <= 25; minute++) {
    clock = NOW + minute * 60_000
    await main.runDuePass()
    if (minute % 5 === 0) await w.request('trace.refresh')
  }
  assert.deepEqual(calls.filter(isHistory), [])
  // It answers at once, before there is anything to show.
  assert.deepEqual(await w.request('metrics.get'), { readAt: null, reading: true, error: null })
  assert.deepEqual(await reads(w, 1), { readAt: clock, reading: false, error: null })
  assert.ok(calls.some(isHistory))
})

test('the tab counts what the report command counts for the same moment', async () => {
  const w = await start(fakeOrca().run)
  await w.request('metrics.get')
  await reads(w, 1)
  for (const [window, days] of [['24h', 1], ['7d', 7]] as const) {
    const since = NOW - 2 * days * 86_400_000
    const history = await readHistory(fakeOrca().run, { since, now: NOW, retryWaitMs: 0 })
    const { servers, ...report } = buildReport(metricsData(history, { now: NOW, since }), { days, night: NIGHT, timeZone: ZONE })
    const { servers: _, ...shown } = reportFor(await stored(w), { mac: 'all', bot: 'all', window }, ZONE)
    assert.ok(servers.length === 2)
    assert.deepEqual(shown, report)
  }
})

test('only read commands run, few at a time, and no text of a message or item is stored', async () => {
  const { run, calls } = fakeOrca()
  let running = 0
  let most = 0
  const w = await start(async (args) => {
    most = Math.max(most, ++running)
    await new Promise((go) => setTimeout(go, 1))
    running--
    return run(args)
  })
  await w.request('metrics.get')
  await reads(w, 1)
  const known = [['environment', 'list', '--json'], ...Object.values(READ_COMMANDS), ...Object.values(HISTORY_COMMANDS)]
  for (const call of calls) assert.ok(known.some((command) => command.every((arg, i) => call[i] === arg)), call.join(' '))
  assert.ok(most <= METRICS_READS_AT_ONCE, `${most} at once`)
  const text = JSON.stringify(w.host.data().storage)
  assert.ok(text.includes('Speed up the suite'), 'titles are stored')
  assert.ok(!text.includes(SECRET))
  assert.ok(!text.includes('Is the changelog final?'), 'subjects are not')
})

test('a later read opens only the items that changed, and waits until the numbers are old', async () => {
  const { run, calls } = fakeOrca()
  let touched = 0
  const w = await start(async (args) => {
    const out = await run(args)
    return touched && args.includes('--all') ? out.replace(new RegExp(`("number":42,.*?"updatedAt":)\\d+`), `$1${touched}`) : out
  })
  await w.request('metrics.get')
  await reads(w, 1)
  const opened = () => calls.filter((c) => c[2] === 'show').map((c) => c[4])
  assert.ok(opened().length > 5)

  clock = NOW + METRICS_OLD_MS - 1
  assert.equal((await w.request('metrics.get')).reading, false)
  calls.length = 0
  clock = NOW + METRICS_OLD_MS
  assert.deepEqual(await w.request('metrics.get'), { readAt: NOW, reading: true, error: null })
  // Asked again while it reads: still one read.
  await w.request('metrics.refresh')
  await reads(w, 2)
  assert.deepEqual(opened(), [])
  assert.equal(calls.filter((c) => c[1] === 'inbox').length, 2)

  touched = NOW + 1000
  await w.request('metrics.refresh')
  await reads(w, 3)
  assert.deepEqual(opened(), ['42'])
})

test('a restarted worker answers with the stored numbers and does not read again while they are fresh', async () => {
  const host = mockHost()
  const first = await start(fakeOrca().run, { host })
  await first.request('metrics.get')
  await reads(first, 1)
  await first.deactivate()
  const { run, calls } = fakeOrca()
  const w = await start(run, { host, at: NOW + 60_000 })
  assert.deepEqual(await w.request('metrics.get'), { readAt: NOW, reading: false, error: null })
  assert.deepEqual(calls, [])
})

test('an unreachable server is not read, and the others are', async () => {
  const w = await start(fakeOrca({ spare: true }).run)
  await w.request('metrics.get')
  assert.equal((await reads(w, 1)).error, null)
  const { servers, missing } = await stored(w)
  assert.deepEqual(servers.map((s) => [s.server, s.read, s.messages === null, s.items === null]), [['Laptop', 'all', false, false], ['Build Box', 'all', false, false], ['Spare Box', 'nothing', true, true]])
  assert.ok(missing.every((m) => m.server === 'Spare Box'))
})

test('when nothing can be read the last numbers stay, the reason shows, and it does not try again at once', async () => {
  let down = false
  const { run, calls } = fakeOrca({ fail: () => { if (down) throw new Error('no answer') } })
  const w = await start(run)
  await w.request('metrics.get')
  await reads(w, 1)
  down = true
  clock = NOW + METRICS_OLD_MS
  await w.request('metrics.get')
  const after = await reads(w, 2)
  assert.equal(after.readAt, NOW)
  assert.match(after.error ?? '', /no answer/)
  assert.equal((await stored(w)).readAt, NOW)
  calls.length = 0
  clock += 60_000
  assert.equal((await w.request('metrics.get')).reading, false)
  assert.deepEqual(calls, [])
  // Refresh tries, and good numbers clear the error.
  down = false
  await w.request('metrics.refresh')
  assert.deepEqual(await reads(w, 3), { readAt: clock, reading: false, error: null })
})

test('the other tabs answer while the history is read', async () => {
  const { run } = fakeOrca()
  let release: () => void = () => undefined
  const held = new Promise<void>((go) => (release = go))
  const w = await start(async (args) => {
    if (isHistory(args)) await held
    return run(args)
  })
  assert.equal((await w.request('metrics.get')).reading, true)
  assert.ok((await w.request('trace.list')).snapshot)
  assert.ok((await w.request('trace.refresh')).snapshot)
  assert.equal(updates(w).length, 0)
  release()
  await reads(w, 1)
})

test('Open item opens an open item of the metrics on its bot, and nothing else', async () => {
  const { run } = fakeOrca()
  const urls: string[] = []
  const w = await start(async (args) => (await run(args)).replaceAll('"id":"Test Bench"', '"id":"test-bench"'), { urls })
  await w.request('metrics.get')
  await reads(w, 1)
  assert.deepEqual(await w.request('item.open', { key: 'Build Box:46' }), { ok: true, key: 'Build Box:46', bot: 'Test Bench', mac: 'Build Box', number: 46 })
  assert.deepEqual(urls, ['orca://bot/test-bench?botItem=46'])
  // A closed item, one on another server, and one of a bot whose id Orca's link does not take.
  for (const key of ['Build Box:43', 'Laptop:46', 'Build Box:48', 'Build Box:999']) assert.equal((await w.request('item.open', { key })).ok, false, key)
  assert.equal(urls.length, 1)
})

test('numbers as big as real ones are stored in parts under the limit, and drawn quickly', async () => {
  const { run } = liveSizeOrca()
  const w = await start(run, { at: LIVE_NOW })
  await w.request('metrics.get')
  assert.equal((await reads(w, 1)).error, null)
  const storage = w.host.data().storage
  const keys = Object.keys(storage).filter((key) => key.startsWith(METRICS_KEY))
  assert.ok(keys.length >= 3, keys.join(' '))
  for (const key of keys) assert.ok(storedBytes(storage[key]) < STORAGE_VALUE_MAX, key)
  assert.ok(!JSON.stringify(storage).includes(LIVE_SECRET))
  const data = await stored(w)
  assert.equal(data.servers.reduce((n, s) => n + (s.messages ?? 0), 0), 9000)
  assert.equal(data.servers.reduce((n, s) => n + (s.items ?? 0), 0), 800)
  assert.equal(data.since, LIVE_NOW - METRICS_BACK_MS)
  assert.ok(data.asks.length > 400 && data.waits.length > 500, `${data.asks.length} asks, ${data.waits.length} waits`)
  const begin = Date.now()
  const html = renderApp({
    answer: null, busy: false, requestError: null, detail: undefined, now: LIVE_NOW, width: 432, timeZone: ZONE,
    ui: { ...DEFAULT_UI, tab: 'metrics', window: '7d' }, folds: new Set(['metrics asked', 'metrics pairs', 'metrics unchanged']), metrics: { ...NO_METRICS, data }
  })
  assert.ok(Date.now() - begin < 1500, `${Date.now() - begin} ms`)
  assert.ok(html.includes('データ移行'), 'long titles in many scripts come back whole')
})
