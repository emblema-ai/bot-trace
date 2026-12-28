// How long each bot worked, added up from readings a minute apart, over made-up Orcas: every case in which
// a reading alone would say too much or too little.
import { assert, test } from 'orca/testing'
import { HOUR, buildModel, type HostData, type WorkLists } from './model'
import { STORAGE_VALUE_MAX, TIME_KEY, readWorkTime, storedBytes, writeWorkTime, type StorageLike, type StoredDays } from './store'
import { LONGEST_STEP, countWork, newWorkTime, packTime, sumOf, unpackTime, workTimes, type WorkTime } from './worktime'

type Row = Record<string, unknown>
const NOW = Date.parse('2026-12-14T16:00:00Z')
const MINUTE = 60_000
const [LAPTOP, BOX] = ['Laptop', 'Build Box']
/** So many minutes after the first reading. */
const min = (minutes: number) => NOW + minutes * MINUTE

/** A chat: at work or done, and since when. */
const chat = (id: string, state: string, since: number, more: Row = {}): Row => ({ orcaSessionId: id, state, stateStartedAt: since, ...more })
const home = (bot: string, ...agents: Row[]): Row => ({ path: `/w/${bot}`, displayName: bot, bot, botHome: true, hostId: 'local', agents })
/** The workspace of a worker, with its chat. */
const place = (id: string, ...agents: Row[]): Row => ({ path: `/w/${id}`, displayName: id, bot: null, botHome: false, hostId: 'local', agents })
const runs = (id: string, more: Row = {}): Row => ({ dispatchId: id, state: 'ready', liveness: 'live', terminal: `term_${id}`, workspace: `app::/w/${id}`, host: 'local', server: null, run: null, session: `chat-${id}`, activity: 'working', ...more })
const orca = (mac: string, bots: string[], more: Partial<HostData> = {}): HostData => ({
  mac, local: mac === LAPTOP, ids: mac === LAPTOP ? [] : [`env-${mac}`], fetchedAt: NOW,
  messages: [], runs: [], workers: [], items: [], errors: [], worktrees: [],
  bots: bots.map((name) => ({ id: `id-${name}`, name })),
  ...more
})
const listOf = (bot: string, ...ids: string[]): WorkLists => new Map([[bot, { rows: ids.map((dispatchId) => ({ dispatchId, title: 'Work', state: 'working', server: null, startedAt: NOW })), error: null }]])

/** One reading of these Orcas at `at`; one with `readAt` was read then. */
function read(time: WorkTime, at: number, hosts: HostData[], work?: WorkLists): void {
  const all = hosts.map((h) => ({ ...h, readAt: h.readAt ?? { mail: at, items: at, workers: at, sessions: at, chats: at } }))
  countWork(time, all, buildModel(all, at, [], work), at)
}
/** What each bot worked in the last 7 days, in minutes: its own chats and its workers. */
const worked = (time: WorkTime, at: number) => {
  const by: Record<string, [number, number]> = {}
  for (const { bot, in: { '7d': t } } of workTimes(time, at).bots) {
    const [own, workers] = by[bot ?? 'unknown'] ?? [0, 0]
    by[bot ?? 'unknown'] = [own + t.own / MINUTE, workers + t.workers / MINUTE]
  }
  return by
}
/** The Home chat of Ox over these readings: minute, state, since when. Null: it is not listed. */
function homeChat(...readings: [number, string | null, number?][]): Record<string, [number, number]> {
  const time = newWorkTime(NOW)
  for (const [at, state, since] of readings) read(time, min(at), [orca(LAPTOP, ['Ox'], { worktrees: [home('Ox', ...(state === null ? [] : [chat('c', state, min(since ?? at))]))] })])
  return worked(time, min(readings[readings.length - 1][0]))
}

test('work that began before the first reading counts from that reading, and one that goes on counts whole', () => {
  assert.deepEqual(homeChat([0, 'working', -50]), {}, 'nothing from before the counting')
  assert.deepEqual(homeChat([0, 'working', -50], [1, 'working', -50], [2, 'working', -50]), { Ox: [2, 0] })
  // A message that arrives while it works moves the start of the state: it worked all the time.
  assert.deepEqual(homeChat([0, 'working', -50], [1, 'working', 0.8], [2, 'working', 1.9]), { Ox: [2, 0] })
})

