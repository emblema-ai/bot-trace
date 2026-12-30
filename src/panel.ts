// The Bot Trace panel: an HTML page Orca draws in the sidebar, so the graph can be an inline SVG.
// It only asks this plugin's own worker for data (`trace.list`, `trace.detail`, `trace.refresh`,
// `metrics.get`, `metrics.refresh`, `metrics.data` and `github.get` while the Metrics tab shows, and `timeline.get` while the Timeline does; what is long comes in
// pieces, `answer.piece`) and, when the user presses
// the button for it, to open an item or a bot in Orca (`item.open`, `bot.open`) or to send the numbers to a new chat or
// to a bot (`analyze.send`), or to switch on or off that the worker asks GitHub (`github.turn`); it keeps its tab, filters and selection in the plugin's storage.
// Everything it shows is built by the pure functions in view.ts, timeline-view.ts, metrics-view.ts, analyze-view.ts, news-view.ts
// and graph.ts; this file puts the HTML on the page and turns clicks into state.
import './protocol'
import { analysisData, analysisText, type AnalysisData } from './analyze'
import { NO_ANALYSIS, PROMPTS, type AnalyzeState, type Picked } from './analyze-view'
import { DEVICE_FOLDS } from './devices-view'
import { mergedFor, type GitHubStatus } from './merged'
import type { TraceDetail } from './model'
import { normalizeMetrics } from './metrics'
import { VERSION, isNewer } from './news'
import { openAtFirst } from './news-view'
import { canSend, unpack, type Packed } from './pieces'
import type { ListAnswer, MetricsStatus, PackedList } from './protocol'
import type { HomeChat, SendRequest, SendTargets } from './send'
import { ALL, normalizeSnapshot } from './snapshot'
import { readMetrics, readSnapshot } from './store'
import { edgeId, standsOut } from './graph'
import { NO_METRICS, pickedOnly, reportFor, type MetricsState } from './metrics-view'
import { isLayout } from './layouts'
import { normalizeTimeline } from './timeline'
import { NO_TIMELINE, TIMELINE_FOLDS, isTimelineHours, type TimelineState } from './timeline-view'
import { WHATS, WHY, standsStill } from './waits'
import { keepRing } from './ring'
import { DEFAULT_UI, PAGE, PANEL_CSS, filtersOf, isTab, normalizeUi, renderApp, selectionAfterFilter, showingBot, tabAfter, type OpenState, type UiState } from './view'

const UI_KEY = 'ui'
const TIMEOUT = { timeoutMs: 120_000 }
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone
/** How long "Opened item 41 of Release Desk." stays beside its button. */
const OPENED_NOTE_MS = 30_000
/** While it shows, the panel tells the worker this often, so the worker reads more. */
const SEEN_EVERY_MS = 30_000

let ui: UiState = { ...DEFAULT_UI }
let answer: ListAnswer | null = null
let busy = false
let requestError: string | null = null
let detail: TraceDetail | null | undefined = undefined
let earlier = 0
let width = 0
let opens: Record<string, OpenState> = {}
let metrics: MetricsState = NO_METRICS
let timeline: TimelineState = NO_TIMELINE
let analyze: AnalyzeState = NO_ANALYSIS
/** The numbers the preview shows, so that what is sent is what the user saw. */
let analysis: AnalysisData | null = null
/** A redraw waits for the user to finish typing. */
let late = false
/** The bot whose lines stand out for now: the one under the pointer, or else under the keyboard. */
let pointedAt: string | null = null
let tabbedTo: string | null = null
/** The page is being drawn anew: focus lost and given back meanwhile is not the user's. */
let drawing = false
/** The cards folded open; forgotten when the panel closes. */
const folds = new Set<string>()
/** The device in the large card of the Devices tab, forgotten too. Null: the one that should take the next worker. */
let device: string | null = null
/** While the user is in What's new: up to which version they knew it before, so that the marks stay until they leave. */
let newsSince: string | null = null

const style = document.createElement('style')
style.textContent = PANEL_CSS
document.head.appendChild(style)
const root = document.createElement('div')
document.body.appendChild(root)

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** The width the graph may use: the panel's own box (its padding is bled into by the graph). */
function pageWidth(): number {
  return Math.round(root.getBoundingClientRect().width) || document.documentElement.clientWidth || window.innerWidth || 360
}

/** Finds the focused control again after the page is drawn anew: its tag and data attributes. */
function focusedControl(): string | null {
  const el = document.activeElement
  if (!el || !root.contains(el)) return null
  const data = Array.from(el.attributes).filter((a) => a.name.startsWith('data-'))
  return data.length > 0 ? el.tagName.toLowerCase() + data.map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join('') : null
}

