// The Metrics tab's HTML: your answers, who gets asked, busiest pairs, items, stuck workers. It
// counts with `buildReport`, as the report command does, so the two cannot disagree; this file only
// says the numbers. Beside each number, in grey, stands the one of the period before.
import { edgeId, esc } from './graph'
import { UNCHANGED_DAYS, buildReport, type MetricsData, type Periods, type Report, type StuckCounts } from './metrics'
import { attr, foldButton, icon, openButton, plural, type OpenState } from './parts'
import { ALL, type Filters } from './snapshot'

/** What the panel knows of the metrics. */
export type MetricsState = {
  data: MetricsData | null
  /** The worker reads the history now. */
  reading: boolean
  error: string | null
}
export const NO_METRICS: MetricsState = { data: null, reading: false, error: null }

/** The hours that count as night, as in the report command. */
export const NIGHT = { from: 23, to: 8 }
/** How many bots and pairs show before the rest unfolds. */
const TOP = 6
const PERIOD: Record<Filters['window'], { days: number; before: string }> = {
  '24h': { days: 1, before: 'the 24 hours before' },
  '7d': { days: 7, before: 'the 7 days before' }
}

// ---------------------------------------------------------------------------------------------
// Words for numbers

/** Minutes, short: "<1m", "4.2m", "18m", "3h 10m", "2d 4h"; a dash when there is no such time. */
export function took(minutes: number | null): string {
  if (minutes === null) return '–'
  if (minutes < 1) return '<1m'
  if (minutes < 10) return `${Number(minutes.toFixed(1))}m`
  const m = Math.round(minutes)
  if (m < 60) return `${m}m`
  const [d, h, rest] = [Math.floor(m / 1440), Math.floor((m % 1440) / 60), m % 60]
  if (d > 0) return h ? `${d}d ${h}h` : `${d}d`
  return rest ? `${h}h ${rest}m` : `${h}h`
}
const percent = (share: number | null) => (share === null ? '–' : `${Math.round(share * 100)}%`)
const was = (text: string) => `<span class="was">was ${esc(text)}</span>`
/** A number with the one of the period before. */
const versus = (now: string, before: string) => `<b>${esc(now)}</b> ${was(before)}`
/** The same inside a sentence. */
const counted = (p: Periods<number>, what: string) => `<b>${p.now}</b> ${esc(what)} <span class="was">(was ${p.before})</span>`
const cell = (now: string, before: string) => `<td class="num">${versus(now, before)}</td>`
const any = (p: Periods<number>) => p.now + p.before > 0

// ---------------------------------------------------------------------------------------------
// The filters

/** The servers and bots the numbers know, and which of them are picked. One picked on another tab
 * that is not among them picks nothing here, and the filter then says so. */
export function metricsFilters(data: MetricsData, f: Filters): { macs: string[]; bots: string[]; mac: string; bot: string } {
  const macs = data.servers.map((s) => s.server)
  const bots = [...new Set([...data.bots.map((b) => b.name), ...data.asks.flatMap((a) => [a.from, a.to])])].sort((a, b) => a.localeCompare(b))
  return { macs, bots, mac: macs.includes(f.mac) ? f.mac : ALL, bot: bots.includes(f.bot) ? f.bot : ALL }
}

/** The last report counted: the panel draws the page anew each minute and on every click. */
let last: { data: MetricsData; key: string; report: Report } | null = null

export function reportFor(data: MetricsData, f: Filters, timeZone: string): Report {
  const { mac, bot } = metricsFilters(data, f)
  const key = JSON.stringify([mac, bot, f.window, timeZone])
  if (last?.data !== data || last.key !== key) {
    const only = { server: mac === ALL ? null : mac, bot: bot === ALL ? null : bot }
    last = { data, key, report: buildReport(data, { days: PERIOD[f.window].days, night: NIGHT, timeZone, only }) }
  }
  return last.report
}

