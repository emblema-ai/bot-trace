// The Circle shows the bots with something going on; a line under it counts the quiet ones and names them.
import { assert, test } from 'orca/testing'
import { CROWD_NOW as NOW, crowd, liveRow, workTimes } from '../test/crowd'
import { colorsOf } from './device-colors'
import { layoutCircle } from './circle'
import { YOU, buildGraph, devicesOf, standsOut, type Layout } from './graph'
import { LAYOUTS, type LayoutName } from './layouts'
import { HOUR, type BotLink, type Window } from './model'
import { byName } from './parts'
import { withoutQuiet } from './quiet-view'
import { RING_FOR, keepRing, newRing, type Ring } from './ring'
import type { Snapshot } from './snapshot'
import { timeByBot } from './time'
import { DEFAULT_UI, PANEL_CSS, normalizeUi, renderApp, selectionAfterFilter, showingBot, type UiState } from './view'

const DAY = '24h'
const view = (snap: Snapshot, ui: Partial<UiState> = {}, width = 580) =>
  renderApp({ answer: { snapshot: snap, refreshing: false, error: null }, busy: false, requestError: null, detail: undefined, ui: { ...DEFAULT_UI, ...ui }, now: NOW, width, timeZone: 'UTC' })
const picture = (html: string) => /<svg [^>]*class="bt-graph[^]*?<\/svg>/.exec(html)![0]
/** The bots with a dot in the picture. */
const inPicture = (html: string) => [...picture(html).matchAll(/ data-node="([^"]*)"/g)].map((m) => m[1]).filter((id) => id !== YOU)
/** The line under the Circle, and the names it opens. */
const line = (html: string) => /<button class="quiet" data-action="quiet-bots"[^>]*>([^<]*)</.exec(html)?.[1]
const names = (html: string) => [...(/<ul class="quiet-bots"[^]*?<\/ul>/.exec(html)?.[0] ?? '').matchAll(/<button data-node="([^"]*)"/g)].map((m) => m[1])
const words = (html: string) => html.replace(/<[^>]+>/g, ' ')

const mail = (from: string, to: string, ago = HOUR): BotLink => ({ key: `${from} ${to} ${ago}`, at: NOW - ago, type: 'handoff', from, to, mac: 'Build Box', subject: 'Note', traceId: 'tr_1', open: false })
/** So many bots, all of them quiet, with the working time counted for long. */
const silent = (bots: number): Snapshot => ({ ...crowd({ bots, pairs: 0 }), liveWorkers: [], ownChats: [], stuck: [], workTimes: workTimes([]) })
/** 36 bots, of which the last 16 are quiet. Of the others the first 12 write to each other; the rest worked. */
const QUIET = 16
function thirtySix(): Snapshot {
  const snap = silent(36)
  const bots = snap.botHomes.map((b) => b.name)
  const links = Array.from({ length: 18 }, (_, i) => mail(bots[i % 12], bots[(i * 5 + 1) % 12], (1 + i) * HOUR)).filter((l) => l.from !== l.to)
  return { ...snap, links, workTimes: workTimes(bots.slice(0, 36 - QUIET).map((name, i) => [name, 'Build Box', 5 + i, 20 * i] as const)) }
}

test('a bot with only one thing going on stays in the Circle; one with nothing is left out, and named under it', () => {
  const snap = silent(3)
  const [bot, other, quiet] = snap.botHomes
  const some = crowd({ bots: 8, items: 1, pairs: 0 })
  const cases: [string, Partial<Snapshot>, string[]][] = [
    ['only mail', { links: [mail(bot.name, other.name)] }, [bot.name, other.name]],
    ['only working time, in its own chats', { workTimes: workTimes([[bot.name, bot.mac, 1, 0]]) }, [bot.name]],
    ['only working time, by a worker on another server', { workTimes: workTimes([[bot.name, 'Laptop', 0, 1]]) }, [bot.name]],
    ['only an open worker', { liveWorkers: [liveRow(bot.name, bot.mac, { doing: 'resting' })] }, [bot.name]],
    ['only a worker that ran when its server was last heard of', { notReached: [{ mac: 'Laptop', bot: bot.name, workers: 1 }] }, [bot.name]],
    ['only a chat of its own at work', { ownChats: [{ bot: bot.name, mac: bot.mac, title: 'Home', since: NOW - 60_000 }] }, [bot.name]],
    ['only a chat at work outside of its own folder', { workingBots: [bot.name] }, [bot.name]],
    ['only a question for the person', { items: [{ ...some.items[0], bot: bot.name, mac: bot.mac }] }, [bot.name]],
    ['only something stuck', { stuck: [{ ...some.stuck[0], bot: bot.name, mac: bot.mac }] }, [bot.name]]
  ]
  for (const [what, part, stay] of cases) {
    const html = view({ ...snap, ...part }, { quietBots: true })
    assert.deepEqual(inPicture(html).sort(), [...stay].sort(), what)
    assert.deepEqual(names(html).sort(), snap.bots.filter((b) => !stay.includes(b)), what)
    assert.ok(names(html).includes(quiet.name), what)
    assert.equal(line(html), stay.length === 2 ? '1 quiet bot' : '2 quiet bots', what)
  }
})

