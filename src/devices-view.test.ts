// The tab "Devices": what each block says, in the order of the text for a bot, and what a click does.
import { assert, test } from 'orca/testing'
import { CROWD_NOW, crowd, liveRow, readOrca, steady, usage } from '../test/crowd'
import { DEMO_NOW, demoList, demoViews } from '../test/demo'
import { nowOf } from './now'
import { ALL, type Snapshot } from './snapshot'
import { DEFAULT_UI, TABS, normalizeUi, renderApp, showingBot, type UiState, type ViewInput } from './view'

const NOW = CROWD_NOW
const MINUTE = 60_000
const show = (snap: Snapshot, ui: Partial<UiState> = {}, more: Partial<ViewInput> = {}) =>
  renderApp({ answer: { snapshot: snap, refreshing: false, error: null }, busy: false, requestError: null, detail: undefined, ui: { ...DEFAULT_UI, tab: 'devices', ...ui }, now: NOW, width: 580, ...more })
/** What stands on the page, without its marks. */
const words = (html: string) => html.replace(/<title>.*?<\/title>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const cards = (html: string) => html.split('<li class="card device">').slice(1).map((c) => c.split('</li>')[0])
const names = (html: string) => cards(html).map((c) => /<h2>(.*?)<\/h2>/.exec(c)![1])
const topLine = (html: string) => words(/<p class="most-room">.*?<\/p>/.exec(html)![0])

const LONG = 'A Very Long Name For A Small Server In The Garage'
/** Five devices of every kind. */
function five(): Snapshot {
  const at = NOW - 22 * MINUTE
  return {
    ...crowd({ bots: 30 }),
    macs: ['Laptop', 'Build Box', 'Spare Box', 'Attic Box', LONG],
    hosts: [
      readOrca('Laptop', { local: true, usage: usage([...steady(6, 240), ...steady(21, 30)], 0.1), disk: { free: 41e9, total: 994e9 } }),
      readOrca('Build Box', { usage: usage(steady(14, 100)), places: 30 }),
      readOrca('Spare Box', { usage: usage([3, 3]) }),
      readOrca('Attic Box', { ok: false, reached: false, errors: ['Could not reach <Attic> Box'], usage: usage(steady(5, 60), 0.4, at), readAt: { mail: at, items: null, workers: at, sessions: at, chats: at } }),
      readOrca(LONG, { usage: null, usageError: 'unknown command' })
    ],
    liveWorkers: [...Array.from({ length: 6 }, (_, i) => liveRow('Voice Builder', 'Laptop', { dispatch: `ctx_v${i}`, began: NOW - 3 * MINUTE })), liveRow('Docs Bot', 'Build Box', { dispatch: 'ctx_d' }), liveRow('Docs Bot', 'Laptop', { dispatch: 'ctx_e' })],
    liveUnknown: [{ mac: 'Laptop', doing: null, began: null }],
    notReached: [{ mac: 'Attic Box', bot: 'Docs Bot', workers: 2 }, { mac: 'Attic Box', bot: null, workers: 1 }]
  }
}

test('the tab is the fourth, its name stands in one place, and the panel opens it again', () => {
  assert.deepEqual(Object.values(TABS), ['Graph', 'Who has the ball', 'Metrics', 'Devices'])
  const html = show(five())
  assert.equal([...html.matchAll(/role="tab"/g)].length, 4)
  assert.ok(html.includes(`data-tab="devices" aria-selected="true">${TABS.devices}</button>`))
  assert.equal(normalizeUi({ tab: 'devices' }).tab, 'devices')
  assert.equal(normalizeUi({ tab: 'toString' }).tab, 'graph')
})

test('the devices stand in the order of the text for a bot, and the first line answers at once', () => {
  const demo = demoList().snapshot!
  const html = show(demo, demoViews().devices, { now: DEMO_NOW })
  assert.deepEqual(names(html), nowOf(demo).roomForNewWorker.servers.map((s) => s.server))
  assert.equal(topLine(html), 'Most room: Spare Box 8 free places')
  assert.deepEqual(cards(html).map((c) => words(/<p class="dev-word">.*?<\/p>/.exec(c)![0])), ['room 8 free places', 'busy load 1.5x its cores', 'full no free place'])
  const many = show(five())
  assert.deepEqual(names(many), ['Build Box', 'Laptop', 'Spare Box', LONG, 'Attic Box'])
  assert.equal(topLine(many), 'No device has room now 3 of 5 devices not known')
})

test('a block: places, load and memory of 15 minutes, the last 5 hours, its workers by bot, and no number of this moment', () => {
  const [, card] = cards(show(five()))
  const text = words(card)
  for (const part of ['Laptop just measured', 'full no free place, load 2.1x its cores, 10% of the memory free', '8 of 5 places taken default number', '2.1x its 10 cores average of 15 minutes', '6.4 of 64 GB free', 'Disk only 4% free (41 of 994 GB)', 'Usually, last 4h 28m', 'Load, by its cores 0.6x 2.1x', 'Memory in use 90% 90%', '8 open workers, 6 started in the last 10 minutes Voice Builder 6 Docs Bot 1 bot not known 1']) assert.ok(text.includes(part), `${part} in: ${text}`)
  assert.equal([...card.matchAll(/<i class="on/g)].length, 8)
  assert.equal([...card.matchAll(/<i class="on over"/g)].length, 3)
  // Both marks are on the picture, whatever the load.
  assert.deepEqual([...card.matchAll(/class="tick" style="top:([\d.]+)%">([12]x)</g)].map((m) => m[2]), ['1x', '2x'])
  // A number that somebody set is not called a default, and 30 places are only counted.
  const [build] = cards(show(five()))
  assert.ok(words(build).includes('1 of 30 places taken Load'))
  assert.ok(!build.includes('class="places"'))
  // A peak in the newest reading shows in the average only.
  const peak = { ...five(), hosts: [readOrca('Laptop', { usage: usage([...steady(4, 40), 77]) })], macs: ['Laptop'], liveWorkers: [], liveUnknown: [] }
  assert.ok(!words(show(peak)).includes('7.7x'))
})

test('a device that cannot be read has its block, with since when, what ran there and why', () => {
  const attic = cards(show(five())).at(-1)!
  const text = words(attic)
  assert.ok(text.startsWith('Attic Box measured 22m ago not known not reachable, last reached 22m ago Could not reach &lt;Attic&gt; Box'), text)
  assert.ok(text.includes('3 workers ran there when last reached Docs Bot 2 bot not known 1'))
  assert.ok(!text.includes('places taken'))
  const never = { ...five(), macs: ['Attic Box'], hosts: [readOrca('Attic Box', { reached: false, usage: null, readAt: { mail: null, items: null, workers: null, sessions: null, chats: null } })], liveWorkers: [], liveUnknown: [], notReached: [] }
  assert.ok(words(cards(show(never))[0]).startsWith('Attic Box not known not reachable, since when is not known'))
  assert.equal(topLine(show(never)), 'No device has room now 1 of 1 device not known')
})

test('while nothing was measured nothing is drawn: the line has a hole', () => {
  const [a, b] = [usage(steady(4, 20), 0.5, NOW - 60 * MINUTE), usage(steady(4, 20))]
  const snap = { ...five(), macs: ['Laptop'], hosts: [readOrca('Laptop', { usage: { ...a, readings: [...a.readings, ...b.readings] } })] }
  const line = /<path class="load" d="(.*?)"/.exec(show(snap))![1]
  assert.equal(line.split('M').length - 1, 2)
  assert.ok(!/NaN|Infinity/.test(show(five())))
})

test('nothing to filter: the tab has no filter, no counts and no list of what was not read', () => {
  const html = show(five(), { bot: 'Docs Bot', mac: 'Laptop' })
  for (const part of ['class="filters"', 'class="chips', 'was not fully read', 'data-legend']) assert.ok(!html.includes(part), part)
  assert.equal(names(html).length, 5, 'the filters of the other tabs hide no device')
  assert.ok(html.includes('data-action="refresh"'))
  assert.ok(show(five(), {}, { requestError: 'no answer' }).includes('no answer'))
  // The other tabs keep theirs.
  assert.ok(show(five(), { tab: 'graph' }).includes('class="filters"'))
})

test('a click on a bot shows it on the graph, where its chat is, also when a filter would hide it', () => {
  const snap = { ...five(), links: [], botHomes: [{ name: 'Docs Bot', mac: 'Build Box', id: 'bot-1' }, { name: 'Voice Builder', mac: 'Laptop', id: 'bot-2' }] }
  assert.ok(show(snap).includes('data-show-bot="Docs Bot" data-on="Laptop"'))
  const ui: UiState = { ...DEFAULT_UI, tab: 'devices', mac: 'Build Box' }
  const kept = showingBot(snap, ui, 'Docs Bot', NOW)
  assert.deepEqual([kept.tab, kept.mac, kept.selection], ['graph', 'Build Box', { kind: 'node', id: 'Docs Bot' }])
  const freed = showingBot(snap, ui, 'Voice Builder', NOW)
  assert.deepEqual([freed.tab, freed.mac, freed.bot, freed.selection], ['graph', ALL, ALL, { kind: 'node', id: 'Voice Builder' }])
  const html = show(snap, freed)
  assert.match(html, /<div class="pick-head"><h2>Voice Builder<\/h2>.*?data-action="open-chat"/)
})

test('many bots of a device are folded away until asked for', () => {
  const snap: Snapshot = { ...five(), macs: ['Build Box'], hosts: [readOrca('Build Box')], botHomes: Array.from({ length: 12 }, (_, i) => ({ name: `Bot ${String(i + 1).padStart(2, '0')}`, mac: 'Build Box', id: null })) }
  const count = (html: string) => [...html.matchAll(/data-show-bot="Bot \d+"/g)].length
  assert.equal(count(show(snap)), 8)
  assert.ok(show(snap).includes('4 more'))
  assert.equal(count(show(snap, {}, { folds: new Set(['lives Build Box']) })), 12)
})

test('every name is escaped, and the rule stands at the end', () => {
  const evil = '<img src=x onerror=1>"'
  const snap: Snapshot = { ...five(), macs: [evil], hosts: [readOrca(evil, { errors: [evil], usageError: evil, usage: null })], botHomes: [{ name: evil, mac: evil, id: null }], liveWorkers: [liveRow(evil, evil)], liveUnknown: [], notReached: [] }
  const html = show(snap)
  assert.ok(!html.includes('<img'))
  assert.ok(html.includes('&lt;img src=x onerror=1&gt;&quot;'))
  assert.match(words(html), /What the words mean\. Full: no free place, or [^]*choose that number by\.$/)
})
