// The way from the worker to the panel with more mail than Orca takes in one answer: everything goes in pieces that
// Orca takes, comes back equal, and where even that would be too much the newest part goes and says so.
import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import { LAPTOP, MUCH_NOW, SERVERS, muchMail, readingsBefore } from '../test/much-mail'
import { fits, measure } from '../test/orca-limits'
import { readDetail, readList, readNumbers } from '../test/whole'
import type { ReadTimes, StuckItem } from './model'
import { ANSWER_MAX, PANEL_MESSAGE_MAX, canSend, cut, jsonBytes, packedBytes, packer, unpack } from './pieces'
import { newestPart, normalizeSnapshot, type Snapshot } from './snapshot'
import { STORAGE_MAX, STORAGE_VALUE_MAX, packSnapshot, readMetrics, readSnapshot, storedBytes, writeMetrics } from './store'
import { DEFAULT_UI, renderApp } from './view'
import * as main from './worker'

const HOUR = 3600_000
let worker: TestWorker | undefined
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  main.configure({})
})

async function start(pieces?: number, host = mockHost({ storage: JSON.parse(JSON.stringify(Object.fromEntries(packSnapshot(readingsBefore() as unknown as Snapshot)))) })): Promise<TestWorker> {
  main.configure({ runner: muchMail(pieces), now: () => MUCH_NOW, timer: false, retryWaitMs: 0 })
  worker = await mountWorker(main, { host })
  await main.runDuePass()
  return worker
}
/** What the plugin's storage holds, as Orca measures the whole of it. */
const fileBytes = (w: TestWorker) => new TextEncoder().encode(JSON.stringify(w.host.data().storage, null, 2)).length
const storageOf = (w: TestWorker) => ({ get: async (key: string) => w.host.data().storage[key] ?? null, set: async () => undefined })
async function numbersRead(w: TestWorker): Promise<void> {
  await w.request('metrics.refresh')
  for (let i = 0; !w.posts.some((p) => p.event === 'metrics.updated'); i++) {
    if (i > 5000) throw new Error('the read did not end')
    await new Promise((go) => setTimeout(go, 1))
  }
}

test('with full inboxes on five Orcas the panel gets everything, each piece one that Orca takes', async () => {
  const w = await start()
  const { snapshot: packed } = await w.request('trace.list')
  assert.ok(packed && packed.pieces > 1)
  for (let index = 1; index < packed.pieces; index++) fits(await w.request('answer.piece', { id: packed.id, index }), ANSWER_MAX)
  const { snapshot, error } = await readList(w)
  assert.ok(snapshot)
  assert.ok(snapshot.traces.length >= 5000 && snapshot.links.length >= 5000, `${snapshot.traces.length} traces, ${snapshot.links.length} links`)
  assert.deepEqual(snapshot.hosts.map((h) => [h.mac, (h.usage?.readings.length ?? 0) >= 150]), [LAPTOP === snapshot.hosts[0].mac ? LAPTOP : 'This Orca', ...SERVERS].map((mac) => [mac, true]))
  assert.deepEqual([error, snapshot.newestFrom], [null, null])
  // Unpacked, this is what 0.18.0 could not send.
  assert.throws(() => fits(snapshot), /objects/)
  // The panel's own check of the shape takes nothing away.
  assert.deepEqual(normalizeSnapshot(snapshot), snapshot)
  const bot = { kind: 'node', id: snapshot.traces[0].bots[0] } as const
  assert.match(renderApp({ answer: { snapshot, refreshing: false, error: null }, busy: false, requestError: null, detail: undefined, ui: { ...DEFAULT_UI, selection: bot, window: '7d' }, now: MUCH_NOW, width: 400 }), /and \d+ more in this period\./)
})

