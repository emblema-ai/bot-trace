// What is live, one by one: the list behind the badge "live", the same rows in the details of a bot,
// and the two rows that say how the bots and the workers are split between the devices. Pure functions.
import { DOING, HOST_COLORS, graphMarks, liveCount, type Device, type Graph, type GraphNode, type LiveMark } from './graph'
import type { OwnChat, WorkItem } from './model'
import { attr, esc, foldButton, hhmm, icon, openNote, plural, span, textWidth } from './parts'
import { ALL, type LiveRow, type Snapshot } from './snapshot'
import type { OpenContext } from './view'

/** What a press on a row opens in Orca. */
type Target = { kind: 'item'; item: WorkItem } | { kind: 'chat'; bot: string; server: string } | null

const STATUS: Record<string, string> = { needs_you: 'needs you', waiting: 'waiting', planned: 'planned' }

/** "#41", and what sets the item apart: that it is not in progress, or another bot's. */
function itemTag(i: WorkItem, bot: string): string {
  const more = [i.bot === bot ? '' : `of ${i.bot}`, STATUS[i.status] ?? ''].filter(Boolean).join(', ')
  return `<span class="item-num">#${i.number}</span>${more ? ` <span class="live-tag">${esc(more)}</span>` : ''}`
}

const openChat = (bot: string, ctx: OpenContext): Target => {
  const of = ctx.bots.get(bot)
  return of?.id ? { kind: 'chat', bot, server: of.server } : null
}
const openItem = (item: WorkItem): Target => (item.botId ? { kind: 'item', item } : null)

/**
 * A row that opens something in Orca: a real button, so the keyboard has it too. Without a target it
 * only says what it says. `key` names this one row, as two rows can open the same item.
 */
function rowButton(key: string, target: Target, inner: string, ctx: OpenContext, cls = 'live-open'): string {
  if (!target) return `<div class="${cls}">${inner}</div>`
  const [action, title] =
    target.kind === 'item'
      ? [`data-action="open-item"${attr('data-key', target.item.key)}${attr('data-row', key)}`, `Open ${target.item.bot}'s item ${target.item.number} in Orca`]
      : [`data-action="open-chat"${attr('data-key', key)}${attr('data-server', target.server)}${attr('data-name', target.bot)}`, `Show ${target.bot} and its Home chat in Orca`]
  const state = ctx.states[key]
  const note = state?.state === 'opening' ? '<span class="meta">Opening…</span>' : openNote(state, target.kind === 'item' ? 'the item' : `the chat of ${target.bot}`)
  return `<button class="${cls}" ${action}${attr('title', title)}${state?.state === 'opening' ? ' disabled' : ''}>${inner}${icon('open')}</button>${note ? `<p class="live-note">${note}</p>` : ''}`
}

const body = (lines: readonly string[]) => `<span class="live-body">${lines.filter(Boolean).join('')}</span>`

/** "working for 12m", and by the pointer the time it began. */
const lasting = (words: string, since: number | null, now: number) =>
  since === null ? `<b>${esc(words)}</b>` : `<span${attr('title', `Since ${hhmm(since, now)} UTC`)}><b>${esc(words)}</b> for ${esc(span(now - since))}</span>`

function chatRow(c: OwnChat, label: string, key: string, now: number, ctx: OpenContext): string {
  const meta = `<span class="meta">${lasting('working', c.since, now)} · the bot's own chat</span>`
  return `<li class="live-row">${rowButton(key, openChat(c.bot, ctx), `<i class="key-live chat"></i>${body([`<span class="live-title">${esc(label)}</span>`, meta])}`, ctx)}</li>`
}

/**
 * A worker. The items it is linked to come first, as a worker keeps the title of its first job; its own
 * title is below them. Which of several items it works on this minute, Orca does not say.
 */
