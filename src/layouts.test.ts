// What holds for every layout of the Graph tab, however it looks.
import { assert, test } from 'orca/testing'
import { CROWD_NOW as NOW, crowd } from '../test/crowd'
import { buildGraph, graphMarks, type Graph } from './graph'
import { LAYOUTS, drawLayout, isLayout, type LayoutInput, type LayoutName } from './layouts'
import { newRing } from './ring'
import type { Snapshot } from './snapshot'

const NAMES = Object.keys(LAYOUTS) as LayoutName[]
const ALL7 = { mac: 'all', bot: 'all', window: '7d' } as const
const graphOf = (snap: Snapshot): Graph => buildGraph(snap, ALL7, NOW)
const draw = (name: LayoutName, snap: Snapshot, width = 456, extra: Partial<LayoutInput> = {}) =>
  drawLayout(name, graphOf(snap), { width, macs: snap.macs, period: 'the last 7 days', length: 7 * 24 * 60 * 60_000, timeZone: 'UTC', ring: () => newRing(snap, NOW), ...extra })
const count = (html: string, needle: string) => html.split(needle).length - 1
/** The group of each bot, by its name. */
const groups = (svg: string) => new Map([...svg.matchAll(/<g class="(node[^"]*)" data-node="([^"]*)"[^]*?<\/g>/g)].map((m) => [m[2], { cls: m[1], html: m[0] }]))

test('every layout shows every bot, every line and You once, at any width', () => {
  for (const name of NAMES)
    for (const bots of [0, 1, 2, 7, 40])
      for (const width of [280, 456, 1000]) {
        const snap = crowd({ bots, items: 30, pairs: bots * 2 })
        const g = graphOf(snap)
        const svg = draw(name, snap, width)
        const where = `${name}, ${bots} bots at ${width}`
        for (const n of g.nodes) assert.equal(count(svg, ` data-node="${n.id}"`), 1, `${n.id}: ${where}`)
        for (const e of g.edges) {
          // A pair can show in the rows of both its bots; only the first of the two is a button.
          const drawn = [...svg.matchAll(new RegExp(` data-edge="${e.id}" data-from="${e.from}" data-to="${e.to}" ([^>]*)>`, 'g'))].map((m) => m[1])
          assert.equal(drawn.filter((rest) => rest.includes('role="button"')).length, 1, `${e.id}: ${where}`)
          assert.ok(drawn.length === 1 || (name === 'hubs' && drawn.length === 2 && drawn.some((rest) => rest.includes('aria-hidden="true"'))), `${e.id}: ${where}`)
        }
        assert.match(svg, /^<svg [^>]*class="bt-graph[ "]/)
        assert.ok(Number(/ width="(\d+)"/.exec(svg)?.[1]) <= width, `no wider than the panel: ${where}`)
        assert.ok(!/NaN|Infinity|undefined/.test(svg), where)
      }
})

test('in every layout a bot keeps its server colour, its live dots, its badge and its ring', () => {
  for (const full of [false, true]) {
    const snap = crowd({ bots: 24, items: 12, pairs: 30, full })
    const g = graphOf(snap)
    const marks = graphMarks(g)
    for (const name of NAMES) {
      const drawn = groups(draw(name, snap))
      for (const n of g.nodes) {
        if (n.kind === 'you') continue
        const { cls, html } = drawn.get(n.id)!
        const where = `${n.id} in ${name}`
        assert.ok(cls.split(' ').includes(`mac-${snap.macs.indexOf(n.mac!)}`), where)
        // A dot for each live worker, up to five, or three where there is no room, and the rest as a number.
        const dots = count(html, 'class="live-dot"')
        const more = Number(/class="live-more"[^>]*>\+(\d+)</.exec(html)?.[1] ?? 0)
        assert.equal(dots + more, n.live.length, where)
        assert.ok(dots <= 5 && dots >= Math.min(3, n.live.length), where)
        assert.equal(/class="badge-count"[^>]*>(\d+)</.exec(html)?.[1] ?? '0', String(n.needsYou), where)
        assert.equal(html.includes('class="stuck-ring"'), n.stuck > 0, where)
        assert.equal(html.includes('class="idle-ring"'), n.idle && n.stuck === 0, where)
      }
      assert.ok(marks.needsYou.length > 0 && marks.stuck.length > 0 && marks.live.length > 0)
    }
  }
})

test('what is picked stands out in every layout, and each bot and line says what it is', () => {
  const snap = crowd({ bots: 12, items: 6, pairs: 14 })
  const g = graphOf(snap)
  const line = g.edges.find((e) => e.kind === 'mail')!
  for (const name of NAMES) {
    const bot = draw(name, snap, 456, { selection: { kind: 'node', id: line.from } })
    assert.match(bot, /^<svg [^>]*class="bt-graph[^"]* focus"/, name)
    assert.ok(groups(bot).get(line.from)!.cls.includes('near selected'), name)
    const pair = draw(name, snap, 456, { selection: { kind: 'edge', id: line.id } })
    assert.deepEqual([...groups(pair)].filter(([, n]) => n.cls.includes('near')).map(([id]) => id).sort(), [line.from, line.to].sort(), name)
    for (const html of [...groups(bot).values()].map((n) => n.html)) assert.match(html, /tabindex="0" role="button" aria-label="[^"]+"><title>[^<]+<\/title>/, name)
    assert.equal(count(bot, 'role="button"'), g.nodes.length + g.edges.length, name)
  }
})

test('names are escaped in every layout', () => {
  const evil = '<img src=x onerror="alert(1)">'
  const snap = crowd({ bots: 6, items: 4 })
  const swap = (name: string) => (name === 'Release Desk' ? evil : name)
  const bad: Snapshot = {
    ...snap,
    botHomes: snap.botHomes.map((b) => ({ ...b, name: swap(b.name) })),
    links: snap.links.map((l) => ({ ...l, from: swap(l.from), to: swap(l.to) })),
    items: snap.items.map((i) => ({ ...i, bot: swap(i.bot), title: evil }))
  }
  for (const name of NAMES) {
    const svg = draw(name, bad)
    assert.ok(!svg.includes('<img'), name)
    assert.ok(svg.includes('data-node="&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"'), name)
  }
})

test('only the names of the menu are layouts', () => {
  assert.ok(NAMES.every(isLayout))
  for (const other of ['', 'Graph', 'spiral', 'toString', '__proto__', null, 1, ['graph']]) assert.equal(isLayout(other), false, String(other))
  assert.equal(NAMES[0], 'graph')
})
