// The Timeline tab: what every worker did in the last hours, on lines from left to right, by bot and by item, and on top how
// long the workers stood still and whom they waited for. All of it comes from the record (timeline.ts). Pure.
import { HOST_COLORS } from './device-colors'
import { crowdOf, lanesOf, lengthOf, nowOf, rowsByBot, seenBy, sumsOf, type BotLanes, type Lane, type Row, type Sums } from './lanes'
import { clock } from './metrics'
import { HOUR } from './model'
import { deviceDot } from './live-view'
import { ticksOf } from './over-time'
import { attr, chatButton, esc, foldButton, icon, openButton, plural, textWidth, type OpenState, type OpenableBot } from './parts'
import { ALL } from './snapshot'
import { hours } from './time'
import { TIMELINE_HOURS, TIMELINE_KEEP, type Span, type TimelineData } from './timeline'
import { GROUPS, WHY, standsStill, waitsForBot, waitsForYou, type Group, type What, type Why } from './waits'
import { LONGEST_STEP } from './worktime'

export type TimelineHours = (typeof TIMELINE_HOURS)[number]
export const isTimelineHours = (v: unknown): v is TimelineHours => TIMELINE_HOURS.some((h) => h === v)
export const HOURS_LABEL: Record<TimelineHours, string> = { 3: 'Last 3 hours', 8: 'Last 8 hours', 24: 'Last 24 hours', 72: 'Last 3 days' }

/** What the panel holds for the tab while it is open. `data` undefined: not asked yet, null: nothing is recorded yet.
 * `why`: the reason picked in the list, `lane`: the bar picked. */
export type TimelineState = { data: TimelineData | null | undefined; error: string | null; why: What | null; lane: string | null }
export const NO_TIMELINE: TimelineState = { data: undefined, error: null, why: null, lane: null }

export type TimelineInput = {
  state: TimelineState
  mac: string
  bot: string
  /** Only the workers that stood still for over an hour. */
  long: boolean
  width: number
  timeZone: string
  /** By the name of a device. */
  colors: ReadonlyMap<string, number>
  /** For the buttons that open a chat or an item, and for where a bot lives. */
  bots: ReadonlyMap<string, OpenableBot>
  /** The bots that are paused in Orca now. */
  paused: ReadonlySet<string>
  opens: Readonly<Record<string, OpenState>>
  folds: ReadonlySet<string>
}

/** What is open or shut; `why`: the reasons in a line on top. */
export const TIMELINE_FOLDS = { explain: 'timeline explain', why: (group: Group) => `timeline why ${group}`, bot: (bot: string | null) => `timeline shut ${bot ?? ''}`, rows: (bot: string | null) => `timeline rows ${bot ?? ''}` }
/** Of a bot, before one asks for the rest. */
const ROWS = 8
/** Of a picked worker. */
const DETAILS = 8
/** Below this width the name of an item stands above its bars. The same as in the styles. */
const NARROW = 560
/** The column of the names: a good third of the width, so that a title of the usual length is whole in its two lines. */
export const labelWidth = (width: number): number => Math.max(250, Math.min(420, Math.round((width - PADDING) * 0.38)))
const PADDING = 24
/** The drawing of a line is so many units wide, whatever its pixels are. */
const UNITS = 10_000
const LANE = 14

const LONG = HOUR
const percent = (part: number, all: number): number => (all > 0 ? Math.round((100 * part) / all) : 0)
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** "14:02" on the day of the end of the period, "Mon 14:02" before, by the user's clock. */
function timeIn(timeZone: string, end: number): (at: number) => string {
  const local = clock(timeZone)
  const today = local.text(end).slice(0, 10)
  return (at) => {
    const t = local.text(at)
    return t.slice(0, 10) === today ? t.slice(11, 16) : `${DAYS[new Date(`${t.slice(0, 10)}T00:00:00Z`).getUTCDay()]} ${t.slice(11, 16)}`
  }
}

type Draw = { d: TimelineData; x: (at: number) => number; pixels: number; at: (at: number) => string; why: What | null }
const pc = (x: number) => `${Math.round((x / UNITS) * 100_000) / 1000}%`

// ---------------------------------------------------------------------------------------------
// The sums on top

/** In as few lines as it takes, as one comes for the bars below it. `since`: when this device began to record, if that is not
 * longer ago than the record goes back. `now`: how many stand still at this moment, in words. */
