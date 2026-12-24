// The "demo" scenario the listing images in media/ were shot from: made-up bots only, a few
// items in Needs you, one stuck worker and several lines, and every view it shows draws.
import { assert, test } from 'orca/testing'
import { DEMO_NOW, demoDetail, demoList, demoViews } from '../test/demo'
import { LOCAL_BOTS, LOCAL_NAME, SERVER, SERVER_BOTS } from '../test/fixtures/sample'
import { YOU, buildGraph } from './graph'
import { LAYOUTS, isLayout } from './layouts'
import { renderApp } from './view'

const snap = () => demoList().snapshot!

test('demo: nine made-up bots on two made-up Orcas, five items, one stuck worker, many lines', () => {
  const s = snap()
  const invented = new Set([...SERVER_BOTS, ...LOCAL_BOTS])
  const graph = buildGraph(s, { mac: 'all', bot: 'all', window: '7d' }, DEMO_NOW)
  const bots = graph.nodes.filter((n) => n.id !== YOU)
  assert.equal(bots.length, 9)
  for (const n of bots) assert.ok(invented.has(n.label), n.label)
  assert.deepEqual([...s.macs].sort(), [SERVER.name, LOCAL_NAME].sort())
  assert.equal(s.items.length, 5)
  assert.equal(new Set(s.items.map((i) => i.bot)).size, 5)
  assert.equal(s.stuck.length, 1)
  assert.equal(s.stuck[0].kind, 'usage-limit')
  assert.deepEqual(bots.filter((n) => n.idle).map((n) => n.id), ['Release Desk', 'Support Desk', 'Test Bench'])
  assert.ok(graph.edges.length >= 10, `${graph.edges.length} lines`)
  assert.ok(graph.edges.some((e) => e.from === 'Design Desk' && e.to === 'Infra Keeper'), 'a line between the two Orcas')
})

test('demo: the graph, a selected bot, Who has the ball and the release trace all draw', () => {
  const shows: Record<string, string> = { graph: 'class="bt-graph"', selected: 'class="idle-note"', ball: 'Who has the ball (', trace: 'class="swimlane"' }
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
  const trace = demoViews().trace
  const detail = demoDetail(trace.trace!)
  assert.ok(detail && detail.lanes.length >= 3, 'the release trace has a lane per bot and worker')
})
