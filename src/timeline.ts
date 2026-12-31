// What every worker did over the last 3 days, for the Timeline tab. Nothing in Orca keeps that, so Bot Trace writes it
// down itself, once a minute, from the rules in waits.ts:
//   A round     One piece of work of one worker, from its start to its end. A follow-up in the same chat is a new round
//               with the same key, so the tab draws them on one line.
//   A span      What it did from one time to another. Where Orca says when a state began, the span begins there, not at
//               the reading; it ends to about a minute.
//   No span     Not recorded: Orca was closed, the computer slept, a server did not answer, or it was before Bot Trace
//               began to write this down. Then only the start and the end of a round are known, which other lists have.
// Kept are 3 days, and less if that is too much: the oldest goes first. Pure: the worker keeps it (store.ts).
import { HOUR, type HostData, type Model, type WorkLists } from './model'
import { jsonBytes } from './pieces'
import { WHATS, doneButOpen, knownWork, standsStill, waitsForBot, workersNow, type End, type What, type WorkerNow } from './waits'
import { LONGEST_STEP } from './worktime'

export const TIMELINE_KEEP = 3 * 24 * HOUR
/** The periods the tab offers, in hours. */
export const TIMELINE_HOURS = [3, 8, 24, 72] as const
/** The start of a state moves a little, as clocks are measured anew. */
const SLACK = 60_000

/** `rest`, `work`, `paused`, `peer`, `checks`: for how long of it, in ms, the bot's own chats rested and worked, the bot was
 * paused in Orca, another worker of the item was at work, and the checks of its pull request ran. `unseen`: for how long nobody looked at these. */
export type Span = { from: number; to: number; what: What; words: string | null; tool: string | null; until: number | null; rest: number; work: number; paused: number; peer: number; checks: number; unseen: number }
/** What is counted beside a span, in ms. */
export const COUNTS = ['rest', 'work', 'paused', 'peer', 'checks', 'unseen'] as const
export type RoundItem = { key: string; number: number; title: string }
/** `to` null: it is open. `end` null, with a time: it goes on in the next piece. `mac`: the Orca it runs on, in the
 * record by a key that stays the same, and for the panel by its name. */
export type Round = {
  key: string
  dispatch: string
  bot: string | null
  mac: string
  title: string | null
  item: RoundItem | null
  more: number
  from: number
  to: number | null
  end: End | null
  spans: Span[]
}

export type Timeline = {
  /** When the recording began. */
  since: number
  /** By `local` or the id of the server: its last name, as this Orca gets another one once a server names it, when it was
   * last read, and when it was read first. */
  servers: Map<string, { name: string; readAt: number; since: number }>
  gaps: { mac: string; from: number; to: number }[]
  /** By dispatch. */
  open: Map<string, Round>
  /** The rounds that are over, in the order they ended, in chunks of about CHUNK_BYTES: only the last one still changes. */
  chunks: { id: number; rounds: Round[] }[]
  /** When a pull request of an item was merged, as the readings showed it, and those that were open last. */
  merged: { at: number; item: string; number: number }[]
  prs: Set<string>
  /** Before this the oldest rounds are gone, as there was too much to keep. */
  cut: number | null
  /** The starts and ends of what ran before were looked up once. */
  older: boolean
  /** The workers that are done while their chat is still open, at the last reading. Not stored. */
  done: { mac: string; workers: number }[]
}

export const newTimeline = (since: number): Timeline => ({ since, servers: new Map(), gaps: [], open: new Map(), chunks: [], merged: [], prs: new Set(), cut: null, older: false, done: [] })

// ---------------------------------------------------------------------------------------------
// Writing it down

/** For the seconds that are counted beside a span, at most so many before a first reading. */
const BESIDE_FROM = LONGEST_STEP + 60_000

const spanOf = (w: WorkerNow, what: What, from: number, to: number): Span => ({ from, to, what, words: what === 'command' ? w.words : null, tool: what === 'command' ? w.tool : null, until: w.until, rest: 0, work: 0, paused: 0, peer: 0, checks: 0, unseen: to - from })

