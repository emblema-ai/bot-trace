// The panel's HTML, written as strings by pure functions so `orca plugin test` covers them; the
// panel script (src/panel.ts) only puts them on the page and handles clicks. Every text read from
// Orca goes through `esc`.
import { buildGraph, edgeId, esc, graphSvg, layoutGraph, HOST_COLORS, YOU, type Graph, type Selection } from './graph'
import { STUCK_LABEL, type Lane, type NeedsYouItem, type StuckItem, type TraceDetail, type TraceEvent, type TraceState, type Window } from './model'
import type { ListAnswer } from './protocol'
import {
  ACTIVE,
  ALL,
  LEGEND,
  STATE_LABEL,
  filterItems,
  filterStuck,
  filterTraces,
  inWindow,
  itemsByBot,
  shortMacs,
  type Filters,
  type Snapshot,
  type TraceRow
} from './snapshot'

export type Tab = 'graph' | 'ball'

/** What the panel remembers between openings (plugin storage). */
export type UiState = {
  tab: Tab
  mac: string
  bot: string
  window: Window
  selection: Selection
  /** The trace open as a swimlane, if any. */
  trace: string | null
  showStatus: boolean
  legend: boolean
}

export const DEFAULT_UI: UiState = {
  tab: 'graph',
  mac: ALL,
  bot: ALL,
  window: '24h',
  selection: null,
  trace: null,
  showStatus: false,
  legend: true
}

/** A stored UI state, with anything missing or malformed set back to its default. */
export function normalizeUi(value: unknown): UiState {
  const v = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
  const sel = v.selection as { kind?: unknown; id?: unknown } | null | undefined
  return {
    tab: v.tab === 'ball' ? 'ball' : 'graph',
    mac: typeof v.mac === 'string' ? v.mac : ALL,
    bot: typeof v.bot === 'string' ? v.bot : ALL,
    window: v.window === '7d' ? '7d' : '24h',
    selection:
      sel && (sel.kind === 'node' || sel.kind === 'edge') && typeof sel.id === 'string' ? { kind: sel.kind, id: sel.id } : null,
    trace: typeof v.trace === 'string' ? v.trace : null,
    showStatus: v.showStatus === true,
    legend: v.legend !== false
  }
}

/** What pressing Open item did, by item key; kept by the panel while it is open. */
export type OpenState =
  | { state: 'opening' }
  | { state: 'opened'; bot: string; number: number }
  | { state: 'failed'; error: string }

/** What the item and trace lists need to draw Open item: the items by key, and what each press did. */
export type OpenContext = { items: ReadonlyMap<string, NeedsYouItem>; states: Readonly<Record<string, OpenState>> }
const NO_OPENS: OpenContext = { items: new Map(), states: {} }

/** Set by `renderApp` for the lists it draws; tests may pass a context to each list instead. */
let current: OpenContext = NO_OPENS

export function openContext(snap: Snapshot | null, states: Readonly<Record<string, OpenState>> = {}): OpenContext {
  if (!snap) return { ...NO_OPENS, states }
  return { items: new Map(snap.items.map((i) => [i.key, i])), states }
}

export type ViewInput = {
  answer: ListAnswer | null
  busy: boolean
  requestError: string | null
  /** The open trace: undefined while it loads, null when it is gone. */
  detail: TraceDetail | null | undefined
  ui: UiState
  now: number
  /** The panel's width in pixels, for the graph layout. */
  width: number
  /** How many more events to show above the newest page of the open trace. */
  earlier?: number
  /** What Open item did for each item pressed. */
  opens?: Readonly<Record<string, OpenState>>
}

export const PERIOD_LABEL: Record<Window, string> = { '24h': 'the last 24 hours', '7d': 'the last 7 days' }
const TYPE_LABEL: Record<string, string> = {
  handoff: 'Handoff',
  question: 'Question',
  worker_done: 'Done report',
  merge_ready: 'Merge ready',
  escalation: 'Escalation',
  status: 'Status note'
}
export const PAGE = 80
const MAX_LANES = 5
const MAX_ROWS = 60

// ---------------------------------------------------------------------------------------------
// Small helpers

/** "14:02" on the reference's day, "12-11 14:02" on any other; UTC, as Orca's mail is. */
export function hhmm(at: number, reference: number): string {
  const d = new Date(at).toISOString()
  return d.slice(0, 10) === new Date(reference).toISOString().slice(0, 10) ? d.slice(11, 16) : `${d.slice(5, 10)} ${d.slice(11, 16)}`
}

