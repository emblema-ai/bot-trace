// The Circle layout: the bots in a ring in the order of src/ring.ts, You in its centre. Lines
// between bots bend round You; only the dashed ones of bots that need you reach it. In a narrow
// panel the ring is higher than wide, so that it has room for every bot and its label.
import { NODE_R, YOU, YOU_R, arrowhead, markBoxes, n1, type Box, type Graph, type GraphEdge, type GraphNode, type Layout, type Line, type Placed } from './graph'
import { textWidth, twoLines } from './parts'
import type { Ring } from './ring'

const LABEL_FONT = 12
/** From the middle of a line of a label to its edge, for one line and for two. */
const HALF = [7, 13.5]
/** A label further than this from its place beside the bot gets a thin line to it. */
const FAR = 12
/** Free room round You that no line between bots enters, past the badge of the thickest one. */
const FREE = 8
const THICKNESS = 0.8
/** From one bot to the next, beside their dots: room for the live dots of the one and the badge and
 * the ring of the other, when they stand one above the other. */
const BETWEEN = 17

/** A point of the ring, from its centre: `nx`,`ny` is the way straight out of the ring there. */
type Point = { x: number; y: number; nx: number; ny: number }
type Points = (part: number) => Point

/** A ring `rx` to each side and `ry` up and down: a circle, or two half circles with straight sides. */
type Shape = { rx: number; ry: number }

/** The points of a ring, clockwise from its top, by how far along it they are. */
function pointsOf({ rx, ry }: Shape): Points {
  const side = 2 * (ry - rx)
  const half = Math.PI * rx
  const bend = (angle: number, y: number): Point => ({ x: rx * Math.sin(angle), y: y - rx * Math.cos(angle), nx: Math.sin(angle), ny: -Math.cos(angle) })
  return (part) => {
    const far = (part - Math.floor(part)) * 2 * (half + side)
    if (far <= half / 2) return bend(far / rx, -side / 2)
    if (far <= half / 2 + side) return { x: rx, y: far - half / 2 - side / 2, nx: 1, ny: 0 }
    if (far <= half * 1.5 + side) return bend((far - side) / rx, side / 2)
    if (far <= half * 1.5 + 2 * side) return { x: -rx, y: half * 1.5 + 1.5 * side - far, nx: -1, ny: 0 }
    return bend((far - 2 * side) / rx, -side / 2)
  }
}

/** A circle where the panel is wide enough for all bots, else as high as they need. */
function shapeFor(count: number, width: number, r: number): Shape {
  const labels = Math.min(104, Math.max(74, width * 0.21))
  const room = width / 2 - labels - r - 10
  const length = count * (2 * r + BETWEEN)
  const roomy = Math.max(104, length / (2 * Math.PI))
  if (room >= roomy) return { rx: roomy, ry: roomy }
  return { rx: room, ry: Math.max(104, room + (length - 2 * Math.PI * room) / 4) }
}

const overlap = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

type Spot = Point & { node: GraphNode; part: number; lean?: number; dots?: number }

/**
 * Moves the rows of live dots to the side, so that they stay clear of You and of the bots beside and
 * below them: a long row with its "+2" is wider than the bot. Where even that leaves no room, it
 * shows three dots and a higher number.
 */
function leanRows(spots: readonly Spot[], r: number, youR: number): void {
  const rowOf = (s: Spot, lean = s.lean ?? 0): Box => {
    const [row] = markBoxes(s.node, { ...s, r, lean }).slice(-1)
    return { ...row, top: s.y + r + 3 }
  }
  // Two rows side by side each go half the way.
  for (let turn = 0; turn < 2; turn++)
    for (const s of spots) {
      if (s.node.live.length < 3) continue
      const near = spots.filter((o) => o !== s && Math.abs(o.y - s.y) < 80 && Math.abs(o.x - s.x) < 100)
      const round = [
        { x: 0, y: 0, r: youR + 1 },
        ...near.map((o) => ({ x: o.x, y: o.y, r: r + (o.node.stuck > 0 || o.node.idle ? 5.5 : 1) })),
        ...near.filter((o) => o.node.needsYou > 0).map((o) => ({ x: o.x + r * 0.72, y: o.y - r * 0.72, r: 9 }))
      ]
      const rows = near.filter((o) => o.node.live.length > 0).map((o) => rowOf(o))
      /** How deep the row lies in what is near it. */
      const depth = (lean: number) => {
        const row = rowOf(s, lean)
        const inRound = round.map((c) => c.r + 1 - Math.hypot(Math.max(row.left - c.x, c.x - row.right, 0), Math.max(row.top - c.y, c.y - row.bottom, 0)))
        const inRows = rows.map((o) => Math.min(Math.min(row.right, o.right) - Math.max(row.left, o.left), Math.min(row.bottom, o.bottom) - Math.max(row.top, o.top)))
        return [...inRound, ...inRows].reduce((sum, d) => sum + Math.max(0, d), 0)
      }
      const clear = () => {
        let best = { lean: 0, deep: depth(0) }
        for (let by = 1; by <= 30 && best.deep > 0; by++)
          for (const lean of [by, -by]) {
            const deep = depth(lean)
            if (deep < best.deep - 0.2) best = { lean, deep }
          }
        s.lean = best.lean
        return best.deep < 0.5
      }
      if (clear() || s.node.live.length === 3) continue
      s.dots = 3
      clear()
    }
}

