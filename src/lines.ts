// The Lines layout: a row for each bot, what it asks on the right, and on the left a bow from row to
// row for the mail between two bots.
import { arrowhead, inLayers, lineGroup, markBoxes, n1, penFor, placeNumbers, strokeFor, svgOf, type Graph, type GraphEdge } from './graph'
import type { LayoutInput } from './layouts'
import { LEFT, ROW_R, YOU_ROW, asks, dotOf, drawQuiet, drawRow, drawYouRow, gapOf, joined, rowsOf, widthOf } from './rows'

const THICKNESS = 0.7

/** A bow: it leaves and ends at the dots of two rows, and goes `c` to the left between them. */
type Bow = { ax: number; bx: number; a: number; b: number; c: number }

function onBow({ ax, bx, a, b, c }: Bow, t: number): { x: number; y: number } {
  const u = 1 - t
  return { x: u ** 3 * ax + 3 * t * u * c + t ** 3 * bx, y: u * u * (1 + 2 * t) * a + t * t * (3 - 2 * t) * b }
}

export function drawLines(g: Graph, input: LayoutInput): string {
  const pen = penFor(g, input)
  const width = widthOf(input.width)
  const right = width - 12
  const rows = rowsOf(g, input.ring(), YOU_ROW, asks)
  // Without mail there is nothing to keep room for.
  const reach = g.edges.some((e) => joined(rows, e)) ? Math.min(220, Math.max(76, width * 0.3)) : LEFT - 8 - ROW_R
  const x = 8 + reach + ROW_R
  const nodes = new Map(g.nodes.map((n) => [n.id, n]))
  const far = (e: GraphEdge) => {
    const at = joined(rows, e)
    return at ? Math.abs(at.a - at.b) : 0
  }
  // The longest line has the widest bow; where all are short, none is wide.
  const longest = Math.max(320, ...g.edges.map(far))
  const bows = new Map(
    g.edges.flatMap((e): [string, Bow][] => {
      const at = joined(rows, e)
      const [from, to] = [nodes.get(e.from), nodes.get(e.to)]
      if (!at || !from || !to) return []
      const [ax, bx] = [x - gapOf(from), x - gapOf(to)]
      const tip = x - ROW_R - 14 - (far(e) / longest) ** 0.8 * (reach - 22)
      // In its middle a bow is three quarters of the way from the dots to its control points.
      return [[e.id, { ax, bx, ...at, c: (tip - (ax + bx) / 8) / 0.75 }]]
    })
  )
  const numbers = placeNumbers(
    g.edges,
    (e) => {
      const bow = bows.get(e.id)
      return bow ? (t) => onBow(bow, t) : null
    },
    rows.rows.flatMap((r) => markBoxes(r.node, dotOf(r.node, x, r.y)))
  )
  const line = (e: GraphEdge): string => {
    const bow = bows.get(e.id)
    if (!bow) return ''
    const stroke = n1(strokeFor(e.count) * THICKNESS)
    const size = n1(5 + stroke * 1.4)
    const gets = (id: string) => e.ways.some((w) => w.to === id)
    const end = (id: string, at: number) => at - (gets(id) ? size * 0.7 : 0)
    const number = numbers.get(e.id) ?? { x: 0, y: 0 }
    const tips = [...(gets(e.from) ? [arrowhead(bow.ax, bow.a, -1, 0, size)] : []), ...(gets(e.to) ? [arrowhead(bow.bx, bow.b, -1, 0, size)] : [])]
    const d = `M${n1(end(e.from, bow.ax))},${n1(bow.a)} C${n1(bow.c)},${n1(bow.a)} ${n1(bow.c)},${n1(bow.b)} ${n1(end(e.to, bow.bx))},${n1(bow.b)}`
    return lineGroup(pen, e, { d, tips, mx: n1(number.x), my: n1(number.y + 6.5) }, stroke)
  }
  const drawn = rows.rows.map((r) => drawRow(pen, r, x, right))
  const quiet = drawQuiet(pen, rows.quiet, x - ROW_R, rows.bottom, right)
  return svgOf(
    pen,
    width,
    Math.ceil(quiet.bottom + 8),
    `<g class="edges">${inLayers(pen).map(line).join('')}${drawn.map((r) => r.edge).join('')}</g>` +
      `<g class="nodes">${drawYouRow(pen, x, 0, right)}${drawn.map((r) => r.node).join('')}${quiet.html}</g>`,
    'lines'
  )
}
