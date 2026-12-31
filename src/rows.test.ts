// What the five layouts after Circle must keep to: Lines, Closer to you, Over time, Threads and Hubs.
import { assert, test } from 'orca/testing'
import { CROWD_NOW as NOW, crowd, type CrowdOptions } from '../test/crowd'
import { colorsOf } from './device-colors'
import { YOU, buildGraph, isQuiet, markBoxes, overlap, pairId, type Box, type Graph } from './graph'
import { drawLayout, type LayoutInput, type LayoutName } from './layouts'
import { HOUR } from './model'
import { textWidth } from './parts'
import { inRing, newRing, type Ring } from './ring'
import { dotOf } from './rows'
import type { Snapshot } from './snapshot'
import { ticksOf } from './over-time'

const NAMES = ['lines', 'closer', 'timeline', 'threads', 'hubs'] as const
const ROWS = ['lines', 'timeline', 'threads', 'hubs'] as const
const WIDTHS = [280, 330, 456, 580, 1000]
const WEEK = 7 * 24 * HOUR
const CROWDS: CrowdOptions[] = [
  ...[1, 2, 6, 13, 25, 32, 40].map((bots) => ({ bots, items: Math.round(bots * 0.75), pairs: bots * 2 })),
  ...[1, 12, 40].map((bots) => ({ bots, items: 30, pairs: bots * 3, full: true }))
]
const NUMBER = '(-?[\\d.]+)'

type Drawing = { svg: string; g: Graph; ring: Ring; width: number; height: number; where: string }

const graphOf = (snap: Snapshot) => buildGraph(snap, { mac: 'all', bot: 'all', window: '7d' }, NOW)

function draw(name: LayoutName, snap: Snapshot, width: number, more: Partial<LayoutInput> = {}): Drawing {
  const g = graphOf(snap)
  const ring = more.ring?.() ?? newRing(snap, NOW)
  const svg = drawLayout(name, g, { width, colors: colorsOf(snap), period: 'the last 7 days', length: WEEK, timeZone: 'UTC', ...more, ring: () => ring })
  const [, w, h] = /viewBox="0 0 (\d+) (\d+)"/.exec(svg)!
  return { svg, g, ring, width: Number(w), height: Number(h), where: `${name}, ${g.nodes.length - 1} bots at ${width}` }
}

/** Every crowd at every width, in the named layouts. */
function each(names: readonly LayoutName[], check: (d: Drawing, name: LayoutName) => void): void {
  for (const options of CROWDS) {
    const snap = crowd(options)
    const ring = newRing(snap, NOW)
    for (const width of WIDTHS) for (const name of names) check(draw(name, snap, width, { ring: () => ring }), name)
  }
}

/** The groups of the bots and of You, by id, with the middle of each dot. */
function dotsOf({ svg }: Drawing): Map<string, { x: number; y: number; html: string }> {
  const dot = new RegExp(`class="node-dot" cx="${NUMBER}" cy="${NUMBER}"`)
  return new Map(
    [...svg.matchAll(/<g class="node[^"]*" data-node="([^"]*)"[^]*?<\/g>/g)].map(([html, id]) => {
      const at = dot.exec(html)
      return [id, { x: Number(at?.[1]), y: Number(at?.[2]), html }]
    })
  )
}

/** The groups of the lines, circles, squares and bars. A pair can have more than one. */
const edgesOf = ({ svg }: Drawing) =>
  svg.split('<g class="nodes">')[0].split(/<g class="(?=edge )/).slice(1).map((html) => {
    const [, cls, id, rest] = /^([^"]*)" data-edge="([^"]*)"([^>]*)>/.exec(html)!
    return { cls: cls.split(' '), id, isTwin: rest.includes('data-twin'), html }
  })

const SIZES: [string, number][] = [['aside', 10], ['live-more', 9], ['wait-text', 11.5], ['node-label', 12], ['ask-', 12]]

