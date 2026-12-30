// Reads what the metrics need from one Orca or several, through the `orca` CLI: the whole inbox,
// the directory that says which bot is behind a chat or worker, every item, and the history of the
// items that changed in the periods compared. Only reads. The panel's Metrics tab and the report
// command (tools/report.ts) both read through here.
//
// A read that fails is never an empty answer: it goes into `missing`, with the server and the
// item, and both say so beside the numbers it touches.
import { DEFAULT_SERVER_SETTINGS, READ_COMMANDS, botsToRead, hostsToRead, listServers, parse, type HostSpec, type Runner, type Server } from './cli'
import { THIS_ORCA, inferLocalMac, type HostData } from './model'
import { byName } from './parts'

/** The commands the metrics run besides READ_COMMANDS in cli.ts. */
export const HISTORY_COMMANDS = {
  /** Without a limit the CLI prints 20 messages; this asks for far more than an inbox holds. */
  inbox: ['orchestration', 'inbox', '--json', '--full', '--limit', '100000'],
  /** Followed by `--bot <name>`: every item of one bot, closed ones too. */
  items: ['bot', 'item', 'list', '--all', '--json', '--limit', '100'],
  /** Followed by an item's number: its first 50 events, and with `--after <event>` the next 50. */
  item: ['bot', 'item', 'show', '--json']
} as const satisfies Record<string, readonly string[]>

export const WHOLE_INBOX_LIMIT = 100_000
/** CLI processes at a time, over all servers together. */
export const READS_AT_ONCE = 8
/** Pages of one list or one item's history. Far above what an Orca has today; reaching it is
 * reported as a read that did not finish. */
const MAX_PAGES = 400
/** A command that failed this fast is worth one more try; a slow one is a server out of reach. */
const RETRY_WITHIN_MS = 5000

type Row = Record<string, unknown>

/** A change of an item's status; `by` is `owner`, `bot` or `orca`. */
export type StatusChange = { at: number; from: string | null; to: string; by: string; cause: string | null }

export type ItemHistory = {
  number: number
  bot: string
  title: string
  status: string
  createdAt: number
  updatedAt: number
  closedAt: number | null
  /** Oldest first. `not-read`: unchanged since the periods compared began. `failed`: see `missing`. */
  changes: StatusChange[] | 'not-read' | 'failed'
}

/** What of a server could not be read. `servers`: the list of paired servers itself. */
const PARTS = ['servers', 'inbox', 'worktrees', 'runs', 'workers', 'bots', 'items', 'item'] as const
export type Part = (typeof PARTS)[number]
export type Missing = { server: string; part: Part; bot: string | null; item: number | null; error: string }

export type ServerHistory = {
  data: HostData
  items: ItemHistory[]
  /** The inbox answered with as many messages as asked for, so older mail may be cut off. */
  inboxAtLimit: boolean
  missing: Missing[]
}

export type History = { servers: ServerHistory[]; skipped: string[]; missing: Missing[] }

/** Item histories read before, by server and item number: an item that has not changed since is
 * not opened again. */
export type HeldItems = Map<string, Map<number, ItemHistory>>

/** What went wrong, in one line. `execRunner` keeps what a command printed out of its errors. */
const whyFailed = (error: unknown): string => (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').trim().slice(0, 240)

/** `run` with at most `atOnce` commands at a time, and one more try for a command that failed fast. */
export function pooled(run: Runner, atOnce: number, retryWaitMs: number): Runner {
  let free = atOnce
  const queue: (() => void)[] = []
  const once = async (args: readonly string[]) => {
    if (free > 0) free--
    else await new Promise<void>((go) => queue.push(go))
    try {
      return await run(args)
    } finally {
      const next = queue.shift()
      if (next) next()
      else free++
    }
  }
  return async (args) => {
    const start = Date.now()
    try {
      return await once(args)
    } catch (error) {
      if (Date.now() - start > RETRY_WITHIN_MS) throw error
      await new Promise((go) => setTimeout(go, retryWaitMs))
      return once(args)
    }
  }
}

function rowsOf(result: Row, key: string, label: string): Row[] {
  const value = result[key]
  if (!Array.isArray(value)) throw new Error(`${label}: the answer has no "${key}"`)
  return value as Row[]
}

/** Every page of a list, or an error: never a part of it as if it were all. */
async function pages(run: Runner, args: readonly string[], key: string, label: string, flag = '--cursor'): Promise<{ rows: Row[]; first: Row }> {
  const rows: Row[] = []
  let first: Row | null = null
  let cursor: string | null = null
  for (let page = 0; page < MAX_PAGES; page++) {
    const result: Row = parse(await run(cursor === null ? args : [...args, flag, cursor]), label)
    first ??= result
    rows.push(...rowsOf(result, key, label))
    const next: string | null = typeof result.nextCursor === 'string' && result.nextCursor ? result.nextCursor : null
    if (!next) return { rows, first }
    if (next === cursor) throw new Error(`${label}: page ${page + 1} points at itself`)
    cursor = next
  }
  throw new Error(`${label}: more than ${MAX_PAGES} pages`)
}

const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null)
const object = (value: unknown): Row => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {})