/** Where the focus goes when the small line of this device is gone: a new order has put it into the large card, or
 * among those that are folded away. */
function placeOf(device: string | undefined): HTMLElement | null {
  if (device === undefined) return null
  const name = root.querySelector<HTMLElement>('[data-spot]')
  return name?.textContent === device ? name : root.querySelector<HTMLElement>(`[data-key="${DEVICE_FOLDS.rest}"]`)
}

/** Where the focus goes when a bot has left the Circle or come back into it: to its name under the Circle or its dot
 * in it, or to the line that has the names while they are closed. */
function placeOfBot(bot: string | undefined): HTMLElement | null {
  if (bot === undefined) return null
  return root.querySelector<HTMLElement>(`[data-node="${CSS.escape(bot)}"]`) ?? root.querySelector<HTMLElement>('[data-action="quiet-bots"]')
}

/** The user is typing in the prompt: a redraw would take their cursor and their undo. */
function typing(): boolean {
  const el = document.activeElement
  return el instanceof HTMLTextAreaElement && root.contains(el) && !el.readOnly
}

/** How far the boxes that scroll by themselves are scrolled, by their name. */
const scrolled = () => new Map(Array.from(root.querySelectorAll<HTMLElement>('[data-scroll]'), (el) => [el.dataset.scroll, [el.scrollTop, el.style.height] as const]))

/** The panel has a size: Orca shows it, also while its window is behind another one. */
const isOpen = () => root.getBoundingClientRect().width > 0

/** What is new is known in this version, and stays so if an older one is installed again. */
const knowNews = (): Partial<UiState> => ({ known: isNewer(ui.known, VERSION) ? ui.known : VERSION })

/**
 * Who comes to What's new, in whatever way, has read it; and the visit ends when they go to another tab or close the
 * panel. A panel that starts on that tab while nobody can see it waits with this, or an update would pass unnoticed.
 */
function visitNews(): void {
  if (ui.tab !== 'news' || ui.trace || !isOpen()) newsSince = null
  else if (newsSince === null && showing()) {
    newsSince = ui.known
    for (const key of openAtFirst(newsSince)) folds.add(key)
    ui = { ...ui, ...knowNews() }
    save()
  }
}

function render(): void {
  late = typing()
  if (late) return
  visitNews()
  width = pageWidth()
  if (answer?.snapshot) {
    const ring = keepRing(answer.snapshot, ui.ring, Date.now())
    if (ring !== ui.ring) {
      ui = { ...ui, ring }
      save()
    }
  }
  const focused = focusedControl()
  const { device: line, node: bot } = focused ? (document.activeElement as HTMLElement).dataset : ({} as DOMStringMap)
  const boxes = scrolled()
  drawing = true
  try {
    const { data } = metrics
    const f = filtersOf(ui)
    const only = data ? pickedOnly(data, f) : null
    analysis = analyze.step === 'preview' && data && only ? analysisData(reportFor(data, f, TIME_ZONE), only, mergedFor(metrics.github, f.window, only.server !== null || only.bot !== null)) : null
    root.innerHTML = renderApp({ answer, busy, requestError, detail, ui, now: Date.now(), width, earlier, opens, folds, device, newsSince, metrics, timeline, analyze, analysis, timeZone: TIME_ZONE })
  } catch (err) {
    // Never a blank panel: say what failed and keep Refresh, which asks the worker anew.
    const text = message(err).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
    root.innerHTML =
      `<div class="bt"><div class="title-row"><h1>Bot Trace</h1><span class="muted"></span>` +
      `<button class="btn" data-action="refresh">Refresh</button></div>` +
      `<div class="callout danger">Bot Trace could not draw this list: ${text}</div></div>`
  }
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-scroll]'))) {
    const [top, height] = boxes.get(el.dataset.scroll) ?? [0, '']
    el.style.height = height
    el.scrollTop = top
  }
  const again = focused ? (root.querySelector<HTMLElement>(focused) ?? placeOf(line) ?? placeOfBot(bot)) : null
  again?.focus({ preventScroll: true })
  if (!again) tabbedTo = null
  drawing = false
  if (pointedAt !== null || tabbedTo !== null) standOut()
}

/**
 * Lights the lines of the bot under the pointer or the keyboard as a click on it would, by classes
 * on the graph as it is, so that nothing is drawn anew; without one, what is selected again.
 */