/** Each line of text that a layout writes, and the room it takes. The leaning names of Hubs are left out. */
function textsOf({ svg }: Drawing): { says: string; cls: string; box: Box }[] {
  return [...svg.matchAll(new RegExp(`<text class="([^"]*)" x="${NUMBER}" y="${NUMBER}"([^>]*)>([^]*?)</text>`, 'g'))].flatMap(([, cls, x, y, rest, inner]) => {
    const size = SIZES.find(([part]) => cls.includes(part))?.[1]
    if (!size) return []
    const anchor = cls.includes('mid') ? 0.5 : rest.includes('text-anchor="end"') ? 1 : 0
    let base = Number(y)
    return inner.split('<tspan x=').filter(Boolean).map((line) => {
      base += Number(/^"[^"]*" dy="([-\d.]+)"/.exec(line)?.[1] ?? 0)
      const says = line.replace(/^"[^>]*>/, '').replace(/<[^>]*>/g, '').replace(/&#?\w+;/g, '-')
      const left = Number(x) - anchor * textWidth(says, size)
      return { says, cls, box: { left, right: left + textWidth(says, size), top: base - size * 0.74, bottom: base + size * 0.2 } }
    })
  })
}

/** Points along a path of M, L, H, V, C and Q. */
function alongPath(d: string): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = []
  let [x, y] = [0, 0]
  for (const [, command, rest] of d.matchAll(/([MLHVCQ])([^MLHVCQ]*)/g)) {
    const n = (rest.match(/-?[\d.]+/g) ?? []).map(Number)
    const to = command === 'H' ? [n[0], y] : command === 'V' ? [x, n[0]] : n
    const points = [[x, y], ...Array.from({ length: to.length / 2 }, (_, i) => [to[2 * i], to[2 * i + 1]])]
    for (let i = command === 'M' ? 24 : 0; i <= 24; i++) {
      let level = points
      while (level.length > 1) level = level.slice(1).map((p, k) => [level[k][0] + ((p[0] - level[k][0]) * i) / 24, level[k][1] + ((p[1] - level[k][1]) * i) / 24])
      out.push({ x: level[0][0], y: level[0][1] })
    }
    ;[x, y] = to.slice(-2)
  }
  return out
}

const pathOf = (html: string) => /class="edge-line" d="([^"]*)"/.exec(html)?.[1] ?? ''
const longestWait = (g: Graph, bot: string) => Math.max(...g.items.filter((i) => i.bot === bot).map((i) => NOW - i.since), -1)

test('no text lies on another text or on a bot, and none is cut off', () => {
  each(NAMES, (d, name) => {
    const texts = textsOf(d)
    const dots = dotsOf(d)
    const marks = d.g.nodes.flatMap((n) => {
      const { x, y } = dots.get(n.id)!
      // Closer to you has bigger dots, and its live dots lean to the side of the bot; You is a bar there.
      if (n.id === YOU || isQuiet(n) || name === 'closer') return []
      return markBoxes(n, dotOf(n, x, y)).slice(0, 1).map((box) => ({ id: n.id, box }))
    })
    texts.forEach((a, i) => {
      assert.ok(a.box.left >= 0 && a.box.right <= d.width && a.box.top >= 0 && a.box.bottom <= d.height, `"${a.says}" is cut off: ${d.where}`)
      for (const b of texts.slice(i + 1)) {
        // What a bot asks beside its bar has an edge of the background, and may pass over a time.
        assert.ok(!overlap(a.box, b.box), `"${a.says}" (${a.cls}) and "${b.says}" (${b.cls}): ${d.where}`)
      }
      if (!a.cls.includes('live-more')) for (const m of marks) assert.ok(!overlap(a.box, m.box), `"${a.says}" and ${m.id}: ${d.where}`)
    })
  })
})

