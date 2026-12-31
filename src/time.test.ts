// The rings of the Circle, which say how long each bot worked, and the middle of each, which says how the bot stands.
// That no two bots, names or marks lie on each other at any width circle.test.ts checks.
import { assert, test } from 'orca/testing'
import { CROWD_NOW as NOW, crowd, liveRow, workTimes } from '../test/crowd'
import { colorsOf } from './device-colors'
import { layoutCircle } from './circle'
import { YOU, buildGraph, graphMarks, graphSvg, strokeFor, type Graph } from './graph'
import { LAYOUTS, type LayoutName } from './layouts'
import { HOUR, WINDOWS, type Window } from './model'
import { textWidth } from './parts'
import { newRing } from './ring'
import { normalizeSnapshot, type Snapshot } from './snapshot'
import { countedSince, hours, notRead, partOf, timeByBot, timeDot, timeNote } from './time'
import { DEFAULT_UI, PANEL_CSS, renderApp, type UiState } from './view'
import type { WorkTimes } from './worktime'

const MINUTE = 60_000
const graphOf = (snap: Snapshot): Graph => buildGraph(snap, { mac: 'all', bot: 'all', window: '24h' }, NOW)
const layoutOf = (snap: Snapshot, width: number, period: Window = '24h') => layoutCircle(graphOf(snap), width, newRing(snap, NOW), snap.workTimes && timeByBot(snap.workTimes, period))
const view = (snap: Snapshot, ui: Partial<UiState> = {}, width = 580) =>
  renderApp({ answer: { snapshot: snap, refreshing: false, error: null }, busy: false, requestError: null, detail: undefined, ui: { ...DEFAULT_UI, ...ui }, now: NOW, width, timeZone: 'UTC' })
const said = (html: string) => [...html.matchAll(/class="after"[^>]*>([^<]*)</g)].map((m) => m[1])
/** What is drawn for one bot, or for You. */
const groupOf = (html: string, bot: string) => new RegExp(`<g class="([^"]*)" data-node="${bot}"([^]*?)</g>`).exec(html)!
/** The number over the graph beside a word, and the marks before it. */
const chip = (html: string, word: string) => {
  const [, marks, count] = new RegExp(`class="chip m-${word}[^>]*>(.*?)[a-z ]+ <b><u>×</u>(\\d+)</b>`).exec(html)!
  return { marks, count: Number(count) }
}
/** The drawing and what is under it, without the marks of Explain. */
const pictureOf = (html: string) => html.slice(html.indexOf('<svg xmlns'))
const OTHERS = (Object.keys(LAYOUTS) as LayoutName[]).filter((l) => l !== 'circle')
const label = (html: string, bot: string) => new RegExp(`data-node="${bot}"[^>]*aria-label="([^"]*)"`).exec(html)![1]

test('the time is in hours and minutes, never in days', () => {
  const cases: [number, string][] = [[0, '0m'], [20_000, 'under a minute'], [35 * MINUTE, '35m'], [59.6 * MINUTE, '1h'], [5 * HOUR + 20 * MINUTE, '5h 20m'], [26 * HOUR + 5 * MINUTE, '26h 5m'], [48 * HOUR, '48h']]
  for (const [ms, words] of cases) assert.equal(hours(ms), words)
})

