// How busy each server is with one more worker, and what it can still take: what is free by the last 5 minutes, by what
// one worker takes there. The last 5 hours only tell. Every server is invented.
import { assert, test } from 'orca/testing'
import { CROWD_NOW, crowd, learned, liveRow, readOrca, steady, usage } from '../test/crowd'
import { nowOf, nowText } from './now'
import { CAN_CHANGE, LEARN_WORDS, ROOM_NOTE, RULE, RULE_WORDS, learnedWords, roomLine, roomsOf, type Room } from './room'
import { normalizeSnapshot, type Snapshot } from './snapshot'

const NOW = CROWD_NOW
const MINUTE = 60_000
const HOUR = 60 * MINUTE
type Host = Parameters<typeof readOrca>[1]

/** So many workers with an open session on a server, each started so many minutes ago, and opened again since
 * if `opened` says so. */
const workers = (mac: string, n: number, minutes = 60, opened = minutes) => Array.from({ length: n }, (_, i) => liveRow('Docs Bot', mac, { dispatch: `ctx_${mac}_${i}`, began: NOW - minutes * MINUTE, opened: NOW - opened * MINUTE }))
const snapOf = (hosts: Record<string, Host>, live: Snapshot['liveWorkers'] = [], more: Partial<Snapshot> = {}): Snapshot => ({
  ...crowd({ bots: 0, pairs: 0 }),
  macs: Object.keys(hosts),
  hosts: Object.entries(hosts).map(([mac, h]) => readOrca(mac, h)),
  liveWorkers: live,
  ...more
})
/** One server with 10 cores and 64 GB, and `n` open workers, where one counts as 2 cores and 8 GB. */
const room = (h: Host, n = 0, now = NOW): Room => roomsOf(snapOf({ 'Build Box': h }, workers('Build Box', n)), now)[0]
const says = (r: Room) => `${r.word}: ${r.why}`

/** The two numbers, and what ends each. */
const more = (r: Room) => r.more && [r.more.fast, r.more.slower, r.more.fastLimit, r.more.slowerLimit]
/** Measured with so many workers there, so that none of them has just started. */
const at = (load: number, free = 0.5, n = 0, hours: ReturnType<typeof learned> = []): Host => ({ usage: usage(steady(load, 20), free, NOW, n, hours) })
/** One worker takes 1 core and 2 GB there. */
const LIGHT = learned(72, 1, 2)
/** Another size of computer. */
const sized = (h: Host, cores: number, gb: number): Host => ({ ...h, usage: { ...h!.usage!, cores, total: gb * 2 ** 30 } })
/** "80 load" */
const index = (r: Room) => r.busyWithOneMore && `${r.busyWithOneMore.percent} ${r.busyWithOneMore.by}`

test('how busy with one more: what is in use and one more worker, of the cores or of the memory that may be used; the larger counts', () => {
  // 4 cores and 2 for one worker, of 10. Half of 64 GB and 8 for one worker, of 54.4.
  assert.equal(index(room(at(4, 0.9))), '60 load')
  assert.equal(index(room(at(4))), '74 memory')
  assert.equal(index(room(at(4, 0.5, 0, LIGHT))), '63 memory')
  assert.equal(index(room(sized(at(4, 0.9), 64, 512))), '14 memory')
  // It goes far above 100, and an idle one is not 0 either, as the next worker is in it.
  assert.equal(index(room(at(228, 0.9, 0, LIGHT))), '2290 load')
  assert.equal(index(room(at(0, 1, 0, LIGHT))), '10 load')
  // The real use where that decides, and else the load.
  const here = (busy: number) => room({ local: true, usage: usage(steady(30, 20), 0.9, NOW, 0, LIGHT, busy) })
  assert.deepEqual([index(here(0.45)), index(here(0.9))], ['55 real use', '310 load'])
})

test('it is at most 100 exactly where one more fits at full speed, whatever the setting, for many devices; just above is never 100', () => {
  let seed = 23
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const pick = <T>(all: readonly T[]) => all[Math.floor(rnd() * all.length)]
  const seen = { fits: 0, not: 0, at100: 0, at101: 0, memory: 0 }
  for (let i = 0; i < 2000; i++) {
    const [cores, gb] = [pick([2, 4, 8, 10, 12, 24, 64, 128]), pick([8, 16, 24, 64, 192, 512])]
    const hours = pick([[], LIGHT, learned(60, 0.7 + 2 * rnd(), 1 + 5 * rnd())])
    const [had, here] = [Math.floor(6 * rnd()), Math.floor(9 * rnd())]
    // What one worker takes there does not depend on the load, so a third of them can be put close to the line.
    const { cores: one, memory } = room(sized(at(1, 0.5, 0, hours), cores, gb)).oneWorker!
    const late = Math.max(0, here - had)
    const close = (all: number) => all * (1 + pick([0, 0, 1e-12, -1e-12, 0.0001, -0.0001, 0.004, -0.004, 0.02]))
    const load = Math.max(0, rnd() < 0.35 ? close(cores) - (late + 1) * one!.value : cores * 2.5 * rnd())
    const free = Math.min(1, Math.max(0, rnd() < 0.35 ? 1 - (close(0.85 * gb) - ((late + 1) * memory.value) / 2 ** 30) / gb : rnd()))
    const real = rnd() < 0.3 ? rnd() : undefined
    const host = sized({ local: real !== undefined, usage: usage(steady(load, 20), free, NOW, had, hours, real) }, cores, gb)
    const r = room(host, here)
    const { percent, by, atMost } = r.busyWithOneMore!
    const says = `${cores} cores, ${gb} GB, load ${load}, free ${free}, ${here} workers of which it had ${had}: ${percent}, room for ${r.more!.fast}`
    assert.equal(percent <= 100, r.more!.fast >= 1, says)
    assert.ok(Number.isInteger(percent) && percent > 0, says)
    // The setting changes the room, and not this number.
    assert.deepEqual(room({ ...host, mostWorkers: here }, here).busyWithOneMore, { percent, by, atMost }, says)
    // Only where nobody tells the real use, and by the processors, it is the most it can be.
    assert.equal(atMost, by === 'load' && real === undefined, says)
    // The same as worked out here.
    const work = r.decidedBy === 'real use' ? r.processors!.busy! * cores : load
    const parts = { processors: (100 * (work + (late + 1) * one!.value)) / cores, memory: (100 * ((1 - free) * gb + ((late + 1) * memory.value) / 2 ** 30)) / (0.85 * gb) }
    const most = Math.max(parts.processors, parts.memory)
    assert.ok(Math.abs(percent - most) < 1 && parts[by === 'memory' ? 'memory' : 'processors'] > most - 1e-6, `${says}; ${JSON.stringify(parts)}`)
    seen[percent <= 100 ? 'fits' : 'not']++
    if (percent === 100) seen.at100++
    if (percent === 101) seen.at101++
    if (by === 'memory') seen.memory++
  }
  assert.ok(seen.fits > 300 && seen.not > 300 && seen.at100 > 50 && seen.at101 > 50 && seen.memory > 300, JSON.stringify(seen))
  // One by one: 8 cores in use and 2 for one worker, of 10.
  assert.deepEqual([7.94, 7.96, 8, 8.0001, 8.04, 8.06].map((load) => index(room(at(load, 0.9)))), ['99 load', '100 load', '100 load', '101 load', '101 load', '101 load'])
})

