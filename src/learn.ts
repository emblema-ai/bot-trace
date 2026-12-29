// What one open worker takes on a computer, learned from that computer's own readings. Nothing tells it
// directly: a load is of everything that runs there. So times with few and with many workers are compared:
// what the load rises by is the workers', and what stays is everything else. As the number can stay the same
// for hours, a short summary of each hour is kept for a week. Medians throughout, so that no single peak
// and no odd hour moves it. Pure.
import { HOUR, type Hour, type Usage } from './model'

const GB = 2 ** 30
const MINUTE = 60_000
const DAY = 24 * HOUR

export const LEARN = {
  /** The summary of an hour is kept this long, and after each half-life it counts half as much. */
  keepFor: 7 * DAY,
  halfLife: 2 * DAY,
  /** A computer that has just been started is busy with itself for so long. */
  settling: 30 * MINUTE,
  /** Until a worker was open for so long in all, the start value counts. */
  leastTime: 2 * HOUR,
  /** Two numbers of workers are compared if each was there for so long, and one is so many times the other:
   * between 9 and 10 workers the rest of the load says more than the tenth. */
  leastEach: HOUR,
  apart: 1.5,
  /** One worker, in cores and in bytes, before anything is learned: at most this part of the computer. */
  start: { cores: 2, memory: 8 * GB },
  startPart: { cores: 1 / 2, memory: 1 / 4 },
  /** What is learned stays between these. */
  limits: { cores: [0.5, 8], memory: [1 * GB, 16 * GB] }
} as const

/** `compared`: from times with few and with many workers, so it is about this. `shared`: all that is in use
 * divided by the workers, as nothing could be compared, so it is at most this. `start`: not learned yet. */
export type Learned = { value: number; how: 'compared' | 'shared' | 'start' }
/** What one worker takes: `cores` of the processor (null where the load cannot be measured) and `memory` in
 * bytes. `learnedFrom`: how long it was measured for that, in ms, and the numbers of workers seen meanwhile. */
export type Takes = { cores: Learned | null; memory: Learned; learnedFrom: number; seen: { least: number; most: number } | null }

const hourOf = (at: number) => Math.floor(at / HOUR) * HOUR
const mean = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length
const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits

/** The summary with the readings in it. An hour that the readings still cover is counted anew; older rows stay
 * as they are. `readingsFor`: how long readings are kept. */
export function hoursOf(usage: Usage, readingsFor: number, now: number): Hour[] {
  const covered = hourOf(now - readingsFor) + HOUR
  const rows = new Map<string, Usage['readings']>()
  for (const r of usage.readings) {
    if (r.workers === null || hourOf(r.at) < covered) continue
    const key = `${hourOf(r.at)} ${r.workers}`
    rows.set(key, [...(rows.get(key) ?? []), r])
  }
  const fresh = [...rows.values()].map((same): Hour => {
    const loads = same.flatMap((r) => (r.load === null ? [] : [r.load]))
    return { at: hourOf(same[0].at), workers: same[0].workers ?? 0, readings: same.length, load: loads.length === same.length ? round(mean(loads), 2) : null, used: round(((1 - mean(same.map((r) => r.free))) * usage.total) / GB, 2) }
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

/** `use`: what was in use in all while so many workers were open. `time`: for how long, and `weight` the same,
 * less for what is long ago. */
type Row = { workers: number; use: number; time: number; weight: number }

function learn(rows: readonly Row[], start: number, [least, most]: readonly [number, number]): Learned {
  const busy = rows.filter((r) => r.workers > 0)
  if (busy.reduce((sum, r) => sum + r.time, 0) < LEARN.leastTime) return { value: start, how: 'start' }
  const within = (value: number) => Math.min(most, Math.max(least, value))
  const shared = median(busy.map((r) => ({ value: r.use / r.workers, weight: r.weight })))
  const by = new Map<number, Row[]>()
  for (const r of rows) by.set(r.workers, [...(by.get(r.workers) ?? []), r])
  const seen = [...by]
    .map(([workers, same]) => ({ workers, use: median(same.map((r) => ({ value: r.use, weight: r.weight }))), weight: same.reduce((sum, r) => sum + r.weight, 0) }))
    .filter((s) => s.weight >= LEARN.leastEach)
    .sort((a, b) => a.workers - b.workers)
  const rises = seen.flatMap((few, i) =>
    seen
      .slice(i + 1)
      .filter((many) => many.workers >= LEARN.apart * few.workers)
      .map((many) => ({ value: (many.use - few.use) / (many.workers - few.workers), weight: Math.min(few.weight, many.weight) * (many.workers - few.workers) }))
  )
  const rise = rises.length > 0 ? median(rises) : 0
  // Nothing to compare, or it was busier without them: other work hides what they take.
  return rise > 0 && rise < shared ? { value: within(rise), how: 'compared' } : { value: within(shared), how: 'shared' }
}

/** `every`: how long one reading stands for. */
export function takesOf(usage: Usage, every: number, now: number): Takes {
  const hours = usage.hours.filter((h) => now - h.at < LEARN.keepFor)
  const rows = (use: (h: Hour) => number | null) =>
    hours.flatMap((h): Row[] => {
      const [of, time] = [use(h), h.readings * every]
      return of === null ? [] : [{ workers: h.workers, use: of, time, weight: time * 0.5 ** (Math.max(0, now - h.at) / LEARN.halfLife) }]
    })
  const { start, startPart, limits } = LEARN
  const memory = learn(rows((h) => h.used * GB), Math.min(start.memory, startPart.memory * usage.total), limits.memory)
  const counts = hours.map((h) => h.workers)
  return {
    cores: usage.readings.every((r) => r.load === null) ? null : learn(rows((h) => h.load), Math.min(start.cores, startPart.cores * usage.cores), limits.cores),
    memory,
    learnedFrom: hours.reduce((sum, h) => sum + h.readings * every, 0),
    seen: counts.length > 0 ? { least: Math.min(...counts), most: Math.max(...counts) } : null
  }
}
