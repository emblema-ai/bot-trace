// What one worker takes, on made-up devices where the true answer is known: what is learned, how sure it
// says it is, and that no peak, no odd hour and no start of the computer moves it.
import { assert, test } from 'orca/testing'
import { LEARN, hoursOf, markSettling, takesOf, type Takes } from './learn'
import type { Hour, Reading, Usage } from './model'
import { normalizeSnapshot } from './snapshot'
import { crowd, readOrca } from '../test/crowd'

const GB = 2 ** 30
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const T0 = Date.parse('2026-12-07T00:00:00Z')

type Device = {
  cores: number
  gb: number
  hours: number
  /** How many workers are open in this hour, and how many of them are at work, which is all of them if nothing is
   * said, and null if it is not known. What each at work takes of the cores, what each open one has of the memory,
   * and what everything else takes then. */
  workers: (hour: number) => number
  atWork?: (hour: number, reading: number) => number | null
  each: { cores: number; gb: number }
  other: (hour: number) => { load: number; gb: number }
  noLoad?: boolean
  /** Changes a load after the fact: a peak. */
  peak?: (load: number, hour: number, reading: number) => number
  /** How busy the processors were at this load. */
  busy?: (load: number, hour: number) => number | undefined
}
/** Runs a device hour by hour, as the worker does: 30 readings each, then the summary. */
function run(d: Device): Takes {
  const usage: Usage = { cores: d.cores, total: d.gb * GB, readings: [], hours: [] }
  for (let h = 0; h < d.hours; h++) {
    const [n, other] = [d.workers(h), d.other(h)]
    usage.readings = Array.from({ length: 30 }, (_, i) => {
      // It goes up and down in waves of some minutes.
      const wave = 1 + 0.3 * Math.sin(i / 2 + h)
      const atWork = d.atWork ? d.atWork(h, i) : n
      const load = (atWork ?? n) * d.each.cores * wave + other.load
      const busy = d.busy?.(load, h)
      return { at: T0 + h * HOUR + i * 2 * MINUTE, load: d.noLoad ? null : (d.peak?.(load, h, i) ?? load), free: 1 - (n * d.each.gb + other.gb) / d.gb, workers: n, ...(atWork !== null && { atWork }), ...(busy !== undefined && { busy }) }
    })
    usage.hours = hoursOf(usage, HOUR, T0 + (h + 1) * HOUR - 1)
  }
  return takesOf(usage, 2 * MINUTE, T0 + d.hours * HOUR)
}
/** Goes up and down between two numbers, one worker an hour. */
const between = (low: number, high: number) => (hour: number) => low + Math.abs((hour % (2 * (high - low))) - (high - low))
const near = (value: number, truth: number, by: number) => assert.ok(Math.abs(value - truth) <= by, `${value} is not near ${truth}`)

const BOX: Device = { cores: 12, gb: 64, hours: 72, workers: between(1, 5), each: { cores: 1.5, gb: 3 }, other: () => ({ load: 1, gb: 10 }) }

test('from times with few and with many workers it finds what one takes, also beside much other work', () => {
  for (const other of [{ load: 0.5, gb: 6 }, { load: 9, gb: 30 }]) {
    const t = run({ ...BOX, other: () => other })
    assert.deepEqual([t.cores?.how, t.memory.how], ['compared', 'compared'])
    near(t.cores!.value, 1.5, 0.15)
    near(t.memory.value / GB, 3, 0.1)
    assert.deepEqual([t.learnedFrom, t.seen], [72 * HOUR, { least: 1, most: 5, which: 'at work' }])
  }
  // A server with 64 cores and many workers beside other jobs, which come and go in their own time.
  const big = run({ ...BOX, cores: 64, gb: 256, hours: 120, workers: between(4, 30), other: (h) => ({ load: 10 + 10 * Math.sin(h * 1.7), gb: 40 }) })
  near(big.cores!.value, 1.5, 0.3)
  near(big.memory.value / GB, 3, 0.1)
  // A laptop that has a worker now and then.
  const laptop = run({ ...BOX, cores: 8, gb: 16, hours: 48, workers: (h) => (h % 6 === 0 ? 1 : 0), other: () => ({ load: 1, gb: 7 }), each: { cores: 1.2, gb: 1.5 } })
  near(laptop.cores!.value, 1.2, 0.15)
  near(laptop.memory.value / GB, 1.5, 0.1)
})

