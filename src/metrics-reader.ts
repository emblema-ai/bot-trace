// The worker's part of the Metrics tab: reads the history when the tab asks for it, keeps the rows
// in storage for the panel, and says when it is done. It has no timer: without the tab open and
// without Refresh nothing here runs.
//
// Each read lists everything again, but opens the history only of the items that changed since the
// read before. What it holds of them is their status changes, in memory: after a restart of the
// worker the first read opens them all once more.
import type { HostSpec, Runner } from './cli'
import { readHistory, serversMissing, type HeldItems } from './history'
import { isClosed, metricsData, type ServerRead } from './metrics'
import type { MetricsStatus } from './protocol'
import { readMetrics, writeMetrics, type StorageLike } from './store'

/** While the tab shows, the history is read again when the numbers are this old. */
export const METRICS_OLD_MS = 10 * 60_000
/** The longest period the tab shows and the one before it. */
export const METRICS_BACK_MS = 2 * 7 * 24 * 3600_000
/** CLI processes at a time: fewer than the report command uses, so the other tabs' reads, which
 * run beside this one, stay as fast as they were. */
export const METRICS_READS_AT_ONCE = 4

export type MetricsReader = {
  /** Where the numbers stand. Starts a read when there are none or they are old. */
  get(): Promise<MetricsStatus>
  /** Starts a read now, unless one is running. */
  refresh(): Promise<MetricsStatus>
  /** An open item among the numbers, by its key `<server>:<number>`, with its bot's id. */
  find(key: string): Promise<{ bot: string; mac: string; number: number; botId: string | null } | null>
}

export function metricsReader(on: {
  /** Null: there is no CLI. */
  run: Runner | null
  now(): number
  storage: StorageLike
  retryWaitMs?: number
  /** The Orcas to read, and why the list of paired servers may be old or missing. */
  hosts(fresh: boolean, run: Runner): Promise<{ hosts: readonly HostSpec[]; error: string | null }>
  done(status: MetricsStatus): void
  log(line: string): void
}): MetricsReader {
  const held: HeldItems = new Map()
  /** When the stored numbers were read; undefined until storage was looked at. */
  let readAt: number | null | undefined
  let triedAt = -Infinity
  let reading = false
  let error: string | null = on.run ? null : 'Bot Trace cannot find the orca CLI on this machine.'

  const status = (): MetricsStatus => ({ readAt: readAt ?? null, reading, error })

  async function read(run: Runner, fresh: boolean): Promise<void> {
    const { hosts, error: listError } = await on.hosts(fresh, run)
    if (hosts.length === 0) throw new Error('Bot Trace reads no Orca: its settings turn off this Orca and every paired server.')
    const now = on.now()
    const since = now - METRICS_BACK_MS
    const history = await readHistory(run, { since, now, hosts, held, atOnce: METRICS_READS_AT_ONCE, retryWaitMs: on.retryWaitMs })
    if (listError) history.missing.push(serversMissing(listError))
    const data = metricsData(history, { now, since })
    // Nothing at all came back: the numbers from before say more than an empty page.
    const why = (s: ServerRead) => `${s.server}: ${data.missing.find((m) => m.server === s.server)?.error ?? 'not read'}`
    if (data.servers.every((s) => s.read === 'nothing')) throw new Error(data.servers.map(why).join(' · '))
    await writeMetrics(on.storage, data)
    readAt = now
  }

  async function start(fresh: boolean): Promise<void> {
    const { run } = on
    if (!run || reading) return
    reading = true
    triedAt = on.now()
    try {
      await read(run, fresh)
      error = null
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
      on.log(`could not read the metrics: ${error}`)
    }
    reading = false
    on.done(status())
  }

  async function known(): Promise<void> {
    if (readAt !== undefined) return
    const stored = await readMetrics(on.storage)
    readAt ??= stored?.readAt ?? null
  }

  return {
    async get() {
      await known()
      // A failed read waits as long as a good one before the next try, so it cannot go round and round.
      if (on.now() - Math.max(readAt ?? -Infinity, triedAt) >= METRICS_OLD_MS) void start(false)
      return status()
    },
    async refresh() {
      await known()
      void start(true)
      return status()
    },
    async find(key) {
      const data = await readMetrics(on.storage)
      const item = data?.items.find((i) => !isClosed(i) && `${i.server}:${i.number}` === key)
      if (!data || !item) return null
      return { bot: item.bot, mac: item.server, number: item.number, botId: data.bots.find((b) => b.name === item.bot && b.server === item.server)?.id ?? null }
    }
  }
}
