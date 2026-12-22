// The metrics report: counts and times worked out from what tools/history.ts read. Pure functions.
// The result holds bot names, subjects and item titles, never the text of a message or an item.
//
// Everything is counted in two periods of the same length, `now` and the one `before` it. An ask,
// a wait or a stuck worker belongs to the period it began in, however long it went on.
import { HOUR, STUCK_LABEL, mailHistory, parseTime, type BotMail, type StuckKind, type StuckSpell } from '../src/model'
import type { History, ItemHistory, Missing, Part, ServerHistory } from './history'

const DAY = 24 * HOUR
/** An open item without a change for this many days is listed as unchanged. */
export const UNCHANGED_DAYS = 7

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
  /** Null: no server's inbox could be read. */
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
  /** Null: no server's items could be read. */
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
        openNow: { count: number; byStatus: Record<string, number> }
        unchanged: { days: number; count: number; items: UnchangedItem[] }
      })
    | null
  stuck: (Section & { kinds: { kind: StuckKind; label: string; now: StuckCounts; before: StuckCounts }[] }) | null
}

export type ReportOptions = {
  now: number
  days: number
  /** The hours that count as night, by the clock of `timeZone`: 23 to 8 is 23:00 to 07:59. */
  night: { from: number; to: number }
  timeZone: string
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

/** Minutes until the first reply to an ask: the first mail in its thread that is not from the
 * asker's own bot. Orca's automatic notices ("ended its turn without a reply") are no reply. */
function firstReplyMinutes(ask: BotMail, thread: readonly BotMail[]): number | null {
  const reply = thread.find((m) => m.id !== ask.id && m.at >= ask.at && !m.notice && m.from !== ask.from)
  return reply ? minutes(ask.at, reply.at) : null
}

const isOwnWork = (m: BotMail) => m.ownWork || (m.from !== null && m.from === m.to)
const isBetweenBots = (m: BotMail) => !isOwnWork(m) && m.from !== null && m.to !== null

const MAIL_PARTS: readonly Part[] = ['servers', 'inbox', 'worktrees', 'runs', 'workers', 'bots']
const ITEM_PARTS: readonly Part[] = ['servers', 'bots', 'items']
const WAIT_PARTS: readonly Part[] = [...ITEM_PARTS, 'item']

export function buildReport(history: History, options: ReportOptions): Report {
  const { now, days, night, timeZone } = options
  const local = clock(timeZone)
  const from = now - days * DAY
  const fromBefore = from - days * DAY
  const { servers } = history
  const missing = [...history.missing, ...servers.flatMap((s) => s.missing)]

  const periodOf = (at: number): PeriodName | null => (at >= now || at < fromBefore ? null : at >= from ? 'now' : 'before')
  const both = <T>(work: (period: PeriodName) => T): Periods<T> => ({ now: work('now'), before: work('before') })
  /** How many of the times `at` fall in each period. */
  const count = (at: readonly number[]): Periods<number> => both((period) => at.filter((t) => periodOf(t) === period).length)
  const section = (parts: readonly Part[]): Section => {
    const unread = [...new Set(missing.filter((m) => parts.includes(m.part)).map((m) => m.server))]
    return { complete: unread.length === 0, unread }
  }
  const has = (server: ServerHistory, part: Part) => !server.missing.some((m) => m.part === part)
  /** At least one bot's items were read, or the server has no bot. */
  const hasItems = (server: ServerHistory) => has(server, 'bots') && (server.items.length > 0 || has(server, 'items'))
  const withMail = servers.filter((s) => has(s, 'inbox'))
  const withItems = servers.filter(hasItems)
  const earliest = (at: number[]): number | null => at.reduce<number | null>((min, t) => (t > 0 && (min === null || t < min) ? t : min), null)

  const covers = servers.map((s) => ({
    server: s.data.mac,
    mail: earliest(s.data.messages.map((m) => parseTime(m.created_at))),
    items: earliest(s.items.map((i) => i.createdAt)),
    messages: s.data.messages.length,
    atLimit: s.inboxAtLimit
  }))
  const notes: string[] = []
  for (const c of covers) {
    if (c.atLimit) notes.push(`${c.server}: the inbox answered with as many messages as asked for (${c.messages}), so older mail may be missing.`)
    if (c.mail !== null && c.mail > fromBefore)
      notes.push(`${c.server}: its mail begins ${local.text(c.mail).slice(0, 10)}, inside ${c.mail > from ? 'this period' : 'the period before'}, so the two periods do not compare fairly.`)
  }

  // --- Mail between bots: pairs, load, first replies -------------------------------------------
  const { mail: everyMail, stuck: everySpell } = mailHistory(servers.map((s) => s.data))
  const mail = everyMail.filter((m) => m.at <= now && !m.notice)
  const threads = new Map<string, BotMail[]>()
  for (const m of mail) if (m.thread) threads.set(m.thread, [...(threads.get(m.thread) ?? []), m])

  const allAsks = mail.filter((m) => m.type === 'question' || m.type === 'handoff')
  const asks = allAsks.flatMap((m) => {
    const period = periodOf(m.at)
    if (!period || !isBetweenBots(m)) return []
    return [{ at: m.at, period, type: m.type as Ask['type'], from: m.from as string, to: m.to as string, subject: m.subject, reply: firstReplyMinutes(m, threads.get(m.id) ?? []) }]
  })
  type AskRow = (typeof asks)[number]
  const kinds = <T>(work: (type: Ask['type']) => T) => ({ questions: work('question'), handoffs: work('handoff') })
  const counts = (rows: readonly AskRow[]): AskCounts => kinds((type) => count(rows.filter((a) => a.type === type).map((a) => a.at)))
  const replies = (rows: readonly AskRow[]) =>
    kinds((type) =>
      both((period): FirstReply => {
        const asked = rows.filter((a) => a.type === type && a.period === period)
        const { count: replied, ...took } = times(asked.flatMap((a) => (a.reply === null ? [] : [a.reply])))
        return { asks: asked.length, replied, ...took }
      })
    )
  const total = counts(asks)
  const shares = (rows: readonly AskRow[]) => {
    const own = counts(rows)
    const share = (kind: keyof AskCounts) => both((period): Share => ({ count: own[kind][period], share: total[kind][period] ? round(own[kind][period] / total[kind][period], 3) : null }))
    return { questions: share('questions'), handoffs: share('handoffs') }
  }

  const pairKey = (a: string, b: string) => JSON.stringify([a, b].sort())
  const between = new Map<string, number[]>()
  for (const m of mail) {
    if (!isBetweenBots(m) || !periodOf(m.at)) continue
    const key = pairKey(m.from as string, m.to as string)
    between.set(key, [...(between.get(key) ?? []), m.at])
  }
  const pairs = [...between].map(([key, at]): Pair => {
    const [a, b] = JSON.parse(key) as [string, string]
    const own = asks.filter((x) => pairKey(x.from, x.to) === key)
    return {
      bots: [a, b],
      messages: count(at),
      directions: [[a, b], [b, a]].map(([from, to]) => ({ from, to, ...counts(own.filter((x) => x.from === from)) })),
      asks: own.map(({ at, period, type, from, to, subject, reply }) => ({ at: local.text(at), period, type, from, to, subject, firstReplyMinutes: round(reply) }))
    }
  })
  const asked = (rows: readonly { period: PeriodName }[], period: PeriodName) => rows.filter((r) => r.period === period).length
  pairs.sort((a, b) => asked(b.asks, 'now') - asked(a.asks, 'now') || b.messages.now - a.messages.now || asked(b.asks, 'before') - asked(a.asks, 'before') || a.bots.join().localeCompare(b.bots.join()))

  const homes = new Map<string, string>()
  for (const s of servers) for (const b of s.data.bots) if (typeof b.name === 'string' && !(s.data.local && b.server && typeof b.server === 'object')) homes.set(b.name, s.data.mac)
  const received = (bot: string) => asks.filter((a) => a.to === bot)
  const bots = [...new Set([...homes.keys(), ...asks.flatMap((a) => [a.from, a.to])])]
    .map((bot): BotLoad => ({ bot, server: homes.get(bot) ?? null, received: shares(received(bot)), sent: shares(asks.filter((a) => a.from === bot)), firstReply: replies(received(bot)) }))
    .sort((a, b) => asked(received(b.bot), 'now') - asked(received(a.bot), 'now') || asked(received(b.bot), 'before') - asked(received(a.bot), 'before') || a.bot.localeCompare(b.bot))

  // --- Waits on the owner, and items -----------------------------------------------------------
  const items = withItems.flatMap((s) => s.items.map((item) => ({ ...item, server: s.data.mac })))
  const waits = items.flatMap((item) => (typeof item.changes === 'string' ? [] : waitsOf(item.changes, now).map((wait) => ({ ...wait, item }))))
  const answered = (rows: typeof waits) =>
    both((period) => times(rows.flatMap((w) => (w.how === 'answer' && w.end !== null && periodOf(w.asked) === period ? [minutes(w.asked, w.end)] : []))))
  const atNight = (w: { asked: number }) => isNight(local.hour(w.asked), night)
  const ended = (how: Wait['how']) => count(waits.filter((w) => w.how === how).map((w) => w.asked))
  const openWait = (item: (typeof items)[number], since: number | null): OpenWait => ({
    server: item.server, bot: item.bot, item: item.number, title: item.title, askedAt: since === null ? null : local.text(since), waitingMinutes: since === null ? null : round(minutes(since, now))
  })
  const openWaits = [
    ...waits.filter((w) => w.end === null).sort((a, b) => a.asked - b.asked).map((w) => openWait(w.item, w.asked)),
    // Its history could not be read: it waits, but not known since when.
    ...items.filter((i) => i.changes === 'failed' && i.status === 'needs_you').map((i) => openWait(i, null))
  ]
  const openItems = items.filter((i) => i.status !== 'done' && i.status !== 'canceled')
  const byStatus: Record<string, number> = {}
  for (const i of openItems) byStatus[i.status] = (byStatus[i.status] ?? 0) + 1
  const unchanged = openItems.filter((i) => now - i.updatedAt > UNCHANGED_DAYS * DAY).sort((a, b) => a.updatedAt - b.updatedAt)

  // --- Stuck workers ---------------------------------------------------------------------------
  const stuckCounts = (spells: readonly StuckSpell[]): StuckCounts => {
    const took = spells.flatMap((s) => (s.clearedAt === null || s.clearedAt > now ? [] : [minutes(s.since, s.clearedAt)]))
    return {
      times: spells.length,
      movedOn: took.length,
      medianMinutes: round(quantile(took, 0.5)),
      longestMinutes: round(quantile(took, 1)),
      workerEnded: spells.filter((s) => s.end === 'ended').length,
      stillStuck: spells.filter((s) => s.end !== 'ended').length - took.length
    }
  }

  return {
    report: 'bot-trace-metrics',
    format: 1,
    madeAt: local.text(now),
    days,
    period: { from: local.text(from), to: local.text(now) },
    periodBefore: { from: local.text(fromBefore), to: local.text(from) },
    timeZone,
    night,
    servers: servers.map((s, i) => ({
      server: s.data.mac,
      read: s.missing.length === 0 ? 'all' : has(s, 'inbox') || hasItems(s) ? 'part' : 'nothing',
      messages: has(s, 'inbox') ? s.data.messages.length : null,
      mailFrom: covers[i].mail === null ? null : local.text(covers[i].mail),
      items: hasItems(s) ? s.items.length : null,
      itemsFrom: covers[i].items === null ? null : local.text(covers[i].items)
    })),
    skipped: history.skipped,
    missing,
    notes,
    mail: withMail.length === 0 ? null : {
      ...section(MAIL_PARTS),
      asks: total,
      firstReply: replies(asks),
      leftOut: {
        botUnknown: count(allAsks.filter((m) => !isOwnWork(m) && !isBetweenBots(m)).map((m) => m.at)),
        ownWork: count(allAsks.filter(isOwnWork).map((m) => m.at))
      },
      pairs,
      bots
    },
    waits: withItems.length === 0 ? null : {
      ...section(WAIT_PARTS),
      answered: { all: answered(waits), day: answered(waits.filter((w) => !atNight(w))), night: answered(waits.filter(atNight)) },
      endedByBot: ended('bot'),
      endedByOwnerWithoutAnswer: ended('owner'),
      endedByOrca: ended('orca'),
      stillOpen: ended(null),
      openNow: { count: openWaits.length, oldestMinutes: openWaits[0]?.waitingMinutes ?? null, items: openWaits }
    },
    items: withItems.length === 0 ? null : {
      ...section(ITEM_PARTS),
      opened: count(items.map((i) => i.createdAt)),
      closed: count(items.flatMap((i) => (i.closedAt === null ? [] : [i.closedAt]))),
      openNow: { count: openItems.length, byStatus },
      unchanged: {
        days: UNCHANGED_DAYS,
        count: unchanged.length,
        items: unchanged.map((i) => ({ server: i.server, bot: i.bot, item: i.number, title: i.title, status: i.status, changedAt: local.text(i.updatedAt), days: Math.floor((now - i.updatedAt) / DAY) }))
      }
    },
    stuck: withMail.length === 0 ? null : {
      ...section(MAIL_PARTS),
      kinds: (Object.keys(STUCK_LABEL) as StuckKind[]).map((kind) => ({
        kind, label: STUCK_LABEL[kind], ...both((period) => stuckCounts(everySpell.filter((s) => s.kind === kind && periodOf(s.since) === period)))
      }))
    }
  }
}
