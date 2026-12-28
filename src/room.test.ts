// Which server has room: the places decide, the last 15 minutes are a brake, and the last 5 hours only
// tell. Every server is invented.
import { assert, test } from 'orca/testing'
import { CROWD_NOW, crowd, liveRow, readOrca, steady, usage } from '../test/crowd'
import { nowOf, nowText } from './now'
import { RULE, RULE_WORDS, defaultPlaces, roomLine, roomsOf, usualFor, type Room } from './room'
import type { Snapshot } from './snapshot'

const NOW = CROWD_NOW
const MINUTE = 60_000
const HOUR = 60 * MINUTE
type Host = Parameters<typeof readOrca>[1]

/** So many workers with an open session on a server, each started so many minutes ago. */
const workers = (mac: string, n: number, minutes = 60) => Array.from({ length: n }, (_, i) => liveRow('Docs Bot', mac, { dispatch: `ctx_${mac}_${i}`, began: NOW - minutes * MINUTE }))
const snapOf = (hosts: Record<string, Host>, live: Snapshot['liveWorkers'] = [], more: Partial<Snapshot> = {}): Snapshot => ({
  ...crowd({ bots: 0, pairs: 0 }),
  macs: Object.keys(hosts),
  hosts: Object.entries(hosts).map(([mac, h]) => readOrca(mac, h)),
  liveWorkers: live,
  ...more
})
/** One server with 10 cores and 64 GB, so with 5 places, and `n` open workers. */
const room = (h: Host, n = 0, now = NOW): Room => roomsOf(snapOf({ 'Build Box': h }, workers('Build Box', n)), now)[0]
const says = (r: Room) => `${r.word}: ${r.why}`

test('the places decide first: with all of them taken a server is full, however low its load', () => {
  assert.equal(says(room({}, 0)), 'room: 5 free places')
  assert.equal(says(room({}, 4)), 'room: 1 free place')
  assert.equal(says(room({}, 5)), 'full: no free place')
  const over = room({}, 7)
  assert.equal(says(over), 'full: no free place')
  assert.deepEqual(over.places, { all: 5, free: -2, byDefault: true })
  assert.equal(over.load?.perCore, 0.4)
  // A worker takes its place from its start, whoever it is of.
  const unknown = snapOf({ 'Build Box': {} }, workers('Build Box', 4, 0), { liveUnknown: [{ mac: 'Build Box', doing: null, began: null }] })
  assert.equal(says(roomsOf(unknown, NOW)[0]), 'full: no free place')
})

test('free places do not help while the load or the memory of the last 15 minutes says no', () => {
  const at = (load: number, free = 0.5) => says(room({ usage: usage(steady(load, 20), free) }))
  assert.equal(at(10), 'room: 5 free places', 'just the cores is not above them')
  assert.equal(at(14), 'busy: load 1.4x its cores')
  assert.equal(at(20), 'busy: load 2.0x its cores')
  assert.equal(at(26), 'full: load 2.6x its cores')
  assert.equal(at(4, 0.25), 'room: 5 free places')
  assert.equal(at(4, 0.2), 'busy: 20% of the memory free')
  assert.equal(at(4, 0.15), 'busy: 15% of the memory free')
  assert.equal(at(4, 0.1), 'full: 10% of the memory free')
  assert.equal(at(14, 0.2), 'busy: load 1.4x its cores, 20% of the memory free')
  // Only what makes the word is its reason.
  assert.equal(at(26, 0.2), 'full: load 2.6x its cores')
  assert.equal(says(room({ usage: usage(steady(26, 20), 0.1) }, 5)), 'full: no free place, load 2.6x its cores, 10% of the memory free')
  // What rounding would hide.
  assert.equal(at(10.2), 'busy: load just above 1x its cores')
  assert.equal(at(4, 0.249), 'busy: just under 25% of the memory free')
})

test('a short peak does not change the word, in either direction', () => {
  assert.equal(says(room({ usage: usage([3, 3, 3, 30, 3, 3, 3, 3]) })), 'room: 5 free places')
  assert.equal(says(room({ usage: usage([3, 3, 3, 3, 3, 3, 3, 30]) })), 'room: 5 free places', 'also in the newest reading')
  assert.equal(says(room({ usage: usage([26, 26, 26, 26, 26, 26, 26, 2]) })), 'full: load 2.3x its cores')
  // What was before the 15 minutes is over.
  assert.equal(says(room({ usage: usage([...steady(40, 60), ...steady(4, 16)]) })), 'room: 5 free places')
})

