// What the worker hands the panel, and the filters the panel applies. Pure, shared by both.
import {
  BOT_ID, CHAT_ID,
  HOUR,
  WINDOWS,
  type BotLink,
  type Disk,
  type Doing,
  type LiveWorker,
  type Model,
  type NeedsYouItem,
  type ReadTimes,
  type Start,
  type StuckItem,
  type TraceDetail,
  type TraceState,
  type TraceSummary,
  type Usage,
  type Window,
  type WorkItem,
  type WorkLists,
  oldestOf,
  withoutCommand
} from './model'
import { HOST_COLORS } from './device-colors'
import type { WorkTimes } from './worktime'
import { byName, plural } from './parts'
import { packedBytes } from './pieces'

export type TraceRow = Pick<
  TraceSummary,
  'id' | 'label' | 'state' | 'answered' | 'holderLabel' | 'heldSince' | 'lastAt' | 'macs' | 'bots' | 'stuck' | 'count' | 'items'
>

/** What a worker works on, as its bot's list of work says. */
export type Work = {
  title: string
  /** The title is the one of the worker it goes on from: the list does not have the follow-up itself. */
  ofEarlier: boolean
  pr: { number: number; state: string | null; url: string | null } | null
}
/** `work` is null when the list of work was not read, or does not have the worker. */
export type LiveRow = Pick<LiveWorker, 'bot' | 'mac' | 'label' | 'state' | 'dispatch' | 'doing' | 'since' | 'items' | 'followUp' | 'began' | 'opened'> & { work: Work | null }

export type Snapshot = {
  generatedAt: number
  /** There was too much mail for all of it to be here: the older traces and links are left out, and this is since
   * when none is. Null: nothing is left out. */
  newestFrom: number | null
  /** Traces with mail in the last 7 days or an item in Needs you, most urgent first. */
  traces: TraceRow[]
  stuck: StuckItem[]
  /** Every item in Needs you now, on every Orca read, oldest first. */
  items: NeedsYouItem[]
  /** Every bot, with the Orca it lives on. */
  botHomes: Model['botHomes']
  liveWorkers: LiveRow[]
  /** One entry for each live worker whose bot is not known. */
  liveUnknown: { mac: string; doing: Doing; began: number | null; opened: number | null }[]
  /** How many workers of a bot ran on an Orca that cannot be read now. */
  notReached: { mac: string; bot: string | null; workers: number }[]
  noWorker: Model['noWorker']
  workerUnseen: Model['workerUnseen']
  /** The bots whose list of work was asked for: why it could not be read, and how many workers it
   * calls working that have no open session. */
  workLists: { bot: string; error: string | null; notOpen: number }[]
  ownChats: Model['ownChats']
  otherChats: Model['otherChats']
  workingBots: Model['workingBots']
  /** How long each bot worked. Null: not counted yet. */
  workTimes: WorkTimes | null
  /** Handoffs and questions between bots in the last 7 days. */
  links: BotLink[]
  macs: string[]
  bots: string[]
  hosts: Model['hosts']
}

export type Filters = { mac: string; bot: string; window: Window }

export const ALL = 'all'
export const MAX_EVENTS = 400
/** Bump when the snapshot's shape changes: a stored snapshot of another version is not read. */
export const SNAPSHOT_VERSION = 4

type Raw = Record<string, unknown>

function workOf(row: Raw, ofEarlier: boolean): Work | null {
  if (typeof row.title !== 'string' || !row.title) return null
  const pr = isObj(row.pr) && typeof row.pr.number === 'number' ? { number: row.pr.number, state: /^[a-z_]{1,12}$/i.test(String(row.pr.state)) ? String(row.pr.state) : null, url: textOrNull(row.pr.url) } : null
  return { title: row.title, ofEarlier, pr }
}

