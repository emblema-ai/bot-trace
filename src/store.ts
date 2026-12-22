// The snapshot in the plugin's storage, so the panel and a restarted worker have something to
// show at once. Orca refuses any one storage value over 256 KiB, and the snapshot of a few busy
// Orcas' mail is bigger than that, so its JSON text is cut into parts under separate keys, with a small
// head that names them. Pure apart from the storage it is handed: the worker writes, the panel
// and the worker read, and the tests check every value against the cap.
import { SNAPSHOT_VERSION, normalizeSnapshot, type Snapshot } from './snapshot'

/** Orca's limit for one storage value: its JSON, in UTF-8 bytes. */
export const STORAGE_VALUE_MAX = 262_144
/** Parts are kept well under the limit. */
export const PART_BYTES_MAX = 200_000
/** The head; the parts follow as `snapshot.v3.0`, `snapshot.v3.1`, ... */
export const HEAD_KEY = `snapshot.v${SNAPSHOT_VERSION}`
/** Keys older versions wrote: removed, so their old shape is never read again. */
const OWN_PREFIX = 'snapshot'
/** Far more than a snapshot needs (two or three parts for two full inboxes); a head that names more is not read. */
const MAX_PARTS = 64

export type StoredHead = { version: number; generatedAt: number; parts: number; chars: number }
export type StoredPart = { at: number; index: number; text: string }
export type StorageLike = {
  get(key: string): Promise<unknown>
  set(key: string, value: never): Promise<void>
  delete?(key: string): Promise<void>
  keys?(): Promise<string[]>
}

export const partKey = (index: number): string => `${HEAD_KEY}.${index}`

const encoder = new TextEncoder()
/** What Orca measures: the value's JSON in UTF-8 bytes. */
export function storedBytes(value: unknown): number {
  return encoder.encode(JSON.stringify(value)).length
}

/**
 * The snapshot as storage values: its parts first, then the head, in the order they are to be
 * written, so a reader never finds a head whose parts are not there yet. Each part takes as much
 * of the snapshot's JSON text as fits in `maxBytes` once stored; a cut never splits a surrogate pair.
 */
export function packSnapshot(snapshot: Snapshot, maxBytes = PART_BYTES_MAX): [string, StoredHead | StoredPart][] {
  const json = JSON.stringify(snapshot)
  const at = snapshot.generatedAt
  // Room for the part's own fields around its text.
  const room = maxBytes - storedBytes({ at, index: MAX_PARTS, text: '' })
  const parts: StoredPart[] = []
  let start = 0
  let bytes = 0
  for (let i = 0; i < json.length; ) {
    const pair = isHigh(json.charCodeAt(i)) && isLow(json.charCodeAt(i + 1))
    const cost = pair ? 4 : unitBytes(json.charCodeAt(i))
    if (bytes + cost > room) {
      parts.push({ at, index: parts.length, text: json.slice(start, i) })
      start = i
      bytes = 0
    }
    bytes += cost
    i += pair ? 2 : 1
  }
  parts.push({ at, index: parts.length, text: json.slice(start) })
  const head: StoredHead = { version: SNAPSHOT_VERSION, generatedAt: at, parts: parts.length, chars: json.length }
  return [...parts.map((p): [string, StoredPart] => [partKey(p.index), p]), [HEAD_KEY, head]]
}

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff

/** UTF-8 bytes of one UTF-16 unit once JSON.stringify has written it inside a string. */
function unitBytes(c: number): number {
  if (c === 0x22 || c === 0x5c) return 2 // \" and \\
  if (c < 0x20) return c === 8 || c === 9 || c === 10 || c === 12 || c === 13 ? 2 : 6 // \n, \u0001
  if (c < 0x80) return 1
  if (c < 0x800) return 2
  if (c >= 0xd800 && c <= 0xdfff) return 6 // a lone surrogate is written as \udXXX
  return 3
}

/** The snapshot back from its stored values; null when the head or any part is missing, from
 * another version, or from another write than the head's. */
export function unpackSnapshot(head: unknown, parts: readonly unknown[]): Snapshot | null {
  if (!validHead(head) || parts.length !== head.parts) return null
  let json = ''
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i] as Partial<StoredPart> | null
    if (!p || typeof p !== 'object' || p.at !== head.generatedAt || p.index !== i || typeof p.text !== 'string') return null
    json += p.text
  }
  try {
    return normalizeSnapshot(JSON.parse(json))
  } catch {
    return null
  }
}

function validHead(head: unknown): head is StoredHead {
  if (!head || typeof head !== 'object' || Array.isArray(head)) return false
  const h = head as Partial<StoredHead>
  return (
    h.version === SNAPSHOT_VERSION &&
    typeof h.generatedAt === 'number' &&
    Number.isInteger(h.parts) &&
    (h.parts as number) >= 1 &&
    (h.parts as number) <= MAX_PARTS
  )
}

/** Reads the stored snapshot; null when there is none of this version or it cannot be read. */
export async function readSnapshot(storage: StorageLike): Promise<Snapshot | null> {
  try {
    const head = await storage.get(HEAD_KEY)
    if (!validHead(head)) return null
    const parts = await Promise.all(Array.from({ length: head.parts }, (_, i) => storage.get(partKey(i))))
    return unpackSnapshot(head, parts)
  } catch {
    return null
  }
}

/**
 * Writes the snapshot's parts, then its head, then removes the parts of a longer earlier
 * snapshot and the keys older versions wrote (a `snapshot` value too big or of the old shape).
 * Answers the number of parts.
 */
export async function writeSnapshot(storage: StorageLike, snapshot: Snapshot): Promise<number> {
  const values = packSnapshot(snapshot)
  for (const [key, value] of values) await storage.set(key, value as never)
  const keep = new Set(values.map(([key]) => key))
  if (storage.keys && storage.delete) {
    const stale = (await storage.keys()).filter((k) => k.startsWith(OWN_PREFIX) && !keep.has(k))
    for (const key of stale) await storage.delete(key)
  }
  return values.length - 1
}