test('memory that is nearly full decides on a device with idle processors, and the list says so', () => {
  const box = room(at(0.5, 0.17, 0, LIGHT))
  assert.deepEqual([index(box), says(box)], ['101 memory', 'full: memory, 17% free'])
  assert.ok(roomLine(box, NOW).startsWith('101% busy with one more (memory); full: memory, 17% free; room for no more; '), roomLine(box, NOW))
  assert.ok(roomLine(room(at(0.5, 0.2, 0, LIGHT)), NOW).startsWith('98% busy with one more (memory); room for 1 more; '))
  // The one that is over the most is named beside the number, also where the other one ends the room.
  const both = room(at(14, 0.16, 0, LIGHT))
  assert.ok(roomLine(both, NOW).startsWith('at most 150% busy with one more (load); full: memory, 16% free; room for no more; '), roomLine(both, NOW))
})

test('two workers that have just started raise it at once, and do not count twice once the average has them', () => {
  // By the processors: 4 cores in use, and later 6. By the memory: 32 GB, and later 36.
  for (const [load, free, before, after] of [[4, 0.9, '50 load', '70 load'], [0.1, 0.5, '63 memory', '70 memory']] as const) {
    const later = [load + 2, free - 4 / 64] as const
    assert.equal(index(room(at(load, free, 0, LIGHT))), before)
    assert.equal(index(room(at(load, free, 0, LIGHT), 2)), after, 'no reading has them')
    // One of the three readings has them, then all.
    const some = usage([...steady(load, 18), later[0]], free, NOW, 0, LIGHT)
    some.readings[some.readings.length - 1] = { ...some.readings.at(-1)!, free: later[1], workers: 2 }
    assert.equal(index(room({ usage: some }, 2)), after, 'one reading has them')
    assert.equal(index(room(at(later[0], later[1], 2, LIGHT), 2)), after, 'all have them')
  }
})

test('two numbers: until the load reaches 1 time the cores, and 2 times; the smaller of processors and memory counts', () => {
  // 10 cores less 4, by 2 for one worker; (50% - 15%) of 64 GB, by 8.
  assert.deepEqual(more(room(at(4))), [2, 2, 'memory', 'memory'])
  assert.deepEqual(more(room(at(4, 0.9))), [3, 6, 'processors', 'memory'])
  assert.deepEqual(more(room(at(4, 0.5, 0, LIGHT))), [6, 11, 'processors', 'memory'])
  assert.deepEqual(more(room(at(9, 0.5, 0, LIGHT))), [1, 11, 'processors', 'processors'], '11.2 by its memory, 11 by its processors')
  assert.equal(room(at(4, 0.5, 0, LIGHT)).memoryFor, 11)
  // Rounded down: 0.9 of a worker is none.
  assert.deepEqual(more(room(at(9.1, 0.5, 0, LIGHT))), [0, 10, 'processors', 'processors'])
  // What a server is made of counts: a laptop, and a server with 64 cores.
  assert.deepEqual(more(room({ usage: { ...usage(steady(2, 20), 0.5), cores: 8, total: 16 * 2 ** 30 } })), [1, 1, 'memory', 'memory'])
  assert.deepEqual(more(room({ usage: { ...usage(steady(20, 20), 0.6, NOW, 0, LIGHT), cores: 64, total: 256 * 2 ** 30 } })), [44, 57, 'processors', 'memory'])
})

test('the words: room, busy if only slower, full, each with what the reason is', () => {
  assert.equal(says(room(at(4, 0.5, 0, LIGHT))), 'room: room for 6 more, up to 11 more if slower is all right')
  assert.equal(says(room(at(4))), 'room: room for 2 more')
  assert.equal(says(room(at(14))), 'busy: processors, load 1.4x its cores')
  assert.equal(says(room(at(9))), 'busy: processors, load 0.9x its cores', 'one worker takes 2 cores')
  assert.equal(says(room(at(26))), 'full: processors, load 2.6x its cores')
  assert.equal(says(room(at(4, 0.2))), 'full: memory, 20% free', 'one worker takes 8 GB')
  assert.equal(says(room(at(4, 0.2, 0, LIGHT))), 'room: room for 1 more')
  assert.equal(says(room(at(26, 0.1))), 'full: processors, load 2.6x its cores; memory, 10% free')
  assert.deepEqual(more(room(at(26, 0.1))), [0, 0, 'processors', 'processors'])
})

test('workers that have just started count before the average has them, and what ended is no room yet', () => {
  const four = at(4, 0.9, 0, LIGHT)
  assert.deepEqual(more(room(four)), [6, 16, 'processors', 'processors'])
  assert.deepEqual(more(room(four, 4)), [2, 12, 'processors', 'processors'], 'four are open that no reading has')
  const [seven] = roomsOf(snapOf({ 'Build Box': four }, workers('Build Box', 7, 2)), NOW)
  assert.equal(says(seven), 'busy: processors, load 0.4x its cores; and workers that just started or were opened again')
  // Where nobody knows of one that was, it does not say so.
  assert.equal(says(room(four, 7)), 'busy: processors, load 0.4x its cores; and more open workers than this average has')
  // One of its three readings has them already, whoever says when they began.
  const some = { usage: { ...usage(steady(4, 20), 0.9, NOW, 0, LIGHT) } }
  some.usage.readings = some.usage.readings.map((r, i, all) => ({ ...r, workers: i < all.length - 1 ? 0 : 3 }))
  assert.deepEqual(more(room(some, 3)), [4, 14, 'processors', 'processors'])
  assert.deepEqual(more(room(at(4, 0.9, 4, LIGHT), 4)), [6, 16, 'processors', 'processors'], 'all of them')
  assert.deepEqual(more(room(at(4, 0.9, 4, LIGHT), 1)), [6, 16, 'processors', 'processors'], 'three have ended')
})

