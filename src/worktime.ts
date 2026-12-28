// How long each bot worked: its own chats and all its workers, on every server. Nothing keeps that, so
// Bot Trace adds it up itself, from the state that each chat has at each reading and since when.
//   At work in two readings     Everything between them counts. The start of a state moves while a chat works
//   that follow each other      on, as when a message arrives, so it says nothing against that.
//   At work only in the later   From the start of that state.
//   At work only in the first   To the start of the rest. If the chat is gone, only to the first reading.
//   Neither                     Nothing: a chat that worked for less than a minute in between is not seen.
//   More than 3 minutes apart   Nothing, for that server: Orca was closed, the computer slept, or the server
//                               did not answer. That is kept as a gap.
// Each chat adds up by itself, so workers side by side count each. A chat is known by its own id, so all
// follow-ups in it are one, however many items it has and whatever other server lists it too. The sums are kept
// by bot, server and hour, for as long as the longest period. Pure: the worker keeps them (store.ts).
import { HOUR, WINDOWS, type ChatState, type HostData, type Model, type Window } from './model'

/** Readings further apart than this have a gap between them. One a minute is usual, and one may fail. */
export const LONGEST_STEP = 3 * 60_000
const KEEP_FOR = Math.max(...Object.values(WINDOWS))
const PERIODS = Object.keys(WINDOWS) as Window[]

/** Whose time it is: `id:<id>` of a bot, `name:<name>` of one whose id is not known, UNKNOWN, or one of these
 * two with the key of a chat, until it is known whose it is. */
type Who = string
const UNKNOWN = '?'
/** A worker whose bot is not known yet. */
const worker = (key: string): Who => `?${key}`
/** A chat that is neither a worker nor a bot's own, as far as is known. It counts for nobody. */
const stray = (key: string): Who => `~${key}`
const chatOf = (who: Who) => (who.length > 1 && /^[?~]/.test(who) ? who.slice(1) : null)

/** `own`: of the bot's own chats, `workers`: of its workers. In ms. */
export type Worked = { own: number; workers: number }
type Sum = Worked & { who: Who; server: string; hour: number }

export type WorkTime = {
  /** When the counting began. */
  since: number
  /** The last name of each bot, so that one with a new name keeps its time. */
  bots: Map<Who, string>
  /** By `local` or the id of the server: its last name, and when it was last read. Null: it is not read any
   * more, as the settings say so. */
  servers: Map<string, { name: string; readAt: number | null }>
  /** The chats that worked when their server was last read. */
  atWork: Map<string, { who: Who; kind: ChatState['kind']; server: string }>
  sums: Map<string, Sum>
  gaps: { server: string; from: number; to: number }[]
}

export const newWorkTime = (since: number): WorkTime => ({ since, bots: new Map(), servers: new Map(), atWork: new Map(), sums: new Map(), gaps: [] })

/** One row of the sums, made when it is not there yet. */
export function sumOf(time: WorkTime, who: Who, server: string, hour: number): Sum {
  const key = `${who}\n${server}\n${hour}`
  const sum = time.sums.get(key) ?? { who, server, hour, own: 0, workers: 0 }
  time.sums.set(key, sum)
  return sum
}

function add(time: WorkTime, who: Who, server: string, kind: ChatState['kind'], from: number, to: number): void {
  for (let at = from; at < to; ) {
    const hour = Math.floor(at / HOUR)
    const end = Math.min(to, (hour + 1) * HOUR)
    sumOf(time, who, server, hour)[kind === 'chat' ? 'own' : 'workers'] += end - at
    at = end
  }
}

/** Gives all that `from` has to `to`; null: to nobody. */
function give(time: WorkTime, from: Who, to: Who | null): void {
  for (const [key, sum] of [...time.sums]) {
    if (sum.who !== from) continue
    time.sums.delete(key)
    if (to === null) continue
    const other = sumOf(time, to, sum.server, sum.hour)
    other.own += sum.own
    other.workers += sum.workers
  }
}

