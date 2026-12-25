// The bot graph: bots (and You) as nodes, handoffs and questions between two of them as a line. Pure:
// it builds the graph from a snapshot, lays it out and writes it as an SVG string, so
// `orca plugin test` covers all of it and the panel only puts the string on the page.
import { HOUR, WINDOWS, type BotLink, type NeedsYouItem, type StuckItem } from './model'
import { esc, plural, span } from './parts'
import { ALL, filterItems, filterStuck, type Filters, type Snapshot } from './snapshot'

/** The node that stands for the user. Not a bot name: bot names never start with `@`. */
export const YOU = '@you'
/** Orcas with a colour of their own in the graph (`mac-0` ...); any further one is grey. */
export const HOST_COLORS = 4

export type GraphNode = {
  id: string
  label: string
  kind: 'bot' | 'you'
  mac: string | null
  /** Items in Needs you (for You: all of them in the filters). */
  needsYou: number
  /** Stuck workers of this bot. */
  stuck: number
  /** What of this bot is live, a mark each: its own chats at work, then its workers. */
  live: { kind: 'chat' | 'worker'; label: string }[]
  /** Has items in Needs you while neither a worker nor a chat of it runs: it waits for the user. */
  idle: boolean
  /** Handoffs and questions in and out in the period. */
  traffic: number
  /** Lives on another Orca than the one picked: shown because it mailed a bot on that Orca. */
  outside: boolean
}

/** What a chat of a bot's own is called. */
export const chatName = (title: string | null) => (title === 'Home' ? 'Home chat' : title === null ? 'Chat without a title' : `Chat "${title}"`)

/** How bright a line is: by its last message, whatever period is shown, so bright always means now. */
export type Level = 'bright' | 'medium' | 'faint'
export const BRIGHT_FOR = 1 * HOUR
export const MEDIUM_FOR = 6 * HOUR

/** What one of the two bots of a line wrote to the other. `open`: questions without a reply. */
export type Way = { from: string; to: string; handoffs: number; questions: number; open: number }

export type GraphEdge = {
  /** The same whoever wrote: see `pairId`. */
  id: string
  from: string
  to: string
  kind: 'mail' | 'needs-you'
  /** One or both ways, only those with mail. */
  ways: Way[]
  /** Both ways together. */
  count: number
  lastAt: number
  level: Level
}

export type Graph = {
  nodes: GraphNode[]
  edges: GraphEdge[]
  /** The messages behind the mail edges, oldest first. */
  links: BotLink[]
  items: NeedsYouItem[]
  stuck: StuckItem[]
  /** The time it was built for: the levels and ages count from here. */
  now: number
}

export function edgeId(from: string, to: string): string {
  return `${from}→${to}`
}

export function pairId(a: string, b: string): string {
  return a < b ? edgeId(a, b) : edgeId(b, a)
}

/**
 * The line an id names. The Metrics tab names a pair by who asked whom, and up to 0.10.0 each way
 * had a line of its own, so a stored selection may too: either way finds the pair's one line.
 */
export function findEdge<E extends Pick<GraphEdge, 'id' | 'from' | 'to'>>(edges: readonly E[], id: string): E | undefined {
  return edges.find((e) => e.id === id || edgeId(e.to, e.from) === id)
}

/** Up to an hour bright, up to six medium, then faint; a question without a reply stays bright. */
export function levelOf(lastAt: number, open: boolean, now: number): Level {
  const age = now - lastAt
  return open || age <= BRIGHT_FOR ? 'bright' : age <= MEDIUM_FOR ? 'medium' : 'faint'
}

/**
 * The graph for the filters. All bots show (on the picked Orca, or the picked bot and those it
 * mailed). A line counts the handoffs and questions between its two bots in the period; each bot
 * with items in Needs you points at You. Items are what waits now, so the period does not apply.
 */
