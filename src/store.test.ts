// The stored snapshot: Orca refuses a storage value over 256 KiB, and a snapshot of two busy
// Orcas' mail is bigger, so it is stored in parts. Built here from mail at the live size and checked
// value by value against the cap, read back whole, and refused when stale, partial or old.
import { assert, test } from 'orca/testing'
import { buildModel } from './model'
import { normalizeSnapshot, toSnapshot, type Snapshot } from './snapshot'
import {
  HEAD_KEY,
  STORAGE_VALUE_MAX,
  packSnapshot,
  partKey,
  readSnapshot,
  storedBytes,
  unpackSnapshot,
  writeSnapshot,
  type StorageLike
} from './store'
import { renderApp, DEFAULT_UI } from './view'
import { LIVE_NOW, liveSizeHosts } from '../test/live-size'
import { fixtureList } from '../test/fixture-model'

/** Orca's limit for a panel request's answer. */
const ANSWER_MAX = 1_048_576

let live: Snapshot | null = null
function liveSnapshot(): Snapshot {
  live ??= toSnapshot(buildModel(liveSizeHosts(), LIVE_NOW), LIVE_NOW)
  return live
}

/** Storage that refuses what Orca refuses: a value whose JSON is over 256 KiB. */
function cappedStorage(initial: Record<string, unknown> = {}) {
  const data = new Map<string, unknown>(Object.entries(initial))
  const writes: { key: string; bytes: number }[] = []
  const storage: StorageLike = {
    async get(key) {
      return data.has(key) ? structuredClone(data.get(key)) : null
    },
    async set(key, value) {
      const bytes = storedBytes(value)
      if (bytes > STORAGE_VALUE_MAX) throw new Error(`value exceeds ${STORAGE_VALUE_MAX} bytes`)
      writes.push({ key, bytes })
      data.set(key, structuredClone(value))
    },
    async delete(key) {
      data.delete(key)
    },
    async keys() {
      return [...data.keys()]
    }
  }
  return { storage, data, writes }
}

test('a live-size snapshot is stored with every value under 256 KiB and reads back whole', async () => {
  const snap = liveSnapshot()
  // As big as two full inboxes make it: one value would be refused, as 0.2.0's was.
  assert.ok(snap.traces.length > 600, `${snap.traces.length} traces`)
  assert.ok(snap.links.length > 300 && snap.stuck.length > 10 && snap.items.length > 20)
  // Items carry their whole question (about 1000 characters each) and their chat.
  assert.ok(snap.items.every((i) => i.chat && (i.question?.length ?? 0) > 900))
  // ... and, for Open chat, whether that is the bot's Home chat and the bot's id.
  assert.ok(snap.items.every((i) => typeof i.botId === 'string' && i.botId.length === 36))
  assert.ok(storedBytes(snap) > STORAGE_VALUE_MAX, `snapshot is ${storedBytes(snap)} bytes`)
  await assert.rejects(cappedStorage().storage.set('snapshot', snap as never), /exceeds 262144 bytes/)

  const { storage, data, writes } = cappedStorage()
  const parts = await writeSnapshot(storage, snap)
  assert.ok(parts >= 2)
  assert.equal(writes.length, parts + 1)
  // Every value, by the measure Orca uses (its JSON in UTF-8), under the cap; the head last.
  for (const [key, value] of data) assert.ok(storedBytes(value) < STORAGE_VALUE_MAX, `${key}: ${storedBytes(value)} bytes`)
  assert.equal(writes[writes.length - 1].key, HEAD_KEY)
  assert.deepEqual(await readSnapshot(storage), snap)
  // The worker still answers the panel the whole list: under Orca's 1 MiB for an answer.
  assert.ok(storedBytes({ snapshot: snap, refreshing: false, error: null }) < ANSWER_MAX)
})

