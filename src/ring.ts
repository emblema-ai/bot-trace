// The order of the bots in the Circle layout: bots that write to each other most sit side by side.
// It is worked out once and then kept (in the panel's storage), so that a bot stays where it is
// while mail comes in. Pure, and with a fixed result: the same mail always gives the same ring.
import { HOUR, type BotLink } from './model'
import type { Snapshot } from './snapshot'

/**
 * The bots round the ring, clockwise: those with mail, with their middle at the top, then the quiet
 * ones, so at the bottom. `at`: when the order was last looked at.
 */
export type Ring = { talk: string[]; quiet: string[]; at: number }

/** The order is looked at again after this long, and changes only if that makes lines much shorter. */
export const RING_FOR = 24 * HOUR
const MUCH_SHORTER = 0.8

/** How strongly two bots pull each other together: more with more mail, but a hub has many. */
type Ties = Map<string, Map<string, number>>

function tiesOf(links: readonly Pick<BotLink, 'from' | 'to'>[]): Ties {
  const ties: Ties = new Map()
  const add = (a: string, b: string) => {
    const of = ties.get(a) ?? new Map<string, number>()
    of.set(b, (of.get(b) ?? 0) + 1)
    ties.set(a, of)
  }
  for (const l of links)
    if (l.from !== l.to) {
      add(l.from, l.to)
      add(l.to, l.from)
    }
  for (const of of ties.values()) for (const [b, n] of of) of.set(b, Math.sqrt(n))
  return ties
}

type Pull = [a: number, b: number, weight: number]

/** Every line's length in places round the ring, the shorter way, by its weight. */
function lengthOf(place: ArrayLike<number>, pulls: readonly Pull[], size: number): number {
  let sum = 0
  for (const [a, b, w] of pulls) {
    const d = Math.abs(place[a] - place[b])
    sum += w * Math.min(d, size - d)
  }
  return sum
}

/** Numbers the bots of `names` and lists the pulls between them. */
function pullsOf(names: readonly string[], ties: Ties): Pull[] {
  const index = new Map(names.map((n, i) => [n, i]))
  return names.flatMap((n, i) => [...(ties.get(n) ?? [])].map(([to, w]): Pull => [i, index.get(to) ?? -1, w]).filter(([a, b]) => a < b))
}

/**
 * Takes each bot in turn and moves it, or turns the stretch from it to another bot round, whichever
 * makes the lines shortest, until nothing does. As good as a long search at random, in milliseconds.
 */
function shorten(start: readonly number[], pulls: readonly Pull[], size: number): { order: number[]; length: number } {
  const order = Int32Array.from(start)
  const count = order.length
  const place = new Int32Array(size)
  const next = new Int32Array(size)
  order.forEach((bot, i) => (place[bot] = i))
  let length = lengthOf(place, pulls, size)
  /** Where place `p` goes when the bot at `i` moves to `j`, or when the stretch between them turns. */
  const moved = (p: number, i: number, j: number) => (p === i ? j : i < j ? (p > i && p <= j ? p - 1 : p) : p >= j && p < i ? p + 1 : p)
  const turned = (p: number, i: number, j: number) => (p >= Math.min(i, j) && p <= Math.max(i, j) ? i + j - p : p)
  for (let better = true; better; ) {
    better = false
    for (let bot = 0; bot < count; bot++) {
      const i = place[bot]
      let best: { to: typeof moved; j: number } | null = null
      for (const to of [moved, turned])
        for (let j = 0; j < count; j++) {
          if (i === j) continue
          for (let b = 0; b < count; b++) next[b] = to(place[b], i, j)
          const l = lengthOf(next, pulls, size)
          if (l < length - 1e-6) {
            length = l
            best = { to, j }
          }
        }
      if (!best) continue
      better = true
      for (let b = 0; b < count; b++) place[b] = best.to(place[b], i, best.j)
    }
  }
  for (let b = 0; b < count; b++) order[place[b]] = b
  return { order: [...order], length }
}

/** The greedy start from `first`: always the bot most tied to the last one, then to all before it. */
function chain(first: number, names: readonly string[], ties: Ties): number[] {
  const tie = (a: number, b: number) => ties.get(names[a])?.get(names[b]) ?? 0
  const left = names.map((_, i) => i).filter((i) => i !== first)
  const order = [first]
  while (left.length > 0) {
    const last = order[order.length - 1]
    let pick = 0
    let most = -1
    left.forEach((bot, i) => {
      const pull = tie(last, bot) * 1000 + order.reduce((sum, b) => sum + tie(b, bot), 0)
      if (pull > most) {
        most = pull
        pick = i
      }
    })
    order.push(left.splice(pick, 1)[0])
  }
  return order
}

