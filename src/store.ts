// The snapshot and the metrics in the plugin's storage, so the panel and a restarted worker have
// something to show at once. Orca refuses any one storage value over 256 KiB, and either is bigger
// than that on a few busy Orcas, so its JSON text is cut into parts under separate keys, with a small
// head that names them. Pure apart from the storage it is handed: the worker writes, the panel
// and the worker read, and the tests check every value against the cap.
import { normalizeMetrics, type MetricsData } from './metrics'
import { cut, jsonBytes } from './pieces'
import { SNAPSHOT_VERSION, newestPart, normalizeSnapshot, type Snapshot } from './snapshot'
import { packTimeline, unpackTimeline, type StoredTimeline, type Timeline } from './timeline'
import { packTime, unpackTime, type StoredTime, type WorkTime } from './worktime'

/** Orca's limits for one storage value and for all of a plugin's together: their JSON, in UTF-8 bytes. */
export const STORAGE_VALUE_MAX = 262_144
export const STORAGE_MAX = 5_242_880
/** Parts are kept well under the limit. */
export const PART_BYTES_MAX = 200_000
/** The head; the parts follow as `snapshot.v3.0`, `snapshot.v3.1`, ... */
export const HEAD_KEY = `snapshot.v${SNAPSHOT_VERSION}`
/** Raise it when the rows change shape, so that a stored result of another shape is not read. */
const METRICS_VERSION = 1
export const METRICS_KEY = `metrics.v${METRICS_VERSION}`
/** Far more than either may take; a head that names more is not read. */
const MAX_PARTS = 64

export type StoredHead = { version: number; generatedAt: number; parts: number; chars: number }
export type StoredPart = { at: number; index: number; text: string }
export type StorageLike = {
  get(key: string): Promise<unknown>
  set(key: string, value: never): Promise<void>
  delete?(key: string): Promise<void>
  keys?(): Promise<string[]>
}

export const partKey = (index: number, head = HEAD_KEY): string => `${head}.${index}`

/** One thing kept in parts: its head's key, when it was made, and the check of what is read back. */
type Slot<T> = {
  head: string
  version: number
  /** Keys that begin with this are the slot's own, older versions' too: removed when it is written. */
  prefix: string
  /** The most parts it may take: both together, with the rest that is stored, stay under STORAGE_MAX. */
  most: number
  at(value: T): number
  normalize(value: unknown): T | null
}
const SNAPSHOT: Slot<Snapshot> = { head: HEAD_KEY, version: SNAPSHOT_VERSION, prefix: 'snapshot', most: 9, at: (s) => s.generatedAt, normalize: normalizeSnapshot }
const METRICS: Slot<MetricsData> = { head: METRICS_KEY, version: METRICS_VERSION, prefix: 'metrics', most: 13, at: (m) => m.readAt, normalize: normalizeMetrics }
/** Of a longer snapshot only the newest part is stored: the worker sends the panel the rest a moment later. */
const SNAPSHOT_BYTES_MAX = 8.5 * PART_BYTES_MAX

/** What Orca measures: the value's JSON in UTF-8 bytes. */
export const storedBytes = jsonBytes

/**
 * A value as storage values: its parts first, then the head, in the order they are to be
 * written, so a reader never finds a head whose parts are not there yet. Each part takes as much
 * of the value's JSON text as fits in `maxBytes` once stored.
 */
function pack<T>(slot: Slot<T>, value: T, maxBytes: number): [string, StoredHead | StoredPart][] {
  const json = JSON.stringify(value)
  const at = slot.at(value)
  // Room for the part's own fields around its text.
  const room = maxBytes - storedBytes({ at, index: MAX_PARTS, text: '' })
  const parts = cut(json, room).map((text, index): StoredPart => ({ at, index, text }))
  const head: StoredHead = { version: slot.version, generatedAt: at, parts: parts.length, chars: json.length }
  return [...parts.map((p): [string, StoredPart] => [partKey(p.index, slot.head), p]), [slot.head, head]]
}

export const packSnapshot = (snapshot: Snapshot, maxBytes = PART_BYTES_MAX) => pack(SNAPSHOT, snapshot, maxBytes)

/** A value back from its stored values; null when the head or any part is missing, from
 * another version, or from another write than the head's. */
function unpack<T>(slot: Slot<T>, head: unknown, parts: readonly unknown[]): T | null {
  if (!validHead(head, slot.version) || parts.length !== head.parts) return null
  let json = ''
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i] as Partial<StoredPart> | null
    if (!p || typeof p !== 'object' || p.at !== head.generatedAt || p.index !== i || typeof p.text !== 'string') return null
    json += p.text
  }
  try {
    return slot.normalize(JSON.parse(json))
  } catch {
    return null
  }
}

export const unpackSnapshot = (head: unknown, parts: readonly unknown[]) => unpack(SNAPSHOT, head, parts)

function validHead(head: unknown, version: number): head is StoredHead {
  if (!head || typeof head !== 'object' || Array.isArray(head)) return false
  const h = head as Partial<StoredHead>
  return (
    h.version === version &&
    typeof h.generatedAt === 'number' &&
    Number.isInteger(h.parts) &&
    (h.parts as number) >= 1 &&
    (h.parts as number) <= MAX_PARTS
  )
}

