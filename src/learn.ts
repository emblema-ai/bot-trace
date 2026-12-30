// What one open worker takes on a computer, learned from that computer's own readings. Nothing tells it
// directly: what is in use is of everything that runs there. So times with few and with many workers are compared:
// what it rises by is the workers', and what stays is everything else. Of the processors that is their real use
// where it is measured, and else the load. As the number can stay the same for hours, a short summary of each hour
// is kept for a week. Medians throughout, and enough hours for them, so that no single peak and no odd hour moves
// it. More than the start value is learned from many workers only: beside one or two, a build looks like theirs.
// A computer that has just been started teaches nothing. Pure.
import { HOUR, type Hour, type Reading, type Usage } from './model'

const GB = 2 ** 30
const MINUTE = 60_000
const DAY = 24 * HOUR

export const LEARN = {
  /** The summary of an hour is kept this long, and after each half-life it counts half as much. */
  keepFor: 7 * DAY,
  halfLife: 2 * DAY,
  /** A computer that has just been started is busy with itself for so long. */
  settling: 30 * MINUTE,
  /** Of most computers nobody says when they were started. A gap in the readings and then a load of so many times
   * the cores looks like it. */
  farAbove: 2,
  /** Until a worker was open for so long in all, the start value counts. */
  leastTime: 2 * HOUR,
  /** Two numbers of workers are compared if each was there for so long, and one is so many times the other:
   * between 9 and 10 workers the rest of the load says more than the tenth. */
  leastEach: HOUR,
  apart: 1.5,
  /** More than the start value counts only if times with so many workers say so too: compared with those of so many
   * less, or, with nothing to compare, by all that is in use. What else runs there is divided by them, so it must
   * change by so many times the start value to look like theirs. And with a value that is too low the room still
   * shrinks as soon as the next workers work, while one that is too high keeps them away, so nothing better is learned. */
  forMore: 4,
  /** For both, no hour may have more than this part of the weight: then a median can't be that of one odd hour. */
  mostOfOne: 1 / 2,
  /** One worker, in cores and in bytes, before anything is learned: at most this part of the computer. */
  start: { cores: 2, memory: 8 * GB },
  startPart: { cores: 1 / 2, memory: 1 / 4 },
  /** What is learned stays between these. */
  limits: { cores: [0.5, 8], memory: [1 * GB, 16 * GB] }
} as const

/** `compared`: from times with few and with many workers, so it is about this. `shared`: all that is in use
 * divided by the workers, as nothing could be compared, so it is at most this. `start`: not learned yet. `few`: the
 * start value too, as what was measured says more, but with too few workers to tell them from the rest. */
export type Learned = { value: number; how: 'compared' | 'shared' | 'start' | 'few' }
export const isLearned = ({ how }: Learned): boolean => how === 'compared' || how === 'shared'
/** What one worker takes: `cores` of the processor (null where nothing says how much they do) and `memory` in
 * bytes. `learnedFrom`: how long it was measured for that, in ms, and the numbers of workers seen meanwhile: of the
 * processors, and of the memory where only that is learned or measured. */
export type Takes = { cores: Learned | null; memory: Learned; learnedFrom: number; seen: { least: number; most: number } | null }

const hourOf = (at: number) => Math.floor(at / HOUR) * HOUR
const mean = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length
const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits

/** Marks the readings of a computer that had just been started, for good: the start itself is soon forgotten.
 * `started`: when that was, where it is known. Else `gap`, a time without a reading, may have been one. */
export function markSettling({ cores, readings }: Usage, started: number | null, gap: number): void {
  const soonAfter = (r: Reading, start: number) => r.at >= start && r.at - start < LEARN.settling
  const last = readings.at(-1)
  // What was before the first reading is not kept. While that one is new, there was a gap or nothing.
  let after = last && soonAfter(last, readings[0].at) ? readings[0].at : Infinity
  readings.forEach((r, i) => {
    if (i > 0 && r.at - readings[i - 1].at > gap) after = r.at
    if (started === null ? soonAfter(r, after) && (r.load ?? 0) > LEARN.farAbove * cores : soonAfter(r, started)) r.settling = true
  })
}

/** The summary with the readings in it. An hour that the readings still cover is counted anew; older rows stay
 * as they are. `readingsFor`: how long readings are kept. */
export function hoursOf(usage: Usage, readingsFor: number, now: number): Hour[] {
  const covered = hourOf(now - readingsFor) + HOUR
  const rows = new Map<string, Usage['readings']>()
  for (const r of usage.readings) {
    if (r.workers === null || r.settling || hourOf(r.at) < covered) continue
    const key = `${hourOf(r.at)} ${r.workers}`
    rows.set(key, [...(rows.get(key) ?? []), r])
  }
  const fresh = [...rows.values()].map((same): Hour => {
    const loads = same.flatMap((r) => (r.load === null ? [] : [r.load]))
    const busy = same.flatMap((r) => r.busy ?? [])
    return {
      at: hourOf(same[0].at),
      workers: same[0].workers ?? 0,
      readings: same.length,
      load: loads.length === same.length ? round(mean(loads), 2) : null,
      used: round(((1 - mean(same.map((r) => r.free))) * usage.total) / GB, 2),
      busy: busy.length > 0 ? round(mean(busy), 3) : null
    }
  })
  return [...usage.hours.filter((h) => h.at < covered && now - h.at < LEARN.keepFor), ...fresh]
}