function sumsHtml(s: Sums, since: string | null, now: string): string {
  const checks = percent(s.checks, s.command)
  const parts = [
    { cls: 'work', ms: s.work, text: 'at work', says: 'Its chat writes, thinks or runs something short' },
    { cls: 'command', ms: s.command, text: `a command runs${checks > 0 ? ` (${checks}% of it during checks)` : ''}`, says: `For 3 minutes or more${checks > 0 ? `. In ${checks}% of that time the checks of the worker's pull request ran` : ''}` },
    { cls: 'still', ms: s.still, text: 'stands still', says: 'Its chat is at rest' }
  ]
  return (
    `<section class="tl-sum"><p><b>${esc(hours(s.all))}</b> of open workers, added up${since === null ? '' : ` · recorded here since ${esc(since)}`}</p>` +
    `<div class="tl-split" aria-hidden="true">${parts.filter((p) => p.ms > 0).map((p) => `<i class="tl-k ${p.cls}" style="flex:${Math.max(1, Math.round((1000 * p.ms) / s.all))}"></i>`).join('')}</div>` +
    `<div class="tl-key">${parts.map((p) => `<span${attr('title', p.says)}><i class="tl-k ${p.cls}"></i><b>${percent(p.ms, s.all)}%</b> ${p.text}</span>`).join('')}</div>${now && `<p class="tl-now">${esc(now)}</p>`}</section>`
  )
}

/** How many stand still at this moment. When most of them were told to stop, all of them only wait for their bot, and nothing in
 * Orca says why: so the plain number stands here. A pause that was set in Orca is known. */
function nowWords(lanes: readonly Lane[], i: TimelineInput, at: number): string {
  const { open, still } = nowOf(lanes, at)
  if (open.length === 0) return ''
  const paused = still.filter((l) => l.bot !== null && i.paused.has(l.bot)).length
  const whose = paused < still.length ? `The ${paused === 1 ? 'bot' : 'bots'} of ${paused} of them` : paused === 1 ? 'Its bot' : 'Their bots'
  return `${still.length} of ${plural(open.length, 'worker')} ${still.length === 1 ? 'stands' : 'stand'} still now.${paused > 0 ? ` ${whose} ${paused === 1 ? 'is' : 'are'} paused in Orca.` : ''}`
}

/** What was true while they waited for their bot: facts beside it, and no reasons. The most of it, for the line, and all. */
function besideWords({ all, seen, rest, work, paused, peer, checks }: Sums['beside']): { short: string; all: string } {
  const part = (ms: number) => percent(ms, seen)
  if (seen <= 0) return { short: '', all: '' }
  const facts = ([
    ['its bot was paused in Orca', paused],
    ['its bot rested too', rest],
    ['its bot was at work', work],
    ['what its bot did is not known', seen - rest - work],
    ['another worker of the item was at work', peer],
    ['the checks of its pull request ran', checks]
  ] as const).filter(([, ms]) => part(ms) > 0).map(([says, ms], n) => `${says} for ${part(ms)}%${n === 0 ? ' of it' : ''}`)
  const short = part(paused) >= 50 ? `the bot was paused in Orca for ${part(paused)}% of it` : part(Math.max(rest, work)) === 0 ? '' : rest >= work ? `the bot rested too for ${part(rest)}% of it` : `the bot was at work for ${part(work)}% of it`
  // A wait that began before the recording was looked at from then on only.
  return { short, all: `${seen < 0.95 * all ? `Meanwhile, in the ${hours(seen)} of it that Bot Trace looked` : 'Meanwhile'}: ${facts.join(', ')}.` }
}

/** One line for each of those they waited for, five at most. The reasons are inside: a click on one shows only its workers. */
function reasonsHtml(s: Sums, picked: What | null, folds: ReadonlySet<string>): string {
  if (s.still === 0) return '<p class="muted">No worker stood still.</p>'
  const most = s.groups[0].ms
  const beside = besideWords(s.beside)
  const lines = s.groups.map(({ group, ms, why }) => {
    const key = TIMELINE_FOLDS.why(group)
    const open = folds.has(key)
    const short = group === 'bot' ? beside.short : ''
    const kinds = why.map(
      ({ what, ms }) =>
        `<li><button data-action="timeline-why"${attr('data-why', what)} aria-pressed="${what === picked}" title="Show only the workers that waited for this"><span>${esc(WHY[what].label)}</span><b>${esc(hours(ms))}</b></button></li>`
    )
    return (
      `<li><button class="tl-whom" data-action="fold"${attr('data-key', key)} aria-expanded="${open}">${icon('down')}<span>${esc(GROUPS[group])}${short ? ` <em>${esc(short)}</em>` : ''}</span><b>${esc(hours(ms))}</b>` +
      `<i aria-hidden="true"><i${group === 'you' ? ' class="you"' : ''} style="width:${Math.max(1, percent(ms, most))}%"></i></i></button>` +
      (open ? `<ul class="tl-kinds">${kinds.join('')}</ul>${group === 'bot' && beside.all ? `<p class="tl-beside">${esc(beside.all)}</p>` : ''}` : '') +
      '</li>'
    )
  })
  return `<h3>Whom they waited for while they stood still, ${esc(hours(s.still))}</h3><ul class="tl-why">${lines.join('')}</ul>`
}

// ---------------------------------------------------------------------------------------------
// One line of the drawing

const box = (from: number, to: number, y: number, height: number) => `M${from} ${y}h${Math.max(1, to - from)}v${height}h-${Math.max(1, to - from)}z`
const classOf = (what: What) => (waitsForYou(what) ? 'you' : standsStill(what) ? 'still' : what)

/** The times of a lane that nobody recorded: only that it was open then is known. */
function blanks(l: Lane): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = []
  for (const r of l.rounds) {
    let at = r.from
    for (const s of l.spans.filter((s) => s.to > r.from && s.from < r.to)) {
      if (s.from - at > 60_000) out.push({ from: at, to: s.from })
      at = Math.max(at, s.to)
    }
    if (r.to - at > 60_000) out.push({ from: at, to: r.to })
  }
  return out
}