test('while the number of workers never changes it takes all that is in use, and says "at most"', () => {
  const t = run({ ...BOX, workers: () => 4 })
  assert.deepEqual([t.cores?.how, t.memory.how], ['shared', 'shared'])
  near(t.cores!.value, (4 * 1.5 + 1) / 4, 0.1)
  near(t.memory.value / GB, (4 * 3 + 10) / 4, 0.1)
  // Much other work beside them: too much for one worker, but never too little.
  const beside = run({ ...BOX, workers: () => 4, other: () => ({ load: 12, gb: 30 }) })
  near(beside.cores!.value, 4.5, 0.2)
  // Between 9 and 10 workers nothing can be told apart.
  assert.equal(run({ ...BOX, workers: between(9, 10) }).cores?.how, 'shared')
})

test('it learns too where the number of workers changes every few minutes', () => {
  const usage: Usage = { cores: 24, total: 128 * GB, readings: [], hours: [] }
  for (let h = 0; h < 48; h++) {
    usage.readings = Array.from({ length: 30 }, (_, i) => {
      const workers = 3 + ((h * 30 + i * 5) % 8)
      return { at: T0 + h * HOUR + i * 2 * MINUTE, load: 1.5 * workers + 4, free: 1 - (12 + 3 * workers) / 128, workers, atWork: workers }
    })
    usage.hours = hoursOf(usage, HOUR, T0 + (h + 1) * HOUR - 1)
  }
  const t = takesOf(usage, 2 * MINUTE, T0 + 48 * HOUR)
  assert.deepEqual([t.cores?.how, t.memory.how, t.learnedFrom], ['compared', 'compared', 48 * HOUR])
  near(t.cores!.value, 1.5, 0.1)
  near(t.memory.value / GB, 3, 0.1)
})

test('where it was busier without the workers, other work hides them, and nothing is made up', () => {
  const t = run({ ...BOX, workers: (h) => (h % 24 < 12 ? 0 : 3), other: (h) => ({ load: h % 24 < 12 ? 10 : 0.5, gb: 10 }) })
  assert.equal(t.cores?.how, 'shared')
  near(t.cores!.value, 1.5 + 0.5 / 3, 0.1)
  assert.equal(t.memory.how, 'compared')
})

/** By night nothing runs there, and by day somebody works at the computer, builds and all, beside one or two workers. */
const DESK: Device = { ...BOX, cores: 10, hours: 27, workers: (h) => (h % 24 < 12 ? 0 : 1 + (h % 2)), other: (h) => (h % 24 < 12 ? { load: 0.5, gb: 8 } : { load: 12 + (h % 5), gb: 40 }) }

test('with few workers, what else runs there never makes one look bigger than the start value', () => {
  const desk = run(DESK)
  assert.deepEqual([desk.cores, desk.memory, desk.learnedFrom, desk.seen], [{ value: 2, how: 'few' }, { value: 8 * GB, how: 'few' }, 27 * HOUR, { least: 0, most: 2, which: 'at work' }])
  // The same where the real use of the processors is known.
  assert.deepEqual(run({ ...DESK, busy: (load) => Math.min(1, load / 14) }).cores, { value: 2, how: 'few' })
  // Whenever the workers come and whatever the rest does meanwhile, on a small device as on a large one.
  let kept = 0
  for (const [cores, gb] of [[2, 8], [10, 64], [64, 256]])
    for (const most of [1, 2, 3])
      for (let shift = 0; shift < 12; shift++) {
        const other = (h: number) => 0.6 + 0.6 * Math.sin((h + shift) * 0.7) + ((h * 7 + shift) % 5 === 0 ? 0.8 : 0)
        const t = run({ ...DESK, cores, gb, hours: 60, workers: (h) => Math.floor((h % 17) / 4) % (most + 1), each: { cores: cores / 20, gb: gb / 40 }, other: (h) => ({ load: other(h) * cores, gb: (other(h) * gb) / 3 }) })
        const start = { cores: Math.min(2, cores / 2), memory: Math.min(8, gb / 4) * GB }
        assert.ok(t.cores!.value <= start.cores && t.memory.value <= start.memory, `${JSON.stringify(t)} with 0 to ${most} on ${cores} cores`)
        if (t.cores!.how === 'few') kept++
      }
  assert.ok(kept > 10, String(kept))
})

