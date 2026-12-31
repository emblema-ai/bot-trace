// The list behind the badge "live", its rows in the details of a bot, the items in progress without a
// worker under them, and the two rows of the devices: they all show what the graph has.
import { assert, test } from 'orca/testing'
import { CROWD_NOW as NOW, crowd, liveRow, readOrca, workItem } from '../test/crowd'
import { colorsOf } from './device-colors'
import { buildGraph, devicesOf, type Device } from './graph'
import { LAYOUTS, type LayoutName } from './layouts'
import { deviceRows, devicesPerLine } from './live-view'
import type { LiveRow, Snapshot } from './snapshot'
import { DEFAULT_UI, normalizeUi, renderApp, type OpenState, type UiState } from './view'

const [LAPTOP, BOX, SPARE] = ['Laptop', 'Build Box', 'Spare Box']
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const LIVE: UiState['selection'] = { kind: 'live', id: '' }
const count = (html: string, needle: string) => html.split(needle).length - 1
const words = (html: string) => html.replace(/<svg[^]*?<\/svg>/g, '').replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replace(/^\||\|$/g, '')

const work = (title: string, ofEarlier = false): LiveRow['work'] => ({ title, ofEarlier, pr: null })
const job = (bot: string, mac: string, id: string, more: Partial<LiveRow> = {}) => liveRow(bot, mac, { label: `Worker ${id} · Checkout`, dispatch: `ctx_${id}`, doing: 'working', since: NOW - 12 * MINUTE, began: NOW - 90 * MINUTE, work: work(`Work ${id}`), ...more })

/**
 * Three Orcas and eight bots. Docs Bot (on Build Box) has a chat at work and three workers, one of them
 * on the laptop; Support Desk (on the laptop) a worker on Build Box; one worker is of no known bot.
 */
function scene(more: Partial<Snapshot> = {}): Snapshot {
  const base = crowd({ bots: 8, items: 3, pairs: 8 })
  const guide = workItem('Docs Bot', BOX, 41, { title: 'Write the new guide' })
  return {
    ...base,
    stuck: [],
    macs: [LAPTOP, BOX, SPARE],
    hosts: [readOrca(LAPTOP, { local: true }), readOrca(BOX), readOrca(SPARE)],
    liveWorkers: [
      job('Docs Bot', BOX, 'a1', { items: [guide, workItem('Docs Bot', BOX, 42), workItem('Docs Bot', BOX, 43, { status: 'waiting' }), workItem('Test Bench', BOX, 44)] }),
      job('Docs Bot', LAPTOP, 'a2', { items: [guide], doing: 'resting', since: NOW - 5 * MINUTE }),
      job('Docs Bot', BOX, 'a3', { doing: 'command' }),
      job('Support Desk', BOX, 'b1', { work: null, items: null, doing: null, since: null, began: null }),
      job('Release Desk', BOX, 'c1', { work: work('Check the installer', true), followUp: true, began: NOW - 38 * HOUR })
    ],
    liveUnknown: [{ mac: BOX, doing: 'working', began: null, opened: null }],
    ownChats: [{ bot: 'Docs Bot', mac: BOX, title: 'Home', since: NOW - 3 * MINUTE }, { bot: 'Roadmap Bot', mac: BOX, title: 'Plan the summer', since: null }],
    noWorker: [workItem('Docs Bot', BOX, 50, { title: 'Sort the old pages', changedAt: NOW - 20 * MINUTE }), workItem('Test Bench', BOX, 51, { title: 'Test the slow pages' })],
    ...more
  }
}

const page = (snapshot: Snapshot, ui: Partial<UiState> = {}, extra: { folds?: Set<string>; opens?: Record<string, OpenState> } = {}) =>
  renderApp({ answer: { snapshot, refreshing: false, error: null }, busy: false, requestError: null, detail: undefined, ui: { ...DEFAULT_UI, window: '7d', ...ui }, now: NOW, width: 580, ...extra })
