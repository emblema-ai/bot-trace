// The worker over a stand-in CLI that answers from made-up fixtures: this Orca, and a paired
// server called "Build Box" that `orca environment list` names.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, assert, mockHost, mountWorker, test, type MockHost, type TestWorker } from 'orca/testing'
import { fakeGitHub, mergedIn, mergesEvery } from '../test/fixtures/github'
import { LOCAL_NAME, SERVER, localBots, localItems, localWorktrees, openItems, sample, serverBots, serverItems, sessions, workLists, workerRows } from '../test/fixtures/sample'
import { readDetail, readList, whole } from '../test/whole'
import { hostsToRead, itemLink, mostSet, serverSettings, type Runner } from './cli'
import { renderDevicesTab } from './devices-view'
import type { GitHubStatus } from './merged'
import { BOT_ID, THIS_ORCA } from './model'
import { nowOf, nowText, type Now } from './now'
import { NOW_JSON, NOW_TEXT } from './now-file'
import type { Cores } from './processors'
import { normalizeSnapshot } from './snapshot'
import { normalizeTimeline, type TimelineData } from './timeline'
import { HEAD_KEY, STORAGE_VALUE_MAX, partKey, storedBytes } from './store'
import * as main from './worker'

const NOW = Date.parse('2026-12-12T18:00:00Z')
const BOX = SERVER.name
let worker: TestWorker | undefined
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  main.configure({})
})

type Call = readonly string[]
type Server = { id: string; name: string; runtimeId?: string }
/** A second saved server: it answers like an Orca with no bots and an empty inbox. */
const SPARE: Server = { id: 'env-spare-box', name: 'Spare Box', runtimeId: 'rt-spare-box' }

/** Answers the read commands from fixtures: Build Box has the sample and its bots' Needs you
 * items, this Orca an empty inbox and its own bots (its list also shows Build Box's, as Orca's does). */
type Fake = {
  /** What `orca environment list` names; Build Box alone by default. */
  servers?: Server[]
  /** This Orca's own bot has an item in Needs you. */
  localItems?: boolean
  /** Where the worker's opener records the orca:// links it would hand over. */
  urls?: string[]
  /** Opening a link fails with this message. */
  openFails?: string
  /** The folder of Orca's data, where the worker looks for its own. */
  userData?: string
  /** What stands in for the `gh` command; without it there is none. */
  gh?: Runner
  /** The bots of Build Box whose Home chat works, and since when. */
  atWork?: Map<string, number>
  /** The load of every computer now, of 10 cores and 64 GB with half of it available; 4 by default. */
  load?: () => number
  /** The log of Bot Trace on Build Box, and by how much the clock there is behind. */
  log?: () => { ts: number; level: string; line: string }[]
  clockBehind?: number
  /** Mail on Build Box besides that of the sample. */
  mail?: object[]
  /** Workers on Build Box with an open session, besides those of the sample. */
  started?: () => string[]
  /** The workers of the sample run on this Orca, while their bots live on Build Box. */
  workersHere?: boolean
  /** The worker each one goes on from. All of them began at 12:00 on the day before, unless `startedAt` says when. */
  followUps?: Record<string, string>
  startedAt?: Record<string, string>
  /** What this computer runs on; macOS by default, whatever runs the tests. */
  platform?: string
  /** What the counters of this computer's processors say now, and when it was started. */
  cores?: () => Cores | null
  restartedAt?: () => number | null
}

function withChat(w: Record<string, unknown>, atWork: Fake['atWork']): Record<string, unknown> {
  const since = w.botHome ? atWork?.get(String(w.bot)) : undefined
  return since === undefined ? w : { ...w, agents: (w.agents as object[]).map((a) => ({ ...a, state: 'working', stateStartedAt: since, activity: { title: 'Home' } })) }
}

/** Whether a command fails, or with which words. */
type Fail = (args: Call) => boolean | string

function fakeCli(calls: Call[], fail: Fail = () => false, fake: Fake = {}): Runner {
  return async (args) => {
    calls.push(args)
    const why = fail(args)
    if (why) throw new Error(why === true ? `orca orchestration inbox failed: Could not reach ${BOX}` : why)
    const key = args.slice(0, 2).join(' ')
    if (key === 'environment list') {
      const environments = (fake.servers ?? [SERVER]).map((s) => ({ ...s, createdAt: 0, endpoints: [] }))
      return JSON.stringify({ ok: true, result: { environments } })
    }
    const env = args.includes('--environment') ? args[args.indexOf('--environment') + 1] : null
    if (env !== null && env !== SERVER.id && env !== SPARE.id) return JSON.stringify({ ok: false, error: { code: 'environment_not_found' } })
    const box = env === SERVER.id
    const spare = env === SPARE.id
    if (key === 'bot item') {
      const bot = args[args.indexOf('--bot') + 1]
      if (env === null && serverBots.some((b) => b.name === bot)) return JSON.stringify({ ok: false, error: { code: 'not_found', message: `No bot named ${bot}` } })
      const items = box ? [...serverItems, ...openItems].filter((i) => i.bot === bot) : fake.localItems && !spare ? localItems.filter((i) => i.bot === bot) : []
      return JSON.stringify({ ok: true, result: { botName: bot, items } })
    }
    if (key === 'bot work') {
      const items = box ? workLists[args[args.indexOf('--bot') + 1]] : undefined
      return JSON.stringify(items ? { ok: true, result: { items } } : { ok: false, error: { code: 'not_found', message: 'No such bot' } })
    }
    if (key === 'orchestration worker-show') {
      const id = args[args.indexOf('--dispatch') + 1]
      return JSON.stringify({ ok: true, result: { dispatch: { id, dispatchedAt: fake.startedAt?.[id] ?? (fake.followUps ? '2026-12-11 12:00:00' : null), followUpOf: fake.followUps?.[id] ?? null } } })
    }
    // Only another Orca is asked for what its own Bot Trace tells.
    if (key === 'plugin logs' && env !== null) return JSON.stringify({ ok: true, result: { pluginKey: args[2], lines: (box && fake.log?.()) || [], cursor: 'a:1' } })
    if (key === 'diagnostics memory') {
      const host = { loadAverage1m: fake.load?.() ?? 4, cpuCoreCount: 10, availableMemory: 32 * 2 ** 30, totalMemory: 64 * 2 ** 30 }
      return JSON.stringify({ ok: true, result: { host, collectedAt: clock - (box ? (fake.clockBehind ?? 0) : 0) } })
    }
    const more = (fake.started?.() ?? []).map((id) => ({ dispatchId: id, runId: null, workerState: 'starting', agentTerminalHandle: `term_${id}`, resource: { originDispatchId: id }, projection: { liveness: { verdict: 'live' }, host: { id: 'local' } } }))
    const result =
      key === 'orchestration inbox'
        ? { messages: box ? [...sample.messages, ...(fake.mail ?? [])] : [] }
        : key === 'orchestration run-list'
          ? { runs: box ? sample.runs : [] }
          : key === 'orchestration worker-list'
            ? { workers: box === (fake.workersHere === true) || spare ? [] : !args.includes('--terminal-state') ? workerRows : args.includes('active') ? [...sessions, ...more] : [] }
            : key === 'worktree ps'
              ? { worktrees: box ? sample.worktrees.map((w) => withChat(w, fake.atWork)) : spare ? [] : localWorktrees }
              : key === 'bot list'
                ? { bots: box ? serverBots : spare ? [] : localBots }
                : null
    return JSON.stringify(result ? { ok: true, result } : { ok: false, error: { code: 'unknown' } })
  }
}

let clock = NOW

async function start(calls: Call[], fail?: Fail, host = mockHost(), fake: Fake = {}): Promise<TestWorker> {
  clock = NOW
  const openUrl = async (url: string) => {
    if (fake.openFails) throw new Error(fake.openFails)
    fake.urls?.push(url)
  }
  main.configure({ runner: fakeCli(calls, fail, fake), platform: fake.platform ?? 'darwin', now: () => clock, timer: false, openUrl, userData: fake.userData, cores: fake.cores, restartedAt: fake.restartedAt, gh: () => fake.gh ?? null })
  worker = await mountWorker(main, { host })
  return worker
}

const READS = ['environment list', 'orchestration inbox', 'orchestration run-list', 'orchestration worker-list', 'orchestration worker-show', 'worktree ps', 'bot list', 'bot item', 'bot work', 'diagnostics memory', 'plugin logs']
const ITEM_ARGS = ['bot', 'item', 'list', '--json', '--limit', '100', '--bot']
const itemReads = (calls: Call[]) => calls.filter((a) => a[0] === 'bot' && a[1] === 'item')
const environmentOf = (a: Call) => (a.includes('--environment') ? a[a.indexOf('--environment') + 1] : null)

test('lists the paired servers, reads this Orca and each one with read commands only, and answers the panel', async () => {
  const calls: Call[] = []
  const w = await start(calls)
  const answer = await readList(w)
  assert.equal(answer.error, null)
  assert.ok(answer.snapshot)
  assert.ok(answer.snapshot.traces.some((t) => t.label.startsWith('Item 41') && t.state === 'waiting'))
  // This Orca goes by the name Build Box's mail gives it.
  assert.deepEqual(answer.snapshot.macs, [LOCAL_NAME, BOX])
  for (const args of calls) {
    assert.ok(READS.includes(args.slice(0, 2).join(' ')), `ran ${args.join(' ')}`)
    assert.ok(args.includes('--json'))
  }
  assert.deepEqual(calls[0], ['environment', 'list', '--json'])
  // The server is named by its id, never by its name.
  assert.ok(calls.every((a) => [null, SERVER.id].includes(environmentOf(a))))
  // Five reads per Orca, two of its open sessions and one of its load, what Bot Trace on Build Box tells, the work of the two bots with a live worker,
  // since when each of the two workers is open, and one item read per bot: this Orca's 3 bots and Build Box's 8, each where it lives (this
  // Orca's list also names Build Box's bots; those are skipped here).
  const items = itemReads(calls)
  assert.equal(items.length, 11)
  assert.equal(calls.length, 33)
  assert.deepEqual(calls.filter((a) => a[0] === 'plugin'), [['plugin', 'logs', 'emblema-ai.bot-trace', '--json', '--environment', SERVER.id]])
  assert.deepEqual(calls.filter((a) => a[1] === 'work').map((a) => a.slice(3)).sort(), [['--json', '--bot', 'Docs Bot', '--environment', SERVER.id], ['--json', '--bot', 'Infra Keeper', '--environment', SERVER.id]])
  for (const a of items) assert.deepEqual(a.slice(0, ITEM_ARGS.length), ITEM_ARGS)
  const localReads = items.filter((a) => !a.includes('--environment')).map((a) => a[ITEM_ARGS.length])
  assert.deepEqual(localReads.sort(), ['Design Desk', 'Inbox Sorter', 'Triage Bot'])
  assert.equal(answer.snapshot.items.length, 10)
  assert.deepEqual(answer.snapshot.hosts.map((h) => [h.mac, h.local, h.errors]), [[LOCAL_NAME, true, []], [BOX, false, []]])
  // Cached for the next panel (a head and its parts, each under Orca's cap), the status bar
  // says what waits on the user, open panels hear it.
  const stored = w.host.data().storage
  const head = stored[HEAD_KEY] as { parts: number; generatedAt: number }
  assert.equal(head.generatedAt, NOW)
  for (let i = 0; i < head.parts; i++) assert.ok(storedBytes(stored[partKey(i)]) < STORAGE_VALUE_MAX)
  const bar = w.host.callsOf('statusBar.update')
  assert.equal(bar.length, 1)
  assert.deepEqual(
    { ...(bar[0] as Record<string, unknown>), tooltip: undefined },
    { id: 'bot-trace', icon: 'bot', text: 'Bots: 10 items need you', tone: 'warning', tooltip: undefined }
  )
  assert.equal(w.posts.length, 1)
  assert.equal(w.posts[0].event, 'trace.updated')
  assert.deepEqual(w.refusals, [])
})