function standOut(): void {
  const svg = root.querySelector('.bt-graph')
  if (!svg) return
  const lines = Array.from(svg.querySelectorAll<SVGElement>('[data-edge]'))
  const bots = Array.from(svg.querySelectorAll<SVGElement>('[data-node]'))
  const graph = {
    nodes: bots.map((el) => ({ id: el.dataset.node ?? '' })),
    edges: lines.map((el) => ({ id: el.dataset.edge ?? '', from: el.dataset.from ?? '', to: el.dataset.to ?? '' }))
  }
  const of = (id: string | null) => standsOut(graph, id === null ? null : { kind: 'node', id })
  const near = of(pointedAt) ?? of(tabbedTo) ?? standsOut(graph, ui.selection)
  svg.classList.toggle('focus', near !== null)
  for (const el of lines) el.classList.toggle('near', near?.edges.has(el.dataset.edge ?? '') ?? false)
  for (const el of bots) el.classList.toggle('near', near?.nodes.has(el.dataset.node ?? '') ?? false)
}

/** Something the worker packed, whole. Its pieces are asked for one after the other: Orca takes only so many
 * messages of a panel at a time. */
const whole = (packed: Packed): Promise<unknown> => unpack(packed, (of) => orca.plugin.request('answer.piece', of, TIMEOUT))

/** The worker's answer, with its snapshot checked: an old or broken one counts as none. */
async function checked(next: PackedList): Promise<ListAnswer> {
  const value = next && typeof next === 'object' ? next : { snapshot: null, refreshing: false, error: null }
  return {
    snapshot: value.snapshot && normalizeSnapshot(await whole(value.snapshot)),
    refreshing: value.refreshing === true,
    error: typeof value.error === 'string' ? value.error : null,
    nowFile: typeof value.nowFile === 'string' ? value.nowFile : null
  }
}

let saving: ReturnType<typeof setTimeout> | null = null
function update(next: Partial<UiState>): void {
  ui = { ...ui, ...next }
  render()
  save()
}

/** Keeps the tab, the filters, the layout and the selection for the next time the panel opens. */
function save(): void {
  if (saving) clearTimeout(saving)
  saving = setTimeout(() => {
    saving = null
    void orca.storage.set(UI_KEY, ui).catch(() => undefined)
  }, 300)
}

let asked = 0
let shownAnswer = 0
async function loadList(refresh = false): Promise<void> {
  const mine = ++asked
  busy = true
  render()
  try {
    const next = await checked(refresh ? await orca.plugin.request('trace.refresh', undefined, TIMEOUT) : await orca.plugin.request('trace.list', undefined, TIMEOUT))
    // A long one can arrive after the answer to a later question: that one is newer.
    if (mine < shownAnswer) return
    shownAnswer = mine
    answer = next
    requestError = null
    const snap = answer.snapshot
    if (snap && ui.selection) {
      const kept = selectionAfterFilter(snap, ui, Date.now())
      if (!kept) ui = { ...ui, selection: null }
    }
  } catch (err) {
    requestError = message(err)
  } finally {
    busy = false
    render()
  }
}

const onMetrics = () => ui.tab === 'metrics' && !ui.trace

/** The rows as they were stored. It waits before it takes `metrics`, as other answers may change that meanwhile. */
async function readRows(): Promise<void> {
  const data = await readMetrics(orca.storage)
  if (data) metrics = { ...metrics, data }
}

/** Where the numbers stand, and the numbers themselves when they are not the ones shown. */
async function takeMetrics({ readAt, reading, error }: MetricsStatus): Promise<void> {
  try {
    const packed = readAt !== null && readAt !== metrics.data?.readAt ? await orca.plugin.request('metrics.data', undefined, TIMEOUT) : null
    const data = packed && normalizeMetrics(await whole(packed))
    metrics = { ...metrics, data: data ?? metrics.data, reading, error }
  } catch (err) {
    metrics = { ...metrics, reading, error: message(err) }
  }
}

/** Shows the last numbers at once and has the worker read the history when they are old, or now. */
async function loadMetrics(refresh = false): Promise<void> {
  void loadGitHub(() => orca.plugin.request('github.get', undefined, TIMEOUT))
  if (refresh) metrics = { ...metrics, reading: true }
  render()
  try {
    if (!metrics.data) {
      await readRows()
      if (metrics.data) render()
    }
    const ask = refresh ? orca.plugin.request('metrics.refresh', undefined, TIMEOUT) : orca.plugin.request('metrics.get', undefined, TIMEOUT)
    await takeMetrics(await ask)
  } catch (err) {
    metrics = { ...metrics, reading: false, error: message(err) }
  }
  render()
}