export function buildGraph(snap: Snapshot, f: Filters, now: number): Graph {
  const since = now - WINDOWS[f.window]
  const home = new Map(snap.botHomes.map((b) => [b.name, b.mac]))
  const onMac = (bot: string) => f.mac === ALL || home.get(bot) === f.mac
  const links = snap.links.filter(
    (l) =>
      l.at >= since &&
      (onMac(l.from) || onMac(l.to)) &&
      (f.bot === ALL || l.from === f.bot || l.to === f.bot)
  )
  const items = filterItems(snap.items, f)
  const stuck = filterStuck(snap.stuck, snap.traces, f, now)
  const ids = new Set<string>()
  if (f.bot !== ALL) ids.add(f.bot)
  else for (const b of snap.botHomes) if (onMac(b.name)) ids.add(b.name)
  for (const l of links) {
    ids.add(l.from)
    ids.add(l.to)
  }
  for (const i of items) ids.add(i.bot)
  for (const s of stuck) if (s.bot && (f.bot === ALL || s.bot === f.bot)) ids.add(s.bot)

  const edges = new Map<string, GraphEdge>()
  const traffic = new Map<string, number>()
  for (const l of links) {
    const id = pairId(l.from, l.to)
    const [from, to] = l.from < l.to ? [l.from, l.to] : [l.to, l.from]
    const e: GraphEdge = edges.get(id) ?? { id, from, to, kind: 'mail', ways: [], count: 0, lastAt: 0, level: 'faint' }
    let way = e.ways.find((w) => w.from === l.from)
    if (!way) e.ways.push((way = { from: l.from, to: l.to, handoffs: 0, questions: 0, open: 0 }))
    if (l.type === 'question') way.questions++
    else way.handoffs++
    if (l.open) way.open++
    e.count++
    e.lastAt = Math.max(e.lastAt, l.at)
    edges.set(id, e)
    traffic.set(l.from, (traffic.get(l.from) ?? 0) + 1)
    traffic.set(l.to, (traffic.get(l.to) ?? 0) + 1)
  }
  for (const e of edges.values()) e.level = levelOf(e.lastAt, e.ways.some((w) => w.open > 0), now)
  const waiting = new Map<string, NeedsYouItem[]>()
  for (const i of items) waiting.set(i.bot, [...(waiting.get(i.bot) ?? []), i])
  for (const [bot, list] of waiting) {
    const id = edgeId(bot, YOU)
    edges.set(id, { id, from: bot, to: YOU, kind: 'needs-you', ways: [], count: list.length, lastAt: Math.max(...list.map((i) => i.since)), level: 'bright' })
  }

  // An Orca that was not fully read may hide a chat at work: its bots are never called idle.
  const unread = new Set(snap.hosts.filter((h) => !h.ok).map((h) => h.mac))
  const running = new Set([...snap.workingBots, ...[...snap.ownChats, ...snap.liveWorkers].map((l) => l.bot)])
  const nodes: GraphNode[] = [...ids].sort((a, b) => a.localeCompare(b)).map((id) => ({
    id,
    label: id,
    kind: 'bot' as const,
    mac: home.get(id) ?? items.find((i) => i.bot === id)?.mac ?? null,
    needsYou: waiting.get(id)?.length ?? 0,
    stuck: stuck.filter((s) => s.bot === id).length,
    live: [
      ...snap.ownChats.filter((c) => c.bot === id).map((c) => ({ kind: 'chat' as const, label: chatName(c.title) })),
      ...snap.liveWorkers.filter((w) => w.bot === id).map((w) => ({ kind: 'worker' as const, label: w.label }))
    ],
    idle: waiting.has(id) && !running.has(id) && !unread.has(home.get(id) ?? ''),
    traffic: traffic.get(id) ?? 0,
    outside: !onMac(id)
  }))
  nodes.unshift({ id: YOU, label: 'You', kind: 'you', mac: null, needsYou: items.length, stuck: 0, live: [], idle: false, traffic: 0, outside: false })
  return { nodes, edges: [...edges.values()], links, items, stuck, now }
}

/**
 * The bots that carry each mark, by name, and how many are drawn in each Orca's colour. `live` has
 * the number of marks of each bot too, as a bot has a dot for each live worker and a small ring for
 * each chat of its own at work. `needsYou` is the number on You: all the items, as a bot can have many.
 */
export type Marks = { needsYou: number; idle: string[]; stuck: string[]; live: { name: string; workers: number; chats: number }[]; macs: Map<string, number> }

const liveOf = (n: GraphNode, kind: GraphNode['live'][number]['kind']) => n.live.filter((l) => l.kind === kind).length