test('work that begins or ends between two readings counts by the minute it did', () => {
  assert.deepEqual(homeChat([0, 'done', -9], [1, 'working', 0.25], [2, 'working', 0.25]), { Ox: [1.75, 0] })
  assert.deepEqual(homeChat([0, 'working', -9], [1, 'working', -9], [2, 'done', 1.5], [3, 'done', 1.5]), { Ox: [1.5, 0] })
  // Another state that is no work: it waits for a permission or an answer.
  for (const state of ['permission', 'waiting', 'blocked', 'unknown']) assert.deepEqual(homeChat([0, 'working', -9], [1, state, 0.5], [2, state, 0.5]), { Ox: [0.5, 0] }, state)
  // It began and ended between two readings: that is not seen, so it is not guessed.
  assert.deepEqual(homeChat([0, 'done', -9], [1, 'done', 0.7], [2, 'done', 0.7]), {})
  // It is gone: only what was seen counts. A chat that is new counts from its start, at most from the reading before.
  assert.deepEqual(homeChat([0, 'working', -9], [1, 'working', -9], [2, null], [3, null]), { Ox: [1, 0] })
  assert.deepEqual(homeChat([0, null], [1, 'working', -30], [2, 'working', -30]), { Ox: [2, 0] })
  // The clock of a server that is wrong moves nothing past the readings.
  assert.deepEqual(homeChat([0, 'done', 0], [1, 'working', 90]), {})
  assert.deepEqual(homeChat([0, 'working', 0], [1, 'done', 90]), { Ox: [1, 0] })
})

test('one reading that fails is bridged; a longer gap is no work, whatever is there after it', () => {
  assert.deepEqual(homeChat([0, 'working', -9], [LONGEST_STEP / MINUTE, 'working', -9]), { Ox: [3, 0] })
  // Orca was closed for the night, or the computer slept: the same chat works before and after it.
  assert.deepEqual(homeChat([0, 'working', -9], [1, 'working', -9], [600, 'working', -9], [601, 'working', -9]), { Ox: [2, 0] })
  assert.deepEqual(homeChat([0, 'working', -9], [600, 'done', 300], [601, 'done', 300]), {})
  // How much is missing is said, by server and period.
  const time = newWorkTime(NOW)
  for (const at of [0, 1, 601, 602]) read(time, min(at), [orca(LAPTOP, ['Ox'])])
  assert.deepEqual(workTimes(time, min(602)).notRead, [{ server: LAPTOP, in: { '24h': 600 * MINUTE, '7d': 600 * MINUTE } }])
  assert.equal(workTimes(time, min(24 * 60 + 301)).notRead[0].in['24h'], (300 + 24 * 60 + 301 - 602) * MINUTE, 'and up to now, while it goes on')
})

test('a server that does not answer stops only its own count', () => {
  const time = newWorkTime(NOW)
  const at = (minute: number, box: Partial<HostData> = {}) =>
    read(time, min(minute), [
      orca(LAPTOP, ['Ox'], { worktrees: [home('Ox', chat('c', 'working', min(-9)))] }),
      orca(BOX, ['Zoo'], { worktrees: [home('Zoo', chat('d', 'working', min(-9)))], ...box })
    ])
  at(0)
  at(1)
  // What is known of it is from the last time, as the worker keeps it.
  for (let minute = 2; minute <= 20; minute++) at(minute, { unreached: true, readAt: { mail: min(1), items: min(1), workers: min(1), sessions: min(1), chats: min(1) } })
  assert.deepEqual(worked(time, min(20)), { Ox: [20, 0], Zoo: [1, 0] })
  assert.deepEqual(workTimes(time, min(20)).notRead.map((n) => [n.server, n.in['24h'] / MINUTE]), [[BOX, 19]])
  at(21)
  at(22)
  assert.deepEqual(worked(time, min(22)), { Ox: [22, 0], Zoo: [2, 0] })
  // It answers, but not with the state of its chats: that is no reading either.
  const time2 = newWorkTime(NOW)
  const old = (minute: number) => read(time2, min(minute), [orca(BOX, ['Zoo'], { worktrees: [home('Zoo', chat('d', 'working', min(-9)))], readAt: { mail: min(minute), items: min(minute), workers: min(minute), sessions: min(minute), chats: min(0) } })])
  for (const minute of [0, 1, 2]) old(minute)
  assert.deepEqual(worked(time2, min(2)), {})
})

