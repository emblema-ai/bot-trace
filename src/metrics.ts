// The metrics, in two steps. `metricsData` turns what src/history.ts read into rows: who asked whom
// and when, how long each item waited, which items are open. `buildReport` counts those rows for a
// period, a server and a bot. The Metrics tab and the report command (tools/report.ts) both count
// with it, so they cannot disagree. Pure functions.
//
// The rows hold bot names, item titles, numbers and times, never the text of a message or an item.
// Subjects are in them only when asked for: the report lists them, the plugin does without.
//
// Everything is counted in two periods of the same length, `now` and the one `before` it. An ask,
// a wait or a stuck worker belongs to the period it began in, however long it went on.
import { BOT_ID, HOUR, STUCK_LABEL, isReply, mailHistory, parseTime, type BotMail, type StuckKind } from './model'
import type { History, ItemHistory, Missing, Part, ServerHistory } from './history'
import { byName } from './parts'

const DAY = 24 * HOUR
/** An open item without a change for this many days is listed as unchanged. */
export const UNCHANGED_DAYS = 7
/** A worker that got stuck in this many days, and did not move on since, counts as still stuck now. */
export const STILL_STUCK_DAYS = 14

// ---------------------------------------------------------------------------------------------
// The rows

export type ServerRead = {
  server: string
  read: 'all' | 'part' | 'nothing'
  /** How many messages and items were read, and the first day of each; null: not read. */
  messages: number | null
  mailFrom: number | null
  items: number | null
  itemsFrom: number | null
  /** The inbox answered with as many messages as asked for, so older mail may be missing. */
  atLimit: boolean
}

/** A question or handoff from one bot to another, and when its first reply came. */
export type AskRow = { at: number; type: 'question' | 'handoff'; from: string; to: string; replyAt: number | null; subject?: string }
/** One time an item was in Needs you, up to `readAt`. `end` null: it still was. */
export type WaitRow = { server: string; bot: string; item: number } & Wait
export type ItemRow = { server: string; bot: string; number: number; title: string; status: string; createdAt: number; updatedAt: number; closedAt: number | null }
/** One time a worker was stuck. `clearedAt`: when later mail showed it moved on. */
export type StuckRow = { server: string; bot: string | null; kind: StuckKind; since: number; clearedAt: number | null; ended: boolean }

export type MetricsData = {
  readAt: number
  /** The rows go back to here: enough for two periods. */
  since: number
  servers: ServerRead[]
  skipped: string[]
  missing: Missing[]
  bots: { name: string; server: string; id: string | null }[]
  asks: AskRow[]
  /** All mail between two bots, asks and replies, without Orca's automatic notices. */
  mail: { at: number; from: string; to: string }[]
  /** Asks that count nowhere: the bot at one end or both is not known, or it is a bot's own work,
   * which is the mail with its workers and between its chats. */
  leftOut: { at: number; why: 'unknown' | 'own-work'; from: string | null; to: string | null }[]
  waits: WaitRow[]
  /** The open items, and the ones opened or closed since then. */
  items: ItemRow[]
  /** Items in Needs you whose history could not be read: they wait, but not known since when. */
  waitUnknown: { server: string; item: number }[]
  stuck: StuckRow[]
}

/** Stored rows, or null when they are not what this version stores. */
export function normalizeMetrics(value: unknown): MetricsData | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const v = value as Record<keyof MetricsData, unknown>
  const lists = ['servers', 'skipped', 'missing', 'bots', 'asks', 'mail', 'leftOut', 'waits', 'items', 'waitUnknown', 'stuck'] as const
  return typeof v.readAt === 'number' && typeof v.since === 'number' && lists.every((key) => Array.isArray(v[key])) ? (value as MetricsData) : null
}

export const ITEMS_DONE_WORDS = 'Items done are the ones in the state done, by the time they were closed. Canceled ones do not count.'
/** The items done in a period and in the one before: in all, and by the bot they belong to, the most first.
 * `bots` has every bot of `names` too, also one with none. */
export type DoneIn = { all: Periods<number>; bots: { bot: string; done: Periods<number> }[] }
/** What now.json says of the items done: counted up to `at`. `unread`: servers these numbers go without. */
export type ItemsDone = { at: number; unread: string[]; day: DoneIn; week: DoneIn }

