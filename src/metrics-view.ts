// The Metrics tab's HTML. It counts with `buildReport`, as the report command does, so the two
// cannot disagree; this file only says the numbers, in order of what they ask of the reader:
//   1. what waits for them now, and how long they usually take: one large number
//   2. what got done: the items, and the bots with the most of them
//   3. where the load sits: who gets asked, and by whom
//   4. what stands still: a line each for unchanged items and stuck workers
//   5. everything else, each part under the line that opens it: the tables with the number of the
//      period before under each number, and how it is all counted
// A read that failed is said at the top and on each group it touches, never only inside a part.
import { edgeId } from './graph'
import { ALL_BOTS_ONLY, COMMITS_WORDS, GITHUB_ASKS, GITHUB_WHY, PRS_WORDS, mergedFor, type GitHubStatus, type MergedFor } from './merged'
import { ITEMS_DONE_WORDS, STILL_STUCK_DAYS, UNCHANGED_DAYS, buildReport, type AskCounts, type MetricsData, type Periods, type Report, type StuckCounts } from './metrics'
import { attr, esc, icon, openButton, plural, span, type OpenState } from './parts'
import { ALL, type Filters } from './snapshot'

/** What the panel knows of the metrics. */
export type MetricsState = {
  data: MetricsData | null
  /** The worker reads the history now. */
  reading: boolean
  error: string | null
  /** The pull requests and commits; null until the worker said where they stand. */
  github: GitHubStatus | null
}
export const NO_METRICS: MetricsState = { data: null, reading: false, error: null, github: null }

/** The hours that count as night, as in the report command. */
export const NIGHT = { from: 23, to: 8 }
/** How many bots and pairs show; the opened tables have them all. */
const BOTS_SHOWN = 5
const PAIRS_SHOWN = 3
export const PERIOD: Record<Filters['window'], { days: number; long: string; now: string; before: string }> = {
  '24h': { days: 1, long: '24 hours', now: 'these 24 hours', before: 'the 24 hours before' },
  '7d': { days: 7, long: '7 days', now: 'these 7 days', before: 'the 7 days before' }
}
type Period = (typeof PERIOD)['7d']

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
/** A number of an opened table, over the one of the period before. */
const cell = (now: string, before: string | null) => `<td class="num"><span>${esc(now)}</span>${before === null ? '' : `<span class="was">was ${esc(before)}</span>`}</td>`
const counted = (p: Periods<number>) => cell(String(p.now), String(p.before))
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

/** What the filters pick, as `buildReport` takes it. */
export function pickedOnly(data: MetricsData, f: Filters): { server: string | null; bot: string | null } {
  const { mac, bot } = metricsFilters(data, f)
  return { server: mac === ALL ? null : mac, bot: bot === ALL ? null : bot }
}

/** The last report counted: the panel draws the page anew each minute and on every click. */
let last: { data: MetricsData; key: string; report: Report } | null = null

export function reportFor(data: MetricsData, f: Filters, timeZone: string): Report {
  const only = pickedOnly(data, f)
  const key = JSON.stringify([only, f.window, timeZone])
  if (last?.data !== data || last.key !== key) {
    last = { data, key, report: buildReport(data, { days: PERIOD[f.window].days, night: NIGHT, timeZone, only }) }
  }
  return last.report
}

// ---------------------------------------------------------------------------------------------
// The groups, and what opens under them

type Folds = ReadonlySet<string>
type Part = { complete: boolean; unread: string[] }

const NOT_READ = '<p class="unread">Not read</p>'

/**
 * A line that opens the part under it. The line stays in its place, so what opened the part also
 * closes it. `value` stands at its end; `cls` says how loud the line is.
 */
function opens(fold: string, label: string, value: string, part: () => string, folds: Folds, cls = ''): string {
  const open = folds.has(fold)
  return (
    `<button class="opens ${cls}" data-action="fold"${attr('data-key', fold)} aria-expanded="${open}"><span>${esc(label)}</span>${value ? `<span class="value">${value}</span>` : ''}${icon('down')}</button>` +
    (open ? `<div class="part">${part()}</div>` : '')
  )
}