/** Each live worker with its row in its bot's list of work, or the row of the one it goes on from. */
function withWork({ liveWorkers, notReached }: Model, lists: WorkLists): Pick<Snapshot, 'liveWorkers' | 'workLists'> {
  const accounted = new Set([...liveWorkers, ...notReached].map((w) => w.dispatch))
  return {
    liveWorkers: liveWorkers.map(({ session, earlier, ...w }) => {
      const rows = new Map((lists.get(w.bot)?.rows ?? []).map((row) => [row.dispatchId, row]))
      const own = rows.get(w.dispatch)
      const before = earlier.map((d) => rows.get(d)).find((row) => row !== undefined)
      // The list knows an agent at rest too, but only for a worker on the bot's own Orca.
      const doing = w.doing ?? (own?.idle === true ? 'resting' : null)
      const began = oldestOf([w.began, numOrNull(own?.startedAt)])
      return { ...w, doing, work: own ? workOf(own, false) : before ? workOf(before, true) : null, began, opened: w.opened ?? began }
    }),
    workLists: [...lists].map(([bot, { rows, error }]) => ({ bot, error, notOpen: rows.filter((r) => r.state === 'working' && !accounted.has(String(r.dispatchId))).length }))
  }
}

function countAway(away: Model['notReached']): Snapshot['notReached'] {
  const by = new Map<string, Snapshot['notReached'][number]>()
  for (const { mac, bot } of away) {
    const row = by.get(`${mac}\n${bot}`) ?? { mac, bot, workers: 0 }
    by.set(`${mac}\n${bot}`, { ...row, workers: row.workers + 1 })
  }
  return [...by.values()]
}

/** `work`: what the bots' lists of work say, for the live workers. */
export function toSnapshot(model: Model, now: number, work: WorkLists = new Map(), workTimes: WorkTimes | null = null): Snapshot {
  const since = now - WINDOWS['7d']
  const traces = model.traces
    .filter((t) => t.lastAt >= since || t.items.length > 0)
    .map(({ id, label, state, answered, holderLabel, heldSince, lastAt, macs, bots, stuck, count, items }) => ({
      id,
      label,
      state,
      answered,
      holderLabel,
      heldSince,
      lastAt,
      macs,
      bots,
      stuck,
      count,
      items
    }))
  const ids = new Set(traces.map((t) => t.id))
  return {
    generatedAt: model.generatedAt,
    newestFrom: null,
    traces,
    stuck: model.stuck.filter((s) => s.live || (s.traceId !== null && ids.has(s.traceId))),
    items: model.items.map((item) => ({ ...item, traceIds: item.traceIds.filter((id) => ids.has(id)) })),
    botHomes: model.botHomes,
    ...withWork(model, work),
    liveUnknown: model.liveUnknown.map(({ mac, doing, began, opened }) => ({ mac, doing, began, opened })),
    notReached: countAway(model.notReached),
    noWorker: model.noWorker,
    workerUnseen: model.workerUnseen,
    ownChats: model.ownChats,
    otherChats: model.otherChats,
    workingBots: model.workingBots,
    workTimes,
    links: model.links.filter((l) => l.at >= since),
    macs: model.macs,
    bots: model.bots,
    hosts: model.hosts
  }
}

/** The snapshot, or as much of it as fits into so many bytes (`packedBytes`): the newest traces and links up to the
 * same moment, and every trace that waits for the user or is stuck, however old. */
export function newestPart(snapshot: Snapshot, most: number): Snapshot {
  if (packedBytes(snapshot) <= most) return snapshot
  const stuck = new Set(snapshot.stuck.map((s) => s.traceId))
  const stays = (t: TraceRow) => t.items.length > 0 || t.stuck.length > 0 || stuck.has(t.id)
  const since = (from: number): Snapshot => ({
    ...snapshot,
    newestFrom: from,
    traces: snapshot.traces.filter((t) => t.lastAt >= from || stays(t)),
    links: snapshot.links.filter((l) => l.at >= from)
  })
  const rows = [
    ...snapshot.traces.filter((t) => !stays(t)).map((t) => ({ at: t.lastAt, bytes: packedBytes(t) + 1 })),
    ...snapshot.links.map((l) => ({ at: l.at, bytes: packedBytes(l) + 1 }))
  ].sort((a, b) => b.at - a.at)
  let left = most - packedBytes(since(Number.MAX_SAFE_INTEGER))
  const tooMuch = rows.find((row) => (left -= row.bytes) < 0)
  return tooMuch ? since(tooMuch.at + 1) : snapshot
}

