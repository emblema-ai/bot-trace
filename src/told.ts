// What a device tells the others about itself. How busy its processors really are, and what one worker takes there as
// learned from that, only the device itself can measure: Orca reports neither, and the load looks several times busier.
// So each Bot Trace writes one line of numbers about its own device into its own log, each time it has measured, and
// the others read that log with `orca plugin logs`. The device goes by its own line too: so all have the same numbers,
// down to the last digit. A line has numbers and the fixed names of them, and nothing of anybody. Pure.
//
//   device v1 {"readings":3,"busy":0.47,"load":31.2,"free":0.412,"workers":8.67,"cores":[1.42,0],"memory":[3.25,0],"hours":118,"seen":[0,14,0]}
//
// `v1` changes only if a number gets another meaning. One that is added does not change it: older ones leave it out.
import type { Learned, Takes } from './learn'
import { HOUR } from './model'

const GB = 2 ** 30

/** What is in use on a device, the mean of its readings of the last minutes: the part of the time in which its processors
 * worked (null: not known), its load (null: it has none), the part of its memory that is free, and as many workers as
 * all of this has in it. `readings`: of how many it is the mean. */
export type Average = { readings: number; busy: number | null; load: number | null; free: number; workers: number }
export type Own = { average: Average; takes: Takes }
/** A line with the time it was written, by the clock of the computer that read it. */
export type Told = { at: number; line: string }

const VERSION = 1
const LINE = /^device v(\d{1,6}) (.*)$/
/** In the line each is its place here. */
const HOW: readonly Learned['how'][] = ['compared', 'shared', 'start', 'few']
const WHICH = ['at work', 'open'] as const

const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits
const learned = ({ value, how }: Learned, unit = 1) => [round(value / unit, 3), HOW.indexOf(how)]

export function lineOf({ average: a, takes: t }: Own): string {
  return `device v${VERSION} ${JSON.stringify({
    readings: a.readings,
    busy: a.busy === null ? null : round(a.busy, 3),
    load: a.load === null ? null : round(a.load, 2),
    free: round(a.free, 4),
    workers: round(a.workers, 2),
    cores: t.cores && learned(t.cores),
    memory: learned(t.memory, GB),
    hours: round(t.learnedFrom / HOUR, 1),
    seen: t.seen && [t.seen.least, t.seen.most, WHICH.indexOf(t.seen.which)]
  })}`
}

const within = (v: unknown, least: number, most: number): v is number => typeof v === 'number' && v >= least && v <= most
const isPlace = (v: unknown, of: readonly unknown[]): v is number => within(v, 0, of.length - 1) && Number.isInteger(v)
const learnedOf = (v: unknown, most: number): Learned | null => (Array.isArray(v) && within(v[0], 0.01, most) && isPlace(v[1], HOW) ? { value: v[0], how: HOW[v[1]] } : null)

/** What a line says. It can come from any version, or from a Bot Trace that somebody changed: one number that is missing
 * or can't be is `broken`, and `newer` has another meaning. */
export function ownOf(line: string): Own | 'broken' | 'newer' {
  const [, version, json] = LINE.exec(line) ?? []
  if (Number(version) > VERSION) return 'newer'
  let v: Record<string, unknown>
  try {
    v = Object(JSON.parse(json))
  } catch {
    return 'broken'
  }
  const { readings, busy, load, free, workers, hours, seen } = v
  const [cores, memory] = [learnedOf(v.cores, 1000), learnedOf(v.memory, 10_000)]
  const isSeen = seen === null || (Array.isArray(seen) && within(seen[0], 0, 10_000) && within(seen[1], seen[0], 10_000) && isPlace(seen[2], WHICH))
  if (!within(readings, 1, 1000) || !(busy === null || within(busy, 0, 1)) || !(load === null || within(load, 0, 1e6)) || !within(free, 0, 1) || !within(workers, 0, 10_000)) return 'broken'
  if ((v.cores !== null && !cores) || !memory || !within(hours, 0, 1e5) || !isSeen) return 'broken'
  return {
    average: { readings, busy, load, free, workers },
    takes: { cores, memory: { ...memory, value: memory.value * GB }, learnedFrom: hours * HOUR, seen: seen === null ? null : { least: seen[0], most: seen[1], which: WHICH[seen[2]] } }
  }
}

/** The last of these lines of a log, the oldest first, that this version understands; or else the last of a newer one.
 * A device that was updated has older lines too: they don't hide that. */
export function lastTold(rows: readonly Record<string, unknown>[]): Told | null {
  const told = rows.flatMap(({ ts, line }) => (typeof ts === 'number' && typeof line === 'string' && LINE.test(line) ? [{ at: ts, line }] : []))
  const [any, known] = [told.at(-1), told.filter(({ line }) => ownOf(line) !== 'newer').at(-1)]
  // A newer Bot Trace may write both lines, one after the other.
  return (known && any && any.at - known.at < 60_000 ? known : any) ?? null
}
