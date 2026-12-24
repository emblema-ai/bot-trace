// The Threads layout: a row for each bot, and an upright line of its own for each pair that wrote to
// each other, so that no line crosses or covers another. The newest are next to the names.
import { arrowhead, edgeGroup, n1, penFor, strokeFor, svgOf, type Graph, type GraphEdge, type Level } from './graph'
import type { LayoutInput } from './layouts'
import { textWidth } from './parts'
import { LEFT, ROW_R, YOU_ROW, asks, drawQuiet, drawRow, drawYouRow, joined, rowsOf, widthOf } from './rows'

/** The newest first, so from the right; how wide a column of each is at most, and how it shares the room. */
const ZONES: { level: Level; name: string; most: number; share: number }[] = [
  { level: 'bright', name: 'last hour, or no answer yet', most: 15, share: 3 },
  { level: 'medium', name: '6 hours', most: 12, share: 2 },
  { level: 'faint', name: 'earlier', most: 9, share: 1 }
]
const HEAD = 20

type Thread = { e: GraphEdge; a: number; b: number }

/** Puts threads that do not touch into one column: the newest first, each as near as it fits. */
function columnsOf(threads: readonly Thread[]): Thread[][] {
  const columns: Thread[][] = []
  const span = (t: Thread) => [Math.min(t.a, t.b) - 8, Math.max(t.a, t.b) + 8]
  for (const t of [...threads].sort((p, q) => q.e.lastAt - p.e.lastAt || (p.e.id < q.e.id ? -1 : 1))) {
    const [top, bottom] = span(t)
    const free = columns.find((c) => c.every((o) => span(o)[0] >= bottom || span(o)[1] <= top))
    if (free) free.push(t)
    else columns.push([t])
  }
  return columns
}

export function drawThreads(g: Graph, input: LayoutInput): string {
  const pen = penFor(g, input)
  const width = widthOf(input.width)
  const right = width - 12
  const rows = rowsOf(g, input.ring(), HEAD + YOU_ROW - 4, asks)
  const threads = g.edges.flatMap((e): Thread[] => {
    const at = joined(rows, e)
    return at ? [{ e, ...at }] : []
  })
  // Without mail there is nothing to keep room for.
  const room = threads.length > 0 ? Math.min(320, Math.max(104, width * 0.38)) : 0
  const x = Math.max(LEFT, 8 + room + 14 + ROW_R)
  const zones = ZONES.map((z) => ({ ...z, columns: columnsOf(threads.filter((t) => t.e.level === z.level)) }))
  const unit = room / Math.max(1, zones.reduce((sum, z) => sum + z.columns.length * z.share, 0))
  const lines: string[] = []
  const heads: string[] = []
  const start = new Map<string, number>()
  let edge = 8 + room
  for (const z of zones) {
    if (z.columns.length === 0) continue
    const wide = Math.min(z.most, unit * z.share)
    const from = edge
    for (const column of z.columns) {
      const at = edge - wide / 2
      edge -= wide
      for (const { e, a, b } of column) {
        const stroke = n1(Math.min(strokeFor(e.count) * 0.75, Math.max(0.8, wide * 0.4)))
        const size = n1(Math.min(8, Math.max(3.5, wide * 0.8)))
        for (const id of [e.from, e.to]) start.set(id, Math.min(start.get(id) ?? Infinity, at))
        /** An arrowhead at the end that got mail, a dot at the one that only wrote. */
        const end = (id: string, y: number, other: number) => {
          const way = Math.sign(other - y)
          return e.ways.some((w) => w.to === id)
            ? { y: y + way * size * 0.7, mark: `<path class="edge-tip" d="${arrowhead(at, y, 0, way, size)}"/>` }
            : { y, mark: `<circle class="edge-tip" cx="${n1(at)}" cy="${n1(y)}" r="${n1(Math.min(2.8, size * 0.42))}"/>` }
        }
        const [p, q] = [end(e.from, a, b), end(e.to, b, a)]
        const d = `M${n1(at)},${n1(p.y)} V${n1(q.y)}`
        const number = e.count > 1 && wide >= 12 && Math.abs(a - b) > 34 ? `<text class="edge-count" x="${n1(at)}" y="${n1((a + b) / 2 + 3.5)}">${e.count}</text>` : ''
        lines.push(edgeGroup(pen, e, `<path class="edge-line" d="${d}" stroke-width="${stroke}"/>${p.mark}${q.mark}<path class="edge-hit" d="${d}" stroke-width="${n1(Math.max(4, wide))}"/>${number}`))
      }
    }
    // The name of a zone, where it fits; that of the newest may run on over the names.
    const newest = heads.length === 0 && z.level === 'bright'
    heads.push(
      `<path class="tick" d="M${n1(edge)},6 V${n1(rows.bottom)}"/>` +
        (newest || from - edge > textWidth(z.name, 10) + 6 ? `<text class="aside" x="${n1(edge + 4)}" y="13">${z.name}</text>` : '')
    )
  }
  const guides = rows.rows.map((r) => `<path class="guide" d="M${n1(start.get(r.node.id) ?? x)},${n1(r.y)} H${n1(x)}"/>`)
  const drawn = rows.rows.map((r) => drawRow(pen, r, x, right))
  const quiet = drawQuiet(pen, rows.quiet, x - ROW_R, rows.bottom, right)
  return svgOf(
    pen,
    width,
    Math.ceil(quiet.bottom + 8),
    `${heads.join('')}${guides.join('')}<g class="edges">${lines.join('')}${drawn.map((r) => r.edge).join('')}</g>` +
      `<g class="nodes">${drawYouRow(pen, x, HEAD - 4, right)}${drawn.map((r) => r.node).join('')}${quiet.html}</g>`,
    'threads'
  )
}