const listOf = (html: string) => /<section class="block pick live-list"[^]*?<\/section>/.exec(html)?.[0] ?? ''
/** The rows of the live list or of a bot, apart from the items in progress under them. */
const rowsOf = (html: string) => [...html.replace(/<h3>In progress, [^]*?<\/ul>/g, '').matchAll(/<li class="live-row">[^]*?<i class="key-live( chat)?"><\/i>/g)].map((m) => (m[1] ? 'chat' : 'worker'))
const badgeOf = (html: string) => /<button class="chip m-live( zero)?" data-action="live" aria-expanded="(true|false)"([^>]*)>.*?live <b><u>×<\/u>(\d+)<\/b>/.exec(html)!
const marksOf = (html: string) => {
  const svg = /<svg[^>]* class="bt-graph[^]*?<\/svg>/.exec(html)![0]
  const more = [...svg.matchAll(/class="live-more"[^>]*>\+(\d+)</g)].reduce((n, m) => n + Number(m[1]), 0)
  return count(svg, 'class="live-ring"') + count(svg, 'class="live-dot"') + more
}
/** "Laptop 1", "Spare Box not reachable" of one of the two rows. */
const devicesIn = (html: string, name: 'Bots' | 'Workers') =>
  [...new RegExp(`<span class="dev-label">${name}</span>(.*?)(?=<span class="dev-label">|<span class="more">|$)`).exec(html)![1].matchAll(/<span class="dev-name">([^<]*)<\/span>(?:<b><u>×<\/u>(\d+)<\/b>|<span class="dev-off">([^<]*)<)/g)].map((m) => `${m[1]} ${m[2] ?? m[3]}`)

test('the badge opens the list and says whether it is open; a second press or Close shuts it', () => {
  const shut = page(scene())
  const open = page(scene(), { selection: LIVE })
  // A real button, so Enter and Space press it as well; the arrow turns with aria-expanded.
  assert.deepEqual([badgeOf(shut)[2], badgeOf(open)[2]], ['false', 'true'])
  assert.match(badgeOf(shut)[3], /title="7 live: 5 workers, 2 bot chats\. In 4 bots: [^"]*\. Open the list"/)
  assert.match(badgeOf(open)[3], / aria-controls="live-list" title="[^"]*\. Close the list"/)
  assert.match(open, /live <b><u>×<\/u>7<\/b><svg class="icon down"/)
  assert.equal(listOf(shut), '')
  const list = listOf(open)
  assert.match(list, /<section class="block pick live-list" id="live-list"><div class="pick-head"><h2>Live 7<\/h2><span class="muted">5 workers, 2 bot chats<\/span><button class="btn ghost" data-action="live" data-close title="Close">Close<\/button>/)
  // It opens where the details of a bot do, in place of the lists under the graph, and dims no bot.
  assert.ok(shut.includes('data-section="waiting"') && !open.includes('data-section='))
  assert.ok(!/class="bt-graph[^"]* focus"/.test(open))
  // It stays open over a restart, and with nothing live it says so.
  assert.deepEqual(normalizeUi(JSON.parse(JSON.stringify({ selection: LIVE }))).selection, LIVE)
  const none = page(scene({ liveWorkers: [], ownChats: [], liveUnknown: [], noWorker: [] }), { selection: LIVE })
  assert.match(listOf(none), /<h2>Live 0<\/h2>[^]*No worker is live, and no chat of a bot works\./)
})

test('the badge, the rows and the marks under the bots are one number, under every filter and in every layout', () => {
  const full = crowd({ bots: 12, items: 9, pairs: 14, full: true })
  const seen = new Set<number>()
  for (const snap of [scene(), full, crowd({ bots: 24, items: 5 })])
    for (const mac of ['all', ...snap.macs])
      for (const bot of ['all', ...snap.bots.slice(0, 9)])
        for (const window of ['24h', '7d'] as const) {
          const html = page(snap, { mac, bot, window, selection: LIVE })
          const where = `${mac}, ${bot}, ${window}`
          const n = Number(badgeOf(html)[4])
          const rows = rowsOf(listOf(html))
          assert.equal(rows.length, n, where)
          assert.equal(marksOf(html), n, where)
          assert.ok(listOf(html).includes(`<h2>Live ${n}</h2>`), where)
          // The numbers of its two blocks add up to it too.
          assert.equal([...listOf(html).matchAll(/<h3 class="live-head">[^<]*\((\d+)\)</g)].reduce((sum, m) => sum + Number(m[1]), 0), n, where)
          seen.add(n)
        }
  assert.ok(seen.has(0) && seen.size > 6)
  for (const layout of Object.keys(LAYOUTS) as LayoutName[]) assert.equal(marksOf(page(scene(), { layout, selection: LIVE })), 7, layout)
})