function workerRow(w: LiveRow, now: number, ctx: OpenContext): string {
  const key = `row ${w.dispatch || `${w.bot} ${w.label}`}`
  const [first, ...others] = w.items ?? []
  const own = w.work === null ? w.label : `${w.work.followUp ? 'Follow-up of ' : ''}${w.work.title}`
  const noItem = w.items === null ? '<span title="The items of its bot could not be read">item not known</span>' : '<span title="No open item in Orca is linked to this worker">no item</span>'
  const started = w.work?.startedAt ?? null
  const home = ctx.bots.get(w.bot)?.server
  const facts = [
    first ? '' : noItem,
    lasting(w.doing === null ? 'state not known' : DOING[w.doing], w.since, now),
    started === null ? '' : `<span${attr('title', `Since ${hhmm(started, now)} UTC`)}>started ${esc(span(now - started))} ago</span>`,
    w.mac === home ? '' : `on ${esc(w.mac)}`
  ]
  const lines = [
    `<span class="live-title">${first ? `${esc(first.title)} ${itemTag(first, w.bot)}` : esc(own)}</span>`,
    first ? `<span class="live-own">Worker: ${esc(own)}</span>` : '',
    `<span class="meta">${facts.filter(Boolean).join(' · ')}</span>`
  ]
  const more = `more ${key}`
  const open = ctx.folds.has(more)
  const fold =
    others.length > 0
      ? `<div class="live-more-items">${foldButton(more, `+${plural(others.length, 'more item')}`, open, others.map((i) => `#${i.number} ${i.title}`).join('\n'))}` +
        (open ? `<ul class="list">${others.map((i) => `<li>${rowButton(`${key} ${i.key}`, openItem(i), body([`<span>${esc(i.title)} ${itemTag(i, w.bot)}</span>`]), ctx, 'live-open small')}</li>`).join('')}</ul>` : '') +
        '</div>'
      : ''
  return `<li class="live-row">${rowButton(key, (first && openItem(first)) ?? openChat(w.bot, ctx), `<i class="key-live"></i>${body(lines)}`, ctx)}${fold}</li>`
}

/** A row for each of these marks: what the graph draws is what the list shows. */
export function liveRows(live: readonly LiveMark[], now: number, ctx: OpenContext): string {
  return `<ul class="list live-rows">${live.map((l, i) => (l.kind === 'chat' ? chatRow(l.chat, l.label, `row chat ${l.chat.bot} ${i}`, now, ctx) : workerRow(l.worker, now, ctx))).join('')}</ul>`
}

/**
 * The items in progress that no row of a worker has. They are no part of the live number. `bot`: the
 * details of one bot, which need not name it. Nothing at all when there are none.
 */
export function looseItems(g: Graph, snap: Snapshot, now: number, ctx: OpenContext, bot: string | null = null): string {
  const mine = <T extends WorkItem>(items: readonly T[]) => items.filter((i) => bot === null || i.bot === bot)
  const chatWorks = new Set(snap.ownChats.map((c) => c.bot))
  const row = (i: WorkItem, why: string) => {
    const facts = [bot === null ? `<b>${esc(i.bot)}</b>` : '', `<span${attr('title', `${hhmm(i.changedAt, now)} UTC`)}>changed ${esc(span(now - i.changedAt))} ago</span>`, esc(why)]
    return `<li class="live-row">${rowButton(`row item ${i.key}`, openItem(i), body([`<span class="live-title">${esc(i.title)} <span class="item-num">#${i.number}</span></span>`, `<span class="meta">${facts.filter(Boolean).join(' · ')}</span>`]), ctx)}</li>`
  }
  const block = (title: string, note: string, rows: readonly string[]) => (rows.length === 0 ? '' : `<h3>${esc(title)} (${rows.length})</h3><p class="live-hint">${esc(note)}</p><ul class="list live-rows">${rows.join('')}</ul>`)
  return (
    block('In progress, no worker', 'No open worker is linked to these items. The bot may still work on them itself.', mine(g.noWorker).map((i) => row(i, chatWorks.has(i.bot) ? "the bot's chat is working" : ''))) +
    block(
      "In progress, worker can't be seen",
      'They have a worker, but whether it still runs is not known now.',
      mine(g.workerUnseen).map((i) => row(i, i.on === null ? 'its worker began after the workers were read' : `its worker runs on ${i.on}, which is not reachable`))
    )
  )
}

/** "Docs Bot 2, bot unknown 1" */
const tally = (rows: readonly { name: string; n: number }[]) => rows.map((r) => `${r.name} ${r.n}`).join(', ')

/** The workers that run, or may run, but are in no bot's number, so that nobody has to wonder. */
export function notCounted(snap: Snapshot, devices: readonly Device[], bot: string): string[] {
  const unknown = bot === ALL ? devices.flatMap((d) => (d.workers && d.workers.unknownBot > 0 ? [{ name: d.mac, n: d.workers.unknownBot }] : [])) : []
  const n = unknown.reduce((sum, u) => sum + u.n, 0)
  const away = snap.notReached.filter((r) => bot === ALL || r.bot === bot)
  const off = [...new Set([...devices.filter((d) => d.workers === null).map((d) => d.mac), ...away.map((r) => r.mac)])]
  return [
    ...(n > 0 ? [`${plural(n, 'more live worker')} ${n === 1 ? 'is' : 'are'} of a bot that is not known (${tally(unknown)}). The row Workers counts ${n === 1 ? 'it' : 'them'}, the number live does not.`] : []),
    ...off.map((mac) => {
      const here = away.filter((r) => r.mac === mac)
      const sum = here.reduce((s, r) => s + r.workers, 0)
      const last = sum === 0 ? (bot === ALL ? 'its workers are not counted' : `a worker of ${bot} there would not be counted`) : `${plural(sum, 'worker')} that ran there when last heard of ${sum === 1 ? 'is' : 'are'} not counted${bot === ALL ? `: ${tally(here.map((r) => ({ name: r.bot ?? 'bot unknown', n: r.workers })))}` : ''}`
      return `${mac} is not reachable, so ${last}.`
    })
  ]
}