// ---------------------------------------------------------------------------------------------
// The sections

/** A heading, what stands beside it, and which servers its numbers go without; `of` null: nothing was read. */
function block(r: Report, name: string, title: string, side: string, of: { complete: boolean; unread: string[] } | null, body: string): string {
  const not = (server: string) => `${server} was ${r.servers.find((s) => s.server === server)?.read === 'part' ? 'not fully read' : 'not read'}`
  const read = !of ? 'Not read' : of.complete ? '' : `${of.unread.map(not).join(', ')}: these numbers are not complete.`
  return (
    `<section class="block metric"${attr('data-metric', name)}><div class="block-head"><h2>${esc(title)}</h2>${side ? `<span class="muted">${side}</span>` : ''}</div>` +
    `${read ? `<p class="unread">${esc(read)}</p>` : ''}${of ? body : ''}</section>`
  )
}

/** Nothing to count; not said of what was not read. */
const none = (of: { complete: boolean }, text: string) => `<p class="muted">${esc(of.complete ? text : `${text.replace(/\.$/, '')}, as far as was read.`)}</p>`

const stat = (label: string, now: string, beside: string) => `<div class="stat"><span>${esc(label)}</span><b>${esc(now)}</b>${beside}</div>`

function answersBlock(r: Report): string {
  const w = r.waits
  if (!w) return block(r, 'answers', 'Your answers', '', null, '')
  const { all, day, night } = w.answered
  const over = (minutes: number | null) => (minutes === null ? '–' : `over ${took(minutes)}`)
  const row = (label: string, t: typeof all) =>
    `<tr><th scope="row">${esc(label)}</th>${cell(took(t.now.medianMinutes), took(t.before.medianMinutes))}${cell(over(t.now.slowestQuarterOverMinutes), took(t.before.slowestQuarterOverMinutes))}${cell(String(t.now.count), String(t.before.count))}</tr>`
  const others = [
    [w.endedByBot, 'ended by a bot'],
    [w.endedByOwnerWithoutAnswer, 'ended by you without an answer'],
    [w.endedByOrca, 'ended by Orca'],
    [w.stillOpen, 'asked then and still open']
  ] as const
  const left = others.filter(([p]) => any(p)).map(([p, text]) => counted(p, text))
  const oldest = w.openNow.oldestMinutes === null ? '' : `<span class="was">oldest ${esc(took(w.openNow.oldestMinutes))}</span>`
  const hour = (h: number) => `${String(h).padStart(2, '0')}:00`
  return block(
    r,
    'answers',
    'Your answers',
    counted({ now: all.now.count, before: all.before.count }, all.now.count === 1 ? 'answer' : 'answers'),
    w,
    `<div class="stats">${stat('Typical wait', took(all.now.medianMinutes), was(took(all.before.medianMinutes)))}` +
      `${stat('Slowest quarter', over(all.now.slowestQuarterOverMinutes), was(took(all.before.slowestQuarterOverMinutes)))}` +
      `${stat('Waiting now', String(w.openNow.count), oldest)}</div>` +
      `<table class="nums"><thead><tr><th></th><th scope="col">typical</th><th scope="col">slowest quarter</th><th scope="col">answers</th></tr></thead><tbody>` +
      `${row('Asked by day', day)}${row('Asked at night', night)}</tbody></table>` +
      `<p class="meta">${esc(`Night is ${hour(NIGHT.from)} to ${hour(NIGHT.to)}, by this computer's clock.`)}</p>` +
      (left.length > 0 ? `<p class="meta">Not in these times: ${left.join(', ')}.</p>` : '')
  )
}

/** The rows that show, and the button for the rest. */
function top<T>(rows: readonly T[], fold: string, folds: ReadonlySet<string>): { shown: readonly T[]; more: string } {
  const open = folds.has(fold)
  return { shown: open ? rows : rows.slice(0, TOP), more: rows.length > TOP ? foldButton(fold, `${rows.length - TOP} more`, open) : '' }
}