export const isClosed = (item: { status: string }): boolean => item.status === 'done' || item.status === 'canceled'
const isStillStuck = (s: StuckRow): boolean => s.clearedAt === null && !s.ended
const isOwnWork = (m: BotMail) => m.ownWork || (m.from !== null && m.from === m.to)
const earliest = (at: number[]): number | null => at.reduce<number | null>((min, t) => (t > 0 && (min === null || t < min) ? t : min), null)

function firstReplyAt(ask: BotMail, thread: readonly BotMail[]): number | null {
  return thread.find((m) => isReply(m, ask))?.at ?? null
}

export function metricsData(history: History, options: { now: number; since: number; subjects?: boolean }): MetricsData {
  const { now, since } = options
  const { servers } = history
  const has = (server: ServerHistory, part: Part) => !server.missing.some((m) => m.part === part)
  // At least one bot's items were read, or the server has no bot.
  const hasItems = (server: ServerHistory) => has(server, 'bots') && (server.items.length > 0 || has(server, 'items'))
  const recent = (at: number) => at >= since && at < now
  // Longer than the two periods when those are short, so that no worker stuck now is left out.
  const stuckSince = Math.min(since, now - STILL_STUCK_DAYS * DAY)

  const { mail: every, stuck } = mailHistory(servers.map((s) => s.data))
  const mail = every.filter((m) => m.at <= now && !m.notice)
  const threads = new Map<string, BotMail[]>()
  for (const m of mail) if (m.thread) threads.set(m.thread, [...(threads.get(m.thread) ?? []), m])
  const data: MetricsData = {
    readAt: now,
    since,
    servers: servers.map((s) => ({
      server: s.data.mac,
      read: s.missing.length === 0 ? 'all' : has(s, 'inbox') || hasItems(s) ? 'part' : 'nothing',
      messages: has(s, 'inbox') ? s.data.messages.length : null,
      mailFrom: earliest(s.data.messages.map((m) => parseTime(m.created_at))),
      items: hasItems(s) ? s.items.length : null,
      itemsFrom: earliest(s.items.map((i) => i.createdAt)),
      atLimit: s.inboxAtLimit
    })),
    skipped: history.skipped,
    missing: [...history.missing, ...servers.flatMap((s) => s.missing)],
    bots: [],
    asks: [],
    mail: [],
    leftOut: [],
    waits: [],
    items: [],
    waitUnknown: [],
    stuck: stuck
      .map((s): StuckRow => ({ server: s.mac, bot: s.bot, kind: s.kind, since: s.since, clearedAt: s.clearedAt !== null && s.clearedAt <= now ? s.clearedAt : null, ended: s.end === 'ended' }))
      .filter((s) => recent(s.since) || (isStillStuck(s) && s.since >= stuckSince && s.since < now))
  }
  for (const m of mail) {
    if (!recent(m.at)) continue
    const type = m.type === 'question' || m.type === 'handoff' ? m.type : null
    if (isOwnWork(m) || m.from === null || m.to === null) {
      if (type) data.leftOut.push({ at: m.at, why: isOwnWork(m) ? 'own-work' : 'unknown', from: m.from, to: m.to })
      continue
    }
    data.mail.push({ at: m.at, from: m.from, to: m.to })
    if (type) data.asks.push({ at: m.at, type, from: m.from, to: m.to, replyAt: firstReplyAt(m, threads.get(m.id) ?? []), ...(options.subjects ? { subject: m.subject } : {}) })
  }
  for (const s of servers) {
    const server = s.data.mac
    for (const b of s.data.bots) {
      // This Orca's list also names its paired servers' bots.
      if (typeof b.name !== 'string' || (s.data.local && b.server && typeof b.server === 'object')) continue
      data.bots.push({ name: b.name, server, id: typeof b.id === 'string' && BOT_ID.test(b.id) ? b.id : null })
    }
    for (const { changes, number, bot, title, status, createdAt, updatedAt, closedAt } of s.items) {
      const waits = typeof changes === 'string' ? [] : waitsOf(changes, now).filter((wait) => wait.asked >= since || wait.end === null)
      if (!isClosed({ status }) || waits.some((wait) => wait.end === null) || recent(createdAt) || (closedAt !== null && recent(closedAt))) data.items.push({ server, bot, number, title, status, createdAt, updatedAt, closedAt })
      if (waits.length > 0) data.waits.push(...waits.map((wait) => ({ server, bot, item: number, ...wait })))
      if (changes === 'failed' && status === 'needs_you') data.waitUnknown.push({ server, item: number })
    }
  }
  return data
}