const title = (l: Lane): string => l.title ?? l.item?.title ?? 'A worker without a title'

function lineHtml(l: Lane, g: Draw, picked: boolean): string {
  const by = new Map<string, string>()
  const add = (cls: string, path: string) => by.set(cls, (by.get(cls) ?? '') + path)
  const [first, last] = [l.rounds[0], l.rounds.at(-1)]
  if (!first || !last) return ''
  l.rounds.slice(1).forEach((r, n) => add('line', box(g.x(l.rounds[n].to), g.x(r.from), LANE / 2 - 0.5, 1)))
  for (const b of blanks(l)) add('blank', box(g.x(b.from), g.x(b.to), 0.5, LANE - 1))
  for (const s of l.spans) add(classOf(s.what) + (g.why !== null && s.what !== g.why ? ' off' : ''), box(g.x(s.from), g.x(s.to), 0.5, LANE - 1))
  const label = (s: Span) => {
    const room = ((g.x(s.to) - g.x(s.from)) / UNITS) * g.pixels - 8
    const { short } = WHY[s.what as Why]
    const text = [`${short} · ${hours(lengthOf(s))}`, short, hours(lengthOf(s))].find((t) => textWidth(t, 10.5) <= room)
    return text ? `<i class="${classOf(s.what)}" style="left:${pc(g.x(s.from))}">${esc(text)}</i>` : ''
  }
  const [from, to] = [g.x(first.from), g.x(last.to)]
  const says = `${title(l)}: ${g.at(l.began)} to ${l.to === null ? 'now' : g.at(l.to)}${l.end === 'failed' ? ', failed' : ''}. ${l.still > 0 ? `Stood still ${hours(l.still)}` : 'Did not stand still'}`
  return (
    `<div class="tl-lane"><svg viewBox="0 0 ${UNITS} ${LANE}" preserveAspectRatio="none" aria-hidden="true">${[...by].map(([cls, path]) => `<path class="tl-${cls}" d="${path}"/>`).join('')}</svg>` +
    l.spans.filter((s) => standsStill(s.what) && (g.why === null || s.what === g.why)).map(label).join('') +
    `<button class="tl-bar" data-action="timeline-pick"${attr('data-lane', l.key)} aria-expanded="${picked}"${attr('title', says)}${attr('aria-label', says)} style="left:${pc(from)};width:${pc(to - from)}"></button>` +
    (l.end === 'failed' ? `<b class="tl-failed" style="left:${pc(to)}" title="Failed">✕</b>` : '') +
    '</div>'
  )
}