test('a worker that started 10 minutes ago is new in the words, and counts once: in the average, and not beside it', () => {
  // It works since then: a load of 1 for the two before it, and of 2 with it.
  const loads = [...steady(1, 20), ...steady(2, 10)]
  const measured = (known: boolean) => {
    const u = usage(loads, 0.9, NOW, 2, LIGHT)
    return { usage: { ...u, readings: u.readings.map((r) => ({ ...r, workers: known ? (NOW - r.at < 10 * MINUTE ? 3 : 2) : null })) } }
  }
  const box = (host: Host, minutes: number) => roomsOf(snapOf({ 'Build Box': host }, [...workers('Build Box', 2), ...workers('Build Box', 1, minutes).map((w) => ({ ...w, dispatch: 'ctx_new' }))]), NOW)[0]
  // The same where no reading knows how many workers there were: those that were open by then.
  for (const known of [true, false]) {
    const r = box(measured(known), 10)
    assert.deepEqual([more(r), r.startedLately], [[8, 18, 'processors', 'processors'], 1], `known: ${known}`)
  }
  // One that is open for 3 minutes, one of the three readings does not have. One of just now, none has.
  assert.deepEqual([3, 0].map((minutes) => more(box(measured(false), minutes))![0]), [7, 7], '7.7 and 7')
})

test('a worker that was opened again a minute ago takes room like a new one, and the reason and the number say the same', () => {
  // Two were open all the time. One of 26 hours ago was opened again for a follow-up, and one is really new.
  const again = workers('Build Box', 1, 26 * 60, 1).map((w) => ({ ...w, followUp: true, dispatch: 'ctx_again' }))
  const live = [...workers('Build Box', 2, 200), ...again, ...workers('Build Box', 1, 1).map((w) => ({ ...w, dispatch: 'ctx_new' }))]
  const now = nowOf(snapOf({ 'Build Box': at(17, 0.9, 2, LIGHT) }, live))
  const [box] = now.roomForNewWorker.servers
  assert.deepEqual([box.word, box.openWorkers, box.startedLately], ['busy', 4, 2])
  const line = nowText(now).split('\n').find((l) => l.startsWith('- Build Box: at most 200% busy'))!
  assert.ok(line.includes('4 open workers, 2 started or opened again in the last 15 minutes'), line)
  // With no room by the average alone, the load is reason enough. Two workers that it does not have are named.
  assert.ok(line.startsWith('- Build Box: at most 200% busy with one more (load); maybe busy: processors, load 1.7x its cores; by its load no room at full speed, up to 1 more'), line)
  const full = (of: Snapshot['liveWorkers']) => roomsOf(snapOf({ 'Build Box': at(18, 0.9, 2, LIGHT) }, of), NOW)[0]
  assert.deepEqual([says(full(live)), full(live).startedLately], ['full: processors, load 1.8x its cores; and workers that just started or were opened again', 2])
  assert.deepEqual([says(full(live.slice(0, 2))), full(live.slice(0, 2)).startedLately], ['busy: processors, load 1.8x its cores', 0])
  // The list of the live workers keeps how long each is open with its follow-ups.
  assert.deepEqual(now.running.map((r) => Date.parse(r.startedAt!)).sort((a, b) => a - b), [NOW - 26 * HOUR, NOW - 200 * MINUTE, NOW - 200 * MINUTE, NOW - MINUTE])
})

test('how busy the processors were is the mean of the same 5 minutes, only of the computer that Bot Trace runs on', () => {
  const said = (h: Host) => {
    const r = room({ local: true, ...h })
    return [r.processors, /, (?:processors [^,]*|how busy [^,]*)/.exec(roomLine(r, NOW))?.[0] ?? '']
  }
  const busy = (parts: (number | undefined)[], load = 11) => {
    const u = usage(steady(load, 2 * parts.length))
    return { usage: { ...u, readings: u.readings.map((r, i) => (parts[i] === undefined ? r : { ...r, busy: parts[i] })) } }
  }
  assert.deepEqual(said(busy([0.3, 0.42, 0.54])), [{ busy: 0.42 }, ', processors 42% busy'])
  // What was before these minutes is over, and one that is not known is left out.
  assert.deepEqual(said(busy([1, 1, 1, 1, 0.2, undefined, 0.3])), [{ busy: 0.25 }, ', processors 25% busy'])
  // Too few of them, none at all, and those that an older version stored: not known, and never 0%.
  for (const parts of [[0.4, undefined, undefined, 0.4], Array(8).fill(undefined)]) assert.deepEqual(said(busy(parts)), [{ busy: null }, ', how busy its processors are is not known'])
  assert.deepEqual(said(busy(Array(8).fill(0))), [{ busy: 0 }, ', processors 0% busy'], 'measured as idle')
  // Before there is any average, the first word says it all.
  assert.deepEqual(said(busy([0.4])), [{ busy: null }, ''])
  // It is there where no load is, as on Windows.
  const windows = busy(Array(8).fill(0.6))
  windows.usage.readings = windows.usage.readings.map((r) => ({ ...r, load: null }))
  assert.deepEqual(said(windows), [{ busy: 0.6 }, ', processors 60% busy'])
  // Another device: Orca does not report it, so nothing is said, and nothing is guessed from the load.
  assert.deepEqual(said({ ...busy(Array(8).fill(undefined)), local: false }), [null, ''])
})

/** A device that Bot Trace runs on, unless `more` says otherwise, with this load and its processors so busy. */
const own = (load: number, busy?: number, more: Host = {}, workers = 0, hours = LIGHT) => room({ local: true, usage: usage(steady(load, 20), 0.5, NOW, workers, hours, busy), ...more }, workers)

test('on the device Bot Trace runs on the real use of the processors decides, on another one the load', () => {
  // 20 minutes after a restart the load is 23 times the cores, and the processors are less than half busy.
  const restarted = { restartedAt: NOW - 20 * MINUTE }
  const here = own(228, 0.45, restarted)
  assert.deepEqual([says(here), here.decidedBy, more(here)], ['room: room for 5 more, up to 11 more if slower is all right', 'real use', [5, 11, 'processors', 'memory']])
  const there = room({ usage: usage(steady(228, 20), 0.5, NOW, 0, LIGHT) })
  assert.deepEqual([says(there), there.decidedBy, more(there)], ['full: processors, load 22.8x its cores', 'load', [0, 0, 'processors', 'processors']])
  // One number for both: free cores by what one worker takes, until 1 time and until 2 times the cores.
  const plenty = { usage: { ...usage(steady(228, 20), 0.95, NOW, 0, LIGHT, 0.45), total: 640 * 2 ** 30 } }
  assert.deepEqual(more(own(0, 0, plenty)), [5, 15, 'processors', 'processors'])
  assert.deepEqual(more(room({ usage: { ...usage(steady(4.5, 20), 0.95, NOW, 0, LIGHT), total: 640 * 2 ** 30 } })), [5, 15, 'processors', 'processors'])
  // What just started is not in this average either.
  assert.equal(room({ local: true, usage: usage(steady(4, 20), 0.5, NOW, 0, LIGHT, 0.45) }, 2).more?.fast, 3)
  // The reason says which one it was.
  const busy = own(4, 0.84, restarted, 0, [])
  assert.deepEqual([says(busy), busy.more?.fast, busy.more?.slower], ['busy: processors, 84% busy; restarted 20m ago', 0, 2])
})