/** The rings of a picture by the bot: how much of each is full, measured on what is drawn. */
function ringsOf(svg: string): Map<string, { part: number; dot: number; middle: number; wide: number }> {
  const out = new Map<string, { part: number; dot: number; middle: number; wide: number }>()
  for (const [, id, inner] of svg.matchAll(/<g class="node mac-[^"]*" data-node="([^"]*)"[^>]*>(.*?)<\/g>/g)) {
    const at = (cls: string) => /cx="([-\d.]+)" cy="([-\d.]+)" r="([-\d.]+)"/.exec(inner.slice(inner.indexOf(`class="${cls}`)))!.slice(1).map(Number)
    const [x, y, middle] = at('time-rest')
    const path = /class="time-ring" d="M([-\d.]+),([-\d.]+) A([-\d.]+),\3 0 ([01]) 1 ([-\d.]+),([-\d.]+)"/.exec(inner)?.slice(1).map(Number)
    let part = inner.includes('<circle class="time-ring"') ? 1 : 0
    if (path) {
      const [fromX, fromY, radius, large, toX, toY] = path
      assert.deepEqual([fromX, radius], [x, middle], `${id} starts at the top`)
      assert.ok(Math.abs(fromY - (y - middle)) < 0.011, id)
      part = (Math.atan2(toX - x, y - toY) / (2 * Math.PI) + 1) % 1
      assert.equal(large, part > 0.5 ? 1 : 0, id)
    }
    out.set(id, { part, dot: at('time-dot')[2], middle, wide: Number(/class="time-rest"[^>]* stroke-width="([\d.]+)"/.exec(inner)![1]) })
  }
  return out
}

const drawn = (snap: Snapshot, width = 580, period: Window = '24h') => ringsOf(graphSvg(graphOf(snap), layoutOf(snap, width, period), { colors: colorsOf(snap) }))

test('a bot has the same size and place however much it worked, also while nothing is counted', () => {
  for (const options of [{ bots: 12, items: 4, pairs: 12 }, { bots: 24, items: 6, pairs: 30, full: true }, { bots: 40, items: 12, pairs: 60 }])
    for (const width of [300, 580, 1000]) {
      const snap = crowd({ ...options, worked: (i) => [6000, 300, 150, 0, 37.5, 1][i % 6] })
      const [none, layout] = [layoutOf({ ...snap, workTimes: null }, width), layoutOf(snap, width)]
      assert.deepEqual([...layout.nodes.keys()], [...none.nodes.keys()])
      for (const [id, p] of layout.nodes) {
        const there = none.nodes.get(id)!
        assert.deepEqual([p.r, p.x, p.lean, p.dots], [there.r, there.x, there.lean, there.dots], `${id} at ${width}`)
        assert.ok(Math.abs(p.y - layout.cy - (there.y - none.cy)) < 0.01, `${id} at ${width}`)
      }
    }
})

test('the ring fills clockwise from the top, and a full one is the bot that worked most', () => {
  const snap = crowd({ bots: 12, items: 4, pairs: 12, worked: (i) => [600, 300, 450, 0, 60, 1][i % 6] })
  const names = snap.botHomes.map((h) => h.name)
  for (const width of [300, 580, 1000]) {
    const rings = drawn(snap, width)
    assert.equal(rings.size, 12)
    names.forEach((name, i) => {
      // A minute of ten hours is less than half a percent: as good as nothing.
      const want = [1, 0.5, 0.75, 0, 0.1, 0][i % 6]
      assert.ok(Math.abs(rings.get(name)!.part - want) < 0.002, `${name} at ${width}: ${rings.get(name)!.part}, not ${want}`)
    })
  }
})

test('what counts can be seen, what does not leaves no trace, and soon after the start an hour is a full ring', () => {
  const cases: [time: number, longest: number, part: number][] = [
    [0, 600, 0], [2.9, 600, 0], [3, 600, 0.03], [17, 600, 0.03], [18, 600, 0.03], [30, 600, 0.05], [600, 600, 1],
    [0, 0, 0], [1, 1, 0.03], [15, 15, 0.25], [30, 45, 0.5], [60, 60, 1], [60, 120, 0.5]
  ]
  for (const [time, longest, part] of cases) assert.ok(Math.abs(partOf(time * MINUTE, longest * MINUTE) - part) < 1e-9, `${time} of ${longest}: ${partOf(time * MINUTE, longest * MINUTE)}`)
  // One bot that worked far more than all others leaves them a small part each, and none is lost.
  const hog = drawn(crowd({ bots: 24, items: 6, pairs: 30, worked: (i) => (i === 3 ? 4000 : [90, 20, 15, 0][i % 4]) }))
  assert.equal([...hog.values()].filter((r) => r.part === 1).length, 1)
  for (const { part } of hog.values()) assert.ok(part === 0 || part === 1 || (part > 0.028 && part < 0.032), `${part}`)
  assert.equal([...hog.values()].filter((r) => r.part === 0).length, 6 + 5, 'the 0 of every fourth, and the one with 15 minutes of 67 hours')
  assert.ok([...drawn({ ...crowd({ bots: 5 }), workTimes: null }).values()].every((r) => r.part === 0), 'nothing is counted yet')
})

test('the dot, the gap and the ring keep their proportions, and the ring ends at the edge of the bot', () => {
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.011, `${a}, not ${b}`)
  const [first] = ringsOf(`<g class="node mac-0" data-node="Docs Bot" x>${timeDot({ x: 50, y: 40, r: 10.5 }, 0.3)}</g>`).values()
  near(first.dot, 10.5 - 5.6)
  near(first.middle, 10.5 - 1.6)
  near(first.wide, 3.2)
  for (const [bots, width] of [[5, 580], [24, 300], [40, 300], [40, 580]]) {
    const snap = crowd({ bots, items: 4, pairs: bots, worked: (i) => i * 9 })
    const r = Math.max(...[...layoutOf(snap, width).nodes.values()].filter((p) => p.id !== YOU).map((p) => p.r))
    for (const ring of drawn(snap, width).values()) {
      near(ring.middle + ring.wide / 2, r)
      near(ring.dot / r, 4.9 / 10.5)
      // Still a ring and a dot, not one blot: the gap between them is wide enough to see.
      assert.ok(ring.middle - ring.wide / 2 - ring.dot > 1.8 && ring.dot > 3.5, `${bots} bots at ${width}: r ${r}`)
    }
  }
})

