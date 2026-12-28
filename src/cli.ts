// Reads Orca's orchestration state through the `orca` CLI. The plugin host API has no mail, bot,
// item or run methods, so the worker runs the CLI itself: on this Orca, and with
// `--environment <id>` on each paired Orca server `orca environment list` names. Every command here
// reads. Open item hands Orca's own orca://bot/<id>?botItem=<n> link to macOS `open` (`macOpener`).
// The two commands that send something are in src/send.ts, for Analyze it.
import { execFile } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import { BOT_ID, ENDED, THIS_ORCA, statusOf, type HostData, type WorkLists } from './model'

/** Runs the CLI with these arguments and resolves with what it printed. */
export type Runner = (args: readonly string[]) => Promise<string>

/**
 * One Orca to read, under the name the panel shows: `environment` null is this Orca, otherwise
 * the id of a saved paired server, passed as `--environment`. `ids` are the ids Orca's workspace
 * list may name that server by (its environment id and runtime id).
 */
export type HostSpec = { mac: string; environment: string | null; ids?: readonly string[] }

/** The only commands Bot Trace runs. Each one reads; `--environment` picks the server. */
export const READ_COMMANDS = {
  /** The saved paired servers, from this Orca's own pairing store. */
  environments: ['environment', 'list', '--json'],
  inbox: ['orchestration', 'inbox', '--json', '--full', '--limit', '3000'],
  runs: ['orchestration', 'run-list', '--json', '--full', '--limit', '100'],
  /** The short list: for the metrics, and for the workers after the newest 100. */
  workers: ['orchestration', 'worker-list', '--json', '--limit', '100'],
  /** The newest workers, with the run each belongs to, which chat it is and what it does now. Followed by
   * `--terminal-state active` or `retained`: those that may have an open session, however long they run. */
  sessions: ['orchestration', 'worker-list', '--full', '--json', '--limit', '100'],
  /** Every workspace with its chats, and what each chat does now. */
  worktrees: ['worktree', 'ps', '--json'],
  bots: ['bot', 'list', '--json'],
  /** The newest messages only, merged into the mail held: what a fast pass reads. */
  newest: ['orchestration', 'inbox', '--json', '--full', '--limit', '200'],
  /** Followed by `--bot <name>`: one bot's open items, with the workers linked to each. */
  items: ['bot', 'item', 'list', '--json', '--limit', '100'],
  /** Followed by `--bot <name>`: the title, start and pull request of each worker of one bot. */
  work: ['bot', 'work', 'list', '--json']
} as const satisfies Record<string, readonly string[]>

export type ReadCommand = keyof typeof READ_COMMANDS

/** The whole inbox a full read takes, and how much mail Bot Trace holds for each Orca. */
export const INBOX_LIMIT = 3000

/** How many pages of a list to read (100 each, newest first). */
const MAX_PAGES = 3
/** `bot item list` and `bot work list` run once per bot: at most this many at a time on one Orca. */
export const BOT_READS_AT_ONCE = 4

function executable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/**
 * Where the CLI is. Orca starts plugin workers with a small environment (PATH, HOME, ...), not a
 * terminal's, so look next to the app that runs this worker first, then in the usual places.
 */
export function findOrcaCli(
  execPath: string,
  env: Record<string, string | undefined>,
  exists: (path: string) => boolean = executable
): string | null {
  const candidates: string[] = []
  const app = /^(.*?\.app)\/Contents\//.exec(execPath)
  if (app) candidates.push(`${app[1]}/Contents/Resources/bin/orca`)
  if (env.ORCA_CLI_COMMAND?.startsWith('/')) candidates.push(env.ORCA_CLI_COMMAND)
  candidates.push('/Applications/Orca.app/Contents/Resources/bin/orca')
  if (env.HOME) candidates.push(`${env.HOME}/Applications/Orca.app/Contents/Resources/bin/orca`)
  for (const dir of (env.PATH ?? '').split(':')) if (dir.startsWith('/')) candidates.push(`${dir}/orca`)
  return candidates.find((path) => exists(path)) ?? null
}

/**
 * Why a command failed, in one line: the error the CLI printed as JSON, or how it ended. Never
 * anything else it printed: a command cut off half way may have printed part of a message's text.
 */