function askedBlock(r: Report, folds: ReadonlySet<string>): string {
  if (!r.mail) return block(r, 'asked', 'Who gets asked', '', null, '')
  const { asks } = r.mail
  const rows = r.mail.bots
    .map((b) => ({ bot: b.bot, q: b.received.questions, h: b.received.handoffs, reply: b.firstReply.questions }))
    .filter(({ q, h }) => q.now.count + q.before.count + h.now.count + h.before.count > 0)
    .sort((a, b) => b.q.now.count - a.q.now.count || b.h.now.count - a.h.now.count || b.q.before.count - a.q.before.count || b.h.before.count - a.h.before.count || a.bot.localeCompare(b.bot))
  if (rows.length === 0) return block(r, 'asked', 'Who gets asked', '', r.mail, none(r.mail, 'No bot asked another in either period.'))
  const max = Math.max(1, ...rows.flatMap(({ q }) => [q.now.count, q.before.count]))
  const part = (n: number) => `${((n / max) * 100).toFixed(1)}%`
  const { shown, more } = top(rows, 'metrics asked', folds)
  return block(
    r,
    'asked',
    'Who gets asked',
    counted(asks.questions, asks.questions.now === 1 ? 'question' : 'questions'),
    r.mail,
    '<table class="nums asked"><thead><tr><th rowspan="2"></th><th scope="colgroup" colspan="3">questions</th><th scope="col">handoffs</th></tr>' +
      '<tr><th scope="col">asked</th><th scope="col">share</th><th scope="col">first reply</th><th scope="col">received</th></tr></thead><tbody>' +
      shown
        .map(
          ({ bot, q, h, reply }) =>
            `<tr><th scope="row"><span class="nm"${attr('title', bot)}>${esc(bot)}</span><span class="track" aria-hidden="true"><i class="fill" style="width:${part(q.now.count)}"></i><i class="tick" style="left:${part(q.before.count)}"></i></span></th>` +
            `${cell(String(q.now.count), String(q.before.count))}${cell(percent(q.now.share), percent(q.before.share))}${cell(took(reply.now.medianMinutes), took(reply.before.medianMinutes))}${cell(String(h.now.count), String(h.before.count))}</tr>`
        )
        .join('') +
      `</tbody></table>${more}<p class="meta">The bar is the questions of this period, the line across it those before. First reply is the typical time until the bot wrote back.</p>`
  )
}

function pairsBlock(r: Report, folds: ReadonlySet<string>): string {
  if (!r.mail) return block(r, 'pairs', 'Busiest pairs', '', null, '')
  const asked = (d: { questions: Periods<number>; handoffs: Periods<number> }, period: 'now' | 'before') => d.questions[period] + d.handoffs[period]
  const rows = r.mail.pairs
    .flatMap((p) => p.directions)
    .filter((d) => asked(d, 'now') + asked(d, 'before') > 0)
    .sort((a, b) => asked(b, 'now') - asked(a, 'now') || b.questions.now - a.questions.now || asked(b, 'before') - asked(a, 'before') || edgeId(a.from, a.to).localeCompare(edgeId(b.from, b.to)))
  if (rows.length === 0) return block(r, 'pairs', 'Busiest pairs', '', r.mail, none(r.mail, 'No bot asked another in either period.'))
  const { shown, more } = top(rows, 'metrics pairs', folds)
  const name = (d: { from: string; to: string }) => `${d.from} → ${d.to}`
  return block(
    r,
    'pairs',
    'Busiest pairs',
    'click one for its messages',
    r.mail,
    '<table class="nums pairs"><thead><tr><th></th><th scope="col">questions</th><th scope="col">handoffs</th></tr></thead><tbody>' +
      shown
        .map(
          (d) =>
            // Without an ask in this period the graph has no arrow to show.
            `<tr><th scope="row">${asked(d, 'now') > 0 ? `<button class="pair"${attr('data-pair', edgeId(d.from, d.to))} title="Show this pair on the graph">${esc(name(d))}</button>` : `<span>${esc(name(d))}</span>`}</th>` +
            `${cell(String(d.questions.now), String(d.questions.before))}${cell(String(d.handoffs.now), String(d.handoffs.before))}</tr>`
        )
        .join('') +
      `</tbody></table>${more}`
  )
}

