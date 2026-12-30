// The plugin's worker: reads this Orca and each paired Orca server it has saved through the orca
// CLI, groups the mail into traces, keeps the status bar item current, and caches the list in
// storage (in parts: Orca caps each value at 256 KiB) so the panel opens at once. Its settings
// turn this Orca, every server or single servers off. Each pass reads only what it needs:
//   full    first, then every 10 minutes: everything, the mail from the whole 3000-message inbox
//   slow    every minute while the panel is open, and on Refresh: the newest 200 messages, Needs
//           you items, runs, workers and what the live ones work on, bots
//   fast    when an agent changes status while the panel is open, at most every 10 s: the newest
//           200 messages of each Orca, merged by id into the mail held
//   counts  every minute while the panel is closed: the newest mail, which workers have an open
//           session, and every 3 minutes the Needs you items, for the status bar and the text for a bot
// Every pass also reads the workspaces with their chats, one cheap command for each Orca: many a chat
// works for a minute or two only, and counts as live just then. And whichever pass is due 2 minutes
// after the last time measures how busy each Orca's computer is (room.ts), and this one's processors (processors.ts):
// then it writes what only this computer knows of itself into the plugin's log, as numbers, and each pass but a fast one
// reads the same from the logs of the others (told.ts, log.ts).
// After each pass it also writes the picture of right now as a text, for a bot (now.ts, now-file.ts).
// Each pass that reads both which workers have an open session and what the chats do, so one a minute, also adds up
// how long the bots worked (worktime.ts), and writes down what each worker does and whom it waits for (timeline.ts). For what
// ran before that began, it reads the list of work of every bot, once.
// The Metrics tab's history is no pass: it is read only when that tab asks (metrics-reader.ts). So are the pull
// requests and commits, for which it asks GitHub through the user's `gh`, once they have switched that on (github.ts).
// The servers are listed again (`orca environment list`) on each full pass, on Refresh and when
// a setting changes. It only reads, apart from three buttons, each only when the user presses it:
// Open item hands Orca's orca://bot/<id>?botItem=<n> link to Orca, and Orca shows the item;
// Open chat hands over the link without an item, and Orca shows the bot and its Home chat;
// Analyze it sends the text they saw to a new chat with their own agent, or to a bot (send.ts).
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import './protocol'
import type { ItemOpenAnswer, PackedList } from './protocol'
import {
  DEFAULT_SERVER_SETTINGS,
  botLink,
  collectHost,
  diskAt,
  execRunner,
  executable,
  findOrcaCli,
  homeOf,
  hostsToRead,
  itemLink,
  listServers,
  mostSet,
  openerFor,
  readWork,
  serverSettings,
  type HostCache,
  type HostSpec,
  type ReadPlan,
  type Runner,
  type Server,
  type ServerSettings,
  type UrlOpener
} from './cli'
import { findGh, ghRunner, githubReader } from './github'
import type { MergedCounts } from './merged'
import type { ItemsDone } from './metrics'
import { metricsReader } from './metrics-reader'
import { THIS_ORCA, buildModel, inferLocalMac, isAtWork, listedBot, type Disk, type HostData, type LiveWorkspace, type Model, type Reading, type WorkItem, type WorkLists } from './model'
import { nowOf } from './now'
import { NOW_TEXT, ownFolder, usualText, writeNow } from './now-file'
import { packer } from './pieces'
import { busyBetween, coresNow, startedAt, type Cores, type Counted } from './processors'
import { RULE, ownNumbers, workersOn } from './room'
import { hoursOf, markSettling } from './learn'
import { logKeeper } from './log'
import { SEND_TIMEOUT_MS, sender as analyzeSender, type OpenBotAnswer } from './send'
import { newestPart, statusBarFor, toDetail, toSnapshot, type Snapshot } from './snapshot'
import { readSnapshot, readTimeline, readWorkTime, writeSnapshot, writeTimeline, writeWorkTime, type StoredDays } from './store'
import { TIMELINE_HOURS, newTimeline, record, timelineData, type Timeline } from './timeline'
import { lineOf, type Told } from './told'
import type { WorkerNow } from './waits'
import { LONGEST_STEP, countWork, newWorkTime, workTimes, type WorkTime } from './worktime'

export const FAST_GAP_MS = 10_000
export const SLOW_EVERY_MS = 60_000
export const FULL_EVERY_MS = 10 * 60_000
export const CLOSED_EVERY_MS = 60_000
/** While the panel is closed, the Needs you items (one CLI call per bot) are read this often. */
export const CLOSED_ITEMS_EVERY_MS = 3 * 60_000
/** The panel says it is showing every 30 s; without word from it for this long it is closed. */
export const PANEL_SEEN_TTL_MS = 75_000
/** How often the worker looks whether a pass is due. */
const TICK_MS = 5_000
/** A fast pass stores the list at most this often; the others whenever it changed. */
const STORE_GAP_MS = 60_000
/** Of a list longer than this the panel gets the newest part: ten pieces, which it still reads and draws quickly. */
export const LIST_BYTES_MAX = 8_000_000
export const STATUS_ITEM = 'bot-trace'
/** CLI calls and passes since the worker started, by kind: what the schedule costs. */
export const STATS_KEY = 'stats'

