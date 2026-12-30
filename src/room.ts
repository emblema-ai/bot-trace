// What each server can still take, in numbers and in one word. Everything comes from its own measurements:
//   What is free?          Its cores and its memory, minus the average use of the last 5 minutes, minus the
//                          workers that this average does not have yet, as they have only just started. Of the
//                          cores that is their real use, and else the load.
//   Who knows it?          Each device itself: its own Bot Trace tells its average and what one worker takes
//                          there (told.ts), and it is judged by that wherever one looks. Of one that tells nothing
//                          only the load is known, which can be several times the real use.
//   What does one take?    Learned from the last 7 days of this server (learn.ts).
//   How busy is it?        What is in use, with one more worker, as a part of what may be used: one number, so
//                          that servers of any size compare. The least busy comes first.
//   How is it usually?     The last 5 hours, to look at. They decide nothing.
// The rule and its words are here and nowhere else: now.txt, now.json and the Devices tab ask this file.
// Pure. It only measures: Bot Trace starts, stops and moves nothing.
import { LEARN, isLearned, takesOf, type Learned, type Takes } from './learn'
import type { Disk, Doing, Reading, Usage } from './model'
import { byName, hhmm, plural, span } from './parts'
import type { Snapshot } from './snapshot'
import { ownOf, type Average, type Own } from './told'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const GB = 2 ** 30

export const RULE = {
  /** A server is measured this often, also while the panel is closed. */
  readEvery: 2 * MINUTE,
  /** The load jumps, so the mean of the readings of this long is compared, and only if there are enough. It is
   * counted back from the newest reading: from the time now it would be of three and of two readings in turn,
   * and change without a new one. */
  averageOver: 5 * MINUTE,
  leastReadings: 2,
  /** After this long the newest reading says nothing of now. */
  tooOld: 6 * MINUTE,
  /** There is room until the work is so many times the processor cores: with every process at its full speed, and
   * if slower is all right, when each gets about half of it. */
  fastLoad: 1,
  slowLoad: 2,
  /** The work is what the processors really do, while that is known and less than this part of their time. They
   * can't be more than busy, so from here on only the load says how much there is. */
  realBelow: 0.85,
  /** And until this part of the memory is left. */
  leastMemory: 0.15,
  /** How long readings are kept, for how it usually is. */
  keepFor: 5 * HOUR,
  /** What is high for a server: this part of its readings is not above it. */
  high: 0.9,
  /** A worker is said to have just started for this long. That alone takes nothing off: what the average lacks
   * of a worker, the readings that do not have it yet say. */
  newFor: 15 * MINUTE,
  /** A disk is short of space, and worth a word, with less free than this part or than so many bytes. On a small disk
   * that many are much of it: there it is short with less than the other part. It decides nothing. */
  lowDisk: { part: 0.05, bytes: 20e9, partOfSmall: 0.1 }
}

export type RoomWord = 'room' | 'busy' | 'full' | 'not known'

/** What ends first. `setting`: the most workers its owner set. */
export type Limit = 'processors' | 'memory' | 'setting'
/** So many more workers, and what stops the next one: at full speed, and if slower is all right. */
export type More = { fast: number; slower: number; fastLimit: Limit; slowerLimit: Limit }

/** How busy a server would be with one more worker, in whole percent: the larger of its processors, by their real use or
 * by the load, and its memory. At most 100 exactly where one more fits at full speed, whatever its setting allows; it
 * can go far above. `atMost`: only the load is known, so it can be a part of this. */
export type Busy = { percent: number; by: 'real use' | 'load' | 'memory'; atMost: boolean }

/** The middle and the high value of the readings. */
type Usual = { middle: number; high: number }