/** Ends the spans at `at`, and drops those that began later. */
function cutAt(round: Round, at: number): void {
  while (round.spans.length > 0 && round.spans.at(-1)!.from >= at) round.spans.pop()
  const last = round.spans.at(-1)
  if (last && last.to > at) {
    const part = (at - last.from) / (last.to - last.from)
    for (const k of COUNTS) last[k] = Math.round(last[k] * part)
    last.to = at
  }
}

/** The spans of the rest a worker is in now, the oldest first: those that follow each other and began since then. */
function thisRest(round: Round, since: number): Span[] {
  const out: Span[] = []
  for (const s of [...round.spans].reverse()) {
    if (!standsStill(s.what) || s.from < since - SLACK || (out[0] && out[0].from - s.to > SLACK)) break
    out.unshift(s)
  }
  return out
}

/** Where the new state begins, when it is not the one of the last span. `before`: the reading before, if it was at most a few minutes ago. */
function startOf(round: Round, w: WorkerNow, what: What, before: number | null, now: number): number {
  const end = round.spans.at(-1)?.to
  // Where Orca does not say it and nobody looked, only that it is so now is known.
  const since = Math.min(now, w.since ?? (before === null ? now : (end ?? before)))
  // The start of the work says nothing of a command that ran in the middle of it.
  if (what === 'work') return Math.max(end ?? since, since)
  if (what === 'command') return since
  const rest = thisRest(round, since)
  const last = rest.at(-1)
  if (w.from !== null) return Math.min(now, Math.max(since, w.from))
  if (!last) return since
  // What stopped it is known a moment later than that it stands still: that was the reason from the start.
  const open = (s: Span) => waitsForBot(s.what) || s.what === 'unknown'
  if (what === 'stopped' || what === 'error' || what === 'limit') return rest.find((_, i) => rest.slice(i).every(open))?.from ?? last.to
  return open(last) && last.to - last.from < LONGEST_STEP ? last.from : last.to
}

/** Adds what a worker does now to its round. `before`: when it was read last, null if that is too long ago. */
function add(round: Round, w: WorkerNow, before: number | null, now: number): void {
  if (w.what === null) return
  const last = round.spans.at(-1)
  const since = w.since === null ? null : Math.min(now, w.since)
  /** It was in this state all the time, also while nobody looked. */
  const held = last !== undefined && since !== null && since <= last.to + SLACK
  const goesOn =
    last?.what === w.what &&
    (before !== null || held) &&
    // Another rest or another command is another span; work goes on over a rest too short to be seen.
    (w.what === 'work' || since === null || since <= last.from + SLACK)
  if (goesOn) {
    if (last.words !== w.words && w.words !== null) last.words = w.words
    last.until = w.until ?? last.until
    last.unseen += now - last.to
    last.to = now
    beside(last, w, Math.max(last.from, before ?? now), now)
    return
  }
  const from = Math.max(startOf(round, w, w.what, before, now), round.from)
  /** When this rest began, if its reason began later and nothing says what it was before. */
  const rested = standsStill(w.what) && since !== null && since < from - SLACK && thisRest(round, since).length === 0 ? Math.max(since, round.from) : null
  const known = rested ?? from
  cutAt(round, known)
  // Between the two readings it went over from one state to the other, and a new rest or command comes after work; in one
  // rest only the reason is another. One that began since the last reading was being started till then.
  const starts = !last && before !== null && round.from >= before - SLACK && known > round.from
  if (last && before !== null && known > last.to) {
    if (last.what === 'work' || w.what === 'work' || (standsStill(last.what) && standsStill(w.what) && since !== null && since <= last.to)) {
      last.unseen += known - last.to
      last.to = known
    } else round.spans.push(spanOf(w, 'work', last.to, known))
  } else if (starts && w.what !== 'work') round.spans.push(spanOf(w, 'work', round.from, known))
  if (rested !== null) round.spans.push(spanOf(w, 'unknown', rested, from))
  const next = spanOf(w, w.what, starts && w.what === 'work' ? round.from : from, now)
  beside(next, w, Math.max(from, now - BESIDE_FROM), now)
  round.spans.push(next)
}