export function failureOf(error: { code?: unknown; killed?: boolean }, stdout: string, stderr: string): string {
  let printed: unknown
  try {
    printed = (JSON.parse(stdout) as Envelope).error?.message
  } catch {
    // Cut off, or no JSON at all.
  }
  if (typeof printed === 'string' && printed) return printed.replace(/\s+/g, ' ').trim()
  if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return 'it printed too much'
  if (error.killed) return 'no answer in time'
  const said = stderr.trim().split('\n').slice(-2).join(' ')
  return said || (typeof error.code === 'number' ? `exit code ${error.code}` : `it did not run (${String(error.code ?? 'unknown')})`)
}

/** A command that did not end well. */
export class CliError extends Error {
  constructor(
    message: string,
    /** The CLI's own name for the error; null when it printed none, so what it did is not known. */
    readonly code: string | null,
    /** False: the CLI never ran, so it did nothing. */
    readonly ran: boolean,
    /** What the CLI adds to the error. It may repeat the command, so it is never shown or logged. */
    readonly data: Readonly<Record<string, unknown>> = {}
  ) {
    super(message)
  }
}

function errorOf(stdout: string): { code: string | null; data: Record<string, unknown> } {
  try {
    const { code, data } = (JSON.parse(stdout) as Envelope).error ?? {}
    return { code: typeof code === 'string' && code ? code : null, data: Obj(data) ? data : {} }
  } catch {
    return { code: null, data: {} }
  }
}

/** Runs the CLI binary with a plain environment, without a shell; 128 MiB and `timeout` at most. */
export function execRunner(bin: string, env: Record<string, string | undefined>, timeout = 60_000): Runner {
  const childEnv: Record<string, string> = {}
  for (const [key, value] of Object.entries(env)) if (value !== undefined) childEnv[key] = value
  // The worker runs as Electron-as-Node; the CLI launcher picks its own runtime.
  delete childEnv.ELECTRON_RUN_AS_NODE
  delete childEnv.NODE_OPTIONS
  return (args) =>
    new Promise((resolve, reject) => {
      execFile(
        bin,
        [...args],
        { env: childEnv, maxBuffer: 128 * 1024 * 1024, timeout, windowsHide: true },
        (error, stdout, stderr) => {
          if (!error) return resolve(String(stdout))
          const [out, err] = [String(stdout ?? ''), String(stderr ?? '')]
          // A program that could not start has a name for the reason (ENOENT, E2BIG), not a number.
          const ran = typeof error.code === 'number' || error.killed === true || error.signal != null || out !== ''
          const { code, data } = errorOf(out)
          reject(new CliError(`orca ${args.slice(0, 2).join(' ')} failed: ${failureOf(error, out, err)}`, code, ran, data))
        }
      )
    })
}

type Envelope = { ok?: boolean; result?: Record<string, unknown>; error?: { code?: string; message?: string; data?: unknown } }

export function parse(text: string, label: string): Record<string, unknown> {
  let envelope: Envelope
  try {
    envelope = JSON.parse(text) as Envelope
  } catch {
    throw new Error(`${label}: the CLI did not print JSON`)
  }
  if (envelope.ok === false || !envelope.result)
    throw new Error(`${label}: ${envelope.error?.message ?? envelope.error?.code ?? 'no result'}`)
  return envelope.result
}

function list(result: Record<string, unknown>, key: string): Record<string, unknown>[] {
  const value = result[key]
  return Array.isArray(value) ? (value as Record<string, unknown>[]) : []
}

async function read(
  run: Runner,
  command: ReadCommand,
  where: readonly string[]
): Promise<Record<string, unknown>> {
  return parse(await run([...READ_COMMANDS[command], ...where]), command)
}

/** `after`: the command for the pages after the first one, if it is another. */
async function readPages(run: Runner, command: 'runs' | 'sessions' | 'items', key: string, where: readonly string[], label: string = command, after: ReadCommand = command) {
  const rows: Record<string, unknown>[] = []
  let cursor: string | null = null
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = parse(await run(cursor ? [...READ_COMMANDS[after], ...where, '--cursor', cursor] : [...READ_COMMANDS[command], ...where]), label)
    rows.push(...list(result, key))
    // The full list of workers has it in `page`, the other lists beside their rows.
    cursor = textAt(result, 'nextCursor') ?? textAt(result, 'page', 'nextCursor')
    if (!cursor) break
  }
  return rows
}