test('that a few workers take at most more than the start value says nothing; that they take at most less counts', () => {
  for (const n of [1, 2, 3]) {
    const t = run({ ...BOX, workers: () => n, other: () => ({ load: 9, gb: 40 }) })
    assert.deepEqual([t.cores, t.memory], [{ value: 2, how: 'few' }, { value: 8 * GB, how: 'few' }], `${n} workers`)
  }
  const less = run({ ...BOX, workers: () => 2, each: { cores: 0.7, gb: 2 }, other: () => ({ load: 1, gb: 6 }) })
  assert.deepEqual([less.cores?.how, less.memory.how], ['shared', 'shared'])
  near(less.cores!.value, 1.2, 0.1)
  near(less.memory.value / GB, 5, 0.1)
  // Each number for itself: beside much memory of other programs, the cores of two workers can still be known.
  const half = run({ ...DESK, other: (h) => ({ load: 0.5, gb: h % 24 < 12 ? 8 : 40 }), each: { cores: 1.2, gb: 3 } })
  assert.deepEqual([half.cores?.how, half.memory.how], ['compared', 'few'])
  near(half.cores!.value, 1.2, 0.15)
})

test('many workers that take more than the start value are learned, and so are a few or many that take less', () => {
  const big = { ...BOX, cores: 32, gb: 256, workers: between(0, 9), other: () => ({ load: 3, gb: 20 }) }
  const heavy = run({ ...big, each: { cores: 3.5, gb: 12 } })
  assert.deepEqual([heavy.cores?.how, heavy.memory.how], ['compared', 'compared'])
  near(heavy.cores!.value, 3.5, 0.4)
  near(heavy.memory.value / GB, 12, 0.2)
  // Never fewer than six, so there are no times with four less to compare.
  const always = run({ ...big, workers: between(6, 9), each: { cores: 3.5, gb: 12 } })
  near(always.cores!.value, 3.5, 0.6)
  near(always.memory.value / GB, 12, 0.2)
  for (const most of [2, 9]) {
    const light = run({ ...big, workers: between(0, most), each: { cores: 0.8, gb: 2 } })
    assert.deepEqual([light.cores?.how, light.memory.how], ['compared', 'compared'])
    near(light.cores!.value, 0.8, 0.15)
    near(light.memory.value / GB, 2, 0.1)
  }
})

test('more than the start value needs some hours with 4 or more workers, not one', () => {
  const grown = (more: number) => run({ ...DESK, hours: 27 + more, cores: 32, gb: 256, workers: (h) => (h >= 27 ? 4 : DESK.workers(h)), each: { cores: 5, gb: 14 }, other: (h) => (h >= 27 ? { load: 1, gb: 10 } : DESK.other(h)) })
  assert.deepEqual([1, 2].map((more) => [grown(more).cores?.how, grown(more).memory.how]), [['few', 'few'], ['few', 'few']])
  const enough = grown(4)
  assert.deepEqual([enough.cores?.how, enough.memory.how], ['compared', 'compared'])
  near(enough.cores!.value, 5, 0.6)
  near(enough.memory.value / GB, 14, 1)
})

/** So many of them at work: 1 in 5 of 4 to 13 open ones over three days, now nobody and now six. */
const SOME = [1, 0, 2, 5, 0, 1, 6, 0, 2, 1, 4, 0, 1, 2, 0, 5, 1, 0, 3, 1]
const RESTING: Device = { ...BOX, gb: 128, workers: (h) => 4 + ((h * 3) % 10), atWork: (h) => SOME[h % SOME.length], each: { cores: 2.5, gb: 2 } }

test('the cores are learned from the workers at work, however many rest beside them, and the memory from all that are open', () => {
  assert.equal(Math.round((10 * SOME.reduce((sum, n) => sum + n, 0)) / SOME.length / 8.5), 2, 'about 1 in 5')
  assert.ok(Array.from({ length: 72 }, (_, h) => h).every((h) => SOME[h % SOME.length] <= RESTING.workers(h)))
  const t = run(RESTING)
  assert.deepEqual([t.cores?.how, t.memory.how, t.seen], ['compared', 'compared', { least: 0, most: 6, which: 'at work' }])
  near(t.cores!.value, 2.5, 0.25)
  near(t.memory.value / GB, 2, 0.1)
  // The same where each works for some minutes only, so an hour has them all: its mean counts.
  const minutes = run({ ...RESTING, hours: 120, atWork: (h, i) => (Math.floor(i / 3) % 2 ? Math.min(RESTING.workers(h), 2 * SOME[h % SOME.length]) : 0) })
  assert.equal(minutes.cores?.how, 'compared')
  near(minutes.cores!.value, 2.5, 0.4)
  // And by the real use of the processors.
  near(run({ ...RESTING, busy: (load) => load / 24 }).cores!.value, 1.25, 0.15)
})

