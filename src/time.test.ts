// The Working time layout: the size of a bot is its working time, nothing covers anything, and what is quiet is
// quiet. That no two bots, names or marks lie on each other at any width circle.test.ts checks for both.
import { assert, test } from 'orca/testing'
import { CROWD_NOW as NOW, crowd, workTimes } from '../test/crowd'
import { layoutCircle } from './circle'
import { YOU, badgeAt, buildGraph, type Graph } from './graph'
import { HOUR, WINDOWS, type Window } from './model'
import { newRing } from './ring'
import { normalizeSnapshot, type Snapshot } from './snapshot'
import { LEAST_R, countedSince, hours, layoutTime, notRead, timeByBot, timeNote } from './time'
import { DEFAULT_UI, PANEL_CSS, renderApp, type UiState } from './view'
import type { WorkTimes } from './worktime'

const MINUTE = 60_000
const graphOf = (snap: Snapshot): Graph => buildGraph(snap, { mac: 'all', bot: 'all', window: '24h' }, NOW)
const layoutOf = (snap: Snapshot, width: number, period: Window = '24h') => layoutTime(graphOf(snap), width, newRing(snap, NOW), snap.workTimes && timeByBot(snap.workTimes, period))
const view = (snap: Snapshot, ui: Partial<UiState> = {}, width = 580) =>
  renderApp({ answer: { snapshot: snap, refreshing: false, error: null }, busy: false, requestError: null, detail: undefined, ui: { ...DEFAULT_UI, layout: 'time', ...ui }, now: NOW, width, timeZone: 'UTC' })
const said = (html: string) => [...html.matchAll(/class="after"[^>]*>([^<]*)</g)].map((m) => m[1])
const label = (html: string, bot: string) => new RegExp(`data-node="${bot}"[^>]*aria-label="([^"]*)"`).exec(html)![1]

test('the time is in hours and minutes, never in days', () => {
  const cases: [number, string][] = [[0, '0m'], [20_000, 'under a minute'], [35 * MINUTE, '35m'], [59.6 * MINUTE, '1h'], [5 * HOUR + 20 * MINUTE, '5h 20m'], [26 * HOUR + 5 * MINUTE, '26h 5m'], [48 * HOUR, '48h']]
  for (const [ms, words] of cases) assert.equal(hours(ms), words)
})

test('the bots stand where the Circle has them, and the area of each is its time', () => {
  for (const width of [300, 580, 1000]) {
    const snap = crowd({ bots: 12, items: 4, pairs: 12, worked: (i) => [600, 300, 150, 0, 37.5, 1][i % 6] })
    const circle = layoutCircle(graphOf(snap), width, newRing(snap, NOW))
    const layout = layoutOf(snap, width)
    const times = timeByBot(snap.workTimes, '24h')
    const spots = [...layout.nodes.values()].filter((p) => p.id !== YOU)
    for (const p of [...layout.nodes.values()]) {
      const there = circle.nodes.get(p.id)!
      assert.ok(Math.abs(p.x - there.x) < 0.01 && Math.abs(p.y - layout.cy - (there.y - circle.cy)) < 0.01, `${p.id} at ${width}`)
    }
    const most = Math.max(...spots.map((p) => p.r))
    for (const p of spots) {
      const part = (times.get(p.id)?.all ?? 0) / (600 * MINUTE)
      assert.ok(Math.abs(p.r - Math.max(LEAST_R, most * Math.sqrt(part))) < 0.11, `${p.id} at ${width}: ${p.r} of ${most}`)
    }
    // You are as big as ever, and the smallest bot is still there.
    assert.equal(layout.nodes.get(YOU)!.r, circle.nodes.get(YOU)!.r)
    assert.ok(Math.min(...spots.map((p) => p.r)) === LEAST_R && most > 11, `${most} at ${width}`)
  }
})

test('one bot that worked far more than all others is big, but within its place, and the others are small', () => {
  const snap = crowd({ bots: 24, items: 6, pairs: 30, worked: (i) => (i === 3 ? 60 * 168 : 20) })
  for (const width of [300, 580, 1000]) {
    const layout = layoutOf(snap, width)
    const spots = [...layout.nodes.values()].filter((p) => p.id !== YOU)
    const big = spots.reduce((a, b) => (b.r > a.r ? b : a))
    assert.equal(big.id, graphOf(snap).nodes.find((n) => n.id === snap.botHomes[3].name)!.id)
    assert.ok(big.r <= 30 && big.r >= 16, `${big.r} at ${width}`)
    for (const p of spots) if (p !== big) assert.equal(p.r, LEAST_R)
    assert.ok(Math.hypot(big.x - layout.cx, big.y - layout.cy) - big.r > layout.nodes.get(YOU)!.r + 5)
    // Its time says it, and no other bot comes near it.
    assert.deepEqual(spots.filter((p) => p.after).map((p) => [p.id, p.after!.text]), [[big.id, '168h']])
  }
})

