// What one worker takes, on made-up devices where the true answer is known: what is learned, how sure it
// says it is, and that no peak and no odd hour moves it.
import { assert, test } from 'orca/testing'
import { LEARN, hoursOf, takesOf, type Takes } from './learn'
import type { Hour, Usage } from './model'

const GB = 2 ** 30
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const T0 = Date.parse('2026-12-07T00:00:00Z')

type Device = {
  cores: number
  gb: number
  hours: number
  /** How many workers are open in this hour, what each takes, and what everything else takes then. */
  workers: (hour: number) => number
  each: { cores: number; gb: number }
  other: (hour: number) => { load: number; gb: number }
  noLoad?: boolean
  /** Changes a load after the fact: a peak. */
  peak?: (load: number, hour: number, reading: number) => number
}
/** Runs a device hour by hour, as the worker does: 30 readings each, then the summary. */
function run(d: Device): Takes {
  const usage: Usage = { cores: d.cores, total: d.gb * GB, readings: [], hours: [] }
  for (let h = 0; h < d.hours; h++) {
    const [n, other] = [d.workers(h), d.other(h)]
    usage.readings = Array.from({ length: 30 }, (_, i) => {
      // It goes up and down in waves of some minutes.
      const wave = 1 + 0.3 * Math.sin(i / 2 + h)
      const load = n * d.each.cores * wave + other.load
      return { at: T0 + h * HOUR + i * 2 * MINUTE, load: d.noLoad ? null : (d.peak?.(load, h, i) ?? load), free: 1 - (n * d.each.gb + other.gb) / d.gb, workers: n }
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
    assert.deepEqual([t.learnedFrom, t.seen], [72 * HOUR, { least: 1, most: 5 }])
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
      return { at: T0 + h * HOUR + i * 2 * MINUTE, load: 1.5 * workers + 4, free: 1 - (12 + 3 * workers) / 128, workers }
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

test('one heavy worker among light ones, single peaks and an odd hour do not move it', () => {
  const light = { ...BOX, each: { cores: 0.8, gb: 2 } }
  const usual = run(light).cores!.value
  // The heavy one runs in one hour of eight.
  near(run({ ...light, other: (h) => ({ load: h % 8 === 0 ? 9 : 1, gb: h % 8 === 0 ? 18 : 10 }) }).cores!.value, 0.8, 0.25)
  near(run({ ...light, peak: (load, h, i) => (i === 7 && h % 5 === 0 ? load + 80 : load) }).cores!.value, usual, 0.4)
  near(run({ ...light, peak: (load, h) => (h === 70 ? load + 60 : load) }).cores!.value, usual, 0.1)
})

test('the start value counts until workers were open for 2 hours, and is less on a small device', () => {
  const none = run({ ...BOX, hours: 5 * 24, workers: () => 0 })
  assert.deepEqual(none.cores, { value: 2, how: 'start' })
  assert.deepEqual(none.memory, { value: 8 * GB, how: 'start' })
  assert.deepEqual([none.learnedFrom, none.seen], [120 * HOUR, { least: 0, most: 0 }])
  assert.equal(run({ ...BOX, hours: 25, workers: (h) => (h >= 24 ? 3 : 0) }).cores?.how, 'start')
  const soon = run({ ...BOX, hours: 26, workers: (h) => (h >= 24 ? 3 : 0) })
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
  const row = (ago: number, workers: number, load: number): Hour => ({ at: T0 - ago * HOUR, workers, readings: 30, load, used: 10 + workers })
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

test('a week of summaries stays small in storage', () => {
  const week = Array.from({ length: 7 * 24 * 3 }, (_, i): Hour => ({ at: T0 + Math.floor(i / 3) * HOUR, workers: 10 + (i % 3), readings: 10, load: 12.34, used: 45.67 }))
  assert.ok(JSON.stringify(week).length < 40_000, String(JSON.stringify(week).length))
})
