// The Hubs layout: no lines at all. The busiest bots are columns, and where a row meets a column is
// the mail between the two. A small square stands for the mail with a bot that has no column.
import { edgeGroup, n1, penFor, svgOf, type Graph, type GraphEdge } from './graph'
import type { LayoutInput } from './layouts'
import { cutText, esc, textWidth } from './parts'
import { LEFT, ROW_R, YOU_ROW, asks, drawQuiet, drawRow, drawYouRow, hitBox, rowsOf, widthOf } from './rows'

const SQUARE = 8
const STEP = 11
const HEAD_FONT = 11.5
/** How far the names over the columns lean. */
const LEAN = (58 * Math.PI) / 180

export function drawHubs(g: Graph, input: LayoutInput): string {
  const pen = penFor(g, input)
  const width = widthOf(input.width)
  const right = width - 12
  const wide = width < 330 ? 22 : width < 400 ? 25 : 30
  const slots = Math.min(7, Math.max(3, Math.round(width / 95)))
  const mail = g.edges.filter((e) => e.kind === 'mail')
  const rows = rowsOf(g, input.ring(), 0, asks)
  const most = Math.min(7, Math.max(3, Math.round((width - 80) / 100)))
  const busiest = new Set(
    [...rows.rows].filter((r) => r.node.traffic > 0).sort((a, b) => b.node.traffic - a.node.traffic || (a.node.id < b.node.id ? -1 : 1)).slice(0, most).map((r) => r.node.id)
  )
  // The columns stand in the order of the rows, so that they do not change places with every message.
  const hubs = rows.rows.filter((r) => busiest.has(r.node.id)).map((r) => ({ id: r.node.id, name: cutText(r.node.label, 112, HEAD_FONT) }))
  const column = new Map(hubs.map((h, i) => [h.id, 8 + wide * (i + 0.5)]))
  const names = Math.max(0, ...hubs.map((h) => textWidth(h.name, HEAD_FONT)))
  const head = YOU_ROW + (hubs.length > 0 ? Math.max(0, Math.ceil(names * Math.sin(LEAN)) + 16 - YOU_ROW) : 0)
  const squares = 8 + hubs.length * wide + 4

  const { inSquares, more } = fillSquares(mail.filter((e) => !column.has(e.from) && !column.has(e.to)), slots)
  const used = Math.max(0, ...[...inSquares.values()].map((l) => l.length), 0)
  const x = Math.max(LEFT, squares + used * STEP + (more.size > 0 ? 16 : 0) + 8 + ROW_R + 4)
  const cells: string[] = []
  const drawn = rows.rows.map((r) => {
    const id = r.node.id
    const y = r.y + head
    for (const e of mail) {
      if (e.from !== id && e.to !== id) continue
      const at = column.get(e.from === id ? e.to : e.from)
      if (at === undefined) continue
      // The mail of two busy bots is in both rows; the second time it is a twin of the first.
      const twin = column.has(id) && rows.y.get(id)! > rows.y.get(e.from === id ? e.to : e.from)! ? id : ''
      const size = n1(Math.min(wide / 2 - 2, 4.5 + Math.sqrt(e.count) * 1.15))
      cells.push(
        edgeGroup(
          pen,
          e,
          hitBox('edge-hit cell-hit', at - wide / 2, y - 13, at + wide / 2, y + 13) +
            `<circle class="cell-dot" cx="${n1(at)}" cy="${n1(y)}" r="${size}"/>` +
            (e.count > 2 ? `<text class="cell-count" x="${n1(at)}" y="${n1(y + 3.5)}">${e.count}</text>` : ''),
          { as: 'cell', twin }
        )
      )
    }
    inSquares.get(id)?.forEach(({ e, twin }, i) => {
      const left = squares + i * STEP
      cells.push(edgeGroup(pen, e, hitBox('edge-hit cell-hit', left - 1.5, y - 13, left + STEP - 1.5, y + 13) + `<rect class="cell-dot" x="${n1(left)}" y="${n1(y - SQUARE / 2)}" width="${SQUARE}" height="${SQUARE}" rx="2"/>`, { as: 'cell', twin: twin ? id : '' }))
    })
    const own = column.get(id)
    const name = hubs.find((h) => h.id === id)?.name
    const left = more.get(id)
    return drawRow(
      pen,
      { ...r, y },
      x,
      right,
      (own === undefined || !name ? '' : `<text class="hub-name" transform="translate(${n1(own + 3)},${head - 8}) rotate(-58)">${esc(name)}</text><path class="hub-own" d="M${n1(own - 4)},${n1(y)} h8"/>`) +
        (left ? `<text class="aside" x="${n1(squares + used * STEP)}" y="${n1(y + 3.5)}">+${left}</text>` : '')
    )
  })
  const bottom = rows.bottom + head
  const grid =
    rows.rows.filter((r) => r.node.traffic > 0).map((r) => `<path class="guide" d="M8,${n1(r.y + head)} H${n1(x)}"/>`).join('') +
    [...column.values()].map((at) => `<path class="guide" d="M${n1(at)},${head - 4} V${n1(bottom - 4)}"/>`).join('')
  const quiet = drawQuiet(pen, rows.quiet, x - ROW_R, bottom, right)
  return svgOf(
    pen,
    width,
    Math.ceil(quiet.bottom + 8),
    `${grid}<g class="edges">${cells.join('')}${drawn.map((r) => r.edge).join('')}</g>` +
      `<g class="nodes">${drawYouRow(pen, x, head - YOU_ROW, right)}${drawn.map((r) => r.node).join('')}${quiet.html}</g>`,
    'hubs'
  )
}

/**
 * Gives each pair of bots without a column a square: in the row with the most room first, so that
 * every pair shows somewhere, and then in the other row too where there is room (its `twin`). What
 * a row could not show is counted in `more`.
 */
function fillSquares(pairs: readonly GraphEdge[], slots: number): { inSquares: Map<string, { e: GraphEdge; twin: boolean }[]>; more: Map<string, number> } {
  const inSquares = new Map<string, { e: GraphEdge; twin: boolean }[]>()
  const more = new Map<string, number>()
  const row = (id: string) => inSquares.get(id) ?? inSquares.set(id, []).get(id)!
  const recent = [...pairs].sort((a, b) => b.lastAt - a.lastAt || (a.id < b.id ? -1 : 1))
  const second: { e: GraphEdge; id: string }[] = []
  for (const e of recent) {
    const [id, other] = row(e.to).length < row(e.from).length ? [e.to, e.from] : [e.from, e.to]
    row(id).push({ e, twin: false })
    second.push({ e, id: other })
  }
  for (const { e, id } of second) {
    if (row(id).length < slots) row(id).push({ e, twin: true })
    else more.set(id, (more.get(id) ?? 0) + 1)
  }
  for (const list of inSquares.values()) list.sort((a, b) => b.e.lastAt - a.e.lastAt)
  return { inSquares, more }
}
