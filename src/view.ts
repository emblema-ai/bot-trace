// The panel's HTML, written as strings by pure functions so `orca plugin test` covers them; the
// panel script (src/panel.ts) only puts them on the page and handles clicks. Every text read from
// Orca goes through `esc`.
import { colorsOf, HOST_COLORS } from './device-colors'
import { buildGraph, devicesOf, edgeId, findEdge, graphMarks, liveCount, liveWords, standsOut, wayCounts, YOU, type Device, type Graph, type GraphNode, type Marks, type Selection } from './graph'
import { ANALYZE_CSS, DATA_FOLD, NO_ANALYSIS, analyzeButton, analyzePreview, type AnalyzeState } from './analyze-view'
import type { AnalysisData } from './analyze'
import { DEVICES_CSS, renderDevicesTab } from './devices-view'
import { LIVE_CSS, deviceRows, liveRows, looseItems, notCounted, renderLiveList } from './live-view'
import { DEFAULT_LAYOUT, LAYOUTS, LAYOUT_CSS, drawLayout, isLayout, type LayoutName } from './layouts'
import { STUCK_LABEL, WINDOWS, clip, type Lane, type NeedsYouItem, type StuckItem, type TraceDetail, type TraceEvent, type TraceState, type Window } from './model'
import type { MetricsData } from './metrics'
import { METRICS_CSS, NO_METRICS, PERIOD, metricsFilters, metricsWarnings, pickedOnly, renderMetricsTab, type MetricsState } from './metrics-view'
import { attr, chatButton, esc, foldButton, hhmm, icon, openButton, plural, span, type OpenState, type OpenableBot } from './parts'
import { VERSION, knownVersion } from './news'
import { NEWS_CSS, newsLine, renderNewsTab } from './news-view'
import type { ListAnswer } from './protocol'
import { QUIET_CSS, renderQuiet, withoutQuiet } from './quiet-view'
import { countedSince, hours, notRead, partsOf, stuckDot, timeByBot, timeDot, timeNote, type BotTime } from './time'
import { newRing, normalizeRing, type Ring } from './ring'
import { HOURS_LABEL, NO_TIMELINE, TIMELINE_CSS, isTimelineHours, renderTimelineTab, type TimelineHours, type TimelineState } from './timeline-view'
import { TIMELINE_HOURS } from './timeline'
import { inlineHtml, optionHtml, plainText, splitQuestion, textHtml } from './question'
import {
  ALL,
  LEGEND,
  STATE_LABEL,
  filterItems,
  filterMoving,
  filterStuck,
  filterTraces,
  inWindow,
  itemsByBot,
  shortMacs,
  type Filters,
  type Snapshot,
  type TraceRow
} from './snapshot'

export type Tab = 'graph' | 'timeline' | 'metrics' | 'devices' | 'news'
/** The tabs in their order, with their names: only here. */
export const TABS: Record<Tab, string> = { graph: 'Graph', timeline: 'Timeline', metrics: 'Metrics', devices: 'Devices', news: "What's new" }
export const isTab = (v: unknown): v is Tab => typeof v === 'string' && Object.hasOwn(TABS, v)

/** The tab a key of the tab row goes to from this one: the arrows go round the ends. Null: not one of its keys. */
export function tabAfter(tab: Tab, key: string): Tab | null {
  const all = Object.keys(TABS) as Tab[]
  const at = all.indexOf(tab)
  switch (key) {
    case 'ArrowRight':
      return all[(at + 1) % all.length]
    case 'ArrowLeft':
      return all.at(at - 1)!
    case 'Home':
      return all[0]
    case 'End':
      return all.at(-1)!
    default:
      return null
  }
}

/** What the panel remembers between openings (plugin storage). */
export type UiState = {
  tab: Tab
  mac: string
  bot: string
  window: Window
  /** How the Graph tab draws the bots. */
  layout: LayoutName
  /** The order of the bots, kept so that nobody moves: see keepRing. */
  ring: Ring | null
  selection: Selection
  /** The trace open as a swimlane, if any. */
  trace: string | null
  showStatus: boolean
  /** The legend is open. Not named `legend`, as 0.6.0 stored that one open for everybody. */
  explain: boolean
  /** The details of the device in the card of the Devices tab: open until somebody closes them. */
  deviceDetails: boolean
  /** The names of the quiet bots under the Circle: closed until somebody opens them. */
  quietBots: boolean
  /** The period of the Timeline tab, which is a shorter one than that of the others, and whether it shows only the workers that
   * stood still for over an hour. */
  hours: TimelineHours
  longWaits: boolean
  /** Up to which version the user knows what is new (news.ts). */
  known: string
}

export const DEFAULT_UI: UiState = {
  tab: 'graph',
  mac: ALL,
  bot: ALL,
  window: '24h',
  layout: DEFAULT_LAYOUT,
  ring: null,
  selection: null,
  trace: null,
  showStatus: false,
  explain: false,
  deviceDetails: true,
  quietBots: false,
  hours: 8,
  longWaits: false,
  known: VERSION
}

/** A stored UI state, with anything missing or malformed set back to its default. */
export function normalizeUi(value: unknown): UiState {
  const v = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
  const sel = v.selection as { kind?: unknown; id?: unknown } | null | undefined
  const kind = (['node', 'edge', 'live'] as const).find((k) => k === sel?.kind)
  return {
    tab: isTab(v.tab) ? v.tab : DEFAULT_UI.tab,
    mac: typeof v.mac === 'string' ? v.mac : ALL,
    bot: typeof v.bot === 'string' ? v.bot : ALL,
    window: v.window === '7d' ? '7d' : '24h',
    layout: isLayout(v.layout) ? v.layout : DEFAULT_LAYOUT,
    ring: normalizeRing(v.ring),
    selection: kind && typeof sel?.id === 'string' ? { kind, id: sel.id } : null,
    trace: typeof v.trace === 'string' ? v.trace : null,
    showStatus: v.showStatus === true,
    explain: v.explain === true,
    // What a version before 0.17.1 stored does not have it.
    deviceDetails: v.deviceDetails !== false,
    quietBots: v.quietBots === true,
    hours: isTimelineHours(v.hours) ? v.hours : DEFAULT_UI.hours,
    longWaits: v.longWaits === true,
    known: knownVersion(value)
  }
}

/**
 * What the lists need besides their rows: the items by key, the bots by name, what each press of
 * Open item and Open chat did, and the cards folded open (by `foldKey`).
 */
export type OpenContext = {
  items: ReadonlyMap<string, NeedsYouItem>
  bots: ReadonlyMap<string, OpenableBot>
  states: Readonly<Record<string, OpenState>>
  folds: ReadonlySet<string>
}
const NO_OPENS: OpenContext = { items: new Map(), bots: new Map(), states: {}, folds: new Set() }

/** Set by `renderApp` for the lists it draws; tests may pass a context to each list instead. */
let current: OpenContext = NO_OPENS

export function openContext(
  snap: Snapshot | null,
  states: Readonly<Record<string, OpenState>> = {},
  folds: ReadonlySet<string> = new Set()
): OpenContext {
  return {
    items: new Map((snap?.items ?? []).map((i) => [i.key, i])),
    bots: new Map((snap?.botHomes ?? []).map((b) => [b.name, { bot: b.name, server: b.mac, id: b.id }])),
    states,
    folds
  }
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
  /** What each Open item and Open chat pressed did. */
  opens?: Readonly<Record<string, OpenState>>
  /** The device picked in the Devices tab; null is the one that should take the next worker. */
  device?: string | null
  /** The cards folded open, by `foldKey`. */
  folds?: ReadonlySet<string>
  /** What the Metrics tab shows, and whether the worker reads it anew. */
  metrics?: MetricsState
  /** What the Timeline tab shows. */
  timeline?: TimelineState
  /** Analyze it: how far the user is with it, and the numbers that would go along. */
  analyze?: AnalyzeState
  analysis?: AnalysisData | null
  /** While What's new shows: up to which version the user knew it before they came. */
  newsSince?: string | null
  /** For the hours of the layout Over time, of the tab Timeline and of the night; this computer's own time zone when left out. */
  timeZone?: string
}