const statusWord = (status: string) => (status === 'needs_you' ? 'needs you' : status.replace(/_/g, ' '))
const UNCHANGED_FOLD = 'metrics unchanged'

/** The open items nothing happened to, under their bots: the bot with the most first. */
function unchangedList(r: Report, data: MetricsData, opens: Readonly<Record<string, OpenState>>): string {
  const rows = r.items?.unchanged.items ?? []
  const byBot = new Map<string, typeof rows>()
  for (const i of rows) {
    const key = JSON.stringify([i.bot, i.server])
    byBot.set(key, [...(byBot.get(key) ?? []), i])
  }
  return [...byBot]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .map(([key, items]) => {
      const [bot, server] = JSON.parse(key) as [string, string]
      const botId = data.bots.find((b) => b.name === bot && b.server === server)?.id ?? null
      return (
        `<h3>${esc(bot)} <span class="was">${esc(`${server} · ${items.length}`)}</span></h3><ul class="list still">` +
        items
          .map((i) => {
            const open = openButton({ key: `${server}:${i.item}`, bot, number: i.item, botId }, opens, 'Open item', 'inline')
            return (
              `<li><div class="still-text"><span class="still-title">#${i.item} ${esc(i.title)}</span><span class="meta">${esc(`${statusWord(i.status)} · ${plural(i.days, 'day')} unchanged`)}</span>${open?.note ?? ''}</div>` +
              `${open?.button ?? ''}</li>`
            )
          })
          .join('') +
        '</ul>'
      )
    })
    .join('')
}

function itemsBlock(r: Report, data: MetricsData, opens: Readonly<Record<string, OpenState>>, folds: ReadonlySet<string>): string {
  const items = r.items
  if (!items) return block(r, 'items', 'Items', '', null, '')
  const states = Object.entries(items.openNow.byStatus)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([status, n]) => `${n} ${statusWord(status)}`)
  const { count } = items.unchanged
  const open = folds.has(UNCHANGED_FOLD)
  return block(
    r,
    'items',
    'Items',
    '',
    items,
    `<div class="stats">${stat('Opened', String(items.opened.now), was(String(items.opened.before)))}${stat('Closed', String(items.closed.now), was(String(items.closed.before)))}${stat('Open now', String(items.openNow.count), '')}</div>` +
      (states.length > 0 ? `<p class="meta">${esc(`Open now: ${states.join(', ')}.`)}</p>` : '') +
      (count === 0
        ? `<p class="meta">No open item without a change for ${UNCHANGED_DAYS} days.</p>`
        : `<button class="still-head" data-action="fold"${attr('data-key', UNCHANGED_FOLD)} aria-expanded="${open}"><b>${count}</b> open, no change for ${UNCHANGED_DAYS} days${icon('down')}</button>${open ? unchangedList(r, data, opens) : ''}`)
  )
}