function beside(s: Span, w: WorkerNow, from: number, to: number): void {
  const ms = Math.max(0, to - from)
  s.unseen = Math.max(0, s.unseen - ms)
  if (w.bots !== null) s[w.bots] += ms
  if (w.paused) s.paused += ms
  if (w.peer) s.peer += ms
  if (w.checks) s.checks += ms
}

const CHUNK_BYTES = 60_000
/** Of the rounds that are over; the head and this stay under what is left of Orca's limit for a plugin. */
const CHUNKS_BYTES = 330_000
/** An open round with more spans than this is cut in two, so that what is stored every minute stays small; and with fewer, if
 * all the open ones together would be too much for one value of Orca's storage. */
const MOST_SPANS = 100
const KEPT_SPANS = 10
const OPEN_BYTES = 130_000

const sizes = new WeakMap<Round, number>()
const sizeOf = (r: Round): number => {
  const size = sizes.get(r) ?? jsonBytes(packRound(r)) + 1
  sizes.set(r, size)
  return size
}
const bytesOf = (rounds: readonly Round[]) => rounds.reduce((sum, r) => sum + sizeOf(r), 0)

function close(t: Timeline, round: Round): void {
  const last = t.chunks.at(-1)
  if (last && bytesOf(last.rounds) + sizeOf(round) <= CHUNK_BYTES) last.rounds.push(round)
  else t.chunks.push({ id: (last?.id ?? 0) + 1, rounds: [round] })
}

export const roundsOf = (t: Timeline): Round[] => [...t.chunks.flatMap((c) => c.rounds), ...t.open.values()]

/** The number of a pull request of an item, as one word. */
const prKey = (item: string, number: number) => `${item} ${number}`

/**
 * Writes down what every worker does now, for each Orca whose workers and chats were both read at `at`. `older`: the
 * work lists of the bots without a worker too, once they were read, for what ran before.
 */
export function record(t: Timeline, hosts: readonly HostData[], m: Model, work: WorkLists, at: number, older: WorkLists | null = null): WorkerNow[] {
  const known = knownWork(hosts, m, older ? new Map([...older, ...work]) : work)
  const all = workersNow(hosts, m, work, at, known)
  const now = new Map(all.map((w) => [w.dispatch, w]))
  const keys = new Map(hosts.map((h) => [h.mac, h.local ? 'local' : (h.ids?.[0] ?? h.mac)]))
  const on = new Map(m.openWorkers.map((w) => [w.dispatch, keys.get(w.on) ?? w.on]))
  const read = new Map(hosts.filter((h) => !h.unreached && (!h.readAt || (h.readAt.chats === at && h.readAt.sessions === at))).map((h) => [keys.get(h.mac)!, h.mac]))
  const before = new Map([...t.servers].map(([key, { readAt }]) => [key, readAt]))
  const follows = (mac: string) => {
    const last = before.get(mac)
    return last !== undefined && at - last <= LONGEST_STEP ? last : null
  }
  for (const [mac, name] of read) {
    const last = before.get(mac)
    if (last !== undefined && at - last > LONGEST_STEP) t.gaps.push({ mac, from: last, to: at })
    t.servers.set(mac, { name, readAt: at, since: t.servers.get(mac)?.since ?? at })
  }
  t.done = doneButOpen(hosts)
  const recorded = new Map<string, number>()
  for (const r of t.chunks.flatMap((c) => c.rounds)) recorded.set(r.dispatch, Math.max(recorded.get(r.dispatch) ?? 0, r.to ?? 0))

  for (const w of now.values()) {
    const mac = on.get(w.dispatch) ?? w.mac
    if (!read.has(mac)) continue
    let round = t.open.get(w.dispatch)
    if (!round) {
      const from = Math.max(w.began ?? w.since ?? at, recorded.get(w.dispatch) ?? 0)
      round = { key: w.key, dispatch: w.dispatch, bot: null, mac, title: null, item: null, more: 0, from: Math.min(at, from), to: null, end: null, spans: [] }
      t.open.set(w.dispatch, round)
    }
    round.key = w.key
    round.bot = w.bot ?? round.bot
    round.title = w.title ?? round.title
    // It stays with the item it was seen at first, so that its bar does not move.
    if (!round.item) Object.assign(round, { item: w.item, more: w.more })
    else round.more = Math.max(round.more, w.more)
    if (w.item?.key === round.item?.key) round.item = w.item
    add(round, w, follows(mac), at)
  }

  const most = OPEN_BYTES / Math.max(1, t.open.size)
  for (const [dispatch, round] of [...t.open]) {
    if (round.spans.length > MOST_SPANS || (round.spans.length > KEPT_SPANS && jsonBytes(packRound(round)) > most)) split(t, round)
    if (now.has(dispatch) || !read.has(round.mac)) continue
    const last = round.spans.at(-1)?.to ?? round.from
    const ends = known.get(dispatch)?.ends ?? []
    const end = ends.find((e) => e.at !== null)
    // A round that ended while nobody looked: its report says when. Else it was there at the last reading.
    round.to = Math.min(at, Math.max(round.from, end?.at ?? before.get(round.mac) ?? last))
    round.end = (end ?? ends[0])?.how ?? 'closed'
    cutAt(round, round.to)
    const s = round.spans.at(-1)
    if (s && round.to > s.to && follows(round.mac) !== null) s.to = round.to
    t.open.delete(dispatch)
    close(t, round)
  }

  if (older) t.older = true
  addPast(t, hosts, known, keys, at)
  addMerged(t, m, known, at)
  forget(t, at)
  return all
}