/** Which servers the numbers of these parts go without; nothing for a part that says "Not read" itself. */
function gaps(r: Report, ...parts: (Part | null)[]): string {
  const not = (server: string) => `${server} was ${r.servers.find((s) => s.server === server)?.read === 'part' ? 'not fully read' : 'not read'}`
  const unread = [...new Set(parts.flatMap((p) => p?.unread ?? []))]
  return unread.length === 0 ? '' : `<p class="unread">${esc(`${unread.map(not).join(', ')}: these numbers are not complete.`)}</p>`
}

/** Remarks on the mail the counts rest on, above the tables that compare the two periods. */
const remarks = (r: Report) => r.notes.map((note) => `<p class="meta">${esc(note)}</p>`).join('')

/** `stack`: in a narrow sidebar the name of a row goes over its numbers. */
const table = (cls: 'stack' | 'pairs', heads: readonly string[], rows: readonly string[]) =>
  `<table class="nums ${cls}" style="--n:${heads.length}"><thead><tr><td></td>${heads.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`
/** A table with one number a row needs no heads, only a name. */
const list = (caption: string, rows: readonly string[]) => `<table class="nums"><caption>${esc(caption)}</caption><tbody>${rows.join('')}</tbody></table>`
const line = (label: string, cells: string) => `<tr><th scope="row">${esc(label)}</th>${cells}</tr>`

// 1. What waits for the owner, and how long they usually take

/** The typical wait against the period before, in words: no number here that no table has. */
function change(now: number | null, before: number | null, period: Period): string {
  if (now === null) return before === null ? `no answers in ${period.now}, or in ${period.before}` : `no answers in ${period.now}, was ${took(before)} in ${period.before}`
  if (before === null) return `no answers in ${period.before}`
  if (took(now) === took(before)) return `the same as in ${period.before}`
  return `${now > before ? 'up' : 'down'} from ${took(before)} in ${period.before}`
}

/** `end` stands at the right of what waits for the user, in every case. */
function answersGroup(r: Report, period: Period, folds: Folds, end: string): string {
  const w = r.waits
  if (!w) return `<section class="group lead" data-metric="answers"><div class="now"><div class="waits"><div><h2>Waiting for you</h2>${NOT_READ}</div></div>${end}</div></section>`
  const { count, oldestMinutes } = w.openNow
  const { all } = w.answered
  return (
    `<section class="group lead" data-metric="answers">${gaps(r, w)}` +
    `<div class="now"><div class="waits"><b class="main${count > 0 ? ' due' : ''}">${count}</b><div><h2>${count === 1 ? 'item' : 'items'} waiting for you</h2>${oldestMinutes === null ? '' : `<p>the oldest for ${esc(took(oldestMinutes))}</p>`}</div></div>${end}</div>` +
    `<p class="typical">Typical wait ${esc(took(all.now.medianMinutes))}</p><p class="soft">${esc(change(all.now.medianMinutes, all.before.medianMinutes, period))}</p>` +
    `${opens('metrics answers', 'By day and at night, slowest quarter', '', () => answersPart(w), folds, 'more')}</section>`
  )
}

function answersPart(w: NonNullable<Report['waits']>): string {
  const { all, day, night } = w.answered
  const over = (minutes: number | null) => (minutes === null ? '–' : `over ${took(minutes)}`)
  const row = (label: string, t: typeof all) =>
    line(label, cell(took(t.now.medianMinutes), took(t.before.medianMinutes)) + cell(over(t.now.slowestQuarterOverMinutes), took(t.before.slowestQuarterOverMinutes)) + cell(String(t.now.count), String(t.before.count)))
  const others = [
    [w.endedByBot, 'Ended by a bot'],
    [w.endedByOwnerWithoutAnswer, 'Ended by you without an answer'],
    [w.endedByOrca, 'Ended by Orca'],
    [w.stillOpen, 'Asked then and still open']
  ] as const
  const left = others.filter(([p]) => any(p)).map(([p, label]) => line(label, counted(p)))
  return (
    table('stack', ['typical wait', 'slowest quarter', 'answers'], [row('All your answers', all), row('Asked by day', day), row('Asked at night', night)]) +
    (left.length > 0 ? list('Waits not in these times', left) : '')
  )
}