// ---------------------------------------------------------------------------------------------
// A snapshot that came from storage or an older version: check its shape before drawing it.

const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const text = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback)
const textOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null)
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const readTimes = (v: unknown): ReadTimes => {
  const t = isObj(v) ? v : {}
  return { mail: numOrNull(t.mail), items: numOrNull(t.items), workers: numOrNull(t.workers), sessions: numOrNull(t.sessions), chats: numOrNull(t.chats) }
}
const rows = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter(isObj) : [])
/** What a word can be made of: whole readings of a computer with a core and some memory. */
const usageOf = (v: unknown): Usage | null => {
  const u = isObj(v) ? v : {}
  const readings = rows(u.readings)
    .map((r) => ({ at: num(r.at), load: numOrNull(r.load), free: num(r.free, -1), workers: numOrNull(r.workers), ...(num(r.atWork, -1) >= 0 && { atWork: num(r.atWork) }), ...(num(r.busy, -1) >= 0 && num(r.busy) <= 1 && { busy: num(r.busy) }), ...(r.settling === true && { settling: true as const }) }))
    .filter((r) => r.at > 0 && r.free >= 0)
  const hours = rows(u.hours)
    .map((h) => ({ at: num(h.at), workers: num(h.workers, -1), ...(num(h.atWork, -1) >= 0 && { atWork: num(h.atWork) }), readings: num(h.readings), load: numOrNull(h.load), used: num(h.used, -1), ...(h.busy !== undefined && { busy: numOrNull(h.busy) }) }))
    .filter((h) => h.at > 0 && h.workers >= 0 && h.readings > 0 && h.used >= 0)
  return num(u.cores) > 0 && num(u.total) > 0 && readings.length > 0 ? { cores: num(u.cores), total: num(u.total), readings, hours } : null
}
const diskOf = (v: unknown): Disk | null => (isObj(v) && num(v.total) > 0 ? { free: num(v.free), total: num(v.total) } : null)
const startsOf = (v: unknown): [string, Start][] =>
  (Array.isArray(v) ? v : []).flatMap((e) => (Array.isArray(e) && typeof e[0] === 'string' && isObj(e[1]) ? [[e[0], { at: numOrNull(e[1].at), after: textOrNull(e[1].after) }] as [string, Start]] : []))
/** Up to 0.17.1 only `began` was stored. */
const openedOf = (w: Raw): number | null => numOrNull(w.opened === undefined ? w.began : w.opened)
const STATES: readonly TraceState[] = ['stuck', 'waiting', 'moving', 'done', 'quiet']
const DOING: readonly Doing[] = ['working', 'command', 'answer', 'resting']
const doingOf = (v: unknown): Doing => DOING.find((d) => d === v) ?? null
const workItems = (v: unknown): WorkItem[] =>
  rows(v)
    .filter((i) => typeof i.number === 'number' && typeof i.bot === 'string')
    .map((i) => ({
      key: text(i.key, `${text(i.mac)}:${i.number}`),
      mac: text(i.mac),
      bot: i.bot as string,
      botId: typeof i.botId === 'string' && BOT_ID.test(i.botId) ? i.botId : null,
      number: i.number as number,
      title: text(i.title, `Item ${i.number}`),
      status: text(i.status),
      changedAt: num(i.changedAt)
    }))
/** Up to 0.17.0 nothing was counted. */
const workTimesOf = (v: unknown): WorkTimes | null => {
  if (!isObj(v) || num(v.since) <= 0) return null
  const by = <T>(of: unknown, one: (v: unknown) => T) => ({ '24h': one(isObj(of) ? of['24h'] : null), '7d': one(isObj(of) ? of['7d'] : null) })
  const worked = (w: unknown) => ({ own: num(isObj(w) ? w.own : 0), workers: num(isObj(w) ? w.workers : 0) })
  return {
    since: num(v.since),
    bots: rows(v.bots).map((b) => ({ bot: textOrNull(b.bot), server: text(b.server), in: by(b.in, worked) })),
    notRead: rows(v.notRead).map((n) => ({ server: text(n.server), in: by(n.in, num) }))
  }
}
const STUCK_KINDS: readonly StuckItem['kind'][] = ['permission', 'usage-limit', 'stopped', 'error', 'mail', 'blocked']