/** "35m", "4h 10m", "2d 4h". */
export function span(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000))
  if (m < 1) return 'under a minute'
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`
  const d = Math.floor(h / 24)
  return h % 24 ? `${d}d ${h % 24}h` : `${d}d`
}

function filtersOf(ui: UiState): Filters {
  return { mac: ui.mac, bot: ui.bot, window: ui.window }
}

function attr(name: string, value: string): string {
  return ` ${name}="${esc(value)}"`
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

// ---------------------------------------------------------------------------------------------
// Header: tabs, filters, counts, legend

function options(values: readonly string[], current: string, all: string, label = (v: string) => v): string {
  return [ALL, ...values]
    .map((v) => `<option${attr('value', v)}${v === current ? ' selected' : ''}>${esc(v === ALL ? all : label(v))}</option>`)
    .join('')
}

export function renderLegend(open: boolean): string {
  const rows = LEGEND.map(
    (l) => `<div class="legend-row"><span class="state s-${l.state}">${esc(STATE_LABEL[l.state])}</span><span>${esc(l.text)}</span></div>`
  ).join('')
  return `<details class="legend" data-legend${open ? ' open' : ''}><summary>How Stuck, Waiting on you and Moving are decided</summary>${rows}</details>`
}

function renderHeader(v: ViewInput, snap: Snapshot | null): string {
  const { ui, now } = v
  const f = filtersOf(ui)
  const out: string[] = []
  const read = snap ? `read ${span(now - snap.generatedAt)} ago` : ''
  out.push(
    `<div class="title-row"><h1>Bot Trace</h1><span class="muted">${esc(v.busy ? 'reading…' : read)}</span>` +
      `<button class="btn" data-action="refresh"${v.busy ? ' disabled' : ''} title="Read every Orca now, items included">Refresh</button></div>`
  )
  out.push(
    '<nav class="tabs" role="tablist">' +
      (['graph', 'ball'] as const)
        .map((t) => `<button role="tab" class="tab" data-tab="${t}" aria-selected="${ui.tab === t && !ui.trace}">${t === 'graph' ? 'Graph' : 'Who has the ball'}</button>`)
        .join('') +
      '</nav>'
  )
  if (snap && !ui.trace) {
    out.push(
      '<div class="filters">' +
        (snap.macs.length > 1 ? `<label>Server <select data-filter="mac">${options(snap.macs, ui.mac, 'Every server')}</select></label>` : '') +
        `<label>Bot <select data-filter="bot">${options(snap.bots, ui.bot, 'Every bot')}</select></label>` +
        `<label>Period <select data-filter="window"><option value="24h"${ui.window === '24h' ? ' selected' : ''}>24 hours</option><option value="7d"${ui.window === '7d' ? ' selected' : ''}>7 days</option></select></label>` +
        '</div>'
    )
    for (const h of snap.hosts.filter((h) => !h.ok))
      out.push(`<div class="callout warn"><b>${esc(h.mac)}</b> was not fully read: ${esc(h.errors.slice(0, 2).join(' · '))}</div>`)
    const waiting = filterItems(snap.items, f).length
    const stuck = filterStuck(snap.stuck, snap.traces, f, now).length
    const moving = filterTraces(snap.traces, f, now).filter((t) => t.state === 'moving' && inWindow(t.lastAt, f.window, now)).length
    out.push(
      '<div class="chips">' +
        `<span class="chip s-waiting">${waiting} waiting on you</span>` +
        `<span class="chip s-stuck">${stuck} stuck</span>` +
        `<span class="chip s-moving">${moving} moving</span>` +
        '</div>'
    )
  }
  if (v.requestError) out.push(`<div class="callout danger">${esc(v.requestError)}</div>`)
  if (v.answer?.error) out.push(`<div class="callout danger">${esc(v.answer.error)}</div>`)
  return `<header class="top">${out.join('')}</header>`
}

// ---------------------------------------------------------------------------------------------
// Stuck, Waiting on you, traces

export function renderStuckList(rows: readonly StuckItem[], now: number): string {
  if (rows.length === 0) return '<p class="muted">No worker is stuck.</p>'
  return (
    '<ul class="list stuck-list">' +
    rows
      .map((s) => {
        const who = [s.laneLabel, s.bot ?? 'bot unknown', shortMacs([s.mac])].join(' · ')
        const when = `since ${hhmm(s.since, now)} UTC (${span(now - s.since)})${s.until ? ` · the limit lifts ${hhmm(s.until, now)} UTC` : ''}${s.live ? ' · Orca shows the prompt now' : ''}`
        const open = s.traceId ? `${attr('data-trace', s.traceId)} tabindex="0" role="button"` : ''
        return (
          `<li class="stuck-item${s.traceId ? ' link' : ''}"${open}${attr('title', STUCK_LABEL[s.kind])}>` +
          `<div class="stuck-who">${esc(who)}</div>` +
          `<div class="stuck-reason">${esc(s.reason)}</div>` +
          `<div class="meta">${esc(when)}</div>` +
          (s.task ? `<div class="meta">Task: ${esc(s.task)}</div>` : '') +
          '</li>'
        )
      })
      .join('') +
    '</ul>'
  )
}

/**
 * Open item: Orca opens the item in its bot's Home tab in the right sidebar (status, chat link,
 * activity), on whichever Orca the bot lives. Every item whose bot id Bot Trace knows has it.
 */
export function itemControl(i: NeedsYouItem, opens: OpenContext = current, label = 'Open item'): string {
  if (!i.botId) return ''
  const s = opens.states[i.key]
  const opening = s?.state === 'opening'
  const title = `Open ${i.bot}'s item ${i.number} in Orca`
  const button =
    `<button class="btn small" data-action="open-item"${attr('data-key', i.key)}${attr('title', title)}${opening ? ' disabled' : ''}>` +
    `${esc(opening ? 'Opening…' : label)}</button>`
  const after =
    s?.state === 'failed'
      ? `<span class="chat-error">${esc(`Could not open the item: ${s.error}`)}</span>`
      : s?.state === 'opened'
        ? `<span class="meta">${esc(`Opened item ${s.number} of ${s.bot}.`)}</span>`
        : ''
  return `<div class="chat-row">${button}${after}</div>`
}