test('a worker that two servers list, and one with several items, count once, for its bot', () => {
  const time = newWorkTime(NOW)
  const link = { kind: 'dispatch', ref: 'ctx_a', latest: null, state: 'working', host: LAPTOP, hostEnvironmentId: null, startedAt: NOW }
  const items = [1, 2, 3].map((number) => ({ number, title: `Item ${number}`, status: 'in_progress', owner: { name: 'Ox' }, bot: 'Ox', lastActivityAt: NOW, links: [link] }))
  for (const minute of [0, 1, 2, 3])
    read(time, min(minute), [
      orca(LAPTOP, ['Zoo'], { workers: [runs('ctx_a')], worktrees: [place('ctx_a', chat('chat-ctx_a', 'working', min(-9)))] }),
      // The server its bot lives on lists the worker too, and even its workspace, as one of the other computer.
      orca(BOX, ['Ox'], { items, workers: [{ ...runs('ctx_a'), liveness: null, session: null, terminal: null, host: LAPTOP, server: 'env-other' }], worktrees: [{ ...place('ctx_a', chat('chat-ctx_a', 'working', min(-9))), hostId: 'env-other' }] })
    ])
  assert.deepEqual(worked(time, min(3)), { Ox: [0, 3] })
  assert.deepEqual(workTimes(time, min(3)).bots.map((b) => [b.bot, b.server]), [['Ox', LAPTOP]], 'on the server it runs on')
  // The Home chat of a bot too: what another server lists of it can be old, and does not count.
  const two = newWorkTime(NOW)
  for (const minute of [0, 1, 2])
    read(two, min(minute), [
      orca(BOX, [], { worktrees: [{ ...home('Zoo', chat('c', 'done', min(-30))), hostId: 'env-other' }] }),
      orca(LAPTOP, ['Zoo'], { worktrees: [home('Zoo', chat('c', 'working', min(-9)))] })
    ])
  assert.deepEqual(worked(two, min(2)), { Zoo: [2, 0] })
})

test('a follow-up in the same session goes on without a break and counts once; the rest between the two does not count', () => {
  const time = newWorkTime(NOW)
  const work = listOf('Ox', 'ctx_1', 'ctx_2')
  const at = (minute: number, workers: Row[], state: string, since: number) => read(time, min(minute), [orca(BOX, ['Ox'], { workers, worktrees: [place('ctx_1', chat('s', state, min(since)))] })], work)
  const [first, second] = [runs('ctx_1', { session: 's' }), runs('ctx_2', { session: 's', terminal: 'term_ctx_1', workspace: 'app::/w/ctx_1' })]
  const ended = { ...first, state: 'succeeded', liveness: 'exited' }
  at(0, [first], 'working', -5)
  at(1, [first], 'working', -5)
  // The follow-up comes in at 1.5, and both are listed.
  at(2, [second, ended], 'working', 1.5)
  at(3, [second, ended], 'working', 1.5)
  assert.deepEqual(worked(time, min(3)), { Ox: [0, 3] })
  at(4, [{ ...second, activity: 'idle' }, ended], 'done', 3.25)
  at(5, [{ ...second, activity: 'idle' }, ended], 'done', 3.25)
  at(6, [second, ended], 'working', 5.5)
  assert.deepEqual(worked(time, min(6)), { Ox: [0, 3.75] })
  // Its work is reported, so no worker is open, but the owner writes in its chat: that is still work of its bot.
  const both = [{ ...second, state: 'succeeded', liveness: 'exited' }, ended]
  at(7, both, 'working', 5.5)
  assert.deepEqual(worked(time, min(7)), { Ox: [0, 4.75] })
  // Also when it had been at rest before that.
  at(8, both, 'done', 7)
  at(9, both, 'working', 8.5)
  assert.deepEqual(worked(time, min(9)), { Ox: [0, 5.25] })
})