test('from 85% on, and without a reading of it, the load decides as on every other device', () => {
  const byLoad = (load: number) => says(room({ usage: usage(steady(load, 20), 0.5, NOW, 0, LIGHT) }))
  for (const busy of [0.85, 0.95, 1, undefined]) {
    for (const load of [8, 14, 26]) assert.deepEqual([says(own(load, busy)), own(load, busy).decidedBy], [byLoad(load), 'load'], `${busy} at ${load}`)
  }
  assert.equal(says(own(26, 0.95)), 'full: processors, load 2.6x its cores')
  assert.equal(own(26, 0.84).decidedBy, 'real use')
  // The number says which one decides, and beside it stand both.
  const line = (r: Room) => /load [\d.]+x its \d+ cores.*?, (?=memory)/.exec(roomLine(r, NOW))?.[0]
  assert.equal(line(own(26, 0.42)), 'load 2.6x its 10 cores, processors 42% busy, ')
  assert.equal(line(own(26, 0.95)), 'load 2.6x its 10 cores, processors 95% busy, ')
  assert.equal(line(own(26)), 'load 2.6x its 10 cores, how busy its processors are is not known, ')
  assert.equal(line(room({ usage: usage(steady(26, 20)) })), 'load 2.6x its 10 cores, ')
  assert.deepEqual([own(26, 0.42), own(26, 0.95), own(26)].map((r) => roomLine(r, NOW).split(' busy with one more ')).map(([n, rest]) => [n, rest.split(';')[0]]), [['63%', '(memory)'], ['270%', '(load)'], ['at most 270%', '(load)']])
})

/** The same without a load, as on Windows. */
const blind = (busy?: number, more: Host = {}, workers = 0, free = 0.5) => {
  const u = usage(steady(0, 20), free, NOW, workers, [], busy)
  return room({ local: true, usage: { ...u, readings: u.readings.map((r) => ({ ...r, load: null })) }, ...more }, workers)
}

test('without any load, as on Windows, the real use is enough until 85%, and of another device nothing is known', () => {
  assert.deepEqual([says(blind(0.4)), blind(0.4).load, blind(0.4).oneWorker?.cores], ['room: room for 2 more', null, { value: 2, how: 'start' }])
  assert.ok(roomLine(blind(0.4), NOW).includes('; 10 cores, processors 40% busy, memory 32 of 64 GB free, '))
  for (const r of [blind(), blind(undefined, { local: false })]) assert.deepEqual([says(r), r.decidedBy, r.memoryFor], ['not known: it does not say what its load is', null, 2])
  // Only a version that runs on Windows can tell it there.
  assert.equal(blind(undefined, { local: false }).noRealUse, 'Bot Trace 0.24.1 or newer there would tell the real use')
  assert.equal(room({}).noRealUse, 'Bot Trace 0.24.0 or newer there would tell the real use')
})

// Why full, and neither "not known" nor "maybe full": that its processors are as good as busy was measured, and what the
// real use can't show, how much more waits, can only make it busier. "Not known" would hide that just when it matters, and
// "maybe" is for a device that can be less busy than it looks, so it invites one more worker. Why only "over 100%": the
// others have the load in their number, which goes far above that. With a number from its real use, like 97%, this one would
// stand before them all as the least busy, and take the next worker.
test('from 85% on a device without a load is full, says how busy it is, and never stands before one with a number', () => {
  for (const busy of [0.85, 0.92, 1]) {
    const r = blind(busy)
    assert.deepEqual([says(r), r.maybe, r.decidedBy, r.busyWithOneMore, more(r)], [`full: processors, ${Math.round(busy * 100)}% busy`, false, 'real use', null, [0, 0, 'processors', 'processors']])
  }
  assert.ok(roomLine(blind(0.92), NOW).startsWith('over 100% busy with one more (real use); full: processors, 92% busy; room for no more; one worker counts as 2 cores'))
  assert.equal(blind(0.84).word, 'busy', 'just under it still has room if slower')
  // Nothing else is said to be the reason, and what else ends the room is not left out.
  assert.equal(says(blind(0.92, {}, 3)), 'full: processors, 92% busy')
  assert.equal(says(blind(0.92, { mostWorkers: 3, restartedAt: NOW - 20 * MINUTE }, 3, 0.1)), 'full: processors, 92% busy; memory, 10% free; the setting, at most 3 workers; restarted 20m ago')
  // Behind a device with 23 times its cores to do, and before one of which nothing is known.
  const pc = { local: true, usage: { ...usage(steady(0, 20), 0.5, NOW, 0, [], 0.92) } }
  pc.usage.readings = pc.usage.readings.map((r) => ({ ...r, load: null }))
  assert.deepEqual(roomsOf(snapOf({ 'Attic Box': { reached: false }, 'Desk PC': pc, 'Build Box': at(228) }), NOW).map((r) => [r.mac, r.word]), [['Build Box', 'full'], ['Desk PC', 'full'], ['Attic Box', 'not known']])
  // With a load the load decides, as ever.
  assert.equal(says(own(11, 0.92)), 'busy: processors, load 1.1x its cores')
})

test('what an older version stored stays valid: readings without the processors, and workers with one time only', () => {
  const stored = (busy?: unknown, opened?: unknown) => {
    const s = JSON.parse(JSON.stringify(snapOf({ 'Build Box': { local: true, usage: usage(steady(14, 20), 0.5, NOW, 1) } }, workers('Build Box', 1, 60, 2), { liveUnknown: [{ mac: 'Build Box', doing: null, began: NOW - 5 * MINUTE, opened: null }] })))
    for (const r of s.hosts[0].usage.readings) if (busy !== undefined) r.busy = busy
    for (const w of [...s.liveWorkers, ...s.liveUnknown]) if (opened === undefined) delete w.opened
    return normalizeSnapshot(s)!
  }
  const old = stored()
  assert.equal(old.hosts[0].usage?.readings.length, 10)
  assert.ok(old.hosts[0].usage?.readings.every((r) => !('busy' in r)))
  assert.deepEqual([...old.liveWorkers, ...old.liveUnknown].map((w) => w.opened), [NOW - HOUR, NOW - 5 * MINUTE], 'since the one time that is there')
  const [r] = roomsOf(old, NOW)
  assert.deepEqual([r.word, r.startedLately, r.processors], ['busy', 1, { busy: null }])
  // What this version stores comes back, and what is no part of a time counts as not known.
  assert.deepEqual(roomsOf(stored(0.42, true), NOW)[0].processors, { busy: 0.42 })
  assert.deepEqual([...stored(0.42, true).liveWorkers, ...stored(0.42, true).liveUnknown].map((w) => w.opened), [NOW - 2 * MINUTE, null])
  for (const odd of [null, 'high', -0.1, 42]) assert.deepEqual(roomsOf(stored(odd), NOW)[0].processors, { busy: null }, String(odd))
})