test('every other answer and event stays small too, and so does what is stored', async () => {
  const w = await start()
  await numbersRead(w)
  const { snapshot } = await readList(w)
  const answers = { list: await w.request('trace.list'), detail: await w.request('trace.detail', { id: snapshot!.traces[0].id }), status: await w.request('metrics.get'), numbers: await w.request('metrics.data'), targets: await w.request('analyze.targets'), turned: await w.request('github.turn', { on: true }), github: await w.request('github.get'), refresh: await w.request('trace.refresh') }
  for (const [name, answer] of Object.entries(answers)) assert.ok(measure(answer).objects < 100, `${name}: ${measure(answer).objects} objects and lists`)
  for (const answer of Object.values(answers)) fits(answer)
  for (const { payload } of w.posts) fits(payload, { ...ANSWER_MAX, bytes: 1000 })
  const numbers = await readNumbers(w)
  assert.ok(numbers!.asks.length >= 5000, `${numbers!.asks.length} asks`)
  assert.deepEqual(numbers, await readMetrics(storageOf(w)))
  for (const [key, value] of Object.entries(w.host.data().storage)) assert.ok(storedBytes(value) < STORAGE_VALUE_MAX, key)
  assert.ok(fileBytes(w) < STORAGE_MAX * 0.9, `${fileBytes(w)} bytes`)
  // The stored list is the newest part, and still has what the worker goes on from after a restart.
  const stored = await readSnapshot(storageOf(w))
  assert.ok(stored!.newestFrom !== null && stored!.traces.length > 1000 && stored!.traces.length < 5000)
  assert.deepEqual(stored!.hosts, snapshot!.hosts)
})

test('what comes out is what went in, whatever is in it and wherever it is cut', async () => {
  const value = { list: [], text: `${'😀数é"\\\n\u0001'.repeat(40)}\ud83d`, more: Array.from({ length: 50 }, (_, i) => ({ i, none: null, nested: [[i], {}] })) }
  for (const bytes of [12, 13, 14, 100, 1000, 1_000_000]) {
    const p = packer(bytes)
    const packed = p.pack(value)
    assert.deepEqual(await unpack(packed, async (of) => p.piece(of)), value)
  }
  const text = JSON.stringify(value)
  for (const piece of cut(text, 100)) {
    assert.ok(new TextEncoder().encode(piece).length <= 100 && jsonBytes(piece) - 2 <= 100)
    const [first, last] = [piece.charCodeAt(0), piece.charCodeAt(piece.length - 1)]
    assert.ok(!(first >= 0xdc00 && first <= 0xdfff), 'no piece begins inside a character')
    assert.ok(!(last >= 0xd800 && last <= 0xdbff), 'and none ends there')
  }
})

test('a long value is packed once; an old one is let go, which the panel says', async () => {
  const p = packer(50)
  const value = { text: 'a'.repeat(200) }
  const first = p.pack(value)
  assert.equal(p.pack(value).id, first.id)
  assert.notEqual(p.pack({ ...value }).id, first.id)
  // Short ones, as most traces are, take nobody's place.
  for (let i = 0; i < 9; i++) p.pack({ i })
  assert.ok(p.piece({ id: first.id, index: 1 }))
  for (let i = 0; i < 4; i++) p.pack({ ...value, i })
  assert.equal(p.piece({ id: first.id, index: 1 }), null)
  await assert.rejects(unpack(first, async (of) => p.piece(of)), /Press Refresh/)
  for (const odd of [null, 'x', {}, { id: first.id }, { id: p.pack(value).id, index: 99 }, { id: p.pack(value).id, index: 'length' }]) assert.equal(p.piece(odd), null)
})

const READ: ReadTimes = { mail: null, items: null, workers: null, sessions: null, chats: null }
/** Two traces and two links an hour, the newest an hour ago. */
function hourly(hours: number): Snapshot {
  const at = (i: number) => MUCH_NOW - (i + 1) * HOUR
  const snap = normalizeSnapshot({
    generatedAt: MUCH_NOW,
    macs: ['Laptop'],
    bots: ['Docs Bot'],
    hosts: [{ mac: 'Laptop', local: true, readAt: READ }],
    traces: Array.from({ length: hours }, (_, i) => ['a', 'b'].map((k) => ({ id: `${k}${i}`, label: `Trace ${i}`, state: 'done', lastAt: at(i), macs: ['Laptop'], bots: ['Docs Bot'] }))).flat(),
    links: Array.from({ length: hours }, (_, i) => ['a', 'b'].map((k) => ({ key: `${k}${i}`, at: at(i), type: 'handoff', from: 'Docs Bot', to: 'Test Bench', mac: 'Laptop', subject: 'Note', traceId: `${k}${i}` }))).flat()
  })
  return snap!
}

