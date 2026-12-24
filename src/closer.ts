// The Closer to you layout: You are a bar in the middle, and a bot that waits for you stands nearer to
// it the longer it waits. The other bots stay outside. Lines between bots never pass behind You.
import { YOU, arrowhead, edgeGroup, inLayers, isQuiet, lineGroup, markBoxes, n1, nodeDot, nodeGroup, nodeMarks, penFor, placeNumbers, strokeFor, svgOf, type Graph, type GraphEdge, type GraphNode, type Placed } from './graph'
import type { LayoutInput } from './layouts'
import { HOUR } from './model'
import { esc, textWidth, twoLines } from './parts'
import { inRing } from './ring'
import { drawQuiet, gapOf, hitBox, widthOf } from './rows'

const R = 11
/** From the middle of a bot to its name. */
const LABEL_GAP = R + 9
/** Half of the bar that is You. */
const HALF = 13
/** From You to where the lines between bots turn round it, and to the nearest bot. */
const LANE = 8
const NEAREST = LANE + 8 + R + 6
const TOP = 34
/** A wait this long is as near as a bot can get. */
const LONGEST = 72 * HOUR
const MARKS: [number, string][] = [[1, '1h'], [6, '6h'], [24, '1 day'], [72, '3 days']]
const THICKNESS = 0.7

/** From 0, only just waiting, to 1: the first hours count most. */
const nearness = (wait: number) => Math.min(1, Math.log2(1 + Math.max(0, wait) / HOUR) / Math.log2(1 + LONGEST / HOUR))

/** `side`: -1 left of You, 1 right. */
type Spot = { node: GraphNode; x: number; y: number; side: -1 | 1; lines: string[] }
type Point = { x: number; y: number }

export function drawCloser(g: Graph, input: LayoutInput): string {
  const pen = penFor(g, input)
  const width = widthOf(input.width, 900)
  // With little room all bots are on the left of You.
  const both = width >= 440
  const cx = both ? width / 2 : width - 12 - HALF - 8
  const half = cx - HALF
  const labels = Math.min(130, Math.max(both ? 70 : 84, half * 0.4))
  const outside = half - labels - R - 12
  const farthest = Math.max(NEAREST + 20, outside - (outside > 110 ? 26 : 16))
  const since = new Map<string, number>()
  for (const i of g.items) since.set(i.bot, Math.min(since.get(i.bot) ?? Infinity, i.since))
  const away = (wait: number) => farthest - (farthest - NEAREST) * nearness(wait)
  const awayOf = (n: GraphNode) => (since.has(n.id) ? away(g.now - since.get(n.id)!) : outside)

  // The ring folded: bots that write to each other most are above each other on one side.
  const bots = inRing(g.nodes.filter((n) => n.kind === 'bot'), input.ring())
  const active = bots.filter((n) => !isQuiet(n))
  const cut = both ? Math.ceil(active.length / 2) : 0
  const spots = new Map<string, Spot>()
  let bottom = TOP + 40
  for (const [side, list] of [[1, active.slice(0, cut)], [-1, both ? active.slice(cut).reverse() : active]] as [-1 | 1, GraphNode[]][]) {
    let edge = TOP + 6
    for (const node of list) {
      const x = cx + side * (HALF + awayOf(node))
      const lines = twoLines(node.label, (side < 0 ? x : width - x) - LABEL_GAP - 4, 12)
      const y = edge + (node.needsYou > 0 || node.stuck > 0 ? 18 : 14)
      edge = y + (node.live.length > 0 ? R + 11 : node.stuck > 0 || node.idle || lines.length > 1 ? 18 : 14)
      spots.set(node.id, { node, side, x, y, lines })
    }
    bottom = Math.max(bottom, edge + 4)
  }

  const routes = new Map(g.edges.flatMap((e): [string, Route][] => {
    const [a, b] = [spots.get(e.from), spots.get(e.to)]
    return e.kind === 'mail' && a && b ? [[e.id, routeOf(a, b, cx, bottom)]] : []
  }))
  const numbers = placeNumbers(g.edges, (e) => routes.get(e.id)?.at ?? null, [...spots.values()].flatMap((s) => markBoxes(s.node, { ...s, r: R })))
  const line = (e: GraphEdge): string => {
    const [a, b] = [spots.get(e.from), spots.get(e.to)]
    if (e.kind === 'needs-you') {
      if (!a) return ''
      const stroke = n1(Math.min(11, 2.5 + e.count))
      const d = `M${n1(a.x - a.side * (R + 5))},${n1(a.y)} H${n1(cx + a.side * HALF)}`
      return edgeGroup(pen, e, `<path class="edge-line" d="${d}" stroke-width="${stroke}"/><path class="edge-hit" d="${d}" stroke-width="16"/>`, { as: 'pull' })
    }
    const route = routes.get(e.id)
    if (!route || !a || !b) return ''
    const stroke = n1(strokeFor(e.count) * THICKNESS)
    const size = n1(5 + stroke * 1.4)
    const gets = (id: string) => e.ways.some((w) => w.to === id)
    // A line leaves and reaches a bot on the side of You.
    const end = (s: Spot, cutBack: boolean) => s.x - s.side * (gapOf(s.node, R) + (cutBack ? size * 0.7 : 0))
    const number = numbers.get(e.id) ?? { x: 0, y: 0 }
    return lineGroup(
      pen,
      e,
      {
        d: route.path(n1(end(a, gets(a.node.id))), n1(end(b, gets(b.node.id)))),
        tips: [a, b].filter((s) => gets(s.node.id)).map((s) => arrowhead(end(s, false), s.y, -s.side, 0, size)),
        mx: n1(number.x),
        my: n1(number.y + 6.5)
      },
      stroke
    )
  }

  const nodes = [...spots.values()].map((s) => {
    const { node, side, x, y, lines } = s
    const at = n1(x + side * LABEL_GAP)
    const wide = Math.max(...lines.map((l) => textWidth(l, 12)))
    return nodeGroup(
      pen,
      node,
      hitBox('node-hit', side < 0 ? x - LABEL_GAP - wide : x - R - 5, y - 14, side < 0 ? x + R + 5 : x + LABEL_GAP + wide, y + 14) +
        nodeDot(node, { x, y, r: R }) +
        `<text class="node-label${node.needsYou > 0 ? ' strong' : ''}" x="${at}" y="${n1(y + (lines.length > 1 ? -2.5 : 4))}" text-anchor="${side < 0 ? 'end' : 'start'}">${lines.map((l, i) => `<tspan x="${at}" dy="${i * 13}">${esc(l)}</tspan>`).join('')}</text>` +
        nodeMarks(node, leaning(s))
    )
  })
  const you = g.nodes.find((n) => n.id === YOU)
  const marks = (both ? [-1, 1] : [-1]).flatMap((side) =>
    MARKS.map(([hours, name]) => {
      const x = n1(cx + side * (HALF + away(hours * HOUR)))
      return `<path class="tick" d="M${x},${TOP - 14} V${n1(bottom)}"/>` + (hours === 24 && farthest - NEAREST < 110 ? '' : `<text class="aside mid" x="${x}" y="${TOP - 20}">${name}</text>`)
    })
  )
  const quiet = drawQuiet(pen, bots.filter((n) => isQuiet(n)), 12, bottom + LANE + 4, width - 12)
  return svgOf(
    pen,
    width,
    Math.ceil(quiet.bottom + 10),
    `${marks.join('')}<g class="edges">${inLayers(pen).map(line).join('')}</g><g class="nodes">` +
      (you
        ? nodeGroup(
            pen,
            you,
            `<rect class="node-dot" x="${n1(cx - HALF)}" y="${TOP}" width="${2 * HALF}" height="${n1(bottom - TOP)}" rx="${HALF}"/><text class="you-label" x="${n1(cx)}" y="${TOP + 20}">You</text>` +
              nodeMarks(you, { x: cx, y: TOP + 7, r: HALF })
          )
        : '') +
      `${nodes.join('')}${quiet.html}</g>`,
    'closer'
  )
}