async function read<T>(slot: Slot<T>, storage: StorageLike): Promise<T | null> {
  try {
    const head = await storage.get(slot.head)
    if (!validHead(head, slot.version)) return null
    const parts = await Promise.all(Array.from({ length: head.parts }, (_, i) => storage.get(partKey(i, slot.head))))
    return unpack(slot, head, parts)
  } catch {
    return null
  }
}

/**
 * Writes a value's parts, then its head, then removes the parts of a longer earlier value and
 * the keys older versions wrote (a `snapshot` value too big or of the old shape). Answers the
 * number of parts: 0 when it is too much to keep, and then nothing older is kept either.
 */
async function write<T>(slot: Slot<T>, storage: StorageLike, value: T): Promise<number> {
  const all = pack(slot, value, PART_BYTES_MAX)
  const values = all.length - 1 <= slot.most ? all : []
  for (const [key, stored] of values) await storage.set(key, stored as never)
  const keep = new Set(values.map(([key]) => key))
  if (storage.keys && storage.delete) {
    const stale = (await storage.keys()).filter((k) => k.startsWith(slot.prefix) && !keep.has(k))
    for (const key of stale) await storage.delete(key)
  }
  return Math.max(0, values.length - 1)
}

/** The stored snapshot, or the stored metrics; null when there is none of this version or it cannot be read. */
export const readSnapshot = (storage: StorageLike): Promise<Snapshot | null> => read(SNAPSHOT, storage)
export const readMetrics = (storage: StorageLike): Promise<MetricsData | null> => read(METRICS, storage)
export const writeSnapshot = (storage: StorageLike, snapshot: Snapshot): Promise<number> => write(SNAPSHOT, storage, newestPart(snapshot, SNAPSHOT_BYTES_MAX))
export const writeMetrics = (storage: StorageLike, data: MetricsData): Promise<number> => write(METRICS, storage, data)

/** The head of the counted working time (worktime.ts); the sums of each day follow as `worktime.v1.<day>`. */
export const TIME_KEY = 'worktime.v1'
const dayKey = (day: number) => `${TIME_KEY}.${day}`
/** The days as they are stored, by their key, so that only one that changed is written again. */
export type StoredDays = Map<string, string>

/** The counting so far; null when there is none yet. It throws when the storage does, as nothing makes these
 * numbers anew: to begin again then would lose them. */
export async function readWorkTime(storage: StorageLike, held: StoredDays): Promise<WorkTime | null> {
  const head = await storage.get(TIME_KEY)
  const days = new Map<number, unknown>()
  for (const day of (head as Partial<StoredTime> | null)?.days ?? []) {
    days.set(day, await storage.get(dayKey(day)))
    held.set(dayKey(day), JSON.stringify(days.get(day)) ?? '')
  }
  return unpackTime(head, (day) => days.get(day))
}

/** The head goes first: if the rest does not follow, a minute is lost, but none counts twice. */
export async function writeWorkTime(storage: StorageLike, time: WorkTime, held: StoredDays): Promise<void> {
  const { head, days } = packTime(time)
  await storage.set(TIME_KEY, head as never)
  const values = new Map([...days].map(([day, value]) => [dayKey(day), value]))
  await writeChanged(storage, values, held)
}

/** Writes the values that changed, and removes the ones that are gone. */
async function writeChanged(storage: StorageLike, values: ReadonlyMap<string, unknown>, held: StoredDays): Promise<void> {
  for (const [key, value] of values) {
    const json = JSON.stringify(value)
    if (held.get(key) === json) continue
    await storage.set(key, value as never)
    held.set(key, json)
  }
  for (const key of [...held.keys()])
    if (!values.has(key)) {
      await storage.delete?.(key)
      held.delete(key)
    }
}

/** The head of what the workers did (timeline.ts), with the open rounds; those that are over follow in chunks, as
 * `timeline.v1.<number>`. */
export const TIMELINE_KEY = 'timeline.v1'
const chunkKey = (id: number) => `${TIMELINE_KEY}.${id}`

/** The record so far; null when there is none yet. It throws when the storage does, as `readWorkTime`. */
export async function readTimeline(storage: StorageLike, held: StoredDays): Promise<Timeline | null> {
  const head = await storage.get(TIMELINE_KEY)
  const chunks = new Map<number, unknown>()
  const ids = (head as Partial<StoredTimeline> | null)?.chunks
  for (const id of Array.isArray(ids) ? ids : []) {
    chunks.set(id, await storage.get(chunkKey(id)))
    held.set(chunkKey(id), JSON.stringify(chunks.get(id)) ?? '')
  }
  return unpackTimeline(head, (id) => chunks.get(id))
}

/** The chunks go first here: if the head does not follow, a round is in both, and `unpackTimeline` takes it once. */
export async function writeTimeline(storage: StorageLike, t: Timeline, held: StoredDays): Promise<void> {
  const { head, chunks } = packTimeline(t)
  await writeChanged(storage, new Map([...chunks].map(([id, rounds]) => [chunkKey(id), rounds])), held)
  await storage.set(TIMELINE_KEY, head as never)
}