/** Bots without anything but these minutes of work in the last 24 hours, in their own chats, by their number. */
function working(...minutes: number[]): { snap: Snapshot; names: string[] } {
  const snap = silent(minutes.length)
  return { snap: { ...snap, workTimes: workTimes(snap.botHomes.map((b, i) => [b.name, b.mac, minutes[i], 0] as const).filter(([, , own]) => own > 0)) }, names: snap.botHomes.map((b) => b.name) }
}

test('hardly any work counts as none: under 10 minutes, and under 2% of the bot that worked most', () => {
  /** Whether the first of these bots stays. */
  const stays = (...minutes: number[]) => {
    const { snap, names: bots } = working(...minutes)
    const html = view(snap, { quietBots: true })
    assert.notEqual(inPicture(html).includes(bots[0]), names(html).includes(bots[0]), 'in one of the two places')
    assert.ok(inPicture(html).length > 0, 'the one that worked most is always there')
    return inPicture(html).includes(bots[0])
  }
  const cases: [minutes: number, longest: number, stays: boolean][] = [
    [4, 31 * 60, false], [4, 30, true], [30, 31 * 60, true],
    // The two limits themselves are enough work: 10 minutes, and 2% of the longest.
    [9, 31 * 60, false], [10, 31 * 60, true], [4, 201, false], [4, 200, true], [9, 450, true], [1, 1, true]
  ]
  for (const [minutes, longest, want] of cases) assert.equal(stays(minutes, longest), want, `${minutes} minutes beside ${longest}`)
  // Where every bot works a few minutes a day the Circle has them all, and only who did nothing is quiet.
  const small = view(working(1, 2, 3, 4, 5, 0).snap)
  assert.deepEqual([inPicture(small).length, line(small)], [5, '1 quiet bot'])
})

test('a few minutes and one other thing going on: the bot stays', () => {
  const { snap, names: [bot, busy, other] } = working(4, 31 * 60, 4)
  const mac = snap.botHomes[0].mac
  const some = crowd({ bots: 8, items: 1, pairs: 0 })
  const cases: [string, Partial<Snapshot>][] = [
    ['one mail', { links: [mail(busy, bot)] }],
    ['an open worker', { liveWorkers: [liveRow(bot, mac, { doing: 'resting' })] }],
    ['a chat at work', { ownChats: [{ bot, mac, title: 'Home', since: NOW - 60_000 }] }],
    ['a question for the person', { items: [{ ...some.items[0], bot, mac }] }],
    ['something stuck', { stuck: [{ ...some.stuck[0], bot, mac }] }]
  ]
  for (const [what, part] of cases) {
    const html = view({ ...snap, ...part }, { quietBots: true })
    assert.deepEqual([inPicture(html).sort(), names(html)], [[bot, busy].sort(), [other]], what)
  }
})