test('a badge never hides the bot it is on, however small that is', () => {
  // How far the badge reaches from its edge over the dot, of the whole width of the dot.
  for (const r of [LEAST_R, 6, 9, 13, 30]) assert.ok((r + 8 - Math.hypot(badgeAt(r), badgeAt(r))) / (2 * r) < 0.45, `${r}`)
})

test('soon after the start the bots are still small: a few minutes are no big circle', () => {
  const at = (minutes: number) => Math.max(...[...layoutOf(crowd({ bots: 6, pairs: 4, worked: (i) => (i < 2 ? minutes : 0) }), 580).nodes.values()].filter((p) => p.id !== YOU).map((p) => p.r))
  assert.ok(at(3) < 8 && at(15) < 16 && at(60) > 24, [at(3), at(15), at(60)].join(' '))
  assert.equal(at(60), at(600), 'from an hour on only the others count')
})

test('the busiest six say their time beside the name, as long as it is worth it', () => {
  const day = view(crowd({ bots: 24, items: 3, pairs: 20, worked: (i) => 700 - i * 25 }))
  assert.deepEqual(said(day).sort(), ['12h', '11h', '11h', '10h', '10h', '9h 35m'].sort(), 'from 10 hours on in whole hours')
  // Less than a tenth of the longest is not said.
  assert.deepEqual(said(view(crowd({ bots: 5, worked: (i) => [600, 61, 59, 5, 0][i] }))).sort(), ['10h', '1h 1m'])
  assert.deepEqual(said(view(crowd({ bots: 5, worked: () => 0 }))), [])
  // The other layouts say none.
  for (const layout of ['circle', 'lines', 'timeline'] as const) assert.deepEqual(said(view(crowd({ bots: 5, worked: () => 60 }), { layout })), [])
})

test('pointing at a bot, and its details, say how much was its own chats and how much its workers, and on which server', () => {
  const snap: Snapshot = { ...crowd({ bots: 6, items: 2, pairs: 4 }), workTimes: workTimes([['Release Desk', 'Build Box', 70, 170], ['Release Desk', 'Laptop', 0, 80], ['Docs Bot', 'Build Box', 12, 0], ['Test Bench', 'Build Box', 0, 33], [null, 'Laptop', 0, 65]]) }
  const page = view(snap, { explain: true })
  assert.ok(label(page, 'Release Desk').endsWith(' · worked 5h 20m: 1h 10m in its own chats, 4h 10m by its workers'), label(page, 'Release Desk'))
  assert.ok(label(page, 'Docs Bot').endsWith(' · worked 12m: 12m in its own chats'))
  assert.ok(label(page, 'Infra Keeper').endsWith(' · no work counted'))
  const details = (bot: string, ui: Partial<UiState> = {}) => /<p class="worked">(.*?)<\/p>/.exec(view(snap, { selection: { kind: 'node', id: bot }, ...ui }))?.[1]
  assert.equal(details('Release Desk'), '<b>Worked 5h 20m</b> in the last 24 hours: 1h 10m in its own chats, 4h 10m by its workers. On Build Box 4h, Laptop 1h 20m.')
  assert.equal(details('Test Bench', { window: '7d' }), '<b>Worked 2h 45m</b> in the last 7 days: 2h 45m by its workers. All on Build Box.')
  assert.equal(details('Infra Keeper'), '<b>No work counted</b> in the last 24 hours.')
  // The details are the same in every layout.
  assert.equal(details('Release Desk', { layout: 'circle' }), details('Release Desk'))
  // Nobody's time is not hidden.
  assert.match(page, /1h 5m more of workers whose bot is not known\./)
})