/** The dot of a device, in its one colour. */
export const deviceDot = (index: number) => `<i class="key-dot mac-${Math.min(index, HOST_COLORS)}"></i>`

/** The list behind the badge: a row for each mark on the graph, by bot, the one with the most first. */
export function renderLiveList(g: Graph, snap: Snapshot, devices: readonly Device[], bot: string, now: number, ctx: OpenContext): string {
  const live = liveCount(graphMarks(g).live)
  const bots = g.nodes.filter((n) => n.live.length > 0).sort((a, b) => b.live.length - a.live.length || a.label.localeCompare(b.label))
  const head = (n: GraphNode) => {
    const at = devices.find((d) => d.mac === n.mac)
    return `<h3 class="live-bot">${deviceDot(at?.index ?? HOST_COLORS)}<span>${esc(n.label)}</span> <span class="n">${n.live.length}</span><span class="muted">${esc(n.mac ?? '')}</span></h3>`
  }
  return (
    `<section class="block pick live-list" id="live-list"><div class="pick-head"><h2>Live ${live.all}</h2><span class="muted">${esc(`${plural(live.workers, 'worker')}, ${plural(live.chats, 'bot chat')}`)}</span>` +
    '<button class="btn ghost" data-action="live" data-close title="Close">Close</button></div>' +
    (bots.length > 0 ? bots.map((n) => head(n) + liveRows(n.live, now, ctx)).join('') : '<p class="muted">No worker is live, and no chat of a bot works.</p>') +
    notCounted(snap, devices, bot).map((line) => `<p class="live-hint">${esc(line)}</p>`).join('') +
    looseItems(g, snap, now, ctx) +
    '</section>'
  )
}

// ---------------------------------------------------------------------------------------------
// The two rows of the devices

const FONT = 11.5
/** The least of a name that still tells one device from the other; the rest is cut with "…". */
const NAME_MIN = 52
const GAP = 12
/** "Workers" at the start, and "Explain" at the end. */
const AROUND = 52 + 66 + 2 * GAP
const BAR = 24
const OFF = 'not reachable'

/** How many devices go side by side: all of them if they fit, else as many in each line as leaves the
 * lines alike. `columns`: the least width of each, all 0 where even one does not fit. */
export function devicesPerLine(devices: readonly Device[], width: number): { per: number; columns: number[] } {
  const needs = devices.map((d) => {
    const number = (n: number) => textWidth(` ×${n}`, FONT)
    return Math.ceil(14 + Math.min(NAME_MIN, textWidth(d.mac, FONT)) + Math.max(number(d.bots), d.workers === null ? textWidth(` ${OFF}`, FONT) : number(d.workers.all)))
  })
  const most = devices.length
  for (let lines = 1; lines <= most; lines++) {
    const per = Math.ceil(most / lines)
    const columns = Array.from({ length: per }, (_, c) => Math.max(...needs.filter((_, i) => i % per === c)))
    if (AROUND + columns.reduce((sum, w) => sum + w + GAP, 0) + (lines === 1 ? BAR : 0) <= width) return { per, columns }
  }
  return { per: 1, columns: [0] }
}

/** "9 working, 2 at rest" */
export function doingWords(doing: Device['workers']): string {
  if (!doing) return OFF
  const n = (of: LiveRow['doing']) => doing.doing.filter((d) => d === of).length
  const wait = n('command') + n('answer')
  return [n('working') ? `${n('working')} working` : '', wait ? `${wait} waiting` : '', n('resting') ? `${n('resting')} at rest` : '', n(null) ? `${n(null)} of a state not known` : ''].filter(Boolean).join(', ')
}

/**
 * How the bots on the graph are split between the Orcas they live on, and the live workers between those
 * they run on: every device in both rows, in the same place and colour, and a bar of each split. A
 * device without a worker is free, so its zero is as bright as the other numbers.
 */
