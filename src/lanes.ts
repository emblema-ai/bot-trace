// What the Timeline tab shows of the record (timeline.ts): the rounds of one chat on one line, the lines by item and the
// items by bot, all of it for the picked period, and the sums over it. Pure.
import { COUNTS, type Round, type RoundItem, type Span, type TimelineData } from './timeline'
import { byName } from './parts'
import { ALL } from './snapshot'
import { WHY, standsStill, type Group, type What, type Why } from './waits'
import { LONGEST_STEP } from './worktime'

/** One chat of a worker with all its rounds in the period. `rounds`: when each ran, with a line between them. */
export type Lane = {
  key: string
  bot: string | null
  mac: string
  title: string | null
  item: RoundItem | null
  /** How many items more it has than the one it stands with. */
  more: number
  from: number
  /** Null: it is still open. */
  to: number | null
  end: Round['end']
  /** Where it began, also before the period. */
  began: number
  rounds: { from: number; to: number }[]
  spans: Span[]
  /** What of the spans lies in the times that its server was read: the sums are of these. A rest also has a known start from
   * before the recording or in a gap, and work does not, so all of it would count the rests alone. */
  counted: Span[]
  still: number
}
export type Row = { key: string; item: RoundItem | null; lanes: Lane[]; still: number }
export type BotLanes = { bot: string | null; rows: Row[]; still: number; open: number; atWork: number }

export const lengthOf = (s: { from: number; to: number }): number => s.to - s.from

/** The part of a span between these two times; what was counted beside it goes by the part. */
function within(s: Span, from: number, to: number): Span | null {
  const cut = { ...s, from: Math.max(s.from, from), to: Math.min(s.to, to) }
  if (cut.to <= cut.from) return null
  const part = lengthOf(cut) / lengthOf(s)
  for (const k of COUNTS) cut[k] = s[k] * part
  return cut
}

type Times = readonly { from: number; to: number }[]

/** The parts of a span in the times that its server was read. What was true beside it was only seen then, so it stays whole,
 * but for the few minutes before a first reading that were counted with it. */
function countedIn(s: Span, seen: Times): Span[] {
  const parts = seen.map((t) => ({ from: Math.max(s.from, t.from), to: Math.min(s.to, t.to) })).filter((p) => p.to > p.from)
  const long = parts.reduce((sum, p) => sum + lengthOf(p), 0)
  const unseen = Math.min(long, Math.max(0, s.unseen - (lengthOf(s) - long)))
  const looked = lengthOf(s) - s.unseen
  const share = looked > 0 ? Math.min(1, (long - unseen) / looked) : 0
  return parts.map((p) => {
    const cut = { ...s, ...p }
    for (const k of COUNTS) cut[k] = ((k === 'unseen' ? unseen : s[k] * share) * lengthOf(p)) / long
    return cut
  })
}

/** By the name of a server: when it was read. Two of one name, as after it was added again, are one. */
export function seenBy(d: TimelineData): Map<string, { from: number; to: number }[]> {
  const by = new Map<string, { from: number; to: number }[]>()
  for (const { mac, from, to } of [...d.seen].sort((a, b) => a.from - b.from)) {
    const times = by.get(mac) ?? []
    by.set(mac, times)
    const last = times.at(-1)
    if (last && from <= last.to) last.to = Math.max(last.to, to)
    else times.push({ from, to })
  }
  return by
}

const timeIn = (spans: readonly Span[], is: (what: What) => boolean): number => spans.reduce((sum, s) => sum + (is(s.what) ? lengthOf(s) : 0), 0)

/** The rounds that the server and the bot of the filter leave, by chat. A chat that worked for two bots has a lane with each. */
export function lanesOf(d: TimelineData, only: { mac: string; bot: string }): Lane[] {
  const by = new Map<string, Round[]>()
  const seen = seenBy(d)
  for (const r of d.rounds) {
    if ((only.mac !== ALL && r.mac !== only.mac) || (only.bot !== ALL && r.bot !== only.bot) || r.from >= d.at || (r.to ?? d.at) <= d.from) continue
    const key = `${r.bot ?? ''} ${r.key}`
    by.set(key, [...(by.get(key) ?? []), r])
  }
  return [...by].map(([key, rounds]): Lane => {
    rounds.sort((a, b) => a.from - b.from)
    const last = rounds.reduce((a, b) => ((b.to ?? Infinity) >= (a.to ?? Infinity) ? b : a))
    const items = new Map(rounds.flatMap((r) => (r.item ? [[r.item.key, r.item] as const] : [])))
    const [first] = items.values()
    const spans = rounds.flatMap((r) => r.spans.flatMap((s) => within(s, d.from, d.at) ?? []))
    const counted = rounds.flatMap((r) => r.spans.flatMap((s) => countedIn(s, seen.get(r.mac) ?? [])).flatMap((s) => within(s, d.from, d.at) ?? []))
    const runs: Lane['rounds'] = []
    for (const r of rounds) {
      const run = { from: Math.max(d.from, r.from), to: Math.min(d.at, r.to ?? d.at) }
      const before = runs.at(-1)
      if (before && run.from <= before.to) before.to = Math.max(before.to, run.to)
      else if (run.to > run.from) runs.push(run)
    }
    return {
      key,
      bot: last.bot,
      mac: last.mac,
      title: last.title ?? rounds.find((r) => r.title !== null)?.title ?? null,
      item: first ?? null,
      more: Math.max(items.size - 1, ...rounds.map((r) => r.more)),
      from: runs[0]?.from ?? d.from,
      to: last.to,
      end: last.end,
      began: rounds[0].from,
      rounds: runs,
      spans,
      counted,
      still: timeIn(spans, standsStill)
    }
  })
}