/**
 * The snapshot with every list and field the panel reads, or null when `raw` is not a snapshot
 * at all. Rows without an id are dropped and missing fields get empty values, so a snapshot an
 * older version stored (no `items`, no stuck reasons) draws as far as it goes instead of throwing.
 */
export function normalizeSnapshot(raw: unknown): Snapshot | null {
  if (!isObj(raw) || typeof raw.generatedAt !== 'number' || !Number.isFinite(raw.generatedAt)) return null
  const traces: TraceRow[] = rows(raw.traces)
    .filter((t) => typeof t.id === 'string')
    .map((t) => ({
      id: t.id as string,
      label: text(t.label, 'Trace'),
      state: STATES.includes(t.state as TraceState) ? (t.state as TraceState) : 'quiet',
      answered: t.answered === true,
      holderLabel: text(t.holderLabel),
      heldSince: num(t.heldSince),
      lastAt: num(t.lastAt),
      macs: texts(t.macs),
      bots: texts(t.bots),
      stuck: texts(t.stuck).filter((k): k is StuckItem['kind'] => STUCK_KINDS.includes(k as StuckItem['kind'])),
      count: num(t.count),
      items: texts(t.items)
    }))
  const stuck: StuckItem[] = rows(raw.stuck)
    .filter((s) => STUCK_KINDS.includes(s.kind as StuckItem['kind']))
    .map((s) => ({
      kind: s.kind as StuckItem['kind'],
      label: text(s.label, String(s.kind)),
      reason: withoutCommand(text(s.reason, text(s.label, String(s.kind)))),
      task: textOrNull(s.task),
      traceId: textOrNull(s.traceId),
      lane: text(s.lane),
      laneLabel: text(s.laneLabel, 'A worker'),
      bot: textOrNull(s.bot),
      workspace: textOrNull(s.workspace),
      mac: text(s.mac),
      since: num(s.since, num(raw.generatedAt)),
      until: numOrNull(s.until),
      subject: text(s.subject),
      live: s.live === true
    }))
  const items: NeedsYouItem[] = rows(raw.items)
    .filter((i) => typeof i.number === 'number' && typeof i.bot === 'string')
    .map((i) => ({
      key: text(i.key, `${text(i.mac)}:${i.number}`),
      mac: text(i.mac),
      bot: i.bot as string,
      number: i.number as number,
      title: text(i.title, `Item ${i.number}`),
      ask: textOrNull(i.ask),
      question: textOrNull(i.question),
      chat:
        isObj(i.chat) && typeof i.chat.id === 'string' && CHAT_ID.test(i.chat.id)
          ? { id: i.chat.id, title: textOrNull(i.chat.title) }
          : null,
      here: i.here === true,
      botId: typeof i.botId === 'string' && BOT_ID.test(i.botId) ? i.botId : null,
      since: num(i.since, num(raw.generatedAt)),
      snoozedUntil: numOrNull(i.snoozedUntil),
      traceIds: texts(i.traceIds)
    }))
  const links: BotLink[] = rows(raw.links)
    .filter((l) => typeof l.from === 'string' && typeof l.to === 'string')
    .map((l) => ({
      key: text(l.key),
      at: num(l.at),
      type: text(l.type, 'handoff'),
      from: l.from as string,
      to: l.to as string,
      mac: text(l.mac),
      subject: text(l.subject),
      traceId: text(l.traceId),
      // 0.10.0 and older did not store it: nothing counts as open until the worker's first answer.
      open: l.open === true
    }))
  return {
    generatedAt: raw.generatedAt,
    newestFrom: numOrNull(raw.newestFrom),
    traces,
    stuck,
    items,
    botHomes: rows(raw.botHomes)
      .filter((b) => typeof b.name === 'string')
      .map((b) => ({ name: b.name as string, mac: text(b.mac), id: typeof b.id === 'string' && BOT_ID.test(b.id) ? b.id : null, ...(b.paused === true && { paused: true as const }) })),
    liveWorkers: rows(raw.liveWorkers)
      .filter((w) => typeof w.bot === 'string')
      .map((w) => ({ bot: w.bot as string, mac: text(w.mac), label: text(w.label, 'Worker'), state: text(w.state), dispatch: text(w.dispatch), doing: doingOf(w.doing), since: numOrNull(w.since), followUp: w.followUp === true, began: numOrNull(w.began), opened: openedOf(w), items: Array.isArray(w.items) ? workItems(w.items) : null, work: isObj(w.work) ? workOf(w.work, w.work.ofEarlier === true) : null })),
    liveUnknown: rows(raw.liveUnknown).map((u) => ({ mac: text(u.mac), doing: doingOf(u.doing), began: numOrNull(u.began), opened: openedOf(u) })),
    notReached: rows(raw.notReached).map((u) => ({ mac: text(u.mac), bot: textOrNull(u.bot), workers: num(u.workers) })),
    noWorker: workItems(raw.noWorker),
    workerUnseen: rows(raw.workerUnseen).flatMap((i) => workItems([i]).map((item) => ({ ...item, on: textOrNull(i.on) }))),
    workLists: rows(raw.workLists).map((l) => ({ bot: text(l.bot), error: textOrNull(l.error), notOpen: num(l.notOpen) })),
    // 0.14.0 and older did not store them.
    ownChats: rows(raw.ownChats)
      .filter((c) => typeof c.bot === 'string')
      .map((c) => ({ bot: c.bot as string, mac: text(c.mac), title: textOrNull(c.title), since: numOrNull(c.since) })),
    otherChats: rows(raw.otherChats).map((c) => ({ bot: text(c.bot), chats: num(c.chats) })),
    workingBots: texts(raw.workingBots),
    workTimes: workTimesOf(raw.workTimes),
    links,
    macs: texts(raw.macs),
    bots: texts(raw.bots),
    hosts: rows(raw.hosts)
      .filter((h) => typeof h.mac === 'string')
      .map((h, i) => ({
        mac: h.mac as string,
        // 0.25.0 and older went by the place in the list.
        color: typeof h.color === 'number' ? h.color : Math.min(i, HOST_COLORS),
        local: h.local === true,
        ok: h.ok !== false,
        reached: h.reached !== false,
        messages: num(h.messages),
        errors: texts(h.errors),
        fetchedAt: num(h.fetchedAt),
        // 0.12.0 and older did not store it.
        readAt: readTimes(h.readAt),
        // 0.16.0 and older did not measure it.
        usage: usageOf(h.usage),
        usageError: textOrNull(h.usageError),
        // 0.23.0 and older did not tell it.
        told: isObj(h.told) && typeof h.told.line === 'string' ? { at: num(h.told.at), line: h.told.line } : null,
        toldError: textOrNull(h.toldError),
        mostWorkers: numOrNull(h.mostWorkers),
        disk: diskOf(h.disk),
        restartedAt: numOrNull(h.restartedAt),
        starts: startsOf(h.starts)
      }))
  }
}