test('the bots that need you come first, the longest wait on top, and the others keep the order of the ring', () => {
  each(ROWS, (d) => {
    const dots = dotsOf(d)
    const drawn = [...dots.keys()].filter((id) => id !== YOU)
    const bots = d.g.nodes.filter((n) => n.kind === 'bot')
    const waiting = bots.filter((n) => n.needsYou > 0).map((n) => n.id)
    assert.deepEqual(drawn.slice(0, waiting.length).sort(), [...waiting].sort(), d.where)
    for (let i = 1; i < waiting.length; i++) assert.ok(longestWait(d.g, drawn[i - 1]) >= longestWait(d.g, drawn[i]), `${drawn[i]}: ${d.where}`)
    const rest = inRing(bots.filter((n) => n.needsYou === 0), d.ring)
    assert.deepEqual(drawn.slice(waiting.length), [...rest.filter((n) => !isQuiet(n)), ...rest.filter(isQuiet)].map((n) => n.id), d.where)
    // Each row is under the one before it.
    const rows = drawn.filter((id) => !isQuiet(bots.find((n) => n.id === id)!)).map((id) => dots.get(id)!.y)
    for (let i = 1; i < rows.length; i++) assert.ok(rows[i] - rows[i - 1] >= 26, d.where)
  })
})

test('a new message moves no bot in any layout', () => {
  const snap = crowd({ bots: 32, items: 14, pairs: 48 })
  const g = graphOf(snap)
  const ring = newRing(snap, NOW)
  const [a, b] = g.nodes.filter((n) => n.kind === 'bot' && n.traffic > 0).slice(0, 2).map((n) => n.id)
  const later: Snapshot = { ...snap, links: [...snap.links, { key: 'new', at: NOW - 60_000, type: 'handoff', from: a, to: b, mac: 'Laptop', subject: 'New', traceId: 'tr_1', open: false }] }
  for (const name of NAMES) {
    const [before, after] = [snap, later].map((s) => [...dotsOf(draw(name, s, 580, { ring: () => ring }))].map(([id, { x, y }]) => (name === 'hubs' ? id : [id, x, y])))
    assert.deepEqual(after, before, name)
  }
})

test('Lines: a bow joins the rows of its two bots and stays left of them', () => {
  each(['lines'], (d) => {
    const dots = dotsOf(d)
    for (const e of edgesOf(d)) {
      if (e.cls.includes('ask')) continue
      const { from, to } = d.g.edges.find((x) => x.id === e.id)!
      const points = alongPath(pathOf(e.html))
      assert.ok(Math.abs(points[0].y - dots.get(from)!.y) < 0.2 && Math.abs(points[points.length - 1].y - dots.get(to)!.y) < 0.2, `${e.id}: ${d.where}`)
      for (const p of points) assert.ok(p.x >= 3 && p.x <= dots.get(from)!.x - 10, `${e.id}: ${d.where}`)
    }
  })
})

test('Threads: no thread lies on another, each joins its two rows, and the newest are next to the names', () => {
  each(['threads'], (d) => {
    const dots = dotsOf(d)
    const threads = edgesOf(d).filter((e) => !e.cls.includes('ask')).map((e) => {
      const { from, to } = d.g.edges.find((x) => x.id === e.id)!
      const at = alongPath(pathOf(e.html))
      const rows = [dots.get(from)!.y, dots.get(to)!.y]
      for (const [end, row] of [[at[0].y, rows[0]], [at[at.length - 1].y, rows[1]]]) assert.ok(Math.abs(end - row) <= 6, `${e.id}: ${d.where}`)
      return { id: e.id, x: at[0].x, thick: Number(/stroke-width="([\d.]+)"/.exec(e.html)![1]), top: Math.min(...rows), bottom: Math.max(...rows), level: ['bright', 'medium', 'faint'].findIndex((l) => e.cls.includes(l)) }
    })
    threads.forEach((a, i) => {
      assert.ok(a.x >= 4 && a.x < dots.get(a.id.split('→')[0])!.x - 15, `${a.id}: ${d.where}`)
      for (const b of threads.slice(i + 1)) {
        assert.ok(Math.abs(a.x - b.x) > (a.thick + b.thick) / 2 || a.bottom < b.top || b.bottom < a.top, `${a.id} and ${b.id}: ${d.where}`)
        if (a.level !== b.level) assert.ok(a.level < b.level === a.x > b.x, `${a.id} and ${b.id} by age: ${d.where}`)
      }
    })
  })
})