/** What a picked worker waited for and which commands it ran: the longest ones, in the order of time. */
function detailsHtml(l: Lane, g: Draw, i: TimelineInput): string {
  const all = l.spans.filter((s) => s.what !== 'work')
  const longest = [...all].sort((a, b) => lengthOf(b) - lengthOf(a)).slice(0, DETAILS)
  const rows = longest.sort((a, b) => a.from - b.from).map((s) => {
    const now = l.to === null && s === l.spans.at(-1)
    const when = `<b>${esc(`${g.at(s.from)} to ${now ? 'now' : g.at(s.to)}`)}</b>`
    const long = hours(lengthOf(s))
    const seen = lengthOf(s) - s.unseen
    const part = (ms: number) => percent(ms, seen)
    const share = (ms: number) => (part(ms) >= 100 ? 'all the time' : `for ${part(ms)}% of it`)
    const checks = seen > 0 && part(s.checks) > 0 ? [`the checks of its pull request ran ${share(s.checks)}`] : []
    if (s.what === 'command') {
      const what = s.words !== null ? `: "${s.words}"` : s.tool !== null ? `, with its tool ${s.tool}` : ' of its own in the background'
      return `<li>${when} ${esc(`a command ${now ? 'runs since' : 'ran'} ${long}${what}.${checks.length > 0 ? ` Meanwhile ${checks[0]}.` : ''}`)}</li>`
    }
    const beside = [
      ...(waitsForBot(s.what) && seen > 0 ? part(s.paused) >= 50 ? [`its bot was paused in Orca ${share(s.paused)}`] : s.rest + s.work > 0 ? [s.rest >= s.work ? `its bot was at rest ${share(s.rest)}` : `its bot was at work ${share(s.work)}`] : ['what its bot did is not known'] : []),
      ...(seen > 0 && part(s.peer) > 0 ? [`another worker of the item was at work ${share(s.peer)}`] : []),
      ...checks
    ]
    const lifts = s.what === 'limit' && s.until !== null ? ` It ${s.until > g.d.at ? 'lifts' : 'was to lift'} ${g.at(s.until)}.` : ''
    return `<li>${when} ${esc(`${now ? 'stands' : 'stood'} still ${long}: ${WHY[s.what as Why].says}.${lifts}${beside.length > 0 ? ` Meanwhile ${beside.join(', and ')}.` : ''}`)}</li>`
  })
  const bot = l.bot === null ? undefined : i.bots.get(l.bot)
  const buttons = [
    l.item && bot ? openButton({ key: l.item.key, bot: bot.bot, number: l.item.number, botId: bot.id }, i.opens, `Open item ${l.item.number}`, 'inline') : null,
    bot ? chatButton(bot, `timeline ${bot.bot}`, i.opens, 'Open chat of its bot', 'inline') : null
  ].filter((b) => b !== null)
  const where = [l.bot ?? 'bot not known', ...(l.mac ? [`on ${l.mac}`] : []), `${g.at(l.began)} to ${l.to === null ? 'now' : g.at(l.to)}`, ...(l.end === 'failed' ? ['failed'] : []), ...(l.rounds.length > 1 ? [plural(l.rounds.length, 'round')] : [])]
  const none = l.spans.length === 0 ? 'Only its start and its end are known: it ran while Bot Trace did not record.' : 'It did not stand still, and no command of it ran for 3 minutes.'
  return (
    `<div class="tl-pick"><div class="tl-pick-head"><b>${esc(title(l))}</b><span class="muted">${esc(where.join(' · '))}</span></div>` +
    (rows.length > 0 ? `<ul class="list">${rows.join('')}</ul>` : `<p class="muted">${none}</p>`) +
    (all.length > longest.length ? `<p class="muted">And ${esc(plural(all.length - longest.length, 'shorter one'))}.</p>` : '') +
    (buttons.length > 0 ? `<div class="chat-row">${buttons.map((b) => b.button + b.note).join('')}</div>` : '') +
    '</div>'
  )
}

// ---------------------------------------------------------------------------------------------
// The bots and their items

const grid = (ticks: readonly { x: number }[]) => ticks.map((t) => `<u style="left:${pc(t.x)}"></u>`).join('')

function rowHtml(row: Row, g: Draw, i: TimelineInput, lines: string): string {
  const [first] = row.lanes
  const more = Math.max(...row.lanes.map((l) => l.more))
  const number = row.item ? `<span class="item-num">#${row.item.number}</span> ` : ''
  const known = row.lanes.some((l) => l.spans.length > 0)
  const says = [...(row.item ? [] : ['no item']), row.still > 0 ? `${g.why === null ? 'stood still' : 'waited'} ${hours(row.still)}` : known ? 'did not stand still' : 'only start and end known', ...(more > 0 ? [`+${plural(more, 'more item')}`] : [])]
  const name = row.item?.title ?? title(first)
  const merged = row.item ? g.d.merged.filter((m) => m.item === row.item?.key) : []
  const picked = row.lanes.find((l) => l.key === i.state.lane)
  return (
    `<div class="tl-row tl-item"><div class="tl-label"><span class="tl-title"${attr('title', name)}>${number}${esc(name)}</span><small>${esc(says.join(' · '))}</small></div>` +
    `<div class="tl-plot">${lines}${row.lanes.map((l) => lineHtml(l, g, l === picked)).join('')}` +
    merged.map((m) => `<b class="tl-merged" style="left:${pc(g.x(m.at))}"${attr('title', `Pull request ${m.number} merged, about ${g.at(m.at)}`)}>◆</b>`).join('') +
    `</div></div>${picked ? detailsHtml(picked, g, i) : ''}`
  )
}

/** The outline of what lies between two heights, over the parts of the period where there is any: one step after the other, so
 * that its edge is around it and not between its parts. */
function areaPath(parts: readonly { low: number; high: number }[], most: number): string {
  let path = ''
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].high === parts[i].low) continue
    const start = i
    while (i < parts.length && parts[i].high > parts[i].low) i++
    const run = parts.slice(start, i).map((p, n) => ({ ...p, x: start + n }))
    path += `M${start} ${most - run[0].high}${run.map((p) => `V${most - p.high}H${p.x + 1}`).join('')}${[...run].reverse().map((p) => `V${most - p.low}H${p.x}`).join('')}z`
  }
  return path
}

