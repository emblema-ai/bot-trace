// The Bot Trace panel: an HTML page Orca draws in the sidebar, so the graph can be an inline SVG.
// It only asks this plugin's own worker for data (`trace.list`, `trace.detail`, `trace.refresh`,
// and `metrics.get` and `metrics.refresh` while the Metrics tab shows) and, when the user presses
// Open item, to open an item in Orca (`item.open`); it keeps its tab, filters and selection in the
// plugin's storage. Everything it shows is built by the pure functions in view.ts, metrics-view.ts
// and graph.ts; this file puts the HTML on the page and turns clicks into state.
import './protocol'
import type { TraceDetail } from './model'
import type { ListAnswer, MetricsStatus } from './protocol'
import { ALL, normalizeSnapshot } from './snapshot'
import { readMetrics, readSnapshot } from './store'
import { edgeId } from './graph'
import { NO_METRICS, type MetricsState } from './metrics-view'
import { DEFAULT_UI, PAGE, PANEL_CSS, normalizeUi, renderApp, selectionAfterFilter, type OpenState, type UiState } from './view'

const UI_KEY = 'ui'
const TIMEOUT = { timeoutMs: 120_000 }
/** How long "Opened item 41 of Release Desk." stays under an item. */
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
/** The cards folded open; forgotten when the panel closes. */
const folds = new Set<string>()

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

function render(): void {
  width = pageWidth()
  const focused = focusedControl()
  try {
    root.innerHTML = renderApp({ answer, busy, requestError, detail, ui, now: Date.now(), width, earlier, opens, folds, metrics })
  } catch (err) {
    // Never a blank panel: say what failed and keep Refresh, which asks the worker anew.
    const text = message(err).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
    root.innerHTML =
      `<div class="bt"><div class="title-row"><h1>Bot Trace</h1><span class="muted"></span>` +
      `<button class="btn" data-action="refresh">Refresh</button></div>` +
      `<div class="callout danger">Bot Trace could not draw this list: ${text}</div></div>`
  }
  if (focused) root.querySelector<HTMLElement>(focused)?.focus({ preventScroll: true })
}

/** The worker's answer, with its snapshot checked: an old or broken one counts as none. */
function checked(next: ListAnswer): ListAnswer {
  const value = next && typeof next === 'object' ? next : { snapshot: null, refreshing: false, error: null }
  return {
    snapshot: normalizeSnapshot(value.snapshot),
    refreshing: value.refreshing === true,
    error: typeof value.error === 'string' ? value.error : null
  }
}

let saving: ReturnType<typeof setTimeout> | null = null
function update(next: Partial<UiState>): void {
  ui = { ...ui, ...next }
  render()
  if (saving) clearTimeout(saving)
  saving = setTimeout(() => {
    saving = null
    void orca.storage.set(UI_KEY, ui).catch(() => undefined)
  }, 300)
}

