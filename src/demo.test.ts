// The "demo" scenario the listing images in media/ were shot from: made-up bots only, a few
// items in Needs you, one stuck worker and several lines, and every view it shows draws.
import { assert, test } from 'orca/testing'
import { DEMO_NOW, demoDetail, demoList, demoViews } from '../test/demo'
import { LOCAL_BOTS, LOCAL_NAME, SERVER, SERVER_BOTS } from '../test/fixtures/sample'
import { YOU, buildGraph, devicesOf, graphMarks, liveCount } from './graph'
import { LAYOUTS, isLayout } from './layouts'
import { renderApp } from './view'

const snap = () => demoList().snapshot!

test('demo: nine made-up bots on two of three made-up Orcas, five items, one stuck worker, many lines', () => {
  const s = snap()
  const invented = new Set([...SERVER_BOTS, ...LOCAL_BOTS])
  const graph = buildGraph(s, { mac: 'all', bot: 'all', window: '7d' }, DEMO_NOW)
  const bots = graph.nodes.filter((n) => n.id !== YOU)
  assert.equal(bots.length, 9)
  for (const n of bots) assert.ok(invented.has(n.label), n.label)
  assert.deepEqual(s.macs, [LOCAL_NAME, SERVER.name, 'Spare Box'])
  assert.equal(s.items.length, 5)
  assert.equal(new Set(s.items.map((i) => i.bot)).size, 5)
  assert.equal(s.stuck.length, 1)
  assert.equal(s.stuck[0].kind, 'usage-limit')
  assert.deepEqual(bots.filter((n) => n.idle).map((n) => n.id), ['Release Desk', 'Support Desk', 'Test Bench'])
  // Seven live: six workers, two of them on the laptop, and a Home chat. The third Orca is free.
  assert.deepEqual(liveCount(graphMarks(graph).live), { all: 7, workers: 6, chats: 1 })
  assert.deepEqual(devicesOf(s, graph).map((d) => [d.mac, d.bots, d.workers?.all]), [[LOCAL_NAME, 1, 2], [SERVER.name, 8, 4], ['Spare Box', 0, 0]])
  assert.deepEqual(graph.noWorker.map((i) => i.bot), ['Style Guide', 'Release Desk'])
  assert.ok(graph.edges.length >= 10, `${graph.edges.length} lines`)
  assert.ok(graph.edges.some((e) => e.from === 'Design Desk' && e.to === 'Infra Keeper'), 'a line between the two Orcas')
})

test('demo: the graph, a selected bot, the list of what is live, Who has the ball and the release trace all draw', () => {
  const shows: Record<string, string> = { graph: 'class="bt-graph"', selected: 'class="idle-note"', live: '<h2>Live 7</h2>', ball: 'Who has the ball (', trace: 'class="swimlane"', devices: 'Start the next worker on' }
  for (const [name, ui] of Object.entries(demoViews())) {
    const html = renderApp({
      answer: demoList(),
      busy: false,
      requestError: null,
      detail: ui.trace ? demoDetail(ui.trace) : undefined,
      ui,
      now: DEMO_NOW,
      width: 600
    })
    assert.ok(!html.includes('could not draw'), name)
    assert.ok(html.includes(shows[name]), name)
  }
  // layouts.png: the graph in every layout, with each of the nine bots.
  const bots = buildGraph(snap(), { mac: 'all', bot: 'all', window: '7d' }, DEMO_NOW).nodes.filter((n) => n.id !== YOU)
  for (const layout of Object.keys(LAYOUTS).filter(isLayout)) {
    const html = renderApp({ answer: demoList(), busy: false, requestError: null, detail: undefined, ui: { ...demoViews().graph, layout }, now: DEMO_NOW, width: 400 })
    assert.ok(!html.includes('could not draw'), layout)
    for (const b of bots) assert.ok(html.includes(`data-node="${b.id}"`), `${b.id} in ${layout}`)
  }
  // In Working time the busiest say how long, over 7 days here.
  const time = renderApp({ answer: demoList(), busy: false, requestError: null, detail: undefined, ui: { ...demoViews().graph, layout: 'time' }, now: DEMO_NOW, width: 400 })
  assert.deepEqual([...time.matchAll(/class="after"[^>]*>([^<]*)</g)].map((m) => m[1]).sort(), ['21h', '20h', '53h', '5h 36m'].sort())
  assert.ok(!time.includes('class="graph-note"'), 'the whole period is counted')
  // The list goes by how long each is open. The tutorials are a second follow-up, given out 21 minutes ago, on the
  // laptop, while its bot lives on Build Box.
  const list = renderApp({ answer: demoList(), busy: false, requestError: null, detail: undefined, ui: demoViews().live, now: DEMO_NOW, width: 600 })
  assert.deepEqual([...list.matchAll(/class="live-for"[^>]*>([^<]*)<[^]*?data-show-bot="([^"]*)"/g)].map((m) => `${m[1]} ${m[2]}`), ['2d 1h Infra Keeper', '5h 23m Docs Bot', '2h 30m Docs Bot', '1h 15m Roadmap Bot', '43m Infra Keeper', '9m Data Loader', '3m Style Guide'])
  const trace = demoViews().trace
  const detail = demoDetail(trace.trace!)
  assert.ok(detail && detail.lanes.length >= 3, 'the release trace has a lane per bot and worker')
})