test('not known: not reachable, measured too long ago, too few readings, or no load at all', () => {
  const away = room({ reached: false, ok: false, errors: ['Could not reach Build Box'], readAt: { mail: NOW - 20 * MINUTE, items: null, workers: NOW - 30 * MINUTE, sessions: NOW - 19 * MINUTE, chats: null }, usage: usage(steady(4, 20), 0.5, NOW - 21 * MINUTE) }, 3)
  assert.equal(says(away), 'not known: not reachable')
  assert.deepEqual([away.places, away.openWorkers, away.startedLately, away.load, away.memory], [null, null, null, null, null])
  assert.equal(away.reachedAt, NOW - 19 * MINUTE)
  // Not even "full" from old data, and never "room".
  assert.equal(says(room({}, 0, NOW + RULE.tooOld)), 'room: 5 free places')
  assert.equal(says(room({}, 0, NOW + RULE.tooOld + 1)), 'not known: last measured 6m ago')
  assert.equal(says(room({}, 9, NOW + 7 * MINUTE)), 'not known: last measured 7m ago')
  assert.equal(says(room({ usage: usage([4, 4, 4, 4]) })), 'not known: only 4 readings so far')
  assert.equal(says(room({ usage: usage([4]) })), 'not known: only 1 reading so far')
  assert.equal(says(room({ usage: usage([4, 4, 4, 4, 4]) })), 'room: 5 free places')
  const never = room({ usage: null, usageError: 'unknown command' }, 2)
  assert.deepEqual([says(never), never.error, never.openWorkers, never.places, never.readAt], ['not known: not measured yet', 'unknown command', 2, null, null])
  const windows = usage(steady(0, 20))
  assert.equal(says(room({ usage: { ...windows, readings: windows.readings.map((r) => ({ ...r, load: null })) } })), 'not known: Windows does not say what its load is')
  // A worker runs on a server that nobody reads.
  const [, other] = roomsOf(snapOf({ 'Build Box': {} }, workers('Attic Box', 1)), NOW)
  assert.deepEqual([other.mac, says(other)], ['Attic Box', 'not known: Bot Trace does not read it'])
})

test('the number of places: half the cores or one for each 8 GB, whichever is less, unless the settings say it', () => {
  const GB = 2 ** 30
  for (const [cores, gb, places] of [[10, 32, 4], [10, 64, 5], [18, 128, 9], [12, 64, 6], [9, 64, 4], [2, 4, 1], [1, 64, 1], [32, 60, 7]]) assert.equal(defaultPlaces(cores, gb * GB), places, `${cores} cores, ${gb} GB`)
  assert.deepEqual(room({}, 2).places, { all: 5, free: 3, byDefault: true })
  assert.deepEqual(room({ places: 8 }, 2).places, { all: 8, free: 6, byDefault: false })
  assert.equal(says(room({ places: 2 }, 2)), 'full: no free place')
  assert.equal(says(room({ places: 0 })), 'full: no free place', 'a server that is to take none')
  // The number set is known before the first measuring, but not whether there is room.
  assert.deepEqual([room({ places: 3, usage: null }, 1).places?.free, room({ places: 3, usage: null }, 1).word], [2, 'not known'])
})

test('the order: room, busy, full, not known; then the most free places, then the lower load; the same in now.txt', () => {
  const load = (n: number) => ({ usage: usage(steady(n, 20)) })
  const snap = snapOf(
    { 'Attic Box': { reached: false }, 'Build Box': load(30), Cellar: load(14), Desk: load(6), Engine: load(3), Far: load(3), Garage: { ...load(9), places: 9 } },
    [...workers('Far', 2), ...workers('Garage', 2)]
  )
  const order = roomsOf(snap, NOW).map((r) => `${r.mac} ${r.word} ${r.places?.free ?? '-'}`)
  assert.deepEqual(order, ['Garage room 7', 'Engine room 5', 'Desk room 5', 'Far room 3', 'Cellar busy 5', 'Build Box full 5', 'Attic Box not known -'])
  const block = nowText(nowOf(snap)).split('\n\n').find((p) => p.startsWith('ROOM FOR A NEW WORKER'))!.split('\n')
  assert.deepEqual(block.slice(3).map((l) => /^- ([^:]+): (room|busy|full|not known)/.exec(l)?.slice(1).join(' ')), order.map((o) => o.replace(/ (\d|-)$/, '')))
})

test('the last 5 hours tell the middle and the high value and never the word; with less it says how long', () => {
  // Hours of work, then a calm quarter of an hour.
  const loads = [...Array.from({ length: 130 }, (_, i) => 20 + (i % 10)), ...steady(3, 20)]
  const r = room({ usage: usage(loads, 0.3) })
  assert.equal(says(r), 'room: 5 free places')
  assert.deepEqual(r.usual?.load, { middle: 2.4, high: 2.8 })
  assert.deepEqual(r.usual?.memory, { middle: 0.7, high: 0.7 })
  assert.equal(usualFor(r.usual!.since, NOW), 'last 4h 38m')
  assert.equal(usualFor(room({ usage: usage(steady(4, 80)) }).usual!.since, NOW), 'last 1h 18m')
  assert.equal(usualFor(room({ usage: usage(steady(4, 300)) }).usual!.since, NOW), 'last 5 hours')
  // Older ones do not count, also where they are still stored.
  assert.deepEqual(room({ usage: usage([...steady(40, 300), ...steady(4, 300)]) }).usual?.load, { middle: 0.4, high: 0.4 })
  assert.equal(room({}, 0, NOW + 6 * HOUR).usual, null)
})