/** The pull requests and commits stand on their own: nothing waits for them, and without an answer what shows
 * stays. */
async function loadGitHub(ask: () => Promise<GitHubStatus>): Promise<void> {
  try {
    const github = await ask()
    metrics = { ...metrics, github }
  } catch {
    return
  }
  if (onMetrics()) render()
}

/** Switches them on or off. The button that had the focus is gone then: the other one gets it. */
async function turnGitHub(on: boolean): Promise<void> {
  await loadGitHub(() => orca.plugin.request('github.turn', { on }, TIMEOUT))
  if (document.activeElement === document.body) root.querySelector<HTMLElement>('[data-action="github"]')?.focus({ preventScroll: true })
}

const onTimeline = () => ui.tab === 'timeline' && !ui.trace

/** What the worker recorded, for the period that shows. It reads nothing for this. */
async function loadTimeline(): Promise<void> {
  const { hours } = ui
  try {
    const packed = await orca.plugin.request('timeline.get', { hours }, TIMEOUT)
    const data = packed && normalizeTimeline(await whole(packed))
    // The user may have picked another period meanwhile, which has its own answer.
    if (hours === ui.hours) timeline = { ...timeline, data, error: null }
  } catch (err) {
    timeline = { ...timeline, error: message(err) }
  }
  if (onTimeline()) render()
}

async function loadDetail(id: string): Promise<void> {
  try {
    const packed = await orca.plugin.request('trace.detail', { id }, TIMEOUT)
    const d = packed && ((await whole(packed)) as TraceDetail)
    if (ui.trace === id) detail = d
  } catch (err) {
    requestError = message(err)
    if (ui.trace === id) detail = null
  }
  render()
}

/** Open item: the worker checks that the item is still open and opens Orca's link to it. `row` names the
 * button, where several open the same item. */
const openItem = ({ key = '', row = key }: DOMStringMap) =>
  open(row, async () => {
    const result = await orca.plugin.request('item.open', { key }, { timeoutMs: 30_000 })
    return result.ok ? { state: 'opened', bot: result.bot, number: result.number } : { state: 'failed', error: result.error }
  })

/** Open chat: the worker finds the bot's id among the bots it read and opens Orca's link to it. */
const openChat = ({ key = '', server = '', name = '' }: DOMStringMap) =>
  open(key, async () => {
    const result = await orca.plugin.request('bot.open', { server, bot: name }, { timeoutMs: 30_000 })
    return result.ok ? { state: 'opened', bot: name, number: null } : { state: 'failed', error: result.error }
  })

/** Shows beside the button named `key` that it is opening, and then what came of it. */
async function open(key: string, ask: () => Promise<OpenState>): Promise<void> {
  if (!key || opens[key]?.state === 'opening') return
  opens = { ...opens, [key]: { state: 'opening' } }
  render()
  let next: OpenState
  try {
    next = await ask()
  } catch (err) {
    next = { state: 'failed', error: message(err) }
  }
  opens = { ...opens, [key]: next }
  render()
  if (next.state === 'opened')
    setTimeout(() => {
      if (opens[key] !== next) return
      const { [key]: _done, ...rest } = opens
      opens = rest
      render()
    }, OPENED_NOTE_MS)
}

function setAnalyze(next: Partial<AnalyzeState>): void {
  analyze = { ...analyze, ...next }
  render()
}

const menuOpen = () => analyze.step === 'menu'

/** Opens or shuts the menu; opening it asks Orca for the agent, the workspaces and the bots. */
async function toggleAnalyzeMenu(): Promise<void> {
  if (menuOpen()) return setAnalyze({ step: 'shut' })
  if (analyze.send?.state === 'sending') return
  setAnalyze({ step: 'menu', targets: null, send: null })
  let targets: SendTargets
  try {
    targets = await orca.plugin.request('analyze.targets', undefined, TIMEOUT)
  } catch (err) {
    targets = { chat: { agent: null, workspaces: [], error: message(err) }, servers: [], unread: [] }
  }
  // The user may have shut the menu meanwhile.
  if (menuOpen()) setAnalyze({ targets, workspace: targets.chat.workspaces[0]?.id ?? null })
}

