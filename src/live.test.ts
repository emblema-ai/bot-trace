// Which workers are live, and whose they are, over made-up Orcas: a bot's worker can run on another
// Orca than the bot, in both directions, and each Orca has its own names for the others.
import { assert, test } from 'orca/testing'
import { compareWorkItems, buildModel, type HostData, type Model, type Start, type WorkLists } from './model'
import { toSnapshot } from './snapshot'

type Row = Record<string, unknown>
const NOW = Date.parse('2026-12-14T16:00:00Z')
const MINUTE = 60_000
const [LAPTOP, BOX, SPARE] = ['Laptop', 'Build Box', 'Spare Box']
/** What Build Box calls the laptop: not the name the panel has for it. */
const LAPTOP_THERE = 'My old laptop'

/** An Orca with these bots, whose Home chats rest. */
const orca = (mac: string, bots: string[], more: Partial<HostData> = {}): HostData => ({
  mac, local: mac === LAPTOP, ids: mac === LAPTOP ? [] : [`env-${mac}`], fetchedAt: NOW, readAt: { mail: NOW, items: NOW, workers: NOW, sessions: NOW, chats: NOW },
  messages: [], runs: [], workers: [], items: [], errors: [],
  worktrees: bots.map((bot) => ({ path: `/w/${bot}`, displayName: bot, bot, botHome: true, hostId: 'local', agents: [{ orcaSessionId: `home-${bot}`, state: 'done' }] })),
  bots: bots.map((name) => ({ id: `id-${name}`, name })),
  ...more
})
/** A worker as the Orca it runs on lists it. */
const runs = (id: string, more: Row = {}): Row => ({ dispatchId: id, state: 'ready', liveness: 'live', terminal: `term_${id}`, workspace: `app::/w/${id}`, host: 'local', server: null, run: null, session: `chat-${id}`, activity: 'working', ...more })
/** The same worker as the Orca lists it that started it, which knows little of it. */
const sent = (id: string, server: string, more: Row = {}): Row => ({ dispatchId: id, state: 'ready', liveness: null, terminal: null, workspace: null, host: server, server: 'env-other', run: `run_${id}`, session: null, activity: null, ...more })
/** The mail by which a bot started a worker: it says who coordinates the run. */
const started = (bot: string, id: string): Row => ({ id: `m_${id}`, type: 'handoff', from_handle: `orca_session_id:home-${bot}`, to_handle: `dispatch:${id}`, run_id: `run_${id}`, subject: `Task ${id}`, created_at: '2026-12-14T15:00:00Z', payload: JSON.stringify({ dispatchId: id }) })
const link = (ref: string, more: Row = {}): Row => ({ kind: 'dispatch', ref, latest: null, state: 'working', host: null, hostEnvironmentId: null, startedAt: NOW - 60 * MINUTE, ...more })
const item = (bot: string, number: number, links: Row[], more: Row = {}): Row => ({ number, title: `Item ${number}`, status: 'in_progress', owner: { name: bot }, bot, lastActivityAt: NOW - number * MINUTE, links, ...more })
const listOf = (bot: string, ...rows: Row[]): WorkLists => new Map([[bot, { rows: rows.map((r) => ({ title: `Work ${r.dispatchId}`, state: 'working', server: null, startedAt: NOW - 30 * MINUTE, ...r })), error: null }]])

const live = (m: Model) => m.liveWorkers.map((w) => `${w.dispatch} of ${w.bot} on ${w.mac}`).sort()
const loose = (m: Model) => ({ none: m.noWorker.map((i) => i.number), unseen: m.workerUnseen.map((i) => `${i.number} on ${i.on}`) })
/** The model is the same in whatever order the Orcas are read. */
function both(hosts: HostData[], work?: WorkLists): Model {
  const [one, other] = [buildModel(hosts, NOW, [], work), buildModel([...hosts].reverse(), NOW, [], work)]
  assert.deepEqual(live(other), live(one))
  assert.deepEqual(loose(other), loose(one))
  return one
}