test('parts are cut by UTF-8 bytes, never inside a character', () => {
  const snap = liveSnapshot()
  // Subjects of nothing but emoji, CJK, quotes and backslashes: 2 to 6 bytes for each unit.
  const heavy: Snapshot = {
    ...snap,
    traces: snap.traces.map((t, i) => ({ ...t, label: `${'😀数"\\'.repeat(30)}${i}` }))
  }
  const values = packSnapshot(heavy, 50_000)
  assert.ok(values.length > 10)
  for (const [key, value] of values) assert.ok(storedBytes(value) <= 50_000, `${key}: ${storedBytes(value)} bytes`)
  const [head, ...parts] = [values[values.length - 1][1], ...values.slice(0, -1).map(([, v]) => v)]
  assert.deepEqual(unpackSnapshot(head, parts), heavy)
  // No part starts with the second half of a pair.
  for (const [, v] of values.slice(0, -1)) {
    const first = (v as { text: string }).text.charCodeAt(0)
    assert.ok(!(first >= 0xdc00 && first <= 0xdfff))
  }
})

test('a stored snapshot that is old, partial or from another write is not read', async () => {
  const snap = fixtureList().snapshot!
  const values = Object.fromEntries(packSnapshot(snap, 4_000))
  assert.ok(Object.keys(values).length > 3)
  const read = (data: Record<string, unknown>) => readSnapshot(cappedStorage(data).storage)
  assert.deepEqual(await read(values), snap)
  // Nothing stored, or only what 0.1.0 and 0.2.0 wrote under `snapshot`.
  assert.equal(await read({}), null)
  assert.equal(await read({ snapshot: { generatedAt: 1, traces: [] } }), null)
  // A part missing, a part from a later write, a head of another version, text cut short.
  const { [partKey(1)]: _gone, ...missing } = values
  assert.equal(await read(missing), null)
  assert.equal(await read({ ...values, [partKey(1)]: { ...(values[partKey(1)] as object), at: snap.generatedAt + 60_000 } }), null)
  assert.equal(await read({ ...values, [HEAD_KEY]: { ...(values[HEAD_KEY] as object), version: 1 } }), null)
  assert.equal(await read({ ...values, [partKey(0)]: { ...(values[partKey(0)] as object), text: '{"generatedAt":' } }), null)
})

test('writing removes the old snapshot key and the parts of a longer earlier snapshot', async () => {
  const snap = fixtureList().snapshot!
  const { storage, data } = cappedStorage({ ui: { tab: 'ball' }, snapshot: { generatedAt: 1 } })
  // A first, longer write (small parts), then the next refresh's.
  for (const [key, value] of packSnapshot(snap, 4_000)) await storage.set(key, value as never)
  const before = [...data.keys()].filter((k) => k.startsWith(`${HEAD_KEY}.`)).length
  const parts = await writeSnapshot(storage, { ...snap, generatedAt: snap.generatedAt + 60_000 })
  assert.ok(before > parts)
  assert.deepEqual([...data.keys()].sort(), ['ui', HEAD_KEY, ...Array.from({ length: parts }, (_, i) => partKey(i))].sort())
  assert.equal((await readSnapshot(storage))?.generatedAt, snap.generatedAt + 60_000)
})