test('the bot that worked most is the one of the graph that shows, as for the rings', () => {
  // On the Laptop the longest worked 30 minutes, on Build Box 31 hours; and a worker of an unknown bot counts for nobody.
  const base = silent(5)
  const homes = base.botHomes.map((b, i) => ({ ...b, mac: i < 2 ? 'Laptop' : 'Build Box' }))
  const [few, half, long] = homes.map((b) => b.name)
  const times = [[few, 'Laptop', 4, 0], [half, 'Laptop', 30, 0], [long, 'Build Box', 31 * 60, 0]] as const
  const snap = { ...base, botHomes: homes, workTimes: workTimes(times) }
  assert.deepEqual([inPicture(view(snap)).sort(), inPicture(view(snap, { mac: 'Laptop' })).sort()], [[half, long].sort(), [few, half].sort()])
  const unknown = { ...snap, workTimes: workTimes([...times.slice(0, 2), [null, 'Build Box', 0, 31 * 60]]) }
  assert.deepEqual(inPicture(view(unknown)).sort(), [few, half].sort())
})

test('of 36 bots 16 are quiet, ten of them with a few minutes of their own chat: 20 are in the Circle', () => {
  const base = thirtySix()
  const bots = base.botHomes.map((b) => b.name)
  const few = bots.slice(20, 30)
  const minutes = workTimes([[bots[13], 'Build Box', 60, 30 * 60], ...few.map((name, i) => [name, 'Build Box', 1 + (i % 5), 0] as const)])
  const snap = { ...base, workTimes: { ...minutes, bots: [...base.workTimes!.bots.filter((b) => b.bot !== bots[13]), ...minutes.bots] } }
  const html = view(snap, { quietBots: true })
  assert.deepEqual([inPicture(html).sort(), line(html), names(html).sort()], [bots.slice(0, 20).sort(), '16 quiet bots', bots.slice(20).sort()])
  // The details of one of them still say how long it worked, and why it has no dot.
  const picked = view(snap, { selection: { kind: 'node', id: few[3] } })
  assert.ok(picked.includes('<p class="worked">Quiet in the last 24 hours: no mail and hardly any work, so it has no place in the Circle.</p>'))
  assert.ok(picked.includes('<b>Worked 4m</b> in the last 24 hours: 4m in its own chats. All on Build Box.'))
})

