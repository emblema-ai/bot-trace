// The bot graph: bots (and You) as nodes, handoffs and questions between them as arrows. Pure:
// it builds the graph from a snapshot, lays it out and writes it as an SVG string, so
// `orca plugin test` covers all of it and the panel only puts the string on the page.
import { WINDOWS, type BotLink, type NeedsYouItem, type StuckItem } from './model'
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
  /** Live workers of this bot, by label. */
  live: string[]
  /** Has items in Needs you while neither a worker nor a chat of it runs: it waits for the user. */
  idle: boolean
  /** Handoffs and questions in and out in the period. */
  traffic: number
  /** Lives on another Orca than the one picked: shown because it mailed a bot on that Orca. */
  outside: boolean
}

export type GraphEdge = {
  id: string
  from: string
  to: string
  kind: 'mail' | 'needs-you'
  handoffs: number
  questions: number
  count: number
  lastAt: number
}

export type Graph = {
  nodes: GraphNode[]
  edges: GraphEdge[]
  /** The messages behind the mail edges, oldest first. */
  links: BotLink[]
  items: NeedsYouItem[]
  stuck: StuckItem[]
}

export function edgeId(from: string, to: string): string {
  return `${from}→${to}`
}

/**
 * The graph for the filters. All bots show (on the picked Orca, or the picked bot and those it
 * mailed); the arrows count handoffs and questions in the period; each bot with items in Needs
 * you points at You. Items are what waits now, so the period does not apply to them.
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
    const id = edgeId(l.from, l.to)
    const e = edges.get(id) ?? { id, from: l.from, to: l.to, kind: 'mail' as const, handoffs: 0, questions: 0, count: 0, lastAt: 0 }
    if (l.type === 'question') e.questions++
    else e.handoffs++
    e.count++
    e.lastAt = Math.max(e.lastAt, l.at)
    edges.set(id, e)
    traffic.set(l.from, (traffic.get(l.from) ?? 0) + 1)
    traffic.set(l.to, (traffic.get(l.to) ?? 0) + 1)
  }
  const waiting = new Map<string, NeedsYouItem[]>()
  for (const i of items) waiting.set(i.bot, [...(waiting.get(i.bot) ?? []), i])
  for (const [bot, list] of waiting) {
    const id = edgeId(bot, YOU)
    edges.set(id, { id, from: bot, to: YOU, kind: 'needs-you', handoffs: 0, questions: list.length, count: list.length, lastAt: Math.max(...list.map((i) => i.since)) })
  }

  // An Orca that was not fully read may hide a chat at work: its bots are never called idle.
  const unread = new Set(snap.hosts.filter((h) => !h.ok).map((h) => h.mac))
  const running = new Set([...snap.workingBots, ...snap.liveWorkers.map((w) => w.bot)])
  const nodes: GraphNode[] = [...ids].sort((a, b) => a.localeCompare(b)).map((id) => ({
    id,
    label: id,
    kind: 'bot' as const,
    mac: home.get(id) ?? items.find((i) => i.bot === id)?.mac ?? null,
    needsYou: waiting.get(id)?.length ?? 0,
    stuck: stuck.filter((s) => s.bot === id).length,
    live: snap.liveWorkers.filter((w) => w.bot === id).map((w) => w.label),
    idle: waiting.has(id) && !running.has(id) && !unread.has(home.get(id) ?? ''),
    traffic: traffic.get(id) ?? 0,
    outside: !onMac(id)
  }))
  nodes.unshift({ id: YOU, label: 'You', kind: 'you', mac: null, needsYou: items.length, stuck: 0, live: [], idle: false, traffic: 0, outside: false })
  return { nodes, edges: [...edges.values()], links, items, stuck }
}

/** How many bots carry each mark, by name, and how many are drawn in each Orca's colour. */
export type Marks = { needsYou: string[]; idle: string[]; stuck: string[]; live: string[]; macs: Map<string, number> }

/**
 * The bots on the graph by the marks they carry, so the counts always agree with the picture. A
 * bot with a stuck worker has the red ring only. A stuck worker of an unknown bot has no ring at
 * all, and counts by itself: the count is never zero while the list of stuck workers is not empty.
 */
export function graphMarks(g: Graph): Marks {
  const bots = g.nodes.filter((n) => n.kind === 'bot')
  const names = (has: (n: GraphNode) => boolean) => bots.filter(has).map((n) => n.label)
  const macs = new Map<string, number>()
  for (const n of bots) if (n.mac) macs.set(n.mac, (macs.get(n.mac) ?? 0) + 1)
  return {
    needsYou: names((n) => n.needsYou > 0),
    idle: names((n) => n.idle && n.stuck === 0),
    stuck: [...new Set(g.stuck.map((s) => s.bot ?? s.laneLabel))],
    live: names((n) => n.live.length > 0),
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
  side: 'left' | 'right' | 'center'
  /** The label, broken into at most two lines that fit beside the node. */
  lines: string[]
}

export type Layout = { width: number; height: number; cx: number; cy: number; nodes: Map<string, Placed> }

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
 * mail each other face each other and their arrows cross the open middle instead of running
 * along a column. The columns bow outwards (a convex ring), so an arrow between two bots on one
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
  return { width: w, height, cx, cy, nodes }
}