test('while nobody is at work, or for too few hours, the start value counts and never the lower limit', () => {
  const idle = run({ ...RESTING, atWork: () => 0 })
  assert.deepEqual([idle.cores, idle.memory.how, idle.seen], [{ value: 2, how: 'start' }, 'compared', { least: 4, most: 13, which: 'open' }])
  // One worked for an hour, and one for a few minutes of each hour.
  assert.deepEqual(run({ ...RESTING, atWork: (h) => (h === 50 ? 5 : 0) }).cores, { value: 2, how: 'start' })
  assert.deepEqual(run({ ...RESTING, atWork: (_, i) => (i < 6 ? 1 : 0) }).cores, { value: 2, how: 'start' })
  // As on a small device, where it is less.
  assert.deepEqual(run({ ...RESTING, cores: 2, atWork: () => 0 }).cores, { value: 1, how: 'start' })
})

test('more than the start value counts only with 4 or more at work, however many are open', () => {
  // Somebody builds while up to three of 13 open workers work.
  const beside = { ...RESTING, workers: () => 13, atWork: (h: number) => (h % 24 < 12 ? 0 : 1 + (h % 3)), other: (h: number) => ({ load: h % 24 < 12 ? 1 : 12, gb: 10 }) }
  assert.deepEqual(run(beside).cores, { value: 2, how: 'few' })
  // Workers that take more, but never more than three at once: nobody can tell.
  assert.deepEqual(run({ ...RESTING, atWork: (h) => h % 4 }).cores, { value: 2, how: 'few' })
  near(run({ ...RESTING, atWork: (h) => h % 5 }).cores!.value, 2.5, 0.25)
})

test('while it is not known what one of the workers does, the cores learn nothing, and the memory does', () => {
  // For a third of each hour nobody can say, and just then a build runs.
  const unsure: Device = { ...RESTING, atWork: (h, i) => (i % 3 === 0 ? null : SOME[h % SOME.length]), peak: (load, _, i) => (i % 3 === 0 ? 30 : load) }
  const t = run(unsure)
  near(t.cores!.value, 2.5, 0.25)
  assert.deepEqual([t.cores?.how, t.memory.how, t.learnedFrom], ['compared', 'compared', 48 * HOUR])
  const never = run({ ...RESTING, atWork: () => null })
  assert.deepEqual([never.cores, never.memory.how, never.learnedFrom], [{ value: 2, how: 'start' }, 'compared', 72 * HOUR])
})

test('one heavy worker among light ones, single peaks and an odd hour do not move it', () => {
  const light = { ...BOX, each: { cores: 0.8, gb: 2 } }
  const usual = run(light).cores!.value
  // The heavy one runs in one hour of eight.
  near(run({ ...light, other: (h) => ({ load: h % 8 === 0 ? 9 : 1, gb: h % 8 === 0 ? 18 : 10 }) }).cores!.value, 0.8, 0.25)
  near(run({ ...light, peak: (load, h, i) => (i === 7 && h % 5 === 0 ? load + 80 : load) }).cores!.value, usual, 0.4)
  near(run({ ...light, peak: (load, h) => (h === 70 ? load + 60 : load) }).cores!.value, usual, 0.1)
})

