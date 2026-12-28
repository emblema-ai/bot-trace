// Which server has room for a new worker, in one word for each. Three questions, each with its own time:
//   Is there a place?      The places of a server minus the workers with an open session. It decides first,
//                          and a worker counts from its start, long before the load shows it.
//   Is it overloaded?      The load and the memory of the last 15 minutes. Only a brake.
//   How is it usually?     The last 5 hours, for people who choose a number of places. It decides nothing.
// The rule and its words are here and nowhere else: now.txt, now.json and the Devices tab ask this file.
// Pure. It only measures: Bot Trace starts, stops and moves nothing.
import type { Disk, Reading, Usage } from './model'
import { hhmm, plural, span } from './parts'
import type { Snapshot } from './snapshot'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const GB = 2 ** 30

export const RULE = {
  /** A server is measured this often, also while the panel is closed. */
  readEvery: 2 * MINUTE,
  /** The load jumps, so the mean of the readings of this long is compared, and only if there are enough. */
  averageOver: 15 * MINUTE,
  leastReadings: 5,
  /** After this long the newest reading says nothing of now. */
  tooOld: 6 * MINUTE,
  /** The average load, in times the processor cores: above this. */
  fullLoad: 2,
  busyLoad: 1,
  /** The part of the memory that is available, on average: below this. */
  fullMemory: 0.15,
  busyMemory: 0.25,
  /** How long readings are kept, for how it usually is. */
  keepFor: 5 * HOUR,
  /** What is high for a server: this part of its readings is not above it. */
  high: 0.9,
  /** A worker is new for this long. A fact, it decides nothing. */
  newFor: 10 * MINUTE,
  /** A disk with less than this part free is worth a word. It decides nothing. */
  lowDisk: 0.1
}

/** Without a number in the settings: a first guess of how many workers a computer can take. */
export const defaultPlaces = (cores: number, memory: number): number => Math.max(1, Math.floor(Math.min(cores / 2, memory / (8 * GB))))
export const DEFAULT_PLACES = 'half its processor cores, or one for each 8 GB of memory if that is less'

export type RoomWord = 'room' | 'busy' | 'full' | 'not known'
const ORDER: readonly RoomWord[] = ['room', 'busy', 'full', 'not known']

/** The middle and the high value of the readings. */
type Usual = { middle: number; high: number }

export type Room = {
  mac: string
  word: RoomWord
  /** What the word comes from: "3 free places", "no free place", "load 1.4x its cores", "not reachable". */
  why: string
  /** Why it could not be read or measured, as the `orca` CLI put it, where that is why nothing is known. */
  error: string | null
  /** `all`: how many workers it takes. `free`: below 0 when more run there. Null while its workers cannot be
   * read, or it was never measured and has no number of its own. `byDefault`: nobody set the number. */
  places: { all: number; free: number; byDefault: boolean } | null
  /** The workers with an open session there, whatever bot they are of, and how many of them began in the
   * last 10 minutes. Null while they cannot be read. */
  openWorkers: number | null
  startedLately: number | null
  /** The mean of the last 15 minutes; `perCore` is it by the cores, the "1.4x" of the panel. Null where the
   * word is not known. */
  load: { average: number; cores: number; perCore: number; readings: number } | null
  /** The same mean, in bytes. */
  memory: { available: number; total: number } | null
  /** The last 5 hours, or as many as there are: `load` by the cores, `memory` the part in use. */
  usual: { since: number; load: Usual | null; memory: Usual } | null
  /** When it was last measured, and when anything of it was last read. */
  readAt: number | null
  reachedAt: number | null
  /** Only where it is known and low. */
  disk: Disk | null
}

const percent = (part: number) => `${Math.round(part * 100)}%`
const minutes = (ms: number) => `${ms / MINUTE} minutes`
const hours = (ms: number) => `${ms / HOUR} hours`
const round = (n: number) => Math.round(n * 100) / 100
const mean = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length