// ---------------------------------------------------------------------------------------------
// Drawing

export function esc(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)
}

const n1 = (v: number) => Math.round(v * 10) / 10

/** Thicker with more messages, on a log scale: 1 message 1.5 px, 8 about 5.5 px, 7 px at most. */
export function strokeFor(count: number): number {
  return n1(Math.min(7, 1.5 + 1.35 * Math.log2(Math.max(1, count))))
}

function arrowSize(stroke: number): 1 | 2 | 3 {
  return stroke <= 2.5 ? 1 : stroke <= 4.5 ? 2 : 3
}

/** A slightly bent arrow from node to node; the reverse arrow bends the other way. */
export function edgeGeometry(a: Placed, b: Placed, bend: number): { d: string; mx: number; my: number } {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy) || 1
  const cxp = (a.x + b.x) / 2 + (-dy / len) * bend * len
  const cyp = (a.y + b.y) / 2 + (dx / len) * bend * len
  const toward = (p: Placed, gap: number) => {
    const ux = cxp - p.x
    const uy = cyp - p.y
    const l = Math.hypot(ux, uy) || 1
    return { x: p.x + (ux / l) * (p.r + gap), y: p.y + (uy / l) * (p.r + gap) }
  }
  const s = toward(a, 2)
  const e = toward(b, 3)
  return {
    d: `M${n1(s.x)},${n1(s.y)} Q${n1(cxp)},${n1(cyp)} ${n1(e.x)},${n1(e.y)}`,
    mx: n1((s.x + 2 * cxp + e.x) / 4),
    my: n1((s.y + 2 * cyp + e.y) / 4)
  }
}

export type Selection = { kind: 'node' | 'edge'; id: string } | null

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

export function edgeTitle(e: GraphEdge, period: string): string {
  if (e.kind === 'needs-you') return `${e.from} → You: ${plural(e.count, 'item')} in Needs you`
  const parts = [e.handoffs > 0 ? plural(e.handoffs, 'handoff') : '', e.questions > 0 ? plural(e.questions, 'question') : ''].filter(Boolean)
  return `${e.from} → ${e.to}: ${parts.join(', ')} in ${period}`
}

export function nodeTitle(n: GraphNode, period: string): string {
  if (n.kind === 'you') return `You: ${plural(n.needsYou, 'item')} in Needs you`
  const parts = [
    n.mac ?? 'server unknown',
    `${n.needsYou} in Needs you`,
    plural(n.stuck, 'stuck worker'),
    plural(n.live.length, 'live worker'),
    ...(n.idle ? ['idle until you answer'] : []),
    `${n.traffic} ${n.traffic === 1 ? 'handoff or question' : 'handoffs or questions'} in ${period}`
  ]
  return `${n.label}: ${parts.join(' · ')}`
}

/**
 * The graph as one `<svg>` element. Nodes carry `data-node` and arrows `data-edge` (the ids,
 * escaped) for the panel's click handler; colours come from the panel's CSS classes, which use
 * Orca's theme variables.
 */