// 2. What got done

/** Of the numbers side by side: the count, what it counts, and the one of the period before. */
const sum = (n: Periods<number>, one: string, many: string, cls = '') =>
  `<div${cls && ` class="${cls}"`}><b class="main">${n.now.toLocaleString('en-US')}</b><span>${n.now === 1 ? one : many}</span><span class="was">was ${n.before.toLocaleString('en-US')}</span></div>`

/** A bar for each bot with its number, the most first; the longest fills the line. */
function bars(rows: readonly { bot: string; n: number }[]): string {
  const max = Math.max(1, ...rows.map((r) => r.n))
  const bar = ({ bot, n }: (typeof rows)[number]) =>
    `<li><span class="nm"${attr('title', bot)}>${esc(bot)}</span><span class="track" aria-hidden="true"><i style="width:${((n / max) * 100).toFixed(1)}%"></i></span><span class="n">${n}</span></li>`
  return `<ol class="bars">${rows.map(bar).join('')}</ol>`
}

/** Beside the items: the pull requests and commits, or before they are switched on what the button does. */
function mergedSums(m: MergedFor): string {
  if (m.kind === 'numbers') {
    const { now, before } = m.merged
    const it = now.prs === 1 ? 'it' : 'them'
    return sum({ now: now.prs, before: before.prs }, 'pull request merged', 'pull requests merged') + sum({ now: now.commits, before: before.commits }, `commit in ${it}`, `commits in ${it}`, 'less')
  }
  if (m.kind !== 'off') return ''
  return `<div class="ask"><p>Pull requests and commits come from GitHub.</p><p class="soft">${esc(GITHUB_ASKS)}</p><button class="btn" data-action="github" data-on="yes">Count them</button></div>`
}

/** Once it is on: where the two numbers come from or why they are not there, and the way to switch it off. */
function mergedFrom(m: MergedFor, reading: boolean, now: number): string {
  if (m.kind === 'unknown' || m.kind === 'off') return ''
  const why = (error: keyof typeof GITHUB_WHY) => `${GITHUB_WHY[error].why}. ${GITHUB_WHY[error].hint}`
  const says =
    m.kind === 'numbers'
      ? m.error ? `Pull requests and commits come from GitHub and are from ${span(now - m.at)} ago: ${why(m.error)}` : `Pull requests and commits come from GitHub, asked ${span(now - m.at)} ago${reading ? ' and again now' : ''}.`
      : m.kind === 'failed' ? `Pull requests and commits are not counted: ${why(m.error)}`
      : m.kind === 'filtered' ? `Pull requests and commits are left out here. ${ALL_BOTS_ONLY}`
      : 'Asking GitHub for the pull requests and commits. The first time can take a minute.'
  return `<div class="from"><p${m.kind === 'failed' || (m.kind === 'numbers' && m.error) ? ' class="unread"' : ''}>${esc(says)}</p><button class="quiet" data-action="github" data-on="no">Stop asking GitHub</button></div>`
}

function doneGroup(r: Report, period: Period, folds: Folds, only: { server: string | null; bot: string | null }, status: GitHubStatus | null, window: Filters['window'], now: number): string {
  const { items } = r
  const oneBot = only.bot !== null
  const filtered = oneBot || only.server !== null
  const merged = mergedFor(status, window, filtered)
  const head = '<section class="group done" data-metric="done"><h2>What got done</h2>'
  // Nobody is asked to switch on what would not show here.
  const beside = merged.kind === 'off' && filtered ? '' : mergedSums(merged)
  const from = mergedFrom(merged, status?.reading === true, now)
  if (!items) return `${head}<div class="sums"><div>${NOT_READ}<span>items done</span></div>${beside}</div>${from}</section>`
  const { all, bots } = items.done
  const some = bots.filter((b) => any(b.done))
  const none = bots.length - some.length
  const part = () =>
    list('By the bot an item belongs to', some.map((b) => line(b.bot, counted(b.done)))) +
    (none > 0 ? `<p class="meta">${esc(`${plural(none, 'more bot')} with ${items.complete ? 'none' : 'none found'} in ${period.now} or in ${period.before}.`)}</p>` : '')
  return (
    `${head}${gaps(r, items)}<div class="sums">${sum(all, 'item done', 'items done')}${beside}</div>${from}` +
    // For one bot the number above is all there is to say. Under words on pull requests the bars say what they count.
    (oneBot || all.now === 0 ? '' : (beside || from ? '<h3>Items done by bot</h3>' : '') + bars(some.filter((b) => b.done.now > 0).slice(0, BOTS_SHOWN).map((b) => ({ bot: b.bot, n: b.done.now })))) +
    (oneBot || some.length === 0 ? '' : opens('metrics done', 'Items done, all bots', '', part, folds, 'more')) +
    '</section>'
  )
}