test('a worker on another Orca counts once, for its bot, in both directions and by each of the ways to know it', () => {
  /** Ox lives on `home`, its worker runs on `away`, which `home` calls `name`. */
  const setup = (home: string, away: string, name: string, part: { mail?: boolean; link?: boolean; row?: boolean }) => [
    orca(home, ['Ox'], {
      messages: part.mail ? [started('Ox', 'ctx_a')] : [],
      workers: part.row ? [sent('ctx_a', name)] : [],
      items: part.link ? [item('Ox', 7, [link('ctx_a', { host: name })])] : []
    }),
    orca(away, ['Zoo'], { workers: [runs('ctx_a', { run: 'run_a' })] })
  ]
  for (const [home, away, name] of [[BOX, LAPTOP, LAPTOP_THERE], [LAPTOP, BOX, BOX]]) {
    const where = `from ${home} to ${away}`
    const one = [`ctx_a of Ox on ${away}`]
    // The bot's list of work, the coordinator of the run in the list of the bot's Orca, the bot's item.
    assert.deepEqual(live(both(setup(home, away, name, { row: true }), listOf('Ox', { dispatchId: 'ctx_a', server: name }))), one, `list of work ${where}`)
    assert.deepEqual(live(both(setup(home, away, name, { mail: true, row: true }))), one, `run ${where}`)
    assert.deepEqual(live(both(setup(home, away, name, { link: true }))), one, `item ${where}`)
    const all = both(setup(home, away, name, { mail: true, row: true, link: true }), listOf('Ox', { dispatchId: 'ctx_a', server: name }))
    assert.deepEqual(live(all), one, `all of them ${where}`)
    assert.deepEqual(all.liveWorkers[0].items?.map((i) => i.key), [`${home}:7`])
    assert.deepEqual([all.liveUnknown, all.notReached, loose(all)], [[], [], { none: [], unseen: [] }])
    // The Orca it runs on is not the one its bot lives on.
    assert.equal(all.botHomes.find((b) => b.name === 'Ox')?.mac, home)
    // Nothing says whose it is: it is in no bot's number, and said.
    const nobody = both(setup(home, away, name, { row: true }))
    assert.deepEqual([live(nobody), nobody.liveUnknown], [[], [{ mac: away, doing: 'working', dispatch: 'ctx_a', maybe: [], began: null, opened: null }]], where)
  }
})

test("a worker is of the bot that started it, not of another one that works with it or has its item", () => {
  const hosts = [orca(BOX, ['Ox', 'Zoo'], { messages: [started('Zoo', 'ctx_a')], workers: [runs('ctx_a', { run: 'run_ctx_a' })], items: [item('Ox', 7, [link('ctx_a')])] })]
  assert.deepEqual(live(both(hosts)), [`ctx_a of Zoo on ${BOX}`])
  // Two bots have it in their lists of work: that alone does not say whose it is.
  const shared: WorkLists = new Map([...listOf('Ox', { dispatchId: 'ctx_a' }), ...listOf('Zoo', { dispatchId: 'ctx_a' })])
  assert.deepEqual(live(both(hosts, shared)), [`ctx_a of Zoo on ${BOX}`])
  // One does, and that is Orca's own word.
  assert.deepEqual(live(both(hosts, listOf('Ox', { dispatchId: 'ctx_a' }))), [`ctx_a of Ox on ${BOX}`])
})

