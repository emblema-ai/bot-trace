// What a device tells the others about itself: the line, what is made of it on both sides, and the log it stands in.
import { assert, test } from 'orca/testing'
import { CROWD_NOW, crowd, learned, liveRow, readOrca, steady, usage } from '../test/crowd'
import { renderDevicesTab } from './devices-view'
import { LOG, logKeeper } from './log'
import { nowOf, nowText } from './now'
import { RULE, ownNumbers, roomsOf, type Room } from './room'
import type { Snapshot } from './snapshot'
import { lastTold, lineOf, ownOf, type Own, type Told } from './told'

const NOW = CROWD_NOW
const MINUTE = 60_000
const GB = 2 ** 30
type Host = Snapshot['hosts'][number]

/** A computer as it is: what its own Bot Trace measures, and the load, which is all that the others can. */
type Device = { name: string; cores: number; gb: number; load: number; busy: number; free: number; workers: number; hours: ReturnType<typeof learned> }
const workersOf = (d: Device) => Array.from({ length: d.workers }, (_, i) => liveRow('Docs Bot', d.name, { dispatch: `ctx_${d.name}_${i}`, began: NOW - 60 * MINUTE }))
/** Measured on the device itself, with its real use, or from another one. */
const measured = (d: Device, itself: boolean) => ({ ...usage(steady(d.load, 20), d.free, NOW, d.workers, itself ? d.hours.map((h) => ({ ...h, busy: h.load! / d.cores })) : d.hours.map((h) => ({ ...h, load: h.load! * 3.4 })), itself ? d.busy : undefined), cores: d.cores, total: d.gb * GB })
const lineFor = (d: Device) => lineOf(ownNumbers(measured(d, true), workersOf(d), NOW)!)
/** The list as it looks on one of them. `told`: what the log of each other one has; its own line it goes by itself. */
const seenFrom = (viewer: Device, all: readonly Device[], told: (d: Device) => Told | null, now = NOW): Snapshot => ({
  ...crowd({ bots: 0, pairs: 0 }),
  macs: all.map((d) => d.name),
  hosts: all.map((d): Host => readOrca(d.name, { local: d === viewer, usage: measured(d, d === viewer), told: d === viewer ? { at: NOW, line: lineFor(d) } : told(d) }, now)),
  liveWorkers: all.flatMap(workersOf)
})
const numbers = (snap: Snapshot, now = NOW) => roomsOf(snap, now).map((r) => `${r.mac} ${r.busyWithOneMore!.atMost ? 'at most ' : ''}${r.busyWithOneMore!.percent} ${r.busyWithOneMore!.by}`)

// As two devices were on one day: both a little over half busy, with a load of about 3 times their cores.
const A: Device = { name: 'Laptop', cores: 10, gb: 32, load: 31, busy: 0.47, free: 0.6, workers: 5, hours: learned(72, 1.6, 1.4, [0, 2, 5, 6]) }
const B: Device = { name: 'Build Box', cores: 18, gb: 128, load: 48.6, busy: 0.78, free: 0.55, workers: 12, hours: learned(72, 1.6, 2.5, [0, 4, 8, 12]) }

test('two devices with a load of 3 times their cores: seen from both, each has the same number, and the order is the same', () => {
  // Without a word from the other one, each takes itself for free and the other one for full.
  assert.deepEqual(numbers(seenFrom(A, [A, B], () => null)).map((s) => s.replace(/\d+ load/, '')), ['Laptop 63 real use', 'Build Box at most '])
  assert.deepEqual(numbers(seenFrom(B, [A, B], () => null)).map((s) => s.replace(/\d+ load/, '')), ['Build Box 87 real use', 'Laptop at most '])
  // With it both see the same. The line was written up to a minute before it is read.
  const told = (d: Device): Told => ({ at: NOW - 50_000, line: lineFor(d) })
  const [fromA, fromB] = [seenFrom(A, [A, B], told), seenFrom(B, [B, A], told)]
  assert.deepEqual(numbers(fromA), ['Laptop 63 real use', 'Build Box 87 real use'])
  assert.deepEqual(numbers(fromB), numbers(fromA))
  // And everything else that is said of them, but what only a computer knows of itself.
  const said = (snap: Snapshot) => roomsOf(snap, NOW).map(({ mac, word, why, more, oneWorker, load, memory, processors, decidedBy }) => ({ mac, word, why, more, oneWorker, load, memory, processors, decidedBy }))
  assert.deepEqual(said(fromB), said(fromA))
  assert.deepEqual(said(fromA).map((r) => r.word), ['room', 'room'])
  const lines = (snap: Snapshot) => nowText(nowOf(snap)).split('\n').filter((l) => /^- (Laptop|Build Box): \d+% busy/.test(l)).map((l) => l.replace(/measured \d\d:\d\d/, ''))
  assert.equal(lines(fromA).length, 2)
  assert.deepEqual(lines(fromB), lines(fromA))
})

