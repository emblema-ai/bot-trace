import { assert, test } from 'orca/testing'
import { CROWD_NOW as NOW, crowd } from '../test/crowd'
import { HOUR, type BotLink } from './model'
import { RING_FOR, keepRing, newRing, normalizeRing, type Ring } from './ring'
import type { Snapshot } from './snapshot'

const mail = (from: string, to: string, n = 1): BotLink[] =>
  Array.from({ length: n }, (_, i) => ({ key: `${from}-${to}-${i}`, at: NOW - (i + 1) * HOUR, type: 'handoff', from, to, mac: 'Build Box', subject: 'Note', traceId: 'tr_1', open: false }))
const withMail = (snap: Snapshot, ...links: BotLink[][]): Snapshot => ({ ...snap, links: [...snap.links, ...links.flat()] })
const home = (name: string) => ({ name, mac: 'Build Box', id: null })
const all = (ring: Ring) => [...ring.talk, ...ring.quiet]
/** How many places apart two bots are, the shorter way round. */
function apart(ring: Ring, a: string, b: string): number {
  const order = all(ring)
  const d = Math.abs(order.indexOf(a) - order.indexOf(b))
  return Math.min(d, order.length - d)
}

test('the same mail always gives the same ring, with every bot in it once', () => {
  for (const bots of [0, 1, 2, 3, 12, 40]) {
    const snap = crowd({ bots, pairs: bots * 2 })
    const ring = newRing(snap, NOW)
    assert.deepEqual(all(ring).sort(), snap.botHomes.map((b) => b.name).sort(), `${bots} bots`)
    // Neither the order of the mail nor that of the bots counts.
    assert.deepEqual(newRing({ ...snap, links: [...snap.links].reverse(), botHomes: [...snap.botHomes].reverse() }, NOW), ring, `${bots} bots`)
  }
})

test('bots that write to each other most sit side by side, and those without mail at the end', () => {
  const names = ['Ant', 'Bee', 'Cat', 'Dog', 'Eel', 'Fox', 'Gnu', 'Hen']
  const snap: Snapshot = { ...crowd({ bots: 0 }), botHomes: names.map(home) }
  const ring = newRing(withMail(snap, mail('Ant', 'Fox', 30), mail('Bee', 'Eel', 30), mail('Cat', 'Dog', 30), mail('Ant', 'Bee', 2), mail('Dog', 'Fox', 1)), NOW)
  assert.deepEqual([apart(ring, 'Ant', 'Fox'), apart(ring, 'Bee', 'Eel'), apart(ring, 'Cat', 'Dog')], [1, 1, 1])
  assert.deepEqual(ring.quiet, ['Gnu', 'Hen'])
})

test('one new message moves nobody: the very same ring comes back', () => {
  const snap = crowd({ bots: 30, pairs: 50 })
  const ring = newRing(snap, NOW)
  assert.equal(keepRing(snap, ring, NOW), ring)
  const [a, b] = [ring.talk[0], ring.talk[Math.floor(ring.talk.length / 2)]]
  assert.equal(keepRing(withMail(snap, mail(a, b)), ring, NOW + HOUR), ring)
  // Nor does a bot that goes away for a while, as when its Orca cannot be read.
  assert.equal(keepRing({ ...snap, botHomes: snap.botHomes.slice(5) }, ring, NOW + HOUR), ring)
})

test('a new bot gets a place beside those it writes to, and the others keep their order', () => {
  const snap = crowd({ bots: 20, pairs: 30 })
  const ring = newRing(snap, NOW)
  const friend = ring.talk[4]
  const more = withMail({ ...snap, botHomes: [...snap.botHomes, home('Newcomer'), home('Silent')] }, mail('Newcomer', friend, 9))
  const next = keepRing(more, ring, NOW + HOUR)
  assert.equal(apart(next, 'Newcomer', friend), 1)
  assert.equal(next.quiet[next.quiet.length - 1], 'Silent')
  assert.deepEqual(all(next).filter((n) => n !== 'Newcomer' && n !== 'Silent'), all(ring))
  assert.equal(next.at, ring.at, 'the day goes on')
})

test('once a day a new ring takes over, but only if it makes the lines much shorter', () => {
  const snap = crowd({ bots: 24, pairs: 40 })
  const ring = newRing(snap, NOW)
  const later = NOW + RING_FOR
  assert.deepEqual(keepRing(snap, ring, later), { ...ring, at: later }, 'as good as a new one')
  const names = [...ring.talk].sort()
  const bad: Ring = { talk: names.filter((_, i) => i % 2 === 0).concat(names.filter((_, i) => i % 2 === 1)), quiet: ring.quiet, at: NOW }
  assert.equal(keepRing(snap, bad, later - 1), bad, 'not before the day is over')
  assert.deepEqual(keepRing(snap, bad, later), newRing(snap, later))
  // Bots that are gone leave the ring then.
  const gone = ring.talk[3]
  const without = { ...snap, botHomes: snap.botHomes.filter((b) => b.name !== gone), links: snap.links.filter((l) => l.from !== gone && l.to !== gone), stuck: snap.stuck.filter((s) => s.bot !== gone) }
  assert.ok(!all(keepRing(without, ring, later)).includes(gone))
  // A clock that was set back does not keep a ring for good.
  assert.equal(keepRing(snap, { ...ring, at: later }, NOW).at, NOW)
})

test('a stored ring that is missing or malformed counts as none', () => {
  const ring = { talk: ['Ant', 'Bee'], quiet: ['Cat'], at: NOW }
  assert.deepEqual(normalizeRing({ ...ring, more: 1 }), ring)
  for (const bad of [null, undefined, 'x', [], {}, { ...ring, talk: 'Ant' }, { ...ring, quiet: [1] }, { ...ring, at: 'now' }, { ...ring, at: NaN }, { ...ring, quiet: ['Ant'] }])
    assert.equal(normalizeRing(bad), null, JSON.stringify(bad))
})