test('answers one trace with lanes and events, and null for one that is gone', async () => {
  const w = await start([])
  const list = await readList(w)
  const release = list.snapshot!.traces.find((t) => t.label.startsWith('Item 41'))!
  const detail = await readDetail(w, release.id)
  assert.ok(detail)
  assert.equal(detail.holderLabel, 'Release Desk')
  assert.ok(detail.lanes.length >= 3)
  assert.equal(detail.events.length, 10)
  assert.ok(detail.events.every((e) => !('body' in e)))
  assert.equal(await readDetail(w, 'tr_missing'), null)
})

test('a server that cannot be read is reported and the others still show', async () => {
  const w = await start([], (args) => args.includes('--environment') && args[1] === 'inbox')
  const answer = await readList(w)
  assert.ok(answer.snapshot)
  const box = answer.snapshot.hosts.find((h) => h.mac === BOX)!
  assert.equal(box.ok, false)
  assert.match(box.errors[0], /Could not reach Build Box/)
  // Without Build Box's mail, nothing says what Build Box calls this Orca.
  assert.equal(answer.snapshot.hosts.find((h) => h.local)?.mac, THIS_ORCA)
})

test('when no Orca can be read the panel gets the error', async () => {
  const w = await start([], (args) => args[1] === 'inbox')
  const answer = await readList(w)
  assert.equal(answer.snapshot, null)
  assert.match(answer.error ?? '', /Could not reach Build Box/)
})

// ---------------------------------------------------------------------------------------------
// Which Orcas: every saved server unless the settings turn it off

test('the settings turn this Orca, every server or single servers off', () => {
  const servers = [{ id: SERVER.id, name: BOX, runtimeId: SERVER.runtimeId }, { id: SPARE.id, name: SPARE.name, runtimeId: null }]
  const all = hostsToRead(servers, serverSettings({}))
  assert.deepEqual(all.map((h) => [h.mac, h.environment]), [[THIS_ORCA, null], [BOX, SERVER.id], [SPARE.name, SPARE.id]])
  assert.deepEqual(all[1].ids, [SERVER.id, SERVER.runtimeId])
  // Skipped by name or id, in any case, one per line or comma-separated.
  const skip = (skipServers: unknown) => hostsToRead(servers, serverSettings({ skipServers })).map((h) => h.mac)
  assert.deepEqual(skip('spare box'), [THIS_ORCA, BOX])
  assert.deepEqual(skip(` ${SERVER.id} \n\n`), [THIS_ORCA, SPARE.name])
  assert.deepEqual(skip('Build Box, Spare Box'), [THIS_ORCA])
  assert.deepEqual(skip(42), [THIS_ORCA, BOX, SPARE.name])
  assert.deepEqual(hostsToRead(servers, serverSettings({ readServers: false })).map((h) => h.mac), [THIS_ORCA])
  assert.deepEqual(hostsToRead(servers, serverSettings({ readThisOrca: false })).map((h) => h.mac), [BOX, SPARE.name])
  assert.deepEqual(serverSettings(null), { readThisOrca: true, readServers: true, skipServers: [], mostWorkers: new Map() })
  // Two servers of one name, or one named like this Orca, keep apart by their ids.
  const twins = hostsToRead([{ id: 'env-a1', name: 'Box', runtimeId: null }, { id: 'env-b2', name: 'Box', runtimeId: null }, { id: 'env-c3', name: THIS_ORCA, runtimeId: null }], serverSettings({}))
  assert.deepEqual(twins.map((h) => h.mac), [THIS_ORCA, 'Box (env-a1)', 'Box (env-b2)', `${THIS_ORCA} (env-c3)`])
})

test('the settings hold the most workers of a server, by its name or its id', () => {
  const { mostWorkers } = serverSettings({ mostWorkers: 'Build Box: 6\n Spare Box = 0\nenv-c3:12, Rack: 2: 4\n\nBuild Box Two 9\nAttic: many\nCellar: -1' })
  assert.deepEqual([...mostWorkers], [['build box', 6], ['spare box', 0], ['env-c3', 12], ['rack: 2', 4]])
  assert.equal(mostSet(mostWorkers, ['BUILD BOX', null]), 6)
  assert.equal(mostSet(mostWorkers, ['Attic', 'env-c3']), 12)
  assert.equal(mostSet(mostWorkers, ['Attic', null]), null)
})

test('a server skipped in the settings is never read; turning servers off reads this Orca only', async () => {
  const calls: Call[] = []
  const w = await start(calls, undefined, mockHost({ settings: { skipServers: 'Spare Box' } }), { servers: [SERVER, SPARE] })
  const answer = await readList(w)
  assert.deepEqual(answer.snapshot?.macs, [LOCAL_NAME, BOX])
  assert.ok(!calls.some((a) => environmentOf(a) === SPARE.id), 'Spare Box was read')

  const only: Call[] = []
  await worker?.deactivate()
  const local = await start(only, undefined, mockHost({ settings: { readServers: false } }), { servers: [SERVER, SPARE] })
  const mine = await readList(local)
  assert.deepEqual(mine.snapshot?.macs, [THIS_ORCA])
  assert.ok(only.every((a) => environmentOf(a) === null && a[0] !== 'environment'), 'only this Orca, and no server list')
  assert.equal(mine.snapshot?.items.length, 0)
})

test('every saved server is read, each under its own name; a server reads without this Orca too', async () => {
  const calls: Call[] = []
  const w = await start(calls, undefined, mockHost({ settings: { readThisOrca: false } }), { servers: [SERVER, SPARE] })
  const answer = await readList(w)
  assert.deepEqual(answer.snapshot?.macs, [BOX, SPARE.name])
  assert.ok(calls.every((a) => a[0] === 'environment' || environmentOf(a) !== null), 'this Orca was read')
  assert.equal(answer.snapshot?.items.length, 10)
})

test('with everything turned off the panel says so', async () => {
  const calls: Call[] = []
  const w = await start(calls, undefined, mockHost({ settings: { readThisOrca: false, readServers: false } }))
  const answer = await readList(w)
  assert.equal(answer.snapshot, null)
  assert.equal(answer.error, 'Bot Trace reads no Orca: its settings turn off this Orca and every paired server.')
  assert.deepEqual(calls, [])
})

test('a server turned off in the settings goes at the next Refresh; a failed server list keeps the servers known', async () => {
  const calls: Call[] = []
  const host = mockHost()
  let listDown = false
  const w = await start(calls, (args) => listDown && args[0] === 'environment', host)
  assert.deepEqual((await readList(w)).snapshot?.macs, [LOCAL_NAME, BOX])
  host.respond('settings.get', { settings: { readThisOrca: true, readServers: true, skipServers: BOX } })
  clock = NOW + 5_000
  const after = await readList(w, 'trace.refresh')
  assert.deepEqual(after.snapshot?.macs, [THIS_ORCA])
  assert.equal(after.snapshot?.items.length, 0)
  // Back on: read again.
  host.respond('settings.get', { settings: { readThisOrca: true, readServers: true, skipServers: '' } })
  clock = NOW + 10_000
  assert.deepEqual((await readList(w, 'trace.refresh')).snapshot?.macs, [LOCAL_NAME, BOX])
  // `environment list` fails: Build Box is still read, and the panel hears why.
  listDown = true
  calls.length = 0
  clock = NOW + 15_000
  const down = await readList(w, 'trace.refresh')
  assert.deepEqual(down.snapshot?.macs, [LOCAL_NAME, BOX])
  assert.ok(calls.some((a) => environmentOf(a) === SERVER.id))
  assert.match(down.snapshot?.hosts[0].errors.join(' ') ?? '', /^could not list the paired servers: /)
})

// ---------------------------------------------------------------------------------------------
// The schedule: cheap passes, more of them only while the panel shows

const EVENT = { workspaceId: null, paneKey: 'tab:pane', state: 'waiting', receivedAt: 0 } as const
const kinds = (calls: Call[]) => {
  const out: Record<string, number> = {}
  for (const a of calls) out[main.callKind(a)] = (out[main.callKind(a)] ?? 0) + 1
  return out
}

test('the schedule: a full read first and every 10 minutes; while the panel shows, a slow pass each minute and a fast one after agent events, at most every 10 s; while it is closed, the newest mail each minute and the items every 3 minutes', () => {
  const { duePass, afterPass, NEW_SCHEDULE } = main
  const t0 = NOW
  assert.equal(duePass(NEW_SCHEDULE, t0), 'full')
  const open = { ...afterPass(NEW_SCHEDULE, 'full', t0), panelOpen: true }
  assert.equal(duePass(open, t0 + 5_000), null, 'nothing new to read')
  // An agent event: read the newest mail once 10 s have passed since the last read.
  const event = { ...open, lastEventAt: t0 + 3_000 }
  assert.equal(duePass(event, t0 + 9_999), null)
  assert.equal(duePass(event, t0 + 10_000), 'fast')
  const read = afterPass(event, 'fast', t0 + 10_000)
  assert.equal(duePass(read, t0 + 25_000), null, 'the event was read')
  assert.equal(duePass({ ...read, lastEventAt: t0 + 12_000 }, t0 + 19_000), null)
  assert.equal(duePass({ ...read, lastEventAt: t0 + 12_000 }, t0 + 20_000), 'fast')
  // Each minute the items, runs, workers and bots, whatever the events; every 10 minutes all.
  assert.equal(duePass({ ...read, lastEventAt: t0 + 59_000 }, t0 + 60_000), 'slow')
  assert.equal(duePass(afterPass(read, 'slow', t0 + 60_000), t0 + 600_000), 'full')
  // Panel closed: events are not read; the status bar's counts once a minute, its items every 3.
  const { planFor } = main
  const closed = { ...afterPass(NEW_SCHEDULE, 'full', t0), lastEventAt: t0 + 20_000 }
  assert.equal(duePass(closed, t0 + 59_000), null)
  assert.equal(duePass(closed, t0 + 60_000), 'counts')
  assert.equal(planFor(closed, 'counts', t0 + 60_000).items, false, 'the full read has the items')
  const counted = afterPass(closed, 'counts', t0 + 60_000)
  assert.equal(counted.lastItems, t0)
  assert.equal(duePass(counted, t0 + 119_000), null)
  const at2 = afterPass(counted, 'counts', t0 + 120_000)
  assert.equal(planFor(at2, 'counts', t0 + 179_999).items, false)
  assert.equal(planFor(at2, 'counts', t0 + 180_000).items, true)
  assert.equal(afterPass(at2, 'counts', t0 + 180_000).lastItems, t0 + 180_000)
  assert.equal(planFor(at2, 'slow', t0 + 130_000).items, true, 'with the panel open, items each minute')
  // Opening the panel after a while reads the slow-changing things at once.
  assert.equal(duePass({ ...afterPass(closed, 'counts', t0 + 60_000), panelOpen: true }, t0 + 90_000), 'slow')
  assert.deepEqual(main.PLANS.fast, { inbox: 'newest', directory: false, sessions: false, items: false, usage: true, told: false })
  assert.deepEqual(main.PLANS.counts, { inbox: 'newest', directory: false, sessions: true, items: true, usage: true, told: true })
})