export type Room = {
  mac: string
  word: RoomWord
  /** What the word comes from: "room for 2 more", "processors, load 1.4x its cores; restarted 20m ago", "not
   * reachable". The tab, its tooltips and the text for a bot all have it from here. */
  why: string
  /** Busy or full only by its load, while its real use is not known: maybe it is neither. */
  maybe: boolean
  /** Why its real use is not known, for the panel. Null where it is, and where nothing is known. */
  noRealUse: string | null
  /** Why it could not be read or measured, as the `orca` CLI put it, where that is why nothing is known. */
  error: string | null
  /** What the order goes by. Null, and never 0, where it is not known. */
  busyWithOneMore: Busy | null
  /** How many more workers it can take. Null where that is not known. */
  more: More | null
  /** How many more its memory has room for, whatever the processors say: known without a load too. */
  memoryFor: number | null
  /** What one worker takes there, and how that is known. Null: never measured, or not reachable now, as an
   * old estimate would look fresh. */
  oneWorker: Takes | null
  /** The most workers it may have, if the settings say so. */
  mostWorkers: number | null
  /** The workers with an open session there, whatever bot they are of, and how many of these sessions were
   * opened in the last 15 minutes: for a new worker, or again for one with a follow-up, which takes room again
   * only since then. Null while they cannot be read. */
  openWorkers: number | null
  startedLately: number | null
  /** How many of the open ones rest. They take next to nothing of the processors, and no room is kept for the time
   * they go on. Null as above. */
  atRest: number | null
  /** Its processor cores and its memory in bytes. Null: never measured. */
  size: { cores: number; memory: number } | null
  /** The mean of the last 5 minutes; `perCore` is it by the cores, the "1.4x" of the panel. Null where that
   * is not known. */
  load: { average: number; cores: number; perCore: number; readings: number } | null
  /** The same mean, in bytes. */
  memory: { available: number; total: number } | null
  /** How busy the processors really were in the same minutes, as a part of their time. `busy` null: not known. All
   * of it null: its own Bot Trace does not tell it, and Orca does not report it. */
  processors: { busy: number | null } | null
  /** Which of these two the room goes by. Null where neither is known. */
  decidedBy: 'load' | 'real use' | null
  /** The last 5 hours, or as many as there are: `load` by the cores, `memory` the part in use. */
  usual: { since: number; load: Usual | null; memory: Usual } | null
  /** When it was last measured, and when anything of it was last read. */
  readAt: number | null
  reachedAt: number | null
  /** Only where it is known. `low`: it is short of space. */
  disk: (Disk & { low: boolean }) | null
  /** When it was started, only where that is known. */
  restartedAt: number | null
}

const percent = (part: number) => `${Math.round(part * 100)}%`
const minutes = (ms: number) => `${ms / MINUTE} minutes`
const hours = (ms: number) => `${ms / HOUR} hours`
const round = (n: number) => Math.round(n * 100) / 100
const mean = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length

const { start, limits } = LEARN
/** The number that the order goes by, and what 100 means. */
export const BUSY_WORDS =
  `Busy with one more is the larger of two, each with one more worker and those that just started: the work against the cores (real use or load), and the memory in use against the ${percent(1 - RULE.leastMemory)} that may be used. ` +
  'Up to 100% one more fits at full speed, if its setting allows.'
/** Where a device stands in the list. By the load alone it stands where it would if it were as busy as it can be: one
 * that is known to have room goes before one that maybe has. That starves none: from 85% on the others go by their load
 * too, so then like is compared with like. */
export const ORDER_WORDS =
  'The least busy device is first. "At most" stands where its number says, as it can be no busier. One that has the most workers of its setting comes after all that may take one, and one without a number comes last.'
/** The rule in words, from its own numbers. The Devices tab shows numbers instead of the three words. */
export const HOW_WORDS =
  `Room for so many more: what is free (the average of the last ${minutes(RULE.averageOver)}, less what workers take that started or were opened again since) divided by what one worker takes. ` +
  `It counts until the work there reaches ${RULE.fastLoad}x the processor cores, and until ${RULE.slowLoad}x if slower is all right, when each process gets about half of its speed; both end when ${percent(RULE.leastMemory)} of the memory is left.`
/** What the work is, who knows it, and what a number by the load alone is worth. */
export const PROCESSORS_WORDS =
  `The work is the real use of the processors while that is under ${percent(RULE.realBelow)}, and else the load, which is all that runs or waits. Bot Trace on each device measures its real use and tells it to the others. ` +
  'Where none does, only the load is known, which can be several times the real use: so its number is "at most", and it is "maybe" busy or full.'