test('the start value counts until workers were at work for 2 hours, and is less on a small device', () => {
  const none = run({ ...BOX, hours: 5 * 24, workers: () => 0 })
  assert.deepEqual(none.cores, { value: 2, how: 'start' })
  assert.deepEqual(none.memory, { value: 8 * GB, how: 'start' })
  assert.deepEqual([none.learnedFrom, none.seen], [120 * HOUR, { least: 0, most: 0, which: 'at work' }])
  assert.equal(run({ ...BOX, hours: 25, workers: (h) => (h >= 24 ? 3 : 0) }).cores?.how, 'start')
  // Two hours are enough, but one of them alone would decide between them.
  assert.equal(run({ ...BOX, hours: 26, workers: (h) => (h >= 24 ? 3 : 0) }).cores?.how, 'start')
  const soon = run({ ...BOX, hours: 27, workers: (h) => (h >= 24 ? 3 : 0) })
  assert.equal(soon.cores?.how, 'compared', 'the days without a worker are what it is compared with')
  near(soon.cores!.value, 1.5, 0.2)
  const small = takesOf({ cores: 2, total: 8 * GB, readings: [], hours: [] }, 2 * MINUTE, T0)
  assert.deepEqual([small.memory.value, small.seen, small.learnedFrom], [2 * GB, null, 0])
  assert.equal(run({ ...BOX, cores: 2, gb: 8, hours: 1, workers: () => 0, other: () => ({ load: 0, gb: 4 }) }).cores?.value, 1)
})

test('what is learned stays inside its limits', () => {
  const of = (each: Device['each']) => run({ ...BOX, cores: 64, gb: 512, each })
  assert.equal(of({ cores: 0.01, gb: 0.01 }).cores?.value, LEARN.limits.cores[0])
  assert.equal(of({ cores: 0.01, gb: 0.01 }).memory.value, LEARN.limits.memory[0])
  assert.equal(of({ cores: 20, gb: 60 }).cores?.value, LEARN.limits.cores[1])
  assert.equal(of({ cores: 20, gb: 60 }).memory.value, LEARN.limits.memory[1])
})

test('a device without load numbers still learns the memory', () => {
  const t = run({ ...BOX, noLoad: true })
  assert.equal(t.cores, null)
  assert.equal(t.memory.how, 'compared')
  near(t.memory.value / GB, 3, 0.1)
})

test('what is long ago counts less, and nothing after 7 days', () => {
  const row = (ago: number, workers: number, load: number): Hour => ({ at: T0 - ago * HOUR, workers, atWork: workers, readings: 30, load, used: 10 + workers })
  const usage = (hours: Hour[]): Usage => ({ cores: 12, total: 64 * GB, readings: [{ at: T0, load: 1, free: 0.5, workers: 0 }], hours })
  // 40 hours of 1 core for each worker six days ago, then 15 hours of 3 cores.
  const old = Array.from({ length: 40 }, (_, i) => row(144 + i / 2, 4, 4))
  const late = Array.from({ length: 15 }, (_, i) => row(1 + i, 4, 12))
  assert.equal(takesOf(usage([...old, ...late]), 2 * MINUTE, T0).cores?.value, 3)
  assert.equal(takesOf(usage(old), 2 * MINUTE, T0).cores?.value, 1)
  const gone = takesOf(usage(old), 2 * MINUTE, T0 + 3 * 24 * HOUR)
  assert.deepEqual([gone.cores?.how, gone.learnedFrom], ['start', 0])
})

test('the summary of an hour: one row for each number of workers, and none twice', () => {
  const at = T0 + 6 * HOUR
  const readings = (hour: number, counts: (number | null)[], load: number | null = 2) => counts.map((workers, i) => ({ at: T0 + hour * HOUR + i * 2 * MINUTE, load, free: 0.75, workers }))
  const usage: Usage = {
    cores: 10,
    total: 64 * GB,
    readings: [...readings(1, Array(10).fill(9)), ...readings(4, [...Array(6).fill(1), ...Array(4).fill(2), ...Array(5).fill(3)]), ...readings(5, [...Array(5).fill(2), ...Array(9).fill(null)])],
    hours: [{ at: T0 - 7 * 24 * HOUR, workers: 1, readings: 30, load: 1, used: 1 }, { at: T0 + HOUR, workers: 5, readings: 30, load: 7, used: 20 }, { at: T0 + 4 * HOUR, workers: 7, readings: 6, load: 7, used: 20 }]
  }
  const hours = hoursOf(usage, 5 * HOUR, at)
  assert.deepEqual(
    hours.map((h) => [(h.at - T0) / HOUR, h.workers, h.readings, h.load, h.used]),
    // The first hour is only partly in the readings by now, so its row stays; the fourth is counted anew.
    [[1, 5, 30, 7, 20], [4, 1, 6, 2, 16], [4, 2, 4, 2, 16], [4, 3, 5, 2, 16], [5, 2, 5, 2, 16]]
  )
  usage.hours = hours
  assert.deepEqual(hoursOf(usage, 5 * HOUR, at), hours, 'counted again it stays the same')
})

