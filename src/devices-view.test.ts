// The tab "Devices": what each block says, in the order of the text for a bot, and what a click does.
import { readFileSync } from 'node:fs'
import { assert, test } from 'orca/testing'
import { CROWD_NOW, crowd, learned, liveRow, readOrca, steady, usage } from '../test/crowd'
import { DEMO_NOW, demoList, demoViews } from '../test/demo'
import { nowCommand } from './devices-view'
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
      readOrca('Build Box', { usage: usage(steady(14, 100), 0.8), mostWorkers: 30 }),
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
  assert.equal(topLine(html), 'Most room: Spare Box room for 8 more, up to 14 more if slower is all right')
  assert.deepEqual(cards(html).map((c) => words(/<p class="dev-word">.*?<\/p>/.exec(c)![0])), ['room room for 8 more, up to 14 more if slower is all right limit: processors, then memory', 'busy no room at full speed, up to 2 more if slower is all right processors, load 1.5x its cores', 'full memory, 19% free'])
  const many = show(five())
  assert.deepEqual(names(many), ['Build Box', 'Laptop', LONG, 'Spare Box', 'Attic Box'])
  assert.equal(topLine(many), 'No device has room now Build Box can take up to 2 more if slower is all right · 3 of 5 devices not known')
})

test('a block: what one worker takes, load and memory of 15 minutes, the last 5 hours, its workers by bot, and no number of this moment', () => {
  const [, card] = cards(show(five()))
  const text = words(card)
  for (const part of ['Laptop just measured', 'full processors, load 2.1x its cores; memory, 10% free', 'One worker 2 cores and 8 GB start value, still learning', '2.1x its 10 cores average of 15 minutes', '6.4 of 64 GB free', 'Disk only 4% free (41 of 994 GB)', 'Usually, last 4h 28m', 'Load, by its cores 0.6x 2.1x', 'Memory in use 90% 90%', '8 open workers, 6 started in the last 15 minutes Voice Builder 6 Docs Bot 1 bot not known 1']) assert.ok(text.includes(part), `${part} in: ${text}`)
  // Both marks are on the picture, whatever the load.
  assert.deepEqual([...card.matchAll(/class="tick" style="top:([\d.]+)%">([12]x)</g)].map((m) => m[2]), ['1x', '2x'])
  // A limit that somebody set is named, and how sure the estimate is.
  const [build] = cards(show(five()))
  assert.ok(words(build).includes('1 open worker of at most 30, 0 started'))
  const known = { ...five(), macs: ['Laptop'], hosts: [readOrca('Laptop', { usage: usage(steady(4, 40), 0.5, NOW, 8, learned(90, 1.8, 3, [2, 4, 8])) })] }
  assert.ok(words(show(known)).includes('One worker about 1.8 cores and 3 GB learned from 4 days with 2 to 8 workers Load'))
  // A peak in the newest reading shows in the average only.
  const peak = { ...five(), hosts: [readOrca('Laptop', { usage: usage([...steady(4, 40), 77]) })], macs: ['Laptop'], liveWorkers: [], liveUnknown: [] }
  assert.ok(!words(show(peak)).includes('7.7x'))
})

test('a device that cannot be read has its block, with since when, what ran there and why', () => {
  const attic = cards(show(five())).at(-1)!
  const text = words(attic)
  assert.ok(text.startsWith('Attic Box measured 22m ago not known not reachable, last reached 22m ago Could not reach &lt;Attic&gt; Box'), text)
  assert.ok(text.includes('3 workers ran there when last reached Docs Bot 2 bot not known 1'))
  assert.ok(!text.includes('more'))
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
  assert.match(words(html), /What the words mean\. Room for so many more: [^]* What one worker takes is learned [^]* they decide nothing\. The plugin(&#39;|')s settings can set the most workers of a device\.$/)
})

test('one line for people with bots: the command that reads the same as text, wherever this Orca keeps it', () => {
  const command = (more: Partial<ViewInput> = {}) => /<code>(.*?)<\/code>/.exec(show(five(), {}, more))![1].replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  // Until the worker says where the file is, as the README has it.
  const readme = readFileSync(decodeURIComponent(new URL('../README.md', import.meta.url).pathname), 'utf8')
  assert.ok(readme.includes(`\n${command()}\n`), command())
  assert.equal(command(), nowCommand())
  const at = (nowFile: string) => command({ answer: { snapshot: five(), refreshing: false, error: null, nowFile } })
  assert.equal(at('/home/sam/.config/orca/plugins-data/local.bot-trace/now.txt'), "date -u; cat '/home/sam/.config/orca/plugins-data/local.bot-trace/now.txt'")
  assert.equal(at("/data/Sam's/now.txt"), "date -u; cat '/data/Sam'\\''s/now.txt'")
  const html = show(five())
  assert.ok(words(html).includes('For a bot on Laptop: the same numbers as text, to decide with.'))
  assert.ok(html.includes('data-action="copy"'))
  assert.ok(words(show({ ...five(), hosts: [] })).includes('For a bot on this computer:'))
})

test('a device without load numbers shows its memory and what it has room for', () => {
  const { readings, ...rest } = usage(steady(0, 100), 0.6, NOW, 0, learned(90, 1, 3))
  const [card] = cards(show({ ...five(), macs: ['Attic Box'], hosts: [readOrca('Attic Box', { usage: { ...rest, readings: readings.map((r) => ({ ...r, load: null })) } })], liveWorkers: [], liveUnknown: [], notReached: [] }))
  const text = words(card)
  assert.ok(text.includes('not known it does not say what its load is its memory has room for 9 more One worker about 3 GB learned from 4 days with 0 to 3 workers Memory 38 of 64 GB free'), text)
  assert.ok(!card.includes('class="hours"'), 'nothing to draw')
})

test('a server that stopped answering says so and since when; what was learned there does not look fresh', () => {
  const at = NOW - 4 * MINUTE
  const off = readOrca('Cellar Box', { ok: false, reached: false, errors: ['Could not connect'], usage: usage(steady(1, 100), 0.9, at, 0, learned(72, 1, 2, undefined, at)), readAt: { mail: at, items: at, workers: at, sessions: at, chats: at } })
  const snap: Snapshot = { ...five(), macs: ['Cellar Box', 'Laptop'], hosts: [off, readOrca('Laptop', { usage: usage(steady(14, 20), 0.6, NOW) })], liveWorkers: [], liveUnknown: [], notReached: [] }
  const html = show(snap)
  assert.deepEqual(names(html), ['Laptop', 'Cellar Box'], 'the one that is only busy comes first')
  const text = words(cards(html)[1])
  assert.ok(text.startsWith('Cellar Box measured 4m ago not known not reachable, last reached 4m ago Could not connect'), text)
  for (const part of ['One worker', 'room for', 'cores and', 'learned']) assert.ok(!text.includes(part), part)
  assert.ok(!topLine(html).includes('Cellar Box'))
})