// 3. Where the load sits

type Direction = { from: string; to: string } & AskCounts
const asks = (d: AskCounts, period: 'now' | 'before') => d.questions[period] + d.handoffs[period]
const pairName = (d: Direction) => `${d.from} → ${d.to}`
/** The pair as a button to the graph; without an ask in this period the graph has no line to show. */
const pairLink = (d: Direction) =>
  asks(d, 'now') > 0 ? `<button class="pair"${attr('data-pair', edgeId(d.from, d.to))} title="Show this pair and its messages on the graph">${esc(pairName(d))}</button>` : `<span>${esc(pairName(d))}</span>`

function loadGroup(r: Report, period: Period, folds: Folds): string {
  const { mail } = r
  const head = '<section class="group load" data-metric="load"><h2>Who gets asked</h2>'
  if (!mail) return `${head}${NOT_READ}</section>`
  const bots = mail.bots
    .map((b) => ({ bot: b.bot, q: b.received.questions, h: b.received.handoffs, reply: b.firstReply.questions }))
    .filter(({ q, h }) => q.now.count + q.before.count + h.now.count + h.before.count > 0)
    .sort((a, b) => b.q.now.count - a.q.now.count || b.h.now.count - a.h.now.count || b.q.before.count - a.q.before.count || b.h.before.count - a.h.before.count || a.bot.localeCompare(b.bot))
  // By questions, like the bars above them: many handoffs only bring news.
  const pairs = mail.pairs
    .flatMap((p) => p.directions)
    .filter((d) => asks(d, 'now') + asks(d, 'before') > 0)
    .sort((a, b) => b.questions.now - a.questions.now || b.handoffs.now - a.handoffs.now || asks(b, 'before') - asks(a, 'before') || pairName(a).localeCompare(pairName(b)))
  const { questions } = mail.asks
  const busiest = pairs.filter((d) => d.questions.now > 0).slice(0, PAIRS_SHOWN)
  const part = () =>
    remarks(r) +
    table(
      'stack',
      ['questions', 'share', 'first reply', 'handoffs'],
      bots.map(({ bot, q, h, reply }) =>
        line(bot, cell(String(q.now.count), String(q.before.count)) + cell(percent(q.now.share), percent(q.before.share)) + cell(took(reply.now.medianMinutes), took(reply.before.medianMinutes)) + cell(String(h.now.count), String(h.before.count)))
      )
    ) +
    table('pairs', ['questions', 'handoffs'], pairs.map((d) => `<tr><th scope="row">${pairLink(d)}</th>${counted(d.questions)}${counted(d.handoffs)}</tr>`))
  return (
    `${head}${gaps(r, mail)}` +
    `<p class="total"><b class="main">${questions.now}</b> ${questions.now === 1 ? 'question' : 'questions'} between bots</p>` +
    (questions.now > 0 ? bars(bots.filter(({ q }) => q.now.count > 0).slice(0, BOTS_SHOWN).map(({ bot, q }) => ({ bot, n: q.now.count }))) : '') +
    (busiest.length > 0 ? `<h3>Busiest pairs</h3><ul class="busiest">${busiest.map((d) => `<li>${pairLink(d)}<span class="n">${d.questions.now}</span></li>`).join('')}</ul>` : '') +
    (bots.length > 0 ? opens('metrics load', 'All bots and pairs, first reply, handoffs', '', part, folds, 'more') : `<p class="soft">${mail.complete ? `None in ${period.before} either.` : 'None found in the period before either.'}</p>`) +
    '</section>'
  )
}

