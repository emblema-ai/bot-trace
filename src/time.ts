// How long each bot worked in the picked period: its own chats and all its workers together, on every server
// (worktime.ts). In words, and as the ring that the Circle (circle.ts) draws round each bot, with a dot in it.
import type { Placed } from './graph'
import { HOUR, WINDOWS, type Window } from './model'
import { hhmm } from './parts'
import type { WorkTimes, Worked } from './worktime'

const MINUTE = 60_000

/** "35m", "5h 20m", "26h 5m": in hours, as the time of workers side by side is no time of the clock. */
export function hours(ms: number): string {
  const m = Math.round(ms / MINUTE)
  if (m < 1) return ms > 0 ? 'under a minute' : '0m'
  if (m < 60) return `${m}m`
  return m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60}h`
}

/** As it stands beside a name: from 10 hours on without the minutes, which the tooltip has. And as "5.3h", for
 * where a narrow panel has no room for "5h 20m". */
export const shortHours = (ms: number): string[] => {
  if (ms >= 10 * HOUR) return [`${Math.round(ms / HOUR)}h`]
  return ms >= HOUR ? [hours(ms), `${Math.round((10 * ms) / HOUR) / 10}h`] : [hours(ms)]
}

/** How long one bot worked in a period, all of it in whole minutes, so that the parts add up. */
export type BotTime = Worked & { all: number; servers: { server: string; all: number }[] }

const minutes = (ms: number) => Math.round(ms / MINUTE) * MINUTE

/** The time of each bot in the period; under null that of the workers whose bot is not known. */
export function timeByBot(times: WorkTimes | null, period: Window): Map<string | null, BotTime> {
  const by = new Map<string | null, BotTime>()
  for (const row of times?.bots ?? []) {
    const [own, workers] = [minutes(row.in[period].own), minutes(row.in[period].workers)]
    if (own + workers === 0) continue
    const of = by.get(row.bot) ?? { own: 0, workers: 0, all: 0, servers: [] }
    by.set(row.bot, { own: of.own + own, workers: of.workers + workers, all: of.all + own + workers, servers: [...of.servers, { server: row.server, all: own + workers }].sort((a, b) => b.all - a.all) })
  }
  return by
}

/** "1h 10m in its own chats, 4h 10m by its workers". */
export const partsOf = (t: Worked) => [t.own > 0 ? `${hours(t.own)} in its own chats` : '', t.workers > 0 ? `${hours(t.workers)} by its workers` : ''].filter(Boolean).join(', ')

/** Since when it is counted, while that is not the whole period; null when it is. */
export const countedSince = (times: WorkTimes, period: Window, now: number): string | null => (times.since > now - WINDOWS[period] ? `Counted since ${hhmm(times.since, now)} UTC` : null)

/** What is not read for longer than this in a period is worth a word. */
const WORTH_A_WORD = 15 * MINUTE

/** How long each server was not read, so nothing on it counts: only what is worth a word, the longest first. */
export const notRead = (times: WorkTimes, period: Window): { server: string; ms: number }[] =>
  times.notRead.map((n) => ({ server: n.server, ms: n.in[period] })).filter((n) => n.ms >= WORTH_A_WORD).sort((a, b) => b.ms - a.ms)

/** The line over the drawing: what keeps the times from being those of the whole period. Empty: nothing. Who has
 * just installed the plugin sees empty rings, so it says what they are for. */
export function timeNote(times: WorkTimes | null, period: Window, now: number): string {
  if (!times) return 'The rings fill up with the time each bot works. First numbers in a minute or two.'
  const since = countedSince(times, period, now)
  const [longest] = notRead(times, period)
  return [since && `The rings show the time each bot worked. ${since}`, longest && `${hours(longest.ms)} of working time not counted, see Explain`].filter(Boolean).join(' · ')
}

// ---------------------------------------------------------------------------------------------
// The dot and its ring

/** A full ring is at least this much: soon after the start nobody worked much. */
export const FULL_FROM = HOUR
/** Less than this part of a full ring is as good as no work, and what is more fills at least a part one can see. */
const COUNTS_FROM = 0.005
const LEAST_PART = 0.03

/** How much of its ring a time fills, from 0 to 1. `longest`: the time of the bot that worked most. */
export function partOf(time: number, longest: number): number {
  const part = time / Math.max(FULL_FROM, longest)
  return part < COUNTS_FROM ? 0 : Math.max(LEAST_PART, part)
}

const n2 = (n: number) => Math.round(n * 100) / 100

/**
 * The dot of a bot with a stuck worker: red, with a white bar. Red alone is too near to the colours of some servers,
 * and to more of them for who sees red and green badly.
 */
export function stuckDot(x: number, y: number, r: number): string {
  const half = r * 0.56
  return `<circle class="time-dot stuck" cx="${n2(x)}" cy="${n2(y)}" r="${n2(r)}"/><path class="time-bar" d="M${n2(x - half)},${n2(y)}H${n2(x + half)}" stroke-width="${n2(r * 0.38)}"/>`
}

/**
 * A dot in a ring that is full, clockwise from the top, up to `part`. The outer edge of the ring is `r` from the
 * middle. Under both lies the background, so that no line shows between them. `stuck`: the dot says so.
 */
export function timeDot({ x, y, r }: Pick<Placed, 'x' | 'y' | 'r'>, part: number, stuck = false): string {
  // Drawn for a radius of 10.5: a ring 3.2 wide, and a dot 5.6 smaller than its edge.
  const wide = n2((r * 3.2) / 10.5)
  const middle = r - wide / 2
  const circle = (cls: string, radius: number, more = '') => `<circle class="${cls}" cx="${n2(x)}" cy="${n2(y)}" r="${n2(radius)}"${more}/>`
  const stroke = ` stroke-width="${wide}"`
  const angle = part * 2 * Math.PI
  const end = `${n2(x + middle * Math.sin(angle))},${n2(y - middle * Math.cos(angle))}`
  const full =
    part <= 0 ? '' : part >= 0.999 ? circle('time-ring', middle, stroke) : `<path class="time-ring" d="M${n2(x)},${n2(y - middle)} A${n2(middle)},${n2(middle)} 0 ${part > 0.5 ? 1 : 0} 1 ${end}"${stroke}/>`
  const dot = (r * 4.9) / 10.5
  return circle('time-back', r + 1) + circle('time-rest', middle, stroke) + full + (stuck ? stuckDot(x, y, dot) : circle('time-dot', dot))
}

/** The badge of a bot that needs you takes the place of its dot, inside the ring: beside it, it would lie on the
 * start of the ring, and a bot that worked little would look like one that did not work. It is only a little larger
 * than the dot, so that the edge of the ring stays clear of it too. */
export const badgeIn = (r: number) => n2((r * 5.6) / 10.5)