function stuckBlock(r: Report): string {
  if (!r.stuck) return block(r, 'stuck', 'Stuck workers', '', null, '')
  const rows = r.stuck.kinds.filter((k) => k.now.times + k.before.times > 0)
  if (rows.length === 0) return block(r, 'stuck', 'Stuck workers', '', r.stuck, none(r.stuck, 'No worker was stuck in either period.'))
  const about = (minutes: number | null) => (minutes === null ? '–' : `≈ ${took(minutes)}`)
  const times = (k: { now: StuckCounts; before: StuckCounts }, of: 'medianMinutes' | 'longestMinutes') => cell(about(k.now[of]), took(k.before[of]))
  return block(
    r,
    'stuck',
    'Stuck workers',
    '',
    r.stuck,
    '<table class="nums"><thead><tr><th></th><th scope="col">times</th><th scope="col">typical, estimated</th><th scope="col">longest, estimated</th><th scope="col">still stuck</th></tr></thead><tbody>' +
      rows
        .map((k) => `<tr><th scope="row">${esc(k.label)}</th>${cell(String(k.now.times), String(k.before.times))}${times(k, 'medianMinutes')}${times(k, 'longestMinutes')}${cell(String(k.now.stillStuck), String(k.before.stillStuck))}</tr>`)
        .join('') +
      '</tbody></table><p class="meta">≈ Orca does not record when a worker moved on: the times are estimated from its later mail. A worker that ended while stuck has none.</p>'
  )
}

const HOW = [
  'An ask, a wait or a stuck worker counts in the period it began in, so the latest ones may still get their answer.',
  'A first reply may only say "on it". Orca\'s own notices are no reply.',
  'Many handoffs only bring news and ask for nothing, so they are not added to the questions.',
  'A wait that a bot ended may be one you answered in its chat, or one the bot took back: Orca does not record which.',
  'A bot\'s mail with its own workers is not counted here.'
]

// ---------------------------------------------------------------------------------------------
// The tab

/** Which servers the numbers go without, and why. */
export function metricsWarnings(data: MetricsData): string {
  const out: string[] = []
  const list = data.missing.find((m) => m.part === 'servers')
  if (list) out.push(`<div class="callout warn">The list of paired servers was not read, so one may be missing: ${esc(list.error)}</div>`)
  for (const s of data.servers.filter((s) => s.read !== 'all')) {
    const missing = data.missing.filter((m) => m.server === s.server)
    const what = missing.slice(0, 2).map((m) => `${m.part === 'item' ? `item ${m.item}` : m.part === 'items' ? `items of ${m.bot}` : m.part}: ${m.error}`)
    const rest = missing.length > 2 ? ` · and ${missing.length - 2} more` : ''
    out.push(`<div class="callout warn"><b>${esc(s.server)}</b> was ${s.read === 'nothing' ? 'not read' : 'not fully read'}: ${esc(what.join(' · ') + rest)}</div>`)
  }
  return out.join('')
}

export type MetricsView = {
  state: MetricsState
  filters: Filters
  timeZone: string
  opens: Readonly<Record<string, OpenState>>
  folds: ReadonlySet<string>
}

export function renderMetricsTab({ state, filters, timeZone, opens, folds }: MetricsView): string {
  const { data, reading, error } = state
  if (!data) {
    if (!reading) return `<p class="muted">${error ? 'No numbers yet. Refresh tries again.' : 'Looking for the last numbers…'}</p>`
    return (
      '<p class="first-read"><b>Reading the history for the first time.</b> ' +
      'Bot Trace reads every inbox, and each item that changed in the last 14 days. That can take a minute; the other tabs work meanwhile.</p>'
    )
  }
  const r = reportFor(data, filters, timeZone)
  return (
    `<p class="muted cmp">In grey beside each number: ${PERIOD[filters.window].before}.</p>` +
    r.notes.map((note) => `<p class="meta">${esc(note)}</p>`).join('') +
    answersBlock(r) +
    askedBlock(r, folds) +
    pairsBlock(r, folds) +
    itemsBlock(r, data, opens, folds) +
    stuckBlock(r) +
    `<section class="block metric" data-metric="how">${foldButton('metrics how', 'How to read these numbers', folds.has('metrics how'))}` +
    (folds.has('metrics how') ? `<ul class="how">${HOW.map((text) => `<li>${esc(text)}</li>`).join('')}</ul>` : '') +
    '</section>'
  )
}