// ---------------------------------------------------------------------------------------------
// The counts

/** An item counts in the period it was closed in, if done is what it is now: one that was canceled or opened
 * again is not done. */
export function doneIn(items: readonly ItemRow[], now: number, days: number, names: readonly string[] = []): DoneIn {
  const [from, fromBefore] = [now - days * DAY, now - 2 * days * DAY]
  const all: Periods<number> = { now: 0, before: 0 }
  const bots = new Map(names.map((bot) => [bot, { now: 0, before: 0 }]))
  for (const { bot, status, closedAt } of items) {
    if (status !== 'done' || closedAt === null || closedAt >= now || closedAt < fromBefore) continue
    const period = closedAt >= from ? 'now' : 'before'
    const own = bots.get(bot) ?? { now: 0, before: 0 }
    bots.set(bot, own)
    own[period]++
    all[period]++
  }
  return { all, bots: [...bots].map(([bot, done]) => ({ bot, done })).sort((a, b) => b.done.now - a.done.now || b.done.before - a.done.before || byName(a.bot, b.bot)) }
}

/** The same without a filter, for the last 24 hours and 7 days; null when no items could be read. */
export function itemsDone(data: MetricsData): ItemsDone | null {
  if (!data.servers.some((s) => s.items !== null)) return null
  const names = [...new Set(data.bots.map((b) => b.name))]
  const unread = [...new Set(data.missing.filter((m) => ITEM_PARTS.includes(m.part)).map((m) => m.server))]
  return { at: data.readAt, unread, day: doneIn(data.items, data.readAt, 1, names), week: doneIn(data.items, data.readAt, 7, names) }
}

export type Periods<T> = { now: T; before: T }
type PeriodName = keyof Periods<unknown>
/** `count` of something, and how long it took: half took at most the median, a quarter took longer
 * than `slowestQuarterOverMinutes`. */
export type Times = { count: number; medianMinutes: number | null; slowestQuarterOverMinutes: number | null }
/** Asks and their first reply. The times are over the ones that got a reply. */
export type FirstReply = { asks: number; replied: number; medianMinutes: number | null; slowestQuarterOverMinutes: number | null }
/** A count, and its part of all such asks between bots in the period (0 to 1). */
export type Share = { count: number; share: number | null }
export type AskCounts = { questions: Periods<number>; handoffs: Periods<number> }

export type Ask = {
  at: string
  period: PeriodName
  type: 'question' | 'handoff'
  from: string
  to: string
  subject: string
  firstReplyMinutes: number | null
}

export type Pair = {
  bots: [string, string]
  /** All mail between the two, asks and replies, without Orca's automatic notices. */
  messages: Periods<number>
  directions: ({ from: string; to: string } & AskCounts)[]
  asks: Ask[]
}

export type BotLoad = {
  bot: string
  /** Where it lives; null when no bot list names it any more. */
  server: string | null
  received: { questions: Periods<Share>; handoffs: Periods<Share> }
  sent: { questions: Periods<Share>; handoffs: Periods<Share> }
  /** How fast others got a first reply from it. */
  firstReply: { questions: Periods<FirstReply>; handoffs: Periods<FirstReply> }
}

export type OpenWait = { server: string; bot: string; item: number; title: string; askedAt: string | null; waitingMinutes: number | null }
export type UnchangedItem = { server: string; bot: string; item: number; title: string; status: string; changedAt: string; days: number }

/** `complete` false: `unread` could not be read, so the counts are too low. */
type Section = { complete: boolean; unread: string[] }

export type StuckCounts = { times: number; movedOn: number; medianMinutes: number | null; longestMinutes: number | null; workerEnded: number; stillStuck: number }