test('waiting for its own command is work; at rest, or waiting for an answer, is not', () => {
  const counted = (state: string, activity: string, more: Row = {}) => {
    const time = newWorkTime(NOW)
    for (const minute of [0, 1, 2]) read(time, min(minute), [orca(BOX, ['Ox'], { workers: [runs('ctx_a', { activity })], worktrees: [place('ctx_a', chat('chat-ctx_a', state, min(-9), more))] })], listOf('Ox', 'ctx_a'))
    return worked(time, min(2))
  }
  assert.deepEqual(counted('working', 'working'), { Ox: [0, 2] })
  assert.deepEqual(counted('working', 'command', { activity: { status: 'monitoring' } }), { Ox: [0, 2] })
  assert.deepEqual(counted('done', 'command'), { Ox: [0, 2] }, 'only the list of workers says that it waits for a command')
  assert.deepEqual(counted('done', 'idle'), {})
  assert.deepEqual(counted('waiting', 'waiting'), {})
})

test('workers side by side add up, with the chats of the bot beside them', () => {
  const time = newWorkTime(NOW)
  const ids = ['ctx_a', 'ctx_b', 'ctx_c']
  for (let minute = 0; minute <= 10; minute++)
    read(time, min(minute), [orca(BOX, ['Ox'], { workers: ids.map((id) => runs(id)), worktrees: [home('Ox', chat('h', 'working', min(-9)), chat('other', 'done', min(-9))), ...ids.map((id) => place(id, chat(`chat-${id}`, 'working', min(-9))))] })], listOf('Ox', ...ids))
  assert.deepEqual(worked(time, min(10)), { Ox: [10, 30] })
})

test('a bot with a new name keeps its time, under the new name', () => {
  const time = newWorkTime(NOW)
  const at = (minute: number, name: string, id = 'bot-1') => read(time, min(minute), [orca(BOX, [], { bots: [{ id, name }], worktrees: [home(name, chat('c', 'working', min(-9)))] })])
  at(0, 'Ox')
  at(1, 'Ox')
  at(2, 'Blue Ox')
  at(3, 'Blue Ox')
  assert.deepEqual(worked(time, min(3)), { 'Blue Ox': [3, 0] })
  // Another bot that takes the old name begins at nothing.
  read(time, min(4), [orca(BOX, [], { bots: [{ id: 'bot-1', name: 'Blue Ox' }, { id: 'bot-2', name: 'Ox' }], worktrees: [home('Blue Ox', chat('c', 'working', min(-9))), home('Ox', chat('n', 'working', min(3.5)))] })])
  assert.deepEqual(worked(time, min(4)), { 'Blue Ox': [4, 0], Ox: [0.5, 0] })
  // One whose id is not known at first is the same bot once it is.
  const late = newWorkTime(NOW)
  for (const [minute, bots] of [[0, []], [1, []], [2, [{ id: 'bot-1', name: 'Ox' }]], [3, [{ id: 'bot-1', name: 'Blue Ox' }]]] as [number, Row[]][])
    read(late, min(minute), [orca(BOX, [], { bots, worktrees: [home(minute === 3 ? 'Blue Ox' : 'Ox', chat('c', 'working', min(-9)))] })])
  assert.deepEqual(worked(late, min(3)), { 'Blue Ox': [3, 0] })
})

test('the time of a worker whose bot is not known goes to the bot once it is; until then, and if never, to nobody', () => {
  const time = newWorkTime(NOW)
  const at = (minute: number, work: WorkLists | undefined, ids = ['ctx_a', 'ctx_b']) =>
    read(time, min(minute), [orca(BOX, ['Ox'], { workers: ids.map((id) => runs(id)), worktrees: ids.map((id) => place(id, chat(`chat-${id}`, 'working', min(-9)))) })], work)
  at(0, undefined)
  at(1, undefined)
  at(2, undefined)
  assert.deepEqual(worked(time, min(2)), { unknown: [0, 4] })
  at(3, listOf('Ox', 'ctx_a'))
  assert.deepEqual(worked(time, min(3)), { unknown: [0, 3], Ox: [0, 3] })
  // The list of work is not read for once: whose it was is still known.
  at(4, undefined)
  assert.deepEqual(worked(time, min(4)), { unknown: [0, 4], Ox: [0, 4] })
  // The other one ends, and nobody ever said whose it was.
  at(5, listOf('Ox', 'ctx_a'), ['ctx_a'])
  at(6, listOf('Ox', 'ctx_a'), ['ctx_a'])
  assert.deepEqual(worked(time, min(6)), { unknown: [0, 4], Ox: [0, 6] })
  assert.equal(workTimes(time, min(6)).bots.filter((b) => b.bot === null).length, 1)
})

