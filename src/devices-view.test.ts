// The tab "Devices": which device is in the card and what it says, the small lines in the order of the text
// for a bot, the details, and what a click does.
import { readFileSync } from 'node:fs'
import { assert, test } from 'orca/testing'
import { CROWD_NOW, crowd, learned, liveRow, readOrca, steady, tells, usage } from '../test/crowd'
import { DEMO_NOW, demoList, demoViews } from '../test/demo'
import { DEVICES_CSS, DEVICE_FOLDS, nowCommand } from './devices-view'
import { nowOf, nowText } from './now'
import { RULE } from './room'
import { ALL, type Snapshot } from './snapshot'
import { DEFAULT_UI, TABS, normalizeUi, renderApp, showingBot, type UiState, type ViewInput } from './view'

const NOW = CROWD_NOW
const MINUTE = 60_000
const show = (snap: Snapshot, ui: Partial<UiState> = {}, more: Partial<ViewInput> = {}) =>
  renderApp({ answer: { snapshot: snap, refreshing: false, error: null }, busy: false, requestError: null, detail: undefined, ui: { ...DEFAULT_UI, tab: 'devices', ...ui }, now: NOW, width: 580, ...more })
/** What stands on the page, without its marks. */
const words = (html: string) => html.replace(/<title>.*?<\/title>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const has = (html: string, ...parts: string[]) => parts.forEach((part) => assert.ok(html.includes(part), `${part} in: ${html}`))
const between = (html: string, from: string, to: string) => (html.includes(from) ? html.slice(html.indexOf(from)).split(to)[0] : '')
const card = (html: string) => words(between(html, '<section class="spot tone', '</section>'))
const details = (html: string) => between(html, '<section class="spot-details"', '</section>')
const lines = (html: string) => between(html, '<ul class="minis">', '</ul>').split('<li>').slice(1).map(words)
const names = (html: string) => [...html.matchAll(/data-spot [^>]*>(.*?)<\/h2>|data-device="(.*?)"/g)].map((m) => m[1] ?? m[2])
const open = (...which: (keyof typeof DEVICE_FOLDS)[]) => ({ folds: new Set(which.map((w) => DEVICE_FOLDS[w])) })

const LONG = 'A Very Long Name For A Small Server In The Garage'
/** Five devices of every kind. */
function five(): Snapshot {
  const at = NOW - 22 * MINUTE
  return {
    ...crowd({ bots: 30 }),
    macs: ['Laptop', 'Build Box', 'Spare Box', 'Attic Box', LONG],
    hosts: [
      readOrca('Laptop', { local: true, usage: usage([...steady(6, 240), ...steady(21, 30)], 0.1, NOW, 0, [], 0.87), disk: { free: 41e9, total: 994e9 } }),
      readOrca('Build Box', { usage: usage(steady(14, 100), 0.8), mostWorkers: 30 }),
      readOrca('Spare Box', { usage: usage([3]) }),
      readOrca('Attic Box', { ok: false, reached: false, errors: ['Could not reach <Attic> Box'], usage: usage(steady(5, 60), 0.4, at), readAt: { mail: at, items: null, workers: at, sessions: at, chats: at } }),
      readOrca(LONG, { usage: null, usageError: 'unknown command' })
    ],
    liveWorkers: [...Array.from({ length: 6 }, (_, i) => liveRow('Voice Builder', 'Laptop', { dispatch: `ctx_v${i}`, began: NOW - 3 * MINUTE })), liveRow('Docs Bot', 'Build Box', { dispatch: 'ctx_d' }), liveRow('Docs Bot', 'Laptop', { dispatch: 'ctx_e' })],
    liveUnknown: [{ mac: 'Laptop', doing: null, began: null, opened: null }],
    notReached: [{ mac: 'Attic Box', bot: 'Docs Bot', workers: 2 }, { mac: 'Attic Box', bot: null, workers: 1 }]
  }
}

type Host = Snapshot['hosts'][number]
/** Only these devices, and no worker unless `more` says so. */
const only = (hosts: Host[], more: Partial<Snapshot> = {}): Snapshot => ({ ...five(), macs: hosts.map((h) => h.mac), hosts, liveWorkers: [], liveUnknown: [], notReached: [], ...more })
// Each has Bot Trace, which tells that its processors are over 85% busy: so its load is what decides.
const free = (mac: string, more: Partial<Host> = {}) => tells(readOrca(mac, { usage: usage(steady(2, 100), 0.8), ...more }), 0.9)
const busy = (mac: string, more: Partial<Host> = {}) => tells(readOrca(mac, { usage: usage(steady(14, 100), 0.8), ...more }), 0.9)
const full = (mac: string, more: Partial<Host> = {}) => tells(readOrca(mac, { usage: usage(steady(24, 100), 0.8), ...more }), 0.9)
const away = (mac: string, minutes: number, more: Partial<Host> = {}) => {
  const at = NOW - minutes * MINUTE
  return readOrca(mac, { ok: false, reached: false, errors: ['Could not connect'], usage: usage(steady(1, 100), 0.9, at, 0, learned(72, 1, 2, undefined, at)), readAt: { mail: at, items: at, workers: at, sessions: at, chats: at }, ...more })
}
/** A device whose first readings came each minute, the last one just now. */
const young = (mac: string, readings: number, every = MINUTE) => {
  const u = usage(steady(4, 2 * readings))
  return readOrca(mac, { usage: { ...u, readings: u.readings.map((r, i) => ({ ...r, at: NOW - (readings - 1 - i) * every })) } })
}

test('the tab has its name in one place, and the panel opens it again', () => {
  const html = show(five())
  assert.equal([...html.matchAll(/role="tab"/g)].length, 5)
  assert.match(html, new RegExp(`data-tab="devices" aria-selected="true"[^>]*>${TABS.devices}</button>`))
  assert.equal(normalizeUi({ tab: 'devices' }).tab, 'devices')
  assert.equal(normalizeUi({ tab: 'toString' }).tab, 'graph')
})

test('the card has the device that should take the next worker, and the lines the others, in the order of the text for a bot', () => {
  const demo = demoList().snapshot!
  const html = show(demo, demoViews().devices, { now: DEMO_NOW })
  assert.deepEqual(names(html), nowOf(demo).roomForNewWorker.servers.map((s) => s.server))
  assert.equal(card(html), 'Start the next worker on Spare Box 36% busy with one more worker by its memory Room for 8 more at full speed No workers there now Details')
  assert.deepEqual(lines(html), ['Laptop 2 more if slower: processors, 81% busy 101%', 'Build Box full: memory, 19% free 103%'])
  // What the numbers of the lines are stands once above them, and nowhere where none has one.
  assert.equal(words(between(html, '<div class="dev-sub">', '</div>')), 'Other devices busy with one more')
  assert.equal(words(between(show(only([free('Laptop'), away('Spare Box', 9)])), '<div class="dev-sub">', '</div>')), 'Other devices')
  const many = show(five())
  assert.deepEqual(names(many), ['Build Box', 'Laptop', LONG, 'Spare Box', 'Attic Box'])
  assert.deepEqual(lines(many), ['Laptop full: processors, load 2.1x its cores; memory, 10% free disk nearly full 390%', `${LONG} cannot be measured not known`, 'Spare Box still measuring not known', 'Attic Box not reachable, last answer 22m ago not known'])
})

test('the line above the name says why this one is in the card, and claims nothing of a device nobody can tell of', () => {
  const lead = (...hosts: Host[]) => words(/<p class="spot-lead">.*?<\/p>/.exec(show(only(hosts)))![0])
  assert.equal(lead(busy('Laptop'), free('Spare Box')), 'Start the next worker on')
  assert.equal(lead(busy('Laptop'), full('Spare Box')), 'No device is free. If slower is fine:')
  assert.equal(lead(busy('Laptop'), away('Spare Box', 9)), 'No device is known to be free. If slower is fine:')
  assert.equal(lead(full('Laptop'), full('Spare Box')), 'No device has room now. The least busy:')
  assert.equal(lead(full('Laptop'), away('Spare Box', 9)), 'No device is known to have room. The least busy:')
  // The least busy one is full by its memory, and the other one still has room if slower.
  assert.equal(lead(busy('Laptop'), free('Spare Box', { usage: usage(steady(2, 100), 0.2) })), 'No device is free. The least busy:')
  // Of one that has all the workers it may have, and was never measured, nobody knows how busy it is.
  assert.equal(lead(readOrca('Laptop', { usage: null, mostWorkers: 0 }), away('Spare Box', 9)), 'No device is known to have room')
  assert.equal(lead(full('Laptop')), 'No room for another worker on')
  assert.equal(lead(away('Laptop', 9), away('Spare Box', 9)), 'No device is known to have room')
  assert.match(card(show(only([full('Laptop')]))), /Laptop 260% busy with one more worker by its load Full: processors, load 2\.4x its cores No workers there now Details$/)
  // One more or many: the same words.
  assert.match(card(show(only([readOrca('Laptop', { usage: usage(steady(7, 100), 0.8) })]))), / 90% .* Room for 1 more at full speed /)
  assert.match(card(show(only([free('Laptop', { usage: usage(steady(0.1, 100), 0.9, NOW, 0, learned(100, 0.5, 1)) })]))), / Room for 19 more at full speed /)
})

test('while nothing is known yet, the card says that it is still measuring and about when the first number comes', () => {
  assert.equal(card(show(only([young('Laptop', 1)]))), 'Still measuring Laptop ? not known First number in about 1 minute No workers there now Details')
  assert.ok(card(show(only([readOrca('Laptop', { usage: null })]))).includes('in about 2 minutes No'))
  // Two readings are enough. After a gap the next one comes in 2 minutes, and until then the old ones say nothing.
  assert.ok(card(show(only([young('Laptop', 2)]))).startsWith('Start the next worker on Laptop'))
  assert.ok(card(show(only([young('Laptop', 3, 6 * MINUTE)]))).includes('in about 2 minutes No'))
  // It is in the card also where another one, that nobody can tell of, comes before it by its name.
  const html = show(only([readOrca('Attic Box', { usage: null, usageError: 'unknown command' }), young('Laptop', 1)]))
  assert.deepEqual(names(html), ['Laptop', 'Attic Box'])
  assert.ok(!words(html).includes('No device is free'))
  // Of two, the one whose number comes first.
  assert.deepEqual(names(show(only([readOrca('Laptop', { usage: null }), young('Spare Box', 1)]))), ['Spare Box', 'Laptop'])
  // One that is only looked at says all of it in one line, and it takes nobody's place who is known.
  const beside = only([busy('Laptop'), young('Attic Box', 1)])
  assert.ok(card(show(beside)).includes('Laptop'))
  assert.equal(card(show(beside, {}, { device: 'Attic Box' })), 'You are looking at Attic Box ? not known Still measuring, first number in about 1 minute No workers there now Details')
})

test('what is wrong is seen without a click, in the card and in the small line', () => {
  const wrong: [Host, string, string][] = [
    [away('Laptop', 22), 'Not reachable, last answer 22m ago', 'not reachable, last answer 22m ago'],
    [readOrca('Laptop', { reached: false, usage: null, readAt: { mail: null, items: null, workers: null, sessions: null, chats: null } }), 'Not reachable, no answer yet', 'not reachable, no answer yet'],
    [readOrca('Laptop', { usage: usage(steady(2, 100), 0.8, NOW - 22 * MINUTE) }), 'Last measured 22m ago', 'last measured 22m ago'],
    [readOrca('Laptop', { usage: null, usageError: 'unknown command' }), 'Cannot be measured', 'cannot be measured']
  ]
  for (const [host, inCard, inLine] of wrong) {
    const picked = show(only([host, free('Spare Box')]), {}, { device: 'Laptop' })
    has(card(picked), inCard)
    const [line] = lines(show(only([host, free('Spare Box', { usage: usage(steady(1, 100), 0.9) })])))
    has(line, inLine)
    assert.match(between(picked, 'class="spot-fits"', '</p>'), /class="icon warn"/)
  }
  // Nothing wrong, nothing said: also not that it was measured just now.
  assert.ok(!show(only([free('Laptop'), busy('Spare Box')])).includes('class="icon warn"'))
  assert.ok(!/measured (now|\d)|just measured/.test(words(show(five()))))
})

test('a disk short of space stands apart from the state and its reason, and one with space only in the details', () => {
  const snap = (gb: number, more: Partial<Host> = {}) => only([full('Laptop', { disk: { free: gb * 1e9, total: 995e9 }, ...more }), free('Spare Box')])
  const low = show(snap(18), {}, { device: 'Laptop' })
  // The card is the same with it and without it: the reason, and nothing of the disk.
  assert.equal(card(low), 'You are looking at Laptop 260% busy with one more worker by its load Full: processors, load 2.4x its cores No workers there now Details')
  assert.equal(card(low), card(show(snap(99), {}, { device: 'Laptop' })))
  assert.equal(words(between(low, '<p class="disk-note"', '</p>')), 'Disk nearly full: 18 of 995 GB free')
  assert.ok(low.indexOf('class="disk-note"') > low.indexOf('</section>'), 'outside the card')
  has(lines(show(snap(18)))[0], 'load 2.4x its cores disk nearly full 260%')
  // A tenth of a large disk is enough, so nothing warns. The size stands in the details in both cases.
  for (const html of [show(snap(99), {}, { device: 'Laptop' }), show(snap(99))]) assert.ok(!/disk nearly full/i.test(html) && !html.includes('class="icon warn"'))
  has(words(details(show(snap(99), {}, { device: 'Laptop' }))), 'Disk 99 of 995 GB free')
  has(words(details(low)), 'Disk 18 of 995 GB free')
  // It is seen with closed details too, and nothing is said of a disk that nobody can read.
  has(show(snap(18), { deviceDetails: false }, { device: 'Laptop' }), 'class="disk-note"')
  assert.ok(!/disk/i.test(words(show(only([full('Laptop')])))))
})

test('why a device is busy or full follows that word, in the same words in the card, in its small line and in the text for a bot', () => {
  const restarted = full('Laptop', { local: true, restartedAt: NOW - 10 * MINUTE })
  const reasons: [Host, string][] = [
    [busy('Laptop'), 'processors, load 1.4x its cores'],
    [full('Laptop', { usage: usage(steady(2, 100), 0.18) }), 'memory, 18% free'],
    [free('Laptop', { mostWorkers: 0 }), 'the setting, at most 0 workers'],
    [restarted, 'processors, load 2.4x its cores; restarted 10m ago'],
    [tells(restarted, 0.84), 'processors, 84% busy; restarted 10m ago']
  ]
  for (const [host, why] of reasons) {
    const snap = only([host, free('Spare Box', { usage: usage(steady(1, 100), 0.9) })])
    const [line] = lines(show(snap))
    assert.match(line, new RegExp(`^Laptop (full|\\d more if slower): ${why} \\d+%$`))
    const html = show(snap, {}, { device: 'Laptop' })
    // How many more fit, then why no more, and what works there after both.
    assert.match(card(html), new RegExp(`(Full|Room for \\d more if slower): ${why} (No|0 of at most 0) workers there now`))
    const text = nowText(nowOf(snap)).split('ROOM FOR A NEW WORKER')[1].split('\n').find((l) => l.startsWith('- Laptop: '))!
    const tips = [/data-device="Laptop" title="([^"]*)"/.exec(show(snap)), /class="spot-number" id="spot-number" title="([^"]*)"/.exec(html)].map((m) => m?.[1])
    assert.ok(tips[0] && tips[0] === tips[1] && text.startsWith(`- Laptop: ${tips[0]}; `), `${tips} in ${text}`)
  }
  // Where there is room, nothing has to be explained. What ends it, the tooltip says.
  const html = show(only([free('Spare Box', { local: true, restartedAt: NOW - 10 * MINUTE })]))
  assert.equal(card(html), 'Start the next worker on Spare Box 40% busy with one more worker by its load Room for 4 more at full speed No workers there now Details')
  has(html, 'id="spot-number" title="40% busy with one more (load); room for 4 more, up to 5 more if slower is all right; limit: processors, then memory"')
})

test('the number leads: it is the one large thing in the card and ends each line, and where nobody knows it there is no 0', () => {
  const large = (html: string) => [...html.matchAll(/<div class="spot-number"[^>]*><b[^>]*>(.*?)<\/b>/g)].map((m) => m[1])
  const all = [free('Spare Box'), busy('Laptop'), full('Build Box'), away('Attic Box', 9)]
  const at = (device: string) => show(only(all), {}, { device })
  assert.deepEqual(['Spare Box', 'Laptop', 'Build Box', 'Attic Box'].map((d) => large(at(d))), [['40%'], ['160%'], ['260%'], ['?']])
  assert.deepEqual(lines(show(only(all))).map((l) => l.split(' ').at(-1)), ['160%', '260%', 'known'])
  // A device with all the workers of its setting keeps its number, and says that it is full. Never measured, it has none.
  const most = (more: Partial<Host>) => card(show(only([free('Laptop', { mostWorkers: 0, ...more }), free('Spare Box')]), {}, { device: 'Laptop' }))
  assert.equal(most({}), 'You are looking at Laptop 40% busy with one more worker by its load Full: the setting, at most 0 workers 0 of at most 0 workers there now Details')
  assert.equal(most({ usage: null }), 'You are looking at Laptop ? not known Full: the setting, at most 0 workers 0 of at most 0 workers there now')
})

test('where all are above 100 the card has the least busy one, and the lines go on in that order', () => {
  const html = show(only([full('Attic Box'), busy('Build Box'), busy('Cellar', { usage: usage(steady(9, 100), 0.8) }), full('Desk', { usage: usage(steady(21, 100), 0.8) })]))
  assert.equal(card(html), 'No device is free. If slower is fine: Cellar 110% busy with one more worker by its load Room for 5 more if slower: processors, load 0.9x its cores No workers there now Details')
  assert.deepEqual(lines(html).map((l) => /\d+%$/.exec(l)![0]), ['160%', '230%', '260%'])
})

test('a click on a small line puts that device into the card; the one for the next worker stays marked', () => {
  const snap = only([busy('Laptop'), free('Spare Box'), full('Build Box')])
  const html = show(snap, {}, { device: 'Build Box' })
  assert.equal(card(html), 'You are looking at Build Box 260% busy with one more worker by its load Full: processors, load 2.4x its cores No workers there now Details')
  assert.deepEqual(lines(html), ['Spare Box next worker 4 more at full speed 40%', 'Laptop 3 more if slower: processors, load 1.4x its cores 160%'])
  assert.ok(!show(snap).includes('next worker<'), 'the card says it itself')
  // One that is gone, or that is the first anyway, leaves the first one there.
  for (const device of ['Attic Box', 'Spare Box', null]) assert.ok(card(show(snap, {}, { device })).startsWith('Start the next worker on Spare Box'))
  // Where none has room, none is marked.
  assert.ok(!show(only([full('Laptop'), full('Spare Box')]), {}, { device: 'Spare Box' }).includes('next worker<'))
})

test('one device has no list beside it, and of ten the first six lines show, with the rest named by what they are', () => {
  assert.ok(!words(show(only([free('Laptop')]))).includes('Other devices'))
  const ten = only([away('Old Box', 60), readOrca('New Box', { usage: null, usageError: 'unknown command' }), ...['A', 'B', 'C'].map((n) => full(`Full ${n}`)), ...['A', 'B', 'C', 'D'].map((n) => busy(`Busy ${n}`)), free('Spare Box')])
  const html = show(ten)
  assert.deepEqual(names(html), ['Spare Box', 'Busy A', 'Busy B', 'Busy C', 'Busy D', 'Full A', 'Full B'])
  assert.ok(words(html).includes('3 more: 1 full, 1 not known, 1 not reachable'))
  const all = show(ten, {}, open('rest'))
  assert.deepEqual(names(all).slice(7), ['Full C', 'New Box', 'Old Box'])
  assert.ok(words(all).includes('Show less'))
  assert.deepEqual(names(all), nowOf(ten).roomForNewWorker.servers.map((s) => s.server))
  // Seven devices fit.
  assert.ok(!words(show({ ...ten, macs: ten.macs.slice(3), hosts: ten.hosts.slice(3) })).includes(' more:'))
  const low = only([free('Spare Box'), ...['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((n) => busy(`Busy ${n}`, n === 'G' ? { disk: { free: 1e9, total: 100e9 } } : {}))])
  assert.ok(words(show(low)).includes('1 more: 1 with room if slower, 1 with a nearly full disk'))
})

test('the details are open at first; who closes them finds them closed the next time, whatever device is in the card', () => {
  const stored = (ui: Partial<UiState>) => normalizeUi(JSON.parse(JSON.stringify(ui)))
  const button = (html: string) => /<button class="spot-more"[^>]*>/.exec(html)?.[0] ?? ''
  // Nothing stored, and all that 0.17.0 kept: nobody has closed anything.
  const { deviceDetails: _, ...before } = { ...DEFAULT_UI, tab: 'devices' as const, bot: 'Docs Bot', showStatus: true }
  assert.deepEqual([stored({}).deviceDetails, normalizeUi(null).deviceDetails], [true, true])
  assert.deepEqual(stored(before), { ...before, deviceDetails: true })
  assert.match(details(show(five(), stored(before))), /Load by its cores/)
  assert.match(button(show(five())), /data-action="device-details" aria-expanded="true" aria-controls="spot-details"/)
  // Closed is stored with the tab and the layout, and only `false` closes them.
  const closed = stored({ ...DEFAULT_UI, tab: 'devices', deviceDetails: false })
  assert.equal(closed.deviceDetails, false)
  for (const odd of [null, 0, '', 'no']) assert.equal(normalizeUi({ deviceDetails: odd }).deviceDetails, true)
  for (const device of [null, ...five().macs]) {
    assert.equal(details(show(five(), closed, { device })), '')
    assert.match(button(show(five(), closed, { device })), /aria-expanded="false">/)
    assert.notEqual(details(show(five(), {}, { device })), '')
  }
})

test('a device with nothing more to say has no details and no button for them, and the first minutes no curve', () => {
  const html = show(only([readOrca('Laptop', { usage: null })]))
  assert.equal(card(html), 'Still measuring Laptop ? not known First number in about 2 minutes No workers there now')
  assert.ok(!html.includes('spot-details') && !html.includes('device-details'))
  // A few readings do not tell how it usually is.
  assert.equal(words(details(show(only([young('Laptop', 4)])))), 'Load, last 5 minutes 0.4x its 10 cores Memory 32 of 64 GB free One worker takes 2 cores and 8 GB start value, still learning')
  has(words(details(show(only([young('Laptop', 5)])))), 'usually')
})

test('the details have the rest of the numbers and who works there, each once', () => {
  const html = show(five(), {}, { device: 'Laptop' })
  assert.equal(
    words(details(html)),
    'Load by its cores: usually 0.6x , high 2.1x 1x 2x 4h 28m ago now Load, last 5 minutes 2.1x its 10 cores the room goes by this Processors, last 5 minutes 87% busy Memory 6.4 of 64 GB free Disk 41 of 994 GB free One worker takes 2 cores and 8 GB start value, still learning Working there now, 6 started or opened again in the last 15 minutes Voice Builder 6 Docs Bot 1 bot not known 1'
  )
  assert.ok(card(html).includes('8 workers there now'))
  // A limit that somebody set stands with the workers, and how sure the estimate is with it.
  const known = only([readOrca('Laptop', { usage: usage(steady(4, 40), 0.5, NOW, 8, learned(90, 1.8, 3, [2, 4, 8])), mostWorkers: 30 })])
  has(card(show(known)), '0 of at most 30 workers there now')
  has(words(details(show(known))), 'One worker takes about 1.8 cores and 3 GB learned from 4 days If slower is fine up to 7 more')
  assert.ok(!details(show(known)).includes('Working there'), 'the card says that there are none')
  // One or two workers beside much other work: the cores keep the start value, and it says why.
  const few = only([readOrca('Laptop', { usage: usage(steady(4, 40), 0.8, NOW, 0, learned(90, 1, 2, [1, 2]).map((h) => ({ ...h, load: 12 }))) })])
  has(words(details(show(few))), 'One worker takes 2 cores and about 2 GB cores: start value, too few hours with 4 or more workers at work; memory: learned from 4 days If slower')
  // A peak in the newest reading shows in the average only.
  has(words(show(only([readOrca('Laptop', { usage: usage([...steady(4, 40), 76]) })]))), 'Load, last 5 minutes 2.8x')
  assert.ok(!words(show(only([readOrca('Laptop', { usage: usage([...steady(4, 40), 76]) })]))).includes('7.6x'))
  // The bots that live there, the graph has.
  const homes = only([free('Laptop')], { botHomes: [{ name: 'Docs Bot', mac: 'Laptop', id: null }] })
  assert.ok(!show(homes).includes('Docs Bot'))
})

test('how busy the processors are stands beside the load, where a device tells it; which one decides stands there, and why where the numbers are explained', () => {
  const here = (more: Partial<Host>) => words(details(show(only([readOrca('Laptop', { local: true, ...more })]))))
  has(here({ usage: usage(steady(11, 40), 0.5, NOW, 0, [], 0.42) }), 'Processors, last 5 minutes 42% busy the room goes by this Load, last 5 minutes 1.1x its 10 cores Memory')
  has(here({ usage: usage(steady(26, 40), 0.5, NOW, 0, [], 0.95) }), 'Load, last 5 minutes 2.6x its 10 cores the room goes by this Processors, last 5 minutes 95% busy Memory')
  // Not known is never 0%, and while nothing is known of the load either, one of them says so.
  has(here({ usage: usage(steady(11, 40)) }), 'Load, last 5 minutes 1.1x its 10 cores the room goes by this Processors, last 5 minutes not known')
  assert.ok(!here({ usage: usage([11], 0.5, NOW, 0, [], 0.42) }).includes('Processors'))
  // Another device has it too if Bot Trace there tells it, and else no such line, and none that looks like a gap.
  has(words(details(show(only([busy('Laptop')])))), 'Load, last 5 minutes 1.4x its 10 cores the room goes by this Processors, last 5 minutes 90% busy Memory')
  assert.ok(!/Processors|goes by/.test(words(details(show(five(), {}, { device: 'Build Box' })))))
  const html = words(show(five(), {}, { device: 'Build Box', ...open('how') }))
  assert.equal(html.split('Bot Trace on each device measures its real use and tells it to the others. Where none does, only the load is known, which can be several times the real use: so its number is').length, 2)
  assert.ok(!words(show(five(), {}, { device: 'Build Box' })).includes('measures its real use'), 'only there')
})

test('the curve covers the time that was measured, up to 5 hours, and has a hole where nothing was', () => {
  const plot = (u: Host['usage']) => {
    const html = details(show(only([readOrca('Laptop', { usage: u })])))
    return { line: /<path class="load" d="(.*?)"/.exec(html)![1], ends: words(between(html, '<div class="plot-ends">', '</div>')), ticks: [...html.matchAll(/class="tick" style="top:([\d.]+)%">([12]x)</g)].map((m) => Number(m[1])) }
  }
  const short = plot(usage(steady(4, 24)))
  assert.match(short.line, /^M0\.0 .*L300\.0 [\d.]+$/)
  assert.equal(short.ends, '22m ago now')
  const long = plot(usage(steady(4, 9 * 60)))
  assert.match(long.line, /^M0\.0 .*L300\.0 [\d.]+$/)
  assert.equal(long.ends, `${RULE.keepFor / (60 * MINUTE) - 1}h 58m ago now`)
  // Both marks are on the picture, whatever the load.
  for (const load of [0, 9, 90]) for (const top of plot(usage(steady(load, 60))).ticks) assert.ok(top > 0 && top < 100, String(top))
  const [a, b] = [usage(steady(4, 20), 0.5, NOW - 60 * MINUTE), usage(steady(4, 20))]
  assert.equal(plot({ ...a, readings: [...a.readings, ...b.readings] }).line.split('M').length - 1, 2)
  // The area in the card is the same curve, without numbers and not read out.
  const area = between(show(only([free('Laptop')])), '<svg class="spot-area"', '</svg>')
  assert.ok(area.includes('aria-hidden="true"') && !/<text|NaN|Infinity/.test(area))
  assert.ok(!show(only([young('Laptop', 4)])).includes('spot-area'), 'a few readings are no curve')
})

test('a server that stopped answering shows since when and what ran there, and no estimate that looks fresh', () => {
  const snap = only([away('Cellar Box', 4), busy('Laptop')], { notReached: [{ mac: 'Cellar Box', bot: 'Docs Bot', workers: 2 }, { mac: 'Cellar Box', bot: null, workers: 1 }] })
  assert.deepEqual(names(show(snap)), ['Laptop', 'Cellar Box'], 'the one that is only busy comes first')
  const html = show(snap, {}, { device: 'Cellar Box' })
  assert.equal(card(html), 'You are looking at Cellar Box ? not known Not reachable, last answer 4m ago Details')
  const text = words(details(html))
  has(text, 'Worked there at the last answer Docs Bot 2 bot not known 1 Could not connect')
  for (const part of ['One worker', 'its 10 cores', 'GB', 'learn']) assert.ok(!text.includes(part), part)
  has(words(details(show(only([away('Cellar Box', 22)])))), '2h ago 22m ago')
})

test('a device without load numbers shows its memory and what it has room for', () => {
  const { readings, ...rest } = usage(steady(0, 100), 0.6, NOW, 0, learned(90, 1, 3))
  const html = show(only([readOrca('Attic Box', { usage: { ...rest, readings: readings.map((r) => ({ ...r, load: null })) } })]))
  has(card(html), 'Attic Box ? not known It does not say its load; its memory has room for 9 more No workers there now')
  assert.equal(words(details(html)), 'Memory 38 of 64 GB free One worker takes about 3 GB learned from 4 days')
})

test('a busy PC with Windows is full and says how busy, not that nothing is known', () => {
  const pc = (): Host => {
    const { readings, ...rest } = usage(steady(0, 100), 0.6, NOW, 0, [], 0.92)
    return readOrca('Desk PC', { local: true, usage: { ...rest, readings: readings.map((r) => ({ ...r, load: null })) } })
  }
  const html = show(only([pc()]))
  assert.equal(card(html), 'No room for another worker on Desk PC over 100% busy with one more worker by its real use Full: processors, 92% busy No workers there now Details')
  has(words(details(html)), 'Processors, last 5 minutes 92% busy the room goes by this Memory 38 of 64 GB free')
  // In a small line, behind a full one with a number.
  assert.deepEqual(lines(show(only([pc(), full('Laptop')]))), ['Desk PC full: processors, 92% busy over 100%'])
  assert.equal(words(between(show(only([pc(), full('Laptop')])), '<div class="dev-sub">', '</div>')), 'Other devices busy with one more')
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
  assert.ok(show(snap, {}, { device: 'Laptop' }).includes('data-show-bot="Docs Bot" data-on="Laptop"'))
  const ui: UiState = { ...DEFAULT_UI, tab: 'devices', mac: 'Build Box' }
  const kept = showingBot(snap, ui, 'Docs Bot', NOW)
  assert.deepEqual([kept.tab, kept.mac, kept.selection], ['graph', 'Build Box', { kind: 'node', id: 'Docs Bot' }])
  const freed = showingBot(snap, ui, 'Voice Builder', NOW)
  assert.deepEqual([freed.tab, freed.mac, freed.bot, freed.selection], ['graph', ALL, ALL, { kind: 'node', id: 'Voice Builder' }])
  assert.match(show(snap, freed), /<div class="pick-head"><h2>Voice Builder<\/h2>.*?data-action="open-chat"/)
})

test('every name is escaped', () => {
  const evil = '<img src=x onerror=1>"'
  const snap = only([readOrca(evil, { errors: [evil], usageError: evil, usage: null }), readOrca(`${evil}2`, { reached: false, errors: [evil] })], { liveWorkers: [liveRow(evil, evil)] })
  for (const device of [evil, `${evil}2`]) {
    const html = show(snap, {}, { device, ...open('how') })
    assert.ok(!html.includes('<img'))
    assert.ok(html.includes('&lt;img src=x onerror=1&gt;&quot;'))
  }
})

test('two small links: how it is worked out, closed at first, and the command that reads the same as text', () => {
  const plain = (text: string) => text.replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  const command = (more: Partial<ViewInput> = {}) => plain(/data-action="copy" data-text="(.*?)"/.exec(show(five(), {}, more))![1])
  // Until the worker says where the file is, as the README has it.
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
  assert.ok(readme.includes(`\n${command()}\n`), command())
  assert.equal(command(), nowCommand())
  const at = (nowFile: string) => command({ answer: { snapshot: five(), refreshing: false, error: null, nowFile } })
  assert.equal(at('/home/sam/.config/orca/plugins-data/local.bot-trace/now.txt'), "date -u; cat '/home/sam/.config/orca/plugins-data/local.bot-trace/now.txt'")
  assert.equal(at("/data/Sam's/now.txt"), "date -u; cat '/data/Sam'\\''s/now.txt'")
  // On Windows there is no `cat` in every shell. This is one command for all of them, as the README has it too: one pair
  // of double quotes, and in it nothing that PowerShell, the Command Prompt or Git Bash would change.
  const pc = 'C:\\Users\\sam\\AppData\\Roaming\\orca\\plugins-data\\emblema-ai.bot-trace\\now.txt'
  assert.ok(readme.includes(`\n${at(pc)}\n`), at(pc))
  assert.match(at(pc), /^powershell\.exe -NoProfile -Command "[^"$`%!]*; Get-Content -Encoding UTF8 -LiteralPath 'C:\\Users\\sam\\[^"$`%!]*\\now\.txt'"$/)
  assert.ok(at("D:\\Sam's\\o\u2019clock\\now.txt").endsWith(` -LiteralPath 'D:\\Sam''s\\o\u2019\u2019clock\\now.txt'"`), 'PowerShell takes the curly quote for one too')
  assert.ok(words(between(show(five()), '<main>', '</main>')).endsWith('How this is worked out Copy for a bot'))
  const html = show(five(), {}, open('how'))
  assert.equal(plain(/<code>(.*?)<\/code>/.exec(html)![1]), nowCommand())
  assert.match(plain(words(html)), /Room for so many more: [^]* Not known: [^]* What one worker takes is learned [^]* it decides nothing\. The plugin's settings can set the most workers of a device\. For a bot on Laptop: the same numbers as text, to decide with\. date -u/)
  assert.ok(words(show({ ...five(), hosts: [] }, {}, open('how'))).includes('For a bot on this computer:'))
})

test('keyboard and screen reader: real buttons that say what is open, and each is found again after a refresh', () => {
  const html = show(five(), {}, { device: 'Laptop', ...open('rest', 'how') })
  const ids = [...html.matchAll(/ id="(.*?)"/g)].map((m) => m[1])
  assert.equal(new Set(ids).size, ids.length)
  for (const [, list] of html.matchAll(/aria-(?:controls|describedby|labelledby)="(.*?)"/g)) for (const id of list.split(' ')) assert.ok(ids.includes(id), id)
  // What is closed is not on the page, so nothing points there.
  const closed = between(show(five(), { deviceDetails: false }), '<main>', '</main>')
  assert.ok(!closed.includes('aria-controls'))
  assert.equal([...closed.matchAll(/aria-expanded="false"/g)].length, 2)
  // The panel finds the focus again by the tag and the data attributes.
  const buttons = [...html.matchAll(/<button[^>]*>/g)].map(([tag]) => [...tag.matchAll(/ data-[\w-]+(?:="[^"]*")?/g)].join(''))
  assert.ok(buttons.every(Boolean))
  assert.equal(new Set(buttons).size, buttons.length)
  assert.match(html, /<h2 id="spot-name"[^>]* tabindex="-1" data-spot/)
  assert.match(DEVICES_CSS, /prefers-reduced-motion: reduce/)
})

test('all text of the card, its details and the small lines has a contrast of at least 4.5 to 1, in dark and in light', () => {
  type Rgb = number[]
  const hex = (c: string): Rgb => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
  const mix = (a: Rgb, part: number, b: Rgb): Rgb => a.map((v, i) => v * part + b[i] * (1 - part))
  const light = (c: Rgb) => c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
  const contrast = (a: Rgb, b: Rgb) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05)
  const part = (name: string) => Number(new RegExp(`--${name}: color-mix\\(in srgb, var\\(--[\\w-]+\\) (\\d+)%`).exec(DEVICES_CSS)![1]) / 100
  const tones = [...DEVICES_CSS.matchAll(/\.t-([\w-]+) \{ --tone: (#\w{6}); \}/g)]
  assert.deepEqual(tones.map((t) => t[1]), ['room', 'busy', 'full', 'not-known'])
  // Orca's own two looks: ground, text and quiet text.
  for (const [back, text, muted] of [['#ffffff', '#0a0a0a', '#737373'], ['#0a0a0a', '#fafafa', '#a1a1a1']].map((t) => t.map(hex)))
    for (const [, name, colour] of tones) {
      const ground = mix(hex(colour), part('ground'), back)
      const ink = mix(hex(colour), part('ink'), text)
      const pairs = { text: [text, ground], soft: [mix(text, part('soft'), ground), ground], number: [ink, ground], line: [ink, back], hover: [ink, mix(text, 0.04, back)], quiet: [mix(text, part('quiet'), back), mix(text, 0.04, back)], links: [muted, back] }
      for (const [what, [a, b]] of Object.entries(pairs)) assert.ok(contrast(a, b) >= 4.5, `${what} of ${name} on ${back}: ${contrast(a, b).toFixed(2)}`)
    }
})