export type Report = {
  report: 'bot-trace-metrics'
  format: 1
  madeAt: string
  days: number
  period: { from: string; to: string }
  periodBefore: { from: string; to: string }
  timeZone: string
  night: { from: number; to: number }
  servers: { server: string; read: 'all' | 'part' | 'nothing'; messages: number | null; mailFrom: string | null; items: number | null; itemsFrom: string | null }[]
  skipped: string[]
  missing: Missing[]
  notes: string[]
  /** Null: no inbox could be read, or not the one asked for. */
  mail:
    | (Section & {
        asks: AskCounts
        firstReply: { questions: Periods<FirstReply>; handoffs: Periods<FirstReply> }
        /** Not in any count above: asks where the bot at one end or both is not known, and a bot's
         * own work, which is the mail with its workers and between its chats. */
        leftOut: { botUnknown: Periods<number>; ownWork: Periods<number> }
        pairs: Pair[]
        bots: BotLoad[]
      })
    | null
  /** Null: no items could be read, or not the ones asked for. */
  waits:
    | (Section & {
        /** Ended by the owner's answer, by when the question was asked. */
        answered: { all: Periods<Times>; day: Periods<Times>; night: Periods<Times> }
        /** Not in `answered`. */
        endedByBot: Periods<number>
        endedByOwnerWithoutAnswer: Periods<number>
        endedByOrca: Periods<number>
        stillOpen: Periods<number>
        openNow: { count: number; oldestMinutes: number | null; items: OpenWait[] }
      })
    | null
  items:
    | (Section & {
        opened: Periods<number>
        closed: Periods<number>
        done: DoneIn
        openNow: { count: number; byStatus: Record<string, number> }
        unchanged: { days: number; count: number; items: UnchangedItem[] }
      })
    | null
  stuck:
    | (Section & {
        kinds: { kind: StuckKind; label: string; now: StuckCounts; before: StuckCounts }[]
        /** Every worker still stuck at the end of the period, by when it got stuck: in this period,
         * in the one before, or earlier, up to STILL_STUCK_DAYS ago. */
        stillStuckNow: { count: number; earlier: number } & Periods<number>
      })
    | null
}

export type ReportOptions = {
  days: number
  /** The hours that count as night, by the clock of `timeZone`: 23 to 8 is 23:00 to 07:59. */
  night: { from: number; to: number }
  timeZone: string
  /** Count only what concerns one server or one bot; null counts all. Mail counts when either end
   * is there. A share stays a share of all asks. */
  only?: { server: string | null; bot: string | null }
}

/** The value a quarter (0.25), half or any other part of the values lie below, by linear interpolation. */
export function quantile(values: readonly number[], part: number): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const at = (sorted.length - 1) * part
  const low = Math.floor(at)
  return sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (at - low)
}

const round = (value: number | null, digits = 1): number | null => (value === null ? null : Math.round(value * 10 ** digits) / 10 ** digits)
const minutes = (from: number, to: number) => (to - from) / 60_000
const times = (values: number[]): Times => ({ count: values.length, medianMinutes: round(quantile(values, 0.5)), slowestQuarterOverMinutes: round(quantile(values, 0.75)) })