test('the block in now.txt: the word with its reason, the places, the averages and when, and what comes before all that', () => {
  const live = [...workers('Laptop', 1, 3), ...workers('Laptop', 1, 10), ...workers('Build Box', 4)]
  const away = { reached: false, ok: false, errors: ['Could not reach "Attic Box"'], usage: null, readAt: { mail: NOW - 49 * MINUTE, items: null, workers: null, sessions: null, chats: null } }
  const snap = snapOf({ Laptop: { usage: usage(steady(14, 20), 0.34), disk: { free: 41e9, total: 994e9 } }, 'Build Box': { places: 4 }, 'Spare Box': {}, 'Attic Box': away, 'Old Box': { usage: null, usageError: 'unknown command "memory"' } }, live)
  const text = nowText(nowOf(snap))
  assert.ok(text.indexOf('READ AT') < text.indexOf('ROOM FOR A NEW WORKER') && text.indexOf('ROOM FOR A NEW WORKER') < text.indexOf('NEEDS THE OWNER'))
  assert.deepEqual(text.split('\n\n').find((p) => p.startsWith('ROOM FOR A NEW WORKER'))!.split('\n'), [
    'ROOM FOR A NEW WORKER, the server with the most room first',
    'Measured numbers only: limits and rules from the owner or another bot about what may run where come first, and when no server has room, wait or ask instead of taking the least bad one. Places can be taken since this was read. After you start a worker, look again before you start the next one.',
    'Each open worker takes a place, also one at rest; a new one shows here about a minute after its start. Load and memory are the average of the last 15 minutes. What was measured more than 6 minutes before the time now is not known any more, whatever it says here.',
    '- Spare Box: room: 5 free places; 0 of 5 places taken (default number), 0 started in the last 10 minutes, load 0.4x its 10 cores, memory 32 of 64 GB free, measured 16:00',
    '- Laptop: busy: load 1.4x its cores; 2 of 5 places taken (default number), 1 started in the last 10 minutes, load 1.4x its 10 cores, memory 22 of 64 GB free, disk only 4% free (41 of 994 GB), measured 16:00',
    '- Build Box: full: no free place; 4 of 4 places taken, 0 started in the last 10 minutes, load 0.4x its 10 cores, memory 32 of 64 GB free, measured 16:00',
    '- Attic Box: not known: not reachable; last reached 15:11',
    `- Old Box: not known: not measured yet ("unknown command 'memory'"); 0 open workers, 0 started in the last 10 minutes`
  ])
})

test('now.json has the same, with the rule and the last 5 hours, and nothing of this very moment', () => {
  const now = nowOf(snapOf({ 'Build Box': { usage: usage([...steady(4, 40), 90]) }, 'Attic Box': { reached: false, usage: null } }, workers('Build Box', 2, 5)))
  const [box, attic] = now.roomForNewWorker.servers
  assert.deepEqual(box, {
    server: 'Build Box', word: 'busy', why: 'load 1.5x its cores', error: null,
    places: { all: 5, free: 3, byDefault: true }, openWorkers: 2, startedLately: 2,
    load: { average: 14.75, cores: 10, perCore: 1.48, readings: 8 },
    memory: { available: 32 * 2 ** 30, total: 64 * 2 ** 30 },
    usual: { since: '2026-12-14T15:20:00.000Z', load: { middle: 0.4, high: 0.4 }, memory: { middle: 0.5, high: 0.5 } },
    readAt: '2026-12-14T16:00:00.000Z', reachedAt: '2026-12-14T16:00:00.000Z', disk: null
  })
  assert.deepEqual([attic.word, attic.places, attic.load, attic.usual, attic.readAt], ['not known', null, null, null, null])
  assert.equal(now.roomForNewWorker.rule, RULE_WORDS)
  assert.ok(!JSON.stringify(now.roomForNewWorker).includes('90'), 'the newest reading alone')
})

test('the rule in words has the numbers of the rule', () => {
  for (const part of ['above 2x the processor cores', 'less than 15% of the memory', 'above 1x the cores', 'less than 25% of the memory', 'more than 6 minutes ago', 'fewer than 5 readings', 'last 15 minutes']) assert.ok(RULE_WORDS.includes(part), part)
  const line = roomLine(room({ usage: usage(steady(1, 20), 0.0999) }), NOW)
  assert.ok(line.includes('memory 6.4 of 64 GB free'), line)
})
