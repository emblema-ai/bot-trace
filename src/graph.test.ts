// The bot graph: what it shows for the filters, how it is laid out for ~20 bots in a narrow
// panel, and the SVG it writes.
import { assert, test } from 'orca/testing'
import { FIXTURE_NOW, fixtureList } from '../test/fixture-model'
import {
  NODE_R,
  ROW_H,
  YOU,
  buildGraph,
  edgeGeometry,
  edgeId,
  findEdge,
  graphMarks,
  fitLabel,
  graphSvg,
  isQuiet,
  layoutGraph,
  levelOf,
  liveCount,
  liveWords,
  nodeMarks,
  nodeTitle,
  pairId,
  ringOrder,
  standsOut,
  strokeFor,
  type Graph,
  type Level
} from './graph'
import type { BotLink, NeedsYouItem, StuckItem } from './model'
import type { Filters, Snapshot } from './snapshot'

const ALL7: Filters = { mac: 'all', bot: 'all', window: '7d' }
const snap = (): Snapshot => fixtureList().snapshot!

test('the graph has every bot and You; lines count handoffs and questions; items point at You', () => {
  const g = buildGraph(snap(), ALL7, FIXTURE_NOW)
  assert.equal(g.nodes[0].id, YOU)
  assert.equal(g.nodes.length, 12)
  const release = g.nodes.find((n) => n.id === 'Release Desk')!
  assert.equal(release.mac, 'Build Box')
  assert.equal(release.needsYou, 2)
  const handoff = g.edges.find((e) => e.id === edgeId('Design Desk', 'Infra Keeper'))!
  assert.equal(handoff.kind, 'mail')
  assert.deepEqual(handoff.ways, [{ from: 'Design Desk', to: 'Infra Keeper', handoffs: 1, questions: 0, open: 0 }])
  assert.equal(handoff.count, 1)
  const toYou = g.edges.filter((e) => e.kind === 'needs-you')
  assert.deepEqual(
    toYou.map((e) => [e.from, e.count]).sort(),
    [['Docs Bot', 3], ['Infra Keeper', 1], ['Release Desk', 2], ['Roadmap Bot', 1], ['Support Desk', 1], ['Test Bench', 2]]
  )
  assert.ok(toYou.every((e) => e.to === YOU))
  assert.equal(g.nodes[0].needsYou, 10)
})

test('the filters pick the server, the bot and the period', () => {
  const s = snap()
  const here = buildGraph(s, { ...ALL7, mac: 'Laptop' }, FIXTURE_NOW)
  const ids = here.nodes.map((n) => n.id)
  // This Orca's three bots, and Infra Keeper on Build Box because Design Desk handed it work.
  assert.deepEqual(ids, [YOU, 'Design Desk', 'Inbox Sorter', 'Infra Keeper', 'Triage Bot'])
  assert.equal(here.nodes.find((n) => n.id === 'Infra Keeper')!.outside, true)
  assert.equal(here.nodes.find((n) => n.id === 'Design Desk')!.outside, false)
  assert.equal(here.items.length, 0)
  const infra = buildGraph(s, { ...ALL7, bot: 'Infra Keeper' }, FIXTURE_NOW)
  assert.deepEqual(infra.nodes.map((n) => n.id), [YOU, 'Data Loader', 'Design Desk', 'Infra Keeper'])
  assert.deepEqual(infra.edges.map((e) => e.id).sort(), [edgeId('Data Loader', 'Infra Keeper'), edgeId('Design Desk', 'Infra Keeper'), edgeId('Infra Keeper', YOU)].sort())
  // A period that ends before the handoffs leaves the bots but drops the lines.
  const last = Math.max(...s.links.map((l) => l.at))
  const later = buildGraph(s, { ...ALL7, window: '24h' }, last + 25 * 3_600_000)
  assert.equal(later.edges.filter((e) => e.kind === 'mail').length, 0)
  assert.equal(later.nodes.length, 12)
})