/**
 * Puts the labels of one side of the ring outside it. From the middle of the side outwards, each
 * goes beside its bot, or as much further out as the labels and bots before it need: so no label
 * ever lies on another, or on a bot.
 */
function placeLabels(spots: readonly Spot[], r: number, width: number, cx: number): Map<string, Pick<Placed, 'side' | 'lines'> & { label: NonNullable<Placed['label']> }> {
  const out = new Map<string, Pick<Placed, 'side' | 'lines'> & { label: NonNullable<Placed['label']> }>()
  for (const right of [true, false]) {
    const side = spots.filter((s) => s.x >= -0.01 === right)
    const boxes = new Map(side.map((s) => [s, markBoxes(s.node, { ...s, r })]))
    for (const down of [true, false]) {
      const way = down ? 1 : -1
      const row = side.filter((s) => s.y >= 0 === down).sort((a, b) => way * (a.y - b.y))
      /** How far out the labels before this one reach. */
      let edge = -Infinity
      row.forEach((s, i) => {
        const inner = [...row.slice(0, i + 1), ...side.filter((o) => o.y >= 0 !== down)].flatMap((o) => boxes.get(o) ?? [])
        const outer = row.slice(i + 1).flatMap((o) => boxes.get(o) ?? [])
        const gap = r + 12
        let x = s.x + (right ? 1 : -1) * Math.max(2, Math.abs(s.nx) * gap)
        const natural = s.y + s.ny * gap
        const fit = () => {
          const room = (right ? width - cx - x : cx + x) - 4
          const lines = twoLines(s.node.label, room, LABEL_FONT)
          const wide = Math.max(...lines.map((l) => textWidth(l, LABEL_FONT)))
          const half = HALF[lines.length - 1]
          const boxAt = (y: number): Box => ({ left: right ? x - 1 : x - wide, right: right ? x + wide : x + 1, top: y - half, bottom: y + half })
          let y = Math.max(way * natural, edge + half)
          for (let hit = true; hit; ) {
            hit = false
            for (const b of inner)
              if (overlap(boxAt(way * y), b)) {
                y = way * (down ? b.bottom : b.top) + half + 0.5
                hit = true
              }
          }
          return { lines, wide, half, y: way * y, box: boxAt(way * y) }
        }
        let label = fit()
        // A bot further out has marks that reach under the start of this label: start beside them.
        for (const b of outer)
          if (overlap(label.box, b)) {
            x = right ? Math.max(x, b.right + 2) : Math.min(x, b.left - 2)
            label = fit()
          }
        edge = way * label.y + label.half
        const moved = Math.abs(label.y - natural) > FAR
        const from = { x: s.x + s.nx * (r + 6), y: s.y + s.ny * (r + 6) }
        out.set(s.node.id, {
          side: right ? 'right' : 'left',
          lines: label.lines,
          label: { x, y: label.y, width: label.wide, height: 2 * label.half, leader: moved ? `M${n1(from.x)},${n1(from.y)} L${n1(x - (right ? 3 : -3))},${n1(label.y)}` : null }
        })
      })
    }
  }
  return out
}

/** The bots of the graph in the order of the ring; one it does not know comes last, never missing. */
function inOrder(g: Graph, ring: Ring): { bots: GraphNode[]; talking: number } {
  const bots = new Map(g.nodes.filter((n) => n.kind === 'bot').map((n) => [n.id, n]))
  const take = (names: readonly string[]) =>
    names.flatMap((name) => {
      const node = bots.get(name)
      bots.delete(name)
      return node ? [node] : []
    })
  const talk = take(ring.talk)
  return { bots: [...talk, ...take(ring.quiet), ...bots.values()], talking: talk.length }
}