/** The rule in words, from its own numbers: for the end of the tab and the README. */
export const RULE_WORDS =
  `Full: no free place, or the average load of the last ${minutes(RULE.averageOver)} is above ${RULE.fullLoad}x the processor cores, or less than ${percent(RULE.fullMemory)} of the memory is available; ` +
  `busy: there is a free place, but the load is above ${RULE.busyLoad}x the cores or less than ${percent(RULE.busyMemory)} of the memory is available; room: a free place and none of that. ` +
  `Not known: the device is not reachable, was last measured more than ${minutes(RULE.tooOld)} ago, or has fewer than ${RULE.leastReadings} readings in those ${minutes(RULE.averageOver)}.`
/** Said wherever a bot reads the words. */
export const ROOM_NOTE =
  'Measured numbers only: limits and rules from the owner or another bot about what may run where come first, and when no server has room, wait or ask instead of taking the least bad one.'
export const LOOK_AGAIN = 'Places can be taken since this was read. After you start a worker, look again before you start the next one.'

type Open = { mac: string; began: number | null }
/** The workers with an open session on this server. */
export const workersOn = (of: { liveWorkers: readonly Open[]; liveUnknown: readonly Open[] }, mac: string): Open[] => [...of.liveWorkers, ...of.liveUnknown].filter((w) => w.mac === mac)

/** The readings that are not older than this, the oldest first. */
export const readingsOf = (usage: Usage | null, forLast: number, now: number): Reading[] => (usage?.readings ?? []).filter((r) => now - r.at < forLast)

/** Every server that is read, and any other one a worker runs on: the one with the most room first. */
export function roomsOf(snap: Snapshot, now: number): Room[] {
  const macs = new Set([...snap.macs, ...[...snap.liveWorkers, ...snap.liveUnknown].map((w) => w.mac)])
  return [...macs]
    .map((mac) => roomOf(mac, snap.hosts.find((h) => h.mac === mac), workersOn(snap, mac), now))
    .sort((a, b) => ORDER.indexOf(a.word) - ORDER.indexOf(b.word) || (b.places?.free ?? -Infinity) - (a.places?.free ?? -Infinity) || (a.load?.perCore ?? Infinity) - (b.load?.perCore ?? Infinity) || a.mac.localeCompare(b.mac))
}

function roomOf(mac: string, host: Snapshot['hosts'][number] | undefined, here: readonly { began: number | null }[], now: number): Room {
  const usage = host?.usage ?? null
  const last = usage?.readings.at(-1) ?? null
  const reached = host?.reached === true
  const all = host?.places ?? (usage ? defaultPlaces(usage.cores, usage.total) : null)
  const free = all === null ? null : all - here.length
  const facts = {
    mac,
    places: reached && all !== null && free !== null ? { all, free, byDefault: host?.places == null } : null,
    openWorkers: reached ? here.length : null,
    startedLately: reached ? here.filter((w) => w.began !== null && now - w.began < RULE.newFor).length : null,
    usual: usualOf(usage, now),
    readAt: last?.at ?? null,
    reachedAt: host ? Math.max(0, last?.at ?? 0, ...Object.values(host.readAt).map((t) => t ?? 0)) || null : null,
    disk: host?.disk && host.disk.free < RULE.lowDisk * host.disk.total ? host.disk : null
  }
  const unknown = (why: string, error: string | null = null): Room => ({ ...facts, word: 'not known', why, error, load: null, memory: null })
  if (!host) return unknown('Bot Trace does not read it')
  if (!reached) return unknown('not reachable', host.errors[0] ?? null)
  if (!usage || !last || free === null) return unknown('not measured yet', host.usageError)
  if (now - last.at > RULE.tooOld) return unknown(`last measured ${span(now - last.at)} ago`, host.usageError)
  const recent = readingsOf(usage, RULE.averageOver, now)
  if (recent.length < RULE.leastReadings) return unknown(`only ${plural(recent.length, 'reading')} so far`)
  const loads = recent.flatMap((r) => (r.load === null ? [] : [r.load]))
  if (loads.length < recent.length) return unknown('Windows does not say what its load is')

  const average = mean(loads)
  const times = average / usage.cores
  const available = mean(recent.map((r) => r.free))
  /** What is too much of a load, or too little memory, for a word: also where rounding would hide it. */
  const over = (load: number, memory: number) =>
    [
      times > load ? `load ${timesWords(times) === timesWords(load) ? `just above ${load}x` : timesWords(times)} its cores` : '',
      available < memory ? `${percent(available) === percent(memory) ? `just under ${percent(memory)}` : percent(available)} of the memory free` : ''
    ].filter(Boolean)
  const full = [free <= 0 ? 'no free place' : '', ...over(RULE.fullLoad, RULE.fullMemory)].filter(Boolean)
  const busy = over(RULE.busyLoad, RULE.busyMemory)
  const [word, why]: [RoomWord, string] = full.length > 0 ? ['full', full.join(', ')] : busy.length > 0 ? ['busy', busy.join(', ')] : ['room', plural(free, 'free place')]
  return { ...facts, word, why, error: null, load: { average: round(average), cores: usage.cores, perCore: round(times), readings: loads.length }, memory: { available: Math.round(available * usage.total), total: usage.total } }
}