/** What is live, in one number and its two parts: the panel and the text for a bot both say this. */
export function liveCount(live: Marks['live']): { all: number; workers: number; chats: number } {
  const [workers, chats] = [live.reduce((n, b) => n + b.workers, 0), live.reduce((n, b) => n + b.chats, 0)]
  return { all: workers + chats, workers, chats }
}

/** "6 live: 2 workers, 4 bot chats". */
export const liveWords = (n: ReturnType<typeof liveCount>) => `${n.all} live${n.all > 0 ? `: ${plural(n.workers, 'worker')}, ${plural(n.chats, 'bot chat')}` : ''}`

/**
 * What the marks on the graph add up to, so the counts always agree with the picture. A bot with a
 * stuck worker has the red ring only. A stuck worker of an unknown bot has no ring at all, and
 * counts by itself: the count is never zero while the list of stuck workers is not empty.
 */
export function graphMarks(g: Graph): Marks {
  const bots = g.nodes.filter((n) => n.kind === 'bot')
  const names = (has: (n: GraphNode) => boolean) => bots.filter(has).map((n) => n.label)
  const macs = new Map<string, number>()
  for (const n of bots) if (n.mac) macs.set(n.mac, (macs.get(n.mac) ?? 0) + 1)
  return {
    needsYou: g.items.length,
    idle: names((n) => n.idle && n.stuck === 0),
    stuck: [...new Set(g.stuck.map((s) => s.bot ?? s.laneLabel))],
    live: bots.filter((n) => n.live.length > 0).map((n) => ({ name: n.label, workers: liveOf(n, 'worker'), chats: liveOf(n, 'chat') })),
    macs
  }
}

// ---------------------------------------------------------------------------------------------
// Layout

export type Placed = {
  id: string
  x: number
  y: number
  r: number
  /** How far its row of live dots is moved to the side, and how many it shows at most, if not five. */
  lean?: number
  dots?: number
  side: 'left' | 'right' | 'center'
  /** The label, broken into at most two lines that fit beside the node. */
  lines: string[]
  /** Where the label is, when it is not just beside the node: its near end (or, for `center`, its middle) and its middle line. */
  label?: { x: number; y: number; width: number; height: number; leader: string | null }
}

/** A line from bot to bot: its path, an arrowhead at each end that got mail, and its number's place. */
export type Line = { d: string; tips: string[]; mx: number; my: number }

/**
 * Where a layout puts the bots, and how it draws a line between two of them; `heads` are the bots
 * that get an arrowhead. Everything else is the same in all layouts: see graphSvg.
 */
export type Layout = {
  width: number
  height: number
  cx: number
  cy: number
  nodes: Map<string, Placed>
  /** How thick the lines are drawn, beside those of the Graph. */
  thickness: number
  line: (e: GraphEdge, a: Placed, b: Placed, heads: readonly string[], size: number) => Line
}

export const NODE_R = 13
export const YOU_R = 22
/** Room each bot needs, top to bottom: the node, its live-worker dots and a two-line label. */
export const ROW_H = 40
/** Width of one character of the 12 px label font, for fitting labels without measuring. */
const CHAR_W = 6.6

/**
 * The order bots are placed in (see layoutGraph): a chain that always takes the bot most tied to
 * the last one placed, then to any placed one, so that bots that mail each other sit close. Bots
 * with no mail in the period follow, grouped by Orca.
 */
export function ringOrder(g: Graph, macs: readonly string[]): string[] {
  const bots = g.nodes.filter((n) => n.kind === 'bot')
  const weight = new Map<string, number>()
  const key = (a: string, b: string) => (a < b ? `${a}\n${b}` : `${b}\n${a}`)
  const tie = (a: string, b: string) => weight.get(key(a, b)) ?? 0
  for (const e of g.edges) if (e.kind === 'mail') weight.set(key(e.from, e.to), tie(e.from, e.to) + e.count)
  const macRank = (mac: string | null) => {
    const i = mac ? macs.indexOf(mac) : -1
    return i >= 0 ? i : macs.length
  }
  const byTraffic = (a: GraphNode, b: GraphNode) =>
    b.traffic - a.traffic || macRank(a.mac) - macRank(b.mac) || b.needsYou - a.needsYou || a.id.localeCompare(b.id)
  const left = bots.filter((n) => n.traffic > 0).sort(byTraffic)
  const order: string[] = []
  while (left.length > 0) {
    const last = order[order.length - 1]
    let pick = 0
    let best = 0
    if (last !== undefined)
      left.forEach((n, i) => {
        const w = tie(last, n.id) * 1000 + order.reduce((sum, id) => sum + tie(id, n.id), 0)
        if (w > best) {
          best = w
          pick = i
        }
      })
    order.push(left.splice(pick, 1)[0].id)
  }
  const idle = bots.filter((n) => n.traffic === 0).sort((a, b) => macRank(a.mac) - macRank(b.mac) || b.needsYou - a.needsYou || a.id.localeCompare(b.id))
  return [...order, ...idle.map((n) => n.id)]
}