test('one reading alone does not make a device look full or free, and a peak is over once it ended 6 minutes ago', () => {
  assert.equal(room({ usage: usage([3, 3, 3, 14, 3]) }).word, 'room')
  assert.equal(room({ usage: usage([3, 3, 3, 3, 30]) }).word, 'busy', 'three times its cores, just now')
  assert.equal(says(room({ usage: usage([26, 26, 26, 26, 10]) })), 'full: processors, load 2.1x its cores')
  // A peak of an hour. While its last reading is 4 minutes old it counts, and at 6 minutes no more.
  const ended = (minutes: number, later = 0) => says(room({ usage: usage([...steady(40, 60), ...steady(4, minutes)]) }, 0, NOW + later))
  assert.equal(ended(4), 'busy: processors, load 1.6x its cores')
  assert.equal(ended(6), 'room: room for 2 more')
})

test('the 5 minutes end at the newest reading, so that time alone changes neither the word nor a number', () => {
  const h = { usage: usage([4, 4, 22, 4, 4], 0.9) }
  const at = (seconds: number) => { const { word, more, load } = room(h, 0, NOW + seconds * 1000); return { word, more, load } }
  assert.deepEqual([at(0).word, at(0).load], ['busy', { average: 10, cores: 10, perCore: 1, readings: 3 }])
  for (const seconds of [1, 59, 60, 61, 119, 120, 360]) assert.deepEqual(at(seconds), at(0), `${seconds} s later`)
})

test('not known: not reachable, measured too long ago, too few readings, or no load at all', () => {
  const away = room({ reached: false, ok: false, errors: ['Could not reach Build Box'], readAt: { mail: NOW - 20 * MINUTE, items: null, workers: NOW - 30 * MINUTE, sessions: NOW - 19 * MINUTE, chats: null }, usage: usage(steady(4, 20), 0.5, NOW - 21 * MINUTE) }, 3)
  assert.equal(says(away), 'not known: not reachable')
  assert.deepEqual([away.more, away.openWorkers, away.startedLately, away.load, away.memory], [null, null, null, null, null])
  assert.equal(away.reachedAt, NOW - 19 * MINUTE)
  // Not even "full" from old data, and never "room".
  assert.equal(says(room({}, 0, NOW + RULE.tooOld)), 'room: room for 2 more')
  assert.equal(says(room({}, 0, NOW + RULE.tooOld + 1)), 'not known: last measured 6m ago')
  assert.equal(says(room({}, 9, NOW + 7 * MINUTE)), 'not known: last measured 7m ago')
  // One reading is too little, and two are enough: at first, and after one that failed.
  assert.equal(says(room({ usage: usage([4]) })), 'not known: only 1 reading so far')
  assert.deepEqual([says(room({ usage: usage([2, 6]) })), room({ usage: usage([2, 6]) }).load?.average], ['room: room for 2 more', 4])
  const without = (...missing: number[]) => { const u = usage(steady(4, 20)); return room({ usage: { ...u, readings: u.readings.filter((_, i) => !missing.includes(u.readings.length - 1 - i)) } }) }
  assert.deepEqual([without(1), without(2), without(1, 2)].map(says), ['room: room for 2 more', 'room: room for 2 more', 'not known: only 1 reading so far'])
  const never = room({ usage: null, usageError: 'unknown command' }, 2)
  assert.deepEqual([says(never), never.error, never.openWorkers, never.more, never.readAt], ['not known: not measured yet', 'unknown command', 2, null, null])
  const windows = usage(steady(0, 20))
  assert.equal(says(room({ usage: { ...windows, readings: windows.readings.map((r) => ({ ...r, load: null })) } })), 'not known: it does not say what its load is')
  // A worker runs on a server that nobody reads.
  const [, other] = roomsOf(snapOf({ 'Build Box': {} }, workers('Attic Box', 1)), NOW)
  assert.deepEqual([other.mac, says(other)], ['Attic Box', 'not known: Bot Trace does not read it'])
})

test('a device that was restarted in the last half hour says so where its processors are the reason, and nowhere else', () => {
  const ago = (minutes: number | null, load = 26, free = 0.5) => says(room({ ...at(load, free), restartedAt: minutes === null ? null : NOW - minutes * MINUTE }))
  assert.equal(ago(10), 'full: processors, load 2.6x its cores; restarted 10m ago')
  assert.equal(ago(10, 14), 'busy: processors, load 1.4x its cores; restarted 10m ago')
  assert.equal(ago(29), 'full: processors, load 2.6x its cores; restarted 29m ago')
  for (const minutes of [30, 40, null]) assert.equal(ago(minutes), 'full: processors, load 2.6x its cores', String(minutes))
  assert.equal(ago(10, 26, 0.1), 'full: processors, load 2.6x its cores; memory, 10% free; restarted 10m ago')
  // Its memory does not come back with time, and where there is room nothing has to be explained.
  assert.equal(ago(10, 4, 0.1), 'full: memory, 10% free')
  assert.equal(ago(10, 4), 'room: room for 2 more')
})

test('a disk is short of space under 5% or 20 GB, a small one under a tenth, and that decides nothing', () => {
  const at = (free: number, total: number) => room({ usage: usage(steady(4, 20)), disk: { free: free * 1e9, total: total * 1e9 } })
  for (const [total, limit] of [[64, 6.4], [128, 12.8], [200, 20], [256, 20], [400, 20], [500, 25], [995, 49.75], [4000, 200]]) {
    assert.deepEqual([at(limit - 0.1, total).disk?.low, at(limit + 0.1, total).disk?.low], [true, false], `${total} GB`)
  }
  assert.equal(at(99, 995).disk?.low, false)
  // Without any space left the word, the reason and the room are the same.
  const { disk: _, ...none } = at(0, 995)
  const { disk: __, ...plenty } = at(900, 995)
  assert.deepEqual(none, plenty)
  assert.ok(roomLine(at(0, 995), NOW).includes('disk nearly full: 0 of 995 GB free') && !roomLine(at(99, 995), NOW).includes('disk'))
  assert.equal(room({ usage: usage(steady(4, 20)) }).disk, null)
})