test('a bot is drawn in the one colour of its server, in two tones', () => {
  const html = view(crowd({ bots: 12, items: 3, pairs: 8, worked: (i) => (i % 3) * 200 }))
  const colours = [...new Set(PANEL_CSS.split('\n').filter((l) => /\.time-(ring|rest|dot|back)\b/.test(l)).filter((l) => !l.startsWith('.time-dot.stuck ')).flatMap((l) => l.match(/var\(--[\w-]+\)|#[0-9a-f]{3,6}/g) ?? []))].sort()
  assert.deepEqual(colours, ['#6366f1', 'var(--bt-server)', 'var(--orca-background)', 'var(--orca-ring)'], 'and what is under it, the selection and the focus')
  assert.match(PANEL_CSS, /\.time-rest \{ opacity: \.26; \}/)
  assert.match(PANEL_CSS, /\.none \.time-dot:not\(\.stuck\) \{ opacity: \.4; \}/)
  for (const [, cls, inner] of html.matchAll(/<g class="(node mac-[^"]*)"[^>]*>(.*?)<\/g>/g)) assert.equal(/\bnone\b/.test(cls), !inner.includes('time-ring'), cls)
})

test('a bot has one ring, for its time; how it stands is in the middle, and in words when you point at it', () => {
  // Every mix of what a bot can be, for one that worked and for one that did not.
  const mixes = [0, 1].flatMap((worked) => [0, 3].flatMap((items) => [0, 1].flatMap((stuck) => [0, 1].map((live) => ({ worked, items, stuck, live })))))
  const snap = crowd({ bots: mixes.length, pairs: 20, worked: (i) => mixes[i].worked * (60 + i) })
  const names = snap.botHomes.map((b) => b.name)
  const macOf = (bot: string) => snap.botHomes.find((b) => b.name === bot)!.mac
  const some = crowd({ bots: 8, items: 1, pairs: 0 })
  const stuckOne = some.stuck[0]
  snap.items = names.flatMap((bot, i) => Array.from({ length: mixes[i].items }, (_, k) => ({ ...some.items[0], key: `${bot}:${k}`, mac: macOf(bot), bot, number: 10 * i + k })))
  snap.stuck = names.filter((_, i) => mixes[i].stuck).map((bot) => ({ ...stuckOne, bot, lane: `worker:${bot}`, mac: macOf(bot) }))
  snap.liveWorkers = names.filter((_, i) => mixes[i].live).map((bot, i) => liveRow(bot, macOf(bot), { dispatch: `ctx_${i}` }))
  snap.ownChats = []
  const [circle, lines] = [view(snap), view(snap, { layout: 'lines' })]
  const outer = new Set<string>()
  names.forEach((bot, i) => {
    const { worked, items, stuck, live } = mixes[i]
    const [, , inner] = groupOf(circle, bot)
    const where = `${bot}: ${JSON.stringify(mixes[i])}`
    assert.ok(!/(stuck|idle)-ring/.test(inner), where)
    outer.add(/class="time-back"[^>]* r="([\d.]+)"/.exec(inner)![1])
    assert.equal(inner.includes('class="time-ring"'), worked > 0, where)
    // Full orange stands still until the user answers; soft orange needs the user, but something of it still runs. A
    // stuck worker changes neither.
    assert.equal(/class="badge middle"[^>]*><text class="badge-count middle"/.test(inner), items > 0 && live === 0, where)
    assert.equal(/class="badge middle soft"[^>]*><text class="badge-count middle soft"/.test(inner), items > 0 && live === 1, where)
    // Red only where nothing waits on the user: the number is what they can act on.
    assert.equal(/class="time-dot stuck"[^>]*><path class="time-bar"/.test(inner), stuck > 0 && items === 0, where)
    // The words are those of the other layouts, and say both.
    const words = label(circle, bot)
    assert.equal(words.replace(/ · (worked|no work) .*/, ''), label(lines, bot), where)
    assert.ok(words.includes(` · ${stuck === 1 ? '1 stuck worker' : '0 stuck workers'} · `), words)
    assert.equal(words.includes('idle until you answer'), items > 0 && live === 0, words)
    assert.ok(inner.includes(`<title>${words}</title>`), where)
    // A dashed line begins as near to every bot: nothing keeps the room of a ring that is not there.
    const from = new RegExp(`data-edge="[^"]*" data-from="${bot}" data-to="${YOU}"[^]*?class="edge-line" d="M([-\\d.]+),([-\\d.]+)`).exec(circle)
    assert.equal(from !== null, items > 0, where)
    if (!from) return
    const [, x, y, r] = /class="time-back" cx="([-\d.]+)" cy="([-\d.]+)" r="([\d.]+)"/.exec(inner)!.map(Number)
    const gap = Math.hypot(Number(from[1]) - x, Number(from[2]) - y) - (r - 1)
    assert.ok(Math.abs(gap - 3) < 0.2 || (live === 1 && Math.abs(gap - 10) < 0.2), `${gap}, ${where}`)
  })
  assert.equal(outer.size, 1, 'all are of one size')
  // The counts over the graph have the marks of the picture, and count what it shows: the bots on full orange, also
  // those with a stuck worker, and every bot with one.
  assert.deepEqual([chip(circle, 'idle').count, chip(circle, 'stuck').count, chip(circle, 'waiting').count], [4, 8, 24])
  assert.equal(chip(circle, 'idle').count, circle.split('class="badge middle"').length - 1)
  assert.equal(graphMarks(graphOf(snap)).idle.length, 4)
  // In the others a red ring takes the place of the orange one, so the count is that of the orange rings.
  for (const layout of OTHERS) {
    const html = view(snap, { layout })
    assert.deepEqual([chip(html, 'idle').count, html.split('class="idle-ring"').length - 1], [2, 2], layout)
    assert.deepEqual([chip(html, 'stuck').count, html.split('class="stuck-ring"').length - 1], [8, 8], layout)
  }
})

test('while nothing is counted yet the rings are empty, no bot looks as if it had stopped, and one short line says why', () => {
  const base = crowd({ bots: 12, items: 5, pairs: 6 })
  const quiet = (html: string) => [...html.matchAll(/<g class="(node mac-[^"]*)"/g)].filter(([, cls]) => /\b(less|none)\b/.test(cls)).length
  const line = (html: string) => /<p class="graph-note">([^<]*)<\/p><div class="graph-wrap">/.exec(html)?.[1]
  const fresh = view(base)
  assert.equal(base.workTimes, null)
  assert.equal(line(fresh), 'The rings fill up with the time each bot works. First numbers in a minute or two.')
  assert.ok(line(fresh)!.length < 90)
  assert.equal(pictureOf(fresh).split('class="time-rest"').length - 1, 12)
  assert.ok(!/class="time-ring"|worked|no work counted/.test(pictureOf(fresh)))
  assert.deepEqual([quiet(fresh), said(fresh)], [0, []])
  // The first minutes: a little of a ring, and still nobody steps back, as an empty ring says nothing of a day yet.
  const early = (minutes: number) => view({ ...base, workTimes: workTimes([['Docs Bot', 'Build Box', 0, minutes]], { since: NOW - 70 * MINUTE }) })
  assert.equal(line(early(4)), 'The rings show the time each bot worked. Counted since 14:50 UTC')
  assert.deepEqual([quiet(early(4)), said(early(4)), quiet(early(59))], [0, ['4m'], 0])
  assert.equal(pictureOf(early(4)).split('class="time-ring"').length - 1, 1)
  // From an hour on a full ring is there to compare with. A bot that needs the user keeps the strength of its name.
  // Five of the twelve have nothing going on, and so no place in the Circle.
  const later = view({ ...base, workTimes: workTimes([['Docs Bot', 'Build Box', 0, 60]]) })
  assert.equal(quiet(later), 6)
  const there = graphOf(base).nodes.slice(1).filter((n) => later.includes(`data-node="${n.id}"`))
  assert.equal(there.length, 7)
  for (const { id, needsYou } of there) assert.equal(/\bless\b/.test(groupOf(later, id)[1]), id !== 'Docs Bot' && needsYou === 0, id)
  // It is counted and nobody worked, as on a day off: nobody steps back either.
  assert.equal(quiet(view({ ...base, workTimes: workTimes([]) })), 0)
})

test('a single bot: alone with You, with every state it can have', () => {
  const base = { ...crowd({ bots: 1, items: 2, pairs: 0 }), liveWorkers: [], ownChats: [], stuck: [] }
  const { stuck: [stuckOne] } = crowd({ bots: 8, pairs: 0 })
  const stuck = [{ ...stuckOne, bot: 'Release Desk' }]
  const worked = workTimes([['Release Desk', 'Build Box', 5, 90]])
  // The badge lies over the dot.
  const middle = (snap: Snapshot) => [...groupOf(view(snap, {}, 300), 'Release Desk')[2].matchAll(/class="(badge middle(?: soft)?|time-dot(?: stuck)?)"/g)].at(-1)![1]
  assert.equal(middle(base), 'badge middle')
  assert.equal(middle({ ...base, liveWorkers: [liveRow('Release Desk', 'Build Box')] }), 'badge middle soft')
  assert.equal(middle({ ...base, stuck }), 'badge middle')
  assert.equal(middle({ ...base, items: [], stuck }), 'time-dot stuck')
  assert.equal(middle({ ...base, items: [] }), 'time-dot')
  for (const workTimes of [null, worked]) {
    const html = view({ ...base, workTimes }, {}, 300)
    assert.equal(pictureOf(html).includes('<circle class="time-ring"'), workTimes !== null, 'it worked most, so its ring is full')
    assert.deepEqual(said(html), workTimes ? ['1h 35m'] : [])
    assert.ok(!/\b(less|none)\b/.test(groupOf(html, 'Release Desk')[1]))
  }
})

test('the dot of a stuck bot is as large as the others and never faint, with a bar inside it that is no matter of colour', () => {
  assert.match(PANEL_CSS, /\.time-dot\.stuck \{ fill: #ef4444; \}/)
  assert.match(PANEL_CSS, /\.time-bar \{ fill: none; stroke: #fff;/)
  for (const r of [8, 10.5, 13]) {
    const [plain, stuck] = [false, true].map((is) => timeDot({ x: 40, y: 30, r }, 0.4, is))
    const dot = Number(/class="time-dot" cx="40" cy="30" r="([\d.]+)"/.exec(plain)![1])
    assert.equal(stuck.replace(/ stuck"/, '"').replace(/<path class="time-bar".*/, ''), plain)
    const [from, to, wide] = /class="time-bar" d="M([\d.]+),30H([\d.]+)" stroke-width="([\d.]+)"/.exec(stuck)!.slice(1).map(Number)
    // Round ends and all it stays inside the red, and it is wide enough to see.
    assert.ok(Math.abs((from + to) / 2 - 40) < 0.011 && (to - from + wide) / 2 < dot * 0.8 && wide > 1.4, stuck)
  }
})

test('the busiest six say their time beside the name, as long as it is worth it', () => {
  const day = view(crowd({ bots: 24, items: 3, pairs: 20, worked: (i) => 700 - i * 25 }))
  assert.deepEqual(said(day).sort(), ['12h', '11h', '11h', '10h', '10h', '9h 35m'].sort(), 'from 10 hours on in whole hours')
  // Less than a tenth of the longest is not said.
  assert.deepEqual(said(view(crowd({ bots: 5, worked: (i) => [600, 61, 59, 5, 0][i] }))).sort(), ['10h', '1h 1m'])
  assert.deepEqual(said(view(crowd({ bots: 5, worked: () => 0 }))), [])
  // Where a narrow panel has no room for the minutes they are a part of the hour, which is rare.
  const narrow = (bots: number) => said(view(crowd({ bots, worked: () => 326 }), {}, 280))
  assert.deepEqual([...new Set(narrow(16)), ...new Set(narrow(2))], ['5h 26m', '5.4h'])
  // The other layouts say none.
  for (const layout of OTHERS) assert.deepEqual(said(view(crowd({ bots: 5, worked: () => 60 }), { layout })), [])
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
  for (const layout of OTHERS) assert.equal(details('Release Desk', { layout }), details('Release Desk'), layout)
  // Explain says once what a full ring is.
  assert.equal(page.match(/full ring/g)?.length, 1)
  assert.match(page, /A full ring is the bot that worked most, or one hour if none worked that long\./)
  // Nobody's time is not hidden.
  assert.match(page, /1h 5m more of workers whose bot is not known\./)
})

test('a short line says since when it is counted, until the period is covered', () => {
  const base = crowd({ bots: 6, worked: () => 30 })
  const since = (ago: number, notRead: WorkTimes['notRead'] = []): Snapshot => ({ ...base, workTimes: { ...base.workTimes!, since: NOW - ago, notRead } })
  const note = (snap: Snapshot, window: Window = '24h') => /<p class="graph-note">([^<]*)<\/p>/.exec(view(snap, { window }))?.[1]
  assert.equal(note(since(2 * HOUR)), 'The rings show the time each bot worked. Counted since 14:00 UTC')
  assert.equal(note(since(23 * HOUR)), 'The rings show the time each bot worked. Counted since 12-13 17:00 UTC')
  assert.equal(note(since(WINDOWS['24h'])), undefined)
  assert.equal(note(since(30 * HOUR), '7d'), 'The rings show the time each bot worked. Counted since 12-13 10:00 UTC')
  assert.equal(note(since(WINDOWS['7d']), '7d'), undefined)
  // It is in the details too, and in no other layout over the picture.
  assert.match(view(since(2 * HOUR), { selection: { kind: 'node', id: 'Docs Bot' }, layout: 'lines' }), /All on Build Box\. Counted since 14:00 UTC\.</)
  for (const layout of OTHERS) assert.ok(!view(since(2 * HOUR), { layout }).includes('graph-note'), layout)
  // A long time without a reading is said too, and Explain says of which server.
  const gap = since(WINDOWS['7d'], [{ server: 'Laptop', in: { '24h': 8 * HOUR, '7d': 50 * HOUR } }, { server: 'Build Box', in: { '24h': 5 * MINUTE, '7d': 20 * MINUTE } }])
  assert.equal(note(gap), '8h of working time not counted, see Explain')
  assert.equal(note(since(2 * HOUR, [{ server: 'Laptop', in: { '24h': HOUR, '7d': HOUR } }])), 'The rings show the time each bot worked. Counted since 14:00 UTC · 1h of working time not counted, see Explain')
  assert.match(view(gap, { explain: true }), /did not answer: Laptop 8h\./)
  assert.match(view(gap, { explain: true, window: '7d' }), /did not answer: Laptop 50h, Build Box 20m\./)
  const times = gap.workTimes!
  assert.deepEqual([countedSince(times, '24h', NOW), notRead(times, '24h').length, timeNote({ ...times, notRead: [] }, '24h', NOW)], [null, 1, ''])
})

test('the lines between bots are calm, and their numbers show when one points; what needs you stays as strong as anywhere', () => {
  const snap = crowd({ bots: 24, items: 12, pairs: 30, worked: (i) => i * 20 })
  const own = PANEL_CSS.split('\n').filter((l) => l.includes('.bt-graph.circle'))
  assert.deepEqual(own.filter((l) => l.includes('.edge.')), [['bright', '.55'], ['medium', '.26'], ['faint', '.12']].map(([level, much]) => `:where(.bt-graph.circle) .edge.${level} { opacity: ${much}; }`))
  assert.ok(own.includes(':where(.bt-graph.circle) .edge:where(:not(.near, :hover, :focus-visible)) .edge-count { display: none; }'))
  for (const rule of own) assert.ok(!/badge|needs-you|\.you\b/.test(rule), rule)
  const g = graphOf(snap)
  const html = view(snap)
  const drawn = new Map([...html.matchAll(/<g class="edge [^"]*" data-edge="([^"]*)"[^]*?stroke-width="([\d.]+)"/g)].map((m) => [m[1], Number(m[2])]))
  // Half as thick as `strokeFor` says, and the dashed ones to You 1.4 px, whatever they count.
  for (const e of g.edges) assert.ok(Math.abs(drawn.get(e.id)! - (e.kind === 'mail' ? strokeFor(e.count) / 2 : 1.4)) < 0.051, e.id)
  assert.ok(g.edges.some((e) => e.kind === 'needs-you') && g.edges.some((e) => e.count > 5))
  assert.match(html, /<text class="edge-count"[^>]*>\d+<\/text>/, 'the number is there for who points')
  // A bot with something in Needs you keeps its name as strong as the busy ones, and the marks are all there.
  for (const n of g.nodes.slice(1)) {
    const [, cls, inner] = groupOf(html, n.id)
    assert.ok(n.needsYou === 0 || !/\bless\b/.test(cls), n.id)
    assert.equal(/class="badge-count[^>]*>(\d+)</.exec(inner)?.[1], n.needsYou > 0 ? String(n.needsYou) : undefined, n.id)
  }
})

test('the two oranges read well on a dark and on a light theme, and stay apart for who sees red and green badly', () => {
  const pair = (rule: RegExp) => rule.exec(PANEL_CSS)!.slice(1)
  const [full] = pair(/\.bt-graph \.badge \{ fill: (#\w+);/)
  const [ink] = pair(/\.bt-graph \.badge-count \{ fill: (#\w+);/)
  const linear = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  const light = (hex: string) => linear(hex).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0)
  const contrast = (a: string, b: string) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05)
  const themes = [pair(/\.bt \{[^}]*--bt-soft: (#\w+); --bt-soft-ink: (#\w+);/), pair(/\.light \.bt \{ --bt-soft: (#\w+); --bt-soft-ink: (#\w+); \}/)]
  assert.deepEqual(themes[0], ['#4a3208', '#fbbf24'])
  assert.ok(contrast(ink, full) > 7)
  // By how light they are alone, which every eye sees: that of #fff on the full orange is 2.1, so 1.7 is most of what a light theme has.
  for (const [soft, softInk] of themes) assert.ok(contrast(softInk, soft) > 6 && contrast(soft, full) > 1.7, `${soft}: ${contrast(softInk, soft)}, ${contrast(soft, full)}`)
})

test('the badge of a bot stands in the middle of its ring with a clear gap all around, and holds its number; that of You stays where it is', () => {
  for (const [bots, width] of [[6, 1000], [24, 420], [40, 300]]) {
    const snap = crowd({ bots, items: bots * 2, pairs: bots, worked: (i) => i * 20 })
    // One bot with more than nine, and one with more than ninety-nine.
    const other = snap.items.find((i) => i.bot !== snap.items[0].bot)!
    for (const [of, more] of [[snap.items[0], 12], [other, 104]] as const) snap.items.push(...Array.from({ length: more }, (_, i) => ({ ...of, key: `${of.bot} ${i}`, number: 900 + i })))
    const digits = new Set<number>()
    let seen = 0
    for (const [html, id] of view(snap, {}, width).matchAll(/data-node="([^"]*)"[^]*?<\/g>/g)) {
      const badge = /<circle class="badge([^"]*)" cx="([-\d.]+)" cy="([-\d.]+)" r="([\d.]+)"/.exec(html)
      if (!badge) continue
      assert.equal(badge[1].replace(' soft', ''), id === YOU ? '' : ' middle', id)
      if (id === YOU) continue
      const rest = /class="time-rest" cx="([-\d.]+)" cy="([-\d.]+)" r="([\d.]+)" stroke-width="([\d.]+)"/.exec(html)!
      const inside = Number(rest[3]) - Number(rest[4]) / 2
      const between = inside - Number(badge[4]) - Math.hypot(Number(badge[2]) - Number(rest[1]), Number(badge[3]) - Number(rest[2]))
      // Not much less than the gap round the dot of the others: half of the ring's own width at least.
      assert.ok(between > Number(rest[4]) / 2 && between < Number(rest[4]), `${id}: ${between} between badge and ring, ${bots} bots at ${width}`)
      const count = /class="badge-count middle(?: soft)?( long)?"[^>]*>(\d+)</.exec(html)!
      assert.equal(count[1] !== undefined, Number(count[2]) > 9, id)
      // Up to two digits stay on the badge; three reach into the gap, and not over the ring. A bold digit is 0.656 of its size wide.
      const size = Number(new RegExp(`\\.badge-count\\.${count[1] ? 'long' : 'middle'} \\{ font-size: ([\\d.]+)px`).exec(PANEL_CSS)![1])
      const half = (count[2].length * size * 0.656) / 2
      assert.ok(half < (count[2].length < 3 ? Number(badge[4]) : inside + 0.1), `${count[2]} in ${badge[4]}: ${half}, ${bots} bots at ${width}`)
      digits.add(count[2].length)
      seen++
    }
    assert.ok(seen > 3 && digits.has(2) && digits.has(3), `${seen}, ${[...digits]}`)
  }
})

test('in a narrow panel a long name gives way, and its time never does', () => {
  // The five with the longest names worked most, each with a time of six characters.
  const long = ['Performance And Load Coach', 'Migration Planner For Old Data', 'Internationalization', 'Accessibility Reviewer', 'Translation Checker']
  const base = crowd({ bots: 40, items: 9, pairs: 30 })
  const snap = { ...base, workTimes: workTimes(long.map((name, i) => [name, 'Build Box', 0, 599 - i])) }
  for (const width of [280, 300, 340, 420]) {
    const layout = layoutOf(snap, width)
    long.forEach((name, i) => {
      const { after, lines, label } = layout.nodes.get(name)!
      assert.ok(after!.text === `9h ${59 - i}m` || /^(9\.9|10)h$/.test(after!.text), `${name} at ${width}: ${after!.text}`)
      assert.ok(lines.length <= 2 && lines.every((l) => textWidth(l, 12) <= label!.width + 0.5), `${name} at ${width}: ${lines.join(' / ')}`)
      assert.ok(textWidth(after!.text, 12) <= label!.width, `${name} at ${width}`)
    })
  }
})

test('a snapshot from before 0.18.0 has no working time, and one that is odd is read as far as it goes', () => {
  assert.equal(normalizeSnapshot({ generatedAt: NOW })?.workTimes, null)
  assert.equal(normalizeSnapshot({ generatedAt: NOW, workTimes: { since: 'today' } })?.workTimes, null)
  const times = workTimes([['Docs Bot', 'Laptop', 5, 7]], { notRead: [{ server: 'Laptop', in: { '24h': 1, '7d': 2 } }] })
  assert.deepEqual(normalizeSnapshot(JSON.parse(JSON.stringify({ generatedAt: NOW, workTimes: times })))?.workTimes, times)
  assert.deepEqual(normalizeSnapshot({ generatedAt: NOW, workTimes: { since: NOW, bots: [{ bot: 7, server: 'Laptop', in: { '24h': { own: 'x' } } }, 3] } })?.workTimes?.bots, [{ bot: null, server: 'Laptop', in: { '24h': { own: 0, workers: 0 }, '7d': { own: 0, workers: 0 } } }])
})