/** What each Orca answered last, part by part: a pass reads only some parts and takes the rest
 * from here. `messages` is the mail Bot Trace holds for that Orca: the whole inbox from the last
 * full read, with newer messages merged in since. */
export type HostCache = Map<
  string,
  {
    messages?: HostData['messages']
    worktrees?: HostData['worktrees']
    runs?: HostData['runs']
    workers?: HostData['workers']
    sessions?: HostData['workers']
    bots?: HostData['bots']
    items?: HostData['items']
    /** When each part was last read without an error. */
    readAt?: Partial<Record<Part, number>>
    /** The parts whose last try failed. */
    failed?: ReadonlySet<Part>
  }
>
type Part = 'messages' | 'worktrees' | 'runs' | 'workers' | 'sessions' | 'bots' | 'items'

/** What tells which workers are live on an Orca. While the last try of one failed, that is not known. */
const LIVE_PARTS: readonly Part[] = ['worktrees', 'workers', 'sessions']

/** What one pass reads: the whole inbox or only its newest messages, the directory (runs, workers,
 * bots), the open items. Every pass reads the worktrees, for the chats that work right now. A part
 * never read yet is read anyway, and a directory that could not be read as soon as the Orca answers. */
export type ReadPlan = { inbox: 'all' | 'newest'; directory: boolean; items: boolean }

const Obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const timeOf = (m: Record<string, unknown>): number => Date.parse(String(m.created_at ?? '')) || 0
const seqOf = (m: Record<string, unknown>): number => Number(m.sequence) || 0

/**
 * The mail held for an Orca with newly read messages merged in: one copy per message id (the one
 * read last, which carries any later change such as an answered approval), newest first as the
 * inbox prints it (by time, then sequence), at most `limit` messages.
 */
export function mergeMessages(
  held: readonly Record<string, unknown>[],
  fresh: readonly Record<string, unknown>[],
  limit = INBOX_LIMIT
): Record<string, unknown>[] {
  const byId = new Map<string, Record<string, unknown>>()
  for (const m of [...held, ...fresh]) if (Obj(m) && typeof m.id === 'string' && m.id) byId.set(m.id, m)
  return [...byId.values()].sort((a, b) => timeOf(b) - timeOf(a) || seqOf(b) - seqOf(a)).slice(0, limit)
}

/** The bots whose items to read on an Orca: this Orca's list also shows its paired servers' bots,
 * marked with `server`, and their items are read on their own server. */
export function botsToRead(bots: HostData['bots'], local: boolean): string[] {
  const names: string[] = []
  for (const bot of bots) {
    const name = typeof bot.name === 'string' ? bot.name : null
    if (!name || names.includes(name)) continue
    if (local && bot.server && typeof bot.server === 'object') continue
    names.push(name)
  }
  return names
}

