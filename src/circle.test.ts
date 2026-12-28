import { assert, test } from 'orca/testing'
import { CROWD_NOW as NOW, crowd, type CrowdOptions } from '../test/crowd'
import { layoutCircle } from './circle'
import { YOU, buildGraph, graphSvg, markBoxes, type Box, type Graph, type GraphEdge, type GraphNode, type Layout, type Placed } from './graph'
import { newRing, type Ring } from './ring'
import { layoutTime, type BotTime } from './time'

const WIDTHS = [280, 300, 330, 420, 456, 560, 580, 640, 1000, 1400]
const CROWDS: CrowdOptions[] = [
  ...[1, 2, 3, 4, 6, 10].map((bots) => ({ bots, items: Math.round(bots / 2), pairs: 0 })),
  ...[1, 2, 3, 5, 6, 8, 13, 20, 24, 25, 32, 40].map((bots) => ({ bots, items: Math.round(bots * 0.75), pairs: bots * 2 })),
  // Every bot with every mark, so with the least room.
  ...[1, 2, 3, 6, 12, 24, 32, 40].map((bots) => ({ bots, items: 30, pairs: bots * 3, full: true }))
]

const hit = (a: Box, b: Box) => a.left < b.right - 0.01 && b.left < a.right - 0.01 && a.top < b.bottom - 0.01 && b.top < a.bottom - 0.01

/** The points of a path as the layout writes it: a straight line or one quadratic curve. */
function pointsOf(d: string): { x: number; y: number }[] {
  const n = (d.match(/-?[\d.]+/g) ?? []).map(Number)
  const [ax, ay, qx, qy, bx, by] = n.length === 4 ? [n[0], n[1], (n[0] + n[2]) / 2, (n[1] + n[3]) / 2, n[2], n[3]] : n
  return Array.from({ length: 41 }, (_, i) => i / 40).map((t) => ({ x: (1 - t) ** 2 * ax + 2 * t * (1 - t) * qx + t * t * bx, y: (1 - t) ** 2 * ay + 2 * t * (1 - t) * qy + t * t * by }))
}

const lineOf = (l: Layout, e: GraphEdge) => l.line(e, l.nodes.get(e.from)!, l.nodes.get(e.to)!, e.kind === 'mail' ? e.ways.map((w) => w.to) : [e.to], 9)

/** How long the bots worked, in minutes by their place in the ring: what the Working time layout has to draw. */
const WORKED: Record<string, (index: number, bots: number) => number> = {
  'a normal day': (i) => [310, 95, 0, 1210, 18, 640, 0, 430][i % 8],
  'one worked far more': (i, bots) => (i === Math.floor(bots / 2) ? 6000 : (i % 4) * 9),
  // The longest words that a time can be.
  'all the same': () => 599,
  'two beside each other': (i) => (i < 2 ? 900 : 0)
}

type Drawn = { g: Graph; layout: Layout; where: string; ring: Ring }
let drawn: Drawn[] | null = null
/** Every crowd at every width: as the Circle, and with the bots as big as their working time makes them. */
function each(check: (g: Graph, layout: Layout, where: string, ring: Ring) => void): void {
  drawn ??= CROWDS.flatMap((options) => {
    const snap = crowd(options)
    const g = buildGraph(snap, { mac: 'all', bot: 'all', window: '7d' }, NOW)
    const ring = newRing(snap, NOW)
    const order = [...ring.talk, ...ring.quiet]
    const times = (minutes: (typeof WORKED)[string]) =>
      new Map(order.map((name, i): [string, BotTime] => [name, { own: 0, workers: 0, servers: [], all: minutes(i, order.length) * 60_000 }]).filter(([, t]) => t.all > 0))
    return WIDTHS.flatMap((width) => {
      const where = `${options.bots} bots${options.full ? ', all marks,' : ''} at ${width}`
      return [{ g, layout: layoutCircle(g, width, ring), where, ring }, ...Object.entries(WORKED).map(([what, minutes]) => ({ g, layout: layoutTime(g, width, ring, times(minutes)), where: `${what}: ${where}`, ring }))]
    })
  })
  for (const { g, layout, where, ring } of drawn) check(g, layout, where, ring)
}