export function layoutCircle(g: Graph, width: number, ring: Ring): Layout {
  const w = Math.max(280, Math.round(width))
  const { bots, talking } = inOrder(g, ring)
  const r = bots.length > 24 || w < 420 ? NODE_R - 2 : NODE_R
  const { rx, ry } = shapeFor(bots.length, w, r)
  const youR = rx < 70 ? 17 : YOU_R
  const at = pointsOf({ rx, ry })
  const cx = w / 2
  // The middle of the bots with mail is at the top, so the quiet ones are at the bottom.
  const first = (Math.max(1, talking) - 1) / 2
  const spots = bots.map((node, i): Spot => {
    const part = (i - first) / bots.length
    return { node, part, ...at(part) }
  })
  leanRows(spots, r, youR)
  const labels = placeLabels(spots, r, w, cx)

  const tops = [-ry - 24, ...[...labels.values()].map((l) => l.label.y - l.label.height / 2)]
  const bottoms = [ry + 28, ...[...labels.values()].map((l) => l.label.y + l.label.height / 2)]
  const cy = Math.ceil(10 - Math.min(...tops))
  const nodes = new Map<string, Placed>()
  const shift = (d: string | null) => d && d.replace(/([-\d.]+),([-\d.]+)/g, (_, x: string, y: string) => `${n1(Number(x) + cx)},${n1(Number(y) + cy)}`)
  for (const s of spots) {
    const l = labels.get(s.node.id)
    if (l) nodes.set(s.node.id, { id: s.node.id, x: cx + s.x, y: cy + s.y, r, lean: s.lean, dots: s.dots, side: l.side, lines: l.lines, label: { ...l.label, x: cx + l.label.x, y: cy + l.label.y, leader: shift(l.label.leader) } })
  }
  if (g.nodes.some((n) => n.id === YOU)) nodes.set(YOU, { id: YOU, x: cx, y: cy, r: youR, side: 'center', lines: ['You'] })

  const spotOf = new Map(spots.map((s) => [s.node.id, s]))
  const curves = new Map(
    g.edges.flatMap((e): [string, Curve][] => {
      const [a, b] = [spotOf.get(e.from), spotOf.get(e.to)]
      return e.kind === 'mail' && a && b ? [[e.id, roundYou(a, b, { rx, ry, r, free: youR + FREE }, at)]] : []
    })
  )
  const numbers = placeNumbers(g, curves, spots.flatMap((s) => markBoxes(s.node, { ...s, r })))
  /** How far from a bot's middle a line ends that comes from the direction `uy`: beside its marks. */
  const gapOf = (p: Placed, uy: number) => {
    const node = spotOf.get(p.id)?.node
    if (!node) return p.r + 3
    return p.r + (node.stuck > 0 || node.idle ? 7 : 3) + (node.live.length > 0 && uy > 0.5 ? 7 : 0)
  }

  function line(e: GraphEdge, a: Placed, b: Placed, heads: readonly string[], size: number): Line {
    if (e.kind === 'needs-you') {
      const far = Math.hypot(a.x - b.x, a.y - b.y) || 1
      const ux = (a.x - b.x) / far
      const uy = (a.y - b.y) / far
      const from = gapOf(a, -uy)
      const to = b.r + 3
      return {
        d: `M${n1(a.x - ux * from)},${n1(a.y - uy * from)} L${n1(b.x + ux * (to + size * 0.7))},${n1(b.y + uy * (to + size * 0.7))}`,
        tips: [arrowhead(b.x + ux * to, b.y + uy * to, ux, uy, size)],
        mx: n1((a.x + b.x) / 2),
        my: n1((a.y + b.y) / 2)
      }
    }
    const curve = curves.get(e.id)
    if (!curve) return { d: '', tips: [], mx: 0, my: 0 }
    const number = numbers.get(e.id) ?? { x: 0, y: 0 }
    // Both ends are cut off along the curve itself, so that it comes no nearer to You than it does.
    const end = (p: Placed, from: 0 | 1) => {
      const spot = from ? curve.b : curve.a
      const gap = gapOf(p, (curve.y - spot.y) / (Math.hypot(curve.x - spot.x, curve.y - spot.y) || 1))
      if (!heads.includes(p.id)) return { t: along(curve, from, gap), tip: [] }
      const point = onCurve(curve, along(curve, from, gap))
      const back = onCurve(curve, along(curve, from, gap + size))
      const far = Math.hypot(back.x - point.x, back.y - point.y) || 1
      return { t: along(curve, from, gap + size * 0.7), tip: [arrowhead(cx + point.x, cy + point.y, (back.x - point.x) / far, (back.y - point.y) / far, size)] }
    }
    const [s, t] = [end(a, 0), end(b, 1)]
    return { d: between(curve, s.t, Math.max(s.t, t.t), cx, cy), tips: [...s.tip, ...t.tip], mx: n1(cx + number.x), my: n1(cy + number.y + 6.5) }
  }
  return { width: w, height: Math.ceil(cy + Math.max(...bottoms) + 10), cx, cy, nodes, thickness: THICKNESS, line }
}