async function loadList(refresh = false): Promise<void> {
  busy = true
  render()
  try {
    answer = checked(refresh ? await orca.plugin.request('trace.refresh', undefined, TIMEOUT) : await orca.plugin.request('trace.list', undefined, TIMEOUT))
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

/** The rows as the worker stored them, when they are not the ones shown. */
async function takeMetrics(status: MetricsStatus): Promise<void> {
  if (status.readAt !== null && status.readAt !== metrics.data?.readAt) metrics = { ...metrics, data: (await readMetrics(orca.storage)) ?? metrics.data }
  metrics = { ...metrics, reading: status.reading, error: status.error }
}

/** Shows the last numbers at once and has the worker read the history when they are old, or now. */
async function loadMetrics(refresh = false): Promise<void> {
  if (refresh) metrics = { ...metrics, reading: true }
  render()
  try {
    if (!metrics.data) {
      metrics = { ...metrics, data: await readMetrics(orca.storage) }
      if (metrics.data) render()
    }
    const ask = refresh ? orca.plugin.request('metrics.refresh', undefined, TIMEOUT) : orca.plugin.request('metrics.get', undefined, TIMEOUT)
    await takeMetrics(await ask)
  } catch (err) {
    metrics = { ...metrics, reading: false, error: message(err) }
  }
  render()
}

async function loadDetail(id: string): Promise<void> {
  try {
    const d = await orca.plugin.request('trace.detail', { id }, TIMEOUT)
    if (ui.trace === id) detail = d
  } catch (err) {
    requestError = message(err)
    if (ui.trace === id) detail = null
  }
  render()
}

/** Open item: the worker checks the item is still in Needs you and opens Orca's link to it. */
async function openItem(key: string): Promise<void> {
  if (!key || opens[key]?.state === 'opening') return
  opens = { ...opens, [key]: { state: 'opening' } }
  render()
  let next: OpenState
  try {
    const result = await orca.plugin.request('item.open', { key }, { timeoutMs: 30_000 })
    next = result.ok ? { state: 'opened', bot: result.bot, number: result.number } : { state: 'failed', error: result.error }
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

function openTrace(id: string): void {
  detail = undefined
  earlier = 0
  update({ trace: id })
  void loadDetail(id)
}

function select(kind: 'node' | 'edge', id: string): void {
  const same = ui.selection?.kind === kind && ui.selection.id === id
  // An arrow and its reverse show the same messages: either one selects the pair.
  const reverse = kind === 'edge' && ui.selection?.kind === 'edge' && ui.selection.id === edgeId(...(id.split('→').reverse() as [string, string]))
  update({ selection: same || reverse ? null : { kind, id } })
}

/** A pair of the Metrics tab, on the graph with its messages. */
function showPair(id: string): void {
  update({ tab: 'graph', trace: null, selection: { kind: 'edge', id } })
  root.querySelector('.pick')?.scrollIntoView({ block: 'nearest' })
}

function showTab(tab: UiState['tab']): void {
  update({ tab, trace: null })
  if (tab === 'metrics') void loadMetrics()
}

/** Folds a card open or shut. Shutting a long one keeps its top in view. */
function toggleFold(key: string): void {
  const open = !folds.delete(key)
  if (open) folds.add(key)
  render()
  if (open) return
  const card = root.querySelector(`[data-action="fold"][data-key="${CSS.escape(key)}"]`)?.closest('li')
  if (card && card.getBoundingClientRect().top < 0) card.scrollIntoView({ block: 'start' })
}

/** Goes to the Stuck or Waiting on you list, which a selected bot or arrow hides. */
function jump(name: string): void {
  const find = () => root.querySelector(`[data-section="${CSS.escape(name)}"]`)
  if (!find()) update({ selection: null })
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  find()?.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' })
}

root.addEventListener('click', (event) => {
  const target = event.target as Element | null
  const el = target?.closest('[data-action],[data-tab],[data-jump],[data-node],[data-edge],[data-pair],[data-trace],[data-bot]')
  if (!el || el.tagName === 'INPUT') return
  const data = (el as HTMLElement | SVGElement).dataset
  if (data.action === 'refresh') void (onMetrics() ? loadMetrics(true) : loadList(true))
  else if (data.action === 'open-item') void openItem(data.key ?? '')
  else if (data.action === 'fold') toggleFold(data.key ?? '')
  else if (data.action === 'back') update({ trace: null })
  else if (data.action === 'clear-selection') update({ selection: null })
  else if (data.action === 'earlier') {
    earlier += PAGE
    render()
  } else if (data.tab === 'graph' || data.tab === 'ball' || data.tab === 'metrics') showTab(data.tab)
  else if (data.jump !== undefined) jump(data.jump)
  else if (data.node !== undefined) select('node', data.node)
  else if (data.edge !== undefined) select('edge', data.edge)
  else if (data.pair !== undefined) showPair(data.pair)
  else if (data.trace !== undefined) openTrace(data.trace)
  else if (data.bot !== undefined) update({ bot: data.bot === ui.bot ? ALL : data.bot, selection: null })
})

root.addEventListener('keydown', (event) => {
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
  const filter = el.dataset.filter
  if (filter === 'mac' || filter === 'bot') update({ [filter]: el.value, selection: null })
  else if (filter === 'window') update({ window: el.value === '7d' ? '7d' : '24h' })
})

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

// After each pass: reload what changed, or only move "read … ago" on (unless the last reload
// failed, so what is shown may be old).
orca.plugin.on('trace.updated', (event) => {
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
  return document.visibilityState === 'visible' && root.getBoundingClientRect().width > 0
}
function reportSeen(always = false): void {
  const now = showing()
  if (!always && now === shown) return
  shown = now
  void orca.plugin.request('panel.seen', { visible: now }, { timeoutMs: 10_000 }).catch(() => undefined)
}
setInterval(() => reportSeen(showing()), SEEN_EVERY_MS)
document.addEventListener('visibilitychange', () => reportSeen())
if (typeof ResizeObserver === 'function') new ResizeObserver(() => reportSeen()).observe(root)

async function start(): Promise<void> {
  try {
    ui = normalizeUi(await orca.storage.get(UI_KEY))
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
  await loadList()
}

void start()