/** For the tab and now.json: in now.txt the line of such a device says it. */
export const NO_LOAD_WORDS = `A device without a load, as on Windows, is full from ${percent(RULE.realBelow)} on. Its number is then only "over 100%" and comes after all others, as nobody can tell how much more waits there.`
export const UNKNOWN_WORDS =
  `Not known: the device is not reachable, was last measured more than ${minutes(RULE.tooOld)} ago, has fewer than ${RULE.leastReadings} readings in those ${minutes(RULE.averageOver)}, or does not say its load where that is needed.`
/** All of it, for now.json. */
export const RULE_WORDS = `${BUSY_WORDS} ${ORDER_WORDS} ${HOW_WORDS} room: at least one more until ${RULE.fastLoad}x; busy: only until ${RULE.slowLoad}x; full: none. ${PROCESSORS_WORDS} ${NO_LOAD_WORDS} ${UNKNOWN_WORDS}`
/** Where the size of one worker comes from. */
export const LEARN_WORDS =
  `What one worker takes is learned on each device from its last ${LEARN.keepFor / (24 * HOUR)} days: the cores from the workers at work, so working or waiting for their own command, and the memory from all that are open, as one at rest keeps its memory. ` +
  `"about" compares times with few and with many of them; "at most" is everything in use divided by them, as there was nothing to compare; the start value is ${start.cores} cores and ${start.memory / GB} GB, or less on a small device, until there were such workers for ${hours(LEARN.leastTime)} and no single hour decides. ` +
  `More than the start value counts only if it shows with ${LEARN.forMore} or more workers: with fewer it can be what else runs there. Time in which it is not known what one of the workers does teaches nothing about the cores. ` +
  `The cores are learned from the real use of the processors by the Bot Trace on that device, and where there is none from the load. The first ${minutes(LEARN.settling)} after a restart teach nothing. ` +
  `It stays between ${limits.cores[0]} and ${limits.cores[1]} cores and between ${limits.memory[0] / GB} and ${limits.memory[1] / GB} GB.`
/** Said wherever a bot reads the numbers. */
export const ROOM_NOTE = 'Measured and estimated by Bot Trace, which knows no rules about what may run where.'
export const CAN_CHANGE = 'It can have changed since this was read: a new worker shows here about a minute after its start.'

type Open = { mac: string; opened: number | null; doing: Doing }
/** The workers with an open session on this server. */
export const workersOn = (of: { liveWorkers: readonly Open[]; liveUnknown: readonly Open[] }, mac: string): Open[] => [...of.liveWorkers, ...of.liveUnknown].filter((w) => w.mac === mac)

/** The readings that are not older than this, the oldest first. */
export const readingsOf = (usage: Usage | null, forLast: number, now: number): Reading[] => (usage?.readings ?? []).filter((r) => now - r.at < forLast)

/** `busy`: the number of the room before it is rounded. `most`: it has as many workers as its setting allows. */
type Ranked = { room: Room; busy: number | null; most: boolean }

/** Every server that is read, and any other one a worker runs on: the least busy first, then those that have the most
 * workers of their setting, and at the end those without a number. Of two that are the same, the one with more room. */
export function roomsOf(snap: Snapshot, now: number): Room[] {
  const macs = new Set([...snap.macs, ...[...snap.liveWorkers, ...snap.liveUnknown].map((w) => w.mac)])
  const group = ({ busy, most }: Ranked) => (busy === null ? 2 : most ? 1 : 0)
  const slower = ({ room }: Ranked) => room.more?.slower ?? -1
  return [...macs]
    .map((mac) => roomOf(mac, snap.hosts.find((h) => h.mac === mac), workersOn(snap, mac), now))
    .sort((a, b) => group(a) - group(b) || (a.busy ?? 0) - (b.busy ?? 0) || slower(b) - slower(a) || Number(b.room.openWorkers !== null) - Number(a.room.openWorkers !== null) || byName(a.room.mac, b.room.mac))
    .map(({ room }) => room)
}

/** The mean of the last readings, if there are enough of them. */
function averageOf(usage: Usage, here: readonly Open[]): Average | null {
  const recent = readingsOf(usage, RULE.averageOver, usage.readings.at(-1)?.at ?? 0)
  if (recent.length < RULE.leastReadings) return null
  const loads = recent.flatMap((r) => (r.load === null ? [] : [r.load]))
  // A reading that does not know its workers had those that were open by then.
  const had = recent.map((r) => r.workers ?? here.filter((w) => w.opened === null || w.opened <= r.at).length)
  return { readings: recent.length, busy: busyOf(recent), load: loads.length < recent.length ? null : mean(loads), free: mean(recent.map((r) => r.free)), workers: mean(had) }
}