/** The older part of an open round goes to the rounds that are over, and the bar goes on in the rest. */
function split(t: Timeline, round: Round): void {
  const older = round.spans.splice(0, round.spans.length - KEPT_SPANS)
  const at = round.spans[0].from
  close(t, { ...round, to: at, end: null, spans: older })
  round.from = at
}

/** Rounds that nobody saw run: from before the recording, or while Orca was closed. Only those with a start and an end. */
function addPast(t: Timeline, hosts: readonly HostData[], known: ReturnType<typeof knownWork>, keys: ReadonlyMap<string, string>, at: number): void {
  const has = new Set(roundsOf(t).map((r) => r.dispatch))
  const rows = new Map(hosts.flatMap((h) => h.workers.map((w) => [String(w.dispatchId), { h, w }] as const)))
  for (const [dispatch, of] of known) {
    const end = of.ends.find((e) => e.at !== null)
    if (has.has(dispatch) || of.starts.length === 0 || !end?.at || of.bot === null) continue
    const from = Math.min(...of.starts)
    if (end.at <= from || end.at < at - TIMELINE_KEEP || (t.cut !== null && end.at < t.cut)) continue
    const row = rows.get(dispatch)
    const session = typeof row?.w.session === 'string' ? row.w.session : null
    close(t, {
      key: session ?? dispatch,
      dispatch,
      bot: of.bot,
      mac: keys.get(row?.h.mac ?? '') ?? '',
      title: of.titles[0] ?? null,
      item: of.item && { key: of.item.key, number: of.item.number, title: of.item.title },
      more: of.more,
      from,
      to: end.at,
      end: end.how,
      spans: []
    })
  }
}