test('a follow-up counts once, as the newest worker of its session, and has the items of the one before', () => {
  // Ox's item still names the first worker, and says which one goes on from it.
  const items = [item('Ox', 7, [link('ctx_1', { latest: 'ctx_2', host: LAPTOP_THERE })])]
  const box = orca(BOX, ['Ox'], { items })
  const rows = (first: Row) => [orca(LAPTOP, [], { workers: [runs('ctx_2', { session: 'chat', terminal: 'term' }), runs('ctx_1', { session: 'chat', terminal: 'term', ...first })] }), box]
  for (const first of [{ state: 'succeeded' }, { state: 'ready' }, { state: 'ready', liveness: 'exited' }]) {
    const m = both(rows(first))
    assert.deepEqual(live(m), [`ctx_2 of Ox on ${LAPTOP}`], JSON.stringify(first))
    assert.deepEqual(m.liveWorkers[0].items?.map((i) => i.number), [7])
    assert.deepEqual(loose(m), { none: [], unseen: [] })
  }
  // The list of its Orca goes back too far for the first one: the link alone says it.
  assert.deepEqual(live(both([orca(LAPTOP, [], { workers: [runs('ctx_2')] }), box])), [`ctx_2 of Ox on ${LAPTOP}`])
  // A session without an item of its own keeps the one of the worker before it in the same terminal.
  const same = both([orca(BOX, ['Ox'], { items: [item('Ox', 7, [link('ctx_1')])], workers: [runs('ctx_2', { terminal: 'term' }), runs('ctx_1', { terminal: 'term', state: 'succeeded' })] })])
  assert.deepEqual(same.liveWorkers[0].items?.map((i) => i.number), [7])
})

test('one worker with four items is one; two workers with one item are two; the items come in their order', () => {
  const four = [
    item('Ox', 1, [link('ctx_a')], { status: 'waiting', lastActivityAt: NOW }),
    item('Ox', 2, [link('ctx_a')], { lastActivityAt: NOW - 9 * MINUTE }),
    item('Ox', 3, [link('ctx_a')], { lastActivityAt: NOW - 2 * MINUTE }),
    item('Zoo', 4, [link('ctx_a')], { status: 'planned' })
  ]
  const one = both([orca(BOX, ['Ox', 'Zoo'], { messages: [started('Ox', 'ctx_a')], workers: [runs('ctx_a')], items: four })])
  assert.equal(one.liveWorkers.length, 1)
  // In progress before the others, and of those the newest change first.
  assert.deepEqual(one.liveWorkers[0].items?.map((i) => i.number), [3, 2, 1, 4])
  assert.deepEqual(toSnapshot(one, NOW).liveWorkers[0].items?.[0], { key: `${BOX}:3`, mac: BOX, bot: 'Ox', botId: 'id-Ox', number: 3, title: 'Item 3', status: 'in_progress', changedAt: NOW - 2 * MINUTE })

  const two = both([orca(BOX, ['Ox'], { workers: [runs('ctx_a'), runs('ctx_b')], items: [item('Ox', 7, [link('ctx_a'), link('ctx_b')])] })])
  assert.deepEqual(live(two), [`ctx_a of Ox on ${BOX}`, `ctx_b of Ox on ${BOX}`])
  assert.deepEqual(two.liveWorkers.map((w) => w.items?.map((i) => i.number)), [[7], [7]])
  assert.deepEqual(loose(two), { none: [], unseen: [] })
  // A status that only a later Orca has comes last.
  const statuses = ['paused', 'planned', 'waiting', 'needs_you', 'in_progress'].map((status, i) => ({ ...two.openItems[0], status, number: i }))
  assert.deepEqual(statuses.sort(compareWorkItems).map((i) => i.status), ['in_progress', 'needs_you', 'waiting', 'planned', 'paused'])
})