/** A quadratic curve from `a` to `b` with the control point x,y; all from the centre of the ring. */
type Curve = { a: Spot; b: Spot; x: number; y: number }

function onCurve(c: Curve, t: number): { x: number; y: number } {
  const u = 1 - t
  return { x: u * u * c.a.x + 2 * t * u * c.x + t * t * c.b.x, y: u * u * c.a.y + 2 * t * u * c.y + t * t * c.b.y }
}

/** Where the curve gets `far` away from its end `from` (0 or 1), but at most in its middle. */
function along(c: Curve, from: 0 | 1, far: number): number {
  const p = from ? c.b : c.a
  for (let i = 1; i < 50; i++) {
    const t = from ? 1 - i / 100 : i / 100
    const q = onCurve(c, t)
    if (Math.hypot(q.x - p.x, q.y - p.y) >= far) return t
  }
  return 0.5
}

/** The part of the curve from `t` to `u` as an SVG path, moved by cx,cy. */
function between(c: Curve, t: number, u: number, cx: number, cy: number): string {
  const [from, to] = [onCurve(c, t), onCurve(c, u)]
  const mix = (a: number, q: number, b: number) => (1 - t) * (1 - u) * a + ((1 - t) * u + t * (1 - u)) * q + t * u * b
  return `M${n1(cx + from.x)},${n1(cy + from.y)} Q${n1(cx + mix(c.a.x, c.x, c.b.x))},${n1(cy + mix(c.a.y, c.y, c.b.y))} ${n1(cx + to.x)},${n1(cy + to.y)}`
}

/**
 * The line between two bots. Bots side by side have a short bow just inside the ring; the further
 * apart they are, the closer their line comes to You, but it stays outside of `free`.
 */
function roundYou(a: Spot, b: Spot, size: { rx: number; ry: number; r: number; free: number }, at: Points): Curve {
  let apart = b.part - a.part
  apart -= Math.round(apart)
  const mid = at(a.part + apart / 2)
  const near = (1 - 2 * Math.abs(apart)) ** 1.25
  const inner = (radius: number) => size.free + Math.max(0, radius - size.r - 14 - size.free) * near
  const [x, y] = [(mid.x * inner(size.rx)) / size.rx, (mid.y * inner(size.ry)) / size.ry]
  return { a, b, x: 2 * x - (a.x + b.x) / 2, y: 2 * y - (a.y + b.y) / 2 }
}

/**
 * Where the number of each line goes: in its middle, or further along it where another number or a
 * bot is in the way. The bright and busy lines choose first.
 */
function placeNumbers(g: Graph, curves: ReadonlyMap<string, Curve>, taken: readonly Box[]): Map<string, { x: number; y: number }> {
  const boxes = [...taken]
  const out = new Map<string, { x: number; y: number }>()
  const rank = { bright: 0, medium: 1, faint: 2 }
  for (const e of [...g.edges].sort((a, b) => rank[a.level] - rank[b.level] || b.count - a.count)) {
    const curve = curves.get(e.id)
    if (!curve || e.count < 2) continue
    const half = 3 + 3 * String(e.count).length
    const boxAt = (p: { x: number; y: number }): Box => ({ left: p.x - half, right: p.x + half, top: p.y - 6, bottom: p.y + 6 })
    const places = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.2, 0.8].map((t) => onCurve(curve, t))
    const place = places.find((p) => !boxes.some((b) => overlap(b, boxAt(p)))) ?? places[0]
    boxes.push(boxAt(place))
    out.set(e.id, place)
  }
  return out
}