// 4. What stands still

const statusWord = (status: string) => (status === 'needs_you' ? 'needs you' : status.replace(/_/g, ' '))

function stillGroup(r: Report, data: MetricsData, period: Period, states: Readonly<Record<string, OpenState>>, folds: Folds): string {
  const { items, stuck } = r
  const none = (of: Part) => (of.complete ? 'none' : 'none found')
  /** A line without anything behind it does not open. */
  const plain = (label: string, value: string) => `<p class="opens plain"><span>${esc(label)}</span><span class="value">${value}</span></p>`
  const unread = '<span class="unread">Not read</span>'

  const unchanged = !items
    ? plain('Unchanged items', unread)
    : items.unchanged.count === 0
      ? plain('Unchanged items', none(items))
      : opens('metrics unchanged', 'Unchanged items', `${items.unchanged.count} for over ${UNCHANGED_DAYS} days`, () => unchangedPart(items.unchanged.items, data, states), folds)

  const kinds = stuck?.kinds.filter((k) => k.now.times + k.before.times > 0) ?? []
  const times = kinds.reduce((n, k) => n + k.now.times, 0)
  // Two numbers with two spans of time: how often in the chosen period, and every worker stuck now.
  const now = stuck && stuck.stillStuckNow.count > 0 ? `, <span class="alert">${stuck.stillStuckNow.count} still stuck now</span>` : ''
  const workers = !stuck
    ? plain('Stuck workers', unread)
    : kinds.length === 0 && !now
      ? plain('Stuck workers', none(stuck))
      : opens('metrics stuck', 'Stuck workers', `${plural(times, 'time')} in ${period.long}${now}`, () => remarks(r) + stuckPart(kinds, stuck.stillStuckNow, period), folds)
  return `<section class="group still" data-metric="still"><h2>What stands still</h2>${gaps(r, items, stuck)}${unchanged}${workers}</section>`
}

/** The open items nothing happened to, under their bots: the bot with the most first. */
function unchangedPart(rows: NonNullable<Report['items']>['unchanged']['items'], data: MetricsData, states: Readonly<Record<string, OpenState>>): string {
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
        `<h3>${esc(bot)} <span class="was">${esc(`${items.length} on ${server}`)}</span></h3><ul class="waiting-list">` +
        items
          .map((i) => {
            const open = openButton({ key: `${server}:${i.item}`, bot, number: i.item, botId }, states, 'Open item', 'inline')
            return (
              `<li><div><span class="item-line">#${i.item} ${esc(i.title)}</span><span class="was">${esc(`${statusWord(i.status)}, ${plural(i.days, 'day')} unchanged`)}</span>${open?.note ?? ''}</div>` +
              `${open?.button ?? ''}</li>`
            )
          })
          .join('') +
        '</ul>'
      )
    })
    .join('')
}

type Stuck = NonNullable<Report['stuck']>
function stuckPart(kinds: Stuck['kinds'], still: Stuck['stillStuckNow'], period: Period): string {
  const about = (minutes: number | null) => (minutes === null ? '–' : `≈ ${took(minutes)}`)
  const times = (k: { now: StuckCounts; before: StuckCounts }, of: 'medianMinutes' | 'longestMinutes') => cell(about(k.now[of]), took(k.before[of]))
  const since = [
    [`In ${period.now}`, still.now],
    [`In ${period.before}`, still.before],
    [`Earlier, up to ${STILL_STUCK_DAYS} days ago`, still.earlier]
  ] as const
  return (
    (kinds.length === 0
      ? ''
      : table(
          'stack',
          ['times', 'typical, estimated', 'longest, estimated', 'still stuck'],
          kinds.map((k) => line(k.label, cell(String(k.now.times), String(k.before.times)) + times(k, 'medianMinutes') + times(k, 'longestMinutes') + cell(String(k.now.stillStuck), String(k.before.stillStuck))))
        )) +
    (still.count > 0 ? list('Still stuck now, by when they got stuck', since.filter(([, n]) => n > 0).map(([label, n]) => line(label, cell(String(n), null)))) : '')
  )
}

// 5. The rest