test('items in progress without an open worker are listed once, and nothing else is', () => {
  const items = [
    item('Ox', 1, []),
    item('Ox', 2, [link('ctx_done', { state: 'succeeded' })]),
    item('Ox', 3, [link('ctx_stopped', { state: 'stopped' })]),
    item('Ox', 4, [link('ctx_here')]),
    item('Ox', 5, [link('ctx_away', { host: LAPTOP_THERE })]),
    item('Ox', 6, [link('ctx_first', { state: 'succeeded', latest: 'ctx_next' })]),
    // Kept open after it reported: that is no worker any more.
    item('Ox', 7, [link('ctx_kept', { state: 'succeeded' })]),
    ...['planned', 'waiting', 'needs_you', 'stale'].map((status, i) => item('Ox', 10 + i, [], { status }))
  ]
  const workers = [runs('ctx_here'), runs('ctx_done', { state: 'succeeded', liveness: 'exited' }), runs('ctx_stopped', { state: 'stopped', liveness: 'exited' }), runs('ctx_next'), runs('ctx_kept', { state: 'succeeded' })]
  const m = both([orca(BOX, ['Ox'], { items, workers }), orca(LAPTOP, [], { workers: [runs('ctx_away')] })])
  assert.deepEqual(loose(m), { none: [1, 2, 3, 7], unseen: [] }, 'the newest change first')
  assert.deepEqual(live(m), [`ctx_away of Ox on ${LAPTOP}`, `ctx_here of Ox on ${BOX}`, `ctx_next of Ox on ${BOX}`])
  assert.deepEqual(m.items.map((i) => i.number), [12], 'only the one in Needs you waits for the owner')
  assert.equal(m.openItems.length, items.length)
})

test('of an Orca that cannot be read no worker counts, and what it had is said', () => {
  const items = [item('Ox', 7, [link('ctx_a', { host: LAPTOP_THERE })]), item('Ox', 8, [])]
  const box = (more: Partial<HostData> = {}) => orca(BOX, ['Ox'], { items, messages: [started('Ox', 'ctx_a')], workers: [sent('ctx_a', LAPTOP_THERE), sent('ctx_b', LAPTOP_THERE, { state: 'succeeded' })], ...more })
  const own = [runs('ctx_a', { run: 'run_ctx_a' }), runs('ctx_c'), runs('ctx_b')]
  assert.deepEqual(live(both([box(), orca(LAPTOP, ['Zoo'], { workers: own })])), [`ctx_a of Ox on ${LAPTOP}`])
  // It was read before: what it had then is not counted now. The Orca of its bot knows that one ended.
  const lost = both([box(), orca(LAPTOP, ['Zoo'], { workers: own, unreached: true })])
  assert.deepEqual([live(lost), lost.liveUnknown], [[], []])
  assert.deepEqual(lost.notReached.map((n) => [n.dispatch, n.bot, n.mac]).sort(), [['ctx_a', 'Ox', LAPTOP], ['ctx_c', null, LAPTOP]])
  assert.deepEqual(loose(lost), { none: [8], unseen: [`7 on ${LAPTOP}`] })
  const snap = toSnapshot(lost, NOW)
  assert.deepEqual(snap.notReached, [{ mac: LAPTOP, bot: 'Ox', workers: 1 }, { mac: LAPTOP, bot: null, workers: 1 }])
  assert.deepEqual(snap.hosts.map((h) => h.reached), [true, false])
  // It was never read, or is one that Bot Trace does not read at all: it goes by the name the other has for it.
  for (const never of [[box(), orca(LAPTOP, [], { unreached: true, worktrees: [], bots: [] })], [box()]]) {
    const m = both(never)
    assert.deepEqual([live(m), loose(m)], [[], { none: [8], unseen: [`7 on ${LAPTOP_THERE}`] }])
    assert.deepEqual(m.notReached.map((n) => [n.dispatch, n.bot, n.mac]), [['ctx_a', 'Ox', LAPTOP_THERE]])
  }
  // The other way round: the bot is here, and the server where its worker runs does not answer.
  const here = orca(LAPTOP, ['Ox'], { items: [item('Ox', 7, [link('ctx_a', { host: BOX, hostEnvironmentId: `env-${BOX}` })])], workers: [sent('ctx_a', BOX)] })
  const server = both([here, orca(BOX, ['Zoo'], { unreached: true })])
  assert.deepEqual([live(server), loose(server)], [[], { none: [], unseen: [`7 on ${BOX}`] }])
  // Its bot is not called idle, as nobody knows whether something of it runs.
  assert.deepEqual(server.notReached.map((n) => n.bot), ['Ox'])
})