/** A detail small enough to answer a panel: the newest events, no bodies. */
export function toDetail(detail: TraceDetail): TraceDetail {
  if (detail.events.length <= MAX_EVENTS) return detail
  return { ...detail, events: detail.events.slice(-MAX_EVENTS) }
}

export function inWindow(lastAt: number, window: Window, now: number): boolean {
  return lastAt >= now - WINDOWS[window]
}

/** Traces in the period, plus any that carry an item waiting on you now, however old. */
export function filterTraces(rows: readonly TraceRow[], f: Filters, now: number): TraceRow[] {
  return rows.filter(
    (t) =>
      (inWindow(t.lastAt, f.window, now) || t.state === 'waiting') &&
      (f.mac === ALL || t.macs.includes(f.mac)) &&
      (f.bot === ALL || t.bots.includes(f.bot))
  )
}

export function filterStuck(
  items: readonly StuckItem[],
  rows: readonly TraceRow[],
  f: Filters,
  now: number
): StuckItem[] {
  const visible = new Set(filterTraces(rows, f, now).map((t) => t.id))
  return items.filter((s) =>
    s.traceId ? visible.has(s.traceId) : (f.mac === ALL || s.mac === f.mac) && (f.bot === ALL || s.bot === f.bot)
  )
}

/** The pieces of work that move: with mail in the last 6 hours, and neither stuck, waiting on the user nor done. */
export function filterMoving(rows: readonly TraceRow[], f: Filters, now: number): TraceRow[] {
  return filterTraces(rows, f, now).filter((t) => t.state === 'moving' && inWindow(t.lastAt, f.window, now))
}

