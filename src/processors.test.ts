// How busy the processors were between two readings and when the computer was started, from counters that are made up,
// and what they are on this computer.
import { assert, test } from 'orca/testing'
import { busyBetween, coresNow, startedAt, type Cores, type Counted } from './processors'

const MINUTE = 60_000
const MOST = 6 * MINUTE
/** Four cores that count since long ago. */
const START: Counted = { at: 1_000_000, cores: [500, 800, 300, 90].map((n) => ({ worked: n * MINUTE, idle: 2_000 * MINUTE })) }
/** So long after `from` by the clock, with each core busy for its part of the time that was counted. */
const after = (from: Counted, minutes: number, parts: number[], counted = minutes): Counted => ({
  at: from.at + minutes * MINUTE,
  cores: from.cores.map((c, i) => ({ worked: c.worked + parts[i] * counted * MINUTE, idle: c.idle + (1 - parts[i]) * counted * MINUTE }))
})
const percent = (part: number | null) => part === null ? null : Math.round(part * 100)
const between = (a: Counted | null, b: Counted | null) => percent(busyBetween(a, b, MOST))

test('the part of the time in which the processors worked, of all cores together and over all the time between', () => {
  assert.equal(between(START, after(START, 2, [1, 0.5, 0.18, 0])), 42)
  assert.equal(between(START, after(START, 2, [0, 0, 0, 0])), 0, 'measured as idle')
  assert.equal(between(START, after(START, 2, [1, 1, 1, 1])), 100)
  // A peak between two readings counts by its length, whatever the last moment was like.
  const peak = after(START, 1, [1, 1, 1, 1])
  assert.equal(between(START, after(peak, 1, [0, 0, 0, 0])), 50)
  // The counters go on in steps, a little behind the clock.
  assert.equal(between(START, after(START, 2, [0.5, 0.5, 0.5, 0.5], 1.99)), 50)
})

test('not known, and never 0%: a first reading, a computer that slept, counters or a clock that went back', () => {
  const next = after(START, 2, [0.5, 0.5, 0.5, 0.5])
  assert.equal(between(null, START), null, 'the first reading')
  assert.equal(between(START, null), null, 'Node cannot tell')
  assert.equal(between(START, after(START, 5, [0.5, 0.5, 0.5, 0.5], 1)), null, 'it slept for 4 of 5 minutes')
  assert.equal(between(START, after(START, 2, [0, 0, 0, 0], 0)), null, 'it slept all the time')
  assert.equal(between(START, after(START, 7, [0.5, 0.5, 0.5, 0.5])), null, 'too long ago')
  assert.equal(between(next, START), null, 'both went back')
  assert.equal(between(START, { ...next, at: START.at }), null, 'no time went by')
  assert.equal(between(START, { ...next, at: START.at + MINUTE }), null, 'the clock was set back')
  assert.equal(between(START, { ...next, cores: next.cores.map((c, i) => (i === 2 ? { worked: 10, idle: 20 } : c)) }), null, 'one core began anew')
  assert.equal(between(START, { ...next, cores: next.cores.map((c) => ({ worked: c.worked / 1000, idle: c.idle / 1000 })) }), null, 'the computer was started again')
  // Even where the sum still fits the clock.
  assert.equal(between(START, { ...next, cores: START.cores.map((c) => ({ worked: c.worked - MINUTE, idle: c.idle + 3 * MINUTE })) }), null, 'a counter went back a little')
  assert.equal(between(START, { ...next, cores: next.cores.slice(0, 3) }), null, 'one core less')
  assert.equal(between({ ...START, cores: START.cores.slice(0, 3) }, next), null, 'one core more')
})

test('all that is not idle is work, and where Node tells nothing there is nothing', () => {
  const core = (user: number, nice: number, sys: number, idle: number, irq: number) => ({ times: { user, nice, sys, idle, irq } })
  assert.deepEqual(coresNow(() => [core(1000, 200, 30, 9, 4), core(0, 0, 0, 5, 0)]), [{ worked: 1234, idle: 9 }, { worked: 0, idle: 5 }])
  assert.equal(coresNow(() => []), null)
  assert.equal(coresNow(() => { throw new Error('not here') }), null)
})

test('when it was started: not known where Node cannot tell', () => {
  assert.equal(startedAt(10 * MINUTE, () => 90.25), 10 * MINUTE - 90_250)
  assert.equal(startedAt(10 * MINUTE, () => 0), null)
  assert.equal(startedAt(10 * MINUTE, () => { throw new Error('not here') }), null)
})

test('the counters of this computer are whole and go on', () => {
  const [one, other] = [coresNow(), coresNow()] as [Cores | null, Cores | null]
  if (!one || !other) return // Node cannot tell here: then nothing is said.
  assert.equal(one.length, other.length)
  one.forEach((c, i) => assert.ok(c.worked >= 0 && c.idle >= 0 && other[i].worked >= c.worked && other[i].idle >= c.idle, JSON.stringify([c, other[i]])))
})
