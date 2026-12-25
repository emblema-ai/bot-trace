// Merging the newest messages into the mail Bot Trace holds for an Orca, the workers with an open
// session and what they work on, and failed commands.
import { assert, test } from 'orca/testing'
import { BOT_READS_AT_ONCE, INBOX_LIMIT, collectHost, execRunner, failureOf, mergeMessages, readWork, type HostCache, type Runner } from './cli'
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
  // A real process that prints half an inbox and then fails.
  const run = execRunner('/bin/sh', { BODY: 'SECRET-TEXT' })
  const half = 'printf \'{"ok":true,"result":{"messages":[{"body":"%s"\' "$BODY"; '
  await assert.rejects(run(['-c', `${half} exit 3`]), / failed: exit code 3$/)
  await assert.rejects(run(['-c', `${half} echo "connection lost" >&2; exit 1`]), / failed: connection lost$/)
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
  const listed = [{ dispatchId: 'new', state: 'ready', liveness: 'live', terminal: 'term_new', workspace: 'app::/w/new', host: 'local' }]
  const lists: Record<string, unknown[]> = {
    active: [
      // Orca started a chat for this one; the next one's work went to a chat that was there.
      full('new', 'ready', { activity: 'working' }, 'live', { resource: { endpointId: 'e1', endpointIncarnation: 'structured:sess-new' } }),
      full('old', 'ready', { activity: 'done', backgroundWait: { since: 1, commands: 1 } }, 'live', { agentTerminalHandle: 'orca_session_id:sess-old', resource: { endpointIncarnation: 'other:x' } })
    ],
    // An ended worker, a closed session, and rows with parts missing: none of them is live.
    retained: [full('rest', 'ready', null), full('over', 'succeeded', { activity: 'done' }), full('shut', 'ready', { activity: 'done' }, 'exited'), { dispatchId: 'bare', workerState: 'ready', projection: null }]
  }
  let down = false
  const run: Runner = async (args) => {
    if (args[1] !== 'worker-list') return ok({ messages: [], runs: [], worktrees: [], bots: [] })
    if (!args.includes('--terminal-state')) return ok({ workers: listed })
    if (down) throw new Error('no answer in time')
    return ok({ workers: lists[args[args.indexOf('--terminal-state') + 1]] })
  }
  const cache: HostCache = new Map()
  const read = () => collectHost(run, { mac: 'Laptop', environment: null }, 1, cache, { inbox: 'all', directory: true, items: true })
  const { workers, errors } = await read()
  assert.deepEqual(errors, [])
  assert.deepEqual(workers.map((w) => [w.dispatchId, w.liveness, w.activity]), [['new', 'live', 'working'], ['old', 'live', 'command'], ['rest', 'live', null]])
  // Each says which chat it is; one in a plain terminal has none.
  assert.deepEqual(workers.map((w) => w.session), ['sess-new', 'sess-old', null])
  assert.deepEqual(workers[1], { dispatchId: 'old', state: 'ready', liveness: 'live', terminal: 'orca_session_id:sess-old', workspace: 'app::/w/old', host: 'local', session: 'sess-old', activity: 'command' })
  // The list alone fails: what was held stays, and the Orca is not called fully read.
  down = true
  const later = await read()
  assert.equal(later.workers.length, 3)
  assert.equal(later.errors.length, 1)
  assert.match(later.errors[0], /no answer in time/)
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
  const fast = { inbox: 'newest', directory: false, items: false } as const
  assert.deepEqual(await at(1_000, { inbox: 'all', directory: true, items: true }), { state: 'working', chats: 1_000, workers: 1_000, errors: 0 })
  state = 'done'
  assert.deepEqual(await at(2_000, fast), { state: 'done', chats: 2_000, workers: 1_000, errors: 0 })
  assert.deepEqual(calls.sort(), ['orchestration inbox', 'worktree ps'], 'one command more than the mail, and no other')
  state = 'working'
  down = true
  assert.deepEqual(await at(3_000, fast), { state: 'done', chats: 2_000, workers: 1_000, errors: 1 })
})

test('the work of each bot with a live worker is read once, on its own Orca, a few at a time; one that fails hides no other', async () => {
  const bots = Array.from({ length: 11 }, (_, i) => `Bot ${i}`)
  const live = [...bots, ...bots, 'Nowhere'].map((bot) => ({ bot }))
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