test('the limit of the settings holds whatever the estimate says, and never makes more room', () => {
  assert.deepEqual(more(room({ ...at(4, 0.5, 2, LIGHT), mostWorkers: 5 }, 2)), [3, 3, 'setting', 'setting'])
  assert.deepEqual(more(room({ ...at(4, 0.5, 2, LIGHT), mostWorkers: 50 }, 2)), [6, 11, 'processors', 'memory'])
  assert.equal(says(room({ ...at(4, 0.5, 2, LIGHT), mostWorkers: 2 }, 2)), 'full: the setting, at most 2 workers')
  assert.equal(says(room({ ...at(4), mostWorkers: 0 })), 'full: the setting, at most 0 workers', 'a server that is to take none')
  assert.equal(says(room({ ...at(14, 0.5, 0, LIGHT), mostWorkers: 1 })), 'busy: processors, load 1.4x its cores')
  // That it has as many as it may have is known without a measuring; that there is room is not.
  const never = { usage: null, mostWorkers: 1 }
  assert.deepEqual([says(room(never, 1)), more(room(never, 1))], ['full: the setting, at most 1 worker', [0, 0, 'setting', 'setting']])
  assert.equal(room(never).word, 'not known')
  assert.equal(room({ ...never, reached: false }, 1).word, 'not known')
})

test('a device without load numbers is not known, but says what its memory has room for', () => {
  const blind = usage(steady(0, 20), 0.5, NOW, 0, LIGHT.map((h) => ({ ...h, load: null })))
  const r = room({ usage: { ...blind, readings: blind.readings.map((x) => ({ ...x, load: null })) } })
  assert.equal(says(r), 'not known: it does not say what its load is')
  assert.deepEqual([r.more, r.memoryFor, r.oneWorker?.cores, r.load], [null, 11, null, null])
  assert.equal(roomLine(r, NOW), 'not known: it does not say what its load is; its memory has room for 11 more; one worker takes about 2 GB (learned from 3 days with 0 to 3 open workers); 10 cores, memory 32 of 64 GB free, 0 open workers, measured 16:00')
})

test('without a load, not reachable, measured too long ago or not at all: no number, and never 0', () => {
  const blind = usage(steady(0, 20), 0.5, NOW, 0, LIGHT)
  const none: [string, Room][] = [
    ['no load', room({ usage: { ...blind, readings: blind.readings.map((r) => ({ ...r, load: null })) } })],
    ['not reachable', room({ ...at(4), reached: false })],
    ['too old', room(at(4), 0, NOW + RULE.tooOld + 1)],
    ['one reading', room({ usage: usage([4]) })],
    ['never measured', room({ usage: null })],
    ['never measured, and full by its setting', room({ usage: null, mostWorkers: 1 }, 1)],
    ['nobody reads it', roomsOf(snapOf({}, workers('Attic Box', 1)), NOW)[0]]
  ]
  for (const [why, r] of none) {
    assert.equal(r.busyWithOneMore, null, why)
    assert.ok(!roomLine(r, NOW).includes('busy with one more'), roomLine(r, NOW))
  }
  const [box] = nowOf(snapOf({ 'Build Box': { usage: null } })).roomForNewWorker.servers
  assert.equal(box.busyWithOneMore, null)
})

test('the order: a small device at 60 comes before a large one at 80 that has room for more', () => {
  const rooms = roomsOf(snapOf({ 'Build Box': sized(at(24.6, 0.8, 0, LIGHT), 32, 128), Laptop: sized(at(1.4, 0.8, 0, LIGHT), 4, 16) }), NOW)
  assert.deepEqual(rooms.map((r) => [r.mac, index(r), r.more?.fast]), [['Laptop', '60 load', 2], ['Build Box', '80 load', 7]])
  // By the number before it is rounded: both show 72.
  const close = roomsOf(snapOf({ Attic: at(5.24, 0.9), Zoo: at(5.22, 0.9) }), NOW)
  assert.deepEqual(close.map((r) => [r.mac, index(r)]), [['Zoo', '72 load'], ['Attic', '72 load']])
})

test('the order where all are above 100: the least busy is still the first, whether it has room if slower or none', () => {
  const snap = snapOf({ 'Attic Box': at(30, 0.9), 'Build Box': at(13, 0.9), Cellar: at(1, 0.155, 0, LIGHT), Desk: at(9, 0.9), Engine: at(20, 0.9) })
  const rooms = roomsOf(snap, NOW)
  assert.deepEqual(rooms.map((r) => `${r.mac} ${index(r)} ${r.word}`), ['Cellar 103 memory full', 'Desk 110 load busy', 'Build Box 150 load busy', 'Engine 220 load full', 'Attic Box 320 load full'])
  const lines = nowText(nowOf(snap)).split('\n').filter((l) => l.includes('% busy with one more ('))
  assert.deepEqual(lines.map((l) => Number(/: (?:at most )?(\d+)% busy/.exec(l)![1])), [103, 110, 150, 220, 320])
})

test('the order: by how busy each is; then those at the most workers of their setting, then those without a number; the same in now.txt', () => {
  const snap = snapOf({ 'Attic Box': { reached: false }, 'Build Box': at(30), Cellar: at(14, 0.9), Desk: at(6, 0.9), Engine: at(3, 0.9), Far: at(3, 0.9, 0, LIGHT), Garage: at(24, 0.9), Hall: at(12, 0.9), Inn: { ...at(1, 0.9), mostWorkers: 1 }, Jetty: { ...at(1, 0.9, 1), mostWorkers: 1 }, Kiosk: { usage: null, mostWorkers: 0 } }, workers('Jetty', 1))
  const order = roomsOf(snap, NOW).map((r) => `${r.mac} ${r.busyWithOneMore?.percent ?? '-'} ${r.word} ${r.more ? `${r.more.fast} ${r.more.slower}` : '-'}`)
  assert.deepEqual(order, ['Inn 30 room 1 1', 'Far 40 room 7 17', 'Engine 50 room 3 6', 'Desk 80 room 2 6', 'Hall 140 busy 0 4', 'Cellar 160 busy 0 3', 'Garage 260 full 0 0', 'Build Box 320 full 0 0', 'Jetty 30 full 0 0', 'Kiosk - full 0 0', 'Attic Box - not known -'])
  const block = nowText(nowOf(snap)).split('\n\n').find((p) => p.startsWith('ROOM FOR A NEW WORKER'))!.split('\n')
  assert.deepEqual(block.slice(3).map((l) => /^- ([^:]+): (?:(?:at most )?(\d+)% busy with one more \(\w+\); )?(?:maybe )?(room|busy|full|not known)/.exec(l)?.slice(1).map((part) => part ?? '-').join(' ')), order.map((o) => o.replace(/( \d+ \d+| -)$/, '')))
})