test('Hubs: all the mail of a busy bot is in its column, and that of another bot is in its row or counted there', () => {
  each(['hubs'], (d) => {
    const dots = dotsOf(d)
    const cells = edgesOf(d).filter((e) => e.cls.includes('cell'))
    const at = (html: string) => Number((/class="cell-dot" cx="[^"]*" cy="([^"]*)"/.exec(html) ?? /class="edge-hit cell-hit"[^>]* y="([^"]*)"/.exec(html))![1]) + (html.includes('<circle') ? 0 : 13)
    for (const n of d.g.nodes) {
      if (n.kind === 'you' || isQuiet(n)) continue
      const { y, html } = dots.get(n.id)!
      const pairs = d.g.edges.filter((e) => e.kind === 'mail' && (e.from === n.id || e.to === n.id)).map((e) => e.id)
      const column = new RegExp(`class="hub-own" d="M${NUMBER}`).exec(html)?.[1]
      const shown = cells.filter((c) => (column === undefined ? Math.abs(at(c.html) - y) < 0.2 : c.html.includes(`cx="${Number(column) + 4}"`))).map((c) => c.id)
      assert.equal(new Set(shown).size, shown.length, `${n.id} has one of each: ${d.where}`)
      assert.ok(shown.every((id) => pairs.includes(id)), `${n.id}: ${d.where}`)
      assert.equal(shown.length + Number(/class="aside"[^>]*>\+(\d+)</.exec(html)?.[1] ?? 0), pairs.length, `${n.id}: ${d.where}`)
    }
    for (const e of d.g.edges) if (e.kind === 'mail') assert.equal(cells.filter((c) => c.id === e.id && !c.isTwin).length, 1, `${e.id}: ${d.where}`)
  })
})

test('Over time: a bar goes from when the longest wait began up to now, and a message stands at its time', () => {
  each(['timeline'], (d) => {
    const guide = new RegExp(`class="guide" d="M${NUMBER},[^H]*H${NUMBER}"`).exec(d.svg)!
    const [start, end] = [Number(guide[1]), Number(guide[2])]
    const px = (at: number) => start + (Math.max(0, at - (NOW - WEEK)) / WEEK) * (end - start)
    const dots = dotsOf(d)
    for (const e of edgesOf(d)) {
      if (e.cls.includes('wait')) {
        const bot = d.g.edges.find((x) => x.id === e.id)!.from
        const [, x, y, width] = new RegExp(`class="wait-box" x="${NUMBER}" y="${NUMBER}" width="${NUMBER}"`).exec(e.html)!
        assert.ok(Math.abs(Number(x) - Math.min(end - 6, px(NOW - longestWait(d.g, bot)))) < 0.2, `${bot} from when it began: ${d.where}`)
        assert.ok(Math.abs(Number(x) + Number(width) - end) < 0.2, `${bot} up to now: ${d.where}`)
        assert.ok(Math.abs(Number(y) + 9 - dots.get(bot)!.y) < 0.2, `${bot} in its row: ${d.where}`)
        assert.equal(e.cls.includes('idle'), d.g.nodes.find((n) => n.id === bot)!.idle, `${bot} idle: ${d.where}`)
        continue
      }
      const drawn = [...e.html.matchAll(new RegExp(`M${NUMBER},[^V]*V`, 'g'))].map((m) => Number(m[1]))
      const mail = d.g.links.filter((l) => pairId(l.from, l.to) === e.id)
      for (const l of mail) assert.ok(drawn.some((x) => Math.abs(x - Math.min(end - 4, px(l.at))) <= 0.3), `${l.key}: ${d.where}`)
      for (const x of drawn) assert.ok(mail.some((l) => Math.abs(x - Math.min(end - 4, px(l.at))) <= 0.3), `nothing was sent at ${x}: ${d.where}`)
    }
  })
})

test('Over time: the hours and days are those of the user, also when the clock changes', () => {
  const at = (iso: string) => Date.parse(iso)
  const day = 24 * HOUR
  const hours = ticksOf(at('2026-12-13T16:00:00Z'), at('2026-12-14T16:00:00Z'), 400, 46, 'Asia/Kolkata')
  assert.deepEqual(hours.slice(0, 2), [{ at: at('2026-12-13T18:30:00Z'), label: '00:00' }, { at: at('2026-12-13T21:30:00Z'), label: '03:00' }])
  // In Rome the clock went back on 25 October 2026, so that day had 25 hours.
  const days = ticksOf(at('2026-10-28T12:00:00Z') - 7 * day, at('2026-10-28T12:00:00Z'), 400, 46, 'Europe/Rome')
  assert.deepEqual(days.map((t) => t.label), ['Thu 22', 'Fri 23', 'Sat 24', 'Sun 25', 'Mon 26', 'Tue 27', 'Wed 28'])
  assert.deepEqual([days[3].at, days[4].at], [at('2026-10-24T22:00:00Z'), at('2026-10-25T23:00:00Z')])
  for (const pixels of [130, 370, 900])
    for (const length of [day, 7 * day]) {
      const ticks = ticksOf(NOW - length, NOW, pixels, 46, 'UTC')
      assert.ok(ticks.length > 0 && ticks.every((t) => t.at >= NOW - length && t.at <= NOW))
      for (let i = 1; i < ticks.length; i++) assert.ok(((ticks[i].at - ticks[i - 1].at) * pixels) / length >= 40, `${pixels} px for ${length / day} days`)
    }
})

test('Closer to you: the longer a bot waits the nearer it is, and one that does not wait is the farthest', () => {
  each(['closer'], (d) => {
    const you = new RegExp(`class="node-dot" x="${NUMBER}" y="${NUMBER}" width="${NUMBER}" height="${NUMBER}"`).exec(dotsOf(d).get(YOU)!.html)!.slice(1).map(Number)
    const middle = you[0] + you[2] / 2
    const bots = d.g.nodes.filter((n) => n.kind === 'bot' && !isQuiet(n)).map((n) => ({ id: n.id, wait: longestWait(d.g, n.id), away: Math.abs(dotsOf(d).get(n.id)!.x - middle) }))
    for (const a of bots)
      for (const b of bots) if (a.wait > b.wait) assert.ok(a.away <= b.away + 0.1 && (b.wait >= 0 || a.away < b.away - 5), `${a.id} waits longer than ${b.id}: ${d.where}`)
  })
})

test('Closer to you: no line between bots is on or behind You, and what a bot asks ends at You', () => {
  each(['closer'], (d) => {
    const [x, y, width, height] = new RegExp(`class="node-dot" x="${NUMBER}" y="${NUMBER}" width="${NUMBER}" height="${NUMBER}"`).exec(dotsOf(d).get(YOU)!.html)!.slice(1).map(Number)
    for (const e of edgesOf(d)) {
      const points = alongPath(pathOf(e.html))
      const thick = Number(/stroke-width="([\d.]+)"/.exec(e.html)![1]) / 2
      if (e.cls.includes('pull')) {
        const end = points[points.length - 1].x
        assert.ok(Math.abs(end - x) < 0.2 || Math.abs(end - x - width) < 0.2, `${e.id}: ${d.where}`)
        continue
      }
      for (const p of points) {
        assert.ok(p.x + thick <= x || p.x - thick >= x + width || p.y + thick <= y || p.y - thick >= y + height, `${e.id} at ${p.x},${p.y}: ${d.where}`)
        assert.ok(p.x >= 0 && p.x <= d.width && p.y >= 0 && p.y <= d.height, `${e.id} leaves the picture: ${d.where}`)
      }
    }
  })
})