test('a short line says since when it is counted, until the period is covered', () => {
  const base = crowd({ bots: 6, worked: () => 30 })
  const since = (ago: number, notRead: WorkTimes['notRead'] = []): Snapshot => ({ ...base, workTimes: { ...base.workTimes!, since: NOW - ago, notRead } })
  const note = (snap: Snapshot, window: Window = '24h') => /<p class="graph-note">([^<]*)<\/p>/.exec(view(snap, { window }))?.[1]
  assert.equal(note(since(2 * HOUR)), 'Counted since 14:00 UTC')
  assert.equal(note(since(23 * HOUR)), 'Counted since 12-13 17:00 UTC')
  assert.equal(note(since(WINDOWS['24h'])), undefined)
  assert.equal(note(since(30 * HOUR), '7d'), 'Counted since 12-13 10:00 UTC')
  assert.equal(note(since(WINDOWS['7d']), '7d'), undefined)
  assert.equal(note({ ...base, workTimes: null }), 'Working time is not counted yet: the first numbers come in a minute or two.')
  // It is in the details too, and in no other layout over the picture.
  assert.match(view(since(2 * HOUR), { selection: { kind: 'node', id: 'Docs Bot' }, layout: 'circle' }), /All on Build Box\. Counted since 14:00 UTC\.</)
  assert.ok(!view(since(2 * HOUR), { layout: 'circle' }).includes('graph-note'))
  // A long time without a reading is said too, and Explain says of which server.
  const gap = since(WINDOWS['7d'], [{ server: 'Laptop', in: { '24h': 8 * HOUR, '7d': 50 * HOUR } }, { server: 'Build Box', in: { '24h': 5 * MINUTE, '7d': 20 * MINUTE } }])
  assert.equal(note(gap), '8h not counted, see Explain')
  assert.match(view(gap, { explain: true }), /did not answer: Laptop 8h\./)
  assert.match(view(gap, { explain: true, window: '7d' }), /did not answer: Laptop 50h, Build Box 20m\./)
  const times = gap.workTimes!
  assert.deepEqual([countedSince(times, '24h', NOW), notRead(times, '24h').length, timeNote(null, '24h', NOW).slice(0, 12)], [null, 1, 'Working time'])
})

test('what needs you is drawn as in the Circle, and nothing in the styles of this layout touches it', () => {
  const snap = crowd({ bots: 24, items: 12, pairs: 30, worked: (i) => i * 20 })
  const marks = (html: string, cls: string) => [...html.matchAll(new RegExp(`<(circle|text) class="${cls}"`, 'g'))].length
  const [time, circle] = [view(snap), view(snap, { layout: 'circle' })]
  for (const cls of ['badge', 'badge-count', 'idle-ring', 'stuck-ring', 'live-dot', 'live-ring']) assert.equal(marks(time, cls), marks(circle, cls), cls)
  const dashed = (html: string) => [...html.matchAll(/<g class="(edge needs-you[^"]*)"[^>]*>[^]*?stroke-width="([\d.]+)"/g)].map((m) => [m[1], m[2]])
  assert.deepEqual(dashed(time), dashed(circle))
  const own = PANEL_CSS.split('\n').filter((l) => l.includes('.bt-graph.time)') || l.includes('.bt-graph.time '))
  assert.ok(own.length > 6)
  for (const rule of own) assert.ok(!/badge|idle|needs-you|\.you\b/.test(rule), rule)
  // A bot with something in Needs you keeps its name as strong as the busy ones.
  for (const [, cls] of time.matchAll(/<g class="(node mac-[^"]*)"/g)) assert.equal(/\b(busy|some|none)\b/.test(cls), true, cls)
  assert.equal([...time.matchAll(/<g class="node mac-[^"]* asks"/g)].length, new Set(snap.items.map((i) => i.bot)).size)
})

test('a snapshot from before 0.18.0 has no working time, and one that is odd is read as far as it goes', () => {
  assert.equal(normalizeSnapshot({ generatedAt: NOW })?.workTimes, null)
  assert.equal(normalizeSnapshot({ generatedAt: NOW, workTimes: { since: 'today' } })?.workTimes, null)
  const times = workTimes([['Docs Bot', 'Laptop', 5, 7]], { notRead: [{ server: 'Laptop', in: { '24h': 1, '7d': 2 } }] })
  assert.deepEqual(normalizeSnapshot(JSON.parse(JSON.stringify({ generatedAt: NOW, workTimes: times })))?.workTimes, times)
  assert.deepEqual(normalizeSnapshot({ generatedAt: NOW, workTimes: { since: NOW, bots: [{ bot: 7, server: 'Laptop', in: { '24h': { own: 'x' } } }, 3] } })?.workTimes?.bots, [{ bot: null, server: 'Laptop', in: { '24h': { own: 0, workers: 0 }, '7d': { own: 0, workers: 0 } } }])
})