/** A reading every 2 minutes from this minute on, with this load. */
const from = (minute: number, count: number, load: number | null, more: Partial<Reading> = {}): Reading[] => Array.from({ length: count }, (_, i) => ({ at: T0 + (minute + 2 * i) * MINUTE, load, free: 0.75, workers: 1, ...more }))
const box = (readings: Reading[], hours: Hour[] = []): Usage => ({ cores: 10, total: 64 * GB, readings, hours })
/** The minutes of the readings that teach nothing. */
const settling = (usage: Usage, started: number | null = null) => {
  markSettling(usage, started === null ? null : T0 + started * MINUTE, 6 * MINUTE)
  return usage.readings.flatMap((r) => (r.settling ? [(r.at - T0) / MINUTE] : []))
}
const span = (first: number, last: number) => Array.from({ length: (last - first) / 2 + 1 }, (_, i) => first + 2 * i)

test('the first 30 minutes after a start of this computer teach nothing, whatever the load, and that is kept', () => {
  // It was started in minute 60, and the first reading came 4 minutes later.
  const usage = box([...from(0, 30, 4), ...from(64, 30, 9)])
  assert.deepEqual(settling(usage, 60), span(64, 88))
  // Not one of them is in the summary; those before and after are.
  assert.deepEqual(hoursOf(usage, 5 * HOUR, T0 + 122 * MINUTE).map((h) => [(h.at - T0) / HOUR, h.readings]), [[0, 30], [1, 15], [2, 2]])
  // Stored, read again and started once more: the first ones stay out.
  const stored = JSON.parse(JSON.stringify({ ...crowd({ bots: 1 }), hosts: [readOrca('Laptop', { usage: { ...usage, readings: [...usage.readings, ...from(130, 5, 9)] } })] }))
  const again = normalizeSnapshot(stored)!.hosts[0].usage!
  assert.deepEqual(settling(again, 128), [...span(64, 88), ...span(130, 138)])
  // A start long before the first reading is nothing, and neither is none.
  assert.deepEqual([settling(box(from(0, 30, 90)), -40).length, settling(box(from(0, 30, 90))).length], [0, 0])
})

test('of another computer a gap and then a load far above its cores looks like a start; either alone does not', () => {
  const after = (gap: number, load: number, count = 40) => settling(box([...from(0, 30, 4), ...from(58 + gap, count, load)]))
  assert.deepEqual(after(10, 45), span(68, 96))
  assert.deepEqual(after(10, 19), [], 'a gap alone: the plugin was off, or the computer slept')
  assert.deepEqual(after(4, 45), [], 'a high load alone: it has much to do')
  // Off for a night: all that was before is dropped, and its first readings are the first there are.
  assert.deepEqual(settling(box(from(0, 10, 45))), span(0, 18))
  // Later the first of the kept ones is any reading, and what is marked stays so.
  assert.deepEqual(settling(box([...from(0, 5, 45, { settling: true }), ...from(10, 100, 45)])), span(0, 8))
  // One that does not say its load can't look like it.
  assert.deepEqual(settling(box([...from(0, 30, null), ...from(80, 30, null)])), [])
})

test('where the real use of the processors is known, one worker is learned from it and not from the load', () => {
  // Each worker keeps 1.2 cores busy, everything else 1; the load says three times that, as much of it only waits.
  const real = run({ ...BOX, cores: 10, each: { cores: 3.6, gb: 3 }, other: () => ({ load: 3, gb: 10 }), busy: (load) => load / 3 / 10 })
  assert.equal(real.cores?.how, 'compared')
  near(real.cores!.value, 1.2, 0.15)
  near(run({ ...BOX, cores: 10, each: { cores: 3.6, gb: 3 }, other: () => ({ load: 3, gb: 10 }) }).cores!.value, 3.6, 0.4)
  // Hours without it are of another measure: they count for the memory only, and not in how long it was learned.
  const half = run({ ...BOX, cores: 10, each: { cores: 3.6, gb: 3 }, other: () => ({ load: 3, gb: 10 }), busy: (load, h) => (h < 40 ? undefined : load / 3 / 10) })
  near(half.cores!.value, 1.2, 0.15)
  assert.deepEqual([half.learnedFrom, half.memory.how], [32 * HOUR, 'compared'])
  // Idle processors are a number too.
  assert.equal(takesOf(box(from(0, 1, 5), span(1, 9).map((h) => ({ at: T0 - h * HOUR, workers: 1, atWork: 1, readings: 30, load: 5, used: 12, busy: 0 }))), 2 * MINUTE, T0).cores?.value, LEARN.limits.cores[0])
})