export function graphSvg(g: Graph, layout: Layout, opts: { selection?: Selection; macs?: readonly string[]; period?: string } = {}): string {
  const sel = opts.selection ?? null
  const macs = opts.macs ?? []
  const period = opts.period ?? 'the period'
  const near = new Set<string>()
  if (sel?.kind === 'node') {
    near.add(sel.id)
    for (const e of g.edges) if (e.from === sel.id || e.to === sel.id) near.add(e.from).add(e.to)
  }
  if (sel?.kind === 'edge') {
    const e = g.edges.find((x) => x.id === sel.id)
    if (e) near.add(e.from).add(e.to)
  }
  const dimNode = (id: string) => sel !== null && near.size > 0 && !near.has(id)
  const edgeOn = (e: GraphEdge) =>
    sel === null || (sel.kind === 'edge' ? sel.id === e.id || sel.id === edgeId(e.to, e.from) : e.from === sel.id || e.to === sel.id)
  const pairs = new Set(g.edges.map((e) => e.id))
  const out: string[] = []
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" class="bt-graph" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}" role="group" aria-label="Bots and the mail between them">`
  )
  out.push('<defs>')
  for (const tone of ['mail', 'you', 'hot'])
    for (const size of [1, 2, 3]) {
      const m = 6 + size * 3
      out.push(
        `<marker id="bt-arrow-${tone}-${size}" class="arrow-${tone}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="${m}" markerHeight="${m}" markerUnits="userSpaceOnUse" orient="auto"><path d="M0,0 L10,5 L0,10 z"/></marker>`
      )
    }
  out.push('</defs>')

  // Arrows under the nodes, the quiet ones first.
  out.push('<g class="edges">')
  const edges = [...g.edges].sort((a, b) => Number(edgeOn(a)) - Number(edgeOn(b)) || a.count - b.count)
  for (const e of edges) {
    const a = layout.nodes.get(e.from)
    const b = layout.nodes.get(e.to)
    if (!a || !b) continue
    const both = pairs.has(edgeId(e.to, e.from))
    const geo = edgeGeometry(a, b, both ? 0.14 : 0.06)
    // Items already show as the badge: their dashed arrows stay thin so bot-to-bot mail stands out.
    const stroke = e.kind === 'needs-you' ? 1.4 : strokeFor(e.count)
    const on = edgeOn(e)
    const hot = sel !== null && on
    const tone = hot ? 'hot' : e.kind === 'needs-you' ? 'you' : 'mail'
    const cls = ['edge', `edge-${e.kind}`, hot ? 'edge-hot' : '', on ? '' : 'dim'].filter(Boolean).join(' ')
    const id = esc(e.id)
    const title = esc(edgeTitle(e, period))
    out.push(
      `<g class="${cls}" data-edge="${id}" tabindex="0" role="button" aria-label="${title}">` +
        `<title>${title}</title>` +
        `<path class="edge-line" d="${geo.d}" stroke-width="${stroke}" marker-end="url(#bt-arrow-${tone}-${arrowSize(stroke)})"/>` +
        `<path class="edge-hit" d="${geo.d}" stroke-width="${Math.max(12, stroke + 8)}"/>` +
        (e.count > 1 && e.kind === 'mail' ? `<text class="edge-count" x="${geo.mx}" y="${geo.my}" dy="-3">${e.count}</text>` : '') +
        '</g>'
    )
  }
  out.push('</g>')

  out.push('<g class="nodes">')
  for (const n of g.nodes) {
    const p = layout.nodes.get(n.id)
    if (!p) continue
    const index = n.mac ? macs.indexOf(n.mac) : -1
    const macClass = n.kind === 'you' ? 'you' : `mac-${index >= 0 && index < HOST_COLORS ? index : HOST_COLORS}`
    const quiet = n.kind === 'bot' && n.traffic === 0 && n.needsYou === 0 && n.stuck === 0 && n.live.length === 0
    const cls = [
      'node',
      macClass,
      n.outside ? 'outside' : '',
      quiet ? 'quiet' : '',
      dimNode(n.id) ? 'dim' : '',
      sel?.kind === 'node' && sel.id === n.id ? 'selected' : ''
    ]
      .filter(Boolean)
      .join(' ')
    const title = esc(nodeTitle(n, period))
    const parts: string[] = [`<title>${title}</title>`]
    if (n.stuck > 0) parts.push(`<circle class="stuck-ring" cx="${n1(p.x)}" cy="${n1(p.y)}" r="${p.r + 4}"/>`)
    else if (n.idle) parts.push(`<circle class="idle-ring" cx="${n1(p.x)}" cy="${n1(p.y)}" r="${p.r + 4}"/>`)
    parts.push(`<circle class="node-dot" cx="${n1(p.x)}" cy="${n1(p.y)}" r="${p.r}"/>`)
    if (n.kind === 'you') parts.push(`<text class="you-label" x="${n1(p.x)}" y="${n1(p.y)}" dy="4">You</text>`)
    else {
      const anchor = p.side === 'left' ? 'end' : 'start'
      const gap = p.r + (n.stuck > 0 || n.idle ? 10 : 6)
      const lx = p.side === 'left' ? p.x - gap : p.x + gap
      const y0 = p.lines.length > 1 ? p.y - 3 : p.y + 4
      parts.push(
        `<text class="node-label" x="${n1(lx)}" y="${n1(y0)}" text-anchor="${anchor}">` +
          p.lines.map((line, i) => `<tspan x="${n1(lx)}" dy="${i === 0 ? 0 : 13}">${esc(line)}</tspan>`).join('') +
          '</text>'
      )
    }
    // Live workers: a small dot each under the node, at most five and a count.
    if (n.live.length > 0) {
      const shown = Math.min(5, n.live.length)
      const x0 = p.x - ((shown - 1) * 7) / 2
      for (let i = 0; i < shown; i++) parts.push(`<circle class="live-dot" cx="${n1(x0 + i * 7)}" cy="${n1(p.y + p.r + 6)}" r="2.6"/>`)
      if (n.live.length > shown) parts.push(`<text class="live-more" x="${n1(x0 + shown * 7)}" y="${n1(p.y + p.r + 9)}">+${n.live.length - shown}</text>`)
    }
    if (n.needsYou > 0) {
      const bx = n1(p.x + p.r * 0.72)
      const by = n1(p.y - p.r * 0.72)
      parts.push(`<circle class="badge" cx="${bx}" cy="${by}" r="8"/><text class="badge-count" x="${bx}" y="${by}" dy="3.5">${n.needsYou}</text>`)
    }
    out.push(`<g class="${cls}" data-node="${esc(n.id)}" tabindex="0" role="button" aria-label="${title}">${parts.join('')}</g>`)
  }
  out.push('</g>')
  out.push('</svg>')
  return out.join('')
}