test('the last 5 hours tell the middle and the high value and never the word; with less it says how long', () => {
  // Hours of work, then some calm minutes.
  const loads = [...Array.from({ length: 130 }, (_, i) => 20 + (i % 10)), ...steady(3, 20)]
  const r = room({ usage: usage(loads, 0.3) })
  assert.equal(says(r), 'room: room for 1 more')
  assert.deepEqual(r.usual?.load, { middle: 2.4, high: 2.8 })
  assert.deepEqual(r.usual?.memory, { middle: 0.7, high: 0.7 })
  assert.equal(NOW - r.usual!.since, 278 * MINUTE)
  // Older ones do not count, also where they are still stored.
  assert.deepEqual(room({ usage: usage([...steady(40, 300), ...steady(4, 300)]) }).usual?.load, { middle: 0.4, high: 0.4 })
  assert.equal(room({}, 0, NOW + 6 * HOUR).usual, null)
})

test('the block in now.txt: how busy it is, the word, both numbers, what one worker takes and how that is known, and when', () => {
  const live = [...workers('Laptop', 1, 3), ...workers('Laptop', 1, 15), ...workers('Build Box', 4)]
  const away = { reached: false, ok: false, errors: ['Could not reach "Attic Box"'], usage: null, readAt: { mail: NOW - 49 * MINUTE, items: null, workers: null, sessions: null, chats: null } }
  const snap = snapOf(
    {
      Laptop: { usage: usage(steady(14, 20), 0.6, NOW, 2), disk: { free: 41e9, total: 994e9 } },
      'Build Box': { ...at(4, 0.5, 4, learned(30, 1.8, 4, [4])), mostWorkers: 4 },
      'Spare Box': at(4, 0.7, 0, learned(72, 1.8, 3)),
      'Attic Box': away,
      'Old Box': { usage: null, usageError: 'unknown command "memory"' }
    },
    live
  )
  const text = nowText(nowOf(snap))
  assert.ok(text.indexOf('READ AT') < text.indexOf('ROOM FOR A NEW WORKER') && text.indexOf('ROOM FOR A NEW WORKER') < text.indexOf('NEEDS THE OWNER'))
  const [heading, note, numbers, ...rows] = text.split('\n\n').find((p) => p.startsWith('ROOM FOR A NEW WORKER'))!.split('\n')
  assert.deepEqual([heading, note], ['ROOM FOR A NEW WORKER, the least busy server first', `${ROOM_NOTE} ${CAN_CHANGE}`])
  for (const part of ['Busy with one more is the larger of two', 'Up to 100% one more fits at full speed', '1x the cores', 'until 2x', '15% of the memory', '"about"', '"at most"', 'more than 6 minutes']) assert.ok(numbers.includes(part), part)
  assert.deepEqual(rows, [
    '- Spare Box: at most 58% busy with one more (load); room for 3 more, up to 8 more if slower is all right; one worker takes about 1.8 cores and 3 GB (learned from 3 days with 0 to 3 workers at work); load 0.4x its 10 cores, memory 45 of 64 GB free, 0 open workers, measured 16:00',
    '- Laptop: at most 160% busy with one more (load); maybe busy: processors, load 1.4x its cores; by its load no room at full speed, up to 3 more if slower is all right; one worker counts as 2 cores and 8 GB (start value, still learning); load 1.4x its 10 cores, memory 38 of 64 GB free, 2 open workers, 1 started or opened again in the last 15 minutes, disk nearly full: 41 of 994 GB free, measured 16:00',
    '- Build Box: 71% busy with one more (memory); full: the setting, at most 4 workers; room for no more; one worker takes at most 2.1 cores and 6.5 GB (learned from 30 hours with 4 workers at work); load 0.4x its 10 cores, memory 32 of 64 GB free, 4 open workers of at most 4, measured 16:00',
    `- Old Box: not known: not measured yet ("unknown command 'memory'"); 0 open workers`,
    '- Attic Box: not known: not reachable; last reached 15:11'
  ])
  // Three devices, the note and the heading stay in the few lines that a bot reads at once.
  assert.ok([note, numbers, ...rows.slice(0, 3)].length <= 12)
})

test('nothing in the text or in now.json tells a bot to wait or what to choose', () => {
  const now = nowOf(snapOf({ 'Build Box': at(30), Laptop: at(4) }))
  const said = `${JSON.stringify(now.roomForNewWorker)} ${nowText(now).split('\n\n').find((p) => p.startsWith('ROOM FOR'))}`
  assert.ok(!/\b(wait|ask|look again|choose|pick|should|must|do not|instead)\b/i.test(said), said)
  assert.ok(said.includes('can have changed since this was read'))
})

test('now.json has the same, with the rule and the last 5 hours, and nothing of this very moment', () => {
  const now = nowOf(snapOf({ 'Build Box': { usage: usage([...steady(4, 40), 37], 0.5, NOW, 2, LIGHT) }, 'Attic Box': { reached: false, usage: null } }, workers('Build Box', 2, 5)))
  const [box, attic] = now.roomForNewWorker.servers
  const [GB, day] = [2 ** 30, '2026-12-14T']
  assert.deepEqual(box, {
    server: 'Build Box', word: 'busy', why: 'processors, load 1.5x its cores', maybe: true, noRealUse: 'Bot Trace 0.24.0 or newer there would tell the real use', error: null, busyWithOneMore: { percent: 160, by: 'load', atMost: true },
    more: { fast: 0, slower: 5, fastLimit: 'processors', slowerLimit: 'processors' }, memoryFor: 11,
    oneWorker: { cores: { value: 1, how: 'compared' }, memory: { value: 2 * GB, how: 'compared' }, learnedFromHours: 72, workersSeen: { least: 0, most: 3, which: 'at work' } },
    mostWorkers: null, openWorkers: 2, startedLately: 2, atRest: 0, size: { cores: 10, memory: 64 * GB },
    load: { average: 15, cores: 10, perCore: 1.5, readings: 3 },
    memory: { available: 32 * GB, total: 64 * GB }, processors: null, decidedBy: 'load',
    usual: { since: `${day}15:20:00.000Z`, load: { middle: 0.4, high: 0.4 }, memory: { middle: 0.5, high: 0.5 } },
    readAt: `${day}16:00:00.000Z`, reachedAt: `${day}16:00:00.000Z`, disk: null, restartedAt: null
  })
  assert.deepEqual([attic.word, attic.more, attic.oneWorker, attic.load, attic.usual, attic.readAt], ['not known', null, null, null, null, null])
  assert.equal(now.roomForNewWorker.rule, `${RULE_WORDS} ${LEARN_WORDS}`)
  assert.ok(!JSON.stringify(now.roomForNewWorker).includes('37'), 'the newest reading alone')
})