// 20 bots on two Orcas, mailing in a few clusters, as a busy setup has.
function bigSnapshot(): { snap: Snapshot; now: number } {
  const now = Date.parse('2026-12-14T16:00:00Z')
  const names = [
    'Release Desk', 'Test Bench', 'Desk Keeper', 'App Builder', 'Desktop Builder', 'Press Room', 'Idea Box',
    'Lab Bench', 'Voice Builder', 'Upload Builder', 'Billing Desk', 'News Reader', 'Nudge Bot',
    'Cleanup Crew', 'Usage Analyst', 'Survey Builder', 'Bridge Bot',
    'Performance Coach', 'Design Desk', 'Inbox Sorter'
  ]
  const botHomes = names.map((name, i) => ({ name, mac: i >= 16 ? 'Laptop' : 'Build Box', id: null }))
  const links: BotLink[] = []
  const pairs: [string, string, number][] = [
    ['App Builder', 'Bridge Bot', 9], ['Bridge Bot', 'App Builder', 8], ['Desk Keeper', 'Release Desk', 5],
    ['Release Desk', 'Desk Keeper', 4], ['Release Desk', 'Test Bench', 3], ['App Builder', 'Idea Box', 2], ['Voice Builder', 'Release Desk', 1]
  ]
  let k = 0
  for (const [from, to, n] of pairs)
    for (let i = 0; i < n; i++) links.push({ key: `k${k++}`, at: now - (i + 1) * 3_600_000, type: i % 3 === 0 ? 'question' : 'handoff', from, to, mac: 'Build Box', subject: `${from} to ${to} #${i}`, traceId: `tr_${from}`, open: false })
  const item = (bot: string, number: number): NeedsYouItem => ({ key: `Build Box:${number}`, mac: 'Build Box', bot, number, title: `Item ${number}`, ask: null, question: null, chat: null, here: false, botId: null, since: now - 3_600_000, snoozedUntil: null, traceIds: [] })
  const stuck: StuckItem = { kind: 'usage-limit', label: 'Usage limit', reason: 'Hit its usage limit and stopped working.', task: null, traceId: null, lane: 'worker:ctx_1', laneLabel: 'Worker 1', bot: 'Test Bench', workspace: null, mac: 'Build Box', since: now - 7_200_000, until: null, subject: 'Worker hit its usage limit', live: true }
  const snapshot: Snapshot = {
    generatedAt: now,
    traces: [],
    stuck: [stuck],
    items: [item('Release Desk', 41), item('Release Desk', 44), item('Test Bench', 55)],
    botHomes,
    liveWorkers: [1, 2, 3, 4, 5, 6, 7].map((i) => ({ bot: 'App Builder', mac: 'Build Box', label: `Worker ${i}`, state: 'ready', doing: null, work: null })),
    liveUnknown: [],
    ownChats: [],
    otherChats: [],
    workLists: [],
    workingBots: [],
    links,
    counts: { '24h': { all: {} }, '7d': { all: {} } },
    macs: ['Laptop', 'Build Box'],
    bots: names,
    hosts: []
  }
  return { snap: snapshot, now }
}

test('about 20 bots fit a narrow panel: rows apart, labels inside, nothing on top of anything', () => {
  const { snap: s, now } = bigSnapshot()
  const g = buildGraph(s, { mac: 'all', bot: 'all', window: '24h' }, now)
  assert.equal(g.nodes.length, 21)
  for (const width of [320, 380, 520, 900]) {
    const layout = layoutGraph(g, width, s.macs)
    assert.equal(layout.nodes.size, 21)
    const placed = [...layout.nodes.values()]
    const you = layout.nodes.get(YOU)!
    assert.deepEqual([you.x, you.y], [layout.cx, layout.cy])
    for (const p of placed) {
      assert.ok(p.y - p.r >= 0 && p.y + p.r <= layout.height, `${p.id} fits top to bottom at ${width}`)
      // The label, at 6.6 px a character, stays inside the panel.
      const text = Math.max(...p.lines.map((l) => l.length)) * 6.6
      if (p.side === 'right') assert.ok(p.x + p.r + 6 + text <= layout.width + 2, `${p.id}'s label fits at ${width}`)
      if (p.side === 'left') assert.ok(p.x - p.r - 6 - text >= -2, `${p.id}'s label fits at ${width}`)
      assert.ok(p.lines.length <= 2)
    }
    for (const a of placed)
      for (const b of placed) {
        if (a.id >= b.id) continue
        assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r + 6, `${a.id} and ${b.id} overlap at ${width}`)
        // Two bots on one side are a full row apart, so their labels never touch.
        if (a.side === b.side && a.side !== 'center') assert.ok(Math.abs(a.y - b.y) >= ROW_H - 0.01, `${a.id} and ${b.id} share a row at ${width}`)
      }
  }
})

