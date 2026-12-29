// The Circle layout: the bots in a circle in the order of src/ring.ts, You in its centre. Lines
// between bots bend round You; only the dashed ones of bots that need you reach it. In a narrow
// panel the circle is higher than wide, so that it has room for every bot and its label.
//
// Each bot has one ring of its own, which fills up with the time it worked in the picked period (time.ts).
// The busiest say their time beside their name; the names of the rest step back (LAYOUT_CSS). The ring says
// nothing else: how a bot stands is in the middle, as the number of items that need you, on full orange while
// the bot is idle, or as a red dot for a stuck worker.
import { AFTER_GAP, MAX_DOTS, NODE_R, YOU, YOU_R, arrowhead, markBoxes, n1, overlap, placeNumbers, type Box, type Graph, type GraphEdge, type GraphNode, type Layout, type Line, type Placed } from './graph'
import { textWidth, twoLines } from './parts'
import { inRing, type Ring } from './ring'
import { FULL_FROM, badgeIn, hours, partOf, partsOf, shortHours, timeDot, type BotTime } from './time'

const LABEL_FONT = 12
/** From the middle of a label to its edge, by its lines. */
const HALF = [7, 13.5, 20]
/** A label further than this from its place beside the bot gets a thin line to it, if another bot is
 * not much further from it than its own. */
const FAR = 12
const NEAR = 30
/** Free room round You that no line between bots enters, past the badge of the thickest one. */
const FREE = 8
const THICKNESS = 0.5
/** From one bot to the next, beside their rings: room for the live dots of the one, and some air, when
 * they stand one above the other. */
const BETWEEN = 17
/** From the middle of one bot to the next where there is the least room. */
const CLOSE = 36
/** A label has at least this much room, in one or two lines. */
const LEAST_LABEL = 74
/** The smallest ring, by radius, so that there is room between You and the bots. */
const SMALLEST = 104
/** The time is said of this many bots at most, and of none with less than this part of the longest. */
const SAID = 6
const SAID_FROM = 0.1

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

/** The width of a name in one line, or in two where that is less. */
function leastWidth(name: string): number {
  const words = name.split(' ')
  const wide = (from: number, to?: number) => textWidth(words.slice(from, to).join(' '), LABEL_FONT)
  return Math.min(...words.map((_, i) => Math.max(wide(0, i), wide(i))))
}

/**
 * A circle, with room between the bots where the panel has it. Where it has not, the bots first get
 * smaller and closer; only when that is not enough is the ring higher than wide.
 */
function shapeFor(names: readonly string[], width: number): Shape & { r: number } {
  const count = names.length
  const most = count > 24 || width < 420 ? NODE_R - 2 : NODE_R
  const radiusFor = (step: number) => Math.max(SMALLEST, (count * step) / (2 * Math.PI))
  /** What is left beside labels of this width. */
  const beside = (labels: number, r: number) => width / 2 - labels - r - 10
  const room = beside(Math.min(104, Math.max(LEAST_LABEL, width * 0.21)), most)
  const roomy = radiusFor(2 * most + BETWEEN)
  if (room >= roomy) return { rx: roomy, ry: roomy, r: most }
  const close = radiusFor(CLOSE)
  let rx = beside(LEAST_LABEL, sizeFor(CLOSE)) >= close ? Math.max(room, close) : room
  // A few bots in a narrow panel: as round as their own names leave room for.
  if (roomy === SMALLEST) rx = Math.min(SMALLEST, Math.max(rx, beside(Math.max(0, ...names.map(leastWidth)) + 7, most)))
  const ry = Math.max(rx, SMALLEST, rx + (count * CLOSE - 2 * Math.PI * rx) / 4)
  const step = (2 * Math.PI * rx + 4 * (ry - rx)) / Math.max(1, count)
  return { rx, ry, r: Math.min(most, sizeFor(step)) }
}

/** The largest bots, by radius, that stand clear of each other one above the other, marks and all. */
const sizeFor = (step: number) => (step - 15) / 2