const SHADES = ['work', 'command', 'still', 'blank'] as const
/** How many workers of a bot were open, and in which state: the shades of the bars, one on the other. */
function crowdHtml(b: BotLanes, g: Draw): string {
  const n = 120
  const crowd = crowdOf(b.rows.flatMap((r) => r.lanes), g.d.from, g.d.at, n)
  const most = Math.max(1, ...crowd.map((c) => SHADES.reduce((sum, s) => sum + c[s], 0)))
  const paths = SHADES.map((shade, i) => {
    const below = (c: (typeof crowd)[number]) => SHADES.slice(0, i).reduce((sum, s) => sum + c[s], 0)
    const path = areaPath(crowd.map((c) => ({ low: below(c), high: below(c) + c[shade] })), most)
    return path && `<path class="tl-${shade}" d="${path}"/>`
  })
  return `<svg viewBox="0 0 ${n} ${most}" preserveAspectRatio="none" role="img"${attr('aria-label', `Up to ${plural(most, 'worker')} open at once`)}>${paths.join('')}</svg>`
}

function botHtml(b: BotLanes, g: Draw, i: TimelineInput, lines: string): string {
  const shut = i.folds.has(TIMELINE_FOLDS.bot(b.bot))
  const all = i.folds.has(TIMELINE_FOLDS.rows(b.bot))
  // The picked one stays, also when others have stood still for longer meanwhile.
  const some = b.rows.filter((r, n) => all || n < ROWS || r.lanes.some((l) => l.key === i.state.lane))
  const server = i.bots.get(b.bot ?? '')?.server ?? null
  const paused = b.bot !== null && i.paused.has(b.bot)
  const open = b.open > 0 ? `${b.atWork} of ${b.open} at work` : 'none open'
  const says = `${paused ? (b.atWork > 0 ? `paused · ${open}` : 'paused in Orca') : open} · ${b.still === 0 ? 'did not stand still' : `${g.why === null ? 'stood still' : 'waited for this'} ${hours(b.still)}`}`
  return (
    `<section class="tl-bot"><div class="tl-row"><button class="tl-name" data-action="fold"${attr('data-key', TIMELINE_FOLDS.bot(b.bot))} aria-expanded="${!shut}">${icon('down')}${deviceDot(i.colors.get(server ?? '') ?? HOST_COLORS)}<span><b>${esc(b.bot ?? 'Bot not known')}</b>${server !== null && i.colors.size > 1 ? `<em>${esc(server)}</em>` : ''}</span><small>${esc(says)}</small></button>` +
    `<div class="tl-plot tl-crowd">${lines}${crowdHtml(b, g)}</div></div>` +
    (shut ? '' : some.map((r) => rowHtml(r, g, i, lines)).join('')) +
    (shut || b.rows.length <= ROWS ? '' : `<div class="tl-more">${foldButton(TIMELINE_FOLDS.rows(b.bot), `${plural(b.rows.length - some.length, 'more item')}`, all)}</div>`) +
    '</section>'
  )
}

/** When a server was not recorded, over all bots. */
function gapsHtml(d: TimelineData, g: Draw, mac: string, lines: string): string {
  const gaps = d.gaps.filter((x) => mac === ALL || x.mac === mac)
  if (gaps.length === 0) return ''
  const by = new Map<string, number>()
  for (const x of gaps) by.set(x.mac, (by.get(x.mac) ?? 0) + Math.min(d.at, x.to) - Math.max(d.from, x.from))
  const names = [...by].sort((a, b) => b[1] - a[1]).map(([name, ms]) => `${name} ${hours(ms)}`)
  return (
    `<div class="tl-row tl-gaps"><div class="tl-label"><span${attr('title', names.join(', '))}>${esc(`Not recorded: ${names.join(', ')}`)}</span></div><div class="tl-plot">${lines}` +
    gaps.map((x) => `<i style="left:${pc(g.x(x.from))};width:${pc(g.x(x.to) - g.x(x.from))}"${attr('title', `${x.mac}: ${g.at(x.from)} to ${g.at(x.to)}`)}></i>`).join('') +
    '</div></div>'
  )
}

const KEY =
  '<span><i class="tl-k you"></i>waits for you</span><span><i class="tl-k blank"></i>only start and end known</span><span><b class="tl-merged">◆</b>merged</span><span><b class="tl-failed">✕</b>failed</span>'