/** This computer's own time zone. */
const HERE = Intl.DateTimeFormat().resolvedOptions().timeZone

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
/** Left and right of the page (`.bt`); the graph alone goes over it. */
const PADDING = 24
const MAX_ROWS = 60

// ---------------------------------------------------------------------------------------------
// Small helpers

export function filtersOf(ui: UiState): Filters {
  return { mac: ui.mac, bot: ui.bot, window: ui.window }
}

// ---------------------------------------------------------------------------------------------
// Header: tabs, filters, counts, legend

function options(values: readonly string[], current: string, all: string, label = (v: string) => v): string {
  return [ALL, ...values]
    .map((v) => `<option${attr('value', v)}${v === current ? ' selected' : ''}>${esc(v === ALL ? all : label(v))}</option>`)
    .join('')
}

const COLOR_NAMES = ['teal', 'blue', 'purple', 'orange', 'pink', 'brown']

/** A legend label with how many the graph has of it: "idle ×4". Zero keeps its place, dimmed. */
function times(label: string, n: number): string {
  return `${esc(label)} <b><u>×</u>${n}</b>`
}

/** The names a count stands for, for its tooltip. */
function named(names: string[], none: string, some: string): string {
  return names.length > 0 ? `${some}: ${names.join(', ')}` : none
}

/** The items that wait on the user, and how many bots they are from, for the tooltip of their number. */
const itemsFrom = (items: readonly NeedsYouItem[]) => `${plural(items.length, 'item')} from ${plural(new Set(items.map((i) => i.bot)).size, 'bot')} in Needs you. Go to the list`

/** The dot of a bot with a stuck worker in the Circle. */
const KEY_STUCK = `<svg class="key-stuck" width="12" height="12" aria-hidden="true">${stuckDot(6, 6, 6)}</svg>`

/** The marks of what a layout says of a bot, for the counts over the graph: the Circle says it in the middle of a
 * bot, the others with an outer ring and a badge. Two for needs you there: an idle bot, and one that still runs. */
const chipMarks = (layout: LayoutName): Record<'needsYou' | 'idle' | 'stuck', string> =>
  layout === 'circle'
    ? { needsYou: '<i class="key-badge blank"></i><i class="key-badge blank soft"></i>', idle: '<i class="key-badge blank"></i>', stuck: KEY_STUCK }
    : { needsYou: '<i class="key-badge blank"></i>', idle: '<i class="key-ring idle"></i>', stuck: '<i class="key-ring"></i>' }

/**
 * The counts over the graph, which are its legend too: each chip has the mark it counts. Needs you
 * counts the items, as the number on You does: a bot can have many. Idle and stuck count the bots.
 * Live counts the small marks under the bots: a dot for each worker, a ring for each chat of a
 * bot's own at work; it opens the list of them. Moving counts pieces of work, which have no mark.
 */
function markChips(graph: Graph, moving: number, listed: boolean, layout: LayoutName): string {
  const m: Marks = graphMarks(graph)
  const mark = chipMarks(layout)
  // The full orange of an idle bot is there whether a worker of it is stuck or not; a red ring takes the place of the orange one.
  const idle = layout === 'circle' ? m.idle : m.idle.filter((bot) => !m.stuck.includes(bot))
  const live = liveCount(m.live)
  const cls = (mark: string, n: number) => `class="chip m-${mark}${n === 0 ? ' zero' : ''}"`
  return (
    '<div class="chips marks">' +
    `<button ${cls('waiting', m.needsYou)} data-jump="waiting"${attr('title', itemsFrom(graph.items))}>${mark.needsYou}${times('needs you', m.needsYou)}</button>` +
    `<span ${cls('idle', idle.length)}${attr('title', named(idle, 'No bot is idle', 'Idle until you answer'))}>${mark.idle}${times('idle', idle.length)}</span>` +
    `<button ${cls('stuck', m.stuck.length)} data-jump="stuck"${attr('title', `${plural(graph.stuck.length, 'stuck worker')}. Go to the list`)}>${mark.stuck}${times('stuck', m.stuck.length)}</button>` +
    `<button ${cls('live', live.all)} data-action="live" aria-expanded="${listed}"${listed ? ' aria-controls="live-list"' : ''}${attr('title', `${named(m.live.map((b) => `${b.name} ×${b.workers + b.chats}`), 'No bot has a live worker or a chat at work', `${liveWords(live)}. In ${plural(m.live.length, 'bot')}`)}. ${listed ? 'Close' : 'Open'} the list`)}><i class="key-live"></i><i class="key-live chat"></i>${times('live', live.all)}${icon('down')}</button>` +
    `<span class="chip s-moving" title="Pieces of work with mail in the last 6 hours, neither stuck, waiting on you nor done">${times('moving', moving)}</span>` +
    '</div>'
  )
}

/** Where the bots are in a layout, and why there. */
const PLACES: Record<LayoutName, string> = {
  circle: 'The ring of a bot only says how long it worked: it fills up with the time, and the busiest say it beside their name. The middle of the ring says how the bot stands: an orange number if it needs you, a red dot with a white bar if a worker of it is stuck, and else the colour of its server. Bots that write to each other most sit side by side, and bots without mail are at the bottom. A bot keeps its place while mail comes in; at most once a day the bots are put in a new order. Quiet bots have no place in it: those without mail and with hardly any work in the period, with no open worker, no chat at work, and nothing that needs you or is stuck. Hardly any work is less than 10 minutes, and less than 2% of the time of the bot that worked most. The line under the Circle counts them, and a click on it names them.',
  lines: 'A row for each bot: on the left the mail between them, on the right what each asks. Those that need you are at the top, the longest wait first.',
  closer: 'You are the bar in the middle. The longer a bot waits for you, the closer it stands. The dotted lines mark waits of 1 hour, 6 hours, 1 day and 3 days. Bots that do not wait stay outside.',
  timeline: 'A row for each bot, and time from left to right: You stand at now. Those that need you are at the top, the longest wait first.',
  threads: 'A row for each bot, and an upright line of its own for each two that wrote to each other, the newest next to the names. Those that need you are at the top, the longest wait first.',
  hubs: 'A row for each bot, and a column with all the mail of each of the busiest ones. Those that need you are at the top, the longest wait first.'
}

/** What the marks between two bots mean in a layout, and those of what waits on you. */
function lineKey(period: string, layout: LayoutName): [string, string][] {
  const line = (cls: string, both = false) =>
    `<svg class="key-line ${cls}" width="30" height="10" aria-hidden="true"><path class="line" d="M${both ? 8 : 1} 5h${both ? 14 : 21}"/><path class="tip" d="M21 1l8 4-8 4z${both ? 'M9 1L1 5l8 4z' : ''}"/></svg>`
  const cell = (cls: string) => `<span class="key-cell ${cls}"></span>`
  const mail = `Handoffs and questions between two bots in ${period}`
  const levels = (mark: (cls: string) => string, one = 'the last one'): [string, string][] => [
    [mark('bright'), `Bright: ${one} is at most 1 hour old, or a question still has no answer`],
    [mark('medium'), `Medium: ${one} is at most 6 hours old`],
    [mark('faint'), 'Faint: older than that']
  ]
  const mailRows = (more: string): [string, string][] => [[line('bright', true), `${mail}. Thicker means more, and an arrowhead points at each bot that got one${more}`], ...levels(line)]
  const toYou: [string, string] = [line('needs-you'), 'Items a bot put in Needs you']
  const asks: [string, string] = ['<span class="key-age">4h</span>', 'The item that waits on you longest, and for how long. +2 means two more items of this bot']
  switch (layout) {
    case 'closer':
      return [
        [line('bright', true), `${mail}. Thicker means more, and an arrowhead points at each bot that got one. Only those of the last hour, or with a question that has no answer, show at first; point at a bot, or click it, for all of its lines`],
        ['<span class="key-pull"></span>', 'Items a bot put in Needs you. Thicker means more']
      ]
    case 'timeline':
      return [
        [line('bright'), 'One handoff or question, at the time it was sent. The arrowhead points at the bot that got it'],
        ...levels(line, 'it'),
        ['<span class="key-wait idle"></span>', 'What an idle bot asks, from when it began to wait until now. < means it began before that. +2 means two more items, and a small mark shows when each began'],
        ['<span class="key-wait"></span>', 'The same for a bot that still has something running']
      ]
    case 'threads':
      return [[line('bright', true), `${mail}. Thicker means more. An arrowhead points at each bot that got one, and a dot is at a bot that only wrote`], ...levels(line), asks]
    case 'hubs':
      return [[cell('bright'), `${mail}, the one of the row and the one of the column. Bigger means more`], [cell('square'), 'The same with a bot that has no column. +2 means two more of them'], ...levels(cell), asks]
    case 'lines':
      return [...mailRows(''), asks]
    case 'circle':
      return [
        [
          `<svg class="key-time" width="22" height="22" aria-hidden="true">${timeDot({ x: 11, y: 11, r: 10 }, 0.7)}</svg>`,
          `How long a bot worked in ${period}. A full ring is the bot that worked most, or one hour if none worked that long. An empty ring: no work, or next to none; the bot is faint then, once another one worked for an hour. Its own chats and all its workers count together, on every server, so a bot can have more hours than the clock`
        ],
        ...mailRows('. Point at one, or at a bot, to see how many'),
        toYou
      ]
  }
}

