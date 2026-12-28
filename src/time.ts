// The Working time layout: the Circle (circle.ts), where the area of a bot is how long it worked in the picked
// period: its own chats and all its workers together, on every server (worktime.ts). The places are those of the
// Circle, so a bot that worked much more than the others only gets as big as there is room, and all the others
// are smaller by as much. The busiest say their time beside their name; the rest steps back (LAYOUT_CSS).
import { layoutCircle, leastWidth, widthAfter, type Spot } from './circle'
import { badgeAt, graphSvg, type DrawOptions, type Graph, type Layout } from './graph'
import { HOUR, WINDOWS, type Window } from './model'
import { hhmm } from './parts'
import type { Ring } from './ring'
import type { WorkTimes, Worked } from './worktime'

const MINUTE = 60_000

/** "35m", "5h 20m", "26h 5m": in hours, as the time of workers side by side is no time of the clock. */
export function hours(ms: number): string {
  const m = Math.round(ms / MINUTE)
  if (m < 1) return ms > 0 ? 'under a minute' : '0m'
  if (m < 60) return `${m}m`
  return m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60}h`
}

/** As it stands beside a name: from 10 hours on without the minutes, which the tooltip has. */
const shortHours = (ms: number) => (ms >= 10 * HOUR ? `${Math.round(ms / HOUR)}h` : hours(ms))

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

/** The line over the drawing: what keeps the times from being those of the whole period. Empty: nothing. */
export function timeNote(times: WorkTimes | null, period: Window, now: number): string {
  if (!times) return 'Working time is not counted yet: the first numbers come in a minute or two.'
  const [longest] = notRead(times, period)
  return [countedSince(times, period, now), longest && `${hours(longest.ms)} not counted, see Explain`].filter(Boolean).join(' · ')
}

// ---------------------------------------------------------------------------------------------
// The sizes

/** The radius of a bot that did not work, or next to nothing. */
export const LEAST_R = 4.5
/** The biggest one, by the width of the panel: beside it there is still room for its name. */
const mostR = (width: number) => Math.min(30, Math.max(20, width / 18))
/** A busiest bot with less than this is not drawn at full size: soon after the start nobody worked much. */
const FULL_FROM = HOUR
/** A name keeps this much room beside its bot, or what it needs in two lines. */
const LEAST_NAME = 52
/** The time is said of this many bots at most, and of none with less than this part of the longest. */
const SAID = 6
const SAID_FROM = 0.1

type Round = { x: number; y: number; r: number }
/** What of a bot must stay clear of others. A row of live dots counts by its middle: it can move aside. */
const roundOf = ({ x, y, r, node }: Spot): Round[] => [
  { x, y, r: r + (node.stuck > 0 || node.idle ? 5.5 : 1.5) },
  ...(node.needsYou > 0 ? [{ x: x + badgeAt(r), y: y - badgeAt(r), r: 9 }] : []),
  ...(node.live.length > 0 ? [{ x, y: y + r + 6, r: 4 }] : [])
]

/** Whether every bot is clear of the others and of You, and its name still has room. */
function allClear(spots: readonly Spot[], room: { width: number; youR: number }): boolean {
  const rounds = spots.map(roundOf)
  const meet = (a: readonly Round[], b: readonly Round[]) => a.some((p) => b.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < p.r + q.r + 1))
  const you: Round[] = [{ x: 0, y: 0, r: room.youR + 6 }]
  return spots.every((s, i) => {
    // Straight over or under You a name stands in the middle and has the whole width.
    const beside = room.width / 2 - Math.abs(s.x) - Math.abs(s.nx) * (s.r + 12) - 4
    const least = Math.max(Math.min(LEAST_NAME, leastWidth(s.node.label)), widthAfter(s.after))
    if (Math.abs(s.nx) > 0.02 && s.r > LEAST_R && beside < least) return false
    return !meet(rounds[i], you) && rounds.every((other, j) => j <= i || !meet(rounds[i], other))
  })
}

/** Makes the area of each bot as its time, by one measure for all: the biggest at which nothing covers anything. */
function resize(spots: readonly Spot[], timeOf: (s: Spot) => number, room: { width: number; youR: number }): void {
  const longest = Math.max(FULL_FROM, ...spots.map(timeOf))
  const fits = (biggest: number) => {
    for (const s of spots) s.r = Math.round(10 * Math.max(LEAST_R, biggest * Math.sqrt(timeOf(s) / longest))) / 10
    return allClear(spots, room)
  }
  let [low, high] = [LEAST_R, mostR(room.width)]
  if (fits(high)) return
  for (let turn = 0; turn < 8; turn++) {
    const middle = (low + high) / 2
    if (fits(middle)) low = middle
    else high = middle
  }
  fits(low)
}

type Times = ReadonlyMap<string | null, BotTime> | null

export function layoutTime(g: Graph, width: number, ring: Ring, times: Times): Layout {
  const timeOf = (id: string) => times?.get(id)?.all ?? 0
  const bots = g.nodes.filter((n) => n.kind === 'bot' && timeOf(n.id) > 0).sort((a, b) => timeOf(b.id) - timeOf(a.id))
  const said = new Set(bots.slice(0, SAID).filter((n) => timeOf(n.id) >= SAID_FROM * timeOf(bots[0].id)).map((n) => n.id))
  const layout = layoutCircle(g, width, ring, (spots, room) => {
    for (const s of spots) if (said.has(s.node.id)) s.after = shortHours(timeOf(s.node.id))
    resize(spots, (s) => timeOf(s.node.id), room)
  })
  for (const n of g.nodes) {
    const p = layout.nodes.get(n.id)
    if (!p || n.kind === 'you') continue
    const time = times?.get(n.id)
    p.as = `${said.has(n.id) ? 'busy' : time ? 'some' : 'none'}${n.needsYou > 0 ? ' asks' : ''}`
    if (times) p.note = time ? `worked ${hours(time.all)}: ${partsOf(time)}` : 'no work counted'
  }
  return { ...layout, name: 'time', thickness: 0.5 }
}

export const drawTime = (g: Graph, opts: DrawOptions & { width: number; ring: () => Ring; times?: Times }): string => graphSvg(g, layoutTime(g, opts.width, opts.ring(), opts.times ?? null), opts)