const EXPLAIN =
  '<div class="legend-body"><p><b>At work</b>: its chat writes, thinks or runs something short. <b>A command runs</b>: it waits for a command of its own in the background, or the tool it uses was started 3 minutes ago or more and nothing has changed since. A command that only waits for something else looks the same; the checks are those of its pull request. <b>Stands still</b>: its chat is at rest. The small picture beside a bot adds up its workers in the same three shades.</p>' +
  '<p>A worker that stands still goes on only when a message comes, somebody answers, a limit lifts or a command ends. So this tab says who has the next move, and not why that takes long. What was true meanwhile, such as that the bot rested too, stands beside it as a fact and no reason. <b>Perhaps nobody</b>: the worker only sent a note, which wakes no bot, or it has not begun with a message that came. Click a line for its reasons, and a reason for its workers.</p>' +
  '<p>A bot that is <b>paused in Orca</b> is called so, as no message wakes it. A bot that somebody told to stop looks like any other that is at rest: then only the number of workers that stand still now says it.</p>' +
  '<p>The numbers on top and the reasons count only what this device recorded: from its first look at each server on, and without the times in the line "Not recorded". A bar, and the time beside its name, also show when a rest began before that.</p>' +
  '<p>Bot Trace looks once a minute. Where Orca says when something began, that is exact; an end is exact to about a minute, and what lasts less than a minute can be missed. Follow-ups in the same chat are on one line, with a thin line between them. A worker with several items stands once, with the first. The times are those of this computer.</p>' +
  '<p>Workers that are done while their chat is still open do not count. The record goes back 3 days at most, and stays in Bot Trace\'s storage on this computer: titles, times and reasons, no message and no command.</p></div>'

/** The tab without its header. */
export function renderTimelineTab(i: TimelineInput): string {
  const { data: d } = i.state
  if (d === undefined) return i.state.error ? '' : '<p class="muted">Reading what was recorded…</p>'
  if (d === null) return '<p class="muted">Bot Trace has just begun to record what the workers do. The first numbers come in a minute or two.</p>'
  const pixels = Math.max(100, i.width < NARROW ? i.width - PADDING : i.width - PADDING - labelWidth(i.width))
  const x = (at: number) => Math.round((UNITS * (Math.min(d.at, Math.max(d.from, at)) - d.from)) / (d.at - d.from))
  const at = timeIn(i.timeZone, d.at)
  const lanes = lanesOf(d, i)
  const sums = sumsOf(lanes)
  // A reason nobody waits for any more is no filter.
  const why = i.state.why !== null && sums.groups.some((g) => g.why.some((w) => w.what === i.state.why)) ? i.state.why : null
  const g: Draw = { d, x, pixels, at, why }
  const ticks = ticksOf(d.from, d.at, pixels, 62, i.timeZone).map((t) => ({ ...t, x: x(t.at) }))
  const lines = grid(ticks)
  const bots = rowsByBot(lanes, { why, over: i.long ? LONG : 0 })
  const done = d.done.filter((x) => i.mac === ALL || x.mac === i.mac).reduce((sum, x) => sum + x.workers, 0)
  // Each server from its own first reading on, as one can come later.
  const starts = [...seenBy(d)].filter(([mac]) => i.mac === ALL || mac === i.mac).map(([mac, [first]]) => ({ mac, from: first.from }))
  const since = Math.min(...starts.map((s) => s.from), ...(starts.length === 0 ? [d.since] : []))
  const later = starts.filter((s) => s.from - since > LONGEST_STEP && s.from > d.from)
  const notes = [
    ...(d.cut !== null && d.cut > d.from ? [`There was too much to keep, so before ${at(d.cut)} the oldest workers are missing.`] : []),
    ...(since > d.from ? [`This device has recorded since ${at(since)}; each of your devices keeps its own record. The numbers on top count from then on: of what ran before, only the start and the end are known.`] : []),
    ...later.map((s) => `${s.mac} has been recorded since ${at(s.from)}, and counts from then on.`),
    ...(done > 0 && i.bot === ALL ? [`${plural(done, 'worker is', 'workers are')} done with ${done === 1 ? 'its' : 'their'} chat still open: ${done === 1 ? 'it does' : 'they do'} not count here.`] : [])
  ]
  if (lanes.length === 0) return `<p class="muted">No worker was open in this time.</p>${notes.map((n) => `<p class="muted">${esc(n)}</p>`).join('')}`
  // The word "now" has its own room at the right end.
  const axis = ticks.filter((t) => ((UNITS - t.x) / UNITS) * pixels > 52 && (t.x / UNITS) * pixels > 14)
  return (
    `<div class="tl" style="--tl-label:${labelWidth(i.width)}px">` +
    (sums.all > 0 ? sumsHtml(sums, since > d.at - TIMELINE_KEEP ? at(since) : null, nowWords(lanes, i, d.at)) + reasonsHtml(sums, why, i.folds) : '') +
    `<div class="tl-tools"><label class="switch"><input type="checkbox" data-action="timeline-long"${i.long ? ' checked' : ''}> Only those that stood still over 1 hour</label>${foldButton(TIMELINE_FOLDS.explain, 'Explain', i.folds.has(TIMELINE_FOLDS.explain))}</div>` +
    (i.folds.has(TIMELINE_FOLDS.explain) ? EXPLAIN : '') +
    `<div class="tl-row tl-axis"><span></span><div class="tl-plot">${axis.map((t) => `<span style="left:${pc(t.x)}">${esc(t.label)}</span>`).join('')}<span class="now">now</span></div></div>` +
    gapsHtml(d, g, i.mac, lines) +
    (bots.length === 0 ? `<p class="muted">${why !== null || i.long ? 'No worker is left with this filter.' : 'No worker was open in this time.'}</p>` : bots.map((b) => botHtml(b, g, i, lines)).join('')) +
    `<div class="tl-foot"><div class="tl-key">${KEY}</div>${notes.map((n) => `<p>${esc(n)}</p>`).join('')}</div></div>`
  )
}