/** The graph's symbols, one row each. */
function graphKey(devices: readonly Device[], period: string, layout: LayoutName, more: string): string {
  const macs = devices.filter((d) => d.index < HOST_COLORS)
  const unknown = devices.reduce((sum, d) => sum + (d.workers?.unknownBot ?? 0), 0)
  const [asks, stuck, idle]: [string, string][][] =
    layout === 'circle'
      ? [
          [
            ['<span class="key-badge">3</span>', 'Idle: so many items wait on you, and nothing of the bot runs until you answer. Answer these bots first'],
            ['<span class="key-badge soft">3</span>', 'So many items wait on you, but something of the bot still runs, or its server was not fully read']
          ],
          [[KEY_STUCK, 'A worker of this bot is stuck, and the bot needs nothing from you. One that needs you too has its orange number; point at it to see that a worker is stuck']],
          []
        ]
      : [
          [['<span class="key-badge">3</span>', 'How many items wait on you']],
          [['<span class="key-ring"></span>', 'A worker of this bot is stuck']],
          [['<span class="key-ring idle"></span>', 'Idle: it needs you and nothing of it is running. Answer these bots first']]
        ]
  const rows: [string, string][] = [
    ...lineKey(period, layout),
    ...asks,
    ...stuck,
    ['<span class="key-live"></span>', 'One dot is one live worker. Live means its session is open, not that it is busy'],
    ['<span class="key-live chat"></span>', "One small ring is one chat of the bot's own that works right now: its Home chat or another one. A chat that is only open, or waits for an answer, has none"],
    ...idle,
    ...(macs.length > 0
      ? [[macs.map((m) => `<span class="key-dot mac-${m.index}"></span>`).join(''), `The server a bot lives on, with the same colour on each of your devices: ${macs.map((m) => `${COLOR_NAMES[m.index]} is ${m.mac}`).join(', ')}`] as [string, string]]
      : [])
  ]
  return (
    `<p>${PLACES[layout]}</p>${more}<dl class="key">${rows.map(([mark, text]) => `<dt>${mark}</dt><dd>${esc(text)}</dd>`).join('')}</dl>` +
    '<p><b>Bots</b> counts the bots by the server they live on, the quiet ones too. <b>Workers</b> counts the live workers by the server they run on, and the tab ' +
    `${TABS.devices} says which one has room for another. ` +
    'A server you pick leaves that row as it is; a bot you pick leaves only its own workers.' +
    (unknown > 0 ? ` ${esc(`${plural(unknown, 'worker')} in it ${unknown === 1 ? 'is' : 'are'} of a bot that is not known, so ${unknown === 1 ? 'it has' : 'they have'} no dot on the graph and ${unknown === 1 ? 'is' : 'are'} not in the number live.`)}` : '') +
    '</p>'
  )
}

/**
 * The legend over the graph, closed until asked for. Its head has the Orcas' colours, with how many bots and
 * workers each has, as the chips above it have the marks.
 */
export function renderLegend(open: boolean, on: { devices: readonly Device[]; width: number; period: string; layout?: LayoutName; more?: string }): string {
  const [lines, aLine] = on.layout === 'hubs' ? ['circles and squares', 'a circle or square'] : ['lines', 'a line']
  const states = LEGEND.map((l) => `<dt><span class="state s-${l.state}">${esc(STATE_LABEL[l.state])}</span></dt><dd>${esc(l.text)}</dd>`).join('')
  return (
    `<details class="legend" data-legend${open ? ' open' : ''}><summary>${deviceRows(on.devices, on.width)}<span class="more">Explain ${icon('down')}</span></summary><div class="legend-body">` +
    `<h3>On the graph</h3>${graphKey(on.devices, on.period, on.layout ?? DEFAULT_LAYOUT, on.more ?? '')}` +
    `<h3>What the states mean</h3><dl class="states">${states}</dl>` +
    `<p class="muted">The numbers after × count the bots on the graph, but needs you counts items, live counts workers and bots' own chats at work, and moving counts pieces of work. Click live for a list of them: a worker can have several items, and Orca does not say which of them it works on this minute. Point at a bot to see only its ${lines}. Click a bot for its items, workers and traces, or ${aLine} for the messages between two bots. Double click a bot to open its chat.</p>` +
    '</div></details>'
  )
}

function titleRow(read: string, busy: boolean, title: string): string {
  return (
    `<div class="title-row"><h1>Bot Trace</h1><span class="muted">${esc(read)}</span>` +
    `<button class="btn" data-action="refresh"${busy ? ' disabled' : ''}${attr('title', title)}>Refresh</button></div>`
  )
}

/** One stop for the Tab key, and the arrow keys go from tab to tab (`tabAfter`). They only move the focus, as opening
 * a tab can read a lot: Enter or Space opens it. While a trace has the panel, none of them shows. */
function tabBar(ui: UiState): string {
  return (
    '<div class="tabs" role="tablist" aria-label="Bot Trace">' +
    (Object.keys(TABS) as Tab[])
      .map((t) => `<button role="tab" class="tab" id="tab-${t}" data-tab="${t}" aria-selected="${ui.tab === t && !ui.trace}"${ui.trace ? '' : ' aria-controls="tab-page"'} tabindex="${ui.tab === t ? 0 : -1}">${esc(TABS[t])}</button>`)
      .join('') +
    '</div>'
  )
}

/** `layout`: how the bots are drawn, only where they are. `period`: another choice of periods. */
function filterBar(of: { macs: readonly string[]; bots: readonly string[] }, f: Filters, layout: LayoutName | null = null, period: string | null = null): string {
  return (
    '<div class="filters">' +
    (of.macs.length > 1 ? `<select data-filter="mac" aria-label="Server" title="Server">${options(of.macs, f.mac, 'Every server')}</select>` : '') +
    `<select data-filter="bot" aria-label="Bot" title="Bot">${options(of.bots, f.bot, 'Every bot')}</select>` +
    (period ?? `<select data-filter="window" aria-label="Period" title="Period"><option value="24h"${f.window === '24h' ? ' selected' : ''}>Last 24 hours</option><option value="7d"${f.window === '7d' ? ' selected' : ''}>Last 7 days</option></select>`) +
    (layout
      ? `<select data-filter="layout" aria-label="Layout" title="Layout">${(Object.keys(LAYOUTS) as LayoutName[]).map((l) => `<option value="${l}"${l === layout ? ' selected' : ''}>${LAYOUTS[l]}</option>`).join('')}</select>`
      : '') +
    '</div>'
  )
}