export type Pass = 'full' | 'slow' | 'fast' | 'counts'

/** What each pass reads at most; `planFor` leaves out what is not due yet. */
export const PLANS: Record<Pass, ReadPlan> = {
  full: { inbox: 'all', directory: true, sessions: true, items: true, usage: true, told: true },
  slow: { inbox: 'newest', directory: true, sessions: true, items: true, usage: true, told: true },
  fast: { inbox: 'newest', directory: false, sessions: false, items: false, usage: true, told: false },
  counts: { inbox: 'newest', directory: false, sessions: true, items: true, usage: true, told: true }
}

/**
 * When each pass, the last item read and the last measuring started (null: never), how often it was
 * measured, the last agent event, and whether the panel shows.
 */
export type Schedule = {
  lastFull: number | null
  lastSlow: number | null
  lastCounts: number | null
  lastFast: number | null
  lastItems: number | null
  lastUsage: number | null
  usageReads: number
  lastEventAt: number | null
  panelOpen: boolean
}

export const NEW_SCHEDULE: Schedule = {
  lastFull: null,
  lastSlow: null,
  lastCounts: null,
  lastFast: null,
  lastItems: null,
  lastUsage: null,
  usageReads: 0,
  lastEventAt: null,
  panelOpen: false
}

/** The pass due now, if any. */
export function duePass(s: Schedule, now: number): Pass | null {
  const since = (t: number | null) => (t === null ? Infinity : now - t)
  if (since(s.lastFull) >= FULL_EVERY_MS) return 'full'
  if (!s.panelOpen) return Math.min(since(s.lastSlow), since(s.lastCounts)) >= CLOSED_EVERY_MS ? 'counts' : null
  if (since(s.lastSlow) >= SLOW_EVERY_MS) return 'slow'
  const unread = s.lastEventAt !== null && (s.lastFast === null || s.lastEventAt >= s.lastFast)
  return unread && since(s.lastFast) >= FAST_GAP_MS ? 'fast' : null
}

/** What `pass` reads when it starts at `now`: a counts pass reads the items every 3 minutes only, and any
 * pass measures every 2 minutes only. The first few follow each other faster, as it takes that many
 * readings to say anything. */
export function planFor(s: Schedule, pass: Pass, now: number): ReadPlan {
  const since = (t: number | null) => (t === null ? Infinity : now - t)
  const items = PLANS[pass].items && (pass !== 'counts' || since(s.lastItems) >= CLOSED_ITEMS_EVERY_MS)
  const usage = since(s.lastUsage) >= (s.usageReads < RULE.leastReadings ? CLOSED_EVERY_MS : RULE.readEvery)
  return { ...PLANS[pass], items, usage }
}

/** The schedule once `pass`, started at `startedAt`, is over: every pass reads the newest mail. */
export function afterPass(s: Schedule, pass: Pass, startedAt: number, plan = planFor(s, pass, startedAt)): Schedule {
  const next = { ...s, lastFast: startedAt, lastItems: plan.items ? startedAt : s.lastItems, ...(plan.usage ? { lastUsage: startedAt, usageReads: s.usageReads + 1 } : {}) }
  if (pass === 'full') return { ...next, lastFull: startedAt, lastSlow: startedAt }
  if (pass === 'slow') return { ...next, lastSlow: startedAt }
  if (pass === 'counts') return { ...next, lastCounts: startedAt }
  return next
}

type Options = {
  /** Replaces the CLI; tests answer from fixtures. */
  runner?: Runner | null
  /** Replaces the CLI for the two commands that send. Without it a replaced `runner` sends nothing,
   * so no test can. */
  sender?: Runner
  now?: () => number
  /** Reads exactly these Orcas, without listing the servers or reading the settings. */
  hosts?: readonly HostSpec[]
  /** false stops the timer and the first pass: tests drive passes with `runDuePass`. */
  timer?: boolean
  /** How long the metrics wait before they try a failed command again. */
  retryWaitMs?: number
  /** What this computer runs on, as Node names it. */
  platform?: string
  /** Replaces what hands over Orca's orca://bot/ link; tests record the URL. */
  openUrl?: UrlOpener
  /** Replaces the `gh` command; null: there is none. Without it a replaced `runner` has none, so no test asks GitHub. */
  gh?: () => Runner | null
  /** Replaces the folder of Orca's data. Without it a replaced `runner` writes no file. */
  userData?: string
  /** Replaces the look at this computer's own disk. Without it a replaced `runner` has none. */
  disk?: () => Disk | null
  /** The same for its processors, and for when it was started. */
  cores?: () => Cores | null
  restartedAt?: () => number | null
}

