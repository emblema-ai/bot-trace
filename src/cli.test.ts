// Merging the newest messages into the mail Bot Trace holds for an Orca, the workers with an open
// session and what they work on, and failed commands.
import { assert, test } from 'orca/testing'
import { BOT_READS_AT_ONCE, INBOX_LIMIT, collectHost, execRunner, failureOf, hostsToRead, listServers, measured, mergeMessages, readWork, serverSettings, type HostCache, type Runner } from './cli'
import type { WorkLists } from './model'

const msg = (id: string, at: string, sequence = 0, subject = id) => ({ id, created_at: at, sequence, subject })

test('merging keeps one copy of each message, the one read last, newest first', () => {
  const held = [msg('a3', '2026-12-14T10:03:00Z', 3), msg('a2', '2026-12-14T10:02:00Z', 2), msg('a1', '2026-12-14T10:01:00Z', 1)]
  const fresh = [
    msg('a5', '2026-12-14T10:05:00Z', 5),
    msg('a4', '2026-12-14T10:04:00Z', 4),
    msg('a3', '2026-12-14T10:03:00Z', 3, 'a3 answered')
  ]
  const merged = mergeMessages(held, fresh)
  assert.deepEqual(merged.map((m) => m.id), ['a5', 'a4', 'a3', 'a2', 'a1'])
  assert.equal(merged.find((m) => m.id === 'a3')?.subject, 'a3 answered')
  // Merging the same read again changes nothing.
  assert.deepEqual(mergeMessages(merged, fresh), merged)
})

test('merging orders by time, then sequence, whatever order the reads came in', () => {
  const merged = mergeMessages(
    [msg('b', '2026-12-14T10:00:00Z', 7), msg('late', '2026-12-14T11:00:00Z', 1)],
    [msg('a', '2026-12-14T10:00:00Z', 9), msg('early', '2026-12-14T09:00:00Z', 50)]
  )
  assert.deepEqual(merged.map((m) => m.id), ['late', 'a', 'b', 'early'])
  for (let i = 1; i < merged.length; i++) assert.ok(Date.parse(String(merged[i - 1].created_at)) >= Date.parse(String(merged[i].created_at)))
})

test('merging keeps the newest 3000 and drops rows without an id', () => {
  const held = Array.from({ length: INBOX_LIMIT }, (_, i) => msg(`old${i}`, new Date(Date.parse('2026-12-10T00:00:00Z') + i * 1000).toISOString(), i))
  const fresh = [msg('new1', '2026-12-14T00:00:00Z', 1), msg('new2', '2026-12-14T00:00:01Z', 2), { subject: 'no id' }, { id: '', subject: 'empty id' }]
  const merged = mergeMessages(held, fresh)
  assert.equal(merged.length, INBOX_LIMIT)
  assert.deepEqual(merged.slice(0, 2).map((m) => m.id), ['new2', 'new1'])
  assert.ok(!merged.some((m) => m.id === 'old0' || m.id === 'old1'), 'the two oldest made room')
  assert.equal(new Set(merged.map((m) => m.id)).size, INBOX_LIMIT)
})