/** The value in the middle, by weight. */
function median(rows: readonly { value: number; weight: number }[]): number {
  const sorted = [...rows].sort((a, b) => a.value - b.value)
  let left = sorted.reduce((sum, r) => sum + r.weight, 0) / 2
  for (const { value, weight } of sorted) if ((left -= weight) <= 0) return value
  return sorted[sorted.length - 1].value
}

/** `use`: what was in use in all in this hour while so many workers were open. `time`: for how long, and `weight`
 * the same, less for what is long ago. */
type Row = { at: number; workers: number; use: number; time: number; weight: number }

const weightOf = (rows: readonly Row[]) => rows.reduce((sum, r) => sum + r.weight, 0)
/** Whether no single hour decides what these say. */
function ofManyHours(rows: readonly Row[]): boolean {
  const hours = new Map<number, number>()
  for (const r of rows) hours.set(r.at, (hours.get(r.at) ?? 0) + r.weight)
  return Math.max(...hours.values()) <= LEARN.mostOfOne * weightOf(rows)
}

/** What the times with at least so many workers say, compared with those of at least so many less. Null: too little. */
function estimate(rows: readonly Row[], workers: number, [least, most]: readonly [number, number]): Learned | null {
  const busy = rows.filter((r) => r.workers >= workers)
  if (busy.reduce((sum, r) => sum + r.time, 0) < LEARN.leastTime || !ofManyHours(busy)) return null
  const within = (value: number) => Math.min(most, Math.max(least, value))
  const shared = median(busy.map((r) => ({ value: r.use / r.workers, weight: r.weight })))
  const by = new Map<number, Row[]>()
  for (const r of rows) by.set(r.workers, [...(by.get(r.workers) ?? []), r])
  const seen = [...by]
    .filter(([, same]) => weightOf(same) >= LEARN.leastEach && ofManyHours(same))
    .map(([workers, same]) => ({ workers, use: median(same.map((r) => ({ value: r.use, weight: r.weight }))), weight: weightOf(same) }))
    .sort((a, b) => a.workers - b.workers)
  const rises = seen.flatMap((few, i) =>
    seen
      .slice(i + 1)
      .filter((many) => many.workers >= LEARN.apart * few.workers && many.workers - few.workers >= workers)
      .map((many) => ({ value: (many.use - few.use) / (many.workers - few.workers), weight: Math.min(few.weight, many.weight) * (many.workers - few.workers) }))
  )
  const rise = rises.length > 0 ? median(rises) : 0
  // Nothing to compare, or it was busier without them: other work hides what they take.
  return rise > 0 && rise < shared ? { value: within(rise), how: 'compared' } : { value: within(shared), how: 'shared' }
}

function learn(rows: readonly Row[], start: number, limits: readonly [number, number]): Learned {
  const all = estimate(rows, 1, limits)
  if (!all) return { value: start, how: 'start' }
  if (all.value <= start) return all
  const many = estimate(rows, LEARN.forMore, limits)
  if (!many) return { value: start, how: 'few' }
  return many.value < all.value ? many : all
}

/** `every`: how long one reading stands for. */
export function takesOf(usage: Usage, every: number, now: number): Takes {
  const hours = usage.hours.filter((h) => now - h.at < LEARN.keepFor)
  const measured = hours.some((h) => typeof h.busy === 'number')
  /** The cores in use: what the processors really did, wherever some hours have that, as a load is another measure.
   * Else the load, but of an hour from before 0.20.0 only if it can't be of a start. */
  const inUse = (h: Hour): number | null => {
    if (measured) return typeof h.busy === 'number' ? h.busy * usage.cores : null
    return h.busy === undefined && (h.load ?? 0) > LEARN.farAbove * usage.cores ? null : h.load
  }
  const rows = (use: (h: Hour) => number | null) =>
    hours.flatMap((h): Row[] => {
      const [of, time] = [use(h), h.readings * every]
      return of === null ? [] : [{ at: h.at, workers: h.workers, use: of, time, weight: time * 0.5 ** (Math.max(0, now - h.at) / LEARN.halfLife) }]
    })
  const { start, startPart, limits } = LEARN
  const inMemory = rows((h) => h.used * GB)
  const ofCores = usage.readings.every((r) => r.load === null && r.busy === undefined) ? null : rows(inUse)
  const cores = ofCores && learn(ofCores, Math.min(start.cores, startPart.cores * usage.cores), limits.cores)
  const memory = learn(inMemory, Math.min(start.memory, startPart.memory * usage.total), limits.memory)
  const from = ofCores && cores && (isLearned(cores) || !isLearned(memory)) ? ofCores : inMemory
  const counts = from.map((r) => r.workers)
  return {
    cores,
    memory,
    learnedFrom: from.reduce((sum, r) => sum + r.time, 0),
    seen: counts.length > 0 ? { least: Math.min(...counts), most: Math.max(...counts) } : null
  }
}