test('an item whose worker began after the workers were read is not called one without', () => {
  const at = (items: number, workers: number, begun: number) =>
    both([orca(BOX, ['Ox'], { readAt: { mail: NOW, items, workers, sessions: workers, chats: NOW }, items: [item('Ox', 7, [link('ctx_new', { startedAt: begun })])] })])
  assert.deepEqual(loose(at(NOW, NOW - 5 * MINUTE, NOW - MINUTE)), { none: [], unseen: ['7 on null'] })
  // It began before that read, which did not have it: it is over.
  assert.deepEqual(loose(at(NOW, NOW - 5 * MINUTE, NOW - 9 * MINUTE)), { none: [7], unseen: [] })
  assert.deepEqual(loose(at(NOW, NOW, NOW - MINUTE)), { none: [7], unseen: [] })
})

test('what a worker does now is what its chat says, since when, and the list of workers where that says more', () => {
  const chat = (state: string) => ({ path: '/w/a', displayName: 'a', bot: 'Ox', hostId: 'local', agents: [{ orcaSessionId: 'chat-ctx_a', state, stateStartedAt: NOW - 4 * MINUTE }] })
  const doing = (state: string, activity: string | null) => {
    const box = orca(BOX, ['Ox'], { workers: [runs('ctx_a', { activity })], items: [item('Ox', 7, [link('ctx_a')])] })
    const [w] = both([{ ...box, worktrees: [...box.worktrees, chat(state)] }]).liveWorkers
    return [w.doing, w.since === null ? null : (NOW - w.since) / MINUTE]
  }
  // The chats are read each minute, the workers every ten.
  assert.deepEqual(doing('working', 'done'), ['working', 4])
  assert.deepEqual(doing('done', 'working'), ['resting', 4])
  assert.deepEqual(doing('done', 'command'), ['command', 4])
  assert.deepEqual(doing('waiting', 'working'), ['answer', 4])
  assert.deepEqual(doing('dancing', 'working'), ['working', null])
})

test('the items of a worker are unknown, and not none, while the items of its bot were never read', () => {
  const box = (items: number | null) => orca(BOX, ['Ox'], { workers: [runs('ctx_a', { run: 'run_ctx_a' })], messages: [started('Ox', 'ctx_a')], readAt: { mail: NOW, items, workers: NOW, sessions: NOW, chats: NOW } })
  assert.equal(both([box(null)]).liveWorkers[0].items, null)
  assert.deepEqual(both([box(NOW)]).liveWorkers[0].items, [])
})