/** Shows what would go to the one picked; for a bot it also asks Orca for the bot's Home Chat. */
async function showAnalyzePreview(to: Picked): Promise<void> {
  setAnalyze({ step: 'preview', to, home: null, send: null, opened: null })
  const card = root.querySelector<HTMLElement>('.analyze-card')
  card?.focus({ preventScroll: true })
  card?.scrollIntoView({ block: 'nearest' })
  if (to.kind === 'chat') return
  let home: HomeChat
  try {
    home = await orca.plugin.request('analyze.bot', { server: to.server, bot: to.bot }, TIMEOUT)
  } catch (err) {
    home = { ok: false, error: message(err) }
  }
  // The user may have picked another one meanwhile.
  if (analyze.to === to) setAnalyze({ home })
}

/** Sends what the preview shows: only from a click on the button, and once. */
async function sendAnalysis(): Promise<void> {
  const { targets, to, home, workspace, prompts, show, send } = analyze
  if (send?.state === 'sending' || !analysis) return
  const where = targets?.chat.workspaces.find((w) => w.id === workspace)?.name ?? ''
  let address: SendRequest['to']
  if (to.kind === 'bot') {
    if (!home?.ok) return
    address = { ...to, chat: home.chat }
  } else {
    const agent = targets?.chat.agent?.id
    if (!agent || !workspace || !where) return
    address = { kind: 'chat', agent, workspace, show }
  }
  const text = analysisText(prompts[to.kind], analysis)
  // Orca would not take it from the panel, so nothing would be sent.
  if (!canSend(text)) return setAnalyze({ send: { state: 'failed', error: 'The prompt is too long.', where }, opened: null })
  const request: SendRequest = { id: crypto.randomUUID(), to: address, text }
  setAnalyze({ send: { state: 'sending' }, opened: null })
  let next: AnalyzeState['send']
  try {
    next = { ...(await orca.plugin.request('analyze.send', request, TIMEOUT)), where }
  } catch (err) {
    // The worker did not answer, but it may have sent it.
    next = { state: 'unknown', error: message(err), where }
  }
  setAnalyze({ send: next })
}

/** Has Orca show the bot that got the numbers. */
async function showAnalyzedBot(): Promise<void> {
  const { to, opened } = analyze
  if (to.kind !== 'bot' || opened?.state === 'opening') return
  setAnalyze({ opened: { state: 'opening' } })
  let next: AnalyzeState['opened']
  try {
    const result = await orca.plugin.request('analyze.open', { server: to.server, bot: to.bot }, { timeoutMs: 30_000 })
    next = result.ok ? { state: 'asked' } : { state: 'failed', error: result.error }
  } catch (err) {
    next = { state: 'failed', error: message(err) }
  }
  if (analyze.to === to) setAnalyze({ opened: next })
}

function openTrace(id: string): void {
  detail = undefined
  earlier = 0
  update({ trace: id })
  void loadDetail(id)
}

function select(kind: 'node' | 'edge', id: string): void {
  const same = ui.selection?.kind === kind && ui.selection.id === id
  // The Metrics tab, and a selection stored by 0.10.0, may name the pair the other way round.
  const reverse = kind === 'edge' && ui.selection?.kind === 'edge' && ui.selection.id === edgeId(...(id.split('→').reverse() as [string, string]))
  update({ selection: same || reverse ? null : { kind, id } })
}

/**
 * A click on a bot picks it; the second click of a double click opens its chat, as the button in
 * its details does, and leaves it picked, so that what came of it shows there.
 */
let clicked: string | null = null
function clickBot(id: string, clicks: number): void {
  const twice = clicks === 2 && clicked === id
  clicked = id
  if (!twice) return select('node', id)
  if (ui.selection?.kind !== 'node' || ui.selection.id !== id) update({ selection: { kind: 'node', id } })
  const button = root.querySelector<HTMLElement>('.pick-head [data-action="open-chat"]')
  if (button) void openChat(button.dataset)
}

/** A pair of the Metrics tab, on the graph with its messages. */
function showPair(id: string): void {
  update({ tab: 'graph', trace: null, selection: { kind: 'edge', id } })
  root.querySelector('.pick')?.scrollIntoView({ block: 'nearest' })
}

/** A bot named in the Devices tab or in the list of what is live, on the graph with its details: from their
 * top, as the row that was clicked can be far down in a long list. */
function showBot(bot: string): void {
  if (!answer?.snapshot) return
  update(showingBot(answer.snapshot, ui, bot, Date.now()))
  const details = root.querySelector('.pick')
  details?.scrollIntoView({ block: details.getBoundingClientRect().top < 0 ? 'start' : 'nearest' })
}