/** Every bot the graph may draw, with the Orca it lives on. */
function botsOf(snap: Snapshot): Map<string, string> {
  const bots = new Map(snap.botHomes.map((b) => [b.name, b.mac]))
  const add = (name: string | null, mac: string) => name && !bots.has(name) && bots.set(name, mac)
  for (const l of snap.links) for (const name of [l.from, l.to]) add(name, l.mac)
  for (const x of [...snap.items, ...snap.stuck]) add(x.bot, x.mac)
  return bots
}

const byName = (a: string, b: string) => a.localeCompare(b)

/** The ring for all the mail of the snapshot, so for 7 days whatever period the panel shows. */
export function newRing(snap: Snapshot, now: number): Ring {
  const ties = tiesOf(snap.links)
  const bots = botsOf(snap)
  const names = [...bots.keys()].sort(byName)
  const talk = names.filter((n) => ties.has(n))
  const quiet = names.filter((n) => !ties.has(n)).sort((a, b) => snap.macs.indexOf(bots.get(a) ?? '') - snap.macs.indexOf(bots.get(b) ?? '') || byName(a, b))
  if (talk.length < 3) return { talk, quiet, at: now }
  const pulls = pullsOf(talk, ties)
  const weight = (i: number) => [...(ties.get(talk[i])?.values() ?? [])].reduce((a, b) => a + b, 0)
  const busiest = talk.map((_, i) => i).sort((a, b) => weight(b) - weight(a) || a - b)
  // The search only goes downhill, so it goes from a few different starts.
  const starts = [talk.map((_, i) => i), ...[...new Set([busiest[0], busiest[1], busiest[busiest.length - 1]])].map((first) => chain(first, talk, ties))]
  const best = starts.map((start) => shorten(start, pulls, names.length)).reduce((a, b) => (b.length < a.length - 1e-6 ? b : a))
  // A ring and its mirror image are as good: the bot whose name comes first is on the left.
  const order = best.order.indexOf(0) * 2 < talk.length ? best.order : [...best.order].reverse()
  return { talk: order.map((i) => talk[i]), quiet, at: now }
}

/**
 * The ring to draw: the one kept, with new bots put in where their lines are shortest and nobody
 * else moved. Once a day it is compared with a new one, which takes its place only if the lines get
 * much shorter. The same object comes back when nothing changed. A bot that is gone keeps its place
 * until that day is over: it may only live on an Orca that could not be read.
 */
export function keepRing(snap: Snapshot, kept: Ring | null, now: number): Ring {
  if (!kept) return newRing(snap, now)
  const ties = tiesOf(snap.links)
  const bots = botsOf(snap)
  const lengthWith = (talk: readonly string[], quiet: readonly string[]) => {
    const names = [...talk, ...quiet]
    return lengthOf(names.map((_, i) => i), pullsOf(names, ties), names.length)
  }
  const placed = new Set([...kept.talk, ...kept.quiet])
  const added = [...bots.keys()].filter((b) => !placed.has(b)).sort(byName)
  const old = now - kept.at >= RING_FOR || now < kept.at
  if (added.length === 0 && !old) return kept
  let talk = old ? kept.talk.filter((b) => bots.has(b)) : kept.talk
  let quiet = old ? kept.quiet.filter((b) => bots.has(b)) : kept.quiet
  for (const bot of added) {
    if (!ties.has(bot)) {
      quiet = [...quiet, bot]
      continue
    }
    const options = Array.from({ length: talk.length + 1 }, (_, i) => [...talk.slice(0, i), bot, ...talk.slice(i)])
    talk = options.map((o) => ({ o, length: lengthWith(o, quiet) })).reduce((a, b) => (b.length < a.length - 1e-6 ? b : a)).o
  }
  if (!old) return { talk, quiet, at: kept.at }
  const fresh = newRing(snap, now)
  return lengthWith(fresh.talk, fresh.quiet) < lengthWith(talk, quiet) * MUCH_SHORTER ? fresh : { talk, quiet, at: now }
}

/** A stored ring, or null when it is missing or malformed. */
export function normalizeRing(value: unknown): Ring | null {
  const v = value as Partial<Ring> | null | undefined
  const names = (list: unknown): list is string[] => Array.isArray(list) && list.every((n) => typeof n === 'string')
  if (!v || typeof v !== 'object' || !names(v.talk) || !names(v.quiet) || typeof v.at !== 'number' || !Number.isFinite(v.at)) return null
  const all = [...v.talk, ...v.quiet]
  return new Set(all).size === all.length ? { talk: v.talk, quiet: v.quiet, at: v.at } : null
}

/** The bots in the order of the ring: those with mail, then the quiet ones. One the ring does not
 * know comes last, never missing. */
export function inRing<N extends { id: string }>(bots: readonly N[], ring: Ring): N[] {
  const place = new Map([...ring.talk, ...ring.quiet].map((name, i) => [name, i]))
  return [...bots].sort((a, b) => (place.get(a.id) ?? Infinity) - (place.get(b.id) ?? Infinity) || 0)
}