/** What a device tells the others of itself after a reading. Null: it can't say anything yet. */
export function ownNumbers(usage: Usage, here: readonly Open[], now: number): Own | null {
  const average = averageOf(usage, here)
  return average && { average, takes: takesOf(usage, RULE.readEvery, now) }
}

/** The Bot Trace that a device needs to tell its real use, and one with Windows, which is one without a load. */
const TELLS_SINCE = { load: '0.24.0', noLoad: '0.24.1' }
/** Why the real use of a device is not known, after "At most: only its load is known." `own`: what it told. */
function whyNotTold(host: Snapshot['hosts'][number], own: ReturnType<typeof ownOf> | null, now: number): string {
  if (host.local) return 'how busy its processors really are is not measured yet'
  if (!host.told) return host.toldError ? 'the log of Bot Trace there cannot be read' : `Bot Trace ${TELLS_SINCE[host.usage?.readings.at(-1)?.load === null ? 'noLoad' : 'load']} or newer there would tell the real use`
  if (own === 'newer') return 'Bot Trace there is newer: update this one too'
  if (own === 'broken') return 'what Bot Trace there tells cannot be read'
  return now - host.told.at > RULE.tooOld ? `Bot Trace there last told the real use ${span(now - host.told.at)} ago` : 'Bot Trace there does not know the real use yet'
}