const listsLive = () => ui.selection?.kind === 'live'
/** What stays when the bots on the graph change: the list of what is live, which follows them. */
const keptSelection = () => (listsLive() ? ui.selection : null)

/** The badge opens the list of what is live, and it or Close shuts it. The badge has the focus then. */
function toggleLive(): void {
  const open = !listsLive()
  update({ selection: open ? { kind: 'live', id: '' } : null })
  if (open) reveal(root.querySelector('.pick'), 'nearest')
  else root.querySelector<HTMLElement>('.marks [data-action="live"]')?.focus({ preventScroll: true })
}

/** Scrolls there, at once for who does not want things to move. */
function reveal(el: Element | null | undefined, block: ScrollLogicalPosition): void {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  el?.scrollIntoView({ block, behavior: calm ? 'auto' : 'smooth' })
}

function showTab(tab: UiState['tab']): void {
  update({ tab, trace: null })
  if (tab === 'metrics') void loadMetrics()
  if (tab === 'timeline') void loadTimeline()
}

/** A bar whose waits show below it, or the reason that the bars are for. */
function pickInTimeline(next: Partial<TimelineState>): void {
  timeline = { ...timeline, ...next }
  render()
}

/** Folds a card open or shut. Shutting a long one keeps its top in view. */
function toggleFold(key: string): void {
  const open = !folds.delete(key)
  if (open) folds.add(key)
  // A reason that is picked shows the workers of that reason alone. Once its line is shut nothing says so any more.
  if (!open && timeline.why !== null && standsStill(timeline.why) && key === TIMELINE_FOLDS.why(WHY[timeline.why].group)) timeline = { ...timeline, why: null }
  render()
  if (open) return
  const card = root.querySelector(`[data-action="fold"][data-key="${CSS.escape(key)}"]`)?.closest('li')
  if (card && card.getBoundingClientRect().top < 0) card.scrollIntoView({ block: 'start' })
}

/** Puts the device of a small line into the large card. The line is gone then, so the card has the focus and is
 * read out. The one that should take the next worker is not kept by its name: another one may take its place. */
function pickDevice(line: HTMLElement): void {
  device = line.querySelector('.mini-next') ? null : (line.dataset.device ?? null)
  render()
  const name = root.querySelector<HTMLElement>('[data-spot]')
  name?.focus({ preventScroll: true })
  reveal(name?.closest('.spot'), 'nearest')
}

/** Copies the command for a bot. Where the page may not write the clipboard, the explanation opens with the
 * command selected, so that it can be copied by hand. */
async function copyCommand(text: string): Promise<void> {
  let says = 'Copied'
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    folds.add(DEVICE_FOLDS.how)
    render()
    const code = root.querySelector('.dev-how code')
    if (code) window.getSelection()?.selectAllChildren(code)
    if (!document.execCommand('copy')) says = 'Selected below'
  }
  const status = root.querySelector('.dev-links [role="status"]')
  if (status) status.textContent = says
}

/** The line after an update leads to What's new, or is closed. Either way it has done its work and is gone, with the
 * button that had the focus: the tab that shows gets it. */
function leaveNewsLine(next: Partial<UiState>): void {
  update(next)
  root.querySelector<HTMLElement>('.tab[aria-selected="true"]')?.focus({ preventScroll: true })
}

/** Goes to the Stuck or Waiting on you list, which a selected bot or line hides. */
function jump(name: string): void {
  const find = () => root.querySelector(`[data-section="${CSS.escape(name)}"]`)
  if (!find()) update({ selection: null })
  reveal(find(), 'start')
}