/** Breaks a label into at most two lines of `max` characters, at spaces when it can. */
export function fitLabel(label: string, max: number): string[] {
  if (label.length <= max) return [label]
  const cut = (text: string) => (text.length <= max ? text : `${text.slice(0, Math.max(1, max - 1)).trimEnd()}…`)
  const words = label.split(' ')
  let first = ''
  while (words.length > 0 && (first ? `${first} ${words[0]}` : words[0]).length <= max) first = first ? `${first} ${words.shift()}` : (words.shift() ?? '')
  if (!first) return [cut(label)]
  return words.length > 0 ? [first, cut(words.join(' '))] : [first]
}

/**
 * Bots sit in two facing columns round You, one row apart, so every label has its own row beside
 * its node and the panel can stay narrow. The ring order alternates sides row by row: bots that
 * mail each other face each other and their lines cross the open middle instead of running
 * along a column. The columns bow outwards (a convex ring), so a line between two bots on one
 * side passes inside the others, not through them.
 */
export function layoutGraph(g: Graph, width: number, macs: readonly string[] = []): Layout {
  const w = Math.max(280, Math.round(width))
  const order = ringOrder(g, macs)
  const rows = Math.max(1, Math.ceil(order.length / 2))
  const labelW = Math.min(170, Math.max(84, w * 0.27))
  const ry = Math.max(110, (rows * ROW_H) / 2)
  const rx = Math.min(Math.max(48, w / 2 - labelW - NODE_R - 8), ry * 1.3)
  const top = 34
  const cx = w / 2
  const cy = top + ry
  const height = Math.round(cy + ry + 34)
  const maxChars = Math.floor(labelW / CHAR_W)
  const nodes = new Map<string, Placed>()
  order.forEach((id, i) => {
    const side = i % 2 === 0 ? 'right' : 'left'
    const y = cy - ry + (Math.floor(i / 2) + 0.5) * ((2 * ry) / rows)
    const t = (y - cy) / ry
    const dx = rx * (0.45 + 0.55 * Math.sqrt(Math.max(0, 1 - t * t)))
    const node = g.nodes.find((n) => n.id === id)
    nodes.set(id, { id, x: side === 'right' ? cx + dx : cx - dx, y, r: NODE_R, side, lines: fitLabel(node?.label ?? id, maxChars) })
  })
  if (g.nodes.some((n) => n.id === YOU)) nodes.set(YOU, { id: YOU, x: cx, y: cy, r: YOU_R, side: 'center', lines: ['You'] })
  return { width: w, height, cx, cy, nodes, thickness: 1, line: (_, a, b, heads, size) => edgeGeometry(a, b, heads, size) }
}

// ---------------------------------------------------------------------------------------------
// Drawing

export const n1 = (v: number) => Math.round(v * 10) / 10

/** Thicker with more messages, on a log scale: 1 message 1.1 px, 8 about 4 px, 5 px at most. */
export function strokeFor(count: number): number {
  return n1(Math.min(5, 1.1 + Math.log2(Math.max(1, count))))
}

/** An arrowhead with its point at x,y; `ux`,`uy` is the direction back along its line. */
export function arrowhead(x: number, y: number, ux: number, uy: number, size: number): string {
  const back = { x: x + ux * size, y: y + uy * size }
  const half = size / 2
  return `M${n1(x)},${n1(y)} L${n1(back.x - uy * half)},${n1(back.y + ux * half)} L${n1(back.x + uy * half)},${n1(back.y - ux * half)} z`
}