/** Adds what the chats did since the last reading of each server that was read at `at`, whole. */
export function countWork(time: WorkTime, hosts: readonly Pick<HostData, 'mac' | 'local' | 'ids' | 'readAt' | 'unreached'>[], m: Pick<Model, 'chatStates' | 'botHomes'>, at: number): void {
  const whoIs = new Map<string, Who>()
  for (const { name, id } of m.botHomes) {
    const who = id === null ? `name:${name}` : `id:${id}`
    whoIs.set(name, who)
    time.bots.set(who, name)
    if (id !== null && time.bots.delete(`name:${name}`)) give(time, `name:${name}`, who)
  }
  const whoOf = (bot: string): Who => {
    const who = whoIs.get(bot) ?? `name:${bot}`
    time.bots.set(who, bot)
    return who
  }
  const keyOf = ({ local, ids, mac }: (typeof hosts)[number]) => (local ? 'local' : (ids?.[0] ?? mac))
  const all = new Set(hosts.map(keyOf))
  for (const [server, of] of time.servers) if (!all.has(server)) of.readAt = null
  for (const host of hosts) {
    const { mac, readAt } = host
    if (host.unreached || readAt?.chats !== at || readAt.sessions !== at) continue
    const server = keyOf(host)
    const before = time.servers.get(server)?.readAt ?? null
    const follows = before !== null && at >= before && at - before <= LONGEST_STEP
    if (before !== null && at > before && !follows) time.gaps.push({ server, from: before, to: at })
    time.servers.set(server, { name: mac, readAt: at })
    /** The clock of a server can be off, but what it says happened between these two readings. */
    const within = (t: number) => Math.min(at, Math.max(before ?? at, t))
    const chats = new Map(m.chatStates.filter((c) => c.mac === mac).map((c) => [c.key, c]))
    const known = new Map<string, Who>()
    for (const { key, bot, kind, works, since } of chats.values()) {
      const was = time.atWork.get(key)
      const who = bot !== null ? whoOf(bot) : was && (kind === null || chatOf(was.who) === null) ? was.who : kind === 'worker' ? worker(key) : stray(key)
      known.set(key, who)
      time.atWork.delete(key)
      const as = kind ?? was?.kind ?? null
      if (works) time.atWork.set(key, { who, kind: as, server })
      if (!follows) continue
      if (was) add(time, who, server, as, before, works ? at : within(since ?? before))
      else if (works && since !== null) add(time, who, server, as, within(since), at)
    }
    for (const [key, was] of time.atWork) if (was.server === server && !chats.has(key)) time.atWork.delete(key)
    // The time of a chat goes to its bot as soon as that is known, and that of a stray one to nobody once it rests.
    for (const who of new Set([...time.sums.values()].filter((s) => s.server === server).map((s) => s.who))) {
      const key = chatOf(who)
      if (key === null) continue
      const now = known.get(key)
      if (now === who) now === stray(key) && !time.atWork.has(key) && give(time, who, null)
      else if (now !== undefined && now !== stray(key)) give(time, who, now)
      else give(time, who, who === stray(key) ? null : UNKNOWN)
    }
  }
  forget(time, at)
}

/** What is older than the longest period goes, but for the hour in which it begins. */
function forget(time: WorkTime, at: number): void {
  const from = at - KEEP_FOR
  for (const [key, { hour }] of time.sums) if ((hour + 1) * HOUR <= from) time.sums.delete(key)
  time.gaps = time.gaps.filter((g) => g.to > from)
  const [whose, where] = [new Set([...time.sums.values()].map((s) => s.who)), new Set([...time.sums.values(), ...time.gaps].map((s) => s.server))]
  for (const { who } of time.atWork.values()) whose.add(who)
  for (const who of time.bots.keys()) if (!whose.has(who)) time.bots.delete(who)
  for (const [server, { readAt }] of time.servers) if ((readAt ?? 0) <= from && !where.has(server)) time.servers.delete(server)
}

// ---------------------------------------------------------------------------------------------
// What the panel and the text for a bot get

/** By period. `bot` null: workers whose bot is not known. `notRead`: how long a server could not be read, so
 * that nothing on it counts for that time. */
export type WorkTimes = {
  since: number
  bots: { bot: string | null; server: string; in: Record<Window, Worked> }[]
  notRead: { server: string; in: Record<Window, number> }[]
}

const each = <T>(of: (period: Window) => T) => Object.fromEntries(PERIODS.map((p) => [p, of(p)])) as Record<Window, T>