let options: Options = {}
let stop: (() => void) | null = null
let tickActive: (() => Promise<void>) | null = null

/** Set before `activate` runs; tests use it to swap the CLI for fixtures. */
export function configure(next: Options): void {
  options = next
}

/** Runs the pass due now in the active worker, as its timer would; for tests. */
export function runDuePass(): Promise<void> {
  return tickActive ? tickActive() : Promise.resolve()
}

export function deactivate(): void {
  stop?.()
  stop = null
  tickActive = null
}

/** "inbox 200", "run-list", "bot item list", "environment list": how the stats name a CLI call. */
export function callKind(args: readonly string[]): string {
  if (args[0] === 'orchestration' && args[1] === 'inbox') return `inbox ${args[args.indexOf('--limit') + 1] ?? ''}`.trim()
  if (args[0] === 'orchestration') return args[1] ?? 'orchestration'
  if (args[0] === 'plugin') return args.slice(0, 2).join(' ')
  return args
    .slice(0, 3)
    .filter((a) => !a.startsWith('-'))
    .join(' ')
}

export default function activate(orca: OrcaWorkerApi): void {
  const now = options.now ?? Date.now
  const platform = options.platform ?? process.platform
  const { log, numbers } = logKeeper((line) => orca.log(line), now)
  let runner: Runner | null = options.runner ?? null
  let sender: Runner | null = options.sender ?? null
  let bin: string | null = null
  if (!runner && options.runner === undefined) {
    bin = findOrcaCli(process.execPath, process.env)
    if (bin) {
      runner = execRunner(bin, process.env)
      sender ??= execRunner(bin, process.env, SEND_TIMEOUT_MS)
    }
  }
  const openUrl: UrlOpener = options.openUrl ?? openerFor(platform, bin, process.env)
  const disk = options.disk ?? (options.runner === undefined ? () => diskAt(homeOf(process.env, platform) ?? '/') : () => null)
  const cores = options.cores ?? (options.runner === undefined ? coresNow : () => null)
  /** What the processors said at the last reading of this computer. */
  let coresThen: Counted | null = null
  const started = options.restartedAt ?? (options.runner === undefined ? () => startedAt(now()) : () => null)
  /** When this computer was started. The clock and its counter differ by moments: that is no other start. */
  let restartedAt: number | null = null
  const stats = { since: now(), calls: {} as Record<string, number>, passes: {} as Record<string, number> }
  const counting = (run: Runner | null): Runner | null =>
    run &&
    ((args) => {
      const kind = callKind(args)
      stats.calls[kind] = (stats.calls[kind] ?? 0) + 1
      return run(args)
    })
  const counted = counting(runner)
  const cache: HostCache = new Map()
  let model: Model | null = null
  /** What the live workers work on, by bot, and which live workers each list was read for. */
  let work: WorkLists = new Map()
  let workFor = new Map<string, string>()
  /** What the log has last of each kind of trouble, to say each once. */
  const troubles = new Map<string, string>()
  /** What this computer said last of itself: it goes by that as the others do. */
  let toldHere: Told | null = null
  let restored = false
  /** The most workers a server may have, as far as the settings say so. */
  let mostWorkers: ServerSettings['mostWorkers'] = new Map()
  /** How long the bots worked, from the storage at first; undefined until that could be read. */
  let time: WorkTime | undefined
  const storedDays: StoredDays = new Map()
  let timeError = ''
  /** What the workers did, from the storage at first, and what each of them does now; and the lists of work for what ran
   * before: null until they are read, and only once. */
  let timeline: Promise<Timeline> | null = null
  const storedChunks: StoredDays = new Map()
  let timelineError = ''
  let recorded = false
  let workers: WorkerNow[] = []
  let olderWork: WorkLists | 'asked' | null = null
  let snapshot: Snapshot | null = null
  let error: string | null = runner ? null : 'Bot Trace cannot find the orca CLI on this machine.'
  /** The Orcas the last pass read, and whether to list the servers and read the settings again. */
  let hosts: readonly HostSpec[] | null = options.hosts ?? null
  let hostsStale = true
  let servers: Server[] = []
  let serversError: string | null = null
  /** What the panel calls this Orca. */
  let here = THIS_ORCA
  let schedule: Schedule = NEW_SCHEDULE
  let inflight: Promise<void> | null = null
  let inflightPass: Pass | null = null
  let panelVisible = false
  let panelSeenAt = -Infinity
  let lastSignature = ''
  let storedSignature = ''
  let storedAt = -Infinity
  /** What the log has of each Orca: whether it said that it does not answer, and its other errors, until a
   * pass that reads everything has none. */
  const logged = new Map<string, { silent: boolean; errors: Set<string> }>()
  const userData = options.userData ?? (options.runner === undefined ? process.env.ORCA_USER_DATA_PATH : undefined)
  /** Where now.txt goes, once found, and why it could not be written, to log each reason once. */
  let nowFolder: string | null = null
  let nowError = ''

  const panelOpen = () => panelVisible && now() - panelSeenAt < PANEL_SEEN_TTL_MS
  function seen(visible = true): void {
    panelVisible = visible
    panelSeenAt = now()
  }

  async function liveWorkspaces(): Promise<LiveWorkspace[]> {
    try {
      const answer = await orca.host.call('workspace.list', { includeStatus: true })
      return answer.workspaces
        .filter((w) => w.status)
        .map((w) => ({
          name: w.name,
          path: w.path,
          hostId: w.hostId,
          state: w.status?.state ?? 'inactive',
          since: w.status?.lastActivityAt ?? null
        }))
    } catch {
      return []
    }
  }

  /** On every pass, also when nothing changed: its times say how old the picture is. */
  function saveNow(snapshot: Snapshot, done: { items: ItemsDone | null; merged: MergedCounts | null }): void {
    if (!userData) return
    try {
      nowFolder ??= ownFolder(userData, storedAt)
      if (!nowFolder) throw new Error("Orca's folder for this plugin was not found")
      writeNow(nowFolder, nowOf(snapshot, done, workers))
      nowError = ''
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (message !== nowError) log(`could not write now.txt: ${message}`)
      nowError = message
    }
  }

  async function updateStatusBar(): Promise<void> {
    if (!snapshot) return
    const bar = statusBarFor(snapshot, now())
    try {
      await orca.host.call('statusBar.update', { id: STATUS_ITEM, icon: 'bot', ...bar })
    } catch (err) {
      log(`status bar: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  async function readSettings(): Promise<ServerSettings> {
    try {
      return serverSettings(await orca.settings.get())
    } catch (err) {
      log(`could not read the settings: ${err instanceof Error ? err.message : String(err)}`)
      return DEFAULT_SERVER_SETTINGS
    }
  }

  /**
   * The Orcas to read: this one and each saved server the settings leave on. Listed again when
   * `fresh` (full passes, Refresh) or after a setting changed; a failed list keeps the servers
   * known so far.
   */
  async function currentHosts(fresh: boolean, run: Runner): Promise<readonly HostSpec[]> {
    if (options.hosts) return options.hosts
    if (hosts && !fresh && !hostsStale) return hosts
    hostsStale = false
    const settings = await readSettings()
    mostWorkers = settings.mostWorkers
    if (settings.readServers) {
      try {
        servers = await listServers(run)
        serversError = null
      } catch (err) {
        serversError = `could not list the paired servers: ${err instanceof Error ? err.message : String(err)}`
      }
    } else serversError = null
    hosts = hostsToRead(servers, settings, platform)
    // A server turned off or removed is forgotten.
    for (const key of [...cache.keys()]) if (!hosts.some((h) => h.mac === key)) cache.delete(key)
    return hosts
  }

  /** The Orca that each bot lives on, or why it is not asked: one that did not answer in this pass would keep it waiting
   * again. */
  function homeOfBot(from: Model, reading: readonly HostSpec[], data: readonly HostData[], at: number): (bot: string) => HostSpec | string {
    const macs = new Map(from.botHomes.map((b) => [b.name, b.mac]))
    return (bot) => {
      const i = data.findIndex((d) => d.mac === macs.get(bot))
      if (i < 0) return 'the Orca it lives on is not known'
      return data[i].readAt?.sessions === at && !data[i].unreached ? reading[i] : (data[i].errors[0] ?? 'its workers were not read')
    }
  }

  /** For the bots with a live worker only, or maybe one: all of them, or only those whose live workers are
   * others than when their list was read. What fails is logged when it changes; the text says it. */
  async function readWorkLists(run: Runner, from: Model, reading: readonly HostSpec[], data: readonly HostData[], at: number, all: boolean): Promise<void> {
    const home = homeOfBot(from, reading, data, at)
    // The list of a bot whose items name a worker can say that it is that bot's.
    const live = [...from.liveWorkers.map((w) => [w.bot, w.dispatch]), ...from.liveUnknown.flatMap((w) => w.maybe.map((bot) => [bot, w.dispatch]))]
    const wanted = new Map([...new Set(live.map(([bot]) => bot))].map((bot) => [bot, live.filter(([b]) => b === bot).map(([, dispatch]) => dispatch).sort().join(' ')]))
    const read = await readWork(run, [...wanted.keys()].filter((bot) => all || workFor.get(bot) !== wanted.get(bot)), home, work)
    const held = work
    work = new Map([...wanted.keys()].flatMap((bot) => [read.get(bot) ?? held.get(bot)].flatMap((list) => (list ? [[bot, list] as const] : []))))
    workFor = wanted
    // That an Orca was not asked, and why, the log has already.
    logTrouble('could not read what the workers work on', [...work].map(([bot, { error: why }]) => [bot, typeof home(bot) === 'string' ? null : why]))
  }

  /** What failed, by the name of a bot or an Orca, once until it changes. */
  function logTrouble(what: string, of: readonly (readonly [name: string, why: string | null | undefined])[]): void {
    const failed = of.flatMap(([name, why]) => (why ? [`${name}: ${why}`] : [])).join('; ')
    if (failed && failed !== troubles.get(what)) log(`${what}: ${failed}`)
    troubles.set(what, failed)
  }

  /** Each error once. The log keeps few lines, and an Orca that is off fails every command of every pass, each
   * time others and in another order: that is one line when it stops answering, and one when it answers again. */
  function logErrors(data: readonly HostData[], at: number, everything: boolean): void {
    for (const { mac, errors, readAt } of data) {
      const known = logged.get(mac) ?? { silent: false, errors: new Set<string>() }
      logged.set(mac, known)
      // Every pass reads the mail and the workspaces.
      const silent = errors.length > 0 && readAt?.mail !== at && readAt?.chats !== at
      if (silent !== known.silent) log(silent ? `${mac} does not answer: ${errors[0]}` : `${mac} answers again`)
      known.silent = silent
      if (silent) continue
      if (everything && errors.length === 0) known.errors.clear()
      for (const error of errors.filter((e) => !known.errors.has(e))) log(`${mac}: ${error}`)
      for (const error of errors) known.errors.add(error)
    }
  }

  /** The readings of the last hours and the starts of the workers outlive a restart: they are in the stored
   * snapshot. */
  async function restore(reading: readonly HostSpec[]): Promise<void> {
    if (restored) return
    restored = true
    for (const { mac, local, usage, starts } of (await cached())?.hosts ?? []) {
      const key = local ? THIS_ORCA : mac
      if (reading.some((h) => h.mac === key)) cache.set(key, { ...(usage && { usage }), starts: new Map(starts), ...cache.get(key) })
    }
  }

  /** Adds up how long the bots worked since the last time, and keeps it. */
  async function countTime(data: readonly HostData[], from: Model, at: number): Promise<void> {
    try {
      time ??= (await readWorkTime(orca.storage, storedDays)) ?? newWorkTime(at)
      countWork(time, data, from, at)
      await writeWorkTime(orca.storage, time, storedDays)
      timeError = ''
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (message !== timeError) log(`could not ${time ? 'store' : 'read'} the working time: ${message}`)
      timeError = message
    }
  }

  /** The record, from the storage at first. That is tried again when it fails, as to begin anew would lose it. */
  function keptTimeline(): Promise<Timeline> {
    timeline ??= readTimeline(orca.storage, storedChunks)
      .then((t) => t ?? newTimeline(now()))
      .catch((err) => {
        timeline = null
        throw err
      })
    return timeline
  }

  /** Writes down what every worker does now. */
  async function keepTimeline(run: Runner, data: readonly HostData[], from: Model, reading: readonly HostSpec[], at: number): Promise<void> {
    let read = false
    try {
      const t = await keptTimeline()
      read = true
      const older = olderWork === 'asked' ? null : olderWork
      workers = record(t, data, from, work, at, older)
      if (older) olderWork = 'asked'
      // Not in the first pass, which the panel waits for, and nothing waits for this either.
      else if (!t.older && recorded && olderWork === null) void readOlder(run, data, from, reading, at)
      recorded = true
      await writeTimeline(orca.storage, t, storedChunks)
      timelineError = ''
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (message !== timelineError) log(`could not ${read ? 'keep' : 'read'} the timeline: ${message}`)
      timelineError = message
    }
  }

  /** The lists of work of the bots that have no worker now, for when their last ones began. */
  async function readOlder(run: Runner, data: readonly HostData[], from: Model, reading: readonly HostSpec[], at: number): Promise<void> {
    olderWork = 'asked'
    const home = homeOfBot(from, reading, data, at)
    olderWork = await readWork(run, from.botHomes.map((b) => b.name).filter((bot) => !work.has(bot) && typeof home(bot) !== 'string'), home, new Map())
  }

  /** Keeps with this new reading of this computer how busy its processors were since the one before. */
  function readCores(last: Reading): void {
    const said = cores()
    const counted = said && { at: now(), cores: said }
    const busy = busyBetween(coresThen, counted, RULE.tooOld)
    coresThen = counted
    if (busy !== null) last.busy = Math.round(busy * 1000) / 1000
  }

  async function runPass(pass: Pass, plan: ReadPlan, at: number): Promise<void> {
    if (!counted) return
    stats.passes[pass] = (stats.passes[pass] ?? 0) + 1
    const reading = await currentHosts(pass === 'full', counted)
    if (reading.length === 0) {
      error = 'Bot Trace reads no Orca: its settings turn off this Orca and every paired server.'
      return
    }
    await restore(reading)
    const data = await Promise.all(reading.map((h) => collectHost(counted, h, at, cache, plan)))
    if (serversError) data[0].errors.push(serversError)
    const local = data.find((d) => d.local)
    if (local) {
      // Named as a paired server calls it, unless a server already goes by that name.
      const name = inferLocalMac(local, data.filter((d) => !d.local), THIS_ORCA)
      local.mac = data.some((d) => !d.local && d.mac === name) ? THIS_ORCA : name
      here = local.mac
      local.disk = disk()
      const since = started()
      if (since === null || restartedAt === null || Math.abs(since - restartedAt) > 60_000) restartedAt = since
      local.restartedAt = restartedAt
    }
    data.forEach((d, i) => (d.mostWorkers = mostSet(mostWorkers, [d.mac, reading[i].mac, reading[i].environment])))
    logErrors(data, at, plan.directory)
    const answers = data.filter((d) => !d.unreached)
    logTrouble('could not measure how busy an Orca is', answers.map((d) => [d.mac, d.usageError]))
    logTrouble('could not read what Bot Trace on an Orca tells of it', answers.map((d) => [d.mac, d.toldError]))
    logTrouble('could not read since when every worker is open', answers.map((d) => [d.mac, d.startsError]))
    const failed = data.filter((d) => d.messages.length === 0 && d.errors.length > 0)
    if (failed.length === data.length) {
      error = failed.flatMap((d) => d.errors.slice(0, 1).map((e) => `${d.mac}: ${e}`)).join(' · ')
      return
    }
    const spaces = await liveWorkspaces()
    model = buildModel(data, at, spaces, work)
    if (plan.sessions) {
      await readWorkLists(counted, model, reading, data, at, plan.directory)
      // Those lists are Orca's own word on which bot a worker is of: they seldom say anything new.
      const says = (w: { dispatch: string }) => listedBot(work, w.dispatch)
      if (model.liveWorkers.some((w) => (says(w) ?? w.bot) !== w.bot) || model.liveUnknown.some((w) => says(w) !== null)) model = buildModel(data, at, spaces, work)
    }
    // Each new reading also keeps how many workers were open there then and how many of them at work, for what one
    // of them takes: it is the cache's own object. If it is not known what one of them does, neither is that number.
    for (const { mac, local, usage, unreached, restartedAt: since } of data) {
      const last = usage?.readings.at(-1)
      if (!usage || last?.at !== at) continue
      if (local && plan.usage) readCores(last)
      if (unreached) continue
      const there = workersOn(model, mac)
      last.workers = there.length
      if (there.every((w) => w.doing !== null)) last.atWork = there.filter((w) => isAtWork(w.doing)).length
      markSettling(usage, since ?? null, RULE.tooOld)
      usage.hours = hoursOf(usage, RULE.keepFor, at)
      const own = local ? ownNumbers(usage, there, at) : null
      if (own) {
        toldHere = { at, line: lineOf(own) }
        numbers(toldHere.line)
      }
    }
    for (const h of model.hosts) if (h.local) h.told = toldHere
    if (plan.sessions) {
      await countTime(data, model, at)
      await keepTimeline(counted, data, model, reading, at)
    }
    snapshot = toSnapshot(model, at, work, time ? workTimes(time, at) : null)
    error = null
    const signature = JSON.stringify({ ...snapshot, generatedAt: 0 })
    const changed = signature !== lastSignature
    lastSignature = signature
    // Storage only lets the next panel open at once: a failure there must not hide this pass.
    if (signature !== storedSignature && (pass !== 'fast' || at - storedAt >= STORE_GAP_MS)) {
      try {
        await writeSnapshot(orca.storage, snapshot)
        storedSignature = signature
        storedAt = at
        await orca.storage.set(STATS_KEY, { ...stats, at })
      } catch (err) {
        log(`could not store the snapshot: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    saveNow(snapshot, { items: await metrics.done(), merged: await github.counts().catch(() => null) })
    await updateStatusBar()
    orca.panels.post('trace.updated', { generatedAt: at, changed })
  }

  function run(pass: Pass): Promise<void> {
    const at = now()
    inflightPass = pass
    const plan = planFor(schedule, pass, at)
    inflight = runPass(pass, plan, at)
      .catch((err) => {
        error = err instanceof Error ? err.message : String(err)
        log(`${pass} pass failed: ${error}`)
      })
      .finally(() => {
        schedule = afterPass(schedule, pass, at, plan)
        inflight = null
        inflightPass = null
      })
    return inflight
  }

  /** Runs the pass due now, if any and none is running. */
  async function tick(): Promise<void> {
    if (inflight) return inflight
    schedule = { ...schedule, panelOpen: panelOpen() }
    const pass = duePass(schedule, now())
    if (pass) await run(pass)
  }

  /** Refresh (button or command): the servers, newest mail, items, runs, workers and bots now. */
  async function refreshNow(): Promise<void> {
    if (inflight && (inflightPass === 'slow' || inflightPass === 'full')) return inflight
    if (inflight) await inflight
    hostsStale = true
    await run(schedule.lastFull === null ? 'full' : 'slow')
  }

  /** The first answer waits for the first read. */
  async function firstRead(): Promise<void> {
    if (model) return
    if (inflight) await inflight
    if (!model) await run('full')
  }

  /** The snapshot in memory, else the one stored by the last run (null if it is of an older
   * version or cannot be read: the pass that follows makes a new one). */
  async function cached(): Promise<Snapshot | null> {
    if (snapshot) return snapshot
    const stored = await readSnapshot(orca.storage)
    if (stored && !snapshot) snapshot = stored
    return snapshot
  }

  const packed = packer()
  async function answer(): Promise<PackedList> {
    const all = await cached()
    return { snapshot: all && packed.pack(all, (s) => newestPart(s, LIST_BYTES_MAX)), refreshing: inflight !== null, error, nowFile: nowFolder ? join(nowFolder, NOW_TEXT) : usualText(userData, platform) }
  }

  const metrics = metricsReader({
    run: counted,
    now,
    storage: orca.storage,
    retryWaitMs: options.retryWaitMs,
    async hosts(fresh, run) {
      if (fresh) hostsStale = true
      return { hosts: await currentHosts(false, run), error: serversError }
    },
    done: (status) => orca.panels.post('metrics.updated', status),
    log
  })
  orca.panels.handle('metrics.get', () => metrics.get())
  orca.panels.handle('metrics.refresh', () => metrics.refresh())
  orca.panels.handle('metrics.data', async () => {
    const data = await metrics.data()
    return data && packed.pack(data)
  })
  orca.panels.handle('answer.piece', async (input) => packed.piece(input))

  orca.panels.handle('timeline.get', async (input) => {
    seen()
    const hours = TIMELINE_HOURS.find((h) => h === (input as { hours?: unknown } | null)?.hours) ?? TIMELINE_HOURS[1]
    const t = await keptTimeline()
    if (t.servers.size === 0) return null
    // It ends at the last reading, or now if that is too long ago: what came after it was not recorded.
    const last = Math.max(...[...t.servers.values()].map((s) => s.readAt))
    return packed.pack(timelineData(t, hours, now() - last > LONGEST_STEP ? now() : last))
  })

  const github = githubReader({
    gh: options.gh ?? (options.runner === undefined ? foundGh : () => null),
    now,
    storage: orca.storage,
    done: (status) => orca.panels.post('github.updated', status),
    log
  })
  function foundGh(): Runner | null {
    const bin = findGh(process.env, executable)
    if (!bin) return null
    const run = ghRunner(bin, process.env)
    return (args) => {
      stats.calls['gh search'] = (stats.calls['gh search'] ?? 0) + 1
      return run(args)
    }
  }
  orca.panels.handle('github.get', () => github.get())
  orca.panels.handle('github.turn', (input) => github.turn((input as { on?: unknown } | null)?.on === true))

  const analyze = analyzeSender({
    read: counted,
    send: counting(sender),
    async hosts(run) {
      const hosts = await currentHosts(false, run)
      return { hosts: hosts.map((h) => (h.environment === null ? { ...h, mac: here } : h)), error: serversError }
    },
    async focused() {
      try {
        return (await orca.host.call('workspace.readContext', undefined))?.workspaceId ?? null
      } catch {
        return null
      }
    },
    async openBot(id) {
      stats.calls['open orca://bot'] = (stats.calls['open orca://bot'] ?? 0) + 1
      await openUrl(botLink(id))
    },
    log
  })
  orca.panels.handle('analyze.targets', () => analyze.targets())
  orca.panels.handle('analyze.bot', (input) => analyze.homeChat(input))
  orca.panels.handle('analyze.send', (input) => analyze.send(input))
  orca.panels.handle('analyze.open', (input) => analyze.open(input))

  orca.panels.handle('trace.list', async () => {
    seen()
    if (!(await cached())) await firstRead()
    else void tick()
    return answer()
  })

  orca.panels.handle('trace.refresh', async () => {
    seen()
    await refreshNow()
    return answer()
  })

  orca.panels.handle('trace.detail', async ({ id }) => {
    seen()
    await firstRead()
    const detail = model?.details.get(id)
    return detail ? packed.pack(detail, toDetail) : null
  })

  orca.panels.handle('panel.seen', async (input) => {
    const visible = (input as { visible?: unknown } | null)?.visible !== false
    seen(visible)
    if (visible) void tick()
    return { open: panelOpen() }
  })

  /**
   * Open item: it hands Orca's
   * orca://bot/<bot-id>?botItem=<n> link to Orca; Orca's window then shows the item in its
   * bot's Home tab, on whichever Orca the bot lives, and changes no data. Only an item that is
   * open now opens, or was when the metrics were read.
   */
  async function openItem(key: unknown): Promise<ItemOpenAnswer> {
    const k = typeof key === 'string' ? key : ''
    const refuse = (error: string): ItemOpenAnswer => ({ ok: false, key: k, error })
    const known = () => model?.openItems.find((i) => i.key === k)
    let item: Pick<WorkItem, 'bot' | 'botId' | 'mac' | 'number'> | null = known() ?? (await metrics.find(k))
    if (!item) {
      await firstRead()
      item = known() ?? null
    }
    if (!item) return refuse(`${k ? `Item ${k}` : 'That item'} is not open now.`)
    if (!item.botId) return refuse(`Bot Trace does not know the id of ${item.bot} on ${item.mac}.`)
    try {
      stats.calls['open orca://bot'] = (stats.calls['open orca://bot'] ?? 0) + 1
      await openUrl(itemLink(item.botId, item.number))
      log(`opened item ${item.number} of ${item.bot} on ${item.mac} through orca://bot/`)
      return { ok: true, key: k, bot: item.bot, mac: item.mac, number: item.number }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      log(`could not open item ${item.number} of ${item.bot}: ${message}`)
      return refuse(message)
    }
  }

  orca.panels.handle('item.open', async (input) => {
    seen()
    return openItem((input as { key?: unknown } | null)?.key)
  })

  /**
   * Open chat: it hands Orca's orca://bot/<bot-id> link to Orca; Orca's window then shows
   * the bot and its Home chat, on whichever Orca the bot lives, and changes no data. Only a bot
   * that Orca itself named, with the id Orca gave it.
   */
  async function openChat(input: unknown): Promise<OpenBotAnswer> {
    const { server, bot } = (input ?? {}) as { server?: unknown; bot?: unknown }
    if (typeof server !== 'string' || typeof bot !== 'string' || !bot) return { ok: false, error: 'No bot was named.' }
    // A bot of the same name on a second Orca is known by its items alone.
    const known = () => [
      ...(model?.botHomes ?? []).filter((b) => b.name === bot && b.mac === server).map((b) => b.id),
      ...(model?.items ?? []).filter((i) => i.bot === bot && i.mac === server).map((i) => i.botId)
    ]
    if (known().length === 0) await firstRead()
    const ids = known()
    if (ids.length === 0) return { ok: false, error: `Orca lists no bot ${bot} on ${server} now.` }
    const id = ids.find((i) => i !== null)
    if (!id) return { ok: false, error: `Bot Trace does not know the id of ${bot} on ${server}.` }
    try {
      stats.calls['open orca://bot'] = (stats.calls['open orca://bot'] ?? 0) + 1
      await openUrl(botLink(id))
      log(`opened ${bot} on ${server} through orca://bot/`)
      return { ok: true }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      log(`could not open ${bot}: ${message}`)
      return { ok: false, error: message }
    }
  }

  orca.panels.handle('bot.open', async (input) => {
    seen()
    return openChat(input)
  })

  orca.commands.register('refresh', async () => {
    await refreshNow()
    if (!snapshot) return error ?? 'Bot Trace has nothing to show yet.'
    return statusBarFor(snapshot, now()).tooltip
  })

  // A setting changed: the next pass lists the servers again and reads what the settings leave on.
  try {
    orca.settings.onDidChange(() => {
      hostsStale = true
    })
  } catch {
    // No settings to hear: the servers are listed again on each full pass anyway.
  }

  // An agent changed status: its mail and what the chats do are read soon, while the panel is open to
  // show it.
  orca.events.on('agent.status.changed', () => {
    if (!panelOpen()) return
    schedule = { ...schedule, lastEventAt: now() }
    void tick()
  })

  tickActive = tick
  const timer = options.timer === false ? null : setInterval(() => void tick(), TICK_MS)
  stop = () => {
    if (timer) clearInterval(timer)
  }
  if (options.timer !== false) void tick()
}