/** The value that this part of the others is not above. */
function valueAt(values: readonly number[], part: number): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.max(0, Math.ceil(part * sorted.length) - 1)]
}

function usualOf(usage: Usage | null, now: number): Room['usual'] {
  const kept = readingsOf(usage, RULE.keepFor, now)
  if (!usage || kept.length === 0) return null
  const of = (values: readonly number[]): Usual => ({ middle: round(valueAt(values, 0.5)), high: round(valueAt(values, RULE.high)) })
  const loads = kept.flatMap((r) => (r.load === null ? [] : [r.load / usage.cores]))
  return { since: kept[0].at, load: loads.length > 0 ? of(loads) : null, memory: of(kept.map((r) => 1 - r.free)) }
}

// ---------------------------------------------------------------------------------------------
// In words

/** "41", "7.5": as the memory of a computer is sold. */
const gb = (bytes: number) => (bytes / GB < 10 ? String(Math.round((bytes / GB) * 10) / 10) : String(Math.round(bytes / GB)))

/** "1.4x" */
export const timesWords = (times: number): string => `${times.toFixed(1)}x`
/** "5 of 6 places taken" */
export const placesWords = (p: NonNullable<Room['places']>): string => `${p.all - p.free} of ${plural(p.all, 'place')} taken`
/** "28 of 64 GB free" */
export const memoryWords = (m: NonNullable<Room['memory']>): string => `${gb(m.available)} of ${gb(m.total)} GB free`
/** "2 started in the last 10 minutes" */
export const startedWords = (n: number): string => `${n} started in the last ${minutes(RULE.newFor)}`
/** "last 5 hours", "last 1h 20m": how long it is measured, up to the 5 hours that are kept. */
export const usualFor = (since: number, now: number): string => `last ${now - since > RULE.keepFor - RULE.tooOld ? hours(RULE.keepFor) : span(now - since)}`
/** A disk is sold in thousands. */
export const diskWords = (d: Disk): string => `only ${percent(d.free / d.total)} free (${Math.round(d.free / 1e9)} of ${Math.round(d.total / 1e9)} GB)`

/** One server in one line, for now.txt. */
export function roomLine(r: Pick<Room, 'word' | 'why' | 'error' | 'places' | 'openWorkers' | 'startedLately' | 'load' | 'memory' | 'disk' | 'readAt' | 'reachedAt'>, now: number): string {
  const { places, openWorkers, startedLately, load, memory, disk, readAt } = r
  // Why it cannot be reached, the block READ AT says.
  const away = openWorkers === null && r.reachedAt !== null
  const facts = [
    places ? `${placesWords(places)}${places.byDefault ? ' (default number)' : ''}` : openWorkers === null ? null : plural(openWorkers, 'open worker'),
    startedLately === null ? null : startedWords(startedLately),
    load && `load ${timesWords(load.perCore)} its ${plural(load.cores, 'core')}`,
    memory && `memory ${memoryWords(memory)}`,
    disk && `disk ${diskWords(disk)}`,
    away ? `last reached ${hhmm(r.reachedAt ?? 0, now)}` : readAt === null ? null : `measured ${hhmm(readAt, now)}`
  ].filter((part) => part !== null)
  const error = r.error === null || openWorkers === null ? '' : ` ("${r.error.replace(/"/g, "'")}")`
  return [`${r.word}: ${r.why}${error}`, facts.join(', ')].filter(Boolean).join('; ')
}