/** Three shades of one blue for what a worker does, from full to pale. The palest is what one looks for, so it has an edge that is
 * seen on both backgrounds. Orange is only for what waits for the user, as everywhere. */
export const TIMELINE_CSS = `
.bt { --tl-work: #5b9bf0; --tl-command: #34639f; --tl-still: #203552; --tl-edge: #6f9bd6; --tl-ink: #d3e2f7; }
.light .bt { --tl-work: #2f74d8; --tl-command: #8db5ec; --tl-still: #dce8f8; --tl-edge: #4d79b8; --tl-ink: #234069; }
.tl-sum { margin: 12px 0 4px; }
.tl-sum p { margin: 0 0 7px; }
.tl-split { display: flex; gap: 2px; height: 14px; }
.tl-split .tl-k { min-width: 2px; border-radius: 3px; }
.tl-k { box-sizing: border-box; }
.tl-k.work { background: var(--tl-work); }
.tl-k.command { background: var(--tl-command); }
.tl-k.still { background: var(--tl-still); border: 1px solid var(--tl-edge); }
.tl-k.you { background: #f59e0b; }
.tl-k.blank { border: 1px dashed var(--orca-muted-foreground); }
.tl-key { display: flex; flex-wrap: wrap; gap: 3px 14px; font-size: 12px; color: var(--orca-muted-foreground); }
.tl-sum .tl-key { margin-top: 5px; }
.tl-sum .tl-now { margin: 5px 0 0; }
.tl-sum + h3 { margin-top: 9px; }
.tl-key b { color: var(--orca-foreground); font-weight: 600; }
.tl-key .tl-k { display: inline-block; width: 12px; height: 9px; border-radius: 2px; margin-right: 5px; }
.tl-key .tl-merged, .tl-key .tl-failed { position: static; transform: none; margin-right: 4px; }
.tl-why, .tl-kinds { list-style: none; margin: 0; padding: 0; }
.tl-why { display: grid; grid-template-columns: 1fr 1fr; gap: 0 24px; align-items: start; }
.tl-why button { box-sizing: border-box; width: 100%; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 8px; padding: 4px 0; border: 0; background: none; color: inherit; font: inherit; font-size: 12.5px; text-align: left; cursor: pointer; }
.tl-why .tl-whom { grid-template-columns: 14px minmax(0, 1fr) auto; align-items: center; }
.tl-whom span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tl-whom em { font-style: normal; font-size: 12px; margin-left: 4px; color: var(--orca-muted-foreground); }
.tl-kinds { padding: 0 0 2px 22px; }
.tl-kinds button { padding: 2px 0; }
.tl-kinds button:hover span, .tl-kinds [aria-pressed="true"] span { text-decoration: underline; text-underline-offset: 3px; }
.tl-kinds [aria-pressed="true"] span { font-weight: 600; }
.tl-why b { font-variant-numeric: tabular-nums; font-weight: 600; }
.tl-why button > i { grid-column: 1 / -1; height: 5px; border-radius: 3px; background: var(--bt-line); }
.tl-why i > i { display: block; height: 5px; border-radius: 3px; background: var(--orca-muted-foreground); }
.tl-why i > i.you { background: #f59e0b; }
.tl-beside { margin: 0 0 6px 22px; font-size: 12.5px; color: var(--orca-muted-foreground); }
.tl-tools { display: flex; flex-wrap: wrap; gap: 0 14px; align-items: center; margin: 6px 0 0; }
.tl-tools .switch input { vertical-align: -2px; margin: 0 4px 0 0; }
.tl-foot { border-top: 1px solid var(--bt-line); padding-top: 8px; font-size: 12px; color: var(--orca-muted-foreground); }
.tl-foot p { margin: 6px 0 0; }
.tl-row { display: grid; grid-template-columns: var(--tl-label) minmax(0, 1fr); align-items: center; }
.tl-plot { position: relative; min-width: 0; }
.tl-plot > u { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--bt-line); }
.tl-axis { position: sticky; top: 0; z-index: 3; background: var(--orca-background); font-size: 11px; color: var(--orca-muted-foreground); }
.tl-axis .tl-plot { height: 20px; }
.tl-axis .tl-plot span { position: absolute; top: 2px; transform: translateX(-50%); white-space: nowrap; }
.tl-axis .tl-plot .now { right: 0; transform: none; font-weight: 600; color: var(--orca-foreground); }
.tl-gaps .tl-plot { height: 9px; }
.tl-gaps i { position: absolute; top: 0; bottom: 0; min-width: 2px; border-radius: 2px; background: repeating-linear-gradient(135deg, var(--orca-muted-foreground) 0 1px, transparent 1px 4px); box-shadow: inset 0 0 0 1px var(--orca-muted-foreground); opacity: .8; }
.tl-bot { border-top: 1px solid var(--bt-line); padding: 5px 0 7px; }
.tl-name { box-sizing: border-box; display: grid; grid-template-columns: 14px 9px minmax(0, 1fr); gap: 0 6px; align-items: center; padding: 3px 8px 3px 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; min-width: 0; }
.tl-name span { display: flex; gap: 0 7px; align-items: baseline; min-width: 0; }
.tl-name em { flex: 0 10 auto; min-width: 30px; font-style: normal; font-size: 11.5px; color: var(--orca-muted-foreground); }
.tl-name b, .tl-name em, .tl-name small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tl-name small { grid-column: 3; font-size: 11.5px; color: var(--orca-muted-foreground); }
.tl-crowd { height: 32px; }
.tl-crowd svg { position: absolute; inset: 2px 0 1px; width: 100%; height: calc(100% - 3px); overflow: visible; }
.tl-crowd path { vector-effect: non-scaling-stroke; }
.tl-label { min-width: 0; padding: 3px 10px 3px 29px; font-size: 12.5px; line-height: 1.35; }
.tl-label > span { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
.tl-label small { display: block; overflow: hidden; text-overflow: ellipsis; font-size: 11.5px; white-space: nowrap; color: var(--orca-muted-foreground); }
.tl-item .tl-plot { padding: 3px 0; }
.tl-lane { position: relative; height: ${LANE}px; margin: 2px 0; }
.tl-lane svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.tl-lane path { vector-effect: non-scaling-stroke; }
.tl-work { fill: var(--tl-work); }
.tl-command { fill: var(--tl-command); }
.tl-still { fill: var(--tl-still); stroke: var(--tl-edge); stroke-width: 1; }
.tl-you { fill: #f59e0b; }
.tl-line { fill: var(--orca-muted-foreground); }
.tl-blank { fill: none; stroke: var(--orca-muted-foreground); stroke-width: 1; stroke-dasharray: 3 2; }
.tl-lane .off { opacity: .3; }
.tl-lane > i { position: absolute; top: 0; z-index: 1; padding-left: 5px; font: 500 10.5px/${LANE}px var(--orca-font-sans, system-ui); white-space: nowrap; color: var(--tl-ink); pointer-events: none; }
.tl-lane > i.you { color: #1f1300; }
.tl-bar { position: absolute; top: -2px; bottom: -2px; min-width: 8px; padding: 0; border: 0; border-radius: 4px; background: none; cursor: pointer; }
.tl-bar:hover, .tl-bar[aria-expanded="true"] { box-shadow: 0 0 0 2px #6366f1; }
.tl-merged, .tl-failed { position: absolute; font-size: 12px; line-height: ${LANE}px; text-shadow: 0 0 3px var(--orca-background), 0 0 3px var(--orca-background); }
.tl-key .tl-merged, .tl-merged { color: var(--bt-green); }
.tl-key .tl-failed, .tl-failed { color: var(--bt-red); }
.tl-plot > .tl-merged { top: 50%; z-index: 2; transform: translate(-50%, -50%); font-size: 13px; }
.tl-lane > .tl-failed { top: 0; margin-left: 4px; }
.tl-pick { margin: 6px 0 8px; padding: 9px 11px; border: 1px solid var(--bt-line); border-radius: 8px; background: var(--bt-raise); font-size: 12.5px; overflow-wrap: anywhere; }
.tl-pick-head { display: flex; flex-wrap: wrap; gap: 0 8px; }
.tl-pick p { margin: 4px 0 0; }
.tl-pick .list > li { padding: 5px 0; }
.tl-pick .list > li:last-child { border: 0; padding-bottom: 0; }
.tl-more { padding-left: 23px; }
@media (max-width: ${NARROW - 1}px) {
  .tl-row, .tl-why { grid-template-columns: minmax(0, 1fr); }
  .tl-axis > span { display: none; }
  .tl-label { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0 10px; align-items: baseline; padding: 7px 0 2px; }
  .tl-label small { max-width: 160px; }
  .tl-crowd { height: 24px; }
  .tl-more { padding-left: 0; }
}
`