/** The room of a bot's marks; its live marks take no more than they are high. */
function roomOf(n: GraphNode, p: Placed): Box[] {
  const boxes = markBoxes(n, p)
  if (n.live.length > 0) boxes[boxes.length - 1].top = p.y + p.r + 3
  return boxes
}

test('no label lies on another label, on a bot or on You, and all is inside the picture', () => {
  each((g, layout, where) => {
    const marks = g.nodes.map((n) => ({ id: n.id, boxes: n.kind === 'you' ? [] : roomOf(n, layout.nodes.get(n.id)!) }))
    const you = layout.nodes.get(YOU)!
    marks.push({ id: 'You', boxes: [{ left: you.x - you.r, right: you.x + you.r, top: you.y - you.r, bottom: you.y + you.r }] })
    const labels = [...layout.nodes.values()].flatMap((p) => {
      if (!p.label) return []
      const { x, y, width, height } = p.label
      const left = p.side === 'left' ? x - width : p.side === 'center' ? x - width / 2 : x
      return [{ id: p.id, box: { left, right: left + width, top: y - height / 2, bottom: y + height / 2 } }]
    })
    assert.equal(labels.length, g.nodes.length - 1, `every bot has a label: ${where}`)
    labels.forEach((a, i) => {
      for (const b of labels.slice(i + 1)) assert.ok(!hit(a.box, b.box), `the labels of ${a.id} and ${b.id}: ${where}`)
      for (const m of marks) for (const box of m.boxes) assert.ok(!hit(a.box, box), `the label of ${a.id} and ${m.id}: ${where}`)
    })
    for (const { id, box } of [...labels, ...marks.flatMap((m) => m.boxes.map((box) => ({ id: m.id, box }))) ])
      assert.ok(box.left >= 0 && box.top >= 0 && box.right <= layout.width && box.bottom <= layout.height, `${id} is cut off: ${where}`)
  })
})

/** How far a ring reaches past its radius: half of its line, and some air for the big ones. */
const RIM: Record<string, number> = { 'stuck-ring': 1.5, 'idle-ring': 1.5, 'live-ring': 0.7 }

test('the dots, rings, badges and live marks of two bots never lie on each other', () => {
  each((g, layout, where) => {
    const bots = [...graphSvg(g, layout).matchAll(/data-node="([^"]*)"[^]*?<\/g>/g)].map(([html, id]) => ({
      id,
      round: [...html.matchAll(/<circle class="([\w-]+)" cx="([-\d.]+)" cy="([-\d.]+)" r="([\d.]+)"/g)].filter((m) => m[1] !== 'node-hit').map((m) => ({ x: Number(m[2]), y: Number(m[3]), r: Number(m[4]) + (RIM[m[1]] ?? 0) })),
      more: [...html.matchAll(/<text class="live-more" x="([-\d.]+)" y="([-\d.]+)">([^<]*)/g)].map((m) => ({ left: Number(m[1]), right: Number(m[1]) + 5 * m[3].length, top: Number(m[2]) - 6.5, bottom: Number(m[2]) }))
    }))
    bots.forEach((a, i) => {
      for (const b of bots.slice(i + 1)) {
        for (const p of a.round) for (const q of b.round) assert.ok(Math.hypot(p.x - q.x, p.y - q.y) > p.r + q.r - 1, `${a.id} and ${b.id}: ${where}`)
        for (const [x, y] of [[a, b], [b, a]])
          for (const t of x.more) for (const c of y.round) assert.ok(Math.hypot(Math.max(t.left - c.x, c.x - t.right, 0), Math.max(t.top - c.y, c.y - t.bottom, 0)) > c.r - 3, `the number of ${x.id} and ${y.id}: ${where}`)
      }
    })
  })
})