export function renderItemList(items: readonly NeedsYouItem[], now: number, showBot = true, opens: OpenContext = current): string {
  if (items.length === 0) return '<p class="muted">Nothing waits on you.</p>'
  return (
    '<ul class="list item-list">' +
    [...items]
      .sort((a, b) => a.since - b.since)
      .map((i) => {
        const open = i.traceIds[0] ? `${attr('data-trace', i.traceIds[0])} tabindex="0" role="button"` : ''
        const meta = [
          showBot ? i.bot : '',
          shortMacs([i.mac]),
          `waiting ${span(now - i.since)}`,
          i.chat?.title ? `chat "${i.chat.title}"` : '',
          i.snoozedUntil && i.snoozedUntil > now ? `snoozed until ${hhmm(i.snoozedUntil, now)} UTC` : ''
        ]
          .filter(Boolean)
          .join(' · ')
        return (
          `<li class="item${open ? ' link' : ''}"${open}>` +
          `<div><span class="item-num">#${i.number}</span> <span class="item-title">${esc(i.title)}</span></div>` +
          `<div class="meta">${esc(meta)}</div>` +
          (i.question ? `<div class="question">${esc(i.question)}</div>` : i.ask ? `<div class="ask">${esc(i.ask)}</div>` : '') +
          itemControl(i, opens) +
          '</li>'
        )
      })
      .join('') +
    '</ul>'
  )
}

/** "Docs Bot 3 · Release Desk 2": the Needs you count of each bot; a click picks the bot. */
export function renderBotCounts(items: readonly NeedsYouItem[]): string {
  const rows = itemsByBot(items)
  if (rows.length === 0) return ''
  return (
    '<div class="bot-counts">' +
    rows.map((r) => `<button class="count-chip"${attr('data-bot', r.bot)} title="${esc(`${r.bot} on ${r.mac}`)}">${esc(r.bot)} <b>${r.count}</b></button>`).join('') +
    '</div>'
  )
}

/** Open item for each item in Needs you a trace names. */
function traceOpens(t: TraceRow, opens: OpenContext): string {
  return t.items
    .map((key) => opens.items.get(key))
    .filter((i): i is NeedsYouItem => !!i)
    .map((i) => itemControl(i, opens, `Open item #${i.number}`))
    .join('')
}

export function renderTraceRows(rows: readonly TraceRow[], now: number, opens: OpenContext = current): string {
  if (rows.length === 0) return '<p class="muted">No trace here.</p>'
  return (
    '<ul class="list trace-list">' +
    rows
      .slice(0, MAX_ROWS)
      .map(
        (t) =>
          `<li class="trace-row link"${attr('data-trace', t.id)} tabindex="0" role="button">` +
          `<div><span class="state s-${t.state}">${esc(STATE_LABEL[t.state])}</span> <span class="trace-label">${esc(t.label)}</span></div>` +
          `<div class="meta">${esc(`${t.holderLabel} has it since ${hhmm(t.heldSince, now)} UTC · ${shortMacs(t.macs)} · ${plural(t.count, 'message')}${t.items.length > 0 ? ` · item ${t.items.map((k) => k.split(':').pop()).join(', ')}` : ''}`)}</div>` +
          traceOpens(t, opens) +
          '</li>'
      )
      .join('') +
    (rows.length > MAX_ROWS ? `<li class="muted">and ${rows.length - MAX_ROWS} more; pick a bot to narrow it.</li>` : '') +
    '</ul>'
  )
}

function section(title: string, body: string, cls = ''): string {
  return `<section class="block ${cls}"><h2>${esc(title)}</h2>${body}</section>`
}

function waitingSection(snap: Snapshot, f: Filters, now: number): string {
  const items = filterItems(snap.items, f)
  return section(`Waiting on you (${items.length})`, renderBotCounts(items) + renderItemList(items, now), 'waiting')
}

function stuckSection(snap: Snapshot, f: Filters, now: number): string {
  const rows = filterStuck(snap.stuck, snap.traces, f, now)
  return section(`Stuck (${rows.length})`, renderStuckList(rows, now), rows.length > 0 ? 'stuck' : '')
}

// ---------------------------------------------------------------------------------------------
// The graph tab