/** The Timeline has its own period: what one looks for there is hours old and not days. */
function timelineHeader(v: ViewInput, snap: Snapshot | null, error: string | null): string {
  const { ui, now } = v
  const select = `<select data-filter="hours" aria-label="Period" title="Period">${TIMELINE_HOURS.map((h) => `<option value="${h}"${h === ui.hours ? ' selected' : ''}>${HOURS_LABEL[h]}</option>`).join('')}</select>`
  return (
    '<header class="top">' +
    titleRow(v.busy ? 'reading…' : snap ? `read ${span(now - snap.generatedAt)} ago` : '', v.busy, 'Read every Orca now, items included') +
    tabBar(ui) +
    (snap ? filterBar(snap, filtersOf(ui), null, select) : '') +
    [v.requestError, v.answer?.error, error].filter((e) => !!e).map((e) => `<div class="callout danger">${esc(String(e))}</div>`).join('') +
    newsLine(ui.known) +
    '</header>'
  )
}

/** The Metrics tab has its own read, its own time of it and its own warnings. */
function metricsHeader(v: ViewInput, m: MetricsState): string {
  const read = m.data ? `read ${span(v.now - m.data.readAt)} ago` : ''
  const known = m.data ? metricsFilters(m.data, filtersOf(v.ui)) : null
  return (
    '<header class="top">' +
    titleRow([read, m.reading ? 'reading…' : ''].filter(Boolean).join(' · '), m.reading, "Read every Orca's history now") +
    tabBar(v.ui) +
    (known ? filterBar(known, { ...filtersOf(v.ui), mac: known.mac, bot: known.bot }) : '') +
    (m.error ? `<div class="callout danger">${esc(`The last read failed: ${m.error}`)}</div>` : '') +
    (m.data ? metricsWarnings(m.data) : '') +
    newsLine(v.ui.known) +
    '</header>'
  )
}

/** The period and the bots the analysis is about, in words. */
function analyzedPart(data: MetricsData, f: Filters): { period: string; who: string } {
  const { now, before } = PERIOD[f.window]
  const { server, bot } = pickedOnly(data, f)
  const who = bot && server ? `${bot} on ${server}` : (bot ?? (server ? `the bots on ${server}` : 'every bot'))
  return { period: `${now} and ${before}`, who }
}

function renderHeader(v: ViewInput, snap: Snapshot | null, graph: Graph | null): string {
  const { ui, now } = v
  const f = filtersOf(ui)
  const read = snap ? `read ${span(now - snap.generatedAt)} ago` : ''
  const out = [titleRow(v.busy ? 'reading…' : read, v.busy, 'Read every Orca now, items included'), tabBar(ui)]
  // Only the graph has the filters here: the devices are always all of them, as they are now, and each says itself
  // what is wrong with it; and what is new goes by nothing that was read.
  if (snap && graph) {
    out.push(filterBar(snap, f, ui.layout))
    for (const h of snap.hosts.filter((h) => !h.ok))
      out.push(`<div class="callout warn"><b>${esc(h.mac)}</b> was not fully read: ${esc(h.errors.slice(0, 2).join(' · '))}</div>`)
    if (snap.newestFrom !== null && inWindow(snap.newestFrom, f.window, now))
      out.push(`<div class="callout warn">This is not all: there is too much mail to show. You see what happened since ${hhmm(snap.newestFrom, now)} UTC, and everything that waits for you or is stuck.</div>`)
    out.push(markChips(graph, filterMoving(snap.traces, f, now).length, ui.selection?.kind === 'live', ui.layout))
  }
  if (v.requestError) out.push(`<div class="callout danger">${esc(v.requestError)}</div>`)
  if (v.answer?.error) out.push(`<div class="callout danger">${esc(v.answer.error)}</div>`)
  if (!ui.trace && ui.tab !== 'news') out.push(newsLine(ui.known))
  return `<header class="top">${out.join('')}</header>`
}

// ---------------------------------------------------------------------------------------------
// Stuck, Waiting on you, traces

/** Names a card that folds open, in the panel's memory of which are open. */
export function foldKey(row: NeedsYouItem | StuckItem): string {
  return 'number' in row ? `item ${row.key}` : `stuck ${row.mac} ${row.lane} ${row.since}`
}

function traceButton(id: string | undefined | null): string {
  return id ? `<button class="quiet"${attr('data-trace', id)} title="Show the messages behind this">Trace</button>` : ''
}

/** What a card folds away: its button (with Trace beside it), and the text once it is open. */
function fold(key: string, label: string, html: string, trace: string | undefined | null, ctx: OpenContext): string {
  const open = html !== '' && ctx.folds.has(key)
  const buttons = (html ? foldButton(key, label, open) : '') + traceButton(trace)
  return (buttons ? `<div class="card-tools">${buttons}</div>` : '') + (open ? `<div class="card-more">${html}</div>` : '')
}

/** The buttons at the foot of a card, side by side, and what their last press did above them. */
function cardFeet(buttons: readonly ({ button: string; note: string } | null)[]): { note: string; feet: string } {
  const some = buttons.filter((b) => b !== null)
  return {
    note: some.map((b) => (b.note ? `<p class="card-note">${b.note}</p>` : '')).join(''),
    feet: some.length > 0 ? `<div class="card-feet">${some.map((b) => b.button).join('')}</div>` : ''
  }
}

/** Open chat of a bot named in the head of the details, under one key wherever it is picked. */
function headChat(bot: string, label = 'Open chat', ctx: OpenContext = current): { button: string; note: string } | null {
  const of = ctx.bots.get(bot)
  return of ? chatButton(of, `chat of ${bot}`, ctx.states, label, 'inline') : null
}