export const METRICS_CSS = `
.cmp { margin: 8px 0 0; font-size: 12px; }
.metric { margin-top: 20px; }
.metric b { font-weight: 650; font-variant-numeric: tabular-nums; }
.metric .block-head .muted { font-size: 11.5px; }
.was { color: var(--orca-muted-foreground); font-size: 11px; font-weight: 400; white-space: nowrap; font-variant-numeric: tabular-nums; }
.unread { margin: 0 0 8px; font-size: 12px; color: var(--bt-amber); }
.first-read { max-width: 46ch; color: var(--orca-muted-foreground); }
.first-read b { display: block; color: var(--orca-foreground); }
.stats { display: grid; grid-template-columns: 1fr 1.25fr 1fr; gap: 8px; margin-bottom: 8px; }
.stat { display: grid; align-content: start; border: 1px solid var(--bt-line); border-radius: 8px; padding: 7px 10px; background: var(--bt-raise); }
.stat > span:first-child { font-size: 11.5px; color: var(--orca-muted-foreground); }
.stat b { font-size: 16px; line-height: 1.35; white-space: nowrap; }
.nums { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.nums th { font-weight: 400; text-align: left; padding: 5px 0; vertical-align: top; }
.nums thead th { font-size: 11px; color: var(--orca-muted-foreground); text-align: right; padding: 0 0 2px 10px; vertical-align: bottom; }
.nums tbody tr { border-top: 1px solid var(--bt-line); }
.nums .num { text-align: right; padding: 5px 0 5px 10px; vertical-align: top; }
.nums .num b { display: block; line-height: 1.35; white-space: nowrap; }
.nums .num .was { display: block; line-height: 1.3; }
.nums + .meta, .nums + .quiet { margin-top: 6px; }
.metric > .meta { margin: 4px 0 0; }
.metric > .quiet { margin-left: -6px; }
.asked { table-layout: fixed; }
.asked thead tr:first-child th:nth-child(2) { text-align: center; width: 172px; }
.asked thead tr:first-child th:nth-child(3) { width: 62px; }
.nm { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.track { position: relative; display: block; height: 12px; margin-top: 3px; }
.fill { position: absolute; left: 0; top: 2px; height: 8px; border-radius: 0 4px 4px 0; background: color-mix(in srgb, var(--orca-foreground) 50%, var(--orca-background)); }
.tick { position: absolute; top: 0; width: 2px; height: 12px; margin-left: -1px; background: var(--orca-foreground); box-shadow: 0 0 0 1.5px var(--orca-background); }
.pair { font: inherit; text-align: left; padding: 0; border: 0; background: none; color: inherit; cursor: pointer; text-decoration: underline; text-decoration-color: var(--bt-line); text-underline-offset: 3px; }
.pair:hover { text-decoration-color: currentColor; }
.pairs th { overflow-wrap: anywhere; }
.still-head { display: flex; align-items: center; gap: 5px; width: 100%; font: inherit; text-align: left; margin-top: 8px; padding: 7px 10px; border: 1px solid var(--bt-line); border-radius: 8px; background: none; color: inherit; cursor: pointer; }
.still-head:hover { background: var(--orca-accent); }
.still-head .icon { margin-left: auto; }
.still > li { display: flex; align-items: flex-start; gap: 10px; }
.still-text { flex: 1; min-width: 0; display: grid; gap: 1px; }
.still-title { overflow-wrap: anywhere; }
.still .open-item { flex: none; }
.how { margin: 6px 0 0; padding-left: 17px; font-size: 12px; color: var(--orca-muted-foreground); }
.how li { margin: 3px 0; }
@media (max-width: 380px) {
  .stats { gap: 6px; }
  .stat { padding: 6px 7px; }
  .stat b { font-size: 14.5px; }
  .nums .num, .nums thead th { padding-left: 6px; }
  .asked thead tr:first-child th:nth-child(2) { width: 150px; }
  .asked thead tr:first-child th:nth-child(3) { width: 50px; }
}
`