test('the schedule: every computer is measured each minute until there are enough readings, then every 2 minutes, by whatever pass comes', () => {
  const { planFor, afterPass, NEW_SCHEDULE } = main
  let s = main.NEW_SCHEDULE
  const measured: number[] = []
  for (let minute = 0; minute <= 12; minute++) {
    const pass = minute === 0 ? 'full' : 'counts'
    if (planFor(s, pass, NOW + minute * 60_000).usage) measured.push(minute)
    s = afterPass(s, pass, NOW + minute * 60_000)
  }
  assert.deepEqual(measured, [0, 1, 3, 5, 7, 9, 11])
  const now = afterPass(NEW_SCHEDULE, 'full', NOW)
  assert.equal(planFor(now, 'fast', NOW + 10_000).usage, false)
  assert.equal(planFor(now, 'fast', NOW + 60_000).usage, true)
})

test('twenty minutes of agent events: what each pass reads, with the panel open and then closed', async () => {
  const calls: Call[] = []
  const w = await start(calls)
  const settle = async () => {
    await main.runDuePass()
    await main.runDuePass()
  }
  // Open: the panel asks for the list and says every 30 s that it shows; an agent event every 2 s.
  await readList(w)
  assert.deepEqual(kinds(calls), { 'environment list': 1, 'inbox 3000': 2, 'worktree ps': 2, 'run-list': 2, 'worker-list': 6, 'worker-show': 2, 'bot list': 2, 'bot work list': 2, 'bot item list': 11, 'diagnostics memory': 2, 'plugin logs': 1 })
  calls.length = 0
  for (let t = 2_000; t < 600_000; t += 2_000) {
    clock = NOW + t
    if (t % 30_000 === 0) await w.request('panel.seen', { visible: true })
    await w.emit('agent.status.changed', { ...EVENT, receivedAt: clock })
    await settle()
  }
  // 9 slow passes (each minute) and 50 fast ones (five a minute), no whole inbox: per minute
  // 2 + 2·5 reads each of the newest mail and of the workspaces with their chats, 11 item reads, 2
  // each of runs and bots, 6 of workers (the list, and those with an open session twice), and the work
  // of the 2 bots with a live worker. The computers are measured at the minutes 1, 3, 5, 7 and 9. Since when
  // the 2 workers are open does not change, so nobody asks for it again. What Bot Trace on Build Box
  // tells is read in each slow pass, and in no fast one. Once, and not in the first pass, the work of the 9 bots without a
  // live worker is read too, for what the Timeline shows of the time before.
  assert.deepEqual(kinds(calls), { 'inbox 200': 118, 'worktree ps': 118, 'run-list': 18, 'worker-list': 54, 'bot list': 18, 'bot work list': 18 + 9, 'bot item list': 99, 'diagnostics memory': 10, 'plugin logs': 9 })

  // Closed: events are not read; once a minute the newest mail, which workers have an open session and
  // what the chats do, every 2 minutes the load and every 3 the items.
  await w.request('panel.seen', { visible: false })
  calls.length = 0
  for (let t = 600_000; t < 1_200_000; t += 2_000) {
    clock = NOW + t
    await w.emit('agent.status.changed', { ...EVENT, receivedAt: clock })
    await settle()
  }
  // The full read at 10 minutes (the servers listed again), then a counts pass each minute after:
  // items at 13, 16 and 19, and 4 lists of open sessions each time.
  assert.deepEqual(kinds(calls), { 'environment list': 1, 'inbox 3000': 2, 'inbox 200': 18, 'worktree ps': 20, 'run-list': 2, 'worker-list': 42, 'bot list': 2, 'bot work list': 2, 'bot item list': 44, 'diagnostics memory': 10, 'plugin logs': 10 })
  const bar = w.host.callsOf('statusBar.update').at(-1) as { text: string }
  assert.equal(bar.text, 'Bots: 10 items need you')
  // The stored stats count the same calls.
  const stored = w.host.data().storage[main.STATS_KEY] as { calls: Record<string, number>; passes: Record<string, number> }
  assert.equal(stored.passes.full, 2)
  assert.ok(stored.calls['inbox 200'] >= 118)
  assert.deepEqual(w.refusals, [])
})