test('an old-shaped snapshot draws instead of throwing; anything else counts as none', () => {
  const now = Date.parse('2026-12-12T18:00:00Z')
  // What 0.1.0 stored: no items, bot homes, live workers or links; stuck entries without reasons.
  const old = {
    generatedAt: now - 60_000,
    traces: [{ id: 't1', label: 'Item 41: Ship it', state: 'waiting', holderLabel: 'Release Desk', heldSince: now - 3600_000, lastAt: now - 60_000, macs: ['Build Box'], bots: ['Release Desk'], stuck: [], count: 4 }],
    stuck: [{ kind: 'permission', label: 'Waiting for permission', traceId: 't1', lane: 'w', laneLabel: 'Worker abc123', bot: 'Release Desk', mac: 'Build Box', since: now - 600_000, subject: 'Worker is waiting for permission', live: false }],
    counts: { '24h': {} },
    macs: ['Build Box'],
    bots: ['Release Desk'],
    hosts: [{ mac: 'Build Box', ok: true, messages: 4, errors: [], fetchedAt: now }]
  }
  const snap = normalizeSnapshot(old)
  assert.ok(snap)
  assert.deepEqual(snap.items, [])
  assert.deepEqual(snap.links, [])
  assert.deepEqual(snap.traces[0].items, [])
  assert.equal(snap.stuck[0].reason, 'Waiting for permission')
  for (const tab of ['graph', 'ball'] as const) {
    const html = renderApp({ answer: { snapshot: snap, refreshing: false, error: null }, busy: false, requestError: null, detail: undefined, ui: { ...DEFAULT_UI, tab, window: '7d' }, now, width: 380 })
    assert.ok(html.includes('<p class="stuck-reason">Waiting for permission</p>'), tab)
  }
  // 0.10.0 did not store which questions are open: none counts as open, so lines go by time alone.
  const link = { key: 'k', at: now - 7 * 3600_000, type: 'question', from: 'Docs Bot', to: 'Release Desk', mac: 'Build Box', subject: 's', traceId: 't1' }
  assert.deepEqual([link, { ...link, open: 'yes' }, { ...link, open: true }].map((l) => normalizeSnapshot({ ...old, links: [l] })?.links[0].open), [false, false, true])
  const before = normalizeSnapshot({ ...old, links: [link] })
  assert.match(renderApp({ answer: { snapshot: before, refreshing: false, error: null }, busy: false, requestError: null, detail: undefined, ui: DEFAULT_UI, now, width: 380 }), /<g class="edge faint" data-edge="Docs Bot→Release Desk"/)
  for (const bad of [null, undefined, 'snapshot', [], {}, { generatedAt: 'today' }]) assert.equal(normalizeSnapshot(bad), null)
  // Rows without what identifies them are dropped, not drawn as "undefined".
  const odd = normalizeSnapshot({ generatedAt: now, traces: [null, { label: 'no id' }, 7], items: [{ number: 'x' }], stuck: [{ kind: 'weird' }] })
  assert.deepEqual({ traces: odd?.traces, items: odd?.items, stuck: odd?.stuck }, { traces: [], items: [], stuck: [] })
  // 0.13.0 stored no work with its live workers, and a pull request's state is one word or nothing.
  const work = { title: 'Fix the menu', startedAt: now, pr: { number: 7, state: 'open) "x', url: null } }
  const live = normalizeSnapshot({ generatedAt: now, liveWorkers: [{ bot: 'Docs Bot', mac: 'Laptop', label: 'Worker a', state: 'ready' }, { bot: 'Docs Bot', doing: 'dancing', work }, { bot: 'Docs Bot', doing: 'working', work: { title: 7 } }] })
  assert.deepEqual(live?.liveWorkers.map((w) => [w.doing, w.work]), [[null, null], [null, { ...work, followUp: false, pr: { number: 7, state: null, url: null } }], ['working', null]])
  assert.deepEqual([live?.liveUnknown, live?.workLists], [[], []])
  // 0.14.0 stored no chats at work and not when they were read, and a row without its bot is dropped.
  assert.deepEqual([live?.ownChats, live?.otherChats, snap.hosts[0].readAt.chats], [[], [], null])
  const working = normalizeSnapshot({ generatedAt: now, ownChats: [{ bot: 'Docs Bot', mac: 'Laptop', title: 'Home', since: now }, { bot: 'Docs Bot', title: 7, since: 'now' }, { title: 'Home' }], otherChats: [{ bot: 'Docs Bot', chats: 2 }] })
  assert.deepEqual(working?.ownChats, [{ bot: 'Docs Bot', mac: 'Laptop', title: 'Home', since: now }, { bot: 'Docs Bot', mac: '', title: null, since: null }])
  assert.deepEqual(working?.otherChats, [{ bot: 'Docs Bot', chats: 2 }])
  // A chat id that could pass for a flag, or has spaces, is no chat: Open chat never gets it.
  const chats = normalizeSnapshot({ generatedAt: now, items: ['--focus', '-x', 'a b', 'chat:-x', 'chat:sess-docs-1'].map((id, n) => ({ number: n + 1, bot: 'Docs Bot', mac: 'Laptop', here: true, chat: { id } })) })
  assert.deepEqual(chats?.items.map((i) => i.chat?.id ?? null), [null, null, null, null, 'chat:sess-docs-1'])
})