export function deviceRows(devices: readonly Device[], width: number): string {
  if (devices.length === 0) return ''
  const { per, columns } = devicesPerLine(devices, width)
  const last = devices.length % per || per
  const row = (name: string, one: string, on: string, count: (d: Device) => number | null, about: (d: Device) => string) => {
    const cells = devices.map((d, i) => {
      const n = count(d)
      const place = `grid-column:${(i % per) + 2}`
      const zero = n === 0 && one === 'bot' ? ' zero' : ''
      return `<span class="dev${zero}" style="${place}"${attr('title', about(d))}>${deviceDot(d.index)}<span class="dev-name">${esc(d.mac)}</span>${n === null ? `<span class="dev-off">${OFF}</span>` : `<b><u>×</u>${n}</b>`}</span>`
    })
    const split = devices.map((d) => ({ d, n: count(d) ?? 0 })).filter((s) => s.n > 0)
    const bar =
      split.length > 1
        ? `<span class="bar" style="grid-column:${last + 2}/-1" role="img"${attr('aria-label', split.map((s) => `${plural(s.n, one)} ${on} ${s.d.mac}`).join(', '))}>${split.map((s) => `<i class="mac-${Math.min(s.d.index, HOST_COLORS)}" style="flex-grow:${s.n}"></i>`).join('')}</span>`
        : ''
    return `<span class="dev-label">${name}</span>${cells.join('')}${bar}`
  }
  return (
    `<span class="devices" style="grid-template-columns:max-content ${columns.map((w) => `minmax(${w}px,max-content)`).join(' ')} minmax(${per === devices.length ? BAR : 0}px,1fr)">` +
    row('Bots', 'bot', 'on', (d) => d.bots, (d) => `${plural(d.bots, 'bot')} on the graph ${d.bots === 1 ? 'lives' : 'live'} on ${d.mac}`) +
    row('Workers', 'worker', 'on', (d) => d.workers?.all ?? null, (d) =>
      d.workers === null
        ? `${d.mac} is not reachable now, so its workers are not known`
        : `${plural(d.workers.all, 'live worker')} on ${d.mac}${d.workers.all > 0 ? `: ${doingWords(d.workers)}` : ''}${d.workers.unknownBot > 0 ? `. The bot of ${d.workers.unknownBot} is not known` : ''}`
    ) +
    '</span>'
  )
}

export const LIVE_CSS = `
.marks .m-live { font-family: inherit; }
.marks .m-live .icon { width: 11px; height: 11px; margin: 0 -2px 0 -1px; }
.marks .m-live[aria-expanded="true"] { background: color-mix(in srgb, #22c55e 34%, transparent); box-shadow: inset 0 0 0 1px var(--bt-green); }
.devices { flex: 1 1 0; min-width: 0; display: grid; align-items: center; gap: 3px ${GAP}px; }
.dev-label { grid-column: 1; }
.dev { display: inline-flex; align-items: center; gap: 5px; min-width: 0; white-space: nowrap; }
.dev .key-dot, .dev b, .dev-off { flex: none; }
.dev-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.dev-off { font-style: italic; }
.devices .bar { display: flex; align-items: stretch; gap: 2px; height: 6px; }
.live-bot { display: flex; align-items: center; gap: 6px; margin: 14px 0 2px; font-size: 13px; color: var(--orca-foreground); }
.live-bot .n { color: var(--bt-green); }
.live-bot .muted { margin-left: auto; font-size: 11.5px; font-weight: 400; }
.live-rows > li.live-row { padding: 0; border-bottom: 1px solid var(--bt-line); }
.live-open { display: flex; align-items: flex-start; gap: 9px; width: 100%; box-sizing: border-box; font: inherit; text-align: left; color: inherit; background: none; border: 0; border-radius: 6px; padding: 7px 6px; }
.live-open.small { padding: 4px 6px; font-size: 12.5px; }
button.live-open { cursor: pointer; }
button.live-open:hover { background: var(--orca-accent); }
.live-open > .key-live { flex: none; margin: 6px 1px 0 2px; }
.live-open > .key-live.chat { box-sizing: border-box; width: 6px; height: 6px; }
.live-open > .icon { color: var(--orca-muted-foreground); margin-top: 3px; opacity: .55; }
.live-open:is(:hover, :focus-visible) > .icon { opacity: 1; }
.live-body { flex: 1; min-width: 0; display: grid; gap: 1px; overflow-wrap: anywhere; }
.live-title { font-weight: 600; }
.live-own { font-size: 12px; }
.live-body .meta b { font-weight: 600; color: var(--orca-foreground); }
.live-tag { font-size: 11px; font-weight: 400; color: var(--orca-muted-foreground); }
.live-more-items { margin: -5px 0 4px 17px; }
.live-more-items .list > li { padding: 0; border: 0; }
.live-note { margin: 0 0 6px 24px; font-size: 12px; }
.live-hint { margin: 6px 0 2px; font-size: 12px; color: var(--orca-muted-foreground); }
.pick h3 + .live-hint { margin-top: 0; }
`