test('a chat that is no bot chat and no worker counts for nobody, but for its bot from its start when it turns out to be a worker', () => {
  const time = newWorkTime(NOW)
  const at = (minute: number, workers: Row[], state = 'working') =>
    read(time, min(minute), [orca(BOX, ['Ox'], { workers, worktrees: [place('ctx_a', chat('chat-ctx_a', state, min(state === 'working' ? 0.5 : 9))), place('mine', chat('mine', 'working', min(-9)))] })], listOf('Ox', 'ctx_a'))
  at(0, [], 'done')
  // Its worker began, and the list of workers is from just before that.
  at(1, [])
  at(2, [])
  assert.deepEqual(worked(time, min(2)), {})
  at(3, [runs('ctx_a')])
  assert.deepEqual(worked(time, min(3)), { Ox: [0, 2.5] }, 'the chat of the owner in a workspace of their own is still nobody\'s')
  // One that came to rest was the owner's: a worker that begins there later has only its own time.
  const later = newWorkTime(NOW)
  const states: [number, string, number, Row[]][] = [[0, 'done', -9, []], [1, 'working', 0, []], [2, 'working', 0, []], [3, 'done', 2.5, []], [4, 'working', 3.5, [runs('ctx_a')]]]
  for (const [minute, state, since, workers] of states) read(later, min(minute), [orca(BOX, ['Ox'], { workers, worktrees: [place('ctx_a', chat('chat-ctx_a', state, min(since)))] })], listOf('Ox', 'ctx_a'))
  assert.deepEqual(worked(later, min(4)), { Ox: [0, 0.5] })
})

test('a server that is turned off is not read any more, which is no gap', () => {
  const time = newWorkTime(NOW)
  const box = orca(BOX, ['Zoo'], { worktrees: [home('Zoo', chat('d', 'working', min(-9)))] })
  for (const minute of [0, 1]) read(time, min(minute), [orca(LAPTOP, ['Ox']), box])
  for (let minute = 2; minute < 30; minute++) read(time, min(minute), [orca(LAPTOP, ['Ox'])])
  assert.deepEqual(workTimes(time, min(29)).notRead, [])
  assert.deepEqual(worked(time, min(29)), { Zoo: [1, 0] }, 'what it worked stays')
  read(time, min(30), [orca(LAPTOP, ['Ox']), box])
  assert.deepEqual(worked(time, min(30)), { Zoo: [1, 0] })
})

test('each period has its own sums, and what is older than the longest goes', () => {
  const time = newWorkTime(NOW - 9 * 24 * HOUR)
  const hourOf = (ago: number) => Math.floor((NOW - ago * HOUR) / HOUR)
  time.bots.set('id:1', 'Ox')
  time.servers.set('local', { name: LAPTOP, readAt: NOW })
  for (const [ago, own] of [[1, 10], [20, 10], [30, 10], [24 * 6, 10], [24 * 8, 10]]) sumOf(time, 'id:1', 'local', hourOf(ago)).own = own * MINUTE
  const of = (now: number) => ({ day: workTimes(time, now).bots[0].in['24h'].own / MINUTE, week: workTimes(time, now).bots[0].in['7d'].own / MINUTE })
  assert.deepEqual(of(NOW), { day: 20, week: 40 })
  // Half of the hour that began 20 hours ago is still in the day at 4:30 later.
  assert.deepEqual(of(NOW + 4.5 * HOUR), { day: 15, week: 40 })
  read(time, NOW, [orca(LAPTOP, ['Ox'])])
  assert.equal(time.sums.size, 4)
})