test('bots that mail each other sit close: the busiest pair face each other in the top row', () => {
  const { snap: s, now } = bigSnapshot()
  const g = buildGraph(s, { mac: 'all', bot: 'all', window: '24h' }, now)
  const order = ringOrder(g, s.macs)
  assert.deepEqual(order.slice(0, 2).sort(), ['App Builder', 'Bridge Bot'])
  const layout = layoutGraph(g, 380, s.macs)
  const a = layout.nodes.get('App Builder')!
  const b = layout.nodes.get('Bridge Bot')!
  assert.equal(a.y, b.y)
  assert.notEqual(a.side, b.side)
  // The seven bots with mail come first; then those without, this Orca's before Build Box's.
  const busy = new Set(g.nodes.filter((n) => n.traffic > 0).map((n) => n.id))
  assert.equal(busy.size, 7)
  assert.ok(order.slice(0, 7).every((id) => busy.has(id)))
  assert.deepEqual(order.slice(7, 10), ['Design Desk', 'Inbox Sorter', 'Performance Coach'])
})

test('the SVG draws badges, red rings, live dots and lines that grow with the count', () => {
  const { snap: s, now } = bigSnapshot()
  const g: Graph = buildGraph(s, { mac: 'all', bot: 'all', window: '24h' }, now)
  const layout = layoutGraph(g, 380, s.macs)
  const svg = graphSvg(g, layout, { macs: s.macs, period: 'the last 24 hours' })
  assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'))
  assert.equal(svg.match(/data-node="/g)?.length, 21)
  assert.equal(svg.match(/data-edge="/g)?.length, g.edges.length)
  // One red ring: Test Bench has a stuck worker.
  assert.equal(svg.match(/class="stuck-ring"/g)?.length, 1)
  assert.match(svg, /data-node="Test Bench"[^>]*aria-label="Test Bench: Build Box · 1 item in Needs you · 1 stuck worker/)
  // Badges: Release Desk 2, Test Bench 1, You 3.
  assert.deepEqual([...svg.matchAll(/class="badge-count"[^>]*>(\d+)</g)].map((m) => m[1]).sort(), ['1', '2', '3'])
  // App Builder has 7 live workers: five dots and "+2".
  assert.equal(svg.match(/class="live-dot"/g)?.length, 5)
  assert.match(svg, /class="live-more"[^>]*>\+2</)
  // The busiest line is the thickest.
  const width = (a: string, b: string) => Number(new RegExp(`data-edge="${pairId(a, b)}"[^]*?stroke-width="([\\d.]+)"`).exec(svg)?.[1])
  assert.ok(width('App Builder', 'Bridge Bot') > width('Desk Keeper', 'Release Desk'))
  assert.ok(width('Desk Keeper', 'Release Desk') > width('Voice Builder', 'Release Desk'))
  assert.ok(strokeFor(1) < strokeFor(2) && strokeFor(2) < strokeFor(8) && strokeFor(1000) === 5)
  assert.match(svg, /<title>Release Desk to You: 2 items in Needs you<\/title>/)
})

test('a bot that needs you with nothing running is idle: an amber ring, unless its ring is red', () => {
  const { snap: s, now } = bigSnapshot()
  const all = { mac: 'all', bot: 'all', window: '24h' } as const
  const idle = (snap: Snapshot) => buildGraph(snap, all, now).nodes.filter((n) => n.idle).map((n) => n.id)
  const draw = (snap: Snapshot) => {
    const g = buildGraph(snap, all, now)
    return graphSvg(g, layoutGraph(g, 380, snap.macs), { macs: snap.macs })
  }
  assert.deepEqual(idle(s), ['Release Desk', 'Test Bench'])
  const svg = draw(s)
  // Test Bench has a stuck worker, so its one ring stays red.
  assert.equal(svg.match(/class="idle-ring"/g)?.length, 1)
  assert.equal(svg.match(/class="stuck-ring"/g)?.length, 1)
  assert.match(svg, /data-node="Release Desk"[^>]*aria-label="Release Desk: [^"]*idle until you answer/)
  // A live worker, or a chat at work without one, means it is not idle.
  const worker = { bot: 'Release Desk', mac: 'Build Box', label: 'Worker 9', state: 'ready', doing: null, work: null }
  assert.deepEqual(idle({ ...s, liveWorkers: [...s.liveWorkers, worker] }), ['Test Bench'])
  assert.deepEqual(idle({ ...s, workingBots: ['Release Desk'] }), ['Test Bench'])
  assert.ok(!draw({ ...s, workingBots: ['Release Desk'] }).includes('idle-ring'))
  assert.deepEqual(idle({ ...s, ownChats: [{ bot: 'Release Desk', mac: 'Build Box', title: 'Home', since: now }] }), ['Test Bench'])
  // A server that was not fully read may hide a chat at work: no bot on it is called idle.
  const host = { mac: 'Build Box', local: false, ok: false, messages: 0, errors: ['worktree ps failed'], fetchedAt: now, readAt: { mail: now, items: now, workers: now, chats: now } }
  assert.deepEqual(idle({ ...s, hosts: [host] }), [])
  assert.deepEqual(idle({ ...s, hosts: [{ ...host, ok: true, errors: [] }] }), ['Release Desk', 'Test Bench'])
})

test('the marks are counted as they are drawn, and a stuck worker of an unknown bot still counts', () => {
  const { snap: s, now } = bigSnapshot()
  const all = { mac: 'all', bot: 'all', window: '24h' } as const
  const g = buildGraph(s, all, now)
  const marks = graphMarks(g)
  const drawn = (cls: string) => graphSvg(g, layoutGraph(g, 380, s.macs), { macs: s.macs }).split(`class="${cls}"`).length - 1
  // Test Bench would be idle too, but its ring is red.
  assert.deepEqual([marks.idle, marks.stuck], [['Release Desk'], ['Test Bench']])
  assert.equal(marks.idle.length, drawn('idle-ring'))
  assert.equal(marks.stuck.length, drawn('stuck-ring'))
  assert.equal(marks.needsYou, g.nodes[0].needsYou, 'the items, as on You, and not the bots that ask')
  assert.deepEqual(marks.live, [{ name: 'App Builder', workers: 7, chats: 0 }], 'its workers, not its five dots')
  assert.equal([...marks.macs.values()].reduce((a, b) => a + b, 0), g.nodes.length - 1)
  // Two stuck workers of one bot are one bot; one of no known bot has no ring, and counts.
  const [one] = s.stuck
  const more = [one, { ...one, lane: 'worker:b' }, { ...one, lane: 'worker:c', bot: null, laneLabel: 'Worker c' }]
  assert.deepEqual(graphMarks({ ...g, stuck: more }).stuck, ['Test Bench', 'Worker c'])
})

test('a chat of its own at work is a small ring under its bot, beside a dot for each worker', () => {
  const { snap: s, now } = bigSnapshot()
  const chat = (bot: string, title: string | null) => ({ bot, mac: 'Build Box', title, since: now })
  const nodeOf = (snap: Snapshot, id: string) => buildGraph(snap, { mac: 'all', bot: 'all', window: '24h' }, now).nodes.find((n) => n.id === id)!
  const markOf = (snap: Snapshot, id: string, dots?: number) => {
    const html = nodeMarks(nodeOf(snap, id), { x: 0, y: 0, r: 13, ...(dots ? { dots } : {}) } as Parameters<typeof nodeMarks>[1])
    return [...html.matchAll(/class="live-(ring|dot|more)"[^>]*>(?:(\+\d+)<)?/g)].map((m) => m[2] ?? m[1]).join(' ')
  }
  // Voice Builder has no worker; App Builder has seven.
  const one: Snapshot = { ...s, ownChats: [chat('Voice Builder', 'Home'), chat('App Builder', 'Home'), chat('App Builder', null)] }
  assert.equal(markOf(one, 'Voice Builder'), 'ring')
  assert.equal(markOf(s, 'Voice Builder'), '')
  assert.equal(markOf(one, 'App Builder'), 'ring ring dot dot dot +4')
  // Many chats leave room for a dot, so a bot with both kinds always shows both.
  const many: Snapshot = { ...s, ownChats: Array.from({ length: 6 }, () => chat('App Builder', 'Home')) }
  assert.equal(markOf(many, 'App Builder'), 'ring ring ring ring dot +8')
  assert.equal(markOf(many, 'App Builder', 3), 'ring ring dot +10')
  // A bot whose own chat works is not quiet, with no mail and no worker.
  const alone = { ...s, links: [], items: [], stuck: [], liveWorkers: [] }
  assert.ok(isQuiet(nodeOf(alone, 'Voice Builder')))
  assert.ok(!isQuiet(nodeOf({ ...alone, ownChats: [chat('Voice Builder', 'Home')] }, 'Voice Builder')))
  // What a bot says when it is pointed at has both parts, and the count of all is the sum of them.
  assert.match(nodeTitle(nodeOf(one, 'App Builder'), 'the last 24 hours'), / · 7 live workers · 2 chats of its own at work · /)
  assert.match(nodeTitle(nodeOf(one, 'Voice Builder'), 'the last 24 hours'), / · 0 live workers · 1 chat of its own at work · /)
  assert.ok(!nodeTitle(nodeOf(s, 'App Builder'), 'the last 24 hours').includes('of its own'))
  const count = liveCount(graphMarks(buildGraph(one, { mac: 'all', bot: 'all', window: '24h' }, now)).live)
  assert.deepEqual(count, { all: 10, workers: 7, chats: 3 })
  assert.deepEqual([liveWords(count), liveWords({ all: 1, workers: 0, chats: 1 }), liveWords({ all: 0, workers: 0, chats: 0 })], ['10 live: 7 workers, 3 bot chats', '1 live: 0 workers, 1 bot chat', '0 live'])
})

test('a line runs from rim to rim, with an arrowhead at each end that got mail', () => {
  const a = { id: 'a', x: 0, y: 0, r: 13, side: 'left' as const, lines: ['a'] }
  const b = { id: 'b', x: 200, y: 0, r: 13, side: 'right' as const, lines: ['b'] }
  const nums = (d: string) => d.match(/-?[\d.]+/g)!.map(Number)
  const from = (p: { x: number; y: number }, x: number, y: number) => Math.hypot(x - p.x, y - p.y)
  const near = (value: number, want: number) => assert.ok(Math.abs(value - want) < 0.2, `${value} is not ${want}`)
  const one = edgeGeometry(a, b, ['b'], 10)
  const [sx, sy, , , ex, ey] = nums(one.d)
  // It leaves a's rim and ends inside the arrowhead, whose point is at b's rim.
  near(from(a, sx, sy), 15)
  near(from(b, ex, ey), 22)
  assert.equal(one.tips.length, 1)
  near(from(b, ...(nums(one.tips[0]).slice(0, 2) as [number, number])), 15)
  const both = edgeGeometry(a, b, ['b', 'a'], 10)
  assert.deepEqual(both.tips.map((d) => Math.round(from(a, ...(nums(d).slice(0, 2) as [number, number])))), [15, 185])
  assert.deepEqual([both.mx, both.my], [one.mx, one.my], 'the number stays where it is')
})

test('a selected bot stands out with its lines and their bots, a selected line with its two', () => {
  const { snap: s, now } = bigSnapshot()
  const g = buildGraph(s, { mac: 'all', bot: 'all', window: '24h' }, now)
  const layout = layoutGraph(g, 380, s.macs)
  const node = graphSvg(g, layout, { selection: { kind: 'node', id: 'Release Desk' }, macs: s.macs })
  const near = (svg: string, attr: string) => [...svg.matchAll(new RegExp(`class="[^"]* near[^"]*" ${attr}="([^"]+)"`, 'g'))].map((m) => m[1]).sort()
  assert.match(node, /class="bt-graph focus"/)
  assert.match(node, /class="node mac-1 near selected" data-node="Release Desk"/)
  assert.deepEqual(near(node, 'data-node'), [YOU, 'Desk Keeper', 'Release Desk', 'Test Bench', 'Voice Builder'])
  assert.deepEqual(near(node, 'data-edge'), [edgeId('Desk Keeper', 'Release Desk'), edgeId('Release Desk', YOU), edgeId('Release Desk', 'Test Bench'), edgeId('Release Desk', 'Voice Builder')])
  // Named by either way, as the Metrics tab and 0.10.0 name it, it is the same one line.
  for (const id of [edgeId('Release Desk', 'Desk Keeper'), edgeId('Desk Keeper', 'Release Desk')]) {
    const edge = graphSvg(g, layout, { selection: { kind: 'edge', id }, macs: s.macs })
    assert.deepEqual(near(edge, 'data-edge'), [edgeId('Desk Keeper', 'Release Desk')])
    assert.deepEqual(near(edge, 'data-node'), ['Desk Keeper', 'Release Desk'])
  }
  // What the graph does not have, and no selection, leave it as it is.
  for (const selection of [null, { kind: 'node', id: 'Nobody' }, { kind: 'edge', id: 'Nobody→You' }] as const) {
    assert.equal(standsOut(g, selection), null)
    assert.ok(!/ focus"| near/.test(graphSvg(g, layout, { selection, macs: s.macs })))
  }
})

const H = 3_600_000
const DAY24: Filters = { mac: 'all', bot: 'all', window: '24h' }
/** Two bots and the mail between them: [who wrote, hours ago, 'question', 'open' or a handoff]. */
function mailed(...mail: ['a' | 'b', number, ('question' | 'open')?][]): { snap: Snapshot; now: number } {
  const { snap: s, now } = bigSnapshot()
  const [a, b] = ['Desk Keeper', 'Release Desk']
  const links = mail.map(([who, hours, what], i): BotLink => ({ key: `m${i}`, at: now - hours * H, type: what ? 'question' : 'handoff', from: who === 'a' ? a : b, to: who === 'a' ? b : a, mac: 'Build Box', subject: `mail ${i}`, traceId: 't', open: what === 'open' }))
  return { snap: { ...s, links: links.sort((x, y) => x.at - y.at) }, now }
}
const line = (m: { snap: Snapshot; now: number }, f = DAY24, later = 0) => findEdge(buildGraph(m.snap, f, m.now + later).edges, pairId('Desk Keeper', 'Release Desk'))!
const drawn = (m: { snap: Snapshot; now: number }, f = DAY24) => {
  const g = buildGraph(m.snap, f, m.now)
  const svg = graphSvg(g, layoutGraph(g, 380, m.snap.macs), { macs: m.snap.macs, period: 'the last 24 hours' })
  return /<g class="edge [^"]*" data-edge="Desk Keeper→Release Desk".*?<\/g>/.exec(svg)![0]
}

test('a line is bright up to an hour after its last message, medium up to six, then faint', () => {
  const at = (age: number, open = false): Level => levelOf(1_000_000_000 - age, open, 1_000_000_000)
  assert.deepEqual([0, H, H + 1, 6 * H, 6 * H + 1, 24 * H].map((age) => at(age)), ['bright', 'bright', 'medium', 'medium', 'faint', 'faint'])
  // Of all its mail, either way, the last one counts; the period changes nothing.
  for (const window of ['24h', '7d'] as const) {
    const f = { ...DAY24, window }
    assert.equal(line(mailed(['a', 20], ['b', 0.5]), f).level, 'bright')
    assert.equal(line(mailed(['a', 5], ['b', 20]), f).level, 'medium')
    assert.equal(line(mailed(['a', 7], ['b', 20]), f).level, 'faint')
  }
  assert.equal(line(mailed(['a', 100]), { ...DAY24, window: '7d' }).level, 'faint')
  // The clock alone moves it on: the same mail, drawn later.
  const m = mailed(['a', 0.5])
  assert.deepEqual([0, 0.5, 0.6, 5.5, 5.6].map((h) => line(m, DAY24, h * H).level), ['bright', 'bright', 'medium', 'medium', 'faint'])
  assert.match(drawn(m), /^<g class="edge bright" /)
  assert.match(drawn({ ...m, now: m.now + 2 * H }), /^<g class="edge medium" /)
})

test('a question without an answer stays bright, however old it is', () => {
  assert.equal(line(mailed(['a', 23, 'question'])).level, 'faint')
  assert.equal(line(mailed(['a', 23, 'open'])).level, 'bright')
  assert.equal(line(mailed(['b', 160, 'open'], ['a', 30]), { ...DAY24, window: '7d' }).level, 'bright')
  // Not outside the period: that picks the mail the graph is about.
  assert.equal(line(mailed(['b', 30, 'open'], ['a', 20])).level, 'faint')
  assert.match(drawn(mailed(['a', 9, 'open'], ['a', 8, 'question'], ['a', 7])), /<title>Desk Keeper to Release Desk: 1 handoff, 2 questions, 1 without an answer\. In the last 24 hours, the last one 7h ago<\/title>/)
  assert.match(drawn(mailed(['a', 9, 'open'])), /: 1 question, no answer yet\. In /)
})

test('two bots share one line: an arrowhead at each end that got mail, one number for both ways', () => {
  const one = mailed(['a', 3], ['a', 2, 'question'])
  assert.deepEqual(line(one).ways, [{ from: 'Desk Keeper', to: 'Release Desk', handoffs: 1, questions: 1, open: 0 }])
  const oneWay = drawn(one)
  assert.equal(oneWay.match(/class="edge-tip"/g)?.length, 1)
  assert.match(oneWay, /aria-label="Desk Keeper to Release Desk: 1 handoff, 1 question\. In the last 24 hours, the last one 2h ago"/)
  const two = mailed(['a', 3], ['a', 2, 'question'], ['b', 1.5])
  const both = drawn(two)
  assert.equal(both.match(/class="edge-tip"/g)?.length, 2)
  assert.match(both, /class="edge-count"[^>]*>3</)
  assert.equal(line(two).count, 3)
  assert.match(both, /aria-label="Desk Keeper to Release Desk: 1 handoff, 1 question\. Release Desk to Desk Keeper: 1 handoff\. In the last 24 hours, the last one 1h 30m ago"/)
  // Only the other way: the same line and id, its arrowhead at the other end.
  const back = drawn(mailed(['b', 3], ['b', 2]))
  assert.equal(back.match(/class="edge-tip"/g)?.length, 1)
  assert.notEqual(/class="edge-tip" d="([^"]+)"/.exec(back)?.[1], /class="edge-tip" d="([^"]+)"/.exec(oneWay)?.[1])
  // A single message has no number.
  assert.ok(!drawn(mailed(['a', 2])).includes('edge-count'))
  // On the whole graph: a line for each pair, a head for each way of one, and one for each dashed line.
  const { snap: s, now } = bigSnapshot()
  const g = buildGraph(s, DAY24, now)
  const svg = graphSvg(g, layoutGraph(g, 380, s.macs), { macs: s.macs })
  const mail = g.edges.filter((e) => e.kind === 'mail')
  assert.equal(mail.length, new Set(s.links.map((l) => pairId(l.from, l.to))).size)
  assert.equal(mail.reduce((n, e) => n + e.count, 0), g.links.length)
  assert.equal(svg.match(/class="edge-tip"/g)?.length, new Set(s.links.map((l) => edgeId(l.from, l.to))).size + g.edges.length - mail.length)
})

test('brighter lines are drawn over fainter ones, whatever their count', () => {
  const { snap: s, now } = bigSnapshot()
  // The busiest pair wrote last 8 hours ago; one message is new.
  const links = s.links.map((l) => ({ ...l, at: l.from === 'Voice Builder' ? now : l.from === 'Release Desk' ? now - 3 * H : now - 8 * H }))
  const g = buildGraph({ ...s, links }, DAY24, now)
  const levels = [...graphSvg(g, layoutGraph(g, 380, s.macs), {}).matchAll(/<g class="edge ([\w-]+)"/g)].map((m) => m[1])
  assert.deepEqual([...new Set(levels)], ['faint', 'medium', 'needs-you', 'bright'])
  assert.deepEqual(levels, [...levels].sort((a, b) => ['faint', 'medium', 'needs-you', 'bright'].indexOf(a) - ['faint', 'medium', 'needs-you', 'bright'].indexOf(b)))
})

test('names are escaped and long ones break onto two lines', () => {
  const { snap: s, now } = bigSnapshot()
  const evil = '<img src=x onerror="alert(1)"> & co'
  s.botHomes.push({ name: evil, mac: 'Build Box', id: null })
  s.links.push({ key: 'x', at: now - 1000, type: 'handoff', from: evil, to: 'Release Desk', mac: 'Build Box', subject: 's', traceId: 't', open: false })
  const g = buildGraph(s, { mac: 'all', bot: 'all', window: '24h' }, now)
  const svg = graphSvg(g, layoutGraph(g, 380, s.macs), { macs: s.macs })
  assert.ok(!svg.includes('<img'), 'no markup from a name gets through')
  assert.ok(svg.includes('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;'))
  assert.deepEqual(fitLabel('Night Shift Release Captain', 18), ['Night Shift', 'Release Captain'])
  assert.deepEqual(fitLabel('Docs Bot', 18), ['Docs Bot'])
  assert.deepEqual(fitLabel('Supercalifragilisticexpialidocious', 10), ['Supercali…'])
  assert.equal(fitLabel('Survey builder and more words here', 12).length, 2)
  assert.ok(NODE_R > 0)
})