/** An instant by the clock of a time zone, e.g. `2026-12-12T19:00:00+01:00`. */
export function clock(timeZone: string): { text(at: number): string; hour(at: number): number } {
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'longOffset'
  })
  const parts = (at: number) => Object.fromEntries(format.formatToParts(at).map((p) => [p.type, p.value]))
  return {
    text(at) {
      const p = parts(at)
      return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${p.timeZoneName.replace('GMT', '') || '+00:00'}`
    },
    hour: (at) => Number(parts(at).hour)
  }
}

export const isNight = (hour: number, night: { from: number; to: number }): boolean =>
  night.from <= night.to ? hour >= night.from && hour < night.to : hour >= night.from || hour < night.to

/** One time an item was in Needs you. `end` null: it still is. */
export type Wait = { asked: number; end: number | null; how: 'answer' | 'bot' | 'owner' | 'orca' | null }

/**
 * An item's waits on the owner, up to `now`. A wait begins when the item enters Needs you; a bot
 * that asks again meanwhile does not begin a new one. It ends when the item leaves Needs you, and
 * counts as answered only if the owner's answer is what moved it.
 */
export function waitsOf(changes: Exclude<ItemHistory['changes'], string>, now: number): Wait[] {
  const waits: Wait[] = []
  let asked: number | null = null
  for (const change of changes) {
    if (change.at > now) break
    if (change.to === 'needs_you') asked ??= change.at
    else if (asked !== null) {
      const how = change.by === 'owner' ? (change.cause === 'answer' ? 'answer' : 'owner') : change.by === 'bot' ? 'bot' : 'orca'
      waits.push({ asked, end: change.at, how })
      asked = null
    }
  }
  if (asked !== null) waits.push({ asked, end: null, how: null })
  return waits
}

const MAIL_PARTS: readonly Part[] = ['servers', 'inbox', 'worktrees', 'runs', 'workers', 'bots']
const ITEM_PARTS: readonly Part[] = ['servers', 'bots', 'items']
const WAIT_PARTS: readonly Part[] = [...ITEM_PARTS, 'item']

export function buildReport(data: MetricsData, options: ReportOptions): Report {
  const { days, night, timeZone } = options
  const { server: onlyServer = null, bot: onlyBot = null } = options.only ?? {}
  const { readAt: now, missing } = data
  const local = clock(timeZone)
  const from = now - days * DAY
  const fromBefore = from - days * DAY

  const periodOf = (at: number): PeriodName | null => (at >= now || at < fromBefore ? null : at >= from ? 'now' : 'before')
  const both = <T>(work: (period: PeriodName) => T): Periods<T> => ({ now: work('now'), before: work('before') })
  /** How many of the times `at` fall in each period. */
  const count = (at: readonly number[]): Periods<number> => both((period) => at.filter((t) => periodOf(t) === period).length)
  /** Mail lies in the inboxes of both ends, so any server can be missing from it; items lie on one. */
  const section = (parts: readonly Part[], server: string | null = null): Section => {
    const of = missing.filter((m) => parts.includes(m.part) && (server === null || m.part === 'servers' || m.server === server))
    const unread = [...new Set(of.map((m) => m.server))]
    return { complete: unread.length === 0, unread }
  }

  const homes = new Map(data.bots.map((b) => [b.name, b.server]))
  const lives = (bot: string | null) => bot !== null && homes.get(bot) === onlyServer
  /** Whether what lies between two bots concerns the server and the bot asked for. */
  const concerns = (x: { from: string | null; to: string | null }) => (onlyBot === null || x.from === onlyBot || x.to === onlyBot) && (onlyServer === null || lives(x.from) || lives(x.to))
  const belongs = (x: { server: string; bot: string | null }) => (onlyBot === null || x.bot === onlyBot) && (onlyServer === null || x.server === onlyServer)

  const notes: string[] = []
  for (const s of data.servers) {
    if (s.atLimit) notes.push(`${s.server}: the inbox answered with as many messages as asked for (${s.messages}), so older mail may be missing.`)
    if (s.mailFrom !== null && s.mailFrom > fromBefore)
      notes.push(`${s.server}: its mail begins ${local.text(s.mailFrom).slice(0, 10)}, inside ${s.mailFrom > from ? 'this period' : 'the period before'}, so the two periods do not compare fairly.`)
  }

  // --- Mail between bots: pairs, load, first replies -------------------------------------------
  const everyAsk = data.asks.flatMap((a) => {
    const period = periodOf(a.at)
    return period ? [{ ...a, period, reply: a.replyAt === null ? null : minutes(a.at, a.replyAt) }] : []
  })
  const asks = everyAsk.filter(concerns)
  type Counted = (typeof asks)[number]
  const kinds = <T>(work: (type: Ask['type']) => T) => ({ questions: work('question'), handoffs: work('handoff') })
  const counts = (rows: readonly Counted[]): AskCounts => kinds((type) => count(rows.filter((a) => a.type === type).map((a) => a.at)))
  const replies = (rows: readonly Counted[]) =>
    kinds((type) =>
      both((period): FirstReply => {
        const asked = rows.filter((a) => a.type === type && a.period === period)
        const { count: replied, ...took } = times(asked.flatMap((a) => (a.reply === null ? [] : [a.reply])))
        return { asks: asked.length, replied, ...took }
      })
    )
  const total = counts(everyAsk)
  const shares = (rows: readonly Counted[]) => {
    const own = counts(rows)
    const share = (kind: keyof AskCounts) => both((period): Share => ({ count: own[kind][period], share: total[kind][period] ? round(own[kind][period] / total[kind][period], 3) : null }))
    return { questions: share('questions'), handoffs: share('handoffs') }
  }

  const pairKey = (x: { from: string; to: string }) => JSON.stringify([x.from, x.to].sort())
  const between = new Map<string, { at: number[]; asks: Counted[] }>()
  for (const m of data.mail) {
    if (!periodOf(m.at) || !concerns(m)) continue
    const key = pairKey(m)
    const pair = between.get(key) ?? { at: [], asks: [] }
    pair.at.push(m.at)
    between.set(key, pair)
  }
  for (const a of asks) between.get(pairKey(a))?.asks.push(a)
  const pairs = [...between].map(([key, { at, asks }]): Pair => {
    const [a, b] = JSON.parse(key) as [string, string]
    return {
      bots: [a, b],
      messages: count(at),
      directions: [[a, b], [b, a]].map(([from, to]) => ({ from, to, ...counts(asks.filter((x) => x.from === from)) })),
      asks: asks.map(({ at, period, type, from, to, subject, reply }) => ({ at: local.text(at), period, type, from, to, subject: subject ?? '', firstReplyMinutes: round(reply) }))
    }
  })
  const asked = (rows: readonly { period: PeriodName }[], period: PeriodName) => rows.filter((r) => r.period === period).length
  pairs.sort((a, b) => asked(b.asks, 'now') - asked(a.asks, 'now') || b.messages.now - a.messages.now || asked(b.asks, 'before') - asked(a.asks, 'before') || byName(a.bots.join(), b.bots.join()))

  const received = (bot: string) => asks.filter((a) => a.to === bot)
  const bots = [...new Set([...homes.keys(), ...asks.flatMap((a) => [a.from, a.to])])]
    .map((bot): BotLoad => ({ bot, server: homes.get(bot) ?? null, received: shares(received(bot)), sent: shares(asks.filter((a) => a.from === bot)), firstReply: replies(received(bot)) }))
    .sort((a, b) => asked(received(b.bot), 'now') - asked(received(a.bot), 'now') || asked(received(b.bot), 'before') - asked(received(a.bot), 'before') || byName(a.bot, b.bot))

  // --- Waits on the owner, and items -----------------------------------------------------------
  const items = data.items.filter(belongs)
  const itemOf = new Map(items.map((i) => [`${i.server}:${i.number}`, i]))
  const waits = data.waits.filter(belongs)
  const answered = (rows: readonly WaitRow[]) =>
    both((period) => times(rows.flatMap((w) => (w.how === 'answer' && w.end !== null && periodOf(w.asked) === period ? [minutes(w.asked, w.end)] : []))))
  const atNight = (w: { asked: number }) => isNight(local.hour(w.asked), night)
  const ended = (how: Wait['how']) => count(waits.filter((w) => w.how === how).map((w) => w.asked))
  const openWait = (server: string, item: number, since: number | null): OpenWait[] => {
    const of = itemOf.get(`${server}:${item}`)
    return of ? [{ server, bot: of.bot, item, title: of.title, askedAt: since === null ? null : local.text(since), waitingMinutes: since === null ? null : round(minutes(since, now)) }] : []
  }
  const openWaits = [
    ...waits.filter((w) => w.end === null).sort((a, b) => a.asked - b.asked).flatMap((w) => openWait(w.server, w.item, w.asked)),
    ...data.waitUnknown.flatMap((w) => openWait(w.server, w.item, null))
  ]
  const openItems = items.filter((i) => !isClosed(i))
  const byStatus: Record<string, number> = {}
  for (const i of openItems) byStatus[i.status] = (byStatus[i.status] ?? 0) + 1
  const unchanged = openItems.filter((i) => now - i.updatedAt > UNCHANGED_DAYS * DAY).sort((a, b) => a.updatedAt - b.updatedAt)

  // --- Stuck workers ---------------------------------------------------------------------------
  const stuck = data.stuck.filter(belongs)
  const stillStuck = stuck.filter(isStillStuck).map((s) => s.since)
  const stillStuckIn = count(stillStuck)
  const stuckCounts = (rows: readonly StuckRow[]): StuckCounts => {
    const took = rows.flatMap((s) => (s.clearedAt === null ? [] : [minutes(s.since, s.clearedAt)]))
    return {
      times: rows.length,
      movedOn: took.length,
      medianMinutes: round(quantile(took, 0.5)),
      longestMinutes: round(quantile(took, 1)),
      workerEnded: rows.filter((s) => s.ended).length,
      stillStuck: rows.filter((s) => !s.ended).length - took.length
    }
  }

  // What was not read is null, never zero, also when only one server or bot is asked for: its mail
  // counts only if its own inbox was read and its bots are known, its items only if they were read.
  const unread = (part: Part, server: string | null, bot: string | null = null) => missing.some((m) => m.part === part && m.server === server && (bot === null || m.bot === bot))
  const home = onlyBot === null ? null : (homes.get(onlyBot) ?? null)
  const read = (server: string | null) => (s: ServerRead) => server === null || s.server === server
  const noMail =
    !data.servers.some((s) => s.messages !== null && read(onlyServer)(s)) || !data.servers.some((s) => s.messages !== null && read(home)(s)) || (onlyServer !== null && unread('bots', onlyServer))
  const noItems = !data.servers.some((s) => s.items !== null && read(onlyServer ?? home)(s)) || (onlyBot !== null && unread('items', onlyServer ?? home, onlyBot))
  return {
    report: 'bot-trace-metrics',
    format: 1,
    madeAt: local.text(now),
    days,
    period: { from: local.text(from), to: local.text(now) },
    periodBefore: { from: local.text(fromBefore), to: local.text(from) },
    timeZone,
    night,
    servers: data.servers.map(({ server, read, messages, mailFrom, items, itemsFrom }) => ({
      server, read, messages, mailFrom: mailFrom === null ? null : local.text(mailFrom), items, itemsFrom: itemsFrom === null ? null : local.text(itemsFrom)
    })),
    skipped: data.skipped,
    missing,
    notes,
    mail: noMail ? null : {
      ...section(MAIL_PARTS),
      asks: counts(asks),
      firstReply: replies(asks),
      leftOut: {
        botUnknown: count(data.leftOut.filter((m) => m.why === 'unknown' && concerns(m)).map((m) => m.at)),
        ownWork: count(data.leftOut.filter((m) => m.why === 'own-work' && concerns(m)).map((m) => m.at))
      },
      pairs,
      bots
    },
    waits: noItems ? null : {
      ...section(WAIT_PARTS, onlyServer),
      answered: { all: answered(waits), day: answered(waits.filter((w) => !atNight(w))), night: answered(waits.filter(atNight)) },
      endedByBot: ended('bot'),
      endedByOwnerWithoutAnswer: ended('owner'),
      endedByOrca: ended('orca'),
      stillOpen: ended(null),
      openNow: { count: openWaits.length, oldestMinutes: openWaits[0]?.waitingMinutes ?? null, items: openWaits }
    },
    items: noItems ? null : {
      ...section(ITEM_PARTS, onlyServer),
      opened: count(items.map((i) => i.createdAt)),
      closed: count(items.flatMap((i) => (i.closedAt === null ? [] : [i.closedAt]))),
      done: doneIn(items, now, days, [...new Set(data.bots.filter((b) => belongs({ server: b.server, bot: b.name })).map((b) => b.name))]),
      openNow: { count: openItems.length, byStatus },
      unchanged: {
        days: UNCHANGED_DAYS,
        count: unchanged.length,
        items: unchanged.map((i) => ({ server: i.server, bot: i.bot, item: i.number, title: i.title, status: i.status, changedAt: local.text(i.updatedAt), days: Math.floor((now - i.updatedAt) / DAY) }))
      }
    },
    stuck: noMail ? null : {
      ...section(MAIL_PARTS),
      kinds: (Object.keys(STUCK_LABEL) as StuckKind[]).map((kind) => ({
        kind, label: STUCK_LABEL[kind], ...both((period) => stuckCounts(stuck.filter((s) => s.kind === kind && periodOf(s.since) === period)))
      })),
      stillStuckNow: { count: stillStuck.length, ...stillStuckIn, earlier: stillStuck.length - stillStuckIn.now - stillStuckIn.before }
    }
  }
}