export function renderStuckList(rows: readonly StuckItem[], now: number, ctx: OpenContext = current): string {
  if (rows.length === 0) return '<p class="muted">No worker is stuck.</p>'
  return (
    '<ul class="cards stuck-list">' +
    rows
      .map((s) => {
        const notes = [s.until ? `the limit lifts ${hhmm(s.until, now)} UTC` : '', s.live ? 'Orca shows the prompt now' : ''].filter(Boolean).join(' · ')
        // A stopped worker's reason only spells out the label; every other one says what to act on.
        const spelledOut = s.kind === 'stopped'
        const details = (spelledOut ? `<p>${esc(s.reason)}</p>` : '') + `<p class="meta">${esc(`${s.laneLabel} · since ${hhmm(s.since, now)} UTC`)}</p>`
        const of = s.bot ? ctx.bots.get(s.bot) : undefined
        const { note, feet } = cardFeet([of ? chatButton(of, `chat ${foldKey(s)}`, ctx.states, 'Open chat', 'foot') : null])
        return (
          '<li class="card stuck-item"><div class="card-in">' +
          `<div class="card-meta"><span>${esc([s.bot ?? 'bot unknown', shortMacs([s.mac])].join(' · '))}</span><span class="age">${esc(span(now - s.since))}</span></div>` +
          `<p class="card-head">${esc(STUCK_LABEL[s.kind])}</p>` +
          (spelledOut ? '' : `<p class="stuck-reason">${esc(s.reason)}</p>`) +
          (notes ? `<p class="meta">${esc(notes)}</p>` : '') +
          (s.task ? `<p class="stuck-task">${esc(s.task)}</p>` : '') +
          fold(foldKey(s), 'Details', details, s.traceId, ctx) +
          `${note}</div>${feet}</li>`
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
  const open = openButton(i, opens.states, label, 'inline')
  return open ? `<div class="chat-row">${open.button}${open.note}</div>` : ''
}

/** The longest summary a card shows of an item that asks nothing it can pick out. */
const SUMMARY_MAX = 240

/**
 * What the item needs from you, first: its question with the answers to pick from, or the bot's
 * own one-line gist when no question stands out. The rest folds away under `label`.
 */
function itemQuestion(i: NeedsYouItem): { html: string; label: string; more: string } {
  const text = i.question ?? ''
  const { asks, rest } = splitQuestion(text)
  if (asks.length === 0) {
    const gist = i.ask ?? clip(plainText(text), SUMMARY_MAX)
    return {
      html: gist ? `<p class="card-gist">${inlineHtml(gist)}</p>` : '',
      label: 'Full text',
      more: text && plainText(text) !== plainText(gist) ? textHtml(text) : ''
    }
  }
  const [first, ...others] = asks
  // A question with no answers listed stays in the rest: count it, so it is not missed.
  const restLines = rest.split('\n').filter((l) => l.trim())
  const open = restLines.filter((l) => plainText(l).endsWith('?')).length
  const hidden = others.length + open
  return {
    html: `<p class="card-head">${esc(first.question)}</p><ul class="options">${first.options.map(optionHtml).join('')}</ul>`,
    label: [restLines.length > open ? 'Background' : '', hidden > 0 ? plural(hidden, 'more question') : ''].filter(Boolean).join(' and '),
    more:
      (rest ? textHtml(rest) : '') +
      others.map((a) => `<p class="more-ask">${esc(a.question)}</p><ul class="options">${a.options.map(optionHtml).join('')}</ul>`).join('')
  }
}

export function renderItemList(items: readonly NeedsYouItem[], now: number, showBot = true, opens: OpenContext = current): string {
  if (items.length === 0) return '<p class="muted">Nothing waits on you.</p>'
  return (
    '<ul class="cards item-list">' +
    [...items]
      .sort((a, b) => a.since - b.since)
      .map((i) => {
        const meta = [
          showBot ? i.bot : '',
          shortMacs([i.mac]),
          // The Home chat is where items usually live; only another chat is worth naming.
          i.chat?.title && i.chat.title !== 'Home' ? `chat "${i.chat.title}"` : '',
          i.snoozedUntil && i.snoozedUntil > now ? `snoozed until ${hhmm(i.snoozedUntil, now)} UTC` : ''
        ]
          .filter(Boolean)
          .join(' · ')
        const question = itemQuestion(i)
        const { note, feet } = cardFeet([
          openButton(i, opens.states, 'Open item', 'foot'),
          chatButton({ bot: i.bot, server: i.mac, id: i.botId }, `chat ${foldKey(i)}`, opens.states, 'Open chat', 'foot')
        ])
        const age = span(now - i.since)
        return (
          '<li class="card item"><div class="card-in">' +
          `<div class="card-meta"><span class="item-num">#${i.number}</span><span>${esc(meta)}</span><span class="age"${attr('title', `Waiting ${age}`)}>${esc(age)}</span></div>` +
          `<p class="item-title">${esc(i.title)}</p>` +
          question.html +
          fold(foldKey(i), question.label, question.more, i.traceIds[0], opens) +
          `${note}</div>${feet}</li>`
        )
      })
      .join('') +
    '</ul>'
  )
}

/** "Docs Bot 3 · Release Desk 2": the Needs you count of each bot; a click picks the bot, or
 * every bot again when it is the one picked. */
export function renderBotCounts(items: readonly NeedsYouItem[], picked: string = ALL): string {
  const rows = itemsByBot(items)
  if (rows.length === 0) return ''
  return (
    '<div class="bot-counts">' +
    rows.map((r) => `<button class="count-chip"${attr('data-bot', r.bot)} aria-pressed="${r.bot === picked}" title="${esc(`${r.bot} on ${r.mac}`)}">${esc(r.bot)} <b>${r.count}</b></button>`).join('') +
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
    (rows.length > MAX_ROWS ? `<li class="muted">and ${rows.length - MAX_ROWS} more in this period.</li>` : '') +
    '</ul>'
  )
}

function section(title: string, body: string, cls: string): string {
  return `<section class="block ${cls}"><h2>${esc(title)}</h2>${body}</section>`
}

/** A list the counts at the top jump to: "Stuck 2". */
function countedSection(name: 'stuck' | 'waiting', count: number, body: string, note = ''): string {
  return (
    `<section class="block ${name}" data-section="${name}"><div class="block-head"><h2>${esc(STATE_LABEL[name])} <span class="n">${count}</span></h2>` +
    `${note ? `<span class="muted">${esc(note)}</span>` : ''}</div>${body}</section>`
  )
}

function waitingSection(snap: Snapshot, f: Filters, now: number): string {
  const items = filterItems(snap.items, f)
  return countedSection('waiting', items.length, renderBotCounts(items, f.bot) + renderItemList(items, now), items.length > 1 ? 'longest wait first' : '')
}

function stuckSection(snap: Snapshot, f: Filters, now: number): string {
  const rows = filterStuck(snap.stuck, snap.traces, f, now)
  return countedSection('stuck', rows.length, renderStuckList(rows, now))
}

// ---------------------------------------------------------------------------------------------
// The graph tab

/** Who wrote to whom, the writer first and in bold. */
const wrote = (w: { from: string; to: string }) => `<b>${esc(w.from)}</b> → ${esc(w.to)}`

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
          `<div class="meta">${esc(`${hhmm(l.at, now)} UTC · ${TYPE_LABEL[l.type] ?? l.type}`)} · ${wrote(l)}${l.open ? ' <span class="tag open">No answer yet</span>' : ''}</div>` +
          `<div>${esc(l.subject || '(no subject)')}</div></li>`
      )
      .join('') +
    '</ul>'
  )
}

const chatNote = (chat: { note: string } | null) => (chat?.note ? `<p class="pick-note">${chat.note}</p>` : '')

/** `quiet`: the bots that have no place on the graph now. */
function selectionPanel(graph: Graph, snap: Snapshot, devices: readonly Device[], ui: UiState, now: number, quiet: readonly GraphNode[]): string {
  const sel = ui.selection
  if (!sel) return ''
  if (sel.kind === 'live') return renderLiveList(graph, snap, devices, ui.bot, now, current)
  const f = filtersOf(ui)
  const close = '<button class="btn ghost" data-action="clear-selection" title="Close">Close</button>'
  if (sel.kind === 'edge') {
    const e = findEdge(graph.edges, sel.id)
    if (!e) return ''
    if (e.kind === 'needs-you') {
      const items = graph.items.filter((i) => i.bot === e.from)
      const chat = headChat(e.from)
      return `<section class="block pick"><div class="pick-head"><h2>${esc(`${e.from} → You`)}</h2>${chat?.button ?? ''}${close}</div>${chatNote(chat)}${renderItemList(items, now, false)}</section>`
    }
    const [one, other] = e.ways.length > 1 ? [e.from, e.to] : [e.ways[0].from, e.ways[0].to]
    const chats = [one, other].map((bot) => headChat(bot, `Open chat of ${bot}`)).filter((c) => c !== null)
    return (
      `<section class="block pick"><div class="pick-head"><h2>${esc(`${one} ${e.ways.length > 1 ? '⇄' : '→'} ${other}`)}</h2>${close}</div>` +
      (chats.length > 0 ? `<div class="chat-row">${chats.map((c) => c.button).join('')}</div>${chats.map(chatNote).join('')}` : '') +
      e.ways.map((w) => `<p class="way">${wrote(w)}: ${esc(wayCounts(w))}</p>`).join('') +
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
  const chat = headChat(bot)
  const times = snap.workTimes
  const worked = timeByBot(times, ui.window).get(bot)
  const away = snap.notReached.some((r) => r.bot === bot) ? notCounted(snap, [], bot) : []
  return (
    `<section class="block pick"><div class="pick-head"><h2>${esc(bot)}</h2><span class="muted">${esc(node.mac ?? '')}</span>${chat?.button ?? ''}${close}</div>` +
    chatNote(chat) +
    (node.idle ? '<p class="idle-note">Idle: nothing of this bot runs until you answer.</p>' : '') +
    (quiet.includes(node) ? `<p class="worked">${esc(`Quiet in ${PERIOD_LABEL[ui.window]}: no mail and ${worked ? 'hardly any' : 'no'} work, so it has no place in the Circle.`)}</p>` : '') +
    (times ? workedLine(worked, [PERIOD_LABEL[ui.window], countedSince(times, ui.window, now)]) : '') +
    `<h3>Waiting on you (${items.length})</h3>${renderItemList(items, now, false)}` +
    `<h3>Stuck workers (${stuck.length})</h3>${renderStuckList(stuck, now)}` +
    (node.live.some((l) => l.kind === 'worker') ? '' : '<h3>Live workers (0)</h3><p class="muted">No live worker.</p>') +
    liveRows(node.live, now, current, { workers: 'Live workers', chats: 'Own chats at work' }) +
    away.map((line) => `<p class="live-hint">${esc(line)}</p>`).join('') +
    looseItems(graph, snap, now, current, bot) +
    `<h3>${esc(`Traces in ${PERIOD_LABEL[ui.window]} (${traces.length})`)}</h3>${renderTraceRows(traces, now)}` +
    '</section>'
  )
}

/** "Worked 5h 20m in the last 24 hours: 1h 10m in its own chats, 4h 10m by its workers. On Build Box 4h, Laptop 1h 20m." */
function workedLine(t: BotTime | undefined, [period, since]: [string, string | null]): string {
  const where = t && (t.servers.length === 1 ? `All on ${t.servers[0].server}.` : `On ${t.servers.map((s) => `${s.server} ${hours(s.all)}`).join(', ')}.`)
  return `<p class="worked"><b>${t ? `Worked ${hours(t.all)}` : 'No work counted'}</b> ${esc([`in ${period}${t ? `: ${partsOf(t)}` : ''}.`, where, since && `${since}.`].filter(Boolean).join(' '))}</p>`
}

/** In Explain: how the time is counted, and what is missing in it. */
function timeWords(snap: Snapshot, window: Window): string {
  const away = snap.workTimes ? notRead(snap.workTimes, window) : []
  const unknown = timeByBot(snap.workTimes, window).get(null)
  const words = [
    'Bot Trace looks at every chat once a minute and adds up the time it works. Waiting for its own command counts as work; at rest, or waiting for an answer, does not. A chat that works for less than a minute can be missed.',
    away.length > 0 ? `Not counted, as Orca was closed, the computer slept or the server did not answer: ${away.map((s) => `${s.server} ${hours(s.ms)}`).join(', ')}.` : '',
    unknown ? `${hours(unknown.all)} more of workers whose bot is not known.` : ''
  ]
  return `<p>${esc(words.filter(Boolean).join(' '))}</p>`
}

function renderGraphTab(snap: Snapshot, graph: Graph, { ui, now, width, timeZone = HERE }: ViewInput): string {
  const f = filtersOf(ui)
  const selection = ui.selection && validSelection(graph, ui.selection) ? ui.selection : null
  const byTime = ui.layout === 'circle'
  const period = PERIOD_LABEL[ui.window]
  const times = snap.workTimes && timeByBot(snap.workTimes, ui.window)
  // Only the Circle leaves the quiet bots out: the other layouts have them small and side by side at the end.
  const { graph: shown, quiet } = byTime ? withoutQuiet(graph, snap, times, ui.bot) : { graph, quiet: [] }
  const svg = drawLayout(ui.layout, shown, { width, length: WINDOWS[ui.window], timeZone, selection, colors: colorsOf(snap), period, ring: () => ui.ring ?? newRing(snap, now), times })
  const devices = devicesOf(snap, graph, ui.bot)
  const pick = selectionPanel(graph, snap, devices, { ...ui, selection }, now, quiet)
  const note = byTime ? timeNote(snap.workTimes, ui.window, now) : ''
  return (
    renderLegend(ui.explain, { devices, width: width - PADDING, period, layout: ui.layout, more: byTime ? timeWords(snap, ui.window) : '' }) +
    (note ? `<p class="graph-note">${esc(note)}</p>` : '') +
    `<div class="graph-wrap">${svg}</div>` +
    (byTime ? renderQuiet(quiet, { graph: shown, open: ui.quietBots, selected: selection?.kind === 'node' ? selection.id : null, colors: colorsOf(snap), period }) : '') +
    (pick || stuckSection(snap, f, now) + waitingSection(snap, f, now))
  )
}

/** The list of what is live is always there, also while nothing is. */
export function validSelection(graph: Graph, sel: NonNullable<Selection>): boolean {
  return sel.kind === 'live' || standsOut(graph, sel) !== null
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
  // Their cards offer no Trace link back to the trace that is already open.
  const stuck = (snap?.stuck ?? []).filter((s) => s.traceId === d.id).map((s) => ({ ...s, traceId: null }))
  const items = (snap?.items ?? []).filter((i) => d.items.includes(i.key)).map((i) => ({ ...i, traceIds: i.traceIds.filter((id) => id !== d.id) }))
  const kv = [
    ['Now with', d.holderLabel],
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
  current = openContext(snap, v.opens, v.folds)
  const page = (head: string, body: string) =>
    `<div class="bt">${head}<main>${v.ui.trace ? body : `<div id="tab-page" role="tabpanel" aria-labelledby="tab-${v.ui.tab}">${body}</div>`}</main></div>`
  try {
    if (input.ui.tab === 'metrics' && !input.ui.trace) {
      const state = input.metrics ?? NO_METRICS
      const filters = filtersOf(input.ui)
      const { analyze: a = NO_ANALYSIS, analysis, folds = new Set<string>(), timeZone = HERE } = input
      const analyze = { button: analyzeButton(a), preview: state.data && analysis ? analyzePreview(a, analysis, analyzedPart(state.data, filters), folds.has(DATA_FOLD)) : '' }
      return page(metricsHeader(input, state), renderMetricsTab({ state, filters, timeZone, opens: input.opens ?? {}, folds, now: input.now, analyze }))
    }
    if (v.ui.tab === 'timeline' && !v.ui.trace) {
      const state = v.timeline ?? NO_TIMELINE
      const { mac, bot, longWaits: long } = v.ui
      return page(timelineHeader(v, snap, state.error), renderTimelineTab({ state, mac, bot, long, width: v.width, timeZone: v.timeZone ?? HERE, colors: snap ? colorsOf(snap) : new Map(), bots: current.bots, paused: new Set(snap?.botHomes.filter((b) => b.paused).map((b) => b.name)), opens: current.states, folds: current.folds }))
    }
    const graph = snap && !v.ui.trace && v.ui.tab === 'graph' ? buildGraph(snap, filtersOf(v.ui), v.now) : null
    let body: string
    if (v.ui.trace) body = renderTrace(v.detail, snap, v.ui, v.now, v.earlier ?? 0)
    else if (v.ui.tab === 'news') body = renderNewsTab(v.newsSince ?? v.ui.known, current.folds)
    else if (!snap) body = v.answer || v.requestError ? '<p class="muted">Nothing to show yet.</p>' : '<p class="muted">Reading the bots\' mail…</p>'
    else if (graph) body = renderGraphTab(snap, graph, v)
    else body = renderDevicesTab(snap, v.now, { folds: current.folds, details: v.ui.deviceDetails, picked: v.device, nowFile: v.answer?.nowFile })
    return page(renderHeader(v, snap, graph), body)
  } finally {
    current = NO_OPENS
  }
}

/** The graph with this bot picked, without the filters if they would hide it. */
export function showingBot(snap: Snapshot, ui: UiState, bot: string, now: number): UiState {
  const next: UiState = { ...ui, tab: 'graph', trace: null, selection: { kind: 'node', id: bot } }
  return selectionAfterFilter(snap, next, now) ? next : { ...next, mac: ALL, bot: ALL }
}

/** Keeps the selection only while the graph still has it, so a stale one never sticks. */
export function selectionAfterFilter(snap: Snapshot, ui: UiState, now: number): Selection {
  if (!ui.selection) return null
  return validSelection(buildGraph(snap, filtersOf(ui), now), ui.selection) ? ui.selection : null
}

export { YOU, edgeId, span }
export type { OpenState }

export const PANEL_CSS = `
:root { color-scheme: light dark; }
body { margin: 0; font: 13px/1.45 var(--orca-font-sans, system-ui, sans-serif); color: var(--orca-foreground); background: var(--orca-background); }
.bt { padding: 10px 12px 28px; --bt-amber: color-mix(in srgb, #d97706 78%, var(--orca-foreground)); --bt-red: color-mix(in srgb, #ef4444 78%, var(--orca-foreground)); --bt-green: color-mix(in srgb, #22c55e 80%, var(--orca-foreground)); --bt-line: color-mix(in srgb, var(--orca-foreground) 13%, transparent); --bt-raise: color-mix(in srgb, var(--orca-foreground) 4%, var(--orca-background)); --bt-soft: #4a3208; --bt-soft-ink: #fbbf24; }
.light .bt { --bt-soft: #fce5bd; --bt-soft-ink: #7a4300; }
.bt button:focus-visible, .bt select:focus-visible, .bt summary:focus-visible { outline: 2px solid var(--orca-ring); outline-offset: 1px; }
.icon { width: 14px; height: 14px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; }
.icon.down { transition: transform .15s; }
[aria-expanded="true"] > .icon.down, details[open] > summary .icon.down { transform: rotate(180deg); }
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
.tab { font: inherit; font-weight: 600; white-space: nowrap; padding: 6px 10px; border: 0; border-bottom: 2px solid transparent; background: none; color: var(--orca-muted-foreground); cursor: pointer; }
@media (max-width: 420px) { .tab { padding-inline: 6px; } }
@media (max-width: 370px) { .tabs { gap: 0; } .tab { padding-inline: 3px; } }
@media (max-width: 330px) { .tab { padding-inline: 2px; font-size: 11.5px; } }
.tab[aria-selected="true"] { color: var(--orca-foreground); border-bottom-color: var(--orca-primary); }
.filters { display: flex; gap: 6px; font-size: 12px; }
.filters select { font: inherit; color: var(--orca-foreground); background: var(--orca-background); border: 1px solid var(--orca-input); border-radius: var(--orca-radius, 6px); padding: 2px 4px; flex: 1 1 0; min-width: 0; height: 26px; }
.filters:has(> :nth-child(4)) select { padding-inline: 1px; }
.filters:has(> :nth-child(4)) [data-filter="window"] { flex-grow: 1.12; }
@media (max-width: 440px) { .filters:has(> :nth-child(4)) { display: grid; grid-template-columns: 1fr 1fr; } }
.chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 8px 0; }
.chip, .state { display: inline-block; font-size: 11px; font-weight: 600; padding: 1px 7px; border-radius: 999px; background: var(--orca-muted); color: var(--orca-foreground); white-space: nowrap; }
button.chip { font-family: inherit; line-height: inherit; border: 0; cursor: pointer; }
button.chip:hover { filter: brightness(1.2); }
.marks .chip { display: inline-flex; align-items: center; gap: 5px; padding: 2px 7px; font-weight: 500; }
.marks b, .legend summary b { font-weight: 650; font-variant-numeric: tabular-nums; }
.marks u, .legend summary u { text-decoration: none; font-weight: 400; opacity: .7; margin-right: 1px; }
.legend summary b { color: var(--orca-foreground); }
.marks .zero, .legend summary .zero { opacity: .55; }
.m-waiting { background: color-mix(in srgb, #f59e0b 24%, transparent); }
.m-idle { background: color-mix(in srgb, #f59e0b 10%, transparent); }
.m-stuck { background: color-mix(in srgb, #ef4444 20%, transparent); }
.m-live { background: color-mix(in srgb, #22c55e 16%, transparent); }
.s-stuck { background: color-mix(in srgb, #ef4444 22%, transparent); color: #ef4444; }
.s-waiting { background: color-mix(in srgb, #f59e0b 24%, transparent); color: #d97706; }
.s-moving { background: color-mix(in srgb, #3b82f6 20%, transparent); color: #3b82f6; }
.s-done { background: color-mix(in srgb, #22c55e 20%, transparent); color: #16a34a; }
.s-quiet { background: var(--orca-muted); color: var(--orca-muted-foreground); }
.legend { font-size: 12px; margin: 4px 0; }
.legend summary { display: flex; align-items: flex-start; gap: 4px 12px; padding: 5px 0; list-style: none; cursor: pointer; font-size: 11.5px; color: var(--orca-muted-foreground); }
.legend summary::-webkit-details-marker { display: none; }
.legend summary > span:not(.devices) { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.legend summary i { font-style: normal; }
.bar i { flex: 1 1 0; min-width: 4px; border-radius: 3px; }
.legend .more { flex: none; margin-left: auto; color: var(--orca-foreground); text-decoration: underline; text-decoration-color: var(--bt-line); text-underline-offset: 3px; }
.legend summary:hover .more { text-decoration-color: currentColor; }
.legend-body { border: 1px solid var(--bt-line); border-radius: var(--orca-radius, 6px); padding: 12px; margin: 2px 0 8px; }
.legend-body h3, .legend-body > p { margin: 0 0 8px; }
.legend-body dl { display: grid; gap: 7px 10px; align-items: center; margin: 0 0 14px; }
.legend-body dt, .legend-body dd { margin: 0; }
.legend-body > :last-child { margin-bottom: 0; }
.key { grid-template-columns: 34px 1fr; }
.key dt { display: flex; justify-content: center; gap: 3px; }
.states { grid-template-columns: auto 1fr; }
.states dt { align-self: start; }
.key-line .line { fill: none; stroke: currentColor; stroke-width: 2.5; }
.key-line .tip { fill: currentColor; }
.key-line.needs-you { color: #f59e0b; }
.key-line.needs-you .line { stroke-width: 1.75; stroke-dasharray: 5 3; }
.callout { font-size: 12px; border-radius: var(--orca-radius, 6px); padding: 6px 8px; margin: 6px 0; }
.callout.warn { background: color-mix(in srgb, #f59e0b 14%, transparent); }
.callout.danger { background: color-mix(in srgb, #ef4444 14%, transparent); }
.block { margin: 14px 0; }
.block.stuck > h2, .stuck .n { color: var(--bt-red); }
.block.waiting > h2, .waiting .n { color: var(--bt-amber); }
.block-head { display: flex; align-items: baseline; gap: 8px; margin: 18px 0 8px; }
.block-head h2 { font-size: 14px; margin: 0; }
.block-head .muted { margin-left: auto; font-size: 11.5px; }
.list { list-style: none; margin: 0; padding: 0; }
.list > li { padding: 6px 0; border-bottom: 1px solid var(--orca-border); }
.link { cursor: pointer; }
.link:hover, .link:focus-visible { background: var(--orca-accent); outline: none; }
.cards { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
.card { border: 1px solid var(--bt-line); border-radius: 12px; overflow: hidden; background: var(--bt-raise); overflow-wrap: anywhere; }
.card-in { padding: 11px 12px 10px; }
.card p { margin: 0 0 6px; }
.card-meta { display: flex; gap: 6px; font-size: 12px; color: var(--orca-muted-foreground); margin-bottom: 2px; }
.card-meta .age { margin-left: auto; white-space: nowrap; }
.card .card-head { font-size: 14px; line-height: 1.38; font-weight: 600; text-wrap: pretty; }
.stuck-item .card-head { color: var(--bt-red); margin-bottom: 3px; }
.stuck-reason, .stuck-task { font-size: 12.5px; }
.item-num { font-weight: 700; color: var(--bt-amber); }
.card .item-title { font-size: 12.5px; color: var(--orca-muted-foreground); margin-bottom: 8px; }
.trace-label { font-weight: 600; }
.way { margin: 4px 0; }
.msg .meta b { color: var(--orca-foreground); font-weight: 600; }
.options { margin: 0 0 6px; padding-left: 17px; font-size: 12.5px; }
.options li { margin: 3px 0; }
.options .why { color: var(--orca-muted-foreground); }
.tag { font-size: 10.5px; font-weight: 600; border-radius: 4px; padding: 0 5px; white-space: nowrap; background: color-mix(in srgb, #22c55e 18%, transparent); color: color-mix(in srgb, #22c55e 60%, var(--orca-foreground)); }
.tag.open { background: color-mix(in srgb, #f59e0b 20%, transparent); color: var(--bt-amber); }
.card-tools { display: flex; gap: 2px; margin-left: -6px; }
.quiet { display: inline-flex; align-items: center; gap: 4px; font: inherit; font-size: 12px; padding: 5px 6px; border: 0; border-radius: 6px; background: none; color: var(--orca-muted-foreground); cursor: pointer; }
.quiet:hover { background: var(--orca-accent); color: var(--orca-foreground); }
.card-more { font-size: 12.5px; border-top: 1px solid var(--bt-line); padding-top: 9px; margin-top: 6px; }
.card-more .more-ask { font-weight: 600; margin-top: 10px; }
.text p, .text ul { margin: 0 0 8px; }
.text ul { padding-left: 17px; }
.text li { margin: 2px 0; }
.text .ref, .card-gist .ref { font-weight: 600; border-bottom: 1px dotted currentColor; }
.text code, .options code, .card-gist code { font: 11.5px var(--orca-font-mono, ui-monospace, Menlo, monospace); background: var(--orca-muted); border-radius: 4px; padding: 0 4px; }
.card .card-note { margin: 6px 0 0; }
.open-item { display: inline-flex; align-items: center; justify-content: center; gap: 6px; font: inherit; font-weight: 600; border: 1px solid var(--bt-line); background: var(--orca-secondary); color: var(--orca-secondary-foreground); cursor: pointer; }
.open-item:hover:not(:disabled) { background: var(--orca-primary); color: var(--orca-primary-foreground, var(--orca-background)); }
.open-item:disabled { opacity: .6; cursor: default; }
.card-feet { display: flex; border-top: 1px solid var(--bt-line); }
.open-item.foot { flex: 1; height: 36px; border-width: 0; }
.open-item.foot + .open-item.foot { border-left-width: 1px; }
.bt .open-item.foot:focus-visible { outline-offset: -3px; }
.open-item.inline { font-size: 12px; height: 26px; padding: 0 10px; border-radius: var(--orca-radius, 6px); }
.chat-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin-top: 6px; }
.chat-error { font-size: 12px; color: var(--bt-red); }
.bot-counts { display: flex; flex-wrap: wrap; gap: 5px; margin: 2px 0 10px; }
.count-chip { font: inherit; font-size: 11px; border: 1px solid var(--orca-border); border-radius: 999px; padding: 1px 8px; background: transparent; color: var(--orca-foreground); cursor: pointer; }
.count-chip:hover { background: var(--orca-accent); }
.count-chip b { color: var(--bt-amber); }
.count-chip[aria-pressed="true"] { background: var(--orca-foreground); color: var(--orca-background); }
.count-chip[aria-pressed="true"] b { color: inherit; }
.kvs { margin: 8px 0; }
.kv { display: grid; grid-template-columns: 96px 1fr; gap: 6px; font-size: 12px; padding: 2px 0; }
.kv > span { color: var(--orca-muted-foreground); }
.kv > b { font-weight: 500; }
.trace-title { font-size: 14px; margin: 6px 0; }
.pick-head { display: flex; align-items: center; gap: 8px; }
.pick-head .btn, .pick-head .open-item { flex: none; }
.pick-note { margin: 6px 0 0; }
@media (max-width: 440px) {
  .pick-head { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 0 8px; }
  .pick-head h2 { grid-area: 1 / 1; overflow-wrap: anywhere; }
  .pick-head .muted { grid-area: 2 / 1; }
  .pick-head button { grid-row: 1 / span 2; }
}
.pick-head h2 { margin: 0; flex: 0 1 auto; }
.pick-head .muted { flex: 1; font-size: 12px; }
.worked { margin: 6px 0 0; }
.idle-note { margin: 6px 0 0; font-weight: 600; color: var(--bt-amber); }
.pick { border-top: 2px solid var(--orca-primary); padding-top: 8px; }
.graph-wrap { overflow-x: auto; margin: 0 -12px; }
.key-badge { display: inline-block; min-width: 14px; height: 14px; line-height: 14px; border-radius: 7px; background: #f59e0b; color: #1f1300; font-weight: 700; text-align: center; font-size: 10px; }
.key-badge.soft { background: var(--bt-soft); color: var(--bt-soft-ink); }
.key-badge.blank { min-width: 11px; width: 11px; height: 11px; border-radius: 50%; }
.key-badge.blank.soft { margin: 0 1.5px; box-shadow: 0 0 0 1.5px var(--orca-background); }
.key-ring { display: inline-block; width: 9px; height: 9px; border-radius: 50%; border: 2px solid #ef4444; vertical-align: -1px; }
.key-ring.idle { border-color: #f59e0b; }
.key-stuck { display: inline-block; vertical-align: -2px; }
.key-live { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: #22c55e; vertical-align: 1px; }
.key-live.chat { width: 3.2px; height: 3.2px; border: 1.4px solid var(--bt-green); background: none; }
.key-dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; vertical-align: -1px; }
.mac-0 { --bt-server: #14b8a6; }
.mac-1 { --bt-server: #3b82f6; }
.mac-2 { --bt-server: #a855f7; }
.mac-3 { --bt-server: #f97316; }
.mac-4 { --bt-server: #ec4899; }
.mac-5 { --bt-server: #a16207; }
.mac-6 { --bt-server: #94a3b8; }
.key-dot, .bar i, .bt-graph .node-dot { background: var(--bt-server); fill: var(--bt-server); }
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
.bt-graph .idle-ring { fill: none; stroke: #f59e0b; stroke-width: 2.5; }
.bt-graph .badge { fill: #f59e0b; stroke: var(--orca-background); stroke-width: 1.5; }
.bt-graph .badge-count { fill: #1f1300; font-size: 10px; font-weight: 700; text-anchor: middle; pointer-events: none; }
.bt-graph .badge.middle { stroke: none; }
.bt-graph .badge.soft { fill: var(--bt-soft); }
.bt-graph .badge-count.soft { fill: var(--bt-soft-ink); }
.bt-graph .badge-count.middle { font-size: 8.5px; }
.bt-graph .badge-count.long { font-size: 7.5px; }
.bt-graph .live-dot { fill: #22c55e; }
.bt-graph .live-ring { fill: var(--orca-background); stroke: var(--bt-green); stroke-width: 1.4; }
.bt-graph .live-more { fill: #22c55e; font-size: 9px; }
.bt-graph .outside { opacity: .55; }
.bt-graph .quiet { opacity: .45; }
.bt-graph .node-hit { fill: transparent; }
.bt-graph .leader { fill: none; stroke: var(--orca-muted-foreground); stroke-width: 1; opacity: .6; }
.bt-graph .node, .bt-graph .edge { transition: opacity .12s; }
.bt-graph .edge { cursor: pointer; color: var(--orca-foreground); }
.bt-graph .edge.needs-you { color: #f59e0b; }
.bt-graph .edge-line { fill: none; stroke: currentColor; }
.bt-graph .edge-tip { fill: currentColor; }
.bt-graph .needs-you .edge-line { stroke-dasharray: 5 4; }
.bt .bright { opacity: .95; }
.bt .medium { opacity: .5; }
.bt .faint { opacity: .2; }
.bt-graph .edge:is(.near, :hover, :focus-visible) { color: #6366f1; opacity: 1; }
.bt-graph .faint:not(.near, :hover, :focus-visible) .edge-count { display: none; }
.bt-graph.focus .edge:not(.near, :hover, :focus-visible) { opacity: .05; }
.bt-graph.focus .node:not(.near) { opacity: .15; }
.bt-graph .edge-hit { fill: none; stroke: transparent; pointer-events: stroke; }
.bt-graph .edge-count { font-size: 10px; fill: var(--orca-foreground); text-anchor: middle; paint-order: stroke; stroke: var(--orca-background); stroke-width: 3px; pointer-events: none; }
.bt-graph .edge:focus-visible { outline: none; }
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
@media (prefers-reduced-motion: reduce) { .icon.down, .bt-graph .node, .bt-graph .edge { transition: none; } }
${LAYOUT_CSS}${TIMELINE_CSS}${LIVE_CSS}${METRICS_CSS}${ANALYZE_CSS}${DEVICES_CSS}${NEWS_CSS}${QUIET_CSS}`