/** So many hours as they are stored, the newest first: none or one or two workers at work, and what else ran there. */
const stored = (load: (n: number) => number, used: (n: number) => number) => Array.from({ length: 27 }, (_, i) => ({ at: NOW - (i + 1) * HOUR, workers: i % 3, atWork: i % 3, readings: 30, load: load(i % 3), used: used(i % 3), busy: null }))
/** The device as the plugin reads it from its storage, with nothing running there now. */
const reopened = (hours: ReturnType<typeof stored>) => normalizeSnapshot(JSON.parse(JSON.stringify(snapOf({ 'Build Box': at(1, 0.8, 0, hours) }))))!

test('a device that only had a few workers beside other work has room, and the list says why it counts with the start value', () => {
  // With one or two workers there, somebody also built things: up to 0.21.0 each seemed to take 8 cores and 16 GB.
  const [box] = roomsOf(reopened(stored((n) => (n ? 14 : 1), (n) => (n ? 45 : 10))), NOW)
  assert.equal(says(box), 'room: room for 4 more, up to 5 more if slower is all right')
  assert.ok(roomLine(box, NOW).includes('; one worker counts as 2 cores and 8 GB (start value, too few hours with 4 or more workers at work); load 0.1x'), roomLine(box, NOW))
  // Where only one of the two is known, each says for itself where it comes from.
  const line = (hours: ReturnType<typeof stored>) => roomLine(roomsOf(reopened(hours), NOW)[0], NOW).split('; one worker ')[1].split('; load')[0]
  assert.equal(line(stored((n) => (n ? 14 : 1), (n) => 10 + 3 * n)), 'counts as 2 cores and about 3 GB (cores: start value, too few hours with 4 or more workers at work; memory: learned from 27 hours with 0 to 2 open workers)')
  assert.equal(line(stored((n) => 1 + 1.2 * n, (n) => (n ? 45 : 10))), 'takes about 1.2 cores and 8 GB (cores: learned from 27 hours with 0 to 2 workers at work; memory: start value, too few hours with 4 or more open workers)')
  // On the device Bot Trace runs on, the real use can be known for an hour only, and the memory for longer.
  const fresh = stored((n) => 1 + n, (n) => 10 + 3 * n).map((h, i) => ({ ...h, busy: i === 1 ? 0.2 : null }))
  assert.equal(line(fresh as typeof fresh & ReturnType<typeof stored>), 'counts as 2 cores and about 3 GB (cores: start value, still learning; memory: learned from 27 hours with 0 to 2 open workers)')
})

test('after the update from 0.21.1 the cores are learned anew, by the workers at work, and the list says so', () => {
  // 4 to 13 open workers, most of them at rest: 0.21.1 made 0.5 cores of that for each, and room for 18 more.
  const before = Array.from({ length: 72 }, (_, i) => ({ at: NOW - (i + 1) * HOUR, workers: 4 + (i % 10), readings: 30, load: 2 + 0.2 * (i % 10), used: 12 + 2 * (i % 10), busy: null }))
  const [box] = roomsOf(reopened(before as ReturnType<typeof stored>), NOW)
  assert.equal(says(box), 'room: room for 4 more, up to 9 more if slower is all right')
  assert.ok(roomLine(box, NOW).includes('; one worker counts as 2 cores and about 2 GB (cores: start value, still learning; memory: learned from 3 days with 4 to 13 open workers); load'), roomLine(box, NOW))
  // Some hours with workers at work, and both are known again.
  const [later] = roomsOf(reopened([...before, ...Array.from({ length: 6 }, (_, i) => ({ ...before[i], atWork: i % 2 ? 6 : 1, load: i % 2 ? 16 : 3.5 }))].slice(6) as ReturnType<typeof stored>), NOW)
  assert.ok(roomLine(later, NOW).includes('; one worker takes about 2.5 cores and 2 GB (learned from 6 hours with 1 to 6 workers at work); load'), roomLine(later, NOW))
})

test('the list says how many of the open workers rest, and keeps no room for them', () => {
  const doing = (...all: Snapshot['liveWorkers'][number]['doing'][]) => workers('Build Box', all.length).map((w, i) => ({ ...w, doing: all[i] }))
  const box = (live: Snapshot['liveWorkers'], more: Host = {}) => roomsOf(snapOf({ 'Build Box': { ...at(4, 0.9, live.length, LIGHT), ...more } }, live), NOW)[0]
  const some = box(doing('working', 'resting', 'command', 'resting', 'answer', 'resting', null))
  assert.equal(some.atRest, 3)
  assert.ok(roomLine(some, NOW).includes(', 7 open workers, 3 at rest, measured'), roomLine(some, NOW))
  assert.ok(roomLine(box(doing('resting', 'working'), { mostWorkers: 4 }), NOW).includes(', 2 open workers of at most 4, 1 at rest, '))
  // Where none rests there is nothing to say, and where nobody can say, nothing either.
  assert.ok(!roomLine(box(doing('working', 'answer', null)), NOW).includes('at rest'))
  assert.equal(box(doing('resting'), { reached: false }).atRest, null)
  assert.deepEqual(more(some), more(box(doing(...Array(7).fill('working')))))
})

test('the rule in words has the numbers of the rule', () => {
  for (const part of ['against the 85% that may be used', 'Up to 100% one more fits', 'The least busy device is first', 'the most workers of its setting comes after', 'reaches 1x the processor cores', 'until 2x if slower', '15% of the memory is left', 'more than 6 minutes ago', 'fewer than 2 readings', 'last 5 minutes', 'half of its speed', 'all that runs or waits', 'while that is under 85%', 'tells it to the others', 'several times the real use', 'it can be no busier']) assert.ok(RULE_WORDS.includes(part), part)
  for (const part of ['last 7 days', '2 cores and 8 GB', 'such workers for 2 hours', 'the cores from the workers at work', 'the memory from all that are open', 'between 0.5 and 8 cores', 'between 1 and 16 GB', 'only if it shows with 4 or more workers']) assert.ok(LEARN_WORDS.includes(part), part)
  const line = roomLine(room({ usage: usage(steady(1, 20), 0.0999) }), NOW)
  assert.ok(line.includes('memory 6.4 of 64 GB free'), line)
  const from = (hours: number) => learnedWords(room(at(4, 0.5, 0, learned(hours, 1, 2))).oneWorker!)
  assert.deepEqual([from(1), from(20), from(47), from(48), from(168)], ['start value, still learning', 'learned from 20 hours', 'learned from 47 hours', 'learned from 2 days', 'learned from 7 days'])
})
