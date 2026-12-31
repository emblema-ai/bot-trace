// What holds for every layout of the Graph tab, however it looks.
import { assert, test } from 'orca/testing'
import { CROWD_NOW as NOW, crowd, liveRow } from '../test/crowd'
import { colorsOf } from './device-colors'
import { buildGraph, graphMarks, liveCount, type Graph } from './graph'
import { LAYOUTS, drawLayout, isLayout, type LayoutInput, type LayoutName } from './layouts'
import { newRing } from './ring'
import type { Snapshot } from './snapshot'

const NAMES = Object.keys(LAYOUTS) as LayoutName[]
const ALL7 = { mac: 'all', bot: 'all', window: '7d' } as const
const graphOf = (snap: Snapshot): Graph => buildGraph(snap, ALL7, NOW)
const draw = (name: LayoutName, snap: Snapshot, width = 456, extra: Partial<LayoutInput> = {}) =>
  drawLayout(name, graphOf(snap), { width, colors: colorsOf(snap), period: 'the last 7 days', length: 7 * 24 * 60 * 60_000, timeZone: 'UTC', ring: () => newRing(snap, NOW), ...extra })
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

test('in every layout a bot keeps its server colour, its live marks and its badge; how it stands is an outer ring, or in the Circle in its middle', () => {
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
        assert.ok(cls.split(' ').includes(`mac-${colorsOf(snap).get(n.mac!)}`), where)
        // A ring for each chat of its own at work and a dot for each live worker, up to five, or three
        // where there is no room, and the rest as a number. A bot with both kinds shows both.
        const [rings, dots] = [count(html, 'class="live-ring"'), count(html, 'class="live-dot"')]
        const more = Number(/class="live-more"[^>]*>\+(\d+)</.exec(html)?.[1] ?? 0)
        assert.equal(rings + dots + more, n.live.length, where)
        assert.ok(rings + dots <= 5 && rings + dots >= Math.min(3, n.live.length), where)
        for (const [kind, drawn] of [['chat', rings], ['worker', dots]] as const) assert.equal(drawn > 0, n.live.some((l) => l.kind === kind), `${kind}: ${where}`)
        assert.equal(/class="badge-count[^>]*>(\d+)</.exec(html)?.[1] ?? '0', String(n.needsYou), where)
        const outer = name !== 'circle'
        assert.equal(html.includes('class="stuck-ring"'), outer && n.stuck > 0, where)
        assert.equal(html.includes('class="idle-ring"'), outer && n.idle && n.stuck === 0, where)
        assert.equal(html.includes('class="time-dot stuck"'), !outer && n.stuck > 0 && n.needsYou === 0, where)
        assert.equal(html.includes('class="badge middle"'), !outer && n.idle, where)
        assert.equal(html.includes('class="badge middle soft"'), !outer && n.needsYou > 0 && !n.idle, where)
      }
      assert.ok(marks.needsYou > 0 && marks.stuck.length > 0)
      assert.ok(marks.live.some((b) => b.chats > 0) && marks.live.some((b) => b.workers > 0))
    }
  }
})

test('the live number is the marks that are drawn, in every layout, for every mix of workers and chats', () => {
  const base: Snapshot = { ...crowd({ bots: 7, items: 0, pairs: 0 }), stuck: [], liveWorkers: [], ownChats: [] }
  const [a, b] = base.botHomes
  const chat = (home: typeof a) => ({ bot: home.name, mac: home.mac, title: 'Home', since: NOW })
  const job = (home: typeof a) => liveRow(home.name, home.mac)
  const cases: [string, Partial<Snapshot>, [number, number, number]][] = [
    ['nothing', {}, [0, 0, 0]],
    ['one chat and no worker', { ownChats: [chat(a)] }, [1, 0, 0]],
    ['a chat and two workers of one bot', { ownChats: [chat(a)], liveWorkers: [job(a), job(a)] }, [1, 2, 0]],
    ['a chat of one bot and a worker of another', { ownChats: [chat(a)], liveWorkers: [job(b)] }, [1, 1, 0]],
    ['workers only', { liveWorkers: [job(a), job(b)] }, [0, 2, 0]],
    ['more than fit', { ownChats: [chat(a), chat(a)], liveWorkers: Array.from({ length: 9 }, () => job(a)) }, [2, 3, 6]]
  ]
  for (const [what, part, [rings, dots, rest]] of cases) {
    const snap = { ...base, ...part }
    const number = liveCount(graphMarks(graphOf(snap)).live).all
    assert.equal(number, rings + dots + rest, what)
    for (const name of NAMES) {
      const svg = draw(name, snap)
      const where = `${what} in ${name}`
      const drawn = [count(svg, 'class="live-ring"'), count(svg, 'class="live-dot"')]
      const more = [...svg.matchAll(/class="live-more"[^>]*>\+(\d+)</g)].reduce((n, m) => n + Number(m[1]), 0)
      assert.equal(drawn[0] + drawn[1] + more, number, where)
      if (rest === 0) assert.deepEqual(drawn, [rings, dots], where)
      // A bot whose own chat works is never drawn as a quiet one.
      if (rings > 0) assert.ok(!/\b(quiet|dim)\b/.test(groups(svg).get(a.name)!.cls), where)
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
  // 0.16.0 removed "graph", and 0.21.0 "time", as the Circle has the working time.
  for (const other of ['', 'graph', 'time', 'Circle', 'spiral', 'toString', '__proto__', null, 1, ['circle']]) assert.equal(isLayout(other), false, String(other))
  assert.deepEqual(NAMES, ['circle', 'lines', 'closer', 'timeline', 'threads', 'hubs'])
})