/**
 * A slightly bent line from node to node, with an arrowhead of `size` at the ends in `heads`. The
 * line ends inside its arrowheads, so that a thick one never shows beside a tip.
 */
export function edgeGeometry(a: Placed, b: Placed, heads: readonly string[], size: number): Line {
  const bend = 0.06
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy) || 1
  const cxp = (a.x + b.x) / 2 + (-dy / len) * bend * len
  const cyp = (a.y + b.y) / 2 + (dx / len) * bend * len
  const toward = (p: Placed, gap: number) => {
    const ux = cxp - p.x
    const uy = cyp - p.y
    const l = Math.hypot(ux, uy) || 1
    return { x: p.x + (ux / l) * (p.r + gap), y: p.y + (uy / l) * (p.r + gap), ux: ux / l, uy: uy / l }
  }
  const end = (p: Placed) => toward(p, heads.includes(p.id) ? 2 + size * 0.7 : 2)
  const tip = (p: Placed) => {
    const t = toward(p, 2)
    return arrowhead(t.x, t.y, t.ux, t.uy, size)
  }
  const s = end(a)
  const e = end(b)
  return {
    d: `M${n1(s.x)},${n1(s.y)} Q${n1(cxp)},${n1(cyp)} ${n1(e.x)},${n1(e.y)}`,
    tips: [a, b].filter((p) => heads.includes(p.id)).map(tip),
    mx: n1((a.x + 2 * cxp + b.x) / 4),
    my: n1((a.y + 2 * cyp + b.y) / 4)
  }
}

export type Selection = { kind: 'node' | 'edge'; id: string } | null

/** "2 handoffs, 1 question", and how many of the questions have no answer. */
export function wayCounts(w: Way): string {
  return [
    w.handoffs > 0 ? plural(w.handoffs, 'handoff') : '',
    w.questions > 0 ? plural(w.questions, 'question') : '',
    w.open > 0 ? (w.open === w.questions ? 'no answer yet' : `${w.open} without an answer`) : ''
  ]
    .filter(Boolean)
    .join(', ')
}

/** Who wrote what to whom, in words, as screen readers read it too. */
export function edgeTitle(e: GraphEdge, period: string, now: number): string {
  if (e.kind === 'needs-you') return `${e.from} to You: ${plural(e.count, 'item')} in Needs you`
  return `${e.ways.map((w) => `${w.from} to ${w.to}: ${wayCounts(w)}`).join('. ')}. In ${period}, the last one ${span(now - e.lastAt)} ago`
}

export function nodeTitle(n: GraphNode, period: string): string {
  if (n.kind === 'you') return `You: ${plural(n.needsYou, 'item')} in Needs you`
  const parts = [
    n.mac ?? 'server unknown',
    `${plural(n.needsYou, 'item')} in Needs you`,
    plural(n.stuck, 'stuck worker'),
    plural(liveOf(n, 'worker'), 'live worker'),
    ...(liveOf(n, 'chat') > 0 ? [`${plural(liveOf(n, 'chat'), 'chat')} of its own at work`] : []),
    ...(n.idle ? ['idle until you answer'] : []),
    `${n.traffic} ${n.traffic === 1 ? 'handoff or question' : 'handoffs or questions'} in ${period}`
  ]
  return `${n.label}: ${parts.join(' · ')}`
}

/**
 * What stands out for a bot (it, its lines and the bots at their other ends) or for a line (it and
 * its two bots), while the rest is almost gone. Null: nothing, or the graph does not have it. A
 * click (`graphSvg`) and pointing at a bot (src/panel.ts, on the page) both ask this.
 */
export function standsOut(
  g: { nodes: readonly { id: string }[]; edges: readonly Pick<GraphEdge, 'id' | 'from' | 'to'>[] },
  of: Selection
): { nodes: Set<string>; edges: Set<string> } | null {
  if (of?.kind === 'node' && g.nodes.some((n) => n.id === of.id)) {
    const lines = g.edges.filter((e) => e.from === of.id || e.to === of.id)
    return { nodes: new Set([of.id, ...lines.flatMap((e) => [e.from, e.to])]), edges: new Set(lines.map((e) => e.id)) }
  }
  const line = of?.kind === 'edge' ? findEdge(g.edges, of.id) : undefined
  return line ? { nodes: new Set([line.from, line.to]), edges: new Set([line.id]) } : null
}