/** The sums of each period up to now. The hour in which a period begins counts by the part of it that is in the period. */
export function workTimes(time: WorkTime, now: number): WorkTimes {
  const part = (hour: number, period: Window) => Math.min(1, Math.max(0, ((hour + 1) * HOUR - (now - WINDOWS[period])) / HOUR))
  const name = (server: string) => time.servers.get(server)?.name ?? server
  const rows = new Map<string, WorkTimes['bots'][number]>()
  for (const { who, server, hour, own, workers } of time.sums.values()) {
    if (who.startsWith('~')) continue
    const bot = time.bots.get(who) ?? null
    const key = `${bot}\n${server}`
    const row = rows.get(key) ?? { bot, server: name(server), in: each(() => ({ own: 0, workers: 0 })) }
    rows.set(key, row)
    for (const p of PERIODS) {
      row.in[p].own += own * part(hour, p)
      row.in[p].workers += workers * part(hour, p)
    }
  }
  const gaps = [...time.gaps, ...[...time.servers].flatMap(([server, { readAt }]) => (readAt !== null && now - readAt > LONGEST_STEP ? [{ server, from: readAt, to: now }] : []))]
  return {
    since: time.since,
    bots: [...rows.values()].map((r) => ({ ...r, in: each((p) => ({ own: Math.round(r.in[p].own), workers: Math.round(r.in[p].workers) })) })),
    notRead: [...new Set(gaps.map((g) => g.server))].map((server) => ({
      server: name(server),
      in: each((p) => gaps.filter((g) => g.server === server).reduce((sum, g) => sum + Math.max(0, g.to - Math.max(g.from, now - WINDOWS[p])), 0))
    }))
  }
}

// ---------------------------------------------------------------------------------------------
// As it is stored: a head with everything but the sums, and the sums of each day by themselves, in seconds. So
// no value comes near Orca's limit, however long the periods get.

const DAY = 24
export type StoredTime = { version: 1; since: number; bots: [Who, string][]; servers: [string, string, number | null][]; atWork: [string, Who, ChatState['kind'], string][]; gaps: [string, number, number][]; days: number[] }
/** By server and bot: the hour of the day, and the seconds of the bot's own chats and of its workers in it, one after the other. */
export type StoredDay = Record<string, Record<Who, number[]>>

export function packTime(time: WorkTime): { head: StoredTime; days: Map<number, StoredDay> } {
  const days = new Map<number, StoredDay>()
  for (const { who, server, hour, own, workers } of time.sums.values()) {
    const day = Math.floor(hour / DAY)
    const of = days.get(day) ?? {}
    days.set(day, of)
    ;((of[server] ??= {})[who] ??= []).push(hour - day * DAY, Math.round(own / 1000), Math.round(workers / 1000))
  }
  return {
    head: {
      version: 1,
      since: time.since,
      bots: [...time.bots],
      servers: [...time.servers].map(([key, { name, readAt }]) => [key, name, readAt]),
      atWork: [...time.atWork].map(([key, { who, kind, server }]) => [key, who, kind, server]),
      gaps: time.gaps.map((g) => [g.server, g.from, g.to]),
      days: [...days.keys()].sort((a, b) => a - b)
    },
    days
  }
}

const lists = (v: unknown): unknown[][] => (Array.isArray(v) ? v.filter((x) => Array.isArray(x)) : [])
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
const isText = (v: unknown): v is string => typeof v === 'string'

/** The counting as it was stored; null when this is none. */
export function unpackTime(stored: unknown, dayOf: (day: number) => unknown): WorkTime | null {
  const head = stored as Partial<StoredTime> | null
  if (typeof head !== 'object' || head?.version !== 1 || !isTime(head.since)) return null
  const time = newWorkTime(head.since)
  for (const [who, name] of lists(head.bots)) if (isText(who) && isText(name)) time.bots.set(who, name)
  for (const [key, name, readAt] of lists(head.servers)) if (isText(key) && isText(name)) time.servers.set(key, { name, readAt: isTime(readAt) ? readAt : null })
  for (const [key, who, kind, server] of lists(head.atWork)) if (isText(key) && isText(who) && isText(server)) time.atWork.set(key, { who, kind: kind === 'worker' || kind === 'chat' ? kind : null, server })
  for (const [server, from, to] of lists(head.gaps)) if (isText(server) && isTime(from) && isTime(to)) time.gaps.push({ server, from, to })
  for (const day of Array.isArray(head.days) ? head.days.filter(isTime) : [])
    for (const [server, bots] of Object.entries((dayOf(day) ?? {}) as StoredDay))
      for (const [who, row] of Object.entries(bots ?? {})) {
        if (!Array.isArray(row) || !row.every(isTime)) continue
        for (let i = 0; i + 2 < row.length; i += 3) Object.assign(sumOf(time, who, server, day * DAY + row[i]), { own: row[i + 1] * 1000, workers: row[i + 2] * 1000 })
      }
  return time
}