/** Needs you items are what waits now: the period does not apply, server and bot do. */
export function filterItems(items: readonly NeedsYouItem[], f: Pick<Filters, 'mac' | 'bot'>): NeedsYouItem[] {
  return items.filter((i) => (f.mac === ALL || i.mac === f.mac) && (f.bot === ALL || i.bot === f.bot))
}

/** Needs you count per bot, most first. */
export function itemsByBot(items: readonly NeedsYouItem[]): { bot: string; mac: string; count: number }[] {
  const by = new Map<string, { bot: string; mac: string; count: number }>()
  for (const i of items) {
    const key = `${i.mac}:${i.bot}`
    const row = by.get(key) ?? { bot: i.bot, mac: i.mac, count: 0 }
    row.count++
    by.set(key, row)
  }
  return [...by.values()].sort((a, b) => b.count - a.count || byName(a.bot, b.bot))
}

export const STATE_LABEL: Record<TraceState, string> = {
  stuck: 'Stuck',
  waiting: 'Waiting on you',
  moving: 'Moving',
  done: 'Done',
  quiet: 'Quiet'
}

/** What each state means, for the panel's legend. */
export const LEGEND: { state: TraceState; text: string }[] = [
  { state: 'waiting', text: 'A bot put an item in Needs you.' },
  {
    state: 'stuck',
    text: 'A worker waits on a permission prompt, hit its usage limit, stopped without reporting, lost mail or is blocked. It clears once later mail shows it moved on.'
  },
  { state: 'moving', text: 'Mail in the last 6 hours, and not known to be done. A reply to a handoff can mean accepted or done, so that counts as moving.' },
  { state: 'done', text: 'Every question has a reply, every worker reported success and no handoff is open, or it ended with a worker report over an hour ago.' },
  { state: 'quiet', text: 'No mail for 6 hours.' }
]

export type StatusBar = { text: string; tone: 'neutral' | 'warning' | 'danger' | 'success'; tooltip: string }

/** "Bots: 22 items need you · 3 stuck workers": what is in Needs you now, and stuck in the last 24 hours. */
export function statusBarFor(snapshot: Snapshot, now: number): StatusBar {
  const all: Filters = { mac: ALL, bot: ALL, window: '24h' }
  const waiting = snapshot.items.length
  const stuck = filterStuck(snapshot.stuck, snapshot.traces, all, now).length
  const moving = filterMoving(snapshot.traces, all, now).length
  const failed = snapshot.hosts.filter((h) => !h.ok).map((h) => h.mac)
  const parts: string[] = []
  if (waiting > 0) parts.push(`${plural(waiting, 'item')} ${waiting === 1 ? 'needs' : 'need'} you`)
  if (stuck > 0) parts.push(plural(stuck, 'stuck worker'))
  if (parts.length === 0) parts.push(moving > 0 ? `${moving} moving` : 'quiet')
  const time = new Date(snapshot.generatedAt).toISOString().slice(11, 16)
  const top = itemsByBot(snapshot.items)
    .slice(0, 4)
    .map((b) => `${b.bot} ${b.count}`)
  const tooltip =
    `Bot Trace: ${plural(waiting, 'item')} in Needs you${top.length > 0 ? ` (${top.join(', ')})` : ''}; ` +
    `last 24 hours: ${stuck} stuck, ${moving} moving. Read at ${time} UTC.` +
    (failed.length > 0 ? ` Could not read ${failed.join(', ')}.` : '')
  return {
    text: `Bots: ${parts.join(' · ')}`,
    tone: stuck > 0 ? 'danger' : waiting > 0 ? 'warning' : 'neutral',
    tooltip
  }
}

/** "Laptop+Build Box" from ["Laptop", "Build Box"]: the Orcas a row is on. */
export function shortMacs(macs: readonly string[]): string {
  return macs.join('+')
}

export { HOUR }