test('a failed command never repeats what it printed, which may be mail', async () => {
  // A real process that prints half an inbox and then fails. Without a Node on this computer, Orca runs the tests, and
  // it would open instead.
  if (!process.env.ELECTRON_RUN_AS_NODE) {
    const run = execRunner(process.execPath, { BODY: 'SECRET-TEXT' })
    const half = `process.stdout.write('{"ok":true,"result":{"messages":[{"body":"' + process.env.BODY); `
    await assert.rejects(run(['-e', `${half} process.exitCode = 3`]), / failed: exit code 3$/)
    await assert.rejects(run(['-e', `${half} console.error('connection lost'); process.exitCode = 1`]), / failed: connection lost$/)
  }
  const cut = '{"ok":true,"result":{"messages":[{"body":"SECRET-TEXT"'
  assert.equal(failureOf({ killed: true, code: null }, cut, ''), 'no answer in time')
  assert.equal(failureOf({ code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' }, cut, ''), 'it printed too much')
  assert.equal(failureOf({ code: 'ENOENT' }, '', ''), 'it did not run (ENOENT)')
  // With --json the CLI prints its own error, and that is the best reason there is.
  assert.equal(failureOf({ code: 1 }, '{"ok":false,"error":{"code":"unknown_bot","message":"No bot is called\\nHelper."}}', ''), 'No bot is called Helper.')
})

const ok = (result: Record<string, unknown>) => JSON.stringify({ ok: true, result })

test('a worker that runs for days counts although the worker list no longer has it, and its state now goes along', async () => {
  const full = (id: string, workerState: string, stage: Record<string, unknown> | null, verdict = 'live', chat: Record<string, unknown> = {}) => ({
    dispatchId: id, workerState, agentTerminalHandle: `term_${id}`, ...chat,
    projection: { workspace: { id: `app::/w/${id}` }, host: { kind: 'local', id: 'local' }, ...(stage ? { stage } : {}), liveness: { verdict } }
  })
  // Orca started a chat for this one; the next one's work went to a chat that was there.
  const newest = full('new', 'ready', { activity: 'working' }, 'live', { runId: 'run_new', resource: { endpointId: 'e1', endpointIncarnation: 'structured:sess-new', originDispatchId: 'new' } })
  const lists: Record<string, unknown[]> = {
    active: [
      newest,
      full('old', 'ready', { activity: 'done', backgroundWait: { since: 1, commands: 1 } }, 'live', { agentTerminalHandle: 'orca_session_id:sess-old', resource: { endpointIncarnation: 'other:x', originDispatchId: 'before' } })
    ],
    // An ended worker, a closed session, and rows with parts missing: none of them is live.
    retained: [full('rest', 'ready', null), full('over', 'succeeded', { activity: 'done' }), full('shut', 'ready', { activity: 'done' }, 'exited'), { dispatchId: 'bare', workerState: 'ready', projection: null }]
  }
  let down = false
  const run: Runner = async (args) => {
    if (args[1] !== 'worker-list') return ok({ messages: [], runs: [], worktrees: [], bots: [] })
    // The newest ones, and one that this Orca's run has on a paired server: that row knows little.
    if (!args.includes('--terminal-state')) return ok({ workers: [newest, { dispatchId: 'away', runId: 'run_away', workerState: 'ready', server: { environmentId: 'env-box', name: 'The box', asOf: 1 } }] })
    if (down) throw new Error('no answer in time')
    return ok({ workers: lists[args[args.indexOf('--terminal-state') + 1]] })
  }
  const cache: HostCache = new Map()
  const read = () => collectHost(run, { mac: 'Laptop', environment: null }, 1, cache, { inbox: 'all', directory: true, sessions: true, items: true, usage: false, told: false })
  const { workers, errors } = await read()
  assert.deepEqual(errors, [])
  assert.deepEqual(workers.map((w) => [w.dispatchId, w.liveness, w.activity]), [['new', 'live', 'working'], ['away', null, null], ['old', 'live', 'command'], ['rest', 'live', null]])
  // Each says which chat it is; one in a plain terminal has none.
  assert.deepEqual(workers.map((w) => w.session), ['sess-new', null, 'sess-old', null])
  assert.deepEqual(workers[2], { dispatchId: 'old', state: 'ready', liveness: 'live', terminal: 'orca_session_id:sess-old', workspace: 'app::/w/old', host: 'local', server: null, run: null, session: 'sess-old', openedFor: 'before', activity: 'command' })
  assert.deepEqual(workers[1], { dispatchId: 'away', state: 'ready', liveness: null, terminal: null, workspace: null, host: 'The box', server: 'env-box', run: 'run_away', session: null, openedFor: null, activity: null })
  assert.equal(workers[0].run, 'run_new')
  // And which worker its session was opened for: itself, or one before it that it goes on from.
  assert.deepEqual(workers.map((w) => w.openedFor), ['new', null, 'before', null])
  // The list alone fails: what was held stays, and the Orca is not called fully read.
  down = true
  const later = await read()
  assert.equal(later.workers.length, 4)
  assert.equal(later.errors.length, 1)
  assert.match(later.errors[0], /no answer in time/)
})

test('a list of workers of several pages is read to its end, and so are the items', async () => {
  const cursors: string[] = []
  const run: Runner = async (args) => {
    const cursor = args.includes('--cursor') ? args[args.indexOf('--cursor') + 1] : null
    if (cursor) cursors.push(`${args[1]}${args.includes('--full') ? ' full' : ''} ${args.includes('--terminal-state') ? args[args.indexOf('--terminal-state') + 1] : 'all'} ${cursor}`)
    const page = cursor === null ? 1 : Number(cursor.slice(1))
    if (args[0] === 'bot' && args[1] === 'list') return ok({ bots: [{ id: 'b', name: 'Docs Bot' }] })
    if (args[1] === 'item') return ok({ items: [{ number: page, status: 'in_progress', title: 'x', links: [] }], nextCursor: page < 2 ? 'c2' : null })
    if (args[1] !== 'worker-list') return ok({ messages: [], runs: [], worktrees: [] })
    // The full list has its cursor in `page`. A worker that runs for days is on the last one.
    const next = page < 3 ? `c${page + 1}` : null
    const id = `${args.includes('--terminal-state') ? 'open' : 'all'}${page}`
    const full = (dispatchId: string) => ({ dispatchId, runId: `run_${dispatchId}`, workerState: 'ready', projection: { liveness: { verdict: 'live' }, stage: { activity: 'working' } } })
    if (!args.includes('--full')) return ok({ workers: [{ dispatchId: id, state: 'ready', liveness: 'live' }, ...(page === 3 ? [{ dispatchId: 'open2', state: 'ready', liveness: 'live' }] : [])], nextCursor: next })
    return ok({ workers: [full(id)], page: { limit: 100, nextCursor: next } })
  }
  const { workers, items, errors } = await collectHost(run, { mac: 'Laptop', environment: null }, 1, new Map(), { inbox: 'all', directory: true, sessions: true, items: true, usage: false, told: false })
  assert.deepEqual(errors, [])
  assert.deepEqual(workers.map((w) => w.dispatchId), ['all1', 'all2', 'all3', 'open2', 'open1', 'open3'])
  // Only the newest come from the full list; one with an open session has its full row all the same.
  assert.deepEqual(workers.map((w) => w.run ?? null), ['run_all1', null, null, 'run_open2', 'run_open1', 'run_open3'])
  assert.equal(workers[3].activity, 'working')
  assert.deepEqual(items.map((i) => i.number), [1, 2])
  assert.deepEqual(cursors.sort(), ['item all c2', 'worker-list all c2', 'worker-list all c3', 'worker-list full active c2', 'worker-list full active c3', 'worker-list full retained c2', 'worker-list full retained c3'])
})

test('an Orca whose workers cannot be read is not reached, until they are read again; its directory is read as soon as it answers', async () => {
  let down = new Set<string>()
  const calls: string[] = []
  const run: Runner = async (args) => {
    const command = args.slice(0, 2).join(' ')
    calls.push(command)
    if (down.has(command)) throw new Error('no answer in time')
    return ok({ messages: [], runs: [], workers: [], worktrees: [], bots: [] })
  }
  const cache: HostCache = new Map()
  const pass = async (directory: boolean, ...broken: string[]) => {
    down = new Set(broken)
    calls.length = 0
    const { unreached } = await collectHost(run, { mac: 'Laptop', environment: null }, 1, cache, { inbox: 'newest', directory, sessions: false, items: false, usage: false, told: false })
    return [unreached, calls.filter((c) => c === 'orchestration worker-list').length]
  }
  assert.deepEqual(await pass(true), [false, 3])
  // Mail alone says nothing about the workers.
  assert.deepEqual(await pass(false, 'orchestration inbox'), [false, 0])
  assert.deepEqual(await pass(true, 'orchestration worker-list'), [true, 3])
  // The next pass tries again, but not while the Orca does not answer at all.
  assert.deepEqual(await pass(false, 'worktree ps', 'orchestration worker-list'), [true, 0])
  assert.deepEqual(await pass(false), [false, 3])
  assert.deepEqual(await pass(false), [false, 0])
  assert.deepEqual(await pass(false, 'worktree ps'), [true, 0])
})

test('every pass reads what the chats do now, and says when; a read that fails keeps the last answer with its time', async () => {
  const calls: string[] = []
  let state = 'working'
  let down = false
  const run: Runner = async (args) => {
    calls.push(args.slice(0, 2).join(' '))
    if (args[0] === 'worktree' && down) throw new Error('no answer in time')
    return ok({ messages: [], runs: [], workers: [], bots: [], worktrees: [{ path: '/w/docs', bot: 'Docs Bot', botHome: true, agents: [{ orcaSessionId: 's', state }] }] })
  }
  const cache: HostCache = new Map()
  const at = async (now: number, plan: Parameters<typeof collectHost>[4]) => {
    calls.length = 0
    const { worktrees, readAt, errors } = await collectHost(run, { mac: 'Laptop', environment: null }, now, cache, plan)
    return { state: (worktrees[0].agents as { state: string }[])[0].state, chats: readAt?.chats, workers: readAt?.workers, errors: errors.length }
  }
  const fast = { inbox: 'newest', directory: false, sessions: false, items: false, usage: false, told: false } as const
  assert.deepEqual(await at(1_000, { inbox: 'all', directory: true, sessions: true, items: true, usage: false, told: false }), { state: 'working', chats: 1_000, workers: 1_000, errors: 0 })
  state = 'done'
  assert.deepEqual(await at(2_000, fast), { state: 'done', chats: 2_000, workers: 1_000, errors: 0 })
  assert.deepEqual(calls.sort(), ['orchestration inbox', 'worktree ps'], 'one command more than the mail, and no other')
  state = 'working'
  down = true
  assert.deepEqual(await at(3_000, fast), { state: 'done', chats: 2_000, workers: 1_000, errors: 1 })
})

test('the work of each bot with a live worker is read once, on its own Orca, a few at a time; one that fails hides no other', async () => {
  const bots = Array.from({ length: 11 }, (_, i) => `Bot ${i}`)
  const live = [...bots, ...bots, 'Nowhere']
  const box = { mac: 'Build Box', environment: 'env-box' }
  const laptop = { mac: 'Laptop', environment: null }
  const calls: string[] = []
  let [now, peak] = [0, 0]
  const run: Runner = async (args) => {
    calls.push(args.join(' '))
    peak = Math.max(peak, ++now)
    await new Promise((resolve) => setTimeout(resolve, 1))
    now--
    const bot = args[args.indexOf('--bot') + 1]
    if (bot === 'Bot 3') throw new Error('no answer in time')
    return bot === 'Bot 4' ? 'half an ans' : ok({ items: [{ dispatchId: bot, title: `New of ${bot}` }] })
  }
  const held: WorkLists = new Map([['Bot 3', { rows: [{ dispatchId: 'Bot 3', title: 'From before' }], error: null }], ['Gone', { rows: [], error: null }]])
  const work = await readWork(run, live, (bot) => (bot === 'Nowhere' ? 'Spare Box did not answer' : bot === 'Bot 10' ? laptop : box), held)
  assert.equal(calls.length, 11)
  assert.ok(calls.includes('bot work list --json --bot Bot 0 --environment env-box'))
  assert.ok(calls.includes('bot work list --json --bot Bot 10'))
  assert.equal(peak, BOT_READS_AT_ONCE + 1, 'four on one Orca, and the one of the other')
  assert.deepEqual([...work.keys()].sort(), [...bots, 'Nowhere'].sort(), 'a bot without a live worker is dropped')
  assert.deepEqual(work.get('Bot 3'), { rows: [{ dispatchId: 'Bot 3', title: 'From before' }], error: 'no answer in time' })
  assert.equal(work.get('Bot 4')?.rows.length, 0)
  assert.ok(work.get('Bot 4')?.error)
  assert.equal(work.get('Nowhere')?.error, 'Spare Box did not answer')
  for (const bot of ['Bot 0', 'Bot 5', 'Bot 10']) assert.deepEqual(work.get(bot), { rows: [{ dispatchId: bot, title: `New of ${bot}` }], error: null })
})

test('a computer is measured from what Orca says of it, in few digits; Windows has no load, and half an answer counts for nothing', () => {
  const answer = (more: Record<string, unknown> = {}) => ({ host: { loadAverage1m: 12.3456, cpuCoreCount: 8, availableMemory: 10 * 2 ** 30, totalMemory: 32 * 2 ** 30, ...more } })
  const at = 10 * 3_600_000
  const first = measured(answer(), null, at, 'darwin')
  assert.deepEqual(first, { cores: 8, total: 32 * 2 ** 30, readings: [{ at, load: 12.35, free: 0.313, workers: null }], hours: [] })
  const hours = [{ at, workers: 2, readings: 30, load: 5, used: 12 }]
  assert.deepEqual(measured(answer(), { ...first, hours }, at + 9 * 3_600_000).hours, hours, 'the summary stays longer')
  // The next one goes behind it, and what is 5 hours old goes.
  assert.deepEqual(measured(answer({ loadAverage1m: 0 }), first, at + 120_000, null).readings.map((r) => [r.at, r.load]), [[at, 12.35], [at + 120_000, 0]])
  assert.equal(measured(answer(), first, at + 5 * 3_600_000, null).readings.length, 1)
  assert.equal(measured(answer({ loadAverage1m: 0 }), null, at, 'win32').readings[0].load, null)
  for (const broken of [{}, answer({ loadAverage1m: null }), answer({ cpuCoreCount: 0 }), answer({ totalMemory: 0 }), answer({ availableMemory: 'much' })]) assert.throws(() => measured(broken, null, at), /no load or memory in the answer/)
})

test('the id of an installation of Orca is its own word, and before the first read that of the list of servers', async () => {
  const [server] = await listServers(async () => JSON.stringify({ ok: true, result: { environments: [{ id: 'env-box', name: 'Build Box', runtimeId: 'rt-1', installationId: 'inst-box' }] } }))
  const hosts = hostsToRead([server], serverSettings({}))
  assert.deepEqual(hosts.map((h) => h.installation ?? null), [null, 'inst-box'])
  let down = true
  const run: Runner = async (args) => {
    if (down) throw new Error('Could not reach it')
    return JSON.stringify({ ok: true, result: args[0] === 'worktree' ? { worktrees: [], installationId: args.includes('--environment') ? 'inst-box' : 'inst-laptop' } : {} })
  }
  const cache: HostCache = new Map()
  const read = async () => (await Promise.all(hosts.map((h) => collectHost(run, h, 1, cache, { inbox: 'newest', directory: false, sessions: false, items: false, usage: false, told: false })))).map((h) => h.installation)
  assert.deepEqual(await read(), [null, 'inst-box'])
  down = false
  assert.deepEqual(await read(), ['inst-laptop', 'inst-box'])
  down = true
  assert.deepEqual(await read(), ['inst-laptop', 'inst-box'], 'a read that fails takes nothing away')
})

test('a worker is new from the read that has it first, but not when the reads are far apart', async () => {
  let open: string[] = ['a']
  const row = (id: string) => ({ dispatchId: id, runId: null, workerState: 'ready', agentTerminalHandle: `term_${id}`, projection: { liveness: { verdict: 'live' }, host: { id: 'local' } } })
  const run: Runner = async (args) => {
    const workers = args.includes('active') ? open.map(row) : args.includes('retained') ? [] : ['a', 'gone'].map(row)
    return JSON.stringify({ ok: true, result: { messages: [], runs: [], workers, worktrees: [], bots: [] } })
  }
  const cache: HostCache = new Map()
  const at = async (now: number, directory = false) => {
    const { firstSeen, workers } = await collectHost(run, { mac: 'Laptop', environment: null }, now, cache, { inbox: 'newest', directory, sessions: true, items: false, usage: false, told: false })
    return [Object.fromEntries(firstSeen ?? []), workers.filter((w) => w.liveness === 'live').map((w) => w.dispatchId)]
  }
  const minute = 60_000
  assert.deepEqual(await at(minute, true), [{}, ['a', 'gone']], 'nobody knows since when those of the first read run')
  open = ['a', 'b']
  assert.deepEqual(await at(2 * minute), [{ b: 2 * minute }, ['b', 'a', 'gone']])
  // One that ended is not open any more, although the longer list, which is older, still says so.
  open = ['b']
  assert.deepEqual(await at(3 * minute), [{ b: 2 * minute }, ['b', 'gone']])
  open = ['b', 'c']
  assert.deepEqual((await at(30 * minute))[0], { b: 2 * minute })
})

test('a follow-up is followed back to the first of its session, on its own Orca, and no worker is asked for twice', async () => {
  // Nine in a row, the newest first; each knows only the one before it.
  const after: Record<string, string | null> = { one: null, ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`f${i + 1}`, i === 0 ? 'f0' : `f${i}`])), f0: null }
  let open = ['f8', 'one']
  let broken: string | null = null
  const asked: string[] = []
  const run: Runner = async (args) => {
    if (args[1] === 'worker-show') {
      assert.deepEqual([args.slice(0, 4), args.slice(6)], [['orchestration', 'worker-show', '--json', '--full'], ['--environment', 'env-box']])
      const id = args[5]
      asked.push(id)
      if (id === broken) throw new Error('no answer in time')
      return ok({ dispatch: { id, dispatchedAt: `2026-12-14 1${id === 'one' ? 9 : id.slice(1)}:30:00`, createdAt: '2026-12-14 09:00:00', followUpOf: after[id] } })
    }
    const workers = args.includes('active') ? open.map((id) => ({ dispatchId: id, runId: null, workerState: 'ready', projection: { liveness: { verdict: 'live' } } })) : [{ dispatchId: 'over', workerState: 'succeeded', projection: { liveness: { verdict: 'live' } } }, { dispatchId: 'shut', workerState: 'ready', projection: { liveness: { verdict: 'exited' } } }]
    return ok({ messages: [], runs: [], worktrees: [], bots: [], workers: args.includes('--terminal-state') ? workers : [] })
  }
  const cache: HostCache = new Map()
  const minute = 60_000
  const start = Date.parse('2026-12-14T20:00:00Z')
  const read = async (minutes: number, sessions = true) => {
    asked.length = 0
    const { starts, startsError, errors } = await collectHost(run, { mac: 'Build Box', environment: 'env-box' }, start + minutes * minute, cache, { inbox: 'newest', directory: false, sessions, items: false, usage: false, told: false })
    assert.deepEqual(errors, [], 'it is no error of the read')
    return { asked: [...asked].sort(), starts: starts!, startsError }
  }
  const first = await read(0)
  assert.deepEqual(first.asked, ['f0', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'one'])
  // Orca writes these times without their zone: they are UTC.
  assert.deepEqual([first.starts.get('f8'), first.starts.get('f0'), first.startsError], [{ at: Date.parse('2026-12-14T18:30:00Z'), after: 'f7' }, { at: Date.parse('2026-12-14T10:30:00Z'), after: null }, null])
  // Nothing new costs nothing, and one more follow-up one command.
  assert.deepEqual((await read(1)).asked, [])
  open = ['f9', 'one']
  after.f9 = 'f8'
  assert.deepEqual((await read(2)).asked, ['f9'])
  // One that cannot be shown is asked for again after 10 minutes, and not with every read.
  open = ['f9', 'one', 'g2']
  after.g2 = 'g1'
  after.g1 = null
  broken = 'g1'
  const failed = await read(3)
  assert.deepEqual([failed.asked, failed.startsError, failed.starts.has('g2'), failed.starts.has('g1')], [['g1', 'g2'], 'no answer in time', true, false])
  assert.deepEqual((await read(12)).asked, [])
  broken = null
  const found = await read(13)
  assert.deepEqual([found.asked, found.startsError, found.starts.get('g1')?.after], [['g1'], null, null])
  // A session that is shut for a while and goes on is not read again; a day later it is forgotten.
  open = ['one']
  assert.ok((await read(14)).starts.has('f0'))
  assert.deepEqual([...(await read(26 * 60)).starts.keys()], ['one'])
  // Workers that say they follow each other, and one whose id the CLI could read as a flag, end the walk.
  after.a1 = 'a2'
  after.a2 = 'a1'
  after.b1 = '--help'
  open = ['a1', 'b1']
  const odd = await read(27 * 60)
  assert.deepEqual([odd.asked, odd.startsError], [['a1', 'a2', 'b1'], 'worker-show: not the id of a worker'])
})