test('no single hour carries what is learned: neither "about", nor "at most"', () => {
  const row = (ago: number, workers: number, load: number, readings = 30): Hour => ({ at: T0 - ago * HOUR, workers, atWork: workers, readings, load, used: 10 + 3 * workers, busy: null })
  const of = (hours: Hour[]) => {
    const { cores } = takesOf(box(from(0, 1, 4), hours), 2 * MINUTE, T0)
    return [cores?.how, Math.round(cores!.value * 10) / 10]
  }
  const few = [30, 31, 32, 33, 34, 35].map((ago) => row(ago, 1, 1.5))
  // Three workers were there for an hour and a half, most of it in one hour in which other programs worked.
  assert.deepEqual(of([...few, row(2, 3, 60), row(3, 3, 3, 15)]), ['shared', 1.5])
  // In three full hours the odd one is one of three, wherever it stands.
  for (const odd of [1, 2, 3]) assert.deepEqual(of([...few, ...[1, 2, 3].map((ago) => row(ago, 3, ago === odd ? 60 : 3.9))]), ['compared', 1.2])
  // Workers were open for 2 hours in all, and one of the hours has more than half of that.
  assert.deepEqual(of([row(1, 1, 60), row(2, 1, 1.5, 20), row(3, 1, 1.5, 10)]), ['start', 2])
  assert.deepEqual(of([row(1, 1, 60), row(2, 1, 1.5), row(3, 1, 1.5, 10)]), ['shared', 1.5])
})

test('hours from before 0.22.0 do not know who was at work: they teach the memory, and the cores are learned anew', () => {
  const row = (ago: number, workers: number, load: number, more: Partial<Hour> = {}): Hour => ({ at: T0 - ago * HOUR, workers, readings: 30, load, used: 10 + 3 * workers, busy: null, ...more })
  const read = (hours: Hour[]) => takesOf(normalizeSnapshot(JSON.parse(JSON.stringify({ ...crowd({ bots: 1 }), hosts: [readOrca('Laptop', { usage: box(from(0, 1, 4), hours) })] })))!.hosts[0].usage!, 2 * MINUTE, T0)
  // With up to 9 open workers, most of them at rest, and once up to 0.19.0 without the real use too.
  const before = Array.from({ length: 48 }, (_, i) => row(12 + i, i % 10, 3 + 0.2 * (i % 10), i > 40 ? { busy: undefined } : {}))
  const updated = read(before)
  assert.deepEqual([updated.cores, updated.memory], [{ value: 2, how: 'start' }, { value: 3 * GB, how: 'compared' }])
  assert.deepEqual([updated.learnedFrom, updated.seen], [48 * HOUR, { least: 0, most: 9, which: 'open' }], 'of what was learned')
  // Three hours with workers at work are enough, and those before change nothing.
  const anew = [1, 2, 3].map((ago) => row(ago, 9, 4.5, { atWork: 3 }))
  assert.deepEqual([read([...before, ...anew.slice(1)]).cores, read([...before, ...anew]).cores], [{ value: 2, how: 'start' }, { value: 1.5, how: 'shared' }])
  assert.deepEqual([read([...before, ...anew]).cores, read([...before, ...anew]).learnedFrom], [read(anew).cores, 3 * HOUR])
  // The same on the device whose real use is known.
  const real = read([...before.map((h) => ({ ...h, busy: 0.9 })), ...anew.map((h) => ({ ...h, busy: 0.3 }))])
  assert.deepEqual([real.cores, real.learnedFrom], [{ value: 1, how: 'shared' }, 3 * HOUR])
})

test('a week of summaries stays small in storage', () => {
  const week = Array.from({ length: 7 * 24 * 3 }, (_, i): Hour => ({ at: T0 + Math.floor(i / 3) * HOUR, workers: 10 + (i % 3), atWork: 10.25, readings: 10, load: 12.34, used: 45.67, busy: 0.456 }))
  assert.ok(JSON.stringify(week).length < 55_000, String(JSON.stringify(week).length))
})
