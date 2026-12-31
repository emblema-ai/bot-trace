// Reads Orca's orchestration state through the `orca` CLI. The plugin host API has no mail, bot,
// item or run methods, so the worker runs the CLI itself: on this Orca, and with
// `--environment <id>` on each paired Orca server `orca environment list` names. Every command here
// reads. Open item hands Orca's own orca://bot/<id>?botItem=<n> link to Orca (`openerFor`).
// The two commands that send something are in src/send.ts, for Analyze it.
//
// What differs by system takes it as `platform`, as Node names it, so that the tests of any system go
// the Windows way too.
import { execFile, spawn } from 'node:child_process'
import { accessSync, constants, statfsSync } from 'node:fs'
import { win32 } from 'node:path'
import { BOT_ID, ENDED, HOUR, THIS_ORCA, statusOf, type Disk, type HostData, type Start, type Usage, type WorkLists } from './model'
import { isWindowsPath } from './parts'
import { RULE, readingsOf } from './room'
import { lastTold, type Told } from './told'

/** Runs the CLI with these arguments and resolves with what it printed. */
export type Runner = (args: readonly string[]) => Promise<string>

/**
 * One Orca to read, under the name the panel shows: `environment` null is this Orca, otherwise
 * the id of a saved paired server, passed as `--environment`. `ids` are the ids Orca's workspace
 * list may name that server by (its environment id and runtime id). `platform`: what it runs on, as Node
 * names it.
 */
export type HostSpec = { mac: string; environment: string | null; ids?: readonly string[]; platform?: string | null; installation?: string | null }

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
  work: ['bot', 'work', 'list', '--json'],
  /** Followed by `--dispatch <id>`: one worker, with its start and the worker it is a follow-up of, which no
   * list has. */
  worker: ['orchestration', 'worker-show', '--json', '--full'],
  /** The load and the memory of the computer. It also lists its processes for Orca, which takes it about
   * 50 ms of one core: not a thing for every pass. */
  usage: ['diagnostics', 'memory', '--json'],
  /** The last 200 lines of Bot Trace's own log on a paired server, for what it tells of its device (told.ts). */
  log: ['plugin', 'logs', 'emblema-ai.bot-trace', '--json']
} as const satisfies Record<string, readonly string[]>

export type ReadCommand = keyof typeof READ_COMMANDS

/** The whole inbox a full read takes, and how much mail Bot Trace holds for each Orca. */
export const INBOX_LIMIT = 3000

/** How many pages of a list to read (100 each, newest first). */
const MAX_PAGES = 3
/** `bot item list` and `bot work list` run once per bot: at most this many at a time on one Orca. */
export const BOT_READS_AT_ONCE = 4
/** `orca orchestration worker-show` runs once per worker, as many at a time on one Orca, and at most so many
 * times back over the follow-ups of one session. */
const STARTS_AT_ONCE = 4
const MOST_FOLLOW_UPS = 200
/** A worker that could not be shown is asked for again after this long. What is found is kept for as long as
 * the session is open, and this long after it started, as a session that was closed can go on. */
const SHOW_AGAIN = 10 * 60_000
const KEEP_START = 24 * HOUR

export function executable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

type Env = Record<string, string | undefined>

/** The folders of the PATH. Windows parts them with `;`, may put one in quotes, and starts them with a drive. */
export function pathFolders(env: Env, platform: string): string[] {
  const path = env.PATH ?? ''
  if (platform !== 'win32') return path.split(':').filter((dir) => dir.startsWith('/'))
  return path.split(';').map((dir) => dir.replaceAll('"', '').trim()).filter(isWindowsPath)
}

/** The user's own folder. Windows has it under another name. */
export const homeOf = (env: Env, platform: string): string | undefined => (platform === 'win32' ? env.USERPROFILE : env.HOME)

/**
 * Where the CLI is. Orca starts plugin workers with a small environment (PATH, HOME, ...), not a
 * terminal's, so look next to the app that runs this worker first, then in the usual places.
 */