function roomOf(mac: string, host: Snapshot['hosts'][number] | undefined, here: readonly Open[], now: number): Ranked {
  const usage = host?.usage ?? null
  const last = usage?.readings.at(-1) ?? null
  const reached = host?.reached === true
  const mostWorkers = host?.mostWorkers ?? null
  const most = mostWorkers !== null && here.length >= mostWorkers
  const startedLately = here.filter((w) => w.opened !== null && now - w.opened < RULE.newFor).length
  // The device goes by its own line on every screen, on its own one too. An old one says nothing of now.
  const said = host?.told ? ownOf(host.told.line) : null
  const told = host?.told && now - host.told.at <= RULE.tooOld && typeof said === 'object' ? said : null
  const one = told ? told.takes : usage && takesOf(usage, RULE.readEvery, now)
  const facts = {
    mac,
    maybe: false,
    noRealUse: null,
    error: null,
    busyWithOneMore: null,
    more: null,
    memoryFor: null,
    oneWorker: reached ? one : null,
    mostWorkers,
    openWorkers: reached ? here.length : null,
    startedLately: reached ? startedLately : null,
    atRest: reached ? here.filter((w) => w.doing === 'resting').length : null,
    size: usage && { cores: usage.cores, memory: usage.total },
    load: null,
    memory: null,
    processors: told || host?.local ? { busy: null } : null,
    decidedBy: null,
    usual: usualOf(usage, now),
    readAt: (told ? host?.told?.at : last?.at) ?? null,
    reachedAt: host ? Math.max(0, last?.at ?? 0, ...Object.values(host.readAt).map((t) => t ?? 0)) || null : null,
    disk: host?.disk ? { ...host.disk, low: isLow(host.disk) } : null,
    restartedAt: host?.restartedAt ?? null
  }
  /** That it has as many as it may have is known without any measuring. */
  const none: More = { fast: 0, slower: 0, fastLimit: 'setting', slowerLimit: 'setting' }
  const unknown = (why: string, error: string | null = null, more: Partial<Room> = {}): Ranked => {
    const room: Room = { ...facts, ...more, word: 'not known', why, error }
    return { room: reached && most ? { ...room, word: 'full', why: settingWords(mostWorkers), more: none } : room, busy: null, most }
  }
  if (!host) return unknown('Bot Trace does not read it')
  if (!reached) return unknown('not reachable', host.errors[0] ?? null)
  if (!usage || !last || !one) return unknown('not measured yet', host.usageError)
  if (!told && now - last.at > RULE.tooOld) return unknown(`last measured ${span(now - last.at)} ago`, host.usageError)
  const average = told ? told.average : averageOf(usage, here)
  if (!average) return unknown(`only ${plural(readingsOf(usage, RULE.averageOver, last.at).length, 'reading')} so far`)

  // As many workers as the average does not have yet, so that none counts in it and beside it. What ended meanwhile
  // is in it still, and is no room yet.
  const late = Math.max(0, here.length - average.workers)
  const { free } = average
  const processors = facts.processors && { busy: average.busy }
  const memory = { available: Math.round(free * usage.total), total: usage.total }
  const byMemory = ((free - RULE.leastMemory) * usage.total) / one.memory.value - late
  const memoryFor = whole(byMemory)
  const load = average.load === null ? null : { average: round(average.load), cores: usage.cores, perCore: round(average.load / usage.cores), readings: average.readings }
  const busy = processors?.busy ?? null
  /** As good as all processors are busy, and there is no load to say how much more waits: on Windows. It can only be busier
   * than the real use says, so it is full, and its number is only "over 100%" (`isOver`). */
  const unseen = busy !== null && busy >= RULE.realBelow && average.load === null
  const real = busy !== null && (busy < RULE.realBelow || unseen)
  const noRealUse = busy === null ? whyNotTold(host, said, now) : null
  /** In cores. */
  const work = real ? busy * usage.cores : average.load
  if (work === null || !one.cores) return unknown('it does not say what its load is', null, { memory, memoryFor, processors, noRealUse })

  const perWorker = one.cores.value
  /** What is left of each until the work is so many times the cores, in workers: what ends first is first. */
  const ends = (times: number) =>
    ([['processors', unseen ? -Infinity : (times * usage.cores - work) / perWorker - late], ['memory', byMemory], ...(mostWorkers === null ? [] : [['setting', mostWorkers - here.length]])] as [Limit, number][]).sort((a, b) => a[1] - b[1])
  const [fast, slower] = [ends(RULE.fastLoad), ends(RULE.slowLoad)]
  const more: More = { fast: whole(fast[0][1]), slower: whole(slower[0][1]), fastLimit: fast[0][0], slowerLimit: slower[0][0] }
  /** What is in use with the workers that the average lacks and with one more, by what may be used: 1 is where just one more fits. */
  const parts = {
    processors: (work + (late + 1) * perWorker) / (RULE.fastLoad * usage.cores),
    memory: ((1 - free) * usage.total + (late + 1) * one.memory.value) / ((1 - RULE.leastMemory) * usage.total)
  }
  const usedMost = Math.max(parts.processors, parts.memory)
  const memoryLeads = parts.memory > parts.processors
  // Rounded, but never over the line between the two: whether one more fits, `whole` says for all numbers here.
  const fits = fast.every(([limit, left]) => limit === 'setting' || whole(left) > 0)
  const rounded = Math.round(100 * usedMost)
  const busyWithOneMore: Busy | null = unseen ? null : { percent: fits ? Math.min(100, rounded) : Math.max(101, rounded), by: memoryLeads ? 'memory' : real ? 'real use' : 'load', atMost: !memoryLeads && busy === null }
  /** The time since the start of the computer, while that alone can keep its processors busy. */
  const up = facts.restartedAt === null || now - facts.restartedAt >= LEARN.settling ? null : now - facts.restartedAt
  /** Why there is no more, with the number that says so. */
  const reasons = (all: typeof fast) => {
    const out = all.filter(([, left]) => whole(left) === 0)
    const says: Record<Limit, string> = { processors: `processors, ${real ? `${percent(busy)} busy` : `load ${timesWords(work / usage.cores)} its cores`}`, memory: `memory, ${percent(free)} free`, setting: settingWords(mostWorkers ?? 0) }
    // With the average alone there would be room.
    const early = out.every(([limit, left]) => limit !== 'setting' && whole(left + late) > 0)
    const restarted = up !== null && out.some(([limit]) => limit === 'processors') ? `; restarted ${span(up)} ago` : ''
    return out.map(([limit]) => says[limit]).join('; ') + restarted + (early ? `; and ${startedLately > 0 ? 'workers that just started or were opened again' : 'more open workers than this average has'}` : '')
  }
  const [word, why]: [RoomWord, string] = more.fast > 0 ? ['room', moreWords(more)] : more.slower > 0 ? ['busy', reasons(fast)] : ['full', reasons(slower)]
  // Its memory and its setting are known for sure: if one of them ends the room, it is full.
  const maybe = word !== 'room' && busy === null && memoryFor > 0 && !most
  return { room: { ...facts, word, why, maybe, noRealUse, busyWithOneMore, more, memoryFor, load, memory, processors, decidedBy: real ? 'real use' : 'load' }, busy: unseen ? null : usedMost, most }
}