test('a follow-up is open since the first of its session began, on whatever Orca it runs', () => {
  const HOUR = 60 * MINUTE
  const [first, second, third] = [NOW - 5 * HOUR - 23 * MINUTE, NOW - 2 * HOUR, NOW - 20_000]
  const chain: [string, Start][] = [['ctx_3', { at: third, after: 'ctx_2' }], ['ctx_2', { at: second, after: 'ctx_1' }], ['ctx_1', { at: first, after: null }]]
  const since = NOW - 25 * MINUTE
  const chat = { path: '/w/a', displayName: 'a', bot: null, hostId: 'local', agents: [{ orcaSessionId: 'chat-ctx_3', state: 'working', stateStartedAt: since }] }
  /** The worker as the snapshot has it: its bot lives on `home`, and it runs on `away`. */
  const row = (home: string, away: string, starts: [string, Start][], work = listOf('Ox', { dispatchId: 'ctx_3', startedAt: third })) => {
    const runner: Partial<HostData> = { workers: [runs('ctx_3')], starts: new Map(starts) }
    const at = away === home ? [orca(home, ['Ox'], runner)] : [orca(home, ['Ox']), orca(away, ['Zoo'], runner)]
    const m = both(at.map((h) => (h.mac === away ? { ...h, worktrees: [...h.worktrees, chat] } : h)), work)
    const [w] = toSnapshot(m, NOW, work).liveWorkers
    assert.deepEqual([w.bot, w.mac, w.since], ['Ox', away, since])
    return [w.began, w.followUp]
  }
  for (const [home, away] of [[BOX, BOX], [BOX, LAPTOP], [LAPTOP, BOX]]) assert.deepEqual(row(home, away, chain), [first, true], `of ${home} on ${away}`)
  // The chain could not be read to its end: the oldest start that is known, but none later than what it does now.
  assert.deepEqual(row(BOX, LAPTOP, chain.slice(0, 2)), [second, true])
  assert.deepEqual(row(BOX, LAPTOP, chain.slice(0, 1)), [since, true])
  assert.deepEqual(row(BOX, LAPTOP, []), [since, false])
  // A chain that goes round ends, and a worker that is no follow-up has its own start.
  assert.deepEqual(row(BOX, BOX, [['ctx_3', { at: third, after: 'ctx_2' }], ['ctx_2', { at: second, after: 'ctx_3' }]]), [second, true])
  assert.deepEqual(row(BOX, BOX, [['ctx_3', { at: second, after: null }]]), [second, false])
  // Of a chain without its times, the list of work and the items may know some.
  assert.deepEqual(row(BOX, BOX, [['ctx_3', { at: null, after: 'ctx_1' }], ['ctx_1', { at: null, after: null }]], listOf('Ox', { dispatchId: 'ctx_3', startedAt: third }, { dispatchId: 'ctx_1', startedAt: first })), [first, true])
  const nobody = both([orca(BOX, ['Zoo'], { workers: [runs('ctx_3')], starts: new Map(chain) })])
  assert.deepEqual(nobody.liveUnknown.map((w) => w.began), [first])
})

test('a session that was opened again for a follow-up is open since then, and one that goes on since before', () => {
  const [first, second, third] = [NOW - 300 * MINUTE, NOW - 40 * MINUTE, NOW - MINUTE]
  const chain: [string, Start][] = [['ctx_3', { at: third, after: 'ctx_2' }], ['ctx_2', { at: second, after: 'ctx_1' }], ['ctx_1', { at: first, after: null }]]
  const of = (openedFor: string | null, starts = chain, more: Partial<HostData> = {}, listedAt = third) => {
    const hosts = (bot: string) => [orca(BOX, [bot], { workers: [runs('ctx_3', { openedFor })], starts: new Map(starts), ...more })]
    const work = listOf('Ox', { dispatchId: 'ctx_3', startedAt: listedAt })
    const [w] = toSnapshot(both(hosts('Ox'), work), NOW, work).liveWorkers
    // The same for one whose bot is not known, as far as its Orca knows it.
    const [nobody] = toSnapshot(both(hosts('Zoo')), NOW).liveUnknown
    if (starts.length > 0) assert.deepEqual([nobody.began, nobody.opened], [w.began, w.opened])
    else assert.deepEqual([nobody.began, nobody.opened], [null, null])
    return [w.began, w.opened]
  }
  assert.deepEqual(of('ctx_3'), [first, third], 'opened again for the newest')
  assert.deepEqual(of('ctx_2'), [first, second], 'opened again for the one before, and goes on')
  assert.deepEqual(of('ctx_1'), [first, first], 'open all the time')
  // An Orca that does not say it, or a start that is not known: as long as the worker is there.
  assert.deepEqual(of(null), [first, first])
  assert.deepEqual(of('ctx_1', chain.slice(0, 2)), [second, second])
  // The start could not be read, but the read is known that had it first. That one says nothing of a session that
  // was there before it.
  const unread: [string, Start][] = [['ctx_3', { at: null, after: 'ctx_1' }], ['ctx_1', { at: first, after: null }]]
  const seen = { firstSeen: new Map([['ctx_3', third + 30_000]]) }
  assert.deepEqual(of('ctx_3', unread, seen), [first, third + 30_000])
  assert.deepEqual(of('ctx_2', unread, seen), [first, first])
  // What only the bot's list of work knows of its start counts for both.
  assert.deepEqual(of(null, [], {}, second), [second, second])
})