test('it goes by the picked period, for the mail and for the time', () => {
  const snap = silent(4)
  const [a, b, c, d] = snap.botHomes.map((h) => h.name)
  // Nobody worked today, but one did in the days before; the mail of two is 30 hours old.
  const times = workTimes([[c, 'Build Box', 0, 0]])
  times.bots[0].in['7d'].workers = 40 * 60_000
  const past = { ...snap, links: [mail(a, b, 30 * HOUR)], workTimes: times }
  const show = (window: Window) => view(past, { window, quietBots: true })
  assert.deepEqual([inPicture(show('24h')), inPicture(show('7d')).sort(), names(show('7d'))], [[], [a, b, c].sort(), [d]])
  assert.match(show('24h'), /title="No mail, hardly any work, and nothing that needs you or is stuck in the last 24 hours\./)
  assert.match(show('7d'), /title="No mail, hardly any work, and nothing that needs you or is stuck in the last 7 days\./)
})

/** The way from each bot to the next one round the ring. */
function steps(layout: Layout, order: readonly string[]): number[] {
  const at = order.map((id) => layout.nodes.get(id)).filter((p) => p !== undefined)
  return at.map((p, i) => Math.hypot(p.x - at[(i + 1) % at.length].x, p.y - at[(i + 1) % at.length].y))
}

test('of 36 bots 20 are in the Circle: larger and further apart than all 36 in the same width, or as far in a smaller one, and no name needs a thin line', () => {
  const snap = thirtySix()
  const g = buildGraph(snap, { mac: 'all', bot: 'all', window: DAY }, NOW)
  const times = timeByBot(snap.workTimes, DAY)
  const { graph, quiet } = withoutQuiet(g, snap, times, 'all')
  assert.deepEqual([graph.nodes.length - 1, quiet.length], [20, QUIET])
  const ring = newRing(snap, NOW)
  const order = [...ring.talk, ...ring.quiet]
  for (const width of [300, 380, 456, 580, 800, 1200]) {
    const [all, some] = [g, graph].map((of) => layoutCircle(of, width, ring, times))
    const [least, now] = [all, some].map((l) => Math.min(...steps(l, order)))
    const size = (l: Layout) => l.nodes.get(order[0])!.r
    assert.ok(now > least + 1 || (some.height < all.height && now > least - 0.5), `${now} after ${least} at ${width}`)
    assert.ok(size(some) >= size(all) && some.height < all.height, `at ${width}`)
    const lines = (l: Layout) => [...l.nodes.values()].filter((p) => p.label?.leader).length
    assert.ok(lines(some) <= lines(all), `at ${width}`)
    if (width >= 456) assert.equal(lines(some), 0, `at ${width}`)
  }
  const html = view(snap)
  assert.deepEqual([inPicture(html).length, line(html), names(html)], [20, '16 quiet bots', []])
  assert.deepEqual(names(view(snap, { quietBots: true })).sort(), snap.botHomes.slice(20).map((b) => b.name).sort())
})

test('a quiet bot that gets mail comes in, and the order of the others stays; so it does when one goes quiet', () => {
  const before = thirtySix()
  const kept = keepRing(before, null, NOW)
  const order = (snap: Snapshot, ring: Ring) => inPicture(view(snap, { ring })).sort((a, b) => [...ring.talk, ...ring.quiet].indexOf(a) - [...ring.talk, ...ring.quiet].indexOf(b))
  /** The bots as they stand, clockwise from the top. */
  const round = (snap: Snapshot, ring: Ring) => {
    const times = timeByBot(snap.workTimes, DAY)
    const { graph } = withoutQuiet(buildGraph(snap, { mac: 'all', bot: 'all', window: DAY }, NOW), snap, times, 'all')
    const l = layoutCircle(graph, 800, ring, times)
    const angle = (id: string) => (Math.atan2(l.nodes.get(id)!.x - l.cx, l.cy - l.nodes.get(id)!.y) + 2 * Math.PI) % (2 * Math.PI)
    const ids = graph.nodes.map((n) => n.id).filter((id) => id !== YOU).sort((a, b) => angle(a) - angle(b))
    const at = ids.indexOf(ring.talk[0])
    return [...ids.slice(at), ...ids.slice(0, at)]
  }
  const was = round(before, kept)
  assert.deepEqual(was, order(before, kept), 'as the ring has them')
  for (const [i, quiet] of [[20, 'the first quiet one'], [28, 'one in the middle'], [35, 'the last one']] as const) {
    const bot = before.botHomes[i].name
    const after = { ...before, links: [...before.links, mail(bot, before.botHomes[3].name, 60_000)] }
    const ring = keepRing(after, kept, NOW)
    assert.equal(ring, kept, quiet)
    const now = round(after, ring)
    assert.ok(now.includes(bot) && !was.includes(bot), quiet)
    assert.deepEqual(now.filter((id) => id !== bot), was, quiet)
    // And back: what is left is the picture of before.
    assert.deepEqual(round(before, keepRing(before, ring, NOW + RING_FOR / 2)), was)
  }
})

test('nobody active: You, a sentence that says so, and the line; nobody quiet: no line at all', () => {
  const none = view(silent(5))
  assert.deepEqual([inPicture(none), line(none)], [[], '5 quiet bots'])
  assert.match(none, /<\/svg><\/div><p class="nobody">No bot was active in the last 24 hours\.<\/p><div class="quiet-line">/)
  assert.ok(picture(none).includes(`data-node="${YOU}"`))
  assert.match(view(silent(5), { window: '7d' }), /<p class="nobody">No bot was active in the last 7 days\.<\/p>/)
  // Not even a bot: the sentence is there too, and nothing to open.
  const nothing = view(silent(0))
  assert.ok(nothing.includes('class="nobody"') && line(nothing) === undefined)
  // One or two active ones among many.
  for (const active of [1, 2]) {
    const snap = silent(30)
    const html = view({ ...snap, workTimes: workTimes(snap.botHomes.slice(0, active).map((b) => [b.name, b.mac, 0, 90] as const)) })
    assert.deepEqual([inPicture(html).length, line(html)], [active, `${30 - active} quiet bots`])
    assert.ok(!html.includes('class="nobody"'))
  }
  // Everybody has something to do.
  const busy = silent(9)
  const html = view({ ...busy, workTimes: workTimes(busy.botHomes.map((b) => [b.name, b.mac, 0, 30] as const)) }, { quietBots: true })
  assert.equal(inPicture(html).length, 9)
  assert.ok(!/quiet-line|quiet-bots|nobody|\bquiet bot/.test(html.slice(html.indexOf('</svg></div>'))))
})

test('until the working time has been counted for an hour nobody is left out, as it is not known who works', () => {
  const quiet = silent(12)
  const since = (ago: number) => view({ ...quiet, workTimes: workTimes([], { since: NOW - ago }) })
  for (const html of [view({ ...quiet, workTimes: null }), since(0), since(5 * 60_000), since(HOUR - 60_000)]) assert.deepEqual([inPicture(html).length, line(html), html.includes('class="nobody"')], [12, undefined, false])
  assert.deepEqual([inPicture(since(HOUR)).length, line(since(HOUR))], [0, '12 quiet bots'])
})

test('the counts over the graph stay those of all bots, and only the Circle leaves any out', () => {
  const snap = thirtySix()
  const html = view(snap)
  const devices = devicesOf(snap, buildGraph(snap, { mac: 'all', bot: 'all', window: DAY }, NOW))
  assert.equal(devices.reduce((sum, d) => sum + d.bots, 0), 36)
  for (const d of devices) assert.ok(html.includes(`title="${d.bots} of the bots here live on ${d.mac}, quiet ones included"`), d.mac)
  // Before the change of layout and after it everything over the graph is the same, but for the menu and Explain.
  const over = (h: string) => /<span class="devices"[^]*?<span class="more">/.exec(h)![0]
  for (const layout of (Object.keys(LAYOUTS) as LayoutName[]).filter((l) => l !== 'circle')) {
    const other = view(snap, { layout, quietBots: true })
    assert.equal(inPicture(other).length, 36, layout)
    assert.ok(line(other) === undefined && !other.includes('class="quiet-bots"') && !other.includes('class="nobody"'), layout)
    assert.equal(over(other), over(html), layout)
  }
  // Explain says who is left out, for the Circle only.
  assert.match(view(snap, { explain: true }), /Quiet bots have no place in it: those without mail and with hardly any work in the period, with no open worker, no chat at work, and nothing that needs you or is stuck\. Hardly any work is less than 10 minutes, and less than 2% of the time of the bot that worked most\./)
  assert.ok(!view(snap, { explain: true, layout: 'lines' }).includes('Quiet bots have no place'))
})

test('a filter: the server and the bot that are picked count, and the picked bot itself always has its place', () => {
  const snap = thirtySix()
  for (const mac of snap.macs) {
    const mine = snap.botHomes.filter((b) => b.mac === mac).map((b) => b.name)
    const html = view(snap, { mac, quietBots: true })
    const seen = [...inPicture(html), ...names(html)]
    assert.ok(mine.every((b) => seen.includes(b)) && names(html).every((b) => mine.includes(b)), mac)
  }
  const last = snap.botHomes[35].name
  const alone = view(snap, { bot: last })
  assert.deepEqual([inPicture(alone), line(alone)], [[last], undefined])
})

test('the line opens and closes the names, is closed from the start and remembers it', () => {
  const snap = thirtySix()
  const [closed, open] = [view(snap), view(snap, { quietBots: true })]
  assert.match(closed, /<button class="quiet" data-action="quiet-bots" aria-expanded="false" title="[^"]*Show their names">16 quiet bots<svg class="icon down"/)
  assert.match(open, /<button class="quiet" data-action="quiet-bots" aria-expanded="true" aria-controls="quiet-bots" title="[^"]*Hide their names">16 quiet bots<svg class="icon down"/)
  assert.match(open, /<\/div><ul class="quiet-bots" id="quiet-bots" aria-label="Quiet bots"><li>/)
  assert.ok(!closed.includes('aria-controls="quiet-bots"') && !closed.includes('id="quiet-bots"'))
  assert.equal(picture(open), picture(closed), 'the Circle stays as it is')
  // It comes after the Circle and before the lists.
  assert.ok(closed.indexOf('</svg></div>') < closed.indexOf('quiet-line') && closed.indexOf('quiet-line') < closed.indexOf('data-section="stuck"'))
  // What the panel stores and reads again; whoever stored nothing, or something odd, has it closed.
  const stored = (ui: unknown) => normalizeUi(JSON.parse(JSON.stringify(ui)))
  assert.deepEqual([DEFAULT_UI.quietBots, normalizeUi(null).quietBots, stored({ ...DEFAULT_UI, quietBots: true }).quietBots], [false, false, true])
  const { quietBots: _, ...before } = DEFAULT_UI
  for (const old of [before, { ...before, quietBots: 'yes' }, { ...before, quietBots: 1 }]) assert.equal(stored(old).quietBots, false)
})

test('a name is a button with the colour and the name of its server, by server and then by name, and all is escaped', () => {
  const snap = thirtySix()
  const html = view(snap, { quietBots: true })
  const home = new Map(snap.botHomes.map((b) => [b.name, b.mac]))
  const rows = [...html.matchAll(/<li><button data-node="([^"]*)" aria-pressed="false" title="([^"]*)"><i class="key-dot mac-(\d)"><\/i>([^<]*)<\/button><\/li>/g)]
  assert.equal(rows.length, QUIET)
  for (const [, id, title, color, text] of rows) {
    assert.deepEqual([title, Number(color), text], [`${id} on ${home.get(id)}`, colorsOf(snap).get(home.get(id)!), id])
  }
  assert.deepEqual(rows.map((r) => r[1]), [...rows.map((r) => r[1])].sort((a, b) => snap.macs.indexOf(home.get(a)!) - snap.macs.indexOf(home.get(b)!) || byName(a, b)))
  const evil = '<img src=x onerror="alert(1)">'
  const bad = view({ ...snap, botHomes: [...snap.botHomes, { name: evil, mac: 'Laptop', id: null }] }, { quietBots: true })
  assert.ok(!bad.includes('<img') && bad.includes('data-node="&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"'))
  assert.match(PANEL_CSS, /\.quiet-bots button\[aria-pressed="true"\] \{/)
})

test('a click on a name does what one on its dot does: its details open, and the Circle does not fade', () => {
  const snap = thirtySix()
  const bot = snap.botHomes[30].name
  // The same words of the same bot, but for the line that says where it is.
  const at = { kind: 'node', id: bot } as const
  const picked = view(snap, { quietBots: true, selection: at })
  const details = (html: string) => /<section class="block pick">[^]*?<\/section>/.exec(html)![0]
  const note = '<p class="worked">Quiet in the last 24 hours: no mail and no work, so it has no place in the Circle.</p>'
  assert.ok(details(picked).includes(`<h2>${bot}</h2>`) && details(picked).includes(note))
  assert.equal(details(picked).replace(note, ''), details(view(snap, { layout: 'lines', selection: at })))
  assert.match(details(picked), new RegExp(`data-action="open-chat"[^>]*data-name="${bot}"`), 'a double click finds its chat')
  // Its name is marked, and only its.
  assert.deepEqual([...picked.matchAll(/data-node="([^"]*)" aria-pressed="true"/g)].map((m) => m[1]), [bot])
  assert.equal(picture(picked), picture(view(snap)))
  assert.ok(!picture(picked).includes('focus"'))
  // As on the page, where pointing at a name asks the same of the picture.
  assert.equal(standsOut({ nodes: inPicture(picked).map((id) => ({ id })), edges: [] }, at), null)
})

test('details that are open stay open when their bot goes quiet, and when it comes back', () => {
  const busy = thirtySix()
  const bot = busy.botHomes[15].name
  const ui: UiState = { ...DEFAULT_UI, selection: { kind: 'node', id: bot } }
  const quiet = { ...busy, workTimes: { ...busy.workTimes!, bots: busy.workTimes!.bots.filter((b) => b.bot !== bot) } }
  for (const [snap, there] of [[busy, true], [quiet, false], [busy, true]] as const) {
    assert.deepEqual(selectionAfterFilter(snap, ui, NOW), ui.selection)
    const html = view(snap, ui)
    assert.equal(inPicture(html).includes(bot), there)
    assert.ok(html.includes(`<h2>${bot}</h2>`))
    assert.equal(html.includes('so it has no place in the Circle.'), !there)
    assert.equal(line(html), there ? '16 quiet bots' : '17 quiet bots')
  }
  // Another part of the panel can ask for it too, without a change of the filters.
  assert.deepEqual(showingBot(quiet, { ...DEFAULT_UI, tab: 'devices' }, bot, NOW), { ...DEFAULT_UI, selection: ui.selection })
  assert.ok(words(view(quiet, ui)).includes('Waiting on you (0)'))
})