function itemOf(row: Row, bot: string): ItemHistory {
  const number = num(row.number)
  const status = text(row.status)
  const createdAt = num(row.createdAt)
  const updatedAt = num(row.updatedAt)
  if (number === null || status === null || createdAt === null || updatedAt === null) throw new Error('an item without a number, status or time')
  return { number, bot: text(object(row.owner).name) ?? bot, title: text(row.title) ?? '', status, createdAt, updatedAt, closedAt: num(row.closedAt), changes: 'not-read' }
}

/** The status changes among an item's events; its texts are left behind here. */
export function statusChanges(events: readonly Row[]): StatusChange[] {
  const out: StatusChange[] = []
  for (const event of events) {
    if (event.kind !== 'status' && event.kind !== 'made') continue
    const data = object(event.data)
    const at = num(event.at)
    const to = text(event.kind === 'made' ? data.status : data.to)
    if (at === null || to === null) throw new Error('a status event without a time or a status')
    out.push({ at, from: event.kind === 'made' ? null : text(data.from), to, by: text(object(event.actor).kind) ?? 'unknown', cause: text(data.cause) })
  }
  return out.sort((a, b) => a.at - b.at)
}

async function readServer(run: Runner, host: HostSpec, since: number, now: number, heldItems: HeldItems): Promise<ServerHistory> {
  const where = host.environment ? ['--environment', host.environment] : []
  const missing: Missing[] = []
  /** The rows, or null with a note in `missing`. */
  const attempt = async <T>(part: Part, work: () => Promise<T>, of: { bot?: string; item?: number } = {}): Promise<T | null> => {
    try {
      return await work()
    } catch (error) {
      missing.push({ server: host.mac, part, bot: of.bot ?? null, item: of.item ?? null, error: whyFailed(error) })
      return null
    }
  }
  const one = (part: Part, args: readonly string[], key: string) => attempt(part, async () => rowsOf(parse(await run([...args, ...where]), part), key, part))
  const paged = (part: Part, args: readonly string[], key: string) =>
    attempt(part, async () => {
      const { rows, first } = await pages(run, [...args, ...where], key, part)
      // In a terminal bound to a Run the CLI lists only that Run's: a part, not all.
      if (object(first.scope).source === 'bound') throw new Error(`${part}: the CLI listed only the Run this terminal is bound to`)
      return rows
    })

  const readItems = async (bots: Row[] | null): Promise<ItemHistory[]> => {
    if (!bots) return []
    const byNumber = new Map<number, ItemHistory>()
    await Promise.all(
      botsToRead(bots, host.environment === null).map((bot) =>
        attempt(
          'items',
          async () => {
            const { rows } = await pages(run, [...HISTORY_COMMANDS.items, '--bot', bot, ...where], 'items', `items of ${bot}`)
            for (const item of rows.map((row) => itemOf(row, bot))) byNumber.set(item.number, item)
          },
          { bot }
        )
      )
    )
    const items = [...byNumber.values()].sort((a, b) => a.number - b.number)
    // An item untouched since then has no wait in the periods compared, unless one is still open.
    const touched = items.filter((item) => item.updatedAt >= since || item.status === 'needs_you')
    const held = heldItems.get(host.environment ?? '') ?? new Map<number, ItemHistory>()
    heldItems.set(host.environment ?? '', held)
    await Promise.all(
      touched.map(async (item) => {
        const before = held.get(item.number)
        if (before && before.updatedAt === item.updatedAt && before.status === item.status) {
          item.changes = before.changes
          return
        }
        const read = await attempt(
          'item',
          async () => {
            const { rows, first } = await pages(run, [...HISTORY_COMMANDS.item, String(item.number), ...where], 'events', `item ${item.number}`, '--after')
            // The history is read after the list: take the item as it was then.
            return { ...itemOf(object(first.item), item.bot), changes: statusChanges(rows) }
          },
          { bot: item.bot, item: item.number }
        )
        Object.assign(item, read ?? { changes: 'failed' })
        if (read) held.set(item.number, item)
      })
    )
    return items
  }

  const botRows = one('bots', READ_COMMANDS.bots, 'bots')
  const [messages, worktrees, runs, workers, bots, items] = await Promise.all([
    one('inbox', HISTORY_COMMANDS.inbox, 'messages'),
    one('worktrees', READ_COMMANDS.worktrees, 'worktrees'),
    paged('runs', READ_COMMANDS.runs, 'runs'),
    paged('workers', READ_COMMANDS.workers, 'workers'),
    botRows,
    botRows.then(readItems)
  ])
  const data: HostData = {
    mac: host.mac,
    local: host.environment === null,
    ids: [...(host.ids ?? [])],
    fetchedAt: now,
    messages: messages ?? [],
    runs: runs ?? [],
    workers: workers ?? [],
    worktrees: worktrees ?? [],
    bots: bots ?? [],
    items: [],
    errors: []
  }
  missing.sort((a, b) => PARTS.indexOf(a.part) - PARTS.indexOf(b.part) || (a.item ?? 0) - (b.item ?? 0) || byName(a.bot ?? '', b.bot ?? ''))
  return { data, items, inboxAtLimit: (messages?.length ?? 0) >= WHOLE_INBOX_LIMIT, missing }
}