/** A storage like Orca's, which refuses a value over its limit. `writes`: the keys that were set. */
function store() {
  const data = new Map<string, unknown>()
  const writes: string[] = []
  const storage: StorageLike = {
    get: async (key) => structuredClone(data.get(key) ?? null) as never,
    set: async (key, value) => {
      assert.ok(storedBytes(value) <= STORAGE_VALUE_MAX, `${key} is ${storedBytes(value)} bytes`)
      writes.push(key)
      data.set(key, structuredClone(value))
    },
    delete: async (key) => void data.delete(key),
    keys: async () => [...data.keys()]
  }
  return { storage, data, writes }
}

test('the count goes on after a restart, and only what changed is written again', async () => {
  const { storage, data, writes } = store()
  const held: StoredDays = new Map()
  assert.equal(await readWorkTime(storage, held), null)
  const hosts = [orca(LAPTOP, ['Ox'], { worktrees: [home('Ox', chat('c', 'working', min(-9)))] })]
  const time = newWorkTime(NOW)
  for (const minute of [0, 1, 2]) read(time, min(minute), hosts)
  sumOf(time, 'id:id-Ox', 'local', Math.floor(NOW / HOUR) - 24).own = 7 * MINUTE
  await writeWorkTime(storage, time, held)
  assert.equal(writes.length, 3, 'the head and two days')
  // Orca was closed for a minute.
  const again = (await readWorkTime(storage, new Map()))!
  read(again, min(4), hosts)
  assert.deepEqual(worked(again, min(4)), { Ox: [11, 0] })
  // ... and for an hour.
  const later = (await readWorkTime(storage, held))!
  read(later, min(62), hosts)
  read(later, min(63), hosts)
  assert.deepEqual(worked(later, min(63)), { Ox: [10, 0] })
  assert.equal(later.since, NOW)
  writes.length = 0
  await writeWorkTime(storage, later, held)
  assert.deepEqual(writes.length, 2, 'the head and today')
  // A day that is too old goes from the storage too.
  read(later, NOW + 7.5 * 24 * HOUR, hosts)
  await writeWorkTime(storage, later, held)
  assert.deepEqual([...data.keys()], [TIME_KEY])
  // A storage that fails is no empty one: the count is not begun anew.
  await assert.rejects(readWorkTime({ ...storage, get: async () => { throw new Error('disk') } }, new Map()), /disk/)
  for (const bad of [null, 'x', { version: 2, since: 1 }, { version: 1 }]) assert.equal(unpackTime(bad, () => null), null)
  assert.deepEqual(worked(unpackTime({ version: 1, since: NOW, days: [1, 'x'], bots: [['a']], servers: 7 }, () => ({ local: { 'id:1': [1, 'x'] } }))!, NOW), {})
})

test('40 bots that work every hour on two servers each take little room, in 7 days and in 30', () => {
  const size = (days: number) => {
    const time = newWorkTime(NOW - days * 24 * HOUR)
    time.servers.set('local', { name: LAPTOP, readAt: NOW }).set('00000000-0000-4000-8000-000000000001', { name: BOX, readAt: NOW })
    for (let b = 0; b < 40; b++) {
      const who = `id:00000000-0000-4000-8000-0000000001${String(b).padStart(2, '0')}`
      time.bots.set(who, `Made-up Bot ${b}`)
      for (let h = 0; h < days * 24; h++) for (const server of time.servers.keys()) Object.assign(sumOf(time, who, server, Math.floor(NOW / HOUR) - h), { own: 1234_000, workers: 3456_000 })
    }
    const { head, days: stored } = packTime(time)
    const each = [...stored.values()].map((d) => storedBytes(d))
    return { all: Math.round((storedBytes(head) + each.reduce((a, b) => a + b, 0)) / 1024), day: Math.round(Math.max(...each) / 1024) }
  }
  const [week, month] = [size(7), size(30)]
  assert.ok(week.all < 200 && month.all < 850, JSON.stringify({ week, month }))
  assert.ok(month.day < 40, 'and no value comes near the limit of the storage')
})
