import { assert, test } from 'orca/testing'
import { CROWD_NOW as NOW, crowd, type CrowdOptions } from '../test/crowd'
import { layoutCircle } from './circle'
import { YOU, buildGraph, graphSvg, markBoxes, type Box, type Graph, type GraphEdge, type Layout } from './graph'
import { newRing, type Ring } from './ring'

const WIDTHS = [280, 330, 456, 560, 580, 640, 1000, 1400]
const CROWDS: CrowdOptions[] = [
  ...[1, 2, 3, 5, 8, 13, 20, 24, 25, 32, 40].map((bots) => ({ bots, items: Math.round(bots * 0.75), pairs: bots * 2 })),
  // Every bot with every mark, so with the least room.
  ...[1, 2, 12, 24, 32, 40].map((bots) => ({ bots, items: 30, pairs: bots * 3, full: true }))
]

const hit = (a: Box, b: Box) => a.left < b.right - 0.01 && b.left < a.right - 0.01 && a.top < b.bottom - 0.01 && b.top < a.bottom - 0.01

/** The points of a path as the layout writes it: a straight line or one quadratic curve. */
function pointsOf(d: string): { x: number; y: number }[] {
  const n = (d.match(/-?[\d.]+/g) ?? []).map(Number)
  const [ax, ay, qx, qy, bx, by] = n.length === 4 ? [n[0], n[1], (n[0] + n[2]) / 2, (n[1] + n[3]) / 2, n[2], n[3]] : n
  return Array.from({ length: 41 }, (_, i) => i / 40).map((t) => ({ x: (1 - t) ** 2 * ax + 2 * t * (1 - t) * qx + t * t * bx, y: (1 - t) ** 2 * ay + 2 * t * (1 - t) * qy + t * t * by }))
}

const lineOf = (l: Layout, e: GraphEdge) => l.line(e, l.nodes.get(e.from)!, l.nodes.get(e.to)!, e.kind === 'mail' ? e.ways.map((w) => w.to) : [e.to], 9)

/** Every crowd at every width. */
function each(check: (g: Graph, layout: Layout, where: string, ring: Ring) => void): void {
  for (const options of CROWDS) {
    const snap = crowd(options)
    const g = buildGraph(snap, { mac: 'all', bot: 'all', window: '7d' }, NOW)
    const ring = newRing(snap, NOW)
    for (const width of WIDTHS) check(g, layoutCircle(g, width, ring), `${options.bots} bots${options.full ? ', all marks,' : ''} at ${width}`, ring)
  }
}

test('no label lies on another label, on a bot or on You, and all is inside the picture', () => {
  each((g, layout, where) => {
    const marks = g.nodes.map((n) => ({ id: n.id, boxes: n.kind === 'you' ? [] : markBoxes(n, layout.nodes.get(n.id)!) }))
    const you = layout.nodes.get(YOU)!
    marks.push({ id: 'You', boxes: [{ left: you.x - you.r, right: you.x + you.r, top: you.y - you.r, bottom: you.y + you.r }] })
    const labels = [...layout.nodes.values()].flatMap((p) => {
      if (!p.label) return []
      const { x, y, width, height } = p.label
      const left = p.side === 'left' ? x - width : x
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

test('the dots, rings, badges and live dots of two bots never lie on each other', () => {
  each((g, layout, where) => {
    const bots = [...graphSvg(g, layout).matchAll(/data-node="([^"]*)"[^]*?<\/g>/g)].map(([html, id]) => ({
      id,
      round: [...html.matchAll(/<circle class="([\w-]+)" cx="([-\d.]+)" cy="([-\d.]+)" r="([\d.]+)"/g)].filter((m) => m[1] !== 'node-hit').map((m) => ({ x: Number(m[2]), y: Number(m[3]), r: Number(m[4]) + (m[1].endsWith('ring') ? 1.5 : 0) })),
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