/** The rows of a list or of the details of a bot in words, without the items in progress under them. */
const rowWords = (html: string) => [...html.replace(/<h3>In progress, [^]*?<\/ul>/g, '').matchAll(/<li class="live-row">([^]*?)<\/li>/g)].map((m) => words(m[1]))

test('one list over all bots, the worker that is open for the longest first, then the chats of the bots', () => {
  const list = listOf(page(scene(), { selection: LIVE }))
  assert.deepEqual([...list.matchAll(/<h3 class="live-head">([^<]*)<span title="([^"]*)">([^<]*)<\/span><\/h3>/g)].map((m) => [m[1], m[3]]), [['Workers (5)', 'open for'], ['Bot chats at work (2)', 'working for']])
  assert.match(list, /title="Since the session of the worker first started, with all its follow-ups\. How much of that time it worked is not known\."/)
  assert.ok(!/time worked|consuming/i.test(list))
  assert.deepEqual(rowWords(list), [
    'Follow-up of Check the installer|1d 14h|Release Desk| · |no item| · |working| for 12m',
    // The item is what the eye meets first; the worker's own title, which stays that of its first job, is below.
    'Write the new guide |#41|Worker: Work a1|1h 30m|Docs Bot| · |working| for 12m|+3 more items',
    'Write the new guide |#41|Worker: Work a2|1h 30m|Docs Bot| · |at rest| for 5m| · on Laptop',
    'Work a3|1h 30m|Docs Bot| · |no item| · |waits for its own command| for 12m',
    // Of this one nothing is known but that it is open.
    'Worker b1 · Checkout|–|Support Desk| · |item not known| · |state not known| · on Build Box',
    'Home chat|3m|Docs Bot',
    'Chat &quot;Plan the summer&quot;|–|Roadmap Bot'
  ])
  // By the pointer the time it began, on the day it was.
  assert.match(list, /title="Open, with its follow-ups, since 12-13 02:00 UTC">1d 14h</)
  assert.match(list, /title="Open since 14:30 UTC">1h 30m</)
})

test('the name of a bot in a row has the colour of the server it lives on, and shows the bot on the graph', () => {
  const list = listOf(page(scene(), { selection: LIVE }))
  const names = [...list.matchAll(/<button class="live-who" data-show-bot="([^"]*)" title="([^"]*)"><i class="key-dot (mac-\d)"><\/i>([^<]*)<\/button>/g)].map((m) => m.slice(1))
  assert.equal(names.length, 7)
  const colors = colorsOf(scene())
  assert.deepEqual(names[0], ['Release Desk', 'Show Release Desk on the graph. It lives on Build Box', `mac-${colors.get(BOX)}`, 'Release Desk'])
  assert.deepEqual(names[4], ['Support Desk', 'Show Support Desk on the graph. It lives on Laptop', `mac-${colors.get(LAPTOP)}`, 'Support Desk'], 'its worker runs on Build Box')
  // It is no part of the button that opens the item, and the words beside it open what the row opens.
  for (const [, inner] of list.matchAll(/<button class="live-open"[^>]*>([^]*?)<\/button>/g)) assert.ok(!inner.includes('<button'))
  assert.match(list, /<div class="live-facts meta" data-action="open-item" data-key="Build Box:41" data-row="row ctx_a1"><button class="live-who"/)
})

test('equal times keep one order whatever order they are read in, and one that is not known is last', () => {
  const rows = [job('Docs Bot', BOX, 'e2'), job('Release Desk', BOX, 'e1'), job('Docs Bot', BOX, 'e1'), job('Docs Bot', LAPTOP, 'x', { began: null }), job('Zoo', BOX, 'y', { began: NOW - 91 * MINUTE }), job('Docs Bot', BOX, 'z', { began: NOW - 30_000 })]
  const order = (liveWorkers: LiveRow[]) => [...listOf(page(scene({ liveWorkers, ownChats: [], botHomes: [...scene().botHomes, { name: 'Zoo', mac: BOX, id: null }] }), { selection: LIVE })).matchAll(/class="live-title">([^<]*)<[^]*?class="live-for"[^>]*>([^<]*)<[^]*?data-show-bot="([^"]*)"/g)].map((m) => `${m[1]} ${m[3]} ${m[2]}`)
  const want = ['Work y Zoo 1h 31m', 'Work e1 Docs Bot 1h 30m', 'Work e2 Docs Bot 1h 30m', 'Work e1 Release Desk 1h 30m', 'Work z Docs Bot &lt;1m', 'Work x Docs Bot –']
  assert.deepEqual(order(rows), want)
  assert.deepEqual(order([...rows].reverse()), want)
  assert.deepEqual(order([rows[3], rows[0], rows[5], rows[2], rows[4], rows[1]]), want)
})

test('with a filter the list has the same order inside what is left', () => {
  const all = rowWords(listOf(page(scene(), { selection: LIVE })))
  for (const ui of [{ bot: 'Docs Bot' }, { mac: BOX }, { mac: LAPTOP }, { bot: 'Docs Bot', mac: BOX }]) {
    const some = rowWords(listOf(page(scene(), { selection: LIVE, ...ui })))
    assert.ok(some.length > 0 && some.length <= all.length)
    assert.deepEqual(some, all.filter((row) => some.includes(row)), JSON.stringify(ui))
  }
})

test('a row opens the item, or else the chat of the bot; the other items of a worker open too', () => {
  const list = listOf(page(scene(), { selection: LIVE }))
  const buttons = (html: string) => [...html.matchAll(/<button class="live-open(?: small)?" data-action="([\w-]+)" data-key="([^"]*)"(?: data-row="([^"]*)")?/g)].map((m) => m.slice(1))
  const rows = buttons(list)
  assert.deepEqual(rows.filter(([action]) => action === 'open-item').map((r) => r[1]), [`${BOX}:41`, `${BOX}:41`, `${BOX}:50`, `${BOX}:51`])
  assert.equal(rows.filter(([action]) => action === 'open-chat').length, 5)
  // Two rows open one item, so each has a name of its own: only the pressed one says "Opening…".
  assert.equal(new Set(rows.map(([, key, row]) => row ?? key)).size, rows.length)
  assert.match(list, /data-server="Laptop" data-name="Support Desk" title="Show Support Desk and its Home chat in Orca"/)
  const opening = listOf(page(scene(), { selection: LIVE }, { opens: { 'row ctx_a1': { state: 'opening' }, 'row ctx_a2': { state: 'failed', error: 'timed out' } } }))
  assert.equal(count(opening, 'Opening…'), 1)
  assert.match(opening, /data-row="row ctx_a1"[^>]* disabled>/)
  assert.ok(opening.includes('Could not open the item: timed out'))

  // By the pointer all the titles are there at once, and unfolded each has its button.
  assert.match(list, /<button class="quiet" data-action="fold" data-key="more row ctx_a1" title="#42 Item 42\n#43 Item 43\n#44 Item 44" aria-expanded="false">\+3 more items/)
  const unfolded = listOf(page(scene(), { selection: LIVE }, { folds: new Set(['more row ctx_a1']) }))
  assert.deepEqual(buttons(unfolded).map((r) => r[1]).filter((k) => /:4[2-4]$/.test(k)), [`${BOX}:42`, `${BOX}:43`, `${BOX}:44`])
  assert.match(unfolded, /Item 43 <span class="item-num">#43<\/span> <span class="live-tag">waiting<\/span>/)
  assert.match(unfolded, /Item 44 <span class="item-num">#44<\/span> <span class="live-tag">of Test Bench<\/span>/)
  assert.equal(rowsOf(unfolded).length, 7, 'more items are no more rows')
  // Without the id of its bot nothing can be opened, and the row is no button.
  const snap = scene()
  const bare = listOf(page({ ...snap, botHomes: snap.botHomes.map((b) => ({ ...b, id: null })), liveWorkers: snap.liveWorkers.slice(2, 3), noWorker: [], ownChats: [] }, { selection: LIVE }))
  assert.match(bare, /<li class="live-row"><div class="live-main"><div class="live-open">/)
})

test('one worker with four items is one row, one item with two workers two, an item without a worker none', () => {
  const shared = workItem('Docs Bot', BOX, 7)
  const number = (part: Partial<Snapshot>) => {
    const html = page(scene({ liveWorkers: [], ownChats: [], liveUnknown: [], noWorker: [], ...part }), { selection: LIVE })
    return [Number(badgeOf(html)[4]), rowsOf(listOf(html)).length, marksOf(html), count(listOf(html), '<h3>In progress, no worker')]
  }
  assert.deepEqual(number({ liveWorkers: [job('Docs Bot', BOX, 'a', { items: [1, 2, 3, 4].map((n) => workItem('Docs Bot', BOX, n)) })] }), [1, 1, 1, 0])
  assert.deepEqual(number({ liveWorkers: [job('Docs Bot', BOX, 'a', { items: [shared] }), job('Docs Bot', BOX, 'b', { items: [shared] })] }), [2, 2, 2, 0])
  assert.deepEqual(number({ noWorker: [shared] }), [0, 0, 0, 1])
  assert.deepEqual(number({ liveWorkers: [job('Docs Bot', LAPTOP, 'a')] }), [1, 1, 1, 0], 'on another Orca than its bot')
})

test('items in progress without a worker have a block of their own, which follows the filters and counts nowhere', () => {
  const list = listOf(page(scene(), { selection: LIVE }))
  const block = (html: string) => /<h3>In progress, no worker \((\d+)\)<\/h3>([^]*?<\/ul>)/.exec(html)
  assert.equal(block(list)![1], '2')
  assert.deepEqual([...block(list)![2].matchAll(/<li class="live-row">([^]*?)<\/li>/g)].map((m) => words(m[1])), [
    // Its chat works, so nobody may read "no worker" as "nobody works on it".
    "Sort the old pages |#50|Docs Bot| · |changed 20m ago| · the bot&#39;s chat is working",
    'Test the slow pages |#51|Test Bench| · |changed 51m ago'
  ])
  assert.ok(list.indexOf('In progress, no worker') > list.lastIndexOf('class="live-who"'), 'under the rows')
  assert.ok(!/key-live/.test(block(list)![2]) && !/stuck|red|#ef4444/i.test(block(list)![2]))
  assert.match(list, /The bot may still work on them itself\./)
  // Under the filters: the bots that show. With none there is no block at all.
  assert.equal(block(listOf(page(scene(), { selection: LIVE, bot: 'Test Bench' })))?.[1], block(listOf(page(scene({ ownChats: [] }), { selection: LIVE, bot: 'Test Bench' })))?.[1])
  assert.equal(block(listOf(page(scene({ links: [] }), { selection: LIVE, bot: 'Test Bench' })))![1], '1')
  assert.equal(block(listOf(page(scene({ links: [] }), { selection: LIVE, mac: LAPTOP }))), null)
  assert.ok(!page(scene({ noWorker: [] }), { selection: LIVE }).includes('In progress, no worker'))
  // In the details of a bot under its live workers, without its name.
  const docs = page(scene(), { selection: { kind: 'node', id: 'Docs Bot' } })
  assert.match(docs, /<h3 class="live-head">Live workers \(3\)<[^]*<h3>In progress, no worker \(1\)<\/h3>[^]*<h3>Traces in/)
  assert.equal(words(/<li class="live-row">([^]*?)<\/li>/.exec(block(docs)![2])![1]), 'Sort the old pages |#50|changed 20m ago| · the bot&#39;s chat is working')
  assert.ok(!page(scene(), { selection: { kind: 'node', id: 'Release Desk' } }).includes('In progress, no worker'))
})

test('the details of a bot have the rows of the list in the same order, without its name', () => {
  const list = rowWords(listOf(page(scene(), { selection: LIVE })))
  const details = page(scene(), { selection: { kind: 'node', id: 'Docs Bot' } })
  assert.deepEqual(rowWords(details), list.filter((row) => row.includes('|Docs Bot')).map((row) => row.replace(/\|Docs Bot(\| · \|)?/, (_, more) => (more ? '|' : ''))))
  assert.match(details, /<h3 class="live-head">Live workers \(3\)<[^]*<h3 class="live-head">Own chats at work \(1\)</)
  assert.ok(!details.includes('class="live-who"'))
  assert.match(page(scene(), { selection: { kind: 'node', id: 'Roadmap Bot' } }), /<h3>Live workers \(0\)<\/h3><p class="muted">No live worker\.<\/p><h3 class="live-head">Own chats at work \(1\)</)
})

test('a device that cannot be read: its workers do not count, and the panel says so in place of a zero', () => {
  const away = scene({
    hosts: [readOrca(LAPTOP, { local: true, reached: false, ok: false }), readOrca(BOX), readOrca(SPARE)],
    liveWorkers: scene().liveWorkers.filter((w) => w.mac !== LAPTOP),
    notReached: [{ mac: LAPTOP, bot: 'Docs Bot', workers: 1 }, { mac: LAPTOP, bot: null, workers: 2 }],
    workerUnseen: [{ ...workItem('Docs Bot', BOX, 41, { title: 'Write the new guide' }), on: LAPTOP }, { ...workItem('Docs Bot', BOX, 60), on: null }]
  })
  const html = page(away, { selection: LIVE })
  assert.equal(Number(badgeOf(html)[4]), 6)
  assert.deepEqual(devicesIn(html, 'Workers'), ['Laptop not reachable', 'Build Box 5', 'Spare Box 0'])
  assert.deepEqual(devicesIn(html, 'Bots'), ['Laptop 1', 'Build Box 7', 'Spare Box 0'], 'where the bots live is known')
  const list = listOf(html)
  assert.ok(list.includes('Laptop is not reachable, so 3 workers that ran there when last heard of are not counted: Docs Bot 1, bot unknown 2.'), list)
  // Their items are not called without a worker.
  assert.match(list, /<h3>In progress, worker can&#39;t be seen \(2\)<\/h3>/)
  assert.ok(list.includes('its worker runs on Laptop, which is not reachable') && list.includes('its worker began after the workers were read'))
  const details = page(away, { selection: { kind: 'node', id: 'Docs Bot' } })
  assert.ok(details.includes('Laptop is not reachable, so 1 worker that ran there when last heard of is not counted.'))
  assert.ok(!page(away, { selection: { kind: 'node', id: 'Release Desk' } }).includes('not reachable, so'))
})

test('Bots counts by where a bot lives, Workers by where a worker runs, one of no known bot too', () => {
  const html = page(scene(), { selection: LIVE, explain: true })
  assert.deepEqual(devicesIn(html, 'Bots'), ['Laptop 1', 'Build Box 7', 'Spare Box 0'])
  assert.deepEqual(devicesIn(html, 'Workers'), ['Laptop 1', 'Build Box 5', 'Spare Box 0'])
  // 6 workers on the devices are the 5 of the number live, and the one of an unknown bot, which both places say.
  assert.ok(listOf(html).includes('1 more live worker is of a bot that is not known (Build Box 1). The row Workers counts it, the number live does not.'))
  assert.match(html, /1 worker in it is of a bot that is not known, so it has no dot on the graph and is not in the number live\./)
  assert.ok(!page(scene({ liveUnknown: [] }), { selection: LIVE, explain: true }).includes('that is not known'))
  // A free device is what the owner looks for: its zero is as bright as the rest, but not among the bots.
  assert.match(html, /<span class="dev"[^>]* title="0 live workers on Spare Box">/)
  assert.match(html, /<span class="dev zero"[^>]* title="0 of the bots here live on Spare Box, quiet ones included">/)
  assert.match(html, /title="5 live workers on Build Box: 3 working, 1 waiting, 1 of a state not known\. The bot of 1 is not known"/)
  assert.match(html, /aria-label="1 worker on Laptop, 5 workers on Build Box"/)
  // A device has one colour in both rows, in the list and on the graph.
  const colors = [...colorsOf(scene())]
  assert.equal(new Set(colors.map(([, i]) => i)).size, 3)
  for (const [mac, i] of colors) assert.equal(count(html, `<i class="key-dot mac-${i}"></i><span class="dev-name">${mac}</span>`), 2, mac)
})

test('a picked server leaves the workers of every device; a picked bot leaves only its own', () => {
  const workers = (ui: Partial<UiState>) => devicesIn(page(scene(), ui), 'Workers')
  for (const mac of [LAPTOP, BOX, SPARE]) assert.deepEqual(workers({ mac }), ['Laptop 1', 'Build Box 5', 'Spare Box 0'], mac)
  assert.deepEqual(workers({ bot: 'Docs Bot' }), ['Laptop 1', 'Build Box 2', 'Spare Box 0'])
  assert.deepEqual(workers({ bot: 'Support Desk' }), ['Laptop 0', 'Build Box 1', 'Spare Box 0'])
  // With no filter, and with a bot, the row is the workers among the marks on the graph and those of no known bot.
  for (const bot of ['all', ...scene().bots]) {
    const snap = scene()
    const devices = devicesOf(snap, buildGraph(snap, { mac: 'all', bot, window: '7d' }, NOW), bot)
    const all = devices.reduce((sum, d) => sum + d.workers!.all, 0)
    assert.equal(all, snap.liveWorkers.filter((w) => bot === 'all' || w.bot === bot).length + (bot === 'all' ? 1 : 0), bot)
  }
})

test('the two rows take one line each for three devices at 580 px, and five wrap into even lines', () => {
  const device = (mac: string, index: number, n: number): Device => ({ mac, index, bots: n, workers: { all: n, unknownBot: 0, doing: [] } })
  const three = ['The big Mac in the back office', 'Laptop of the design team', 'Build Box number two'].map((mac, i) => device(mac, i, 11 + i))
  const per = (devices: Device[], width: number) => devicesPerLine(devices, width).per
  assert.equal(per(three, 580 - 24), 3)
  assert.equal(per(three.map((d, i) => (i === 1 ? { ...d, workers: null } : d)), 580 - 24), 3, 'one of them not reachable')
  const five = [...three, device('Mac by the window', 3, 4), device('Spare Box', 4, 0)]
  assert.equal(per(five, 580 - 24), 3)
  assert.equal(per(five, 1000), 5)
  assert.ok(per(five, 300) <= 2)
  for (const width of [280, 416, 556, 900]) {
    const html = deviceRows(five, width)
    // Both rows have every device in the same column, so that one stands under the other.
    const columns = [...html.matchAll(/<span class="dev[^"]*" style="grid-column:(\d+)"/g)].map((m) => Number(m[1]))
    assert.equal(columns.length, 10)
    assert.deepEqual(columns.slice(0, 5), columns.slice(5), String(width))
  }
  assert.equal(deviceRows([], 580), '')
})

test('names and titles are escaped in the list, in its folds and in the rows of the devices', () => {
  const evil = '<img src=x onerror="alert(1)">'
  const bad = scene({
    macs: [LAPTOP, BOX, evil],
    hosts: [readOrca(LAPTOP), readOrca(BOX), readOrca(evil, { reached: false })],
    liveWorkers: [
      job('Docs Bot', evil, evil, { work: work(evil), items: [workItem('Docs Bot', BOX, 1, { title: evil }), workItem(evil, evil, 2, { title: evil, status: evil })] }),
      job(evil, evil, 'x', { label: evil, work: null })
    ],
    ownChats: [{ bot: 'Docs Bot', mac: BOX, title: evil, since: NOW }],
    noWorker: [workItem('Docs Bot', BOX, 3, { title: evil })],
    workerUnseen: [{ ...workItem('Docs Bot', BOX, 4, { title: evil }), on: evil }],
    notReached: [{ mac: evil, bot: evil, workers: 1 }]
  })
  const folds = new Set([`more row ctx_${evil}`])
  for (const selection of [LIVE, { kind: 'node', id: 'Docs Bot' }] as const) {
    const html = page(bad, { selection, explain: true }, { folds })
    assert.ok(!html.includes('<img'), selection.kind)
    assert.ok(count(html, '&lt;img src=x') > 8)
  }
})