/** By bot, and by item: those that stood still longest are first, as they are what one looks for. `why`: the time for that reason
 * alone counts, and who never waited for it is left out. */
export function rowsByBot(lanes: readonly Lane[], of: { why: What | null; over: number }): BotLanes[] {
  const stood = (l: Lane) => (of.why === null ? l.still : timeIn(l.spans, (w) => w === of.why))
  const bots = new Map<string | null, Map<string, Row>>()
  for (const l of lanes) {
    const still = stood(l)
    if (still < of.over || (of.why !== null && still === 0)) continue
    const rows = bots.get(l.bot) ?? new Map<string, Row>()
    bots.set(l.bot, rows)
    const key = l.item ? `item ${l.item.key}` : `worker ${l.key}`
    const row = rows.get(key) ?? { key, item: l.item, lanes: [], still: 0 }
    rows.set(key, row)
    row.lanes.push(l)
    row.still += still
  }
  const longest = (a: { still: number }, b: { still: number }) => b.still - a.still
  return [...bots]
    .map(([bot, rows]) => {
      const all = [...rows.values()]
      for (const r of all) r.lanes.sort((a, b) => a.from - b.from)
      const open = all.flatMap((r) => r.lanes).filter((l) => l.to === null)
      return {
        bot,
        rows: all.sort((a, b) => longest(a, b) || a.lanes[0].from - b.lanes[0].from),
        still: all.reduce((sum, r) => sum + r.still, 0),
        open: open.length,
        atWork: open.filter((l) => l.spans.length > 0 && !standsStill(l.spans.at(-1)!.what)).length
      }
    })
    .sort((a, b) => longest(a, b) || Number(a.bot === null) - Number(b.bot === null) || byName(a.bot ?? '', b.bot ?? ''))
}

/** All that was recorded in the period, added up; what was before the recording or in a gap is in none of it. In ms. */
export type Sums = {
  all: number
  work: number
  command: number
  /** Of the commands: while the checks of the worker's own pull request ran. */
  checks: number
  still: number
  /** Whom they waited for, the longest first, and the reasons in each. */
  groups: { group: Group; ms: number; why: { what: Why; ms: number }[] }[]
  /** Of the time that they waited for their bot, as far as anybody looked: what was true beside it. */
  beside: { all: number; seen: number; rest: number; work: number; paused: number; peer: number; checks: number }
}

export function sumsOf(lanes: readonly Lane[]): Sums {
  const spans = lanes.flatMap((l) => l.counted)
  const by = new Map<Why, number>()
  for (const s of spans) if (standsStill(s.what)) by.set(s.what, (by.get(s.what) ?? 0) + lengthOf(s))
  const longest = (a: { ms: number }, b: { ms: number }) => b.ms - a.ms
  const why = [...by].map(([what, ms]) => ({ what, ms })).sort(longest)
  const bots = spans.filter((s) => standsStill(s.what) && WHY[s.what].group === 'bot')
  const sum = (of: readonly Span[], value: (s: Span) => number) => of.reduce((all, s) => all + value(s), 0)
  const all = sum(bots, lengthOf)
  return {
    all: sum(spans, lengthOf),
    work: timeIn(spans, (w) => w === 'work'),
    command: timeIn(spans, (w) => w === 'command'),
    checks: sum(spans.filter((s) => s.what === 'command'), (s) => s.checks),
    still: timeIn(spans, standsStill),
    groups: [...new Set(why.map((w) => WHY[w.what].group))]
      .map((group) => {
        const own = why.filter((w) => WHY[w.what].group === group)
        return { group, ms: own.reduce((all, w) => all + w.ms, 0), why: own }
      })
      .sort(longest),
    beside: { all, seen: all - sum(bots, (s) => s.unseen), rest: sum(bots, (s) => s.rest), work: sum(bots, (s) => s.work), paused: sum(bots, (s) => s.paused), peer: sum(bots, (s) => s.peer), checks: sum(bots, (s) => s.checks) }
  }
}

/** The open workers whose server was read just now, and those of them that stand still. */
export function nowOf(lanes: readonly Lane[], at: number): { open: Lane[]; still: Lane[] } {
  const open = lanes.filter((l) => l.to === null && at - (l.spans.at(-1)?.to ?? 0) <= LONGEST_STEP)
  return { open, still: open.filter((l) => standsStill(l.spans.at(-1)!.what)) }
}

/** How many workers were in each state, in each of `n` parts of the period. `blank`: open, and nobody recorded what they did. */
export type Crowd = Record<'work' | 'command' | 'still' | 'blank', number>
export function crowdOf(lanes: readonly Lane[], from: number, to: number, n: number): Crowd[] {
  const step = (to - from) / n
  return Array.from({ length: n }, (_, i) => {
    const at = from + (i + 0.5) * step
    const isIn = (s: { from: number; to: number }) => s.from <= at && s.to > at
    const crowd: Crowd = { work: 0, command: 0, still: 0, blank: 0 }
    for (const l of lanes) {
      if (!l.rounds.some(isIn)) continue
      const what = l.spans.find(isIn)?.what
      crowd[what === undefined ? 'blank' : what === 'work' || what === 'command' ? what : 'still']++
    }
    return crowd
  })
}
