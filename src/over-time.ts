// The layout Over time: a row for each bot over the picked period, up to now at the right, where You
// are. What a bot asks is a bar from when it began to wait; a message is a thin upright line.
import { YOU, edgeGroup, levelOf, n1, nodeDot, nodeGroup, nodeMarks, pairId, penFor, svgOf, type Graph, type GraphEdge, type Level, type Pen } from './graph'
import type { LayoutInput } from './layouts'
import { clock } from './metrics'
import { HOUR, type BotLink } from './model'
import { cutText, esc, textWidth, twoLines } from './parts'
import { ROW_FONT, ROW_R, dotOf, drawQuiet, hitBox, rowsOf, widthOf, youDot, type Row } from './rows'

const HEAD = 44
const BAR_FONT = 11.5
const BAR = 9
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const LEVELS: readonly Level[] = ['faint', 'medium', 'bright']

/** Round times by the user's clock, at least `room` pixels apart: hours, or days at midnight. */
export function ticksOf(from: number, to: number, pixels: number, room: number, timeZone: string): { at: number; label: string }[] {
  const hours = [1, 2, 3, 6, 12, 24, 48].find((h) => (h * HOUR * pixels) / (to - from) >= room) ?? 72
  const step = hours * HOUR
  const local = clock(timeZone)
  /** The clock's own time as if it were UTC, and how far it is from it. */
  const shown = (at: number) => Date.parse(`${local.text(at).slice(0, 19)}Z`)
  const ahead = (at: number) => shown(at) - Math.floor(at / 1000) * 1000
  const out: { at: number; label: string }[] = []
  for (let time = Math.ceil((from + ahead(from)) / step) * step; ; time += step) {
    // The clock may have changed in the period, for summer or winter.
    const at = time - ahead(time - ahead(to))
    if (at > to) return out
    const d = new Date(time)
    if (at >= from) out.push({ at, label: hours >= 24 ? `${DAYS[d.getUTCDay()]} ${d.getUTCDate()}` : d.toISOString().slice(11, 16) })
  }
}

export function drawOverTime(g: Graph, input: LayoutInput): string {
  const pen = penFor(g, input)
  const width = widthOf(input.width, 1100)
  const x = 8 + ROW_R + 8
  const left = x + ROW_R + 9
  const start = left + Math.min(170, Math.max(80, width * 0.24))
  const end = width - 24
  const from = g.now - input.length
  const px = (at: number) => start + ((Math.min(g.now, Math.max(from, at)) - from) / input.length) * (end - start)
  const named = new Map(g.nodes.map((n) => [n.id, twoLines(n.label, start - left - 6, ROW_FONT)]))
  const rows = rowsOf(g, input.ring(), HEAD, (n) => named.get(n.id)!.length > 1)
  const you = g.nodes.find((n) => n.id === YOU)

  const ticks = ticksOf(from, g.now, end - start, 46, input.timeZone)
    .map((t) => {
      const at = px(t.at)
      const half = textWidth(t.label, 10) / 2
      const fits = at - half > start - 10 && at + half < end - 18
      return `<path class="tick" d="M${n1(at)},22 V${n1(rows.bottom)}"/>` + (fits ? `<text class="aside mid" x="${n1(at)}" y="15">${t.label}</text>` : '')
    })
    .join('')
  const guides = rows.rows.map((r) => `<path class="guide" d="M${n1(start)},${n1(r.y)} H${n1(end)}"/>`).join('')

  const mail = new Map<string, BotLink[]>()
  for (const l of g.links) {
    const id = pairId(l.from, l.to)
    mail.set(id, [...(mail.get(id) ?? []), l])
  }
  const row = new Map(rows.rows.map((r) => [r.node.id, r]))
  // The bars lie over the messages, and a pair with few messages over one with many: a line of its
  // own is then not lost under the others for a click.
  const layer = (e: GraphEdge) => (e.kind === 'needs-you' ? 2 : pen.near?.edges.has(e.id) ? 1 : 0)
  const edges = [...g.edges]
    .sort((a, b) => layer(a) - layer(b) || b.count - a.count)
    .map((e) => {
      if (e.kind === 'mail') return messages(pen, e, mail.get(e.id) ?? [], px, row)
      const bot = row.get(e.from)
      return bot ? waitBar(pen, e, bot, px, start, end, from) : ''
    })
  const nodes = rows.rows.map(({ node, y }) => {
    const lines = named.get(node.id)!
    // Two lines stay above the live dots.
    const first = y + (lines.length === 1 ? 4 : node.live.length > 0 ? -5.5 : -2.5)
    return nodeGroup(
      pen,
      node,
      hitBox('node-hit', x - ROW_R - 6, y - 13, start - 2, y + 13) +
        nodeDot(node, { x, y, r: ROW_R }) +
        `<text class="node-label${node.needsYou > 0 ? ' strong' : ''}" x="${left}" y="${n1(first)}">${lines.map((l, i) => `<tspan x="${left}" dy="${i * 12.5}">${esc(l)}</tspan>`).join('')}</text>` +
        nodeMarks(node, dotOf(node, x, y))
    )
  })
  const quiet = drawQuiet(pen, rows.quiet, x - ROW_R, rows.bottom, width - 12)
  return svgOf(
    pen,
    width,
    Math.ceil(quiet.bottom + 8),
    `${ticks}${guides}<g class="edges">${edges.join('')}</g>` +
      `<g class="nodes">${you ? nodeGroup(pen, you, `<path class="now" d="M${n1(end)},37 V${n1(rows.bottom)}"/>${youDot(you, end, 22)}`) : ''}${nodes.join('')}${quiet.html}</g>`,
    'timeline'
  )
}