function graphKey(snap: Snapshot, period: string): string {
  const macs = snap.macs
    .slice(0, HOST_COLORS)
    .map((m, i) => `<span class="key-dot mac-${i}"></span>${esc(shortMacs([m]))}`)
    .join(' ')
  return (
    '<p class="key">' +
    `Arrows: handoffs and questions between bots in ${esc(period)}, thicker for more. Dashed: items a bot put in Needs you. ` +
    '<span class="key-badge">3</span> Needs you count · <span class="key-ring"></span> stuck worker · <span class="key-live"></span> live worker · ' +
    `${macs}</p>`
  )
}

function linkRows(graph: Graph, a: string, b: string, now: number): string {
  const rows = graph.links.filter((l) => (l.from === a && l.to === b) || (l.from === b && l.to === a)).reverse()
  if (rows.length === 0) return '<p class="muted">No handoff or question between them in this period.</p>'
  return (
    '<ul class="list msg-list">' +
    rows
      .slice(0, MAX_ROWS)
      .map(
        (l) =>
          `<li class="msg link"${attr('data-trace', l.traceId)} tabindex="0" role="button">` +
          `<div class="meta">${esc(`${hhmm(l.at, now)} UTC · ${TYPE_LABEL[l.type] ?? l.type} · ${l.from} → ${l.to}`)}</div>` +
          `<div>${esc(l.subject || '(no subject)')}</div></li>`
      )
      .join('') +
    '</ul>'
  )
}