test('a worker that starts counts at once on both sides, also between two lines', () => {
  const told = (d: Device): Told => ({ at: NOW - 100_000, line: lineFor(d) })
  const more = (snap: Snapshot): Snapshot => ({ ...snap, liveWorkers: [...snap.liveWorkers, liveRow('Test Bench', A.name, { dispatch: 'ctx_new', began: NOW - 20_000 })] })
  assert.deepEqual(numbers(more(seenFrom(A, [A, B], told))), ['Laptop 79 real use', 'Build Box 87 real use'])
  assert.deepEqual(numbers(more(seenFrom(B, [A, B], told))), ['Laptop 79 real use', 'Build Box 87 real use'])
})

test('without a line that is fresh and whole a device goes by its load again, as the most it can be, and the panel says why', () => {
  const line = lineFor(B)
  const from = (told: Told | null, more: Partial<Host> = {}, now = NOW) => {
    const snap = seenFrom(A, [A, B], () => told)
    snap.hosts = snap.hosts.map((h) => (h.local ? h : { ...h, ...more }))
    const box = roomsOf(snap, now).find((r) => r.mac === B.name)!
    const html = renderDevicesTab(snap, now, { folds: new Set(), details: false })
    return { box, says: /<p class="dev-load">(.*?)<\/p>/.exec(html)?.[1].replace(/&quot;/g, '"') ?? null, card: renderDevicesTab(snap, now, { folds: new Set(), details: false, picked: B.name }) }
  }
  assert.deepEqual([from({ at: NOW, line }).box.busyWithOneMore, from({ at: NOW, line }).says], [{ percent: 87, by: 'real use', atMost: false }, null])
  const AT_MOST = '"At most" is by the load alone, which can be several times the real use. Build Box: '
  const cases: [string, ReturnType<typeof from>][] = [
    ['Bot Trace 0.24.0 or newer there would tell the real use.', from(null)],
    ['Bot Trace there last told the real use 7m ago.', from({ at: NOW - RULE.tooOld - MINUTE, line })],
    ['what Bot Trace there tells cannot be read.', from({ at: NOW, line: line.slice(0, 60) })],
    ['what Bot Trace there tells cannot be read.', from({ at: NOW, line: line.replace('"busy":0.78', '"busy":78') })],
    ['Bot Trace there is newer: update this one too.', from({ at: NOW, line: line.replace('device v1', 'device v2') })],
    ['the log of Bot Trace there cannot be read.', from(null, { toldError: 'orca plugin logs failed: not allowed' })],
    ['Bot Trace there does not know the real use yet.', from({ at: NOW, line: line.replace('"busy":0.78', '"busy":null') })]
  ]
  for (const [why, { box, says, card }] of cases) {
    assert.deepEqual([box.busyWithOneMore!.by, box.busyWithOneMore!.atMost, box.decidedBy, box.word, box.maybe], ['load', true, 'load', 'full', true], why)
    assert.ok(box.busyWithOneMore!.percent > 270, why)
    assert.equal(says, AT_MOST + why)
    // Picked, the card says the same.
    assert.match(card, /<span>at most<\/span> <b>\d+%<\/b> <span>busy with one more worker<\/span> <span>by its load<\/span>/)
    assert.ok(card.includes(`<p class="spot-hint">By the load alone, which can be several times the real use. ${why[0].toUpperCase()}${why.slice(1)}</p>`), why)
    assert.match(card, /<b>Maybe full:<\/b> processors, load 2\.7x its cores/)
  }
  // Its line is good for as long as a reading is.
  assert.equal(from({ at: NOW - RULE.tooOld, line }).box.decidedBy, 'real use')
})

test('one device by its real use and one by its load: known to have room goes before maybe', () => {
  const none = () => null
  const box = (load: number, more: Partial<Device> = {}): Device => ({ ...B, name: 'Attic Box', load, hours: [], ...more })
  const order = (here: Device, other: Device) => numbers(seenFrom(here, [other, here], none)).map((s) => s.replace(' real use', '').replace(' load', ''))
  // At a load of 2.7 times its cores it can have room, or none: nobody knows. The other one has room for sure, so a
  // worker there is at full speed for sure. So the number by the load counts as what it is, the most it can be.
  assert.deepEqual(order(A, box(48.6)), ['Laptop 63', 'Attic Box at most 281'])
  // Is it less busy even so, it comes first: that it can only be less does no harm.
  assert.deepEqual(order(A, box(8, { free: 0.8 })), ['Attic Box at most 56', 'Laptop 63'])
  // It is not left out for ever: once the processors of the other one are over 85% busy, that one goes by its load too,
  // and like is compared with like.
  assert.deepEqual(order({ ...A, busy: 0.9 }, box(20)).map((s) => s.replace(/\d+$/, '')), ['Attic Box at most ', 'Laptop '])
  // Full by its memory it is for sure, whatever its load.
  const [, full] = roomsOf(seenFrom(A, [A, box(48.6, { free: 0.12 })], none), NOW)
  assert.deepEqual([full.word, full.maybe], ['full', false])
})