function restGroup(r: Report, period: Period, folds: Folds): string {
  const { items } = r
  const label = 'Items opened and closed'
  const part = () => {
    if (!items) return ''
    const states = Object.entries(items.openNow.byStatus)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([status, n]) => `${n} ${statusWord(status)}`)
    return (
      gaps(r, items) +
      list('Items', [line('Opened', counted(items.opened)), line('Closed', counted(items.closed)), line('Open now', cell(String(items.openNow.count), null))]) +
      (states.length > 0 ? `<p class="meta">${esc(`Of the open ones: ${states.join(', ')}.`)}</p>` : '')
    )
  }
  const how = () => `<ul class="how">${howCounted(period).map((text) => `<li>${esc(text)}</li>`).join('')}</ul>`
  return (
    '<section class="rest" data-metric="rest">' +
    (items
      ? opens('metrics items', label, items.complete ? '' : '<span class="unread">not complete</span>', part, folds, 'more')
      : `<p class="opens plain more"><span>${label}</span><span class="value unread">Not read</span></p>`) +
    `${opens('metrics how', 'How these numbers are counted', '', how, folds, 'more')}</section>`
  )
}

const hour = (h: number) => `${String(h).padStart(2, '0')}:00`
const howCounted = (period: Period): string[] => [
  `"was" is the number of ${period.before}.`,
  ITEMS_DONE_WORDS,
  `Pull requests and commits come from GitHub, only once you have pressed "Count them". ${PRS_WORDS}`,
  COMMITS_WORDS,
  'GitHub is asked while this tab is open, at most every 15 minutes, so its numbers can be that much older than the others.',
  'An ask, a wait or a stuck worker counts in the period it began in, so the latest ones may still get their answer.',
  `Still stuck now counts every worker that got stuck in the last ${STILL_STUCK_DAYS} days and has not moved on, whatever period is chosen.`,
  'Typical is the median: half took less. The slowest quarter took longer than the time shown.',
  `Night is ${hour(NIGHT.from)} to ${hour(NIGHT.to)}, by this computer's clock.`,
  'A wait that a bot ended may be one you answered in its chat, or one the bot took back: Orca does not record which.',
  'Bars, shares and busiest pairs count questions. Many handoffs only bring news and ask for nothing, so they are not added.',
  'First reply is the typical time until the bot wrote back to a question. It may only say "on it". Orca\'s own notices are no reply.',
  'Orca does not record when a stuck worker moved on, so those times are estimated (≈) from its later mail. A worker that ended while stuck has none.',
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
  now: number
  /** Analyze it: its button goes beside what waits for the user, its preview right under that. */
  analyze?: { button: string; preview: string }
}

export function renderMetricsTab({ state, filters, timeZone, opens: states, folds, now, analyze }: MetricsView): string {
  const { data, reading, error } = state
  if (!data) {
    if (!reading) return `<p class="muted">${error ? 'No numbers yet. Refresh tries again.' : 'Looking for the last numbers…'}</p>`
    return (
      '<p class="first-read"><b>Reading the history for the first time.</b> ' +
      'Bot Trace reads every inbox, and each item that changed in the last 14 days. That can take a minute; the other tabs work meanwhile.</p>'
    )
  }
  const r = reportFor(data, filters, timeZone)
  const period = PERIOD[filters.window]
  return `<div class="metrics">${answersGroup(r, period, folds, analyze?.button ?? '')}${analyze?.preview ?? ''}${doneGroup(r, period, folds, pickedOnly(data, filters), state.github, filters.window, now)}${loadGroup(r, period, folds)}${stillGroup(r, data, period, states, folds)}${restGroup(r, period, folds)}</div>`
}