export function findOrcaCli(execPath: string, env: Env, exists: (path: string) => boolean = executable, platform: string = process.platform): string | null {
  if (platform === 'win32') return windowsClis(execPath, env).find((path) => exists(path)) ?? null
  const candidates: string[] = []
  const app = /^(.*?\.app)\/Contents\//.exec(execPath)
  if (app) candidates.push(`${app[1]}/Contents/Resources/bin/orca`)
  if (env.ORCA_CLI_COMMAND?.startsWith('/')) candidates.push(env.ORCA_CLI_COMMAND)
  candidates.push('/Applications/Orca.app/Contents/Resources/bin/orca')
  if (env.HOME) candidates.push(`${env.HOME}/Applications/Orca.app/Contents/Resources/bin/orca`)
  for (const dir of pathFolders(env, platform)) candidates.push(`${dir}/orca`)
  return candidates.find((path) => exists(path)) ?? null
}

/**
 * The same on Windows: the worker runs in Orca.exe itself or in a program under its `resources`, and the
 * person who installs Orca picks the folder. The app's own Orca.exe has the name of the CLI too, so in a
 * folder of the PATH the CLI under `resources` comes first.
 */
function windowsClis(execPath: string, env: Env): string[] {
  const inApp = (app: string) => win32.join(app, 'resources', 'bin', 'orca.exe')
  const above = /^(.+)\\resources\\/i.exec(execPath)?.[1]
  const named = env.ORCA_CLI_COMMAND ?? ''
  return [
    inApp(win32.dirname(execPath)),
    ...(above ? [inApp(above)] : []),
    // The orca.cmd beside it would need a shell.
    ...(isWindowsPath(named) && /\.exe$/i.test(named) ? [named] : []),
    ...(env.LOCALAPPDATA ? [inApp(win32.join(env.LOCALAPPDATA, 'Programs', 'Orca'))] : []),
    ...pathFolders(env, 'win32').flatMap((dir) => [inApp(dir), win32.join(dir, 'orca.exe')])
  ]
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
  if (error.code === 'ENAMETOOLONG') return 'Windows takes no more than about 32,000 characters at once. A shorter prompt gets through'
  const said = stderr.trim().split(/\r?\n/).slice(-2).join(' ')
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

/** The environment for a program of Orca. The worker runs as Electron-as-Node; the CLI launcher picks its own
 * runtime, and Orca itself is no Node. */
function plainEnv(env: Env): Record<string, string> {
  const plain: Record<string, string> = {}
  for (const [key, value] of Object.entries(env)) if (value !== undefined) plain[key] = value
  delete plain.ELECTRON_RUN_AS_NODE
  delete plain.NODE_OPTIONS
  return plain
}

/** Runs the CLI binary with a plain environment, without a shell; 128 MiB and `timeout` at most. */
export function execRunner(bin: string, env: Env, timeout = 60_000, exec: typeof execFile = execFile): Runner {
  const childEnv = plainEnv(env)
  return (args) =>
    new Promise((resolve, reject) => {
      const failed = (error: Parameters<typeof failureOf>[0] & { signal?: string | null }, out: string, err: string) => {
        // A program that could not start has a name for the reason (ENOENT, E2BIG), not a number.
        const ran = typeof error.code === 'number' || error.killed === true || error.signal != null || out !== ''
        const { code, data } = errorOf(out)
        reject(new CliError(`orca ${args.slice(0, 2).join(' ')} failed: ${failureOf(error, out, err)}`, code, ran, data))
      }
      try {
        exec(bin, [...args], { env: childEnv, maxBuffer: 128 * 1024 * 1024, timeout, windowsHide: true }, (error, stdout, stderr) =>
          error ? failed(error, String(stdout ?? ''), String(stderr ?? '')) : resolve(String(stdout))
        )
      } catch (error) {
        // Node throws a few reasons at once, such as a command line that is too long.
        failed(error as { code?: unknown }, '', '')
      }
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
    installation?: string | null
    runs?: HostData['runs']
    workers?: HostData['workers']
    sessions?: HostData['workers']
    bots?: HostData['bots']
    items?: HostData['items']
    usage?: Usage
    usageError?: string | null
    /** What its Bot Trace told last, at the time by its own clock, and by how much that is behind this one. */
    told?: Told | null
    toldError?: string | null
    clockBehind?: number
    firstSeen?: ReadonlyMap<string, number>
    starts?: ReadonlyMap<string, Start>
    /** The workers whose start could not be read, by dispatch, and when that was tried. */
    noStart?: ReadonlyMap<string, { at: number; error: string }>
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
 * bots), of it only the workers with an open session (`sessions`), the open items, how busy the computer
 * is (`usage`) and what its own Bot Trace says of that (`told`). Every pass reads the worktrees, for the chats that work right now. A part never read yet
 * is read anyway, but for the usage, and a directory that could not be read as soon as the Orca answers. */
export type ReadPlan = { inbox: 'all' | 'newest'; directory: boolean; sessions: boolean; items: boolean; usage: boolean; told: boolean }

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
 * nothing of the session, `host` is what this Orca calls that server, and `server` its id. `openedFor`: the
 * worker that its open session was opened for. That is another one while it goes on in the session of a
 * worker before it, and itself also when the session had ended and was opened again for it.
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
    openedFor: textAt(w, 'resource', 'originDispatchId'),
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
 * with an open session are added. Of those in both, the row that says more is kept. `isNew`: it began
 * after the list was read, so it goes before the others, as the list has the newest first. */
function withSessions(workers: HostData['workers'], sessions: HostData['workers'], isNew: (dispatch: string) => boolean): HostData['workers'] {
  const listed = new Set(workers.map((w) => w.dispatchId))
  const open = new Map(sessions.map((s) => [s.dispatchId, s]))
  const others = [...open.values()].filter((s) => !listed.has(s.dispatchId) && s.liveness === 'live' && !ENDED.test(String(s.state)))
  const later = others.filter((s) => isNew(String(s.dispatchId)))
  return [...later, ...workers.map((w) => open.get(w.dispatchId) ?? w), ...others.filter((s) => !later.includes(s))]
}

/**
 * What two reads of the open sessions say together, the first one at `before`: `ended`, the workers that
 * have none any more, and when each of the others was seen first. That is not known of those that were
 * there from the first read, or when the reads are too far apart to say that a worker is new.
 */
function compareSessions(held: HostData['workers'] | undefined, before: number, firstSeen: ReadonlyMap<string, number> | undefined, fresh: HostData['workers'], now: number) {
  const ids = (rows: HostData['workers']) => new Set(rows.map((s) => String(s.dispatchId)))
  const [was, is] = [ids(held ?? []), ids(fresh)]
  const tells = held !== undefined && now - before <= RULE.newFor
  const seen = new Map<string, number>()
  for (const id of is) {
    const at = firstSeen?.get(id) ?? (tells && !was.has(id) ? now : null)
    if (at !== null) seen.set(id, at)
  }
  return { ended: new Set([...was].filter((id) => !is.has(id))), firstSeen: seen }
}

/** Orca writes these times in UTC, without saying so. */
const utcAt = (row: unknown, key: string): number | null => Date.parse(`${(textAt(row, key) ?? '').replace(' ', 'T').replace(/Z$/, '')}Z`) || null

/**
 * The start of each of these workers, and of the ones it goes on from, back to the first of its session.
 * What is held is not asked for again, so after the first time this takes one command for a new worker,
 * and none for the others.
 */
async function readStarts(run: Runner, open: readonly string[], where: readonly string[], now: number, held: Pick<NonNullable<ReturnType<HostCache['get']>>, 'starts' | 'noStart'>) {
  const starts = new Map(held.starts)
  const noStart = new Map([...(held.noStart ?? [])].filter(([, { at }]) => now - at < SHOW_AGAIN))
  const needed = new Set<string>()
  await eachLimited(open, STARTS_AT_ONCE, async (first) => {
    for (let next: string | null = first, steps = 0; next !== null && steps <= MOST_FOLLOW_UPS && !noStart.has(next); steps++) {
      const id: string = next
      needed.add(id)
      try {
        if (!DISPATCH_ID.test(id)) throw new Error('worker-show: not the id of a worker')
        const start: Start = starts.get(id) ?? startOf(parse(await run([...READ_COMMANDS.worker, '--dispatch', id, ...where]), 'worker-show'))
        starts.set(id, start)
        next = start.after
      } catch (error) {
        noStart.set(id, { at: now, error: error instanceof Error ? error.message : 'worker-show failed' })
      }
    }
  })
  return { starts: new Map([...starts].filter(([id, { at }]) => needed.has(id) || (at !== null && now - at < KEEP_START))), noStart }
}
/** An id that the CLI never reads as a flag. */
const DISPATCH_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
function startOf({ dispatch }: Record<string, unknown>): Start {
  if (!Obj(dispatch)) throw new Error('worker-show: no worker in the answer')
  return { at: utcAt(dispatch, 'dispatchedAt') ?? utcAt(dispatch, 'createdAt'), after: textAt(dispatch, 'followUpOf') }
}

/** How busy the computer is, from `diagnostics memory`, after what is held of it. Few digits, as hours of
 * it are stored. Windows has no load: Node says 0 there, which would look free. */
export function measured(result: Record<string, unknown>, held: Usage | null, at: number, platform: string | null = null): Usage {
  const host = Obj(result.host) ? result.host : {}
  const [load, cores, available, total] = [host.loadAverage1m, host.cpuCoreCount, host.availableMemory, host.totalMemory].map((v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null))
  if (load === null || !cores || available === null || !total) throw new Error('diagnostics memory: no load or memory in the answer')
  const reading = { at, load: platform === 'win32' ? null : Math.round(load * 100) / 100, free: Math.round((available / total) * 1000) / 1000, workers: null }
  return { cores, total, readings: [...readingsOf(held, RULE.keepFor, at), reading], hours: held?.hours ?? [] }
}

/** The disk that has this path, as `df` counts it. Null where it cannot be read. */
export function diskAt(path: string): Disk | null {
  try {
    const { bsize, blocks, bavail } = statfsSync(path)
    return blocks > 0 ? { free: bavail * bsize, total: blocks * bsize } : null
  } catch {
    return null
  }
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

/** Of a pull request, what the Timeline shows: its number, whether it is merged, and whether its checks run. */
const slimPr = (pr: unknown) => (Obj(pr) ? { number: pr.number, state: pr.state, checks: pr.checks } : undefined)

/** An open item without what only the card of one in Needs you shows: a bot can have many of them. */
function slimItem(item: Record<string, unknown>): Record<string, unknown> {
  const { number, title, status, owner, lastActivityAt, updatedAt, createdAt } = item
  return { number, title, status, owner, lastActivityAt, updatedAt, createdAt, links: list(item, 'links').filter((l) => Obj(l) && l.kind === 'dispatch').map(({ kind, ref, latest, state, host, hostEnvironmentId, startedAt, settledAt, title, pr }) => ({ kind, ref, latest, state, host, hostEnvironmentId, startedAt, settledAt, title, pr: slimPr(pr) })) }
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
  const worktreesRead = attempt('worktrees', 'worktree ps', async () => {
    const said = await read(run, 'worktrees', where)
    next.installation = textAt(said, 'installationId') ?? next.installation
    return list(said, 'worktrees')
  })
  const missed = (['runs', 'workers', 'sessions', 'bots'] as const).some((part) => held.failed?.has(part))
  const directory: Promise<boolean> =
    plan.directory || !held.runs || !held.workers || !held.sessions || !held.bots ? Promise.resolve(true) : missed ? worktreesRead.then(() => !failed.has('worktrees')) : Promise.resolve(false)
  /** A part of the directory, read when it is due. */
  const inDirectory = async <K extends 'runs' | 'workers' | 'sessions' | 'bots'>(part: K, label: string, work: () => Promise<HostData['workers']>) => ((part === 'sessions' && plan.sessions) || (await directory) ? attempt(part, label, work) : (held[part] ?? []))
  /** An error here is none of the read: everything else is as good without it. */
  const measure = async () => {
    try {
      const said = await read(run, 'usage', where)
      // Its own time comes with it.
      next.clockBehind = typeof said.collectedAt === 'number' ? now - said.collectedAt : 0
      next.usage = measured(said, held.usage ?? null, now, host.platform)
      next.usageError = null
    } catch (error) {
      next.usageError = error instanceof Error ? error.message : 'diagnostics memory failed'
    }
  }
  /** Neither here. What it told before stays, and gets old. */
  const listen = async () => {
    try {
      next.told = lastTold(list(await read(run, 'log', where), 'lines'))
      next.toldError = null
    } catch (error) {
      next.toldError = error instanceof Error ? error.message : 'plugin logs failed'
    }
  }
  const sessionsRead = inDirectory('sessions', 'worker-list', () => readSessions(run, where))
  /** As with `measure`, an error here is none of the read. */
  const followBack = async (rows: HostData['workers']) => {
    if (next.sessions === held.sessions) return
    Object.assign(next, await readStarts(run, rows.filter((w) => w.liveness === 'live' && !ENDED.test(String(w.state))).map((w) => String(w.dispatchId)), where, now, held))
  }
  const botsRead = inDirectory('bots', 'bot list', async () => list(await read(run, 'bots', where), 'bots'))
  const itemErrors: string[] = []
  const [messages, worktrees, runs, , sessions, bots, items] = await Promise.all([
    whole
      ? attempt('messages', 'inbox', async () => list(await read(run, 'inbox', where), 'messages'))
      : attempt('messages', 'inbox', async () => mergeMessages(held.messages ?? [], list(await read(run, 'newest', where), 'messages'))),
    worktreesRead,
    inDirectory('runs', 'run-list', () => readPages(run, 'runs', 'runs', where)),
    inDirectory('workers', 'worker-list', () => readWorkers(run, where)),
    sessionsRead,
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
      : held.items,
    plan.usage ? measure() : undefined,
    plan.told && host.environment !== null ? listen() : undefined,
    sessionsRead.then(followBack)
  ])
  errors.push(...itemErrors)
  if (next.sessions && next.sessions !== held.sessions) {
    const { ended, firstSeen } = compareSessions(held.sessions, held.readAt?.sessions ?? 0, held.firstSeen, next.sessions, now)
    next.firstSeen = firstSeen
    // The longer list is read less often, and may still call them open.
    if (next.workers === held.workers) next.workers = held.workers?.map((w) => (ended.has(String(w.dispatchId)) ? { ...w, liveness: 'exited' } : w))
  }
  const isNew = (dispatch: string) => (next.firstSeen?.get(dispatch) ?? 0) > (readAt.workers ?? 0)
  cache.set(host.mac, next)
  const oldest = (...parts: Part[]) => {
    const times = parts.map((p) => readAt[p] ?? null)
    return times.includes(null) ? null : Math.min(...(times as number[]))
  }
  const times = { mail: oldest('messages'), items: oldest('items'), workers: oldest('worktrees', 'runs', 'workers', 'sessions', 'bots'), sessions: oldest('sessions'), chats: oldest('worktrees') }
  const told = next.told ? { ...next.told, at: Math.min(now, next.told.at + (next.clockBehind ?? 0)) } : null
  const unreached = LIVE_PARTS.some((part) => failed.has(part))
  return { mac: host.mac, local: host.environment === null, ids: [...(host.ids ?? [])], installation: next.installation ?? host.installation ?? null, fetchedAt: now, readAt: times, unreached, messages, runs, workers: withSessions(next.workers ?? [], sessions, isNew), worktrees, bots, items, errors, usage: next.usage, usageError: next.usageError, told, toldError: next.toldError, firstSeen: next.firstSeen, starts: next.starts, startsError: [...(next.noStart ?? [])][0]?.[1].error ?? null, clockBehind: next.clockBehind }
}

// ---------------------------------------------------------------------------------------------
// Which Orcas to read

/** A saved paired Orca server, as `orca environment list` prints it. */
export type Server = { id: string; name: string; runtimeId: string | null; platform?: string | null; installation?: string | null }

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
    servers.push({ id, name, runtimeId, platform: textAt(row, 'hostPlatform'), installation: textAt(row, 'installationId') })
  }
  return servers
}

/** The plugin's settings (`contributes.settings` in orca-plugin.json): what to read, and the most workers a
 * server may have, by its name or id in small letters. */
export type ServerSettings = { readThisOrca: boolean; readServers: boolean; skipServers: string[]; mostWorkers: ReadonlyMap<string, number> }

export const DEFAULT_SERVER_SETTINGS: ServerSettings = { readThisOrca: true, readServers: true, skipServers: [], mostWorkers: new Map() }

/** The settings as Orca hands them over; anything missing or of another type reads as its default. */
export function serverSettings(raw: unknown): ServerSettings {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const lines = (value: unknown) => (typeof value === 'string' ? value.split(/[\n,]/).map((s) => s.trim()).filter(Boolean) : [])
  // "Build server: 6". A line of another kind counts for nothing: the tab names each limit that is set.
  const most = lines(r.mostWorkers).flatMap((line) => {
    const [, name, n] = /^(.+?)\s*[:=]\s*(\d{1,3})$/.exec(line) ?? []
    return name ? [[name.toLowerCase(), Number(n)] as const] : []
  })
  return { readThisOrca: r.readThisOrca !== false, readServers: r.readServers !== false, skipServers: lines(r.skipServers), mostWorkers: new Map(most) }
}

/** The limit set for a server that goes by any of these names; null when none is set. */
export function mostSet(most: ServerSettings['mostWorkers'], names: readonly (string | null)[]): number | null {
  for (const name of names) {
    const n = name === null ? undefined : most.get(name.toLowerCase())
    if (n !== undefined) return n
  }
  return null
}

/**
 * The Orcas to read: this one, then each saved server the settings leave on (skipped by name or
 * id, in any case). Each goes by its own name; a name two servers share gets the start of its id.
 */
export function hostsToRead(servers: readonly Server[], settings: ServerSettings, platform: string = process.platform): HostSpec[] {
  const hosts: HostSpec[] = settings.readThisOrca ? [{ mac: THIS_ORCA, environment: null, platform }] : []
  if (!settings.readServers) return hosts
  const skip = new Set(settings.skipServers.map((s) => s.toLowerCase()))
  const kept = servers.filter((s) => !skip.has(s.name.toLowerCase()) && !skip.has(s.id.toLowerCase()))
  for (const s of kept) {
    const shared = s.name === THIS_ORCA || kept.filter((o) => o.name === s.name).length > 1
    const ids = s.runtimeId ? [s.id, s.runtimeId] : [s.id]
    hosts.push({ mac: shared ? `${s.name} (${s.id.slice(0, 8)})` : s.name, environment: s.id, ids, platform: s.platform, installation: s.installation })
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

/** Hands an orca:// link to Orca. No shell. */
export type UrlOpener = (url: string) => Promise<void>

/** macOS passes the link on to Orca. */
const macOpener: UrlOpener = (url) =>
  new Promise((resolve, reject) => {
    execFile('/usr/bin/open', [url], { timeout: 15_000 }, (error, _stdout, stderr) => {
      if (error) reject(new Error(`open failed: ${String(stderr || error.message).trim()}`))
      else resolve()
    })
  })

/** Starts a program and gives its exit code, or null when it still runs after `wait`. */
export type Launch = (file: string, args: readonly string[], env: Record<string, string>) => Promise<number | null>

/** It is never stopped, and goes on when the worker ends (`detached`): it may be Orca itself. */
export const launch = (file: string, args: readonly string[], env: Record<string, string>, wait = 10_000): Promise<number | null> =>
  new Promise((resolve, reject) => {
    const child = spawn(file, [...args], { env, stdio: 'ignore', detached: true })
    const timer = setTimeout(() => resolve(null), wait)
    child.on('error', (error) => (clearTimeout(timer), reject(error)))
    child.on('exit', (code) => (clearTimeout(timer), resolve(code ?? 1)))
    child.unref()
  })

/** What a second Orca ends with once it has given its link to the Orca that runs. */
const HANDED_OVER = 3

/**
 * Windows opens such a link by starting Orca.exe with it, as Orca registers it there. That is done here
 * without asking Windows, which has no program for it but a shell: Orca.exe is three folders above its CLI.
 */
const windowsOpener = (cli: string | null, env: Env, start: Launch): UrlOpener => async (url) => {
  if (!cli) throw new Error('Bot Trace cannot find Orca on this computer.')
  const app = win32.join(cli, '..', '..', '..', 'Orca.exe')
  const code = await start(app, [url], plainEnv(env)).catch((error: { code?: unknown }) => {
    throw new Error(`Bot Trace could not start Orca.exe for the link (${String(error.code ?? 'unknown')}).`)
  })
  if (code !== null && code !== 0 && code !== HANDED_OVER) throw new Error(`Orca did not take the link (exit code ${code}).`)
}

/** How a link gets to Orca on this system; `cli`: where Orca's CLI is. */
export function openerFor(platform: string, cli: string | null, env: Env, start: Launch = launch): UrlOpener {
  if (platform === 'darwin') return macOpener
  if (platform === 'win32') return windowsOpener(cli, env, start)
  return () => Promise.reject(new Error('Opening Orca from here needs macOS or Windows.'))
}