export type HistoryOptions = {
  /** Item histories are read for the items changed at or after this, and for the ones in Needs you. */
  since: number
  now: number
  /** The Orcas to read. Without it: this Orca and its paired servers, except the ones in `skip`. */
  hosts?: readonly HostSpec[]
  /** Servers to leave out, by name or id. */
  skip?: readonly string[]
  held?: HeldItems
  atOnce?: number
  retryWaitMs?: number
}

export async function readHistory(cli: Runner, options: HistoryOptions): Promise<History> {
  const run = pooled(cli, options.atOnce ?? READS_AT_ONCE, options.retryWaitMs ?? 1000)
  const { hosts, skipped, missing } = options.hosts ? { hosts: options.hosts, skipped: [], missing: [] } : await listHosts(run, options.skip ?? [])
  const held: HeldItems = options.held ?? new Map()
  const servers = await Promise.all(hosts.map((host) => readServer(run, host, options.since, options.now, held)))
  nameThisOrca(servers)
  return { servers, skipped, missing }
}

/** `error` as the reason the list of paired servers is missing. */
export const serversMissing = (error: unknown): Missing => ({ server: 'paired servers', part: 'servers', bot: null, item: null, error: whyFailed(error) })

async function listHosts(run: Runner, skipNames: readonly string[]): Promise<{ hosts: HostSpec[]; skipped: string[]; missing: Missing[] }> {
  const missing: Missing[] = []
  let paired: Server[] = []
  try {
    paired = await listServers(run)
  } catch (error) {
    missing.push(serversMissing(error))
  }
  const skip = skipNames.map((name) => name.toLowerCase())
  const every = hostsToRead(paired, DEFAULT_SERVER_SETTINGS)
  const names = (host: HostSpec) => [host.mac.toLowerCase(), ...(host.environment ? [host.environment.toLowerCase()] : [])]
  const isSkipped = (host: HostSpec) => names(host).some((name) => skip.includes(name))
  const unknown = skip.find((name) => !every.some((host) => names(host).includes(name)))
  if (unknown !== undefined) throw new Error(`No server is called "${unknown}". There are: ${every.map((host) => host.mac).join(', ')}.`)
  return { hosts: every.filter((host) => !isSkipped(host)), skipped: every.filter(isSkipped).map((host) => host.mac), missing }
}

/** This Orca goes by the name its servers' mail gives it, as in the panel. */
function nameThisOrca(servers: ServerHistory[]): void {
  const local = servers.find((s) => s.data.local)
  if (!local) return
  const others = servers.filter((s) => s !== local).map((s) => s.data)
  const name = inferLocalMac(local.data, others, THIS_ORCA)
  if (others.some((o) => o.mac === name)) return
  local.data.mac = name
  for (const m of local.missing) m.server = name
}