/** A long row of live dots stays clear of the name beside the bot. */
function leaning({ node, side, x, y }: Spot): Pick<Placed, 'x' | 'y' | 'r' | 'lean'> {
  if (node.live.length < 4) return { x, y, r: R }
  const row = markBoxes(node, { x: 0, y: 0, r: R }).slice(-1)[0]
  return { x, y, r: R, lean: side > 0 ? Math.min(0, R + 4 - row.right) : Math.max(0, -R - 4 - row.left) }
}

type Route = { path: (ax: number, bx: number) => string; at: (t: number) => Point }

/**
 * The way of a line. On one side of You it is a bow towards You that stops short of it; to the other
 * side it goes up or down beside You and round its end.
 */
function routeOf(a: Spot, b: Spot, cx: number, bottom: number): Route {
  const lane = (side: number) => cx + side * (HALF + LANE)
  if (a.side === b.side) {
    const inner = Math.min(a.side * a.x, b.side * b.x)
    const reach = 26 + Math.min(80, Math.abs(a.y - b.y) * 0.4)
    const c = a.side * Math.max(a.side * lane(a.side), inner - reach)
    return {
      path: (ax, bx) => `M${ax},${n1(a.y)} C${n1(c)},${n1(a.y)} ${n1(c)},${n1(b.y)} ${bx},${n1(b.y)}`,
      at: (t) => ({ x: (1 - t) ** 3 * a.x + 3 * t * (1 - t) * c + t ** 3 * b.x, y: (1 - t) ** 2 * (1 + 2 * t) * a.y + t * t * (3 - 2 * t) * b.y })
    }
  }
  const up = a.y + b.y < TOP + bottom
  const end = up ? TOP - LANE : bottom + LANE
  const way = up ? -1 : 1
  /** From a bot into the lane beside You, and along it. */
  const turn = (s: Spot) => s.y + way * Math.min(40, Math.abs(end - s.y) * 0.6)
  const corner = (s: Spot) => ({ x: lane(s.side), y: end - way * 10 })
  const [p, q] = [corner(a), corner(b)]
  return {
    path: (ax, bx) =>
      `M${ax},${n1(a.y)} Q${n1(p.x)},${n1(a.y)} ${n1(p.x)},${n1(turn(a))} V${n1(p.y)} Q${n1(p.x)},${n1(end)} ${n1(p.x - a.side * 10)},${n1(end)}` +
      ` H${n1(q.x - b.side * 10)} Q${n1(q.x)},${n1(end)} ${n1(q.x)},${n1(q.y)} V${n1(turn(b))} Q${n1(q.x)},${n1(b.y)} ${bx},${n1(b.y)}`,
    at: (t) => {
      const [s, u] = t < 0.5 ? [a, t * 2] : [b, (1 - t) * 2]
      const x = lane(s.side)
      return { x: (1 - u) ** 2 * s.x + (1 - (1 - u) ** 2) * x, y: s.y * (1 - u * u) + turn(s) * u * u }
    }
  }
}