/** Faint lines lie under the brighter ones, and the dashed ones to You between them. */
const layer = (e: GraphEdge) => (e.kind === 'needs-you' ? 2 : { faint: 0, medium: 1, bright: 3 }[e.level])

/** What every layout draws with: the graph, what stands out in it, and the names for its tooltips. */
export type Pen = { g: Graph; sel: Selection; near: ReturnType<typeof standsOut>; macs: readonly string[]; period: string }

export type DrawOptions = { selection?: Selection; macs?: readonly string[]; period?: string }

export function penFor(g: Graph, opts: DrawOptions): Pen {
  const sel = opts.selection ?? null
  return { g, sel, near: standsOut(g, sel), macs: opts.macs ?? [], period: opts.period ?? 'the period' }
}

/** The `<svg>` round a drawing, of the layout `name`. While something stands out it has the class `focus`. */
export function svgOf(pen: Pen, width: number, height: number, inner: string, name = ''): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" class="bt-graph${name && ` ${name}`}${pen.near ? ' focus' : ''}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="group" aria-label="Bots and the mail between them">` +
    `${inner}</svg>`
  )
}

/** The lines, the last one on top: what stands out over the rest, bright over faint, thick over thin. */
export function inLayers(pen: Pen): GraphEdge[] {
  const isNear = (e: GraphEdge) => Number(pen.near?.edges.has(e.id) ?? false)
  return [...pen.g.edges].sort((a, b) => isNear(a) - isNear(b) || layer(a) - layer(b) || a.count - b.count)
}

/**
 * What stands for a line in any layout: the panel finds it by `data-edge` (the id, escaped) for a
 * click, and by `data-from` and `data-to`, its bots, when it lights the lines of a bot. `as` is a
 * class of the layout's own. A `twin` stands for a line that is drawn before: the keyboard and
 * screen readers get only the first.
 */
export function edgeGroup(pen: Pen, e: GraphEdge, inner: string, { as = '', twin = '' }: { as?: string; twin?: string } = {}): string {
  const cls = ['edge', e.kind === 'mail' ? e.level : 'needs-you', as, pen.near?.edges.has(e.id) ? 'near' : ''].filter(Boolean).join(' ')
  const title = esc(edgeTitle(e, pen.period, pen.g.now))
  return (
    `<g class="${cls}" data-edge="${esc(e.id)}" data-from="${esc(e.from)}" data-to="${esc(e.to)}" ${twin ? `data-twin="${esc(twin)}" tabindex="-1" aria-hidden="true"` : `tabindex="0" role="button" aria-label="${title}"`}>` +
    `<title>${title}</title>${inner}</g>`
  )
}

/** Nothing to say of it now: no mail in the period, nothing that waits, and nothing live. */
export const isQuiet = (n: GraphNode) => n.kind === 'bot' && n.traffic === 0 && n.needsYou === 0 && n.stuck === 0 && n.live.length === 0

/** What stands for a bot, or for You, in any layout: `data-node` has the id, escaped. */
export function nodeGroup(pen: Pen, n: GraphNode, inner: string): string {
  const index = n.mac ? pen.macs.indexOf(n.mac) : -1
  const cls = [
    'node',
    n.kind === 'you' ? 'you' : `mac-${index >= 0 && index < HOST_COLORS ? index : HOST_COLORS}`,
    n.outside ? 'outside' : '',
    isQuiet(n) ? 'quiet' : '',
    pen.near?.nodes.has(n.id) ? 'near' : '',
    pen.sel?.kind === 'node' && pen.sel.id === n.id ? 'selected' : ''
  ]
    .filter(Boolean)
    .join(' ')
  const title = esc(nodeTitle(n, pen.period))
  return `<g class="${cls}" data-node="${esc(n.id)}" tabindex="0" role="button" aria-label="${title}"><title>${title}</title>${inner}</g>`
}

type Dot = Pick<Placed, 'x' | 'y' | 'r' | 'lean' | 'dots'>

/** A bot's dot in its server's colour, inside a red ring (a stuck worker) or an orange one (idle). */
export function nodeDot(n: GraphNode, p: Dot): string {
  const at = `cx="${n1(p.x)}" cy="${n1(p.y)}"`
  const ring = n.stuck > 0 ? 'stuck-ring' : n.idle ? 'idle-ring' : ''
  return (ring ? `<circle class="${ring}" ${at} r="${p.r + 4}"/>` : '') + `<circle class="node-dot" ${at} r="${p.r}"/>`
}

/** How many of what is live show as a mark each; the rest is a number. */
export const MAX_DOTS = 5

/** The live marks that are drawn: of both kinds, where a bot has both and there is room for two. */
function shownLive(n: GraphNode, most: number): GraphNode['live'] {
  const shown = n.live.slice(0, most)
  const worker = n.live.find((l) => l.kind === 'worker')
  if (worker && most > 1 && shown.every((l) => l.kind === 'chat')) shown.splice(most - 1, 1, worker)
  return shown
}

/**
 * What of a bot is live, in a row under its own dot: a small ring for each chat of its own at work and
 * a small dot for each worker. And its items in Needs you, on it.
 */
export function nodeMarks(n: GraphNode, p: Dot): string {
  const parts: string[] = []
  if (n.live.length > 0) {
    const shown = shownLive(n, p.dots ?? MAX_DOTS)
    const x0 = p.x + (p.lean ?? 0) - ((shown.length - 1) * 7) / 2
    shown.forEach(({ kind }, i) => parts.push(`<circle class="live-${kind === 'chat' ? 'ring' : 'dot'}" cx="${n1(x0 + i * 7)}" cy="${n1(p.y + p.r + 6)}" r="${kind === 'chat' ? 2.3 : 2.6}"/>`))
    if (n.live.length > shown.length) parts.push(`<text class="live-more" x="${n1(x0 + shown.length * 7)}" y="${n1(p.y + p.r + 9)}">+${n.live.length - shown.length}</text>`)
  }
  if (n.needsYou > 0) {
    const bx = n1(p.x + p.r * 0.72)
    const by = n1(p.y - p.r * 0.72)
    parts.push(`<circle class="badge" cx="${bx}" cy="${by}" r="8"/><text class="badge-count" x="${bx}" y="${by}" dy="3.5">${n.needsYou}</text>`)
  }
  return parts.join('')
}

export type Box = { left: number; top: number; right: number; bottom: number }
export const overlap = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/** The room a bot's dot, ring and marks take, for what must not lie on them. */
export function markBoxes(n: GraphNode, p: Dot): Box[] {
  const r = p.r + (n.stuck > 0 || n.idle ? 5.5 : 1)
  const boxes = [{ left: p.x - r, top: p.y - r, right: p.x + r, bottom: p.y + r }]
  if (n.needsYou > 0) boxes.push({ left: p.x + p.r * 0.72 - 9, top: p.y - p.r * 0.72 - 9, right: p.x + p.r * 0.72 + 9, bottom: p.y })
  if (n.live.length > 0) {
    const shown = Math.min(p.dots ?? MAX_DOTS, n.live.length)
    const half = (shown - 1) * 3.5 + 3
    const more = n.live.length > shown ? 4 + 5.5 * String(n.live.length).length + 4 : 0
    const x = p.x + (p.lean ?? 0)
    boxes.push({ left: x - half, top: p.y, right: x + half + more, bottom: p.y + p.r + 10 })
  }
  return boxes
}

/**
 * Where the number of each line goes: in its middle, or further along it where another number or a
 * bot is in the way. The bright and busy lines choose first. `along` gives the points of a line, from
 * 0 to 1.
 */
export function placeNumbers(edges: readonly GraphEdge[], along: (e: GraphEdge) => ((t: number) => { x: number; y: number }) | null, taken: readonly Box[]): Map<string, { x: number; y: number }> {
  const boxes = [...taken]
  const out = new Map<string, { x: number; y: number }>()
  const rank = { bright: 0, medium: 1, faint: 2 }
  for (const e of [...edges].sort((a, b) => rank[a.level] - rank[b.level] || b.count - a.count)) {
    const line = along(e)
    if (!line || e.count < 2) continue
    const half = 3 + 3 * String(e.count).length
    const boxAt = (p: { x: number; y: number }): Box => ({ left: p.x - half, right: p.x + half, top: p.y - 6, bottom: p.y + 6 })
    const places = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.2, 0.8].map(line)
    const place = places.find((p) => !boxes.some((b) => overlap(b, boxAt(p)))) ?? places[0]
    boxes.push(boxAt(place))
    out.set(e.id, place)
  }
  return out
}

/** The label, and one target for it and the dot, so that pointing does not stop in the gap between. */
function nodeLabel(n: GraphNode, p: Placed): { hit: string; text: string } {
  const right = p.side !== 'left'
  const middle = p.side === 'center'
  const at = p.label
  const reach = p.r + 10 + Math.max(...p.lines.map((l) => l.length)) * CHAR_W
  const hit = at
    ? `<circle class="node-hit" cx="${n1(p.x)}" cy="${n1(p.y)}" r="${p.r + 6}"/>` +
      `<rect class="node-hit" x="${n1(middle ? at.x - at.width / 2 - 3 : right ? at.x - 6 : at.x - at.width)}" y="${n1(at.y - at.height / 2)}" width="${n1(at.width + 6)}" height="${n1(at.height)}"/>` +
      (at.leader ? `<path class="leader" d="${at.leader}"/>` : '')
    : `<rect class="node-hit" x="${n1(right ? p.x : p.x - reach)}" y="${n1(p.y - 16)}" width="${n1(reach)}" height="32"/>`
  const gap = p.r + (n.stuck > 0 || n.idle ? 10 : 6)
  const x = n1(at ? at.x : right ? p.x + gap : p.x - gap)
  const y = (at ? at.y : p.y) + (p.lines.length > 1 ? -3 : 4)
  return {
    hit,
    text:
      `<text class="node-label" x="${x}" y="${n1(y)}" text-anchor="${middle ? 'middle' : right ? 'start' : 'end'}">` +
      p.lines.map((line, i) => `<tspan x="${x}" dy="${i === 0 ? 0 : 13}">${esc(line)}</tspan>`).join('') +
      '</text>'
  }
}

/** A line between two bots as it is drawn: the line, its arrowheads and its number. */
export function lineGroup(pen: Pen, e: GraphEdge, geo: Line, stroke: number): string {
  return edgeGroup(
    pen,
    e,
    `<path class="edge-line" d="${geo.d}" stroke-width="${stroke}"/>` +
      geo.tips.map((d) => `<path class="edge-tip" d="${d}"/>`).join('') +
      `<path class="edge-hit" d="${geo.d}" stroke-width="${Math.max(12, stroke + 8)}"/>` +
      (e.count > 1 && e.kind === 'mail' ? `<text class="edge-count" x="${geo.mx}" y="${geo.my}" dy="-3">${e.count}</text>` : '')
  )
}

/**
 * The graph as one `<svg>` element, for the layouts with a dot for each bot and lines between them.
 * Colours and levels come from the panel's CSS classes, which use Orca's theme variables.
 */
export function graphSvg(g: Graph, layout: Layout, opts: DrawOptions = {}): string {
  const pen = penFor(g, opts)
  const edges = inLayers(pen).map((e) => {
    const a = layout.nodes.get(e.from)
    const b = layout.nodes.get(e.to)
    if (!a || !b) return ''
    const mail = e.kind === 'mail'
    // Items already show as the badge: their dashed lines stay thin so bot-to-bot mail stands out.
    const stroke = mail ? n1(strokeFor(e.count) * layout.thickness) : 1.4
    const geo = layout.line(e, a, b, mail ? e.ways.map((w) => w.to) : [e.to], n1(6 + stroke * 1.5))
    return lineGroup(pen, e, geo, stroke)
  })
  const nodes = g.nodes.map((n) => {
    const p = layout.nodes.get(n.id)
    if (!p) return ''
    if (n.kind === 'you') return nodeGroup(pen, n, `${nodeDot(n, p)}<text class="you-label" x="${n1(p.x)}" y="${n1(p.y)}" dy="4">You</text>${nodeMarks(n, p)}`)
    const label = nodeLabel(n, p)
    return nodeGroup(pen, n, label.hit + nodeDot(n, p) + label.text + nodeMarks(n, p))
  })
  // The nodes lie over the lines.
  return svgOf(pen, layout.width, layout.height, `<g class="edges">${edges.join('')}</g><g class="nodes">${nodes.join('')}</g>`)
}