test('lines between bots go round You; only the dashed ones of bots that wait reach it', () => {
  each((g, layout, where) => {
    const you = layout.nodes.get(YOU)!
    assert.deepEqual([you.x, you.y], [layout.cx, layout.cy])
    const nearest = (e: GraphEdge) => Math.min(...pointsOf(lineOf(layout, e).d).map((p) => Math.hypot(p.x - you.x, p.y - you.y)))
    for (const e of g.edges) {
      if (e.kind === 'mail') assert.ok(nearest(e) > you.r + 7, `${e.id} comes to ${nearest(e)} of You: ${where}`)
      else assert.ok(nearest(e) < you.r + 14, `${e.id} stops ${nearest(e)} from You: ${where}`)
    }
  })
})

test('no two bots at all have a line that comes near You', () => {
  for (const bots of [2, 3, 7, 12, 24, 40])
    for (const width of [280, 456, 1400]) {
      const snap = crowd({ bots, pairs: 0 })
      const names = snap.botHomes.map((b) => b.name)
      snap.links = names.flatMap((from, i) => names.slice(i + 1).map((to) => ({ key: `${from} ${to}`, at: NOW - 1000, type: 'handoff', from, to, mac: 'Build Box', subject: '', traceId: 'tr_1', open: false })))
      const g = buildGraph(snap, { mac: 'all', bot: 'all', window: '7d' }, NOW)
      const layout = layoutCircle(g, width, { talk: names, quiet: [], at: NOW })
      const you = layout.nodes.get(YOU)!
      for (const e of g.edges)
        if (e.kind === 'mail') assert.ok(pointsOf(lineOf(layout, e).d).every((p) => Math.hypot(p.x - you.x, p.y - you.y) > you.r + 7), `${e.id}: ${bots} bots at ${width}`)
    }
})

test('the bots stand in one ring, in the order of the ring, as far apart as each other', () => {
  const snap = crowd({ bots: 24, items: 10, pairs: 40 })
  const g = buildGraph(snap, { mac: 'all', bot: 'all', window: '7d' }, NOW)
  const ring = newRing(snap, NOW)
  const layout = layoutCircle(g, 1000, ring)
  const order = [...ring.talk, ...ring.quiet]
  const at = (id: string) => layout.nodes.get(id)!
  const radius = order.map((id) => Math.hypot(at(id).x - layout.cx, at(id).y - layout.cy))
  assert.ok(Math.max(...radius) - Math.min(...radius) < 0.5, 'a circle where there is room')
  const steps = order.map((id, i) => Math.hypot(at(id).x - at(order[(i + 1) % order.length]).x, at(id).y - at(order[(i + 1) % order.length]).y))
  assert.ok(Math.max(...steps) - Math.min(...steps) < 1)
  // The mail is at the top, the quiet bots are at the bottom.
  assert.ok(ring.quiet.length > 0 && ring.quiet.every((id) => at(id).y > layout.cy))
})

test('32 bots stand in a true circle from 560 px on; the ring is higher than wide only below that', () => {
  const snap = crowd({ bots: 32, items: 20, pairs: 60 })
  const g = buildGraph(snap, { mac: 'all', bot: 'all', window: '7d' }, NOW)
  const ring = newRing(snap, NOW)
  const shape = (width: number) => {
    const layout = layoutCircle(g, width, ring)
    const far = [...layout.nodes.values()].filter((p) => p.id !== YOU).map((p) => Math.hypot(p.x - layout.cx, p.y - layout.cy))
    return { radius: Math.max(...far), round: Math.max(...far) - Math.min(...far) < 0.5, r: layout.nodes.get('Docs Bot')!.r }
  }
  for (const width of [560, 580, 600, 700, 1000, 1400]) assert.ok(shape(width).round, `round at ${width}`)
  assert.ok(!shape(456).round)
  // The bots get smaller and closer before that, but not small.
  assert.ok(shape(580).r >= 10 && shape(580).r < shape(1000).r)
  assert.ok(shape(580).radius < shape(1000).radius)
})