function addMerged(t: Timeline, m: Model, known: ReturnType<typeof knownWork>, at: number): void {
  const items = new Set(m.openItems.map((i) => i.key))
  const inItem = new Map(roundsOf(t).map((r) => [r.dispatch, r.item?.key]))
  for (const [dispatch, { pr, item }] of known) {
    const key = item?.key ?? inItem.get(dispatch)
    if (!pr || !key) continue
    const name = prKey(key, pr.number)
    if (pr.state === 'merged') {
      if (t.prs.delete(name)) t.merged.push({ at, item: key, number: pr.number })
    } else if (pr.state === 'open' || pr.state === 'draft') t.prs.add(name)
    else t.prs.delete(name)
  }
  // One of an item that is closed, and of no worker either, is not looked at any more.
  const seen = new Set([...known].flatMap(([dispatch, { pr, item }]) => (pr ? [prKey(item?.key ?? inItem.get(dispatch) ?? '', pr.number)] : [])))
  for (const name of t.prs) if (!seen.has(name) && !items.has(name.replace(/ \d+$/, ''))) t.prs.delete(name)
}

/** What is older than the time that is kept goes, and the oldest of the rest while it is too much. */
function forget(t: Timeline, at: number): void {
  const from = at - TIMELINE_KEEP
  const ended = (rounds: readonly Round[]) => Math.max(...rounds.map((r) => r.to ?? at))
  while (t.chunks.length > 0 && ended(t.chunks[0].rounds) < from) t.chunks.shift()
  while (t.chunks.length > 1 && t.chunks.reduce((sum, c) => sum + bytesOf(c.rounds), 0) > CHUNKS_BYTES) t.cut = Math.max(t.cut ?? 0, ended(t.chunks.shift()!.rounds))
  if (t.cut !== null && t.cut < from) t.cut = null
  t.gaps = t.gaps.filter((g) => g.to > from)
  t.merged = t.merged.filter((g) => g.at > from)
  const used = new Set([...roundsOf(t), ...t.gaps].map((r) => r.mac))
  for (const [mac, { readAt }] of t.servers) if (readAt < from && !used.has(mac)) t.servers.delete(mac)
  for (const r of t.open.values()) {
    const kept = r.spans.findIndex((s) => s.to > from)
    if (kept > 0) r.spans.splice(0, kept)
  }
  // A worker on an Orca that is not read any more, as the settings say so.
  for (const [dispatch, r] of t.open) if ((t.servers.get(r.mac)?.readAt ?? 0) < from && (r.spans.at(-1)?.to ?? r.from) < from) t.open.delete(dispatch)
}

// ---------------------------------------------------------------------------------------------
// As it is stored, and as the panel gets it: lists instead of names, in seconds, without the zeros at the end

/** What, the seconds since the span before, its length, then rest, work, peer, checks, unseen, the words, the tool, `until` and
 * paused, which came later and so is last. */
type PackedSpan = (number | string | null)[]
export type PackedRound = [key: string, dispatch: string, bot: string | null, mac: string, title: string | null, item: [string, number, string] | null, more: number, from: number, length: number | null, end: End | null, spans: PackedSpan[]]

const sec = (ms: number) => Math.round(ms / 1000)