root.addEventListener('click', (event) => {
  const target = event.target as Element | null
  // A click beside the open menu shuts it.
  if (menuOpen() && !target?.closest('.analyze')) setAnalyze({ step: 'shut' })
  const el = target?.closest('[data-action],[data-tab],[data-jump],[data-node],[data-edge],[data-pair],[data-show-bot],[data-device],[data-trace],[data-bot]')
  if (!el || el.tagName === 'INPUT') return
  const data = (el as HTMLElement | SVGElement).dataset
  if (data.action === 'refresh') void (onMetrics() ? loadMetrics(true) : loadList(true))
  else if (data.action === 'open-item') void openItem(data)
  else if (data.action === 'open-chat') void openChat(data)
  else if (data.action === 'fold') toggleFold(data.key ?? '')
  else if (data.action === 'device-details') update({ deviceDetails: !ui.deviceDetails })
  else if (data.action === 'quiet-bots') update({ quietBots: !ui.quietBots })
  else if (data.action === 'timeline-pick') pickInTimeline({ lane: data.lane === timeline.lane ? null : (data.lane ?? null) })
  else if (data.action === 'timeline-why') pickInTimeline({ why: data.why === timeline.why ? null : (WHATS.find((w) => w === data.why) ?? null) })
  else if (data.action === 'copy') void copyCommand(data.text ?? '')
  else if (data.action === 'news') leaveNewsLine({ tab: 'news' })
  else if (data.action === 'news-close') leaveNewsLine(knowNews())
  else if (data.action === 'github') void turnGitHub(data.on === 'yes')
  else if (data.action === 'analyze') void toggleAnalyzeMenu()
  else if (data.action === 'analyze-chat') void showAnalyzePreview({ kind: 'chat' })
  else if (data.action === 'analyze-bot') void showAnalyzePreview({ kind: 'bot', server: data.server ?? '', bot: data.name ?? '' })
  else if (data.action === 'analyze-close') setAnalyze({ step: 'shut', send: null })
  else if (data.action === 'analyze-reset') setAnalyze({ prompts: { ...analyze.prompts, [analyze.to.kind]: PROMPTS[analyze.to.kind] } })
  else if (data.action === 'analyze-send') void sendAnalysis()
  else if (data.action === 'analyze-show-bot') void showAnalyzedBot()
  else if (data.action === 'back') update({ trace: null })
  else if (data.action === 'clear-selection') update({ selection: null })
  else if (data.action === 'live') toggleLive()
  else if (data.action === 'earlier') {
    earlier += PAGE
    render()
  } else if (isTab(data.tab)) showTab(data.tab)
  else if (data.jump !== undefined) jump(data.jump)
  else if (data.node !== undefined) clickBot(data.node, event.detail)
  else if (data.edge !== undefined) select('edge', data.edge)
  else if (data.pair !== undefined) showPair(data.pair)
  else if (data.showBot !== undefined) showBot(data.showBot)
  else if (data.device !== undefined) pickDevice(el as HTMLElement)
  else if (data.trace !== undefined) openTrace(data.trace)
  else if (data.bot !== undefined) update({ bot: data.bot === ui.bot ? ALL : data.bot, selection: keptSelection() })
})

const botUnder = (target: EventTarget | null) => (target as Element | null)?.closest<SVGElement>('[data-node]')?.dataset.node ?? null
function pointAt(bot: string | null): void {
  if (bot === pointedAt) return
  pointedAt = bot
  standOut()
}
root.addEventListener('pointerover', (event) => pointAt(botUnder(event.target)))
root.addEventListener('pointerleave', () => pointAt(null))
root.addEventListener('focusin', (event) => {
  // A click gives the focus too, but only the keyboard shows it.
  const bot = (event.target as Element).matches(':focus-visible') ? botUnder(event.target) : null
  if (drawing || bot === null) return
  tabbedTo = bot
  // The keyboard goes on from a pointer that only rests.
  pointedAt = null
  standOut()
})
root.addEventListener('focusout', () => {
  if (drawing || tabbedTo === null) return
  tabbedTo = null
  standOut()
})

root.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && menuOpen()) {
    setAnalyze({ step: 'shut' })
    root.querySelector<HTMLElement>('.analyze-open')?.focus()
    return
  }
  const { tab } = (event.target as HTMLElement).dataset
  const to = isTab(tab) ? tabAfter(tab, event.key) : null
  if (to) {
    event.preventDefault()
    root.querySelector<HTMLElement>(`[data-tab="${to}"]`)?.focus()
    return
  }
  if (event.key !== 'Enter' && event.key !== ' ') return
  // A real button inside a clickable row (Open item) handles its own keys.
  if ((event.target as Element | null)?.closest('button, input, select')) return
  const el = (event.target as Element | null)?.closest('[role="button"]')
  if (!el) return
  event.preventDefault()
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
})

root.addEventListener('change', (event) => {
  const el = event.target as HTMLInputElement | HTMLSelectElement
  if (el.dataset.action === 'toggle-status') {
    update({ showStatus: (el as HTMLInputElement).checked })
    return
  }
  if (el.dataset.action === 'timeline-long') return update({ longWaits: (el as HTMLInputElement).checked })
  if (el.dataset.field === 'analyze-workspace') return setAnalyze({ workspace: el.value })
  if (el.dataset.field === 'analyze-show') return setAnalyze({ show: (el as HTMLInputElement).checked })
  const filter = el.dataset.filter
  if (filter === 'mac' || filter === 'bot') update({ [filter]: el.value, selection: keptSelection() })
  else if (filter === 'window') update({ window: el.value === '7d' ? '7d' : '24h' })
  else if (filter === 'hours' && isTimelineHours(Number(el.value))) {
    update({ hours: Number(el.value) as UiState['hours'] })
    void loadTimeline()
  } else if (filter === 'layout' && isLayout(el.value)) update({ layout: el.value })
})