test('a few bots: names in the middle over and under You, two bots side by side, and as round as the panel allows', () => {
  /** Rounded, and never -0. */
  const whole = (n: number) => Math.round(n) + 0
  const place = (options: CrowdOptions, width: number) => {
    const snap = crowd(options)
    const layout = layoutCircle(buildGraph(snap, { mac: 'all', bot: 'all', window: '7d' }, NOW), width, newRing(snap, NOW))
    const bots = [...layout.nodes.values()].filter((p) => p.id !== YOU).map((p) => ({ x: whole(p.x - layout.cx), y: whole(p.y - layout.cy), side: p.side, name: whole(p.label!.x - layout.cx), leader: p.label!.leader }))
    return { ...layout, bots, far: bots.map((b) => Math.hypot(b.x, b.y)) }
  }
  for (const width of [280, 330, 420, 580]) {
    for (const pairs of [0, 4]) {
      const one = place({ bots: 1, items: 1, pairs }, width)
      assert.deepEqual(one.bots.map(({ x, side, name }) => [x, side, name]), [[0, 'center', 0]])
      const [a, b] = place({ bots: 2, items: 1, pairs }, width).bots
      assert.ok(a.y === 0 && b.y === 0 && a.x === -b.x, `two bots at ${width}`)
      assert.ok(b.x >= 60, `two bots clear of You at ${width}`)
      // No small line where nothing but the bot itself is in the way of its name.
      for (const bots of [1, 2, 3, 6]) assert.ok(place({ bots, items: 3, pairs }, width).bots.every((p) => p.leader === null), `${bots} bots at ${width}`)
    }
    // Two that write to each other are at the top, the quiet third is straight under You.
    const three = place({ bots: 3, items: 2, pairs: 4 }, width)
    assert.deepEqual(three.bots.filter((p) => p.side === 'center').map((p) => [p.x, p.name, p.y > 0]), [[0, 0, true]])
  }
  for (const width of [420, 580]) for (const bots of [3, 6, 10]) assert.ok(place({ bots, items: 3 }, width).far.every((far) => Math.abs(far - 104) < 1), `${bots} bots at ${width} stand in a circle`)
  // The picture is only as high as what is in it.
  const heights = [0, 2, 3, 6].map((bots) => place({ bots }, 580).height)
  assert.ok(heights[0] < 130 && heights[1] < 130 && heights[2] < heights[3], String(heights))
})

test('the middle over the ring is for a name only where the names beside it leave it room', () => {
  const names = (bots: number, width: number) => {
    const snap = crowd({ bots, pairs: 0 })
    return [...layoutCircle(buildGraph(snap, { mac: 'all', bot: 'all', window: '7d' }, NOW), width, newRing(snap, NOW)).nodes.values()].filter((p) => p.side === 'center' && p.id !== YOU).length
  }
  assert.deepEqual([names(1, 456), names(3, 456), names(5, 456)], [1, 1, 1])
  assert.equal(names(39, 456), 0)
})

test('a filter leaves the others where the ring has them, and a bot the ring does not know still shows', () => {
  const snap = crowd({ bots: 12, items: 6, pairs: 20 })
  const g = buildGraph(snap, { mac: 'all', bot: 'all', window: '7d' }, NOW)
  const layout = layoutCircle(g, 456, { talk: ['Gone Bot', 'Docs Bot', 'Release Desk'], quiet: [], at: NOW })
  assert.equal(layout.nodes.size, 13)
  assert.ok(!layout.nodes.has('Gone Bot'))
  const some = buildGraph(snap, { mac: 'Laptop', bot: 'all', window: '7d' }, NOW)
  const ring = newRing(snap, NOW)
  const order = (l: Layout) => [...l.nodes.keys()].filter((id) => id !== YOU)
  const kept = new Set(some.nodes.map((n) => n.id))
  assert.ok(kept.size < g.nodes.length)
  assert.deepEqual(order(layoutCircle(some, 456, ring)), order(layoutCircle(g, 456, ring)).filter((id) => kept.has(id)))
})

test('with no bots there is only You, and nothing in the drawing is not a number', () => {
  const none = buildGraph(crowd({ bots: 0 }), { mac: 'all', bot: 'all', window: '7d' }, NOW)
  const layout = layoutCircle(none, 280, { talk: [], quiet: [], at: NOW })
  assert.deepEqual([...layout.nodes.keys()], [YOU])
  each((g, l, where) => assert.ok(!/NaN|Infinity|undefined/.test(graphSvg(g, l)), where))
})