test('the line has numbers and their fixed names, and nothing of anybody; what comes back is what went in', () => {
  const NAMES = /"(readings|busy|load|free|workers|cores|memory|hours|seen)":/g
  for (const d of [A, B]) {
    const line = lineFor(d)
    assert.match(line.replace(/^device v1 /, '').replace(NAMES, ''), /^[\d.,[\]{}]+$/)
    assert.ok(line.length < 200, line)
    const [own, back] = [ownNumbers(measured(d, true), workersOf(d), NOW)!, ownOf(line) as Own]
    assert.ok(Math.abs(back.takes.cores!.value - own.takes.cores!.value) < 0.001 && back.takes.cores!.how === own.takes.cores!.how)
    assert.equal(lineOf(back), line)
  }
  // What it can't know it leaves out.
  const windows = ownNumbers({ ...measured(A, true), readings: measured(A, false).readings.map((r) => ({ ...r, load: null })) }, [], NOW)!
  assert.match(lineOf({ ...windows, takes: { ...windows.takes, cores: null, seen: null } }), /"busy":null,"load":null.*"cores":null.*"seen":null/)
})

test('a line that is not whole, or has what cannot be, is broken; one more number is not', () => {
  const line = lineFor(A)
  const swap = (from: string | RegExp, to: string) => {
    assert.notEqual(line.replace(from, to), line, String(from))
    return ownOf(line.replace(from, to))
  }
  for (const [from, to] of [['}', ''], ['"free":0.6', '"free":1.6'], ['"free":0.6,', ''], ['"load":31', '"load":-1'], ['"load":31', '"load":"31"'], ['"readings":3', '"readings":0'], [/"cores":\[[\d.]+,/, '"cores":[0,'], [/"cores":\[([\d.]+),\d/, '"cores":[$1,9'], [/"memory":\[.*?\]/, '"memory":null'], [/"seen":\[/, '"seen":[99999,'], [/\{.*/, 'null'], [/\{.*/, '[]']] as const) assert.equal(swap(from, to), 'broken', String(from))
  assert.equal(swap('v1', 'v2'), 'newer')
  assert.deepEqual(swap('"free"', '"later":7,"free"'), ownOf(line))
})

test('of a whole log the last line counts, whatever else stands in it, and an old one does not hide a newer version', () => {
  const [old, line] = [lineFor(A), lineFor({ ...A, busy: 0.5 })]
  const row = (minutes: number, text: unknown) => ({ ts: NOW - minutes * MINUTE, level: 'info', line: text })
  assert.deepEqual(lastTold([row(5, old), row(3, line), row(2, 'Build Box does not answer: no answer in time'), row(1, `again, first at 2026-12-14 10:00 UTC: ${old}`), row(0, 7), { ts: 'now', line }]), { at: NOW - 3 * MINUTE, line })
  assert.equal(lastTold([row(1, 'opened item 12'), {}]), null)
  // One that was updated there, and one that writes both for the older ones.
  const later = line.replace('v1', 'v2')
  assert.equal(lastTold([row(4, line), row(2, later)])!.line, later)
  assert.equal(lastTold([row(2, line), row(2, later)])!.line, line)
})

test('the log keeps what went wrong, though a line of numbers comes every 2 minutes', () => {
  // As Orca does it: the last 200 lines.
  let lines: string[] = []
  let now = NOW
  const { log, numbers } = logKeeper((line) => (lines = [...lines, line].slice(-LOG.orcaKeeps)), () => now)
  for (let i = 1; i <= 40; i++) log(`fault ${i}`)
  for (let i = 0; i < 1500; i++) {
    now += 2 * MINUTE
    numbers('device v1 {}')
    if (i > 170) assert.ok(Array.from({ length: LOG.keep }, (_, k) => `fault ${k + 16}`).every((f) => lines.some((l) => l.endsWith(f))), `after ${i}`)
  }
  assert.equal(lines.filter((l) => l === 'again, first at 2026-12-14 16:00 UTC: fault 40').length, 1)
  // Most of the log is still numbers, for as long as the others need them.
  assert.ok(lines.filter((l) => l.startsWith('device')).length > 150)
})