async function eachLimited<T, R>(list: readonly T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(list.length)
  let next = 0
  const lane = async () => {
    while (next < list.length) {
      const i = next++
      out[i] = await work(list[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, lane))
  return out
}

/** Text of a row; null when it has none there. */
const textAt = (row: unknown, ...path: string[]): string | null => {
  let value: unknown = row
  for (const key of path) value = Obj(value) ? value[key] : null
  return typeof value === 'string' && value ? value : null
}

/** The id of the chat a worker is, as the worktrees list it: Orca started that chat for the worker, or
 * the work went to a chat that was there. Null for one in a plain terminal. */
function sessionOf(worker: unknown): string | null {
  const started = /^structured:(.+)$/.exec(textAt(worker, 'resource', 'endpointIncarnation') ?? '')
  return (started ?? /^orca_session_id:(.+)$/.exec(textAt(worker, 'agentTerminalHandle') ?? ''))?.[1] ?? null
}

/**
 * A worker of the full list as Bot Trace keeps it, in the shape of the short list, with `run`, the run
 * it belongs to; `session`, the chat it is; and `activity`, what it does now (`command`: it waits for a
 * command it started). An Orca also lists the workers its runs have on a paired server: such a row knows
 * nothing of the session, `host` is what this Orca calls that server, and `server` its id.
 */
function workerRow(w: Record<string, unknown>): Record<string, unknown> {
  const waits = Obj(w.projection) && Obj(w.projection.stage) && Obj(w.projection.stage.backgroundWait)
  return {
    dispatchId: textAt(w, 'dispatchId'),
    state: textAt(w, 'workerState'),
    liveness: textAt(w, 'projection', 'liveness', 'verdict'),
    terminal: textAt(w, 'agentTerminalHandle'),
    workspace: textAt(w, 'projection', 'workspace', 'id'),
    host: textAt(w, 'projection', 'host', 'id') ?? textAt(w, 'server', 'name'),
    server: textAt(w, 'server', 'environmentId') ?? textAt(w, 'server', 'name'),
    run: textAt(w, 'runId'),
    session: sessionOf(w),
    activity: waits ? 'command' : textAt(w, 'projection', 'stage', 'activity')
  }
}

/**
 * The newest workers. What the full list has of a worker on a paired server is all on its first page, and
 * what it has of an open session `readSessions` reads; so the older ones come from the short list, which
 * is an eighth of the size and goes on from the same cursor.
 */
const readWorkers = async (run: Runner, where: readonly string[]) =>
  (await readPages(run, 'sessions', 'workers', where, 'worker-list', 'workers')).map((w) => ('workerState' in w ? workerRow(w) : w))

/** The workers that may have an open session. */
async function readSessions(run: Runner, where: readonly string[]) {
  const lists = await Promise.all(['active', 'retained'].map((state) => readPages(run, 'sessions', 'workers', [...where, '--terminal-state', state], 'worker-list')))
  return lists.flat().map(workerRow)
}

/** The worker list has only the newest 300: a worker that runs for days drops out of it, so the ones
 * with an open session are added. Of those in both, the row that says more is kept. */
function withSessions(workers: HostData['workers'], sessions: HostData['workers']): HostData['workers'] {
  const listed = new Set(workers.map((w) => w.dispatchId))
  const open = new Map(sessions.map((s) => [s.dispatchId, s]))
  return [...workers.map((w) => open.get(w.dispatchId) ?? w), ...[...open.values()].filter((s) => !listed.has(s.dispatchId) && s.liveness === 'live' && !ENDED.test(String(s.state)))]
}

/**
 * What the live workers work on, from `bot work list` of each of these bots, on the Orca it lives on;
 * `home` gives that Orca, or why it is not asked. A list that is not read keeps its last rows and
 * says why.
 */
export async function readWork(run: Runner, bots: Iterable<string>, home: (bot: string) => HostSpec | string, held: WorkLists): Promise<WorkLists> {
  const byHome = new Map<HostSpec | string, string[]>()
  for (const bot of new Set(bots)) {
    const host = home(bot)
    byHome.set(host, [...(byHome.get(host) ?? []), bot])
  }
  const next: WorkLists = new Map()
  await Promise.all(
    [...byHome].map(([host, bots]) =>
      eachLimited(bots, BOT_READS_AT_ONCE, async (bot) => {
        try {
          if (typeof host === 'string') throw new Error(host)
          const where = host.environment ? ['--environment', host.environment] : []
          next.set(bot, { rows: list(parse(await run([...READ_COMMANDS.work, '--bot', bot, ...where]), 'bot work list'), 'items'), error: null })
        } catch (error) {
          next.set(bot, { rows: held.get(bot)?.rows ?? [], error: error instanceof Error ? error.message : 'bot work list failed' })
        }
      })
    )
  )
  return next
}

/** An open item without what only the card of one in Needs you shows: a bot can have many of them. */
function slimItem(item: Record<string, unknown>): Record<string, unknown> {
  const { number, title, status, owner, lastActivityAt, updatedAt, createdAt } = item
  return { number, title, status, owner, lastActivityAt, updatedAt, createdAt, links: list(item, 'links').filter((l) => Obj(l) && l.kind === 'dispatch').map(({ kind, ref, latest, state, host, hostEnvironmentId, startedAt }) => ({ kind, ref, latest, state, host, hostEnvironmentId, startedAt })) }
}

/** Every bot's open items, each tagged with the bot it was read for. */
async function readItems(run: Runner, bots: readonly string[], where: readonly string[], errors: string[]) {
  const lists = await eachLimited(bots, BOT_READS_AT_ONCE, async (bot) => {
    try {
      const items = await readPages(run, 'items', 'items', ['--bot', bot, ...where], `bot item list (${bot})`)
      return items.map((item) => ({ ...(statusOf(item) === 'needs_you' ? item : slimItem(item)), bot }))
    } catch (error) {
      errors.push(error instanceof Error ? error.message : `bot item list (${bot}) failed`)
      return []
    }
  })
  return lists.flat()
}

/**
 * Reads one Orca, as much as `plan` asks; every other part comes from `cache`. The inbox is read
 * whole (3000 messages) or only its newest 200, which are merged into the mail held. A failed
 * command adds an error and leaves its part as it was (empty if never read), so one unreachable
 * server never hides the others. `unreached`: which of its workers are live is not known now.
 */
export async function collectHost(run: Runner, host: HostSpec, now: number, cache: HostCache, plan: ReadPlan): Promise<HostData> {
  const where = host.environment ? ['--environment', host.environment] : []
  const errors: string[] = []
  const held = cache.get(host.mac) ?? {}
  const readAt = { ...held.readAt }
  const failed = new Set(held.failed)
  const next = { ...held, readAt, failed }
  /** Runs `work`; on success stores its answer in the cache under `part`. */
  const attempt = async <K extends Part>(part: K, label: string, work: () => Promise<NonNullable<(typeof held)[K]>>) => {
    try {
      const value = await work()
      next[part] = value
      readAt[part] = now
      failed.delete(part)
      return value
    } catch (error) {
      failed.add(part)
      errors.push(error instanceof Error ? error.message : `${label} failed`)
      return held[part] ?? []
    }
  }
  const whole = plan.inbox === 'all' || !held.messages
  const worktreesRead = attempt('worktrees', 'worktree ps', async () => list(await read(run, 'worktrees', where), 'worktrees'))
  const missed = (['runs', 'workers', 'sessions', 'bots'] as const).some((part) => held.failed?.has(part))
  const directory: Promise<boolean> =
    plan.directory || !held.runs || !held.workers || !held.sessions || !held.bots ? Promise.resolve(true) : missed ? worktreesRead.then(() => !failed.has('worktrees')) : Promise.resolve(false)
  /** A part of the directory, read when it is due. */
  const inDirectory = async <K extends 'runs' | 'workers' | 'sessions' | 'bots'>(part: K, label: string, work: () => Promise<HostData['workers']>) => ((await directory) ? attempt(part, label, work) : (held[part] ?? []))
  const botsRead = inDirectory('bots', 'bot list', async () => list(await read(run, 'bots', where), 'bots'))
  const itemErrors: string[] = []
  const [messages, worktrees, runs, workers, sessions, bots, items] = await Promise.all([
    whole
      ? attempt('messages', 'inbox', async () => list(await read(run, 'inbox', where), 'messages'))
      : attempt('messages', 'inbox', async () => mergeMessages(held.messages ?? [], list(await read(run, 'newest', where), 'messages'))),
    worktreesRead,
    inDirectory('runs', 'run-list', () => readPages(run, 'runs', 'runs', where)),
    inDirectory('workers', 'worker-list', () => readWorkers(run, where)),
    inDirectory('sessions', 'worker-list', () => readSessions(run, where)),
    botsRead,
    plan.items || !held.items
      ? botsRead.then(async (rows) => {
          const fresh = await readItems(run, botsToRead(rows, host.environment === null), where, itemErrors)
          // Keep the last good answer when a read failed or there was no bot list to read for.
          if (itemErrors.length === 0 && rows.length > 0) next.items = fresh
          // An Orca without bots has no items: that is an answer too, once its bot list was read.
          if (itemErrors.length === 0 && next.bots) readAt.items = now
          return itemErrors.length === 0 && rows.length > 0 ? fresh : (held.items ?? fresh)
        })
      : held.items
  ])
  errors.push(...itemErrors)
  cache.set(host.mac, next)
  const oldest = (...parts: Part[]) => {
    const times = parts.map((p) => readAt[p] ?? null)
    return times.includes(null) ? null : Math.min(...(times as number[]))
  }
  const times = { mail: oldest('messages'), items: oldest('items'), workers: oldest('worktrees', 'runs', 'workers', 'sessions', 'bots'), chats: oldest('worktrees') }
  const unreached = LIVE_PARTS.some((part) => failed.has(part))
  return { mac: host.mac, local: host.environment === null, ids: [...(host.ids ?? [])], fetchedAt: now, readAt: times, unreached, messages, runs, workers: withSessions(workers, sessions), worktrees, bots, items, errors }
}

// ---------------------------------------------------------------------------------------------
// Which Orcas to read

/** A saved paired Orca server, as `orca environment list` prints it. */
export type Server = { id: string; name: string; runtimeId: string | null }

/** An id Bot Trace passes after `--environment`: it starts with a letter or digit, so the CLI
 * never reads it as a flag. */
export const ENVIRONMENT_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/

/** The saved paired servers, each once. */
export async function listServers(run: Runner): Promise<Server[]> {
  const servers: Server[] = []
  for (const row of list(await read(run, 'environments', []), 'environments')) {
    const id = typeof row.id === 'string' ? row.id : ''
    if (!ENVIRONMENT_ID.test(id) || servers.some((s) => s.id === id)) continue
    const name = typeof row.name === 'string' && row.name.trim() ? row.name.trim() : id
    const runtimeId = typeof row.runtimeId === 'string' && row.runtimeId ? row.runtimeId : null
    servers.push({ id, name, runtimeId })
  }
  return servers
}

/** The plugin's settings that pick what to read (`contributes.settings` in orca-plugin.json). */
export type ServerSettings = { readThisOrca: boolean; readServers: boolean; skipServers: string[] }

export const DEFAULT_SERVER_SETTINGS: ServerSettings = { readThisOrca: true, readServers: true, skipServers: [] }

/** The settings as Orca hands them over; anything missing or of another type reads as its default. */
export function serverSettings(raw: unknown): ServerSettings {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const skip = typeof r.skipServers === 'string' ? r.skipServers.split(/[\n,]/).map((s) => s.trim()).filter(Boolean) : []
  return { readThisOrca: r.readThisOrca !== false, readServers: r.readServers !== false, skipServers: skip }
}

/**
 * The Orcas to read: this one, then each saved server the settings leave on (skipped by name or
 * id, in any case). Each goes by its own name; a name two servers share gets the start of its id.
 */
export function hostsToRead(servers: readonly Server[], settings: ServerSettings): HostSpec[] {
  const hosts: HostSpec[] = settings.readThisOrca ? [{ mac: THIS_ORCA, environment: null }] : []
  if (!settings.readServers) return hosts
  const skip = new Set(settings.skipServers.map((s) => s.toLowerCase()))
  const kept = servers.filter((s) => !skip.has(s.name.toLowerCase()) && !skip.has(s.id.toLowerCase()))
  for (const s of kept) {
    const shared = s.name === THIS_ORCA || kept.filter((o) => o.name === s.name).length > 1
    const ids = s.runtimeId ? [s.id, s.runtimeId] : [s.id]
    hosts.push({ mac: shared ? `${s.name} (${s.id.slice(0, 8)})` : s.name, environment: s.id, ids })
  }
  return hosts
}

// ---------------------------------------------------------------------------------------------
// Open item: a link, not a read

/** Orca's link to an item, as its notifications use: the window that opens it shows the item in
 * its bot's Home tab, whichever Orca the bot is on. `botId` must match BOT_ID. */
export function itemLink(botId: string, number: number): string {
  if (!BOT_ID.test(botId)) throw new Error(`Bot Trace does not open a link for bot id "${botId}".`)
  if (!Number.isSafeInteger(number) || number <= 0 || number >= 1e10) throw new Error(`Bot Trace does not open item "${number}".`)
  return `orca://bot/${botId}?botItem=${number}`
}

/** Orca's link to a bot: the window that opens it shows the bot's chat. Orca looks for the bot the
 * same way as for an item: on this computer and on every paired server. */
export function botLink(botId: string): string {
  if (!BOT_ID.test(botId)) throw new Error(`Bot Trace does not open a link for bot id "${botId}".`)
  return `orca://bot/${botId}`
}

/** Hands a URL to macOS, which passes an orca:// link to Orca. No shell. */
export type UrlOpener = (url: string) => Promise<void>

export const macOpener: UrlOpener = (url) =>
  new Promise((resolve, reject) => {
    if (process.platform !== 'darwin') {
      reject(new Error('Opening Orca from here needs macOS.'))
      return
    }
    execFile('/usr/bin/open', [url], { timeout: 15_000 }, (error, _stdout, stderr) => {
      if (error) reject(new Error(`open failed: ${String(stderr || error.message).trim()}`))
      else resolve()
    })
  })