test('Refresh lists the servers and reads the newest mail, items, runs, workers and bots now, and answers the tooltip', async () => {
  const calls: Call[] = []
  const w = await start(calls)
  await readList(w)
  calls.length = 0
  clock = NOW + 5_000
  await readList(w, 'trace.refresh')
  assert.deepEqual(kinds(calls), { 'environment list': 1, 'inbox 200': 2, 'worktree ps': 2, 'run-list': 2, 'worker-list': 6, 'bot list': 2, 'bot work list': 2 + 9, 'bot item list': 11, 'plugin logs': 1 })
  const text = await w.command('refresh')
  assert.match(String(text), /^Bot Trace: 10 items in Needs you \(Docs Bot 3, Release Desk 2, /)
  assert.equal(itemReads(calls).length, 22)
})

test('an old snapshot in storage is never answered; the next refresh replaces it', async () => {
  // What 0.1.0 stored under `snapshot`: no Needs you items, so 0.2.0's panel threw on it.
  const old = { generatedAt: NOW - 3600_000, traces: [], stuck: [], counts: {}, macs: [], bots: [], hosts: [] }
  const host = mockHost({ storage: { snapshot: old, ui: { tab: 'devices' } } })
  const w = await start([], undefined, host)
  const answer = await readList(w)
  assert.equal(answer.snapshot?.generatedAt, NOW)
  assert.equal(answer.snapshot?.items.length, 10)
  const keys = Object.keys(w.host.data().storage)
  assert.ok(!keys.includes('snapshot'), keys.join(', '))
  assert.ok(keys.includes('ui') && keys.includes(HEAD_KEY))
})

test('when storage refuses the snapshot the refresh still reaches the status bar and panels', async () => {
  const host = mockHost({
    results: {
      'storage.set': () => {
        throw new Error(`value exceeds ${STORAGE_VALUE_MAX} bytes`)
      }
    }
  })
  const w = await start([], undefined, host)
  const answer = await readList(w)
  assert.equal(answer.error, null)
  assert.equal(answer.snapshot?.items.length, 10)
  assert.equal(w.host.callsOf('statusBar.update').length, 1)
  assert.equal(w.posts.length, 1)
  assert.ok(w.logs.some((l) => /^could not store the snapshot: value exceeds 262144 bytes/.test(l)), w.logs.join('\n'))
  assert.ok(!w.logs.some((l) => l.startsWith('refresh failed')))
})

// ---------------------------------------------------------------------------------------------
// Open item: a link, not a read

test("Open item opens Orca's link to the item, on whichever Orca its bot lives, and runs no CLI command", async () => {
  const calls: Call[] = []
  const urls: string[] = []
  const w = await start(calls, undefined, mockHost(), { localItems: true, urls })
  const list = await readList(w)
  const items = list.snapshot!.items
  assert.ok(items.length === 11 && items.every((i) => i.botId), 'every item knows its bot id')
  const read = calls.length

  // An item on Build Box and an item on this Orca: the same link, the bot id of the bot's own Orca.
  assert.deepEqual(await w.request('item.open', { key: `${BOX}:41` }), { ok: true, key: `${BOX}:41`, bot: 'Release Desk', mac: BOX, number: 41 })
  assert.deepEqual(await w.request('item.open', { key: `${LOCAL_NAME}:17` }), {
    ok: true, key: `${LOCAL_NAME}:17`, bot: 'Design Desk', mac: LOCAL_NAME, number: 17
  })
  // An item in a chat other than its bot's Home chat opens too.
  const other = items.find((i) => !i.here && i.chat && i.chat.title !== 'Home')!
  assert.equal((await w.request('item.open', { key: other.key })).ok, true)
  assert.deepEqual(urls, ['orca://bot/bot-release-desk?botItem=41', 'orca://bot/bot-design-desk?botItem=17', `orca://bot/${other.botId}?botItem=${other.number}`])
  assert.equal(calls.length, read, 'no CLI call')
  assert.ok(w.logs.includes('opened item 41 of Release Desk on Build Box through orca://bot/'))
  assert.deepEqual(w.refusals, [])
  // Counted with the CLI calls.
  clock = NOW + 60_000
  await main.runDuePass()
  const stats = w.host.data().storage[main.STATS_KEY] as { calls: Record<string, number> }
  assert.equal(stats.calls['open orca://bot'], 3)
})

test('Open item refuses anything that is not an open item now, and opens nothing', async () => {
  const calls: Call[] = []
  const urls: string[] = []
  const w = await start(calls, undefined, mockHost(), { urls })
  await readList(w)
  // Unknown numbers, an item number on the wrong Orca, ids that look like flags, chats or links, no key.
  for (const key of [`${BOX}:999`, `${LOCAL_NAME}:41`, '41', '--focus', 'sess-release', 'orca://bot/bot-release-desk?botItem=41', '']) {
    const answer = await w.request('item.open', { key })
    assert.equal(answer.ok, false, key)
    assert.match(answer.ok ? '' : answer.error, /is not open now\.$/, key)
  }
  const missing = await w.request('item.open', {} as { key: string })
  assert.deepEqual(missing, { ok: false, key: '', error: 'That item is not open now.' })
  assert.deepEqual(urls, [])
  assert.equal(calls.filter((a) => a[0] === 'bot' && a[1] !== 'list' && a[1] !== 'item' && a[1] !== 'work').length, 0)
  assert.deepEqual(w.refusals, [])
})

test('when a link cannot be opened, the panel gets the reason', async () => {
  const calls: Call[] = []
  const w = await start(calls, undefined, mockHost(), { openFails: 'open failed: no application knows orca://' })
  await readList(w)
  assert.deepEqual(await w.request('item.open', { key: `${BOX}:41` }), {
    ok: false, key: `${BOX}:41`, error: 'open failed: no application knows orca://'
  })
  assert.ok(w.logs.includes('could not open item 41 of Release Desk: open failed: no application knows orca://'))
})

// ---------------------------------------------------------------------------------------------
// Open chat: the same link, without an item

test("Open chat opens Orca's link to the bot on the user's press, on whichever Orca it lives", async () => {
  const calls: Call[] = []
  const urls: string[] = []
  const w = await start(calls, undefined, mockHost(), { localItems: true, urls })
  const { snapshot } = await readList(w)
  const homes = snapshot!.botHomes
  assert.deepEqual(homes.find((b) => b.name === 'Release Desk'), { name: 'Release Desk', mac: BOX, id: 'bot-release-desk' })
  assert.deepEqual(homes.find((b) => b.name === 'Design Desk'), { name: 'Design Desk', mac: LOCAL_NAME, id: 'bot-design-desk' })
  assert.deepEqual(urls, [], 'no link without a press')
  const read = calls.length
  assert.deepEqual(await w.request('bot.open', { server: BOX, bot: 'Release Desk' }), { ok: true })
  assert.deepEqual(await w.request('bot.open', { server: LOCAL_NAME, bot: 'Design Desk' }), { ok: true })
  assert.deepEqual(urls, ['orca://bot/bot-release-desk', 'orca://bot/bot-design-desk'])
  assert.equal(calls.length, read, 'no CLI call')
  assert.ok(w.logs.includes('opened Release Desk on Build Box through orca://bot/'))
  assert.deepEqual(w.refusals, [])
})

test('Open chat refuses anything that is not a bot Orca named, and opens nothing', async () => {
  const urls: string[] = []
  const w = await start([], undefined, mockHost(), { urls })
  await readList(w)
  // An unknown bot, a bot on the wrong Orca, an id, a flag, a link, You.
  for (const [server, bot] of [[BOX, 'Nobody'], [LOCAL_NAME, 'Release Desk'], ['', 'Release Desk'], [BOX, 'bot-release-desk'], [BOX, '--focus'], [BOX, 'orca://bot/bot-release-desk'], [BOX, '@you']]) {
    const answer = await w.request('bot.open', { server, bot })
    assert.deepEqual(answer, { ok: false, error: `Orca lists no bot ${bot} on ${server} now.` })
  }
  for (const input of [{}, { server: BOX }, { server: BOX, bot: '' }, { server: 1, bot: ['Release Desk'] }, null])
    assert.deepEqual(await w.request('bot.open', input as { server: string; bot: string }), { ok: false, error: 'No bot was named.' })
  // An id sent along is not looked at.
  assert.equal((await w.request('bot.open', { server: BOX, bot: 'Release Desk', id: 'bot-other' } as { server: string; bot: string })).ok, true)
  assert.deepEqual(urls, ['orca://bot/bot-release-desk'])
})

test('when a bot cannot be opened, the panel gets the reason', async () => {
  const w = await start([], undefined, mockHost(), { openFails: 'open failed: no application knows orca://' })
  await readList(w)
  assert.deepEqual(await w.request('bot.open', { server: BOX, bot: 'Release Desk' }), { ok: false, error: 'open failed: no application knows orca://' })
  assert.ok(w.logs.includes('could not open Release Desk: open failed: no application knows orca://'))
})

test("the link names only a bot id and item number Orca's link takes", () => {
  // Orca's bot ids are 36 characters; any id of letters, digits, `_` and `-` passes.
  const long = 'example-bot-id-of-thirty-six-letters'
  assert.equal(long.length, 36)
  assert.equal(itemLink(long, 41), `orca://bot/${long}?botItem=41`)
  for (const id of ['bot1', 'Bot_1-a']) assert.ok(BOT_ID.test(id), id)
  for (const id of ['', '../x', 'a/b', 'a?b', 'a b', 'x'.repeat(129), 'access%2Drequest', '-x?botItem=1&']) {
    assert.ok(!BOT_ID.test(id), id)
    assert.throws(() => itemLink(id, 1), /does not open a link/)
  }
  for (const n of [0, -1, 1.5, 1e10, Number.NaN]) assert.throws(() => itemLink('bot1', n), /does not open item/)
  // A snapshot whose item carries a bot id Orca's link would not take keeps no bot id: no button.
  const item = { key: `${BOX}:1`, mac: BOX, bot: 'Release Desk', number: 1, chat: { id: 'sess-release', title: 'Home' }, here: false, botId: 'a/b' }
  const snap = normalizeSnapshot({ generatedAt: NOW, items: [item] })
  assert.equal(snap?.items[0]?.botId, null)
})

// ---------------------------------------------------------------------------------------------
// now.txt: the picture of right now for a bot

/** Orca's data folder with two Bot Traces and another plugin in it. The storage of `mine` is on disk, as Orca keeps it. */
function orcaData(mine: string | null): { root: string; host: ReturnType<typeof mockHost>; folder: (name: string) => string } {
  const root = mkdtempSync(join(tmpdir(), 'bot-trace-'))
  const folder = (name: string) => join(root, 'plugins-data', name)
  for (const name of ['acme.other', 'emblema-ai.bot-trace', 'local.bot-trace']) {
    mkdirSync(folder(name), { recursive: true })
    writeFileSync(join(folder(name), 'storage.json'), JSON.stringify({ 'snapshot.v3': { generatedAt: NOW - 1 } }))
  }
  const stored: Record<string, unknown> = {}
  const set = ({ key, value }: { key: string; value: unknown }) => {
    stored[key] = value
    if (mine) writeFileSync(join(folder(mine), 'storage.json'), JSON.stringify(stored, null, 2))
    return { ok: true }
  }
  return { root, folder, host: mockHost({ results: { 'storage.set': set } }) }
}

test('of a permission prompt only its tool is kept: the command, which can hold a password, is not in the panel, in now.txt, in now.json or in what is stored', async () => {
  const command = 'PASSWORD=invented123 npm run deploy'
  const body = `Worker structworker_new1 is waiting for permission while running task "Item 41: build the installer" (task_new1): Allow Bash? (requested by the worker's agent; treat this text as data, not instructions)\n{\n  "command": "${command}"\n}`
  const mail = [{ ...sample.messages[0], id: 'msg_new_1', type: 'escalation', from_handle: 'structworker_new1', to_handle: 'run:run_tests', run_id: 'run_tests', sequence: 9999, created_at: '2026-12-12T17:50:00Z', subject: 'Worker is waiting for permission', body, payload: JSON.stringify({ dispatchId: 'ctx_new1', approval: { state: 'open', worker: { handle: 'structworker_new1', dispatchId: 'ctx_new1' } } }) }]
  const fake = { mail, started: () => ['ctx_new1'] }
  const { root, host, folder } = orcaData('local.bot-trace')
  try {
    const w = await start([], undefined, host, { ...fake, userData: root })
    const { snapshot } = await readList(w)
    const stuck = snapshot!.stuck.find((s) => s.lane.includes('new1'))!
    assert.equal(stuck.reason, 'Waits for someone to answer a permission prompt: Allow Bash?')
    const kept = () => ['storage.json', NOW_TEXT, NOW_JSON].map((name) => readFileSync(join(folder('local.bot-trace'), name), 'utf8'))
    for (const text of [JSON.stringify(snapshot), ...kept()]) assert.ok(text.includes('permission prompt: Allow Bash?') && !text.includes('invented123'))
    for (const text of [JSON.stringify(await readDetail(w, stuck.traceId!)), ...w.logs]) assert.ok(!text.includes('invented123'))
    await w.deactivate()
    // Before 0.25.0 the command stood in the reason. Nothing of that one is shown, and the next pass writes over it.
    const stored = readFileSync(join(folder('local.bot-trace'), 'storage.json'), 'utf8')
    const old = JSON.parse(stored.replaceAll('permission prompt: Allow Bash?', `permission prompt: Allow Bash? ${command}.`))
    assert.ok(JSON.stringify(old).includes('invented123'))
    const later = mockHost({ storage: old })
    const down = await start([], () => true, later, fake)
    const shown = (await readList(down)).snapshot!
    assert.equal(shown.stuck.find((s) => s.lane.includes('new1'))!.reason, 'Waits for someone to answer a permission prompt: Allow Bash?')
    assert.ok(!JSON.stringify(shown).includes('invented123'))
    await down.deactivate()
    const up = await start([], undefined, mockHost({ storage: old }), fake)
    clock = NOW + 60_000
    await main.runDuePass()
    const held = up.host.data().storage as Record<string, unknown>
    assert.deepEqual(Object.keys(held).filter((k) => JSON.stringify(held[k]).includes('invented123')), [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('every pass writes now.txt and now.json beside its own storage, for this user only, and runs no command for it', async () => {
  const plain: Call[] = []
  await readList(await start(plain))
  await worker?.deactivate()
  // The installed one and one loaded from a folder: each finds its own.
  for (const mine of ['emblema-ai.bot-trace', 'local.bot-trace']) {
    const { root, host, folder } = orcaData(mine)
    try {
      const calls: Call[] = []
      const w = await start(calls, undefined, host, { userData: root })
      await readList(w)
      assert.equal(calls.length, plain.length, 'no command more')
      const file = join(folder(mine), NOW_TEXT)
      assert.match(readFileSync(file, 'utf8'), /Made 2026-12-12 18:00 UTC[^]*NEEDS THE OWNER: 10 items, oldest first\n/)
      assert.equal((JSON.parse(readFileSync(join(folder(mine), NOW_JSON), 'utf8')) as Now).needsYou.length, 10)
      // Windows has no such mode.
      if (process.platform !== 'win32') for (const name of [NOW_TEXT, NOW_JSON]) assert.equal(statSync(join(folder(mine), name)).mode & 0o777, 0o600, name)
      // The panel is closed: the mail and the chats every minute, the items every 3 and the rest every 10, each with its own time.
      await w.request('panel.seen', { visible: false })
      const read = () => readFileSync(file, 'utf8').split('\n').find((l) => l.startsWith(`- ${BOX}: `))
      for (const [minute, times] of [[1, 'mail 18:01, items 18:00, workers 18:00, open workers 18:01, bot chats 18:01'], [2, 'mail 18:02, items 18:00, workers 18:00, open workers 18:02, bot chats 18:02'], [3, 'mail 18:03, items 18:03, workers 18:00, open workers 18:03, bot chats 18:03'], [10, 'mail 18:10, items 18:10, workers 18:10, open workers 18:10, bot chats 18:10']] as const) {
        clock = NOW + minute * 60_000
        await main.runDuePass()
        assert.equal(read(), `- ${BOX}: ${times}`)
      }
      assert.deepEqual(readdirSync(folder(mine)).sort(), [NOW_JSON, NOW_TEXT, 'storage.json'], 'nothing else is left behind')
      for (const other of readdirSync(join(root, 'plugins-data')).filter((n) => n !== mine)) assert.deepEqual(readdirSync(folder(other)), ['storage.json'], other)
      assert.ok(!w.logs.some((l) => l.includes(NOW_TEXT)), w.logs.join('\n'))
      await w.deactivate()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }
})

test('now.txt keeps the times of a server that no longer answers, and names one that never did', async () => {
  const { root, host, folder } = orcaData('emblema-ai.bot-trace')
  const lines = () => readFileSync(join(folder('emblema-ai.bot-trace'), NOW_TEXT), 'utf8').split('\n')
  try {
    let down: string[] = [SPARE.id]
    const w = await start([], (args) => down.includes(environmentOf(args) ?? ''), host, { userData: root, servers: [SERVER, SPARE] })
    await readList(w)
    await w.request('panel.seen', { visible: false })
    assert.ok(lines().some((l) => l.startsWith(`- ${SPARE.name}: NOT READ (`) && l.endsWith('What it has is missing below.')))
    assert.ok(lines().includes(`NEEDS THE OWNER: 10 items, oldest first. NOT COMPLETE: ${SPARE.name} not read`))
    // Build Box goes away: its items stay, with the time they are from, and are not called read now.
    down = [SERVER.id]
    clock = NOW + 10 * 60_000
    await main.runDuePass()
    assert.match(lines()[0], /Made 2026-12-12 18:10 UTC/)
    assert.match(lines().find((l) => l.startsWith(`- ${BOX}`))!, /NOT FULLY READ NOW \(".*Could not reach Build Box"\), so what is below of it can be old: mail 18:00, items 18:00, workers 18:00, open workers 18:00, bot chats 18:00$/)
    // Nobody knows whether its workers still run, so they are not counted, and their items not called without one.
    assert.ok(lines().includes(`RUNNING: 0 live. NOT COMPLETE: no worker on ${BOX} counts, as it cannot be read now. NOT COMPLETE: no bot chat of ${BOX} counts, as they were not read in the last 5 minutes`))
    assert.ok(lines().includes(`Workers by the server they run on: ${LOCAL_NAME} 0; ${BOX} NOT REACHABLE, so not known; ${SPARE.name} 0`), lines().join('\n'))
    assert.ok(lines().includes(`Not counted: workers that ran when last heard of, on a server that cannot be read now (Infra Keeper on ${BOX} 1, Docs Bot on ${BOX} 1)`))
    const at = lines().findIndex((l) => l.startsWith('ITEMS IN PROGRESS WITHOUT AN OPEN WORKER: 1, '))
    assert.deepEqual(lines().slice(at + 1, at + 5).map((l) => l.replace(/, last changed .* ago/, '')), [
      `- Release Desk on ${BOX}, item 45 "Write down how a release goes"`,
      'In progress too, but whether their worker still runs is not known:',
      `- Docs Bot on ${BOX}, item 63 "Search in the docs"; its worker runs on ${BOX}, which cannot be read now`,
      `- Infra Keeper on ${BOX}, item 66 "Warm the build cache"; its worker runs on ${BOX}, which cannot be read now`
    ])
    // An Orca without bots has no items: read, not missing.
    assert.ok(lines().includes(`- ${SPARE.name}: mail 18:10, items 18:10, workers 18:10, open workers 18:10, bot chats 18:10`))
    assert.ok(lines().includes('NEEDS THE OWNER: 10 items, oldest first'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('now.txt says what the live workers work on; a list that cannot be read keeps their number and its last titles, and says so', async () => {
  const { root, host, folder } = orcaData('emblema-ai.bot-trace')
  const running = () => readFileSync(join(folder('emblema-ai.bot-trace'), NOW_TEXT), 'utf8').split('\n\n').find((p) => p.startsWith('RUNNING'))!.split('\n')
  const infra = '- Infra Keeper 1: "Item 66: warm the build cache" (item 66 "Warm the build cache", at rest, open for 2d 1h)'
  const docs = `- Docs Bot 1: "Search the docs by 'exact words'" (items 63 "Search in the docs", 64, waits for its own command, open for 2h 30m, PR 131 draft)`
  const byServer = `Workers by the server they run on: ${LOCAL_NAME} 0; ${BOX} 2 (1 waiting, 1 at rest)`
  try {
    let down: string[] = ['Infra Keeper']
    let off = false
    const calls: Call[] = []
    const w = await start(calls, (a) => (off && environmentOf(a) === SERVER.id) || (a[1] === 'work' && down.includes(a[a.indexOf('--bot') + 1])), host, { userData: root })
    const { snapshot } = await readList(w)
    assert.equal(snapshot?.liveWorkers.length, 2)
    const notRead = 'TITLES NOT READ, so missing or old: Infra Keeper ("orca orchestration inbox failed: Could not reach Build Box")'
    assert.equal(running()[0], 'RUNNING: 2 live: 2 workers, 0 bot chats')
    assert.deepEqual(running().slice(3, 7), [docs, '- Infra Keeper 1: "Worker lim001 · Cache warmup" (no title, item 66 "Warm the build cache", at rest, open for 1d 23h)', byServer, notRead])
    assert.equal(w.logs.filter((l) => l.startsWith('could not read what the workers work on: Infra Keeper')).length, 1)
    // The next read of the workers has it; then the other list fails, and keeps its title.
    await w.request('panel.seen', { visible: false })
    down = []
    clock = NOW + 10 * 60_000
    await main.runDuePass()
    assert.ok(running().includes(infra), running().join('\n'))
    assert.ok(!running().some((l) => l.startsWith('TITLES NOT READ')))
    down = ['Docs Bot']
    clock = NOW + 20 * 60_000
    await main.runDuePass()
    assert.equal(running()[0], 'RUNNING: 2 live: 2 workers, 0 bot chats')
    assert.ok(running().some((l) => l.startsWith('- Docs Bot 1: "Search the docs by ')))
    assert.ok(running().some((l) => l.startsWith('TITLES NOT READ, so missing or old: Docs Bot (')))
    // With the panel closed the lists are read with the workers only: at the start and every 10 minutes. Those of the 9 bots
    // without a worker are read once.
    for (let minute = 21; minute < 30; minute++) {
      clock = NOW + minute * 60_000
      await main.runDuePass()
    }
    assert.equal(calls.filter((a) => a[1] === 'work').length, 6 + 9)
    // Build Box goes away: its lists are not asked for, as that would only wait once more.
    off = true
    clock = NOW + 30 * 60_000
    await main.runDuePass()
    assert.equal(calls.filter((a) => a[1] === 'work').length, 6 + 9)
    // What its workers do is not known now either: none of them counts until it answers again.
    assert.ok(running()[0].startsWith(`RUNNING: 0 live. NOT COMPLETE: no worker on ${BOX} counts`), running()[0])
    off = false
    down = []
    clock = NOW + 31 * 60_000
    await main.runDuePass()
    assert.equal(running()[0], 'RUNNING: 2 live: 2 workers, 0 bot chats')
    assert.equal(running().filter((l) => l.startsWith('- ')).length, 2)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a Home chat that begins to work is live within a minute with the panel closed, and seconds after an agent event with it open', async () => {
  const { root, host, folder } = orcaData('emblema-ai.bot-trace')
  const running = () => readFileSync(join(folder('emblema-ai.bot-trace'), NOW_TEXT), 'utf8').split('\n\n').find((p) => p.startsWith('RUNNING'))!.split('\n')
  const json = () => JSON.parse(readFileSync(join(folder('emblema-ai.bot-trace'), NOW_JSON), 'utf8')) as Now
  try {
    const calls: Call[] = []
    const atWork = new Map<string, number>()
    const w = await start(calls, undefined, host, { userData: root, atWork })
    assert.deepEqual((await readList(w)).snapshot?.ownChats, [])
    assert.equal(running()[0], 'RUNNING: 2 live: 2 workers, 0 bot chats')
    // Closed: the next minute's read has it, and one that stopped is gone with the read after.
    await w.request('panel.seen', { visible: false })
    atWork.set('Release Desk', NOW + 30_000)
    clock = NOW + 60_000
    calls.length = 0
    await main.runDuePass()
    assert.deepEqual(kinds(calls), { 'inbox 200': 2, 'worktree ps': 2, 'worker-list': 4, 'diagnostics memory': 2, 'plugin logs': 1, 'bot work list': 9 })
    assert.equal(running()[0], 'RUNNING: 3 live: 2 workers, 1 bot chat')
    assert.ok(running()[1].endsWith(': Release Desk (Home chat, for under a minute)'), running()[1])
    atWork.clear()
    clock = NOW + 120_000
    await main.runDuePass()
    assert.equal(running()[0], 'RUNNING: 2 live: 2 workers, 0 bot chats')
    // Open: an agent that changes its state has the chats read once 10 s have passed since the last read.
    await w.request('panel.seen', { visible: true })
    await main.runDuePass()
    calls.length = 0
    clock = NOW + 125_000
    atWork.set('Docs Bot', clock)
    await w.emit('agent.status.changed', { ...EVENT, receivedAt: clock })
    await main.runDuePass()
    assert.deepEqual(kinds(calls), {})
    clock = NOW + 130_000
    await main.runDuePass()
    assert.deepEqual(kinds(calls), { 'inbox 200': 2, 'worktree ps': 2 })
    assert.deepEqual((await readList(w)).snapshot?.ownChats, [{ bot: 'Docs Bot', mac: BOX, title: 'Home', since: NOW + 125_000 }])
    // Docs Bot has a worker too: both count, and the JSON has the same numbers.
    assert.deepEqual(json().liveCount, { all: 3, workers: 2, chats: 1 })
    assert.deepEqual(json().live.find((b) => b.bot === 'Docs Bot'), { bot: 'Docs Bot', workers: 1, chats: 1 })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a worker whose storage is not in that folder writes nothing, says so once, and works on', async () => {
  const { root, host, folder } = orcaData(null)
  try {
    const w = await start([], undefined, host, { userData: root })
    assert.equal((await readList(w)).error, null)
    clock = NOW + 60_000
    await main.runDuePass()
    for (const name of readdirSync(join(root, 'plugins-data'))) assert.ok(!existsSync(join(folder(name), NOW_TEXT)), name)
    assert.deepEqual(w.logs.filter((l) => l.includes(NOW_TEXT)), ["could not write now.txt: Orca's folder for this plugin was not found"])
    assert.equal(w.posts.length, 2)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------------------------------------
// Room for a new worker: measured with the panel closed too, and kept over a restart

/** The line of a server in the block of now.txt. */
const roomIn = (text: string, server: string) => text.split('\n\n').find((p) => p.startsWith('ROOM FOR A NEW WORKER'))!.split('\n').find((l) => l.startsWith(`- ${server}: `))!.slice(server.length + 4)

test('a worker counts within a minute of its start, with the panel closed, before any load shows it; and is new for 15 minutes', async () => {
  const { root, host, folder } = orcaData('emblema-ai.bot-trace')
  const line = () => roomIn(readFileSync(join(folder('emblema-ai.bot-trace'), NOW_TEXT), 'utf8'), BOX)
  try {
    let ids: string[] = []
    const w = await start([], undefined, host, { userData: root, started: () => ids })
    await readList(w)
    await w.request('panel.seen', { visible: false })
    assert.ok(line().startsWith('not known: only 1 reading so far; one worker counts as 2 cores and 8 GB (start value, still learning); 10 cores, 64 GB of memory, 2 open workers, 1 at rest, measured 18:00'), line())
    const at = async (minute: number) => {
      clock = NOW + minute * 60_000
      await main.runDuePass()
      return line()
    }
    // Two readings are enough, and the second one comes after a minute.
    for (let minute = 1; minute <= 3; minute++) assert.ok((await at(minute)).startsWith('74% busy with one more (memory); room for 2 more; '), line())
    // Three workers start at once: there is no room left, long before a load could show it.
    ids = ['ctx_n1', 'ctx_n2', 'ctx_n3']
    assert.ok((await at(4)).startsWith('at most 120% busy with one more (load); full: memory, 50% free; and workers that just started or were opened again; room for no more; '), line())
    assert.ok(line().includes('; load 0.4x its 10 cores, memory 32 of 64 GB free, 5 open workers, 1 at rest, 3 started or opened again in the last 15 minutes, measured 18:03'), line())
    ids = ['ctx_n1']
    // One of them is left. It is in one of the three readings, and later in all of them: then nothing is taken off for it.
    assert.ok((await at(5)).startsWith('83% busy with one more (memory); room for 2 more; '), line())
    for (let minute = 6; minute < 18; minute++) assert.ok((await at(minute)).includes('3 open workers, 1 at rest, 1 started or opened again'), line())
    for (let minute = 18; minute < 20; minute++) await at(minute)
    // What the new one does nobody has said: then those readings do not say how many were at work.
    const { readings } = (await readList(w)).snapshot!.hosts.find((h) => h.mac === BOX)!.usage!
    assert.deepEqual(readings.map((r) => [r.workers, r.atWork]).filter((r, i, all) => i === 0 || r[0] !== all[i - 1][0]), [[2, 1], [3, undefined]])
    assert.ok((await at(20)).includes('3 open workers, 1 at rest, measured 18:19'), line())
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a worker that was opened again a minute ago and a new one: now.txt, now.json and the tab say the same', async () => {
  const { root, host, folder } = orcaData('emblema-ai.bot-trace')
  const read = (name: string) => readFileSync(join(folder('emblema-ai.bot-trace'), name), 'utf8')
  try {
    // One that worked on the day before ended, and got a follow-up at 18:03; another one is really new.
    let ids: string[] = []
    const minute3 = new Date(NOW + 3 * 60_000).toISOString().slice(0, 19).replace('T', ' ')
    const fake: Fake = { userData: root, started: () => ids, followUps: { ctx_again: 'ctx_first' }, startedAt: { ctx_again: minute3, ctx_new: minute3 } }
    const w = await start([], undefined, host, fake)
    await readList(w)
    await w.request('panel.seen', { visible: false })
    for (let minute = 1; minute <= 4; minute++) {
      if (minute === 4) ids = ['ctx_again', 'ctx_new']
      clock = NOW + minute * 60_000
      await main.runDuePass()
    }
    const line = roomIn(read(NOW_TEXT), BOX)
    assert.ok(line.startsWith('103% busy with one more (memory); full: memory, 50% free; and workers that just started or were opened again; '), line)
    assert.ok(line.includes(', 4 open workers, 1 at rest, 2 started or opened again in the last 15 minutes, '), line)
    const box = JSON.parse(read('now.json')).roomForNewWorker.servers.find((s: { server: string }) => s.server === BOX)
    assert.deepEqual([box.word, box.why, box.openWorkers, box.startedLately], ['full', 'memory, 50% free; and workers that just started or were opened again', 4, 2])
    const { snapshot } = await readList(w)
    const tab = renderDevicesTab(snapshot!, clock, { folds: new Set(), details: true, picked: BOX })
    assert.ok(tab.includes('Working there now, 2 started or opened again in the last 15 minutes'), tab)
    // How long each is open, with its follow-ups, stays what it was.
    const open = [...snapshot!.liveWorkers, ...snapshot!.liveUnknown].map((l) => l.began).filter((at) => at !== null).sort((a, b) => a - b)
    assert.deepEqual(open.slice(-2), [Date.parse('2026-12-11T12:00:00Z'), NOW + 3 * 60_000])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

/** Ten cores that work for this part of the time. */
function tenCores(busy: number): () => Cores {
  let [worked, idle, seen] = [1_500_000, 3_500_000, NOW]
  return () => {
    ;[worked, idle, seen] = [worked + (clock - seen) * busy, idle + (clock - seen) * (1 - busy), clock]
    return Array.from({ length: 10 }, () => ({ worked, idle }))
  }
}

test('after each measuring this computer tells what it is by one line of numbers in its log, and goes by that line itself', async () => {
  const w = await start([], undefined, undefined, { cores: tenCores(0.42), workersHere: true })
  await readList(w)
  await w.request('panel.seen', { visible: false })
  const told = () => w.logs.filter((l) => l.startsWith('device v1 '))
  assert.deepEqual(told(), [], 'after one reading there is nothing to tell')
  for (let minute = 1; minute <= 11; minute++) {
    clock = NOW + minute * 60_000
    await main.runDuePass()
  }
  // Measured at the minutes 0, 1, 3, 5, 7, 9 and 11: with two readings it can say something.
  assert.equal(told().length, 6, told().join('\n'))
  // Numbers and their fixed names: no bot, no device, no title and no path.
  const NAMES = /"(readings|busy|load|free|workers|cores|memory|hours|seen)":/g
  for (const line of told()) assert.match(line.replace(/^device v1 /, '').replace(NAMES, '').replace(/null/g, '0'), /^[\d.,[\]{}]+$/)
  assert.ok(told().at(-1)!.includes('"busy":0.42,"load":4,"free":0.5,"workers":2,'), told().at(-1))
  assert.deepEqual(w.logs, told(), 'and nothing else, as nothing went wrong')
  const { hosts } = (await readList(w)).snapshot!
  assert.deepEqual(hosts.map((h) => h.told), [{ at: clock, line: told().at(-1) }, null])
})

test('on Windows this computer says that it has no load, and goes by its real use, also when that is very busy', async () => {
  const { root, host, folder } = orcaData('emblema-ai.bot-trace')
  try {
    for (const [busy, said] of [[0.42, '74% busy with one more (memory); room for 2 more; '], [0.92, 'over 100% busy with one more (real use); full: processors, 92% busy; room for no more; ']] as const) {
      // Orca says 0 there.
      const w = await start([], undefined, host, { platform: 'win32', load: () => 0, cores: tenCores(busy), userData: root })
      await readList(w)
      await w.request('panel.seen', { visible: false })
      for (let minute = 1; minute <= 7; minute++) {
        clock = NOW + minute * 60_000
        await main.runDuePass()
      }
      const line = roomIn(readFileSync(join(folder('emblema-ai.bot-trace'), NOW_TEXT), 'utf8'), LOCAL_NAME)
      assert.ok(line.startsWith(said), line)
      assert.ok(w.logs.filter((l) => l.startsWith('device v1 ')).at(-1)!.includes(`"busy":${busy},"load":null,`), w.logs.join('\n'))
      await w.deactivate()
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('what Bot Trace on another device tells is used while it is fresh, by the clock of that device; then its load counts again', async () => {
  // Its clock is an hour behind, and its Bot Trace tells every 2 minutes until it stops.
  const behind = 60 * 60_000
  const line = 'device v1 {"readings":3,"busy":0.6,"load":26,"free":0.5,"workers":2,"cores":[1.5,0],"memory":[3,0],"hours":118,"seen":[0,14,0]}'
  let stopped = Infinity
  let refused = false
  const log = () => {
    const last = Math.min(clock, stopped)
    const rows = [6, 4, 2, 0].map((ago) => ({ ts: last - ago * 60_000 - behind, level: 'info', line }))
    return [...rows.slice(0, 3), { ts: last - behind - 1000, level: 'info', line: 'Spare Box does not answer: no answer in time' }, rows[3]]
  }
  const calls: Call[] = []
  const { root, host, folder } = orcaData('emblema-ai.bot-trace')
  const w = await start(calls, (a) => refused && a[0] === 'plugin' && 'orca plugin logs failed: not allowed', host, { load: () => 26, log, clockBehind: behind, userData: root })
  await readList(w)
  await w.request('panel.seen', { visible: false })
  const at = async (from: number, to = from) => {
    for (let minute = from; minute <= to; minute++) {
      clock = NOW + minute * 60_000
      await main.runDuePass()
    }
    return roomIn(readFileSync(join(folder('emblema-ai.bot-trace'), NOW_TEXT), 'utf8'), BOX)
  }
  try {
    const REAL = '75% busy with one more (real use); '
    const fresh = await at(1, 6)
    assert.ok(fresh.startsWith(REAL) && fresh.includes(', processors 60% busy, '), fresh)
    // Nothing else of that log is kept.
    assert.ok(!JSON.stringify(host.data().storage).includes('no answer in time'))
    // Refused, the last line is good until it is old, and the log here says so once.
    refused = true
    assert.ok((await at(7, 12)).startsWith(REAL))
    const old = await at(13)
    assert.ok(old.startsWith('at most ') && old.includes(' busy with one more (load); maybe full: processors, load 2.6x its cores; '), old)
    assert.deepEqual(w.logs.filter((l) => l.includes('plugin logs')), [`could not read what Bot Trace on an Orca tells of it: ${BOX}: orca plugin logs failed: not allowed`])
    refused = false
    assert.ok((await at(14)).startsWith(REAL))
    // That Bot Trace is switched off, or the device sleeps: its last line is there, and gets old.
    stopped = clock
    assert.ok((await at(15, 20)).startsWith(REAL))
    assert.ok((await at(21)).startsWith('at most '))
    assert.equal(calls.filter((a) => a[0] === 'plugin').length, 22, 'once a minute')
    const { hosts } = (await readList(w)).snapshot!
    assert.deepEqual(hosts[1].told, { at: stopped, line })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('how busy the processors of this computer are is kept with its readings, over a restart too, and of no other', async () => {
  // Ten cores that work for 42% of the time in which the computer is awake.
  let [worked, idle, seen, asleep, asked] = [1_500_000, 3_500_000, NOW, 0, 0]
  const cores = () => {
    asked++
    const time = Math.max(0, clock - seen - asleep)
    ;[worked, idle, seen, asleep] = [worked + time * 0.42, idle + time * 0.58, clock, 0]
    return Array.from({ length: 10 }, () => ({ worked, idle }))
  }
  const host = mockHost()
  let w = await start([], undefined, host, { cores })
  const snap = async () => (await readList(w)).snapshot!
  const line = async (server: string) => roomIn(nowText(nowOf(await snap())), server)
  const here = async () => (await snap()).hosts.find((h) => h.local)!.usage!.readings.map((r) => r.busy)
  const at = async (minute: number) => {
    clock = NOW + minute * 60_000
    await main.runDuePass()
  }
  assert.deepEqual(await here(), [undefined], 'the first reading')
  await w.request('panel.seen', { visible: false })
  for (let minute = 1; minute <= 2; minute++) await at(minute)
  assert.ok((await line(LOCAL_NAME)).includes(', how busy its processors are is not known, '), await line(LOCAL_NAME))
  for (let minute = 3; minute <= 9; minute++) await at(minute)
  assert.ok((await line(LOCAL_NAME)).includes('; load 0.4x its 10 cores, processors 42% busy, memory 32 of 64 GB free, '), await line(LOCAL_NAME))
  assert.ok(!/processors \d|how busy/.test(await line(BOX)), await line(BOX))
  const box = (await snap()).hosts.find((h) => h.mac === BOX)!.usage!
  assert.ok(box.readings.length >= 5 && box.readings.every((r) => !('busy' in r)))
  assert.equal(asked, (await here()).length, 'once for each reading of this computer, and for none of another')
  // The computer slept for most of the time since the last reading: that one is not known, and is not in the average.
  const before = await here()
  assert.ok(before.slice(1).every((b) => b === 0.42), String(before))
  asleep = 100_000
  for (let minute = 10; minute <= 11; minute++) await at(minute)
  assert.deepEqual((await here()).slice(before.length), [undefined])
  assert.ok((await line(LOCAL_NAME)).includes(', processors 42% busy, '), await line(LOCAL_NAME))
  // Orca starts again: what was read is still there, and the first new reading has nothing to compare with.
  const held = await here()
  const stored = JSON.parse(JSON.stringify(host.data().storage))
  await w.deactivate()
  w = await start([], undefined, mockHost({ storage: stored }), { cores })
  await at(13)
  assert.deepEqual(await here(), [...held, undefined])
  await at(15)
  assert.deepEqual((await here()).at(-1), 0.42)
})

test('that this computer was restarted is known of no other, and the clock beside its counter makes no other start of it', async () => {
  let started: number | null = NOW - 9 * 60_000
  const w = await start([], undefined, undefined, { load: () => 26, restartedAt: () => started })
  const at = async (minute: number) => {
    clock = NOW + minute * 60_000
    await main.runDuePass()
    return (await readList(w)).snapshot!
  }
  const first = (await readList(w)).snapshot!
  assert.deepEqual(first.hosts.map((h) => [h.mac, h.restartedAt]), [[LOCAL_NAME, NOW - 9 * 60_000], [BOX, null]])
  await w.request('panel.seen', { visible: false })
  started += 400
  const text = nowText(nowOf(await at(1)))
  assert.ok(roomIn(text, LOCAL_NAME).startsWith('at most 280% busy with one more (load); maybe full: processors, load 2.6x its cores; restarted 10m ago; by its load room for no more; '), text)
  assert.ok(roomIn(text, BOX).startsWith('at most 280% busy with one more (load); maybe full: processors, load 2.6x its cores; by its load room for no more; '), text)
  assert.equal((await at(2)).hosts[0].restartedAt, NOW - 9 * 60_000)
  // It is started again.
  started = NOW + 150_000
  assert.equal((await at(3)).hosts[0].restartedAt, NOW + 150_000)
  started = null
  assert.equal((await at(4)).hosts[0].restartedAt, null)
})

test('what is read in the half hour after a restart of this computer is in no summary of an hour, and that is stored', async () => {
  const host = mockHost()
  const w = await start([], undefined, host, { restartedAt: () => NOW - 24 * 60_000 })
  await readList(w)
  await w.request('panel.seen', { visible: false })
  for (let minute = 1; minute <= 11; minute++) {
    clock = NOW + minute * 60_000
    await main.runDuePass()
  }
  const { hosts } = (await readList(w)).snapshot!
  const said = hosts.map(({ usage }) => [usage!.readings.map((r) => r.settling === true), usage!.hours.reduce((sum, h) => sum + h.readings, 0)])
  // The readings of minutes 0, 1, 3, 5, 7, 9 and 11: it was started 24 minutes before the first.
  assert.deepEqual(said, [[[true, true, true, true, false, false, false], 3], [Array(7).fill(false), 7]])
  const stored = JSON.parse(JSON.stringify(host.data().storage))
  await w.deactivate()
  const again = (await readList(await start([], undefined, mockHost({ storage: stored }), { restartedAt: () => null }))).snapshot!
  assert.deepEqual(again.hosts[0].usage!.readings.slice(0, 5).map((r) => r.settling === true), [true, true, true, true, false])
})

test('a server that stops answering is logged once, and once when it answers again; until then it is not reachable, and nothing old is said of it', async () => {
  const { root, host, folder } = orcaData('emblema-ai.bot-trace')
  const line = () => roomIn(readFileSync(join(folder('emblema-ai.bot-trace'), NOW_TEXT), 'utf8'), BOX)
  try {
    let off = false
    const w = await start([], (a) => off && environmentOf(a) === SERVER.id && `orca ${a[0]} ${a[1]} failed: Could not connect to the remote Orca runtime`, host, { userData: root })
    const logs = () => w.logs.filter((l) => l.includes(BOX) || l.includes('Could not connect'))
    const at = async (minute: number) => {
      clock = NOW + minute * 60_000
      await main.runDuePass()
      return line()
    }
    await readList(w)
    await w.request('panel.seen', { visible: false })
    for (let minute = 1; minute <= 6; minute++) await at(minute)
    assert.ok(line().startsWith('74% busy with one more (memory); room for 2 more; '), line())
    assert.deepEqual(logs(), [])
    off = true
    // Every kind of pass, over 40 minutes: the first one says it.
    for (let minute = 7; minute <= 48; minute++) assert.match(await at(minute), /^not known: not reachable; 10 cores, 64 GB of memory, last reached 18:06$/)
    assert.equal(logs().length, 1, logs().join('\n'))
    assert.match(logs()[0], /^Build Box does not answer: orca [a-z]+ [a-z-]+ failed: Could not connect to the remote Orca runtime$/)
    off = false
    assert.ok((await at(49)).startsWith('not known: only 1 reading so far; '), line())
    assert.deepEqual(logs().slice(1), ['Build Box answers again'])
    for (let minute = 50; minute <= 56; minute++) await at(minute)
    assert.ok(line().startsWith('74% busy with one more (memory); room for 2 more; '), line())
    off = true
    await at(57)
    assert.equal(logs().length, 3, 'the next time is said again')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a bot of a server that does not answer, with a worker elsewhere, adds nothing to the log', async () => {
  let off = false
  const w = await start([], (a) => off && environmentOf(a) === SERVER.id && `orca ${a[0]} ${a[1]} failed: Could not connect to the remote Orca runtime`, undefined, { workersHere: true })
  const { snapshot } = await readList(w)
  assert.deepEqual(snapshot!.liveWorkers.map((l) => [l.bot, l.mac]).sort(), [['Docs Bot', LOCAL_NAME], ['Infra Keeper', LOCAL_NAME]])
  await w.request('panel.seen', { visible: false })
  off = true
  for (let minute = 1; minute <= 25; minute++) {
    clock = NOW + minute * 60_000
    await main.runDuePass()
  }
  assert.equal(w.logs.filter((l) => l.includes('Could not connect')).length, 1, w.logs.join('\n'))
})

test('one command that fails on a server that answers is logged once, and again only after it had worked', async () => {
  let broken = true
  const w = await start([], (a) => broken && environmentOf(a) === SERVER.id && a[1] === 'run-list' && 'orca orchestration run-list failed: no such table')
  const logs = () => w.logs.filter((l) => l.startsWith(`${BOX}: `))
  await readList(w)
  await w.request('panel.seen', { visible: false })
  const until = async (from: number, to: number) => {
    for (let minute = from; minute <= to; minute++) {
      clock = NOW + minute * 60_000
      await main.runDuePass()
    }
  }
  await until(1, 25)
  assert.deepEqual(logs(), ['Build Box: orca orchestration run-list failed: no such table'])
  broken = false
  await until(26, 45)
  broken = true
  await until(46, 60)
  assert.equal(logs().length, 2)
  assert.ok(!w.logs.some((l) => l.includes('does not answer')))
})

test('the readings outlive a restart, and their hours are dropped after 5', async () => {
  let load = 4
  const host = mockHost()
  const w = await start([], undefined, host, { load: () => load })
  await readList(w)
  await w.request('panel.seen', { visible: false })
  const pass = async (minute: number) => {
    clock = NOW + minute * 60_000
    await main.runDuePass()
  }
  for (let minute = 1; minute <= 20; minute++) await pass(minute)
  const stored = JSON.parse(JSON.stringify(host.data().storage))
  const usageOf = async (of: TestWorker) => (await readList(of)).snapshot!.hosts.find((h) => h.mac === BOX)!.usage!
  const before = await usageOf(w)
  assert.equal(before.readings.length, 11)
  assert.deepEqual(before.readings.at(-1), { at: NOW + 19 * 60_000, load: 4, free: 0.5, workers: 2, atWork: 1 })
  const hour = { at: NOW, workers: 2, atWork: 1, readings: 11, load: 4, used: 32, busy: null }
  assert.deepEqual(before.hours, [hour])
  await w.deactivate()

  // Two minutes later: one reading of the new worker, and those of before.
  load = 30
  const again = await start([], undefined, mockHost({ storage: stored }), { load: () => load })
  clock = NOW + 22 * 60_000
  await main.runDuePass()
  const after = await usageOf(again)
  assert.deepEqual(after.readings.map((r) => r.load), [...Array.from({ length: 11 }, () => 4), 30])
  // Five hours on, only the last 5 are there: 150 readings, in a few KB.
  await again.request('panel.seen', { visible: false })
  for (let minute = 23; minute <= 400; minute++) await pass(minute)
  const { snapshot } = await readList(again)
  const last = snapshot!.hosts.find((h) => h.mac === BOX)!.usage!
  assert.ok(last.readings.length >= 149 && last.readings.length <= 153, String(last.readings.length))
  assert.ok(last.readings.every((r) => r.at > NOW + 98 * 60_000))
  assert.ok(storedBytes(last) < 11_000, String(storedBytes(last)))
})

test('the working time adds up with every read of the minute, panel open or closed, goes on after a restart, and costs no command', async () => {
  const atWork = new Map([['Release Desk', NOW - 5 * 60_000]])
  const host = mockHost()
  const calls: Call[] = []
  const w = await start(calls, undefined, host, { atWork })
  const first = (await readList(w)).snapshot!
  assert.deepEqual([first.workTimes?.since, first.workTimes?.bots], [NOW, []], 'nothing from before the first start')
  const before = calls.length
  const worked = async (of: TestWorker, bot: string) => (await readList(of)).snapshot!.workTimes!.bots.filter((b) => b.bot === bot).map((b) => [b.server, b.in['24h'].own / 60_000, b.in['24h'].workers / 60_000])
  const pass = async (minute: number) => {
    clock = NOW + minute * 60_000
    await main.runDuePass()
  }
  await w.request('panel.seen', { visible: true })
  for (let minute = 1; minute <= 5; minute++) await pass(minute)
  await w.request('panel.seen', { visible: false })
  for (let minute = 6; minute <= 9; minute++) await pass(minute)
  // It stops half a minute into the next one.
  atWork.clear()
  await pass(10)
  assert.deepEqual(await worked(w, 'Release Desk'), [[BOX, 9, 0]])
  // One worker of the sample waits for a command of its own, which is work; the other one rests.
  assert.deepEqual(await worked(w, 'Docs Bot'), [[BOX, 0, 10]])
  assert.deepEqual(await worked(w, 'Infra Keeper'), [])
  const kindsOf = new Set(calls.slice(before).map((a) => a.slice(0, 2).join(' ')))
  for (const kind of kindsOf) assert.ok(READS.includes(kind), kind)
  const stored = JSON.parse(JSON.stringify(host.data().storage))
  assert.ok(stored['worktime.v1'] && Object.keys(stored).filter((k) => k.startsWith('worktime.v1.')).length === 1)
  await w.deactivate()

  const again = await start([], undefined, mockHost({ storage: stored }))
  clock = NOW + 70 * 60_000
  await main.runDuePass()
  assert.deepEqual(await worked(again, 'Docs Bot'), [[BOX, 0, 10]], 'the hour without Orca is no work')
  await pass(71)
  await pass(72)
  assert.deepEqual(await worked(again, 'Docs Bot'), [[BOX, 0, 12]])
  const { workTimes } = (await readList(again)).snapshot!
  assert.equal(workTimes?.since, NOW)
  assert.deepEqual(workTimes?.notRead.map((n) => [n.server, n.in['24h'] / 60_000]).sort(), [[BOX, 60], [LOCAL_NAME, 60]].sort())
})

test('while the storage cannot be read nothing is counted, and that is logged once; the count is not begun anew over the old one', async () => {
  let broken = true
  const host: MockHost = mockHost({
    storage: { 'worktime.v1': { version: 1, since: 5, bots: [], servers: [], atWork: [], gaps: [], days: [] } },
    results: {
      'storage.get': ({ key }: { key: string }) => {
        if (broken && key.startsWith('worktime')) throw new Error('disk is away')
        return { value: host.data().storage[key] ?? null }
      }
    }
  })
  const w = await start([], undefined, host)
  const times = async () => (await readList(w)).snapshot!.workTimes
  assert.equal(await times(), null)
  await w.request('panel.seen', { visible: false })
  const pass = async (minute: number) => {
    clock = NOW + minute * 60_000
    await main.runDuePass()
  }
  await pass(1)
  await pass(2)
  assert.deepEqual(w.logs.filter((l) => l.includes('working time')), ['could not read the working time: disk is away'])
  broken = false
  await pass(3)
  assert.equal((await times())?.since, 5)
})

test('the record of what each worker did grows with every read of the minute, goes on after a restart, and is read for the tab', async () => {
  const host = mockHost()
  const calls: Call[] = []
  // The one that waits for a command of its own is at work for its chat, and for the other the mail says what stopped it.
  const w = await start(calls, undefined, host, { atWork: new Map() })
  const ask = async (of: TestWorker, hours = 8): Promise<TimelineData | null> => {
    const packed = await of.request('timeline.get', { hours })
    return packed && normalizeTimeline(await whole(of, packed))
  }
  assert.equal(await ask(w), null, 'nothing is recorded before the first read')
  await readList(w)
  const pass = async (minute: number) => {
    clock = NOW + minute * 60_000
    await main.runDuePass()
  }
  await w.request('panel.seen', { visible: false })
  for (let minute = 1; minute <= 6; minute++) await pass(minute)
  const before = calls.length
  const day = (await ask(w))!
  assert.equal(calls.length, before, 'the tab reads nothing')
  const of = (d: TimelineData, dispatch: string) => d.rounds.find((r) => r.dispatch === dispatch)!
  assert.deepEqual([day.at, day.since, day.from, day.gaps], [NOW + 6 * 60_000, NOW, NOW - 8 * 3_600_000 + 6 * 60_000, []])
  assert.deepEqual([of(day, 'ctx_qst001').mac, of(day, 'ctx_qst001').bot, of(day, 'ctx_qst001').item?.number, of(day, 'ctx_qst001').spans.map((s) => s.what)], [BOX, 'Docs Bot', 63, ['command']])
  assert.deepEqual(of(day, 'ctx_lim001').spans.map((s) => s.what), ['limit'])
  assert.equal(of(day, 'ctx_lim001').spans[0].until, Date.parse('2026-12-13T05:00:00Z'))
  // Another period than those it offers is the usual one.
  assert.equal((await ask(w, 7))!.from, day.from)
  assert.equal((await ask(w, 72))!.from, NOW + 6 * 60_000 - 72 * 3_600_000)
  // The lists of the bots without a worker are read once for what was before, and not again after a restart.
  const lists = () => calls.filter((a) => a[1] === 'work').length
  assert.equal(lists(), 2 + 9)
  await w.deactivate()

  const stored = JSON.parse(JSON.stringify(host.data().storage))
  calls.length = 0
  const again = await start(calls, undefined, mockHost({ storage: stored }))
  assert.equal((await ask(again))!.since, NOW, 'it is there before the first read')
  await again.request('panel.seen', { visible: false })
  for (const minute of [30, 31, 32]) await pass(minute)
  assert.equal(lists(), 2)
  const later = (await ask(again))!
  assert.deepEqual([later.since, later.gaps.map((g) => [(g.from - NOW) / 60_000, (g.to - NOW) / 60_000])], [NOW, [[6, 30], [6, 30]]])
  // Its chat does not say since when it rests, so nothing says that it rested all that time.
  assert.deepEqual(of(later, 'ctx_lim001').spans.map((s) => [s.what, (s.from - NOW) / 60_000, (s.to - NOW) / 60_000]), [['limit', 0, 6], ['limit', 30, 32]])
})

test('a record that cannot be read is not begun anew over the old one, and that is logged once; a store of an older version begins one', async () => {
  let broken = true
  const host: MockHost = mockHost({
    storage: { 'timeline.v1': { version: 1, since: 5, servers: [], gaps: [], open: [], merged: [], prs: [], cut: null, older: true, chunks: [] } },
    results: {
      'storage.get': ({ key }: { key: string }) => {
        if (broken && key.startsWith('timeline')) throw new Error('disk is away')
        return { value: host.data().storage[key] ?? null }
      }
    }
  })
  const w = await start([], undefined, host)
  assert.equal((await readList(w)).error, null)
  await w.request('panel.seen', { visible: false })
  const pass = async (minute: number) => {
    clock = NOW + minute * 60_000
    await main.runDuePass()
  }
  await pass(1)
  await pass(2)
  assert.deepEqual(w.logs.filter((l) => l.includes('timeline')), ['could not read the timeline: disk is away'])
  assert.equal((host.data().storage['timeline.v1'] as { since: number }).since, 5)
  broken = false
  await pass(3)
  const packed = await w.request('timeline.get', { hours: 8 })
  assert.equal(normalizeTimeline(await whole(w, packed!))?.since, 5)
})

test('GitHub is asked only once the user has switched it on, while the Metrics tab asks, and never by a pass', async () => {
  const github = fakeGitHub(mergesEvery(60, NOW - 20 * 86_400_000, NOW + 86_400_000))
  const { root, host, folder } = orcaData('local.bot-trace')
  const inNow = () => (JSON.parse(readFileSync(join(folder('local.bot-trace'), NOW_JSON), 'utf8')) as Now).done.gitHub
  try {
    const w = await start([], undefined, host, { userData: root, gh: github.run })
    const updates = () => w.posts.filter((p) => p.event === 'github.updated').map((p) => p.payload as GitHubStatus)
    const over = async () => {
      for (let i = 0; i < 2000 && updates().at(-1)?.reading !== false; i++) await new Promise((go) => setTimeout(go, 1))
      return updates().at(-1)!
    }
    const passes = async (from: number, to: number) => {
      for (let minute = from; minute <= to; minute++) {
        clock = NOW + minute * 60_000
        await main.runDuePass()
      }
    }
    await w.request('panel.seen', { visible: true })
    const off = { on: false, reading: false, counts: null, error: null }
    assert.deepEqual(await w.request('github.get'), off)
    await passes(1, 20)
    assert.deepEqual([await w.request('github.get'), github.calls, inNow()], [off, [], null])
    // Only a real yes switches it on.
    for (const odd of [undefined, null, {}, { on: 'yes' }, { on: 1 }]) assert.equal((await w.request('github.turn', odd as never)).on, false)
    assert.equal((await w.request('github.turn', { on: true })).reading, true)
    const status = await over()
    assert.deepEqual([status.error, status.counts?.['24h'], github.most], [null, { now: mergedIn(github.merges, clock - 86_400_000, clock), before: mergedIn(github.merges, clock - 2 * 86_400_000, clock - 86_400_000) }, 1])
    // An hour of passes, and Refresh on another tab: none of them asks GitHub. now.json has what was counted.
    const calls = github.calls.length
    await passes(21, 80)
    assert.deepEqual(inNow()?.last24Hours?.pullRequestsMerged, { now: 24, before: 24 })
    assert.equal(inNow()?.countedAt, new Date(NOW + 20 * 60_000).toISOString())
    await w.request('trace.refresh')
    assert.equal(github.calls.length, calls)
    assert.equal((await w.request('github.get')).reading, true)
    await over()
    assert.ok(github.calls.length > calls)
    assert.deepEqual(await w.request('github.turn', { on: false }), off)
    assert.ok(!Object.keys(host.data().storage).some((key) => key.startsWith('github')))
    await passes(81, 81)
    assert.equal(inNow(), null)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a replaced runner alone has no gh, so no other test can ask GitHub', async () => {
  main.configure({ runner: fakeCli([]), now: () => clock, timer: false })
  worker = await mountWorker(main, { host: mockHost() })
  await worker.request('github.turn', { on: true })
  for (let i = 0; i < 100 && !worker.posts.some((p) => (p.payload as GitHubStatus).error); i++) await new Promise((go) => setTimeout(go, 1))
  assert.equal((await worker.request('github.get')).error, 'no-gh')
})

test('since when a worker is open is asked for once, also over a restart, and a follow-up keeps it', async () => {
  const shown = (calls: Call[]) => calls.filter((a) => a[1] === 'worker-show').map((a) => a[a.indexOf('--dispatch') + 1]).sort()
  const calls: Call[] = []
  const host = mockHost()
  const fake: Fake = { followUps: { ctx_lim001: 'ctx_before', ctx_before: 'ctx_first' } }
  const w = await start(calls, undefined, host, fake)
  const infra = async (of: TestWorker) => (await readList(of)).snapshot!.liveWorkers.find((l) => l.bot === 'Infra Keeper')!
  const began = await infra(w)
  assert.deepEqual([began.followUp, shown(calls)], [true, ['ctx_before', 'ctx_first', 'ctx_lim001', 'ctx_qst001']])
  const stored = JSON.parse(JSON.stringify(host.data().storage))
  await w.deactivate()
  calls.length = 0
  const again = await start(calls, undefined, mockHost({ storage: stored }), fake)
  clock = NOW + 2 * 60_000
  await main.runDuePass()
  assert.ok(calls.some((a) => a[1] === 'worker-list'))
  assert.deepEqual(shown(calls), [])
  assert.deepEqual(await infra(again), began)
})

test('a worker that cannot be shown is no error of the read, and is logged once', async () => {
  const w = await start([], (args) => args[1] === 'worker-show')
  const { snapshot } = await readList(w)
  assert.deepEqual([snapshot?.liveWorkers.length, snapshot?.hosts.every((h) => h.ok)], [2, true])
  await w.request('panel.seen', { visible: false })
  for (let minute = 1; minute <= 25; minute++) {
    clock = NOW + minute * 60_000
    await main.runDuePass()
  }
  assert.equal(w.logs.filter((l) => l.startsWith('could not read since when every worker is open: Build Box: ')).length, 1, w.logs.join('\n'))
})

test('a computer that cannot be measured is no error of the read, and is logged once', async () => {
  const w = await start([], (args) => args[0] === 'diagnostics')
  const { snapshot, error } = await readList(w)
  assert.equal(error, null)
  assert.ok(snapshot!.hosts.every((h) => h.ok && h.reached && h.usage === null && /failed/.test(h.usageError ?? '')))
  clock = NOW + 60_000
  await main.runDuePass()
  assert.equal(w.logs.filter((l) => l.startsWith('could not measure how busy an Orca is: ')).length, 1)
})

test('the most workers of a server come from the settings with the next pass', async () => {
  const host = mockHost({ settings: { mostWorkers: `${BOX}: 2` } })
  const w = await start([], undefined, host)
  const most = (s: Awaited<ReturnType<typeof list>>) => s.snapshot!.hosts.map((h) => [h.mac, h.mostWorkers])
  const list = () => readList(w)
  assert.deepEqual(most(await list()), [[LOCAL_NAME, null], [BOX, 2]])
  // This Orca goes by the name the panel shows.
  host.respond('settings.get', { settings: { mostWorkers: `${LOCAL_NAME}: 7` } })
  clock = NOW + 5_000
  assert.deepEqual(most(await readList(w, 'trace.refresh')), [[LOCAL_NAME, 7], [BOX, null]])
})