root.addEventListener('input', (event) => {
  const el = event.target as HTMLTextAreaElement
  if (el.dataset.field !== 'analyze-prompt') return
  analyze = { ...analyze, prompts: { ...analyze.prompts, [analyze.to.kind]: el.value } }
  late = true
})

// The redraw that waited while the user typed comes once they leave the prompt. If a press of the
// mouse took them out of it, it comes after that press, or the button under it would be gone.
let pressing = false
const catchUp = () => setTimeout(() => late && !pressing && render(), 0)
root.addEventListener('focusout', catchUp)
window.addEventListener('pointerdown', () => (pressing = true), true)
for (const name of ['pointerup', 'pointercancel'] as const)
  window.addEventListener(name, () => {
    pressing = false
    catchUp()
  }, true)

// `toggle` does not bubble: listen in the capture phase for the legend's <details>.
root.addEventListener(
  'toggle',
  (event) => {
    const el = event.target as HTMLDetailsElement
    if (el.dataset?.legend !== undefined && el.open !== ui.explain) {
      ui = { ...ui, explain: el.open }
      void orca.storage.set(UI_KEY, ui).catch(() => undefined)
    }
  },
  true
)

let resizing: ReturnType<typeof setTimeout> | null = null
window.addEventListener('resize', () => {
  if (resizing) clearTimeout(resizing)
  resizing = setTimeout(() => {
    resizing = null
    if (Math.abs(pageWidth() - width) > 8) render()
  }, 120)
})

// "read 3m ago" and the waiting times move on by themselves. While the Metrics tab shows, the
// worker is asked too: it reads the history anew once the numbers are old.
setInterval(() => (onMetrics() && showing() ? void loadMetrics() : render()), 60_000)

orca.plugin.on('metrics.updated', (status) => {
  if (!status || !onMetrics()) return
  void takeMetrics(status).then(render)
})

orca.plugin.on('github.updated', (status) => {
  if (status) void loadGitHub(async () => status)
})

// After each pass: reload what changed, or only move "read … ago" on (unless the last reload
// failed, so what is shown may be old).
orca.plugin.on('trace.updated', (event) => {
  if (onTimeline()) void loadTimeline()
  const snap = answer?.snapshot
  if (event?.changed === false && snap && answer && !requestError) {
    answer = { ...answer, snapshot: { ...snap, generatedAt: event.generatedAt } }
    render()
    return
  }
  void loadList()
  if (ui.trace) void loadDetail(ui.trace)
})

// The worker reads mail on agent events and items every minute only while the panel shows, so
// say when it shows: every 30 s while it does, and at once when that changes. A panel Orca keeps
// but hides has no size; a hidden window is not visible.
let shown: boolean | null = null
function showing(): boolean {
  return document.visibilityState === 'visible' && isOpen()
}
function reportSeen(always = false): void {
  const now = showing()
  if (!always && now === shown) return
  // Seeing What's new counts, and so does closing it.
  if (now !== shown && ui.tab === 'news') render()
  shown = now
  void orca.plugin.request('panel.seen', { visible: now }, { timeoutMs: 10_000 }).catch(() => undefined)
}
setInterval(() => reportSeen(showing()), SEEN_EVERY_MS)
document.addEventListener('visibilitychange', () => reportSeen())
if (typeof ResizeObserver === 'function') new ResizeObserver(() => reportSeen()).observe(root)

async function start(): Promise<void> {
  try {
    const stored = await orca.storage.get(UI_KEY)
    ui = normalizeUi(stored)
    // From now on it is known which version was here, also if nobody touches anything.
    if ((stored as Partial<UiState> | null)?.known !== ui.known) save()
    // The worker's last snapshot, so the panel does not open blank; null if it is of an older
    // version, half written or unreadable.
    const cached = await readSnapshot(orca.storage)
    if (cached && !answer) answer = { snapshot: cached, refreshing: true, error: null }
  } catch {
    // Storage is a convenience: the worker's answer follows either way.
  }
  render()
  if (ui.trace) void loadDetail(ui.trace)
  if (onMetrics()) void loadMetrics()
  if (onTimeline()) void loadTimeline()
  await loadList()
}

void start()