test('too much for even that: the newest part goes, with all that waits or is stuck, and the panel says so', () => {
  const all = hourly(160)
  assert.equal(newestPart(all, packedBytes(all)), all)
  const stuck: StuckItem = { kind: 'usage-limit', label: 'Usage limit', reason: '', task: null, traceId: 'b159', lane: 'w', laneLabel: 'Worker', bot: 'Docs Bot', workspace: null, mac: 'Laptop', since: 0, until: null, subject: '', live: false }
  const traces = all.traces.map((t) => (t.id === 'a159' ? { ...t, state: 'waiting' as const, items: ['Laptop:7'] } : t))
  const busy = { ...all, traces, stuck: [stuck] }
  for (const share of [0.9, 0.5, 0.2]) {
    const part = newestPart(busy, packedBytes(busy) * share)
    const from = part.newestFrom!
    assert.ok(packedBytes(part) <= packedBytes(busy) * share && packedBytes(part) > packedBytes(busy) * share - 2000, `${packedBytes(part)} of ${packedBytes(busy) * share}`)
    // Traces and links are whole from the same moment on, and only what waits or is stuck is older.
    assert.deepEqual(part.traces.map((t) => t.id), traces.filter((t) => t.lastAt >= from || ['a159', 'b159'].includes(t.id)).map((t) => t.id))
    assert.deepEqual(part.links, all.links.filter((l) => l.at >= from))
    assert.ok(part.links.length > 0 && part.links.length < all.links.length)
  }
  const says = (snapshot: Snapshot, window: '24h' | '7d') => /This is not all: .*? since (.*?) UTC/.exec(renderApp({ answer: { snapshot, refreshing: false, error: null }, busy: false, requestError: null, detail: undefined, ui: { ...DEFAULT_UI, window }, now: MUCH_NOW, width: 400 }))?.[1] ?? null
  const cutTo = (from: number) => ({ ...all, newestFrom: from })
  assert.equal(says(all, '7d'), null)
  assert.equal(says(cutTo(MUCH_NOW - 30 * HOUR), '7d'), '12-13 10:00')
  // The last 24 hours are all there then.
  assert.equal(says(cutTo(MUCH_NOW - 30 * HOUR), '24h'), null)
  assert.equal(says(cutTo(MUCH_NOW - 3 * HOUR), '24h'), '13:00')
})

test('numbers that the storage has no room for still reach the panel, and what is too much is not stored at all', async () => {
  const w = await start(300, mockHost({ results: { 'storage.set': () => { throw new Error('storage is full') } } }))
  await numbersRead(w)
  assert.equal((await w.request('metrics.get')).error, null)
  assert.ok(w.logs.some((l) => l === 'could not store the metrics: storage is full'), w.logs.join('\n'))
  const numbers = (await readNumbers(w))!
  assert.equal(numbers.readAt, MUCH_NOW)
  assert.ok(numbers.asks.length >= 1500)

  // What an older version stored goes then too: it would take the room of the rest.
  const box = new Map<string, unknown>([['metrics.v1.0', 'old'], ['metrics.v1', 'old'], ['ui', {}]])
  const storage = { get: async (key: string) => box.get(key) ?? null, set: async (key: string, value: unknown) => void box.set(key, value), delete: async (key: string) => void box.delete(key), keys: async () => [...box.keys()] }
  assert.equal(await writeMetrics(storage, { ...numbers, asks: Array.from({ length: 40 }, () => numbers.asks).flat() }), 0)
  assert.deepEqual([...box.keys()], ['ui'])
  assert.equal(await writeMetrics(storage, numbers), box.size - 2)
  assert.deepEqual(await readMetrics(storage), numbers)
})

test('a prompt that Orca would not take from the panel is known before it is sent', () => {
  const request = (text: string) => ({ id: crypto.randomUUID(), to: { kind: 'chat', agent: 'claude', workspace: `folder:${'x'.repeat(500)}`, show: true }, text })
  for (const letter of ['a', 'é', '"', '😀']) {
    let text = letter.repeat(1000)
    while (canSend(text + letter.repeat(1000))) text += letter.repeat(1000)
    assert.ok(text.length > 20_000, `${text.length} characters`)
    assert.ok(jsonBytes(request(text)) < PANEL_MESSAGE_MAX && measure(request(text)).bytes < PANEL_MESSAGE_MAX)
  }
})