/** How long until a server that answers has its first number, or null where that is not what it waits for. The
 * first readings follow each other every minute, those after a gap every two. */
export function firstNumberIn(room: Room, host: Snapshot['hosts'][number] | undefined, now: number): number | null {
  if (room.word !== 'not known' || room.openWorkers === null || !host) return null
  const readings = host.usage?.readings ?? []
  const last = readings.at(-1)
  if (!last) return host.usageError ? null : RULE.leastReadings * MINUTE
  const recent = readingsOf(host.usage, RULE.averageOver, last.at)
  if (now - last.at > RULE.tooOld || recent.length >= RULE.leastReadings) return null
  const every = readings.length > recent.length ? RULE.readEvery : MINUTE
  return Math.max(MINUTE, last.at + (RULE.leastReadings - recent.length) * every - now)
}

const isLow = ({ free, total }: Disk) => free < Math.max(RULE.lowDisk.part * total, Math.min(RULE.lowDisk.bytes, RULE.lowDisk.partOfSmall * total))

/** As many whole workers; a hair below a whole number is one. */
const whole = (n: number) => Math.max(0, Math.floor(n + 1e-9))
const settingWords = (most: number) => `the setting, at most ${plural(most, 'worker')}`

/** The mean of how busy the processors were, if there are enough of these readings too. */
function busyOf(recent: readonly Reading[]): number | null {
  const known = recent.flatMap((r) => (r.busy === undefined ? [] : [r.busy]))
  return known.length < RULE.leastReadings ? null : round(mean(known))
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
/** "at most 285%" */
export const percentWords = ({ percent: n, atMost }: Busy): string => `${atMost ? 'at most ' : ''}${n}%`
/** "82% busy with one more (real use)" */
export const busyWords = (busy: Busy): string => `${percentWords(busy)} busy with one more (${busy.by})`
/** Full, without a load to say how far. */
export const isOver = (r: Pick<Room, 'busyWithOneMore' | 'decidedBy'>): boolean => r.busyWithOneMore === null && r.decidedBy === 'real use'
/** "room for 2 more, up to 5 more if slower is all right" */
export const moreWords = (m: More): string => (m.fast === 0 && m.slower > 0 ? 'no room at full speed' : `room for ${m.fast || 'no'} more`) + (m.slower > m.fast ? `, up to ${m.slower} more if slower is all right` : '')
/** For a device that does not say its load. */
export const memoryForWords = (n: number): string => `its memory has room for ${n || 'no'} more`
/** "limit: processors", and what ends next if that is another one. Not in the text for a bot: beside the number, which can
 * be by the other one, it would look like a contradiction. */
export const limitWords = (m: More): string => `limit: ${m.fastLimit}${m.slowerLimit === m.fastLimit ? '' : `, then ${m.slowerLimit}`}`
/** "about 1.8 cores and 3 GB" */
export function takesWords({ cores, memory }: Takes): string {
  const say = { compared: 'about ', shared: 'at most ', start: '', few: '' }
  const part = (of: Learned, words: string, before: Learned | null = null) => `${before?.how === of.how ? '' : say[of.how]}${words}`
  const inMemory = part(memory, `${gb(memory.value)} GB`, cores)
  return cores ? `${part(cores, `${Math.round(cores.value * 10) / 10} cores`)} and ${inMemory}` : inMemory
}
/** Where the numbers come from: "learned from 3 days", "start value, still learning", and each for itself where they
 * differ. `seen`: goes with what was learned. Too few at work is said of both, as with few open there are no more. */
export function learnedWords({ cores, memory, learnedFrom }: Takes, seen = ''): string {
  const time = learnedFrom < 48 * HOUR ? hours(Math.round(learnedFrom / HOUR) * HOUR) : `${Math.round(learnedFrom / (24 * HOUR))} days`
  const from = (of: Learned, workers: string) => (isLearned(of) ? `learned from ${time}${seen}` : `start value, ${of.how === 'few' ? `too few hours with ${LEARN.forMore} or more ${workers}` : 'still learning'}`)
  const [ofCores, ofMemory] = [cores && from(cores, 'workers at work'), from(memory, 'open workers')]
  if (!cores || !ofCores) return ofMemory
  return cores.how === memory.how || (isLearned(cores) && isLearned(memory)) ? ofCores : `cores: ${ofCores}; memory: ${ofMemory}`
}
/** "with 0 to 6 workers at work", "with 0 to 6 open workers" */
export function seenWords({ seen }: Takes): string {
  if (!seen) return ''
  const { least, most, which } = seen
  return ` with ${least === most ? '' : `${least} to `}${which === 'open' ? plural(most, 'open worker') : `${plural(most, 'worker')} ${which}`}`
}
/** "28 of 64 GB free" */
export const memoryWords = (m: NonNullable<Room['memory']>): string => `${gb(m.available)} of ${gb(m.total)} GB free`
/** "2 started or opened again in the last 15 minutes" */
export const startedWords = (n: number): string => `${n} started or opened again in the last ${minutes(RULE.newFor)}`
/** "42% busy" */
export const processorsWords = ({ busy }: NonNullable<Room['processors']>): string => (busy === null ? 'not known' : `${percent(busy)} busy`)
/** "99 of 995 GB free": a disk is sold in thousands. */
export const diskWords = (d: Disk): string => `${Math.round(d.free / 1e9)} of ${Math.round(d.total / 1e9)} GB free`

/** How busy it is, the word with its reason, and how many more: "118% busy with one more (memory); full: memory, 10%
 * free; room for no more". */
export function wordWords(room: Pick<Room, 'word' | 'maybe' | 'why' | 'busyWithOneMore' | 'decidedBy' | 'more' | 'memoryFor'>, error = ''): string {
  const { word, maybe, why, busyWithOneMore: busy, more, memoryFor } = room
  const ends = more ? (word === 'room' ? '' : `${maybe ? 'by its load ' : ''}${moreWords(more)}`) : memoryFor === null ? '' : memoryForWords(memoryFor)
  return `${busy ? `${busyWords(busy)}; ` : isOver(room) ? 'over 100% busy with one more (real use); ' : ''}${word === 'room' ? '' : `${maybe ? 'maybe ' : ''}${word}: `}${why}${error}${ends && `; ${ends}`}`
}

/** One server in one line, for now.txt. */
export function roomLine(r: Omit<Room, 'mac' | 'usual' | 'restartedAt'>, now: number): string {
  const { oneWorker, mostWorkers, openWorkers, startedLately, atRest, size, load, memory, processors, disk, readAt } = r
  // Why it cannot be reached, the block READ AT says.
  const away = openWorkers === null && r.reachedAt !== null
  const cores = size && plural(size.cores, 'core')
  const facts = [
    oneWorker && `one worker ${isLearned(oneWorker.cores ?? oneWorker.memory) ? 'takes' : 'counts as'} ${takesWords(oneWorker)} (${learnedWords(oneWorker, seenWords(oneWorker))})`,
    [
      load ? `load ${timesWords(load.perCore)} its ${cores}` : cores,
      // Before there is an average at all, the first word says so.
      processors && memory && (processors.busy === null ? 'how busy its processors are is not known' : `processors ${processorsWords(processors)}`),
      memory ? `memory ${memoryWords(memory)}` : size && `${gb(size.memory)} GB of memory`,
      openWorkers === null ? null : `${plural(openWorkers, 'open worker')}${mostWorkers === null ? '' : ` of at most ${mostWorkers}`}${atRest ? `, ${atRest} at rest` : ''}`,
      startedLately ? startedWords(startedLately) : null,
      disk?.low && `disk nearly full: ${diskWords(disk)}`,
      away ? `last reached ${hhmm(r.reachedAt ?? 0, now)}` : readAt === null ? null : `measured ${hhmm(readAt, now)}`
    ]
      .filter(Boolean)
      .join(', ')
  ].filter(Boolean)
  const error = r.error === null || openWorkers === null ? '' : ` ("${r.error.replace(/"/g, "'")}")`
  return [wordWords(r, error), ...facts].join('; ')
}