/**
 * The messages of a pair, each an upright line from one row to the other, with an arrowhead at the
 * bot that got it. Those at the same place and with the same brightness are drawn once. Where what a
 * bot asks is over its row, a line stops at the edge of that bar.
 */
function messages(pen: Pen, e: GraphEdge, links: readonly BotLink[], px: (at: number) => number, row: ReadonlyMap<string, Row>): string {
  const seen = new Set<string>()
  const paths = new Map<Level, { lines: string[]; tips: string[] }>()
  const all: string[] = []
  for (const l of links) {
    const [from, to] = [row.get(l.from), row.get(l.to)]
    if (!from || !to) continue
    const level = levelOf(l.at, l.open, pen.g.now)
    // One of this minute stays beside the line of now.
    const at = n1(Math.round(Math.min(px(l.at), px(pen.g.now) - 4) * 2) / 2)
    const key = `${level} ${l.from} ${at}`
    if (seen.has(key)) continue
    seen.add(key)
    const way = Math.sign(from.y - to.y)
    const edge = (r: Row) => (r.items.length > 0 && l.at >= r.items[0].since ? BAR + 1 : 0)
    const [a, b] = [from.y - way * edge(from), to.y + way * edge(to)]
    const path = paths.get(level) ?? paths.set(level, { lines: [], tips: [] }).get(level)!
    path.lines.push(`M${at},${n1(a)}V${n1(b + way * 4)}`)
    path.tips.push(`M${at},${n1(b)}l-2.6,${way * 6}h5.2z`)
    all.push(`M${at},${n1(a)}V${n1(b)}`)
  }
  const drawn = LEVELS.flatMap((level) => {
    const path = paths.get(level)
    return path ? [`<g class="at-${level}"><path class="edge-line" stroke-width="1.3" d="${path.lines.join('')}"/><path class="edge-tip" d="${path.tips.join('')}"/></g>`] : []
  })
  return edgeGroup(pen, e, `${drawn.join('')}<path class="edge-hit" stroke-width="5" d="${all.join('')}"/>`)
}

/** What a bot asks, from when the longest wait began up to now, with a small mark where each other one began. */
function waitBar(pen: Pen, e: GraphEdge, { node, y, items }: Row, px: (at: number) => number, start: number, end: number, from: number): string {
  const [first, ...others] = items
  if (!first) return ''
  const older = first.since < from
  const left = Math.min(px(first.since), end - 6)
  const pad = older ? 15 : 7
  const says = first.title + (others.length > 0 ? ` +${others.length}` : '')
  // The text goes into the bar, or beside it where only there is room for all of it.
  const inside = end - left - pad - 8
  const beside = left - start - 14
  const wide = textWidth(says, BAR_FONT)
  const isIn = inside >= wide || (beside < wide && inside >= beside)
  const room = isIn ? inside : beside
  const said = room >= 22 ? cutText(first.title, room - (others.length > 0 ? textWidth(` +${others.length}`, BAR_FONT) : 0), BAR_FONT) + (others.length > 0 ? ` +${others.length}` : '') : ''
  const shape = `x="${n1(left)}" y="${n1(y - BAR)}" width="${n1(end - left)}" height="${2 * BAR}" rx="4"`
  return edgeGroup(
    pen,
    e,
    `<rect class="wait-box" ${shape}/>` +
      others.filter((i) => i.since > Math.max(from, first.since)).map((i) => `<path class="wait-mark" d="M${n1(Math.min(end - 3, px(i.since)))},${n1(y + BAR - 4)}v3"/>`).join('') +
      (older ? `<path class="wait-mark" d="M${n1(left + 10)},${n1(y - 4)}l-5,4l5,4"/>` : '') +
      (said ? `<text class="wait-text${isIn ? '' : ' beside'}" x="${n1(isIn ? left + pad : left - 7)}" y="${n1(y + 3.5)}"${isIn ? '' : ' text-anchor="end"'}>${esc(said)}</text>` : ''),
    { as: node.idle ? 'wait idle' : 'wait' }
  )
}