function selectionPanel(graph: Graph, snap: Snapshot, ui: UiState, now: number): string {
  const sel = ui.selection
  if (!sel) return ''
  const f = filtersOf(ui)
  const close = '<button class="btn ghost" data-action="clear-selection" title="Close">Close</button>'
  if (sel.kind === 'edge') {
    const e = graph.edges.find((x) => x.id === sel.id)
    if (!e) return ''
    if (e.kind === 'needs-you') {
      const items = graph.items.filter((i) => i.bot === e.from)
      return `<section class="block pick"><div class="pick-head"><h2>${esc(`${e.from} → You`)}</h2>${close}</div>${renderItemList(items, now, false)}</section>`
    }
    return (
      `<section class="block pick"><div class="pick-head"><h2>${esc(`${e.from} ⇄ ${e.to}`)}</h2>${close}</div>` +
      `<p class="meta">${esc(`Handoffs and questions between them in ${PERIOD_LABEL[ui.window]}, newest first.`)}</p>` +
      `${linkRows(graph, e.from, e.to, now)}</section>`
    )
  }
  const node = graph.nodes.find((n) => n.id === sel.id)
  if (!node) return ''
  if (node.kind === 'you') {
    return `<section class="block pick"><div class="pick-head"><h2>You</h2>${close}</div>${renderBotCounts(graph.items)}${renderItemList(graph.items, now)}</section>`
  }
  const bot = node.id
  const items = graph.items.filter((i) => i.bot === bot)
  const stuck = graph.stuck.filter((s) => s.bot === bot)
  const traces = filterTraces(snap.traces, { ...f, bot }, now)
  const live = node.live.length > 0 ? `<ul class="list plain">${node.live.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : '<p class="muted">No live worker.</p>'
  return (
    `<section class="block pick"><div class="pick-head"><h2>${esc(bot)}</h2><span class="muted">${esc(node.mac ?? '')}</span>${close}</div>` +
    `<h3>Waiting on you (${items.length})</h3>${renderItemList(items, now, false)}` +
    `<h3>Stuck workers (${stuck.length})</h3>${renderStuckList(stuck, now)}` +
    `<h3>Live workers (${node.live.length})</h3>${live}` +
    `<h3>${esc(`Traces in ${PERIOD_LABEL[ui.window]} (${traces.length})`)}</h3>${renderTraceRows(traces, now)}` +
    '</section>'
  )
}

export function renderGraphTab(snap: Snapshot, ui: UiState, now: number, width: number): string {
  const f = filtersOf(ui)
  const graph = buildGraph(snap, f, now)
  const layout = layoutGraph(graph, width, snap.macs)
  const selection = ui.selection && validSelection(graph, ui.selection) ? ui.selection : null
  const svg = graphSvg(graph, layout, { selection, macs: snap.macs, period: PERIOD_LABEL[ui.window] })
  const pick = selectionPanel(graph, snap, { ...ui, selection }, now)
  const hint = '<p class="muted hint">Click a bot to see its items, stuck workers and traces; click an arrow to see the messages between two bots.</p>'
  return (
    `<div class="graph-wrap">${svg}</div>` +
    graphKey(snap, PERIOD_LABEL[ui.window]) +
    renderLegend(ui.legend) +
    (pick || hint + stuckSection(snap, f, now) + waitingSection(snap, f, now))
  )
}

export function validSelection(graph: Graph, sel: NonNullable<Selection>): boolean {
  return sel.kind === 'node' ? graph.nodes.some((n) => n.id === sel.id) : graph.edges.some((e) => e.id === sel.id)
}

// ---------------------------------------------------------------------------------------------
// Who has the ball

export function renderBallTab(snap: Snapshot, ui: UiState, now: number): string {
  const f = filtersOf(ui)
  const rows = filterTraces(snap.traces, f, now)
  const active = rows.filter((t) => ACTIVE.includes(t.state))
  const finished = rows.filter((t) => !ACTIVE.includes(t.state))
  const counts = snap.counts[f.window][f.mac === ALL ? ALL : f.mac] ?? {}
  const countRows = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([type, n]) => `<div class="kv"><span>${esc(TYPE_LABEL[type] ?? type)}</span><b>${n}</b></div>`)
    .join('')
  return (
    renderLegend(ui.legend) +
    stuckSection(snap, f, now) +
    waitingSection(snap, f, now) +
    section(`Who has the ball (${active.length})`, renderTraceRows(active, now)) +
    `<details class="block"><summary>Done or quiet (${finished.length})</summary>${renderTraceRows(finished, now)}</details>` +
    `<details class="block"><summary>${esc(`Mail in ${PERIOD_LABEL[ui.window]}${f.mac === ALL ? '' : ` on ${f.mac}`}`)}</summary>${countRows || '<p class="muted">No mail.</p>'}</details>`
  )
}

// ---------------------------------------------------------------------------------------------
// One trace as a swimlane

/** The lanes to draw: the holder and the busiest lanes, in order of first appearance. */
export function pickLanes(d: TraceDetail, events: readonly TraceEvent[]): { lanes: Lane[]; others: boolean } {
  const weight = new Map<string, number>()
  for (const e of events) for (const id of [e.from, e.to]) weight.set(id, (weight.get(id) ?? 0) + 1)
  const ranked = [...weight.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id)
  const keep = new Set<string>()
  if (d.holder && weight.has(d.holder)) keep.add(d.holder)
  for (const id of ranked) if (keep.size < MAX_LANES) keep.add(id)
  const order: string[] = []
  for (const e of events) for (const id of [e.from, e.to]) if (keep.has(id) && !order.includes(id)) order.push(id)
  const lanes = order.map((id) => d.lanes.find((l) => l.id === id)).filter((l): l is Lane => !!l)
  return { lanes, others: weight.size > keep.size }
}

const OTHERS = '__others'

function eventRow(e: TraceEvent, columns: string[], reference: number): string {
  const col = (id: string) => {
    const i = columns.indexOf(id)
    return i >= 0 ? i : columns.indexOf(OTHERS)
  }
  const n = columns.length
  const x = (i: number) => `${(((i + 0.5) / n) * 100).toFixed(2)}%`
  const from = col(e.from)
  const to = col(e.to)
  const type = TYPE_LABEL[e.type] ? e.type : 'status'
  const draw =
    from === to
      ? `<circle cx="${x(from)}" cy="8" r="4"/><text x="${x(from)}" dx="7" y="12">↺</text>`
      : `<line x1="${x(from)}" x2="${x(to)}" y1="8" y2="8" marker-end="url(#sl-arrow-${type})"/><circle cx="${x(from)}" cy="8" r="4"/>`
  const text = `${TYPE_LABEL[e.type] ?? e.type}${e.note ? ` (${e.note})` : ''}: ${e.subject || '(no subject)'}`
  return (
    `<div class="ev t-${type}"><span class="ev-time">${hhmm(e.at, reference)}</span><svg class="ev-svg" height="16">${draw}</svg></div>` +
    `<div class="ev-subject t-${type}">${esc(text)}</div>`
  )
}

export function renderSwimlane(d: TraceDetail, showStatus: boolean, earlier = 0): string {
  const all = showStatus ? d.events : d.events.filter((e) => e.type !== 'status')
  const shown = Math.min(all.length, PAGE + earlier)
  const events = all.slice(all.length - shown)
  const { lanes, others } = pickLanes(d, events)
  const columns = [...lanes.map((l) => l.id), ...(others ? [OTHERS] : [])]
  const markers = Object.keys(TYPE_LABEL)
    .map((t) => `<marker id="sl-arrow-${t}" class="t-${t}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0,0 L10,5 L0,10 z"/></marker>`)
    .join('')
  const head = columns
    .map((id) => {
      const lane = lanes.find((l) => l.id === id)
      const label = lane ? `${lane.label}${lane.mac && d.macs.length > 1 ? ` (${shortMacs([lane.mac])})` : ''}` : 'Others'
      return `<div class="lane-head${id === d.holder ? ' holder' : ''}" title="${esc(label)}">${id === d.holder ? '● ' : ''}${esc(label)}</div>`
    })
    .join('')
  const types = ['handoff', 'question', 'worker_done', 'escalation', 'status'].map((t) => `<span class="type-key t-${t}">${esc(TYPE_LABEL[t])}</span>`).join('')
  return (
    `<div class="swim-tools"><div class="types">${types}</div>` +
    `<label class="switch"><input type="checkbox" data-action="toggle-status"${showStatus ? ' checked' : ''}> Show status notes</label></div>` +
    (all.length > shown ? `<button class="btn ghost" data-action="earlier">${esc(`Show ${Math.min(PAGE, all.length - shown)} earlier of ${all.length}`)}</button>` : '') +
    (events.length === 0
      ? '<p class="muted">Only status notes in this trace: turn them on to see them.</p>'
      : `<div class="swimlane" style="--lanes:${columns.length}"><svg width="0" height="0" class="defs"><defs>${markers}</defs></svg>` +
        `<div class="ev head"><span class="ev-time">UTC</span><div class="lane-heads">${head}</div></div>` +
        events.map((e) => eventRow(e, columns, d.lastAt)).join('') +
        '</div>')
  )
}

export function renderTrace(d: TraceDetail | null | undefined, snap: Snapshot | null, ui: UiState, now: number, earlier = 0): string {
  const back = '<button class="btn ghost" data-action="back">← Back</button>'
  if (d === undefined) return `${back}<p class="muted">Loading the trace…</p>`
  if (d === null) return `${back}<p class="muted">This trace is gone: Orca no longer keeps its mail.</p>`
  const stuck = (snap?.stuck ?? []).filter((s) => s.traceId === d.id)
  const items = (snap?.items ?? []).filter((i) => d.items.includes(i.key))
  const kv = [
    ['Has the ball', d.holderLabel],
    ['Since', `${hhmm(d.heldSince, now)} UTC`],
    ['Bots', d.bots.join(', ') || '—'],
    ['Runs', d.runs.map((r) => r.objective).join(' · ') || '—'],
    ...(d.refs.length > 0 ? [['Names', d.refs.join(', ')]] : [])
  ]
    .map(([k, v]) => `<div class="kv"><span>${esc(k)}</span><b>${esc(v)}</b></div>`)
    .join('')
  return (
    back +
    `<h2 class="trace-title">${esc(d.label)}</h2>` +
    `<div class="chips"><span class="chip s-${d.state}">${esc(STATE_LABEL[d.state as TraceState])}</span><span class="chip">${esc(shortMacs(d.macs))}</span>` +
    `<span class="muted">${esc(`${plural(d.count, 'message')} · last ${span(now - d.lastAt)} ago`)}</span></div>` +
    `<div class="kvs">${kv}</div>` +
    (stuck.length > 0 ? section('Stuck', renderStuckList(stuck, now), 'stuck') : '') +
    (items.length > 0 ? section('Waiting on you', renderItemList(items, now), 'waiting') : '') +
    renderSwimlane(d, ui.showStatus, earlier)
  )
}

// ---------------------------------------------------------------------------------------------
// The whole panel

export function renderApp(input: ViewInput): string {
  const snap = input.answer?.snapshot ?? null
  // A server the list no longer has (turned off in the settings, or unpaired) filters nothing.
  const gone = snap !== null && input.ui.mac !== ALL && !snap.macs.includes(input.ui.mac)
  const v: ViewInput = gone ? { ...input, ui: { ...input.ui, mac: ALL } } : input
  current = openContext(snap, v.opens)
  try {
    const head = renderHeader(v, snap)
    let body: string
    if (v.ui.trace) body = renderTrace(v.detail, snap, v.ui, v.now, v.earlier ?? 0)
    else if (!snap) body = v.answer || v.requestError ? '<p class="muted">Nothing to show yet.</p>' : '<p class="muted">Reading the bots\' mail…</p>'
    else body = v.ui.tab === 'graph' ? renderGraphTab(snap, v.ui, v.now, v.width) : renderBallTab(snap, v.ui, v.now)
    return `<div class="bt">${head}<main>${body}</main></div>`
  } finally {
    current = NO_OPENS
  }
}

/** Keeps the selection only while the graph still has it, so a stale one never sticks. */
export function selectionAfterFilter(snap: Snapshot, ui: UiState, now: number): Selection {
  if (!ui.selection) return null
  return validSelection(buildGraph(snap, filtersOf(ui), now), ui.selection) ? ui.selection : null
}

export { YOU, edgeId }

export const PANEL_CSS = `
:root { color-scheme: light dark; }
body { margin: 0; font: 13px/1.45 var(--orca-font-sans, system-ui, sans-serif); color: var(--orca-foreground); background: var(--orca-background); }
.bt { padding: 10px 12px 28px; }
h1 { font-size: 15px; margin: 0; }
h2 { font-size: 13px; margin: 0 0 6px; }
h3 { font-size: 12px; margin: 12px 0 4px; color: var(--orca-muted-foreground); font-weight: 600; }
.muted, .meta { color: var(--orca-muted-foreground); }
.meta { font-size: 12px; }
.title-row { display: flex; align-items: center; gap: 8px; }
.title-row .muted { flex: 1; font-size: 12px; }
.btn { font: inherit; font-size: 12px; padding: 3px 10px; border-radius: var(--orca-radius, 6px); border: 1px solid var(--orca-border); background: var(--orca-secondary); color: var(--orca-secondary-foreground); cursor: pointer; }
.btn:disabled { opacity: .6; cursor: default; }
.btn.ghost { background: transparent; border-color: transparent; color: var(--orca-muted-foreground); padding-left: 0; }
.tabs { display: flex; gap: 2px; margin: 10px 0 8px; border-bottom: 1px solid var(--orca-border); }
.tab { font: inherit; font-weight: 600; padding: 6px 10px; border: 0; border-bottom: 2px solid transparent; background: none; color: var(--orca-muted-foreground); cursor: pointer; }
.tab[aria-selected="true"] { color: var(--orca-foreground); border-bottom-color: var(--orca-primary); }
.filters { display: flex; flex-wrap: wrap; gap: 6px 12px; font-size: 12px; color: var(--orca-muted-foreground); }
.filters select { font: inherit; color: var(--orca-foreground); background: var(--orca-background); border: 1px solid var(--orca-input); border-radius: var(--orca-radius, 6px); padding: 2px 4px; max-width: 170px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 8px 0; }
.chip, .state { display: inline-block; font-size: 11px; font-weight: 600; padding: 1px 7px; border-radius: 999px; background: var(--orca-muted); color: var(--orca-foreground); white-space: nowrap; }
.s-stuck { background: color-mix(in srgb, #ef4444 22%, transparent); color: #ef4444; }
.s-waiting { background: color-mix(in srgb, #f59e0b 24%, transparent); color: #d97706; }
.s-moving { background: color-mix(in srgb, #3b82f6 20%, transparent); color: #3b82f6; }
.s-done { background: color-mix(in srgb, #22c55e 20%, transparent); color: #16a34a; }
.s-quiet { background: var(--orca-muted); color: var(--orca-muted-foreground); }
.legend { font-size: 12px; border: 1px solid var(--orca-border); border-radius: var(--orca-radius, 6px); padding: 4px 8px; margin: 8px 0; }
.legend summary { cursor: pointer; color: var(--orca-muted-foreground); }
.legend-row { display: grid; grid-template-columns: 104px 1fr; gap: 6px; margin: 6px 0; align-items: start; }
.legend-row .state { justify-self: start; }
.callout { font-size: 12px; border-radius: var(--orca-radius, 6px); padding: 6px 8px; margin: 6px 0; }
.callout.warn { background: color-mix(in srgb, #f59e0b 14%, transparent); }
.callout.danger { background: color-mix(in srgb, #ef4444 14%, transparent); }
.block { margin: 14px 0; }
details.block > summary { cursor: pointer; font-weight: 600; }
.block.stuck > h2 { color: #ef4444; }
.block.waiting > h2 { color: #d97706; }
.list { list-style: none; margin: 0; padding: 0; }
.list > li { padding: 6px 0; border-bottom: 1px solid var(--orca-border); }
.list.plain > li { padding: 2px 0; border: 0; }
.link { cursor: pointer; }
.link:hover, .link:focus-visible { background: var(--orca-accent); outline: none; }
.stuck-who { font-weight: 600; font-size: 12px; }
.stuck-reason { margin: 1px 0 2px; color: color-mix(in srgb, #ef4444 75%, var(--orca-foreground)); }
.item-num { font-weight: 700; color: #d97706; }
.item-title, .trace-label { font-weight: 600; }
.ask { font-size: 12px; margin-top: 2px; }
.question { font-size: 12px; margin-top: 4px; padding: 2px 0 2px 8px; border-left: 2px solid var(--orca-border); white-space: pre-wrap; overflow-wrap: anywhere; max-height: 14em; overflow-y: auto; }
.chat-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin-top: 4px; }
.btn.small { font-size: 11px; padding: 1px 8px; }
.chat-error { font-size: 12px; color: #ef4444; }
.bot-counts { display: flex; flex-wrap: wrap; gap: 4px; margin: 2px 0 6px; }
.count-chip { font: inherit; font-size: 11px; border: 1px solid var(--orca-border); border-radius: 999px; padding: 1px 8px; background: transparent; color: var(--orca-foreground); cursor: pointer; }
.count-chip b { color: #d97706; }
.kvs { margin: 8px 0; }
.kv { display: grid; grid-template-columns: 96px 1fr; gap: 6px; font-size: 12px; padding: 2px 0; }
.kv > span { color: var(--orca-muted-foreground); }
.kv > b { font-weight: 500; }
.trace-title { font-size: 14px; margin: 6px 0; }
.pick-head { display: flex; align-items: center; gap: 8px; }
.pick-head h2 { margin: 0; flex: 0 1 auto; }
.pick-head .muted { flex: 1; font-size: 12px; }
.pick { border-top: 2px solid var(--orca-primary); padding-top: 8px; }
.hint { font-size: 12px; }
.graph-wrap { overflow-x: auto; margin: 0 -12px; }
.key { font-size: 11px; color: var(--orca-muted-foreground); margin: 4px 0 0; }
.key-badge { display: inline-block; min-width: 14px; height: 14px; line-height: 14px; border-radius: 7px; background: #f59e0b; color: #1f1300; font-weight: 700; text-align: center; font-size: 10px; }
.key-ring { display: inline-block; width: 9px; height: 9px; border-radius: 50%; border: 2px solid #ef4444; vertical-align: -1px; }
.key-live { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: #22c55e; vertical-align: 1px; }
.key-dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin: 0 2px 0 6px; vertical-align: -1px; }
.key-dot.mac-0, .bt-graph .mac-0 .node-dot { background: #14b8a6; fill: #14b8a6; }
.key-dot.mac-1, .bt-graph .mac-1 .node-dot { background: #3b82f6; fill: #3b82f6; }
.key-dot.mac-2, .bt-graph .mac-2 .node-dot { background: #a855f7; fill: #a855f7; }
.key-dot.mac-3, .bt-graph .mac-3 .node-dot { background: #f97316; fill: #f97316; }
.bt-graph .mac-4 .node-dot { fill: #94a3b8; }
.bt-graph { display: block; margin: 0 auto; font-family: var(--orca-font-sans, system-ui, sans-serif); }
.bt-graph .node { cursor: pointer; }
.bt-graph .node-dot { stroke: var(--orca-background); stroke-width: 2; }
.bt-graph .you .node-dot { fill: var(--orca-foreground); }
.bt-graph .you-label { fill: var(--orca-background); font-size: 12px; font-weight: 700; text-anchor: middle; pointer-events: none; }
.bt-graph .node-label { fill: var(--orca-foreground); font-size: 12px; }
.bt-graph .node.selected .node-dot { stroke: #6366f1; stroke-width: 3; }
.bt-graph .node.selected .node-label { font-weight: 700; }
.bt-graph .node:focus-visible { outline: none; }
.bt-graph .node:focus-visible .node-dot { stroke: var(--orca-ring); stroke-width: 3; }
.bt-graph .stuck-ring { fill: none; stroke: #ef4444; stroke-width: 3; }
.bt-graph .badge { fill: #f59e0b; stroke: var(--orca-background); stroke-width: 1.5; }
.bt-graph .badge-count { fill: #1f1300; font-size: 10px; font-weight: 700; text-anchor: middle; pointer-events: none; }
.bt-graph .live-dot { fill: #22c55e; }
.bt-graph .live-more { fill: #22c55e; font-size: 9px; }
.bt-graph .outside { opacity: .55; }
.bt-graph .idle { opacity: .45; }
.bt-graph .dim { opacity: .15; }
.bt-graph .edge { cursor: pointer; }
.bt-graph .edge-line { fill: none; stroke: color-mix(in srgb, var(--orca-foreground) 38%, transparent); }
.bt-graph .edge-needs-you .edge-line { stroke: #f59e0b; stroke-dasharray: 5 4; }
.bt-graph .edge-hot .edge-line { stroke: #6366f1; }
.bt-graph .edge:focus-visible .edge-line, .bt-graph .edge:hover .edge-line { stroke: #6366f1; }
.bt-graph .edge-hit { fill: none; stroke: transparent; pointer-events: stroke; }
.bt-graph .edge-count { font-size: 10px; fill: var(--orca-muted-foreground); text-anchor: middle; paint-order: stroke; stroke: var(--orca-background); stroke-width: 3px; pointer-events: none; }
.bt-graph .edge:focus-visible { outline: none; }
.bt-graph .arrow-mail path { fill: color-mix(in srgb, var(--orca-foreground) 55%, transparent); }
.bt-graph .arrow-you path { fill: #f59e0b; }
.bt-graph .arrow-hot path { fill: #6366f1; }
.swim-tools { display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: center; justify-content: space-between; margin: 10px 0 4px; }
.types { display: flex; flex-wrap: wrap; gap: 4px; }
.type-key { font-size: 11px; padding: 0 6px; border-radius: 999px; border: 1px solid currentColor; }
.switch { font-size: 12px; color: var(--orca-muted-foreground); }
.swimlane { border: 1px solid var(--orca-border); border-radius: var(--orca-radius, 6px); padding: 6px; overflow-x: auto; }
.swimlane .defs { position: absolute; }
.ev { display: grid; grid-template-columns: 46px 1fr; align-items: center; min-width: calc(46px + var(--lanes) * 70px); }
.ev-time { font-size: 11px; color: var(--orca-muted-foreground); }
.ev-svg { width: 100%; overflow: visible; }
.ev-svg line { stroke: currentColor; stroke-width: 2.5; }
.ev-svg circle { fill: currentColor; }
.ev-svg text { fill: currentColor; font-size: 11px; }
.ev-subject { font-size: 12px; padding: 0 0 4px 46px; overflow-wrap: anywhere; }
.ev.head { margin-bottom: 4px; }
.lane-heads { display: grid; grid-template-columns: repeat(var(--lanes), 1fr); }
.lane-head { font-size: 11px; font-weight: 600; text-align: center; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0 2px; }
.lane-head.holder { color: #6366f1; }
.t-handoff { color: #3b82f6; }
.t-question { color: #d97706; }
.t-worker_done, .t-merge_ready { color: #16a34a; }
.t-escalation { color: #ef4444; }
.t-status { color: var(--orca-muted-foreground); }
.ev-subject.t-handoff, .ev-subject.t-question, .ev-subject.t-worker_done, .ev-subject.t-merge_ready { color: var(--orca-foreground); }
marker.t-handoff path { fill: #3b82f6; } marker.t-question path { fill: #d97706; } marker.t-worker_done path, marker.t-merge_ready path { fill: #16a34a; }
marker.t-escalation path { fill: #ef4444; } marker.t-status path { fill: #94a3b8; }
`