export function packRound(r: Round): PackedRound {
  const from = sec(r.from)
  let at = from
  const spans = r.spans.map((s) => {
    const row: PackedSpan = [WHATS.indexOf(s.what), sec(s.from) - at, Math.max(0, sec(s.to) - sec(s.from)), sec(s.rest), sec(s.work), sec(s.peer), sec(s.checks), s.what === 'work' ? 0 : sec(s.unseen), s.words, s.tool, s.until === null ? null : sec(s.until), sec(s.paused)]
    at = sec(s.to)
    while (row.length > 3 && !row.at(-1)) row.pop()
    return row
  })
  return [r.key, r.dispatch, r.bot, r.mac, r.title, r.item && [r.item.key, r.item.number, r.item.title], r.more, from, r.to === null ? null : sec(r.to) - from, r.end, spans]
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
const ENDS: readonly unknown[] = ['done', 'failed', 'closed'] satisfies End[]

/** Null: this is none. A span of a kind that this version does not know counts as not known. */
export function unpackRound(v: unknown): Round | null {
  if (!Array.isArray(v)) return null
  const [key, dispatch, bot, mac, title, item, more, start, length, end, rows] = v
  if (!str(key) || !str(dispatch) || !isNum(start) || !Array.isArray(rows)) return null
  const spans: Span[] = []
  let at = start
  for (const row of rows) {
    if (!Array.isArray(row) || !isNum(row[0]) || !isNum(row[1]) || !isNum(row[2])) continue
    const [what, gap, long, rest, work, peer, checks, unseen, words, tool, until, paused] = row
    const from = at + gap
    at = from + long
    const ms = (n: unknown) => (isNum(n) ? n * 1000 : 0)
    spans.push({ from: from * 1000, to: at * 1000, what: WHATS[what] ?? 'unknown', words: str(words), tool: str(tool), until: isNum(until) ? until * 1000 : null, rest: ms(rest), work: ms(work), paused: ms(paused), peer: ms(peer), checks: ms(checks), unseen: ms(unseen) })
  }
  return {
    key,
    dispatch,
    bot: str(bot),
    mac: str(mac) ?? '',
    title: str(title),
    item: Array.isArray(item) && str(item[0]) && isNum(item[1]) ? { key: item[0], number: item[1], title: str(item[2]) ?? `Item ${item[1]}` } : null,
    more: isNum(more) ? more : 0,
    from: start * 1000,
    to: isNum(length) ? (start + length) * 1000 : null,
    end: ENDS.includes(end) ? (end as End) : null,
    spans
  }
}
const unpackRounds = (v: unknown): Round[] => (Array.isArray(v) ? v.map(unpackRound).filter((r) => r !== null) : [])

export type StoredTimeline = {
  version: 1
  since: number
  servers: [key: string, name: string, readAt: number, since: number][]
  gaps: [string, number, number][]
  open: PackedRound[]
  merged: [number, string, number][]
  prs: string[]
  cut: number | null
  older: boolean
  chunks: number[]
}

export function packTimeline(t: Timeline): { head: StoredTimeline; chunks: Map<number, PackedRound[]> } {
  return {
    head: {
      version: 1,
      since: t.since,
      servers: [...t.servers].map(([key, { name, readAt, since }]) => [key, name, readAt, since]),
      gaps: t.gaps.map((g) => [g.mac, g.from, g.to]),
      open: [...t.open.values()].map(packRound),
      merged: t.merged.map((g) => [g.at, g.item, g.number]),
      prs: [...t.prs],
      cut: t.cut,
      older: t.older,
      chunks: t.chunks.map((c) => c.id)
    },
    chunks: new Map(t.chunks.map((c) => [c.id, c.rounds.map(packRound)]))
  }
}

const lists = (v: unknown): unknown[][] => (Array.isArray(v) ? v.filter((x) => Array.isArray(x)) : [])

/** The record as it was stored; null when this is none. */
export function unpackTimeline(stored: unknown, chunkOf: (id: number) => unknown): Timeline | null {
  const head = stored as Partial<StoredTimeline> | null
  if (typeof head !== 'object' || head?.version !== 1 || !isNum(head.since)) return null
  const t = newTimeline(head.since)
  // Before 0.25.1 the start of each server was not kept: most of them began with the record.
  for (const [key, name, readAt, since] of lists(head.servers)) if (str(key) && str(name) && isNum(readAt)) t.servers.set(key as string, { name: name as string, readAt, since: isNum(since) ? since : head.since })
  for (const [mac, from, to] of lists(head.gaps)) if (str(mac) && isNum(from) && isNum(to)) t.gaps.push({ mac: mac as string, from, to })
  for (const [at, item, number] of lists(head.merged)) if (isNum(at) && str(item) && isNum(number)) t.merged.push({ at, item: item as string, number })
  for (const name of Array.isArray(head.prs) ? head.prs : []) if (str(name)) t.prs.add(name)
  t.cut = isNum(head.cut) ? head.cut : null
  t.older = head.older === true
  for (const id of Array.isArray(head.chunks) ? head.chunks.filter(isNum) : []) {
    const rounds = unpackRounds(chunkOf(id)).filter((r) => r.to !== null)
    if (rounds.length > 0) t.chunks.push({ id, rounds })
  }
  for (const round of unpackRounds(head.open)) {
    // What of it is over already, if the head was not stored after that any more.
    const pieces = t.chunks.flatMap((c) => c.rounds).filter((r) => r.dispatch === round.dispatch && (r.to ?? 0) > round.from)
    const from = Math.max(round.from, ...pieces.map((r) => r.to ?? 0))
    const spans = round.spans.filter((s) => s.from >= from)
    if (spans.length > 0 || !pieces.some((r) => r.end !== null)) t.open.set(round.dispatch, { ...round, from, spans, to: null, end: null })
  }
  return t
}

/** What the panel gets for the tab: everything of the period it asks for. `seen`: from when to when each server was read, by
 * its name and also before the period, as only what lies in these times counts in the sums. */
export type TimelineData = { at: number; since: number; cut: number | null; from: number; seen: { mac: string; from: number; to: number }[]; gaps: Timeline['gaps']; merged: Timeline['merged']; done: Timeline['done']; rounds: Round[] }
export type PackedTimeline = Omit<TimelineData, 'rounds'> & { rounds: PackedRound[] }

/** From when to when a server was read: from its first reading on, without its gaps. */
function seenOf(gaps: Timeline['gaps'], mac: string, { since, readAt, name }: { since: number; readAt: number; name: string }): TimelineData['seen'] {
  const out: TimelineData['seen'] = []
  let from = since
  for (const g of gaps.filter((g) => g.mac === mac).sort((a, b) => a.from - b.from)) {
    out.push({ mac: name, from, to: g.from })
    from = g.to
  }
  return [...out, { mac: name, from, to: readAt }].filter((s) => s.to >= s.from)
}

export function timelineData(t: Timeline, hours: number, at: number): PackedTimeline {
  const from = at - hours * HOUR
  const name = (mac: string) => t.servers.get(mac)?.name ?? ''
  const silent = [...t.servers].flatMap(([mac, { readAt }]) => (at - readAt > LONGEST_STEP ? [{ mac, from: readAt, to: at }] : []))
  return {
    at,
    since: t.since,
    cut: t.cut,
    from,
    seen: [...t.servers].flatMap(([mac, server]) => seenOf(t.gaps, mac, server)),
    gaps: [...t.gaps, ...silent].filter((g) => g.to > from).map((g) => ({ ...g, mac: name(g.mac) })),
    merged: t.merged.filter((g) => g.at > from),
    done: t.done,
    rounds: roundsOf(t)
      .filter((r) => (r.to ?? at) > from)
      .map((r) => packRound({ ...r, mac: name(r.mac), spans: r.spans.filter((s) => s.to > from) }))
  }
}

/** The panel's side: null when this is none. */
export function normalizeTimeline(v: unknown): TimelineData | null {
  const d = v as Partial<PackedTimeline> | null
  if (typeof d !== 'object' || !isNum(d?.at) || !isNum(d.since) || !isNum(d.from) || !Array.isArray(d.rounds)) return null
  const all = <T extends object>(list: unknown, is: (x: T) => boolean): T[] => (Array.isArray(list) ? list.filter((x): x is T => typeof x === 'object' && x !== null && is(x as T)) : [])
  return {
    at: d.at,
    since: d.since,
    cut: isNum(d.cut) ? d.cut : null,
    from: d.from,
    seen: all<TimelineData['seen'][number]>(d.seen, (g) => typeof g.mac === 'string' && isNum(g.from) && isNum(g.to)),
    gaps: all<Timeline['gaps'][number]>(d.gaps, (g) => typeof g.mac === 'string' && isNum(g.from) && isNum(g.to)),
    merged: all<Timeline['merged'][number]>(d.merged, (g) => isNum(g.at) && typeof g.item === 'string' && isNum(g.number)),
    done: all<TimelineData['done'][number]>(d.done, (g) => typeof g.mac === 'string' && isNum(g.workers)),
    rounds: unpackRounds(d.rounds)
  }
}