// Greys carry the order: the lead has the strongest surface and the largest number, what got done and
// the load a quieter surface and smaller numbers, what stands still no large number, the rest no surface.
// Colour is only for what waits for the owner, is stuck, or was not read. Lines are only in tables.
// Every rule stays inside the tab, so the other tabs cannot change with it.
export const METRICS_CSS = `
.first-read { max-width: 46ch; color: var(--orca-muted-foreground); }
.first-read b { display: block; color: var(--orca-foreground); }
.metrics { --side: 14px; --soft: color-mix(in srgb, var(--orca-muted-foreground) 78%, var(--orca-foreground)); display: grid; grid-template-columns: minmax(0, 1fr); gap: 24px; margin-top: 14px; font-variant-numeric: tabular-nums; }
.metrics p { margin: 0; }
.metrics h2 { font-size: 13px; margin: 0; }
.metrics .was, .metrics .soft, .metrics .meta, .metrics h3 { color: var(--soft); }
.metrics .was { font-size: 11px; font-weight: 400; }
.metrics .unread { color: color-mix(in srgb, #d97706 62%, var(--orca-foreground)); font-size: 12px; }
.metrics .alert { color: color-mix(in srgb, #ef4444 66%, var(--orca-foreground)); white-space: nowrap; }
.metrics .group { padding: 12px var(--side); border-radius: 12px; background: color-mix(in srgb, var(--orca-foreground) 5%, var(--orca-background)); overflow: hidden; }
.metrics .group > .unread { margin-bottom: 8px; }
.metrics .main { font-weight: 650; }
.metrics .lead { padding-top: 16px; overflow: visible; background: color-mix(in srgb, var(--orca-foreground) 11%, var(--orca-background)); }
.metrics .lead > .opens:last-child { border-radius: 0 0 12px 12px; }
.metrics .now { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.metrics .waits { display: flex; flex: 1000 0 auto; align-items: center; gap: 12px; white-space: nowrap; }
.metrics .now .main { font-size: 44px; line-height: 1; letter-spacing: -.02em; }
.metrics .now .main.due { color: var(--bt-amber); }
.metrics .now h2 { font-size: 16px; font-weight: 500; line-height: 1.3; }
.metrics .typical { margin-top: 14px; font-size: 15px; line-height: 1.35; }
.metrics .done h2 { margin-bottom: 10px; }
.metrics .sums { display: grid; grid-template-columns: 5fr 5fr 4fr; grid-template-rows: auto auto 1fr; column-gap: 16px; }
.metrics .sums > div { display: grid; grid-row: span 3; grid-template-rows: subgrid; align-items: baseline; }
.metrics .sums .main { font-size: 34px; line-height: 1.1; letter-spacing: -.02em; }
.metrics .sums span { line-height: 1.3; }
.metrics .sums .was { font-size: 12px; }
.metrics .sums .less .main { font-size: 22px; color: var(--soft); }
.metrics .sums .less span:not(.was) { color: var(--soft); }
.metrics .sums > .ask { grid-column: span 2; display: block; }
.metrics .ask .soft { margin: 3px 0 9px; font-size: 12px; }
.metrics .from { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; margin-top: 10px; }
.metrics .from p { flex: 1 1 16em; font-size: 12px; color: var(--soft); }
.metrics .from .quiet { margin: 0 -6px; white-space: nowrap; color: var(--soft); text-decoration: underline; text-decoration-color: color-mix(in srgb, var(--orca-foreground) 26%, transparent); text-underline-offset: 3px; }
.metrics .done .bars { margin-top: 14px; }
.metrics .done h3 + .bars { margin-top: 0; }
.metrics .load .total { margin: 2px 0 10px; color: var(--soft); }
.metrics .load .main { font-size: 22px; line-height: 1.2; color: var(--orca-foreground); }
.metrics .bars, .metrics .busiest, .metrics .waiting-list { list-style: none; margin: 0; padding: 0; }
.metrics .bars { display: grid; grid-template-columns: fit-content(42%) minmax(0, 1fr) auto; align-items: center; gap: 6px 12px; }
.metrics .bars li { display: contents; }
.metrics .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.metrics .track i { display: block; height: 8px; border-radius: 0 4px 4px 0; background: color-mix(in srgb, var(--orca-foreground) 46%, var(--orca-background)); }
.metrics .n { min-width: 2ch; text-align: right; }
.metrics :is(.load, .done) h3 { margin: 14px 0 3px; font-weight: 500; }
.metrics .busiest li { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; padding: 3px 0; }
.metrics .pair { font: inherit; text-align: left; padding: 0; border: 0; background: none; color: inherit; cursor: pointer; overflow-wrap: anywhere; text-decoration: underline; text-decoration-color: color-mix(in srgb, var(--orca-foreground) 26%, transparent); text-underline-offset: 3px; }
.metrics .pair:hover { text-decoration-color: currentColor; }
.metrics .opens { display: flex; align-items: center; gap: 8px; width: calc(100% + 2 * var(--side)); box-sizing: border-box; margin: 0 calc(-1 * var(--side)); padding: 8px var(--side); font: inherit; text-align: left; border: 0; background: none; color: inherit; cursor: pointer; }
.metrics .opens .value { margin-left: auto; text-align: right; }
.metrics .opens > .icon { color: var(--soft); }
.metrics .opens > span:first-child + .icon { margin-left: auto; }
.metrics .opens:hover { background: color-mix(in srgb, var(--orca-foreground) 6%, transparent); }
.metrics .opens.more { margin-top: 8px; padding-bottom: 11px; font-size: 12px; color: var(--soft); }
.metrics .opens.plain { cursor: default; background: none; padding-right: calc(var(--side) + 22px); }
.metrics p.opens { margin: 0 calc(-1 * var(--side)); }
.bt .opens:focus-visible { outline-offset: -3px; border-radius: 10px; }
.metrics .group > .more:last-child { margin-bottom: -12px; }
.metrics .still { padding-bottom: 5px; }
.metrics .still h2 { margin-bottom: 3px; }
.metrics .still .opens > span:first-child { flex: none; }
.metrics .part { padding: 2px 0 4px; }
.metrics .still .part, .metrics .rest .part { padding-bottom: 14px; }
.metrics .part > .meta { margin: 4px 0 8px; }
.metrics .part > h3 { margin: 12px 0 2px; }
.metrics .part > h3:first-child { margin-top: 4px; }
.metrics .nums { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.metrics .nums + .nums { margin-top: 18px; }
.metrics .nums caption { text-align: left; font-size: 11px; color: var(--soft); padding-bottom: 3px; }
.metrics .nums th { font-weight: 400; text-align: left; padding: 5px 0; vertical-align: top; overflow-wrap: anywhere; }
.metrics .nums thead th { font-size: 11px; color: var(--soft); text-align: right; padding: 0 0 3px 12px; vertical-align: bottom; overflow-wrap: normal; }
.metrics .nums tbody tr { border-top: 1px solid var(--bt-line); }
.metrics .nums .num { text-align: right; padding: 5px 0 5px 12px; vertical-align: top; white-space: nowrap; }
.metrics .nums .num > span { display: block; line-height: 1.35; }
.metrics .waiting-list li { display: flex; align-items: flex-start; gap: 10px; padding: 7px 0; border-top: 1px solid var(--bt-line); }
.metrics .waiting-list li > div { flex: 1; min-width: 0; display: grid; gap: 1px; }
.metrics .item-line { overflow-wrap: anywhere; }
.metrics .waiting-list .open-item { flex: none; }
.metrics .rest { margin-top: -8px; padding: 0 var(--side); }
.metrics .rest .opens.more { margin-top: 0; padding: 7px var(--side); }
.metrics .rest .opens.plain { padding-right: calc(var(--side) + 22px); }
.metrics .how { margin: 0; padding-left: 16px; font-size: 12px; color: var(--soft); }
.metrics .how li { margin: 4px 0; }
@media (max-width: 400px) {
  .metrics { --side: 12px; gap: 20px; }
  .metrics .now .main { font-size: 40px; }
  .metrics .sums { column-gap: 10px; }
  .metrics .sums .main { font-size: 27px; }
  .metrics .sums .less .main { font-size: 20px; }
  .metrics .sums > .ask { grid-column: 1 / -1; grid-row: auto; margin-top: 12px; }
  .metrics .stack thead tr, .metrics .stack tbody tr { display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); gap: 0 8px; }
  .metrics .stack thead td { display: none; }
  .metrics .stack tbody th { grid-column: 1 / -1; grid-row: 1; padding-bottom: 0; }
  .metrics .stack tbody .num { grid-row: 2; padding: 1px 0 6px; }
  .metrics .stack thead th { padding: 0 0 3px; align-self: end; }
}
`