/** A bot in the ring, from its centre. `middle`: the radius of its badge. `after`: the time that stands after its
 * name, and shorter words for the same; most have none. */
type Spot = Point & { node: GraphNode; part: number; middle: number; after?: readonly string[]; lean?: number; dots?: number }

/** The room a bot's dot and marks take, and its row of live dots no more than it is high. */
const roomOf = (s: Spot, r: number): Box[] => {
  const boxes = markBoxes(s.node, { ...s, r })
  return s.node.live.length > 0 ? [...boxes.slice(0, -1), { ...boxes[boxes.length - 1], top: s.y + r + 3 }] : boxes
}

/**
 * Moves the rows of live dots to the side, so that they stay clear of You and of the bots beside and
 * below them: a long row with its "+2" is wider than the bot. Where even that leaves no room, it
 * shows three dots, or one, and a higher number.
 */
function leanRows(spots: readonly Spot[], r: number, youR: number): void {
  const rowOf = (s: Spot, lean = s.lean ?? 0): Box => ({ ...roomOf({ ...s, lean }, r).slice(-1)[0], bottom: s.y + r + 9 })
  // Two rows side by side each go half the way.
  for (let turn = 0; turn < 2; turn++)
    for (const s of spots) {
      if (s.node.live.length < 3) continue
      const near = spots.filter((o) => o !== s && Math.abs(o.y - s.y) < 80 && Math.abs(o.x - s.x) < 100)
      const round = [{ x: 0, y: 0, r: youR + 1 }, ...near.map((o) => ({ x: o.x, y: o.y, r: r + 1 }))]
      const rows = near.filter((o) => o.node.live.length > 0).map((o) => rowOf(o))
      /** How deep the row lies in what is near it. */
      const depth = (lean: number) => {
        const row = rowOf(s, lean)
        const inRound = round.map((c) => c.r + 0.5 - Math.hypot(Math.max(row.left - c.x, c.x - row.right, 0), Math.max(row.top - c.y, c.y - row.bottom, 0)))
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
      for (const dots of [MAX_DOTS, 3, 1]) {
        s.dots = dots
        if (clear()) break
      }
    }
}

type Label = Pick<Placed, 'side' | 'lines' | 'after'> & { label: NonNullable<Placed['label']> }

/** The name of a bot in at most two lines, and the word after it beside the last one, or under it where
 * there is no room, and there a shorter one if need be. */
function linesOf({ node, after }: Spot, room: number): Pick<Label, 'lines' | 'after'> & { wide: number; half: number } {
  const lines = twoLines(node.label, room, LABEL_FONT)
  const widths = lines.map((l) => textWidth(l, LABEL_FONT))
  if (after === undefined) return { lines, wide: Math.max(...widths), half: HALF[lines.length - 1] }
  // The word is bold, so a little wider.
  const own = (word: string) => textWidth(word, LABEL_FONT) * 1.05
  const wide = widths[lines.length - 1] + AFTER_GAP + own(after[0])
  if (wide <= room) return { lines, after: { text: after[0], beside: true }, wide: Math.max(...widths, wide), half: HALF[lines.length - 1] }
  const text = after.find((word) => own(word) <= room) ?? after[after.length - 1]
  return { lines, after: { text, beside: false }, wide: Math.max(...widths, own(text)), half: HALF[lines.length] }
}

/**
 * Puts the labels of one side of the ring outside it. From the middle of the side outwards, each
 * goes beside its bot, or as much further out as the labels and bots before it need: so no label
 * ever lies on another, or on a bot. The label of a bot straight over or under You is in the middle
 * over or under that bot, if it has room there.
 */
function placeLabels(spots: readonly Spot[], r: number, width: number, cx: number): Map<string, Label> {
  const out = new Map<string, Label>()
  const placed = new Map<Spot, Box>()
  for (const right of [true, false]) {
    const side = spots.filter((s) => s.x >= -0.01 === right)
    const boxes = new Map(side.map((s) => [s, roomOf(s, r)]))
    /** Where the first label under the middle begins: the first one over it ends there. */
    let middle = Infinity
    for (const down of [true, false]) {
      const way = down ? 1 : -1
      const row = side.filter((s) => s.y >= 0 === down).sort((a, b) => way * (a.y - b.y))
      /** How far out the labels before this one reach. */
      let edge = down ? -Infinity : -middle
      row.forEach((s, i) => {
        const inner = [...row.slice(0, i + 1), ...side.filter((o) => o.y >= 0 !== down)].flatMap((o) => boxes.get(o) ?? [])
        const outer = row.slice(i + 1).flatMap((o) => boxes.get(o) ?? [])
        const gap = r + 12
        let x = s.x + (right ? 1 : -1) * Math.max(2, Math.abs(s.nx) * gap)
        const natural = s.y + s.ny * gap
        const fit = () => {
          const room = (right ? width - cx - x : cx + x) - 4
          const { lines, after, wide, half } = linesOf(s, room)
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
          return { lines, after, wide, half, y: way * y, box: boxAt(way * y) }
        }
        let label = fit()
        // A bot further out has marks that reach under the start of this label: start beside them.
        for (const b of outer)
          if (overlap(label.box, b)) {
            x = right ? Math.max(x, b.right + 2) : Math.min(x, b.left - 2)
            label = fit()
          }
        edge = way * label.y + label.half
        placed.set(s, label.box)
        if (down && i === 0) middle = label.box.top
        const to = (o: Spot) => Math.hypot(o.x - x, o.y - label.y)
        const moved = Math.abs(label.y - natural) > FAR && spots.some((o) => o !== s && to(o) < to(s) + NEAR)
        const from = { x: s.x + s.nx * (r + 6), y: s.y + s.ny * (r + 6) }
        out.set(s.node.id, {
          side: right ? 'right' : 'left',
          lines: label.lines,
          after: label.after,
          label: { x, y: label.y, width: label.wide, height: 2 * label.half, leader: moved ? `M${n1(from.x)},${n1(from.y)} L${n1(x - (right ? 3 : -3))},${n1(label.y)}` : null }
        })
      })
    }
  }
  for (const s of spots.filter((s) => Math.abs(s.nx) < 0.02)) {
    const { lines, after, wide, half } = linesOf(s, width - 8)
    const own = roomOf(s, r)
    const y = s.ny < 0 ? Math.min(...own.map((b) => b.top)) - 3 - half : Math.max(...own.map((b) => b.bottom)) + 3 + half
    const box: Box = { left: s.x - wide / 2 - 2, top: y - half, right: s.x + wide / 2 + 2, bottom: y + half }
    if (spots.some((o) => o !== s && [placed.get(o), ...roomOf(o, r)].some((b) => b && overlap(b, box)))) continue
    placed.set(s, box)
    out.set(s.node.id, { side: 'center', lines, after, label: { x: s.x, y, width: wide, height: 2 * half, leader: null } })
  }
  return out
}

/** `times`: how long each bot worked in the period; none while nothing is counted yet. */
export function layoutCircle(g: Graph, width: number, ring: Ring, times?: ReadonlyMap<string | null, BotTime> | null): Layout {
  const w = Math.max(280, Math.round(width))
  const bots = inRing(g.nodes.filter((n) => n.kind === 'bot'), ring)
  const timeOf = (id: string) => times?.get(id)?.all ?? 0
  const busiest = bots.map((n) => n.id).filter((id) => timeOf(id) > 0).sort((a, b) => timeOf(b) - timeOf(a))
  const longest = busiest.length > 0 ? timeOf(busiest[0]) : 0
  const said = new Set(busiest.slice(0, SAID).filter((id) => timeOf(id) >= SAID_FROM * longest))
  /** Until somebody worked for a full ring, an empty one says nothing of a bot: nobody steps back. */
  const tells = longest >= FULL_FROM
  const classOf = ({ id, needsYou }: GraphNode) =>
    !tells ? '' : [said.has(id) || needsYou > 0 ? '' : 'less', partOf(timeOf(id), longest) > 0 ? '' : 'none'].filter(Boolean).join(' ')
  const noteOf = (id: string) => {
    const time = times?.get(id)
    return time ? `worked ${hours(time.all)}: ${partsOf(time)}` : times ? 'no work counted' : ''
  }
  // What the user can act on goes first: a bot that needs them has its number, stuck or not.
  const stuck = new Set(bots.filter((n) => n.stuck > 0 && n.needsYou === 0).map((n) => n.id))
  const mailing = new Set(ring.talk)
  const talking = bots.filter((n) => mailing.has(n.id)).length
  const { rx, ry, r } = shapeFor(bots.map((n) => n.label), w)
  const youR = Math.min(YOU_R, Math.max(17, Math.round(rx * 0.2 + 8)))
  const at = pointsOf({ rx, ry })
  const cx = w / 2
  // The middle of the bots with mail is at the top, so the quiet ones are at the bottom. Without any
  // mail it is the middle of them all, so that two bots stand side by side, as they do with mail.
  const first = (Math.max(1, talking || bots.length) - 1) / 2
  const spots = bots.map((node, i): Spot => {
    const part = (i - first) / bots.length
    return { node, part, middle: badgeIn(r), after: said.has(node.id) ? shortHours(timeOf(node.id)) : undefined, ...at(part) }
  })
  leanRows(spots, r, youR)
  const labels = placeLabels(spots, r, w, cx)

  // As high as what is in it: one bot, or three, do not fill the ring.
  const reach = spots.map((s) => s.y)
  const tops = [Math.min(-youR, ...reach) - 24, ...[...labels.values()].map((l) => l.label.y - l.label.height / 2)]
  const bottoms = [Math.max(youR, ...reach) + 28, ...[...labels.values()].map((l) => l.label.y + l.label.height / 2)]
  const cy = Math.ceil(10 - Math.min(...tops))
  const nodes = new Map<string, Placed>()
  const shift = (d: string | null) => d && d.replace(/([-\d.]+),([-\d.]+)/g, (_, x: string, y: string) => `${n1(Number(x) + cx)},${n1(Number(y) + cy)}`)
  for (const s of spots) {
    const l = labels.get(s.node.id)
    if (!l) continue
    nodes.set(s.node.id, {
      id: s.node.id,
      x: cx + s.x,
      y: cy + s.y,
      r,
      middle: s.middle,
      lean: s.lean,
      dots: s.dots,
      as: classOf(s.node),
      note: noteOf(s.node.id),
      side: l.side,
      lines: l.lines,
      after: l.after,
      label: { ...l.label, x: cx + l.label.x, y: cy + l.label.y, leader: shift(l.label.leader) }
    })
  }
  if (g.nodes.some((n) => n.id === YOU)) nodes.set(YOU, { id: YOU, x: cx, y: cy, r: youR, side: 'center', lines: ['You'] })

  const spotOf = new Map(spots.map((s) => [s.node.id, s]))
  const curves = new Map(
    g.edges.flatMap((e): [string, Curve][] => {
      const [a, b] = [spotOf.get(e.from), spotOf.get(e.to)]
      return e.kind === 'mail' && a && b ? [[e.id, roundYou(a, b, { rx, ry, r, free: youR + FREE }, at)]] : []
    })
  )
  const alongLine = (e: GraphEdge) => {
    const curve = curves.get(e.id)
    return curve ? (t: number) => onCurve(curve, t) : null
  }
  const numbers = placeNumbers(g.edges, alongLine, spots.flatMap((s) => markBoxes(s.node, { ...s, r })))
  /** How far from a bot's middle a line ends that comes from the direction `uy`: beside its marks. */
  const gapOf = (p: Placed, uy: number) => {
    const node = spotOf.get(p.id)?.node
    return p.r + 3 + (node && node.live.length > 0 && uy > 0.5 ? 7 : 0)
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
  const dot = (p: Placed) => timeDot(p, partOf(timeOf(p.id), longest), stuck.has(p.id))
  return { width: w, height: Math.ceil(cy + Math.max(...bottoms) + 10), cx, cy, nodes, thickness: THICKNESS, dot, line }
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
