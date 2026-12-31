// The record of what every worker did, over readings a minute apart of made-up Orcas: what is written down when a state
// begins, ends or was not seen, what is kept and for how long, and that all of it fits where Orca stores and sends it.
import { assert, test } from 'orca/testing'
import { DEMO_NOW } from '../test/demo'
import { DAYS, longDays, madeTimeline } from '../test/demo-timeline'
import { fits } from '../test/orca-limits'
import { BOX, LAPTOP, MINUTE, SPARE, down, home, item, link, listOf, min, orca, place, reading, up, worker, type Row } from '../test/workers'
import { HOUR, type HostData, type WorkLists } from './model'
import { lanesOf, sumsOf } from './lanes'
import { packer, unpack } from './pieces'
import { ALL } from './snapshot'
import { STORAGE_VALUE_MAX, TIMELINE_KEY, readTimeline, storedBytes, writeTimeline, type StorageLike, type StoredDays } from './store'
import { TIMELINE_KEEP, newTimeline, normalizeTimeline, packTimeline, record, roundsOf, timelineData, unpackTimeline, type Round, type Timeline } from './timeline'
import { LONGEST_STEP } from './worktime'

const minute = (at: number) => Math.round(((at - min(0)) / MINUTE) * 100) / 100
/** The rounds with their spans, each as [what, from, to], in minutes. */
const spansOf = (t: Timeline, dispatch = 'ctx_a') => roundsOf(t).filter((r) => r.dispatch === dispatch).flatMap((r) => r.spans.map((s) => [s.what, minute(s.from), minute(s.to)] as const))
const only = (t: Timeline): Round => {
  const rounds = roundsOf(t)
  assert.equal(rounds.length, 1)
  return rounds[0]
}
const read = (t: Timeline, at: number, hosts: HostData[], work: WorkLists = new Map(), older: WorkLists | null = null) => {
  const { hosts: all, model } = reading(hosts, min(at), new Map([...(older ?? []), ...work]))
  return record(t, all, model, work, min(at), older)
}

type Look = { state?: string; since: number; chat?: Row; messages?: Row[]; items?: Row[]; row?: Row; gone?: boolean; box?: Partial<HostData>; bot?: Row }
/** Build Box with the worker `ctx_a` of the Docs Bot. */
const box = ({ state = 'working', since, chat, messages = [], items = [item(7, [link('a')])], row, gone, box: more, bot = home('Docs Bot') }: Look): HostData[] => [
  orca(LAPTOP, []),
  orca(BOX, ['Docs Bot'], { workers: gone ? [] : [worker('a', row)], worktrees: [bot, ...(gone ? [] : [place('a', state, min(since), chat)])], messages, items, ...more })
]
/** The record after these readings. */
function over(...looks: [at: number, look: Look][]): Timeline {
  const t = newTimeline(min(0))
  for (const [at, look] of looks) read(t, at, box(look))
  return t
}
const running = (changed: number): Row => ({ toolName: 'Bash', updatedAt: min(changed) })

test('work, a command, a rest and work again: each from when Orca says it began', () => {
  const wrote = [up('a', min(9.4), 'handoff')]
  const t = over(
    [0, { since: -0.5 }],
    [1, { since: -0.5 }],
    // It started a tool at 1.5; only at 5 it is known that this one is long.
    [2, { since: -0.5, chat: running(1.5) }], [3, { since: -0.5, chat: running(1.5) }], [4, { since: -0.5, chat: running(1.5) }], [5, { since: -0.5, chat: running(1.5) }], [6, { since: -0.5, chat: running(1.5) }],
    [7, { since: -0.5, chat: running(6.5) }], [8, { since: -0.5, chat: running(7.5) }], [9, { since: -0.5, chat: running(8.5) }],
    [10, { state: 'done', since: 9.5, messages: wrote }], [11, { state: 'done', since: 9.5, messages: wrote }],
    [12, { since: 11.25, messages: wrote }]
  )
  assert.deepEqual(spansOf(t), [['work', -0.5, 1.5], ['command', 1.5, 6], ['work', 6, 9.5], ['wrote', 9.5, 11.25], ['work', 11.25, 12]])
  const r = only(t)
  assert.deepEqual([r.from, r.to, r.end, r.key, r.bot, r.item?.number, r.spans[1].tool], [min(-0.5), null, null, 'chat-a', 'Docs Bot', 7, 'Bash'])
})

test('the end of a round: its report says when and how, and else it ended after the last reading that had it', () => {
  const done = (outcome: string) => [up('a', min(2.5), 'worker_done', { payload: { outcome } })]
  const ends = (look: Look, at = 3) => {
    const t = over([0, { since: -9 }], [1, { since: -9 }], [2, { since: -9 }], [at, { gone: true, ...look }])
    assert.equal(t.open.size, 0)
    const r = only(t)
    return [minute(r.to!), r.end, minute(r.spans.at(-1)!.to)]
  }
  assert.deepEqual(ends({ since: 0, messages: done('succeeded') }), [2.5, 'done', 2.5])
  assert.deepEqual(ends({ since: 0, messages: done('failed') }), [2.5, 'failed', 2.5])
  assert.deepEqual(ends({ since: 0, items: [item(7, [link('a', { state: 'completed', settledAt: new Date(min(2.75)).toISOString() })])] }), [2.75, 'done', 2.75])
  assert.deepEqual(ends({ since: 0 }), [2, 'closed', 2])
  // It ended while Orca was closed: the report still says when, and what it did till then is not known.
  assert.deepEqual(ends({ since: 0, messages: [up('a', min(200), 'worker_done', { payload: { outcome: 'succeeded' } })] }, 400), [200, 'done', 2])
})

test('one that begins between two readings begins when Orca says, and it worked from then on', () => {
  const t = newTimeline(min(0))
  read(t, 0, box({ since: 0, gone: true, items: [] }))
  read(t, 1, box({ since: 0.6, items: [item(7, [link('a', { startedAt: min(0.25) })])] }))
  assert.deepEqual([minute(only(t).from), spansOf(t)], [0.25, [['work', 0.25, 1]]])
  // It has already stopped when it is seen first: it worked till then.
  const quick = newTimeline(min(0))
  read(quick, 0, box({ since: 0, gone: true, items: [] }))
  read(quick, 1, box({ state: 'done', since: 0.6, items: [item(7, [link('a', { startedAt: min(0.25) })])] }))
  assert.deepEqual(spansOf(quick), [['work', 0.25, 0.6], ['unknown', 0.6, 1]])
})

test('the reason that is known a minute later was the reason from the start, and a later one begins later', () => {
  // The chat rests before its last message is read.
  const late = [up('a', min(1.4), 'handoff')]
  assert.deepEqual(spansOf(over([0, { since: -9 }], [1, { since: -9 }], [2, { state: 'done', since: 1.5 }], [3, { state: 'done', since: 1.5, messages: late }], [4, { state: 'done', since: 1.5, messages: late }])).slice(1), [['wrote', 1.5, 4]])
  const stopped = [...late, up('a', min(4), 'escalation', { subject: 'Worker stopped without reporting', payload: { stopReason: 'finished' } })]
  assert.deepEqual(spansOf(over([1, { since: -9 }], [2, { state: 'done', since: 1.5, messages: late }], [3, { state: 'done', since: 1.5, messages: late }], [4, { state: 'done', since: 1.5, messages: late }], [5, { state: 'done', since: 1.5, messages: stopped }])).slice(1), [['stopped', 1.5, 5]])
  // Its item came into Needs you in the middle: till then its bot had the next move.
  const items = [item(7, [link('a')], { status: 'needs_you', lastActivityAt: min(20.5) })]
  const look = { state: 'done', since: 1.5, messages: late }
  const t = over([1, { since: -9 }], [2, look], ...Array.from({ length: 18 }, (_, i) => [i + 3, look] as [number, Look]), [21, { ...look, items }], [22, { ...look, items }])
  assert.deepEqual(spansOf(t).slice(1), [['wrote', 1.5, 20.5], ['item', 20.5, 22]])
})

test('two rests with work between them that no reading saw are two spans, and the work is there', () => {
  const messages = [up('a', min(0.5), 'handoff')]
  const t = over([0, { since: -9 }], [1, { state: 'done', since: 0.5, messages }], [2, { state: 'done', since: 1.75, messages }], [3, { state: 'done', since: 1.75, messages }])
  assert.deepEqual(spansOf(t), [['work', -9, 0.5], ['wrote', 0.5, 1], ['work', 1, 1.75], ['wrote', 1.75, 3]])
})

test('Orca was closed or the computer slept: work of that time is not known, a rest that goes on is', () => {
  const works = over([0, { since: -9 }], [1, { since: -9 }], [600, { since: 590 }], [601, { since: 590 }])
  assert.deepEqual(spansOf(works), [['work', -9, 1], ['work', 590, 601]])
  assert.deepEqual(works.gaps.map((g) => [g.mac, minute(g.from), minute(g.to)]), [['local', 1, 600], [`env-${BOX}`, 1, 600]])
  // One reading that fails is bridged.
  assert.deepEqual(over([0, { since: -9 }], [LONGEST_STEP / MINUTE, { since: -9 }]).gaps, [])
  const messages = [up('a', min(0), 'handoff')]
  const rest = { state: 'done', since: 0.5, messages }
  const t = over([0, { since: -9 }], [1, rest], [600, rest], [601, rest])
  assert.deepEqual(spansOf(t).slice(1), [['wrote', 0.5, 601]])
  // What its bot did in that time nobody saw.
  const [, s] = only(t).spans
  assert.deepEqual([s.unseen, s.rest, s.work].map((ms) => Math.round((ms / MINUTE) * 2) / 2), [599, 1.5, 0])
})

/** What the tab adds up of the last `minutes` before `at`, in minutes. */
const sums = (t: Timeline, at: number, minutes = 480) => {
  const lanes = lanesOf(normalizeTimeline(JSON.parse(JSON.stringify(timelineData(t, minutes / 60, min(at)))))!, { mac: ALL, bot: ALL })
  const s = sumsOf(lanes)
  const m = (ms: number) => Math.round((ms / MINUTE) * 10) / 10
  return { work: m(s.work), command: m(s.command), still: m(s.still), all: m(s.all), beside: [m(s.beside.all), m(s.beside.seen), m(s.beside.rest)], stood: lanes.map((l) => m(l.still)) }
}
/** Three workers on Build Box: one stands still, one works and one runs a command, each for much longer than the record. */
const three = (mac = BOX, id = ''): HostData[] => {
  const [a, b, c] = ['a', 'b', 'c'].map((x) => x + id)
  return [orca(mac, ['Docs Bot'], {
    workers: [worker(a), worker(b), worker(c)],
    worktrees: [home('Docs Bot'), place(a, 'done', min(-100)), place(b, 'working', min(-60)), place(c, 'working', min(-90), running(-40))],
    messages: [up(a, min(-100.1), 'handoff')],
    items: [item(7, [link(a), link(b), link(c)])]
  })]
}

test('what began before the recording counts from its first reading on, for all three alike, and its bar says how long it was', () => {
  const t = newTimeline(min(0))
  read(t, 0, three())
  assert.deepEqual([sums(t, 0).all, sums(t, 0).stood], [0, [100, 0, 0]])
  for (let at = 1; at <= 10; at++) read(t, at, three())
  // Counted from where each began, the rest would be 110 of 230 minutes; and with the few that the work is known for, more.
  assert.deepEqual(sums(t, 10), { work: 10, command: 10, still: 10, all: 30, beside: [10, 10, 10], stood: [110, 0, 0] })
  // Of a period that begins later, only that.
  assert.deepEqual(sums(t, 10, 4), { work: 4, command: 4, still: 4, all: 12, beside: [4, 4, 4], stood: [4, 0, 0] })
})

test('a gap counts for nobody, though a rest that went on in it is known', () => {
  const t = newTimeline(min(0))
  for (const at of [0, 1, 2, 3, 20, 21, 22]) read(t, at, three())
  assert.deepEqual(sums(t, 22), { work: 5, command: 5, still: 5, all: 15, beside: [5, 5, 5], stood: [122, 0, 0] })
})

test('a server that came later counts from its own first reading on, also after it was stored', () => {
  let t = newTimeline(min(0))
  for (let at = 0; at <= 10; at++) read(t, at, at < 6 ? three() : [...three(), ...three(SPARE, '2')])
  const both = { work: 14, command: 14, still: 14, all: 42 }
  const all = ({ work, command, still, all }: ReturnType<typeof sums>) => ({ work, command, still, all })
  assert.deepEqual(all(sums(t, 10)), both)
  const { head, chunks } = packTimeline(t)
  t = unpackTimeline(JSON.parse(JSON.stringify(head)), (id) => chunks.get(id))!
  assert.deepEqual(all(sums(t, 10)), both)
  assert.deepEqual([...t.servers.values()].map((s) => minute(s.since)), [0, 6])
  // Before 0.25.1 only the start of the whole record was stored.
  const old = unpackTimeline({ ...head, servers: head.servers.map((s) => s.slice(0, 3)) }, (id) => chunks.get(id))!
  assert.deepEqual([...old.servers.values()].map((s) => minute(s.since)), [0, 0])
})

test('two devices that began to record at another time say the same of the time that both have', () => {
  /** What happens, whoever looks: a rest, work and a command that go on, a new rest, and work after it. */
  const scene = (at: number): HostData[] => {
    const [server] = three()
    const rests = at >= 12 && at < 25
    return [{
      ...server,
      worktrees: server.worktrees.map((w) => (w.displayName === 'b' ? place('b', rests ? 'done' : 'working', min(rests ? 11.5 : at < 12 ? -60 : 24.5)) : w)),
      messages: [...server.messages, ...(at >= 12 ? [up('b', min(11.4), 'ask')] : [])]
    }]
  }
  const from = (first: number) => {
    const t = newTimeline(min(first))
    for (let at = first; at <= 40; at++) read(t, at, scene(at))
    return t
  }
  const [early, late] = [from(0), from(4)]
  const [a, b] = [sums(early, 40, 36), sums(late, 40)]
  assert.deepEqual({ ...a, stood: 0 }, { ...b, stood: 0 })
  assert.equal(b.all, 3 * 36)
  assert.equal(sums(early, 40).all, 3 * 40)
})

test('a server that does not answer has a gap of its own, and the others go on', () => {
  const t = newTimeline(min(0))
  const hosts = (silent: boolean): HostData[] => [
    orca(LAPTOP, ['Docs Bot'], { workers: [worker('l')], worktrees: [home('Docs Bot'), place('l', 'working', min(-9))] }),
    orca(BOX, [], { workers: [worker('a')], worktrees: [place('a', 'working', min(-9))], unreached: silent })
  ]
  const work = listOf('Docs Bot', { dispatchId: 'ctx_a' }, { dispatchId: 'ctx_l' })
  for (let at = 0; at <= 30; at++) read(t, at, hosts(at > 5 && at < 20), work)
  assert.deepEqual(t.gaps.map((g) => [g.mac, minute(g.from), minute(g.to)]), [[`env-${BOX}`, 5, 20]])
  assert.deepEqual(spansOf(t, 'ctx_l'), [['work', -9, 30]])
  // The chat says itself that it worked all the time, so that is known; its bar has no hole.
  assert.deepEqual(spansOf(t, 'ctx_a').at(-1)![2], 30)
  assert.equal(t.open.size, 2, 'it did not end because nobody could see it')
  // While it is silent, the panel says so too.
  const now = newTimeline(min(0))
  for (let at = 0; at <= 12; at++) read(now, at, hosts(at > 5), work)
  assert.deepEqual(timelineData(now, 8, min(12)).gaps.map((g) => [g.mac, minute(g.from), minute(g.to)]), [[BOX, 5, 12]])
  // A pass that did not read the workers writes nothing for them.
  const before = JSON.stringify([...now.open])
  const at = min(13)
  const { hosts: old, model } = reading(hosts(false).map((h) => ({ ...h, readAt: { mail: at, items: at, workers: min(12), sessions: min(12), chats: at } })), at, work)
  record(now, old, model, work, at)
  assert.equal(JSON.stringify([...now.open]), before)
})

test('a follow-up in the same chat is a new round of the same line', () => {
  const t = over([0, { since: -9 }], [1, { since: -9 }])
  const next = orca(BOX, ['Docs Bot'], {
    workers: [worker('a', { state: 'succeeded' }), worker('b', { terminal: 'structworker_a', session: 'chat-a' })],
    worktrees: [home('Docs Bot'), place('a', 'working', min(6.5))],
    messages: [up('a', min(1.5), 'worker_done', { payload: { outcome: 'succeeded' } })],
    items: [item(7, [link('a', { latest: 'ctx_b', startedAt: min(-10) })])]
  })
  read(t, 2, [orca(LAPTOP, []), { ...next, workers: [next.workers[0]], worktrees: [home('Docs Bot')] }])
  for (const at of [7, 8]) read(t, at, [orca(LAPTOP, []), next])
  assert.deepEqual(roundsOf(t).map((r) => [r.dispatch, r.key, r.item?.number, r.to === null ? null : minute(r.to), r.end]), [['ctx_a', 'chat-a', 7, 1.5, 'done'], ['ctx_b', 'chat-a', 7, null, null]])
})

test('it stays with the item it was seen at first, and says how many more it has', () => {
  const [seven, nine] = [item(7, [link('a')]), item(9, [link('a')], { lastActivityAt: min(5) })]
  const t = over([0, { since: -9, items: [seven] }], [1, { since: -9, items: [seven, nine] }], [2, { since: -9, items: [nine] }])
  assert.deepEqual([only(t).item?.number, only(t).more], [7, 1])
  // An item that gets another name has it here too; one without an item gets the first one there is.
  const later = over([0, { since: -9, items: [] }], [1, { since: -9, items: [seven] }], [2, { since: -9, items: [{ ...seven, title: 'A better name' }] }])
  assert.deepEqual([only(later).item?.title, only(later).more], ['A better name', 0])
})

test('beside a wait: how long its bot worked or rested, another worker of the item worked, and the checks ran', () => {
  const messages = [up('a', min(0), 'handoff')]
  const t = newTimeline(min(0))
  for (let at = 1; at <= 20; at++) {
    const items = [item(7, [link('a', { pr: { number: 12, state: 'open', checks: at > 15 ? 'pending' : 'passing' } }), link('b')])]
    const [laptop, server] = box({ state: 'done', since: 0, messages, items, bot: home('Docs Bot', at > 10 ? 'working' : 'done') })
    read(t, at, [laptop, { ...server, workers: [...server.workers, worker('b')], worktrees: [...server.worktrees, place('b', at > 5 ? 'done' : 'working', min(-9))] }])
  }
  const s = roundsOf(t).find((r) => r.dispatch === 'ctx_a')!.spans[0]
  assert.equal(s.what, 'wrote')
  assert.deepEqual([s.rest, s.work, s.peer, s.checks, s.unseen].map((ms) => ms / MINUTE), [10, 10, 5, 5, 0])
})

test('beside a wait: how long its bot was paused in Orca, also after it was stored, and a record from before that is read as ever', () => {
  const t = newTimeline(min(0))
  for (let at = 0; at <= 20; at++) read(t, at, box({ state: 'done', since: 0, messages: [up('a', min(0), 'handoff')], box: { bots: [{ id: 'id-Docs Bot', name: 'Docs Bot', paused: at > 12 }] } }))
  const { head } = packTimeline(t)
  const spans = (open: typeof head.open) => unpackTimeline({ ...JSON.parse(JSON.stringify(head)), open }, () => null)!.open.get('ctx_a')!.spans.map((s) => [s.what, s.rest / MINUTE, s.paused / MINUTE])
  assert.deepEqual(spans(head.open), [['wrote', 20, 8]])
  const before = head.open.map((r) => [...r.slice(0, 10), r[10].map((s) => s.slice(0, 11))]) as typeof head.open
  assert.deepEqual(spans(before), [['wrote', 20, 0]])
})

test('a pull request that is merged is marked once, when the reading shows it', () => {
  const look = (state: string): Look => ({ since: -9, items: [item(7, [link('a', { pr: { number: 12, state, checks: 'passing' } })])] })
  const t = over([0, look('open')], [1, look('open')], [2, look('merged')], [3, look('merged')])
  assert.deepEqual(t.merged, [{ at: min(2), item: `${BOX}:7`, number: 12 }])
  assert.equal(t.prs.size, 0)
  // One that was merged before anybody looked has no time, so it has no mark.
  assert.deepEqual(over([0, look('merged')], [1, look('merged')]).merged, [])
  assert.deepEqual(over([0, look('open')], [1, look('closed')], [2, look('closed')]).merged, [])
})

test('what ran before the recording: its start and its end, where both are known, and it is there once', () => {
  const t = newTimeline(min(0))
  const messages = [up('old', min(-100), 'worker_done', { payload: { outcome: 'failed' } }), up('ancient', min(-80 * 60), 'worker_done'), up('nostart', min(-50), 'worker_done')]
  const older = listOf('Docs Bot', { dispatchId: 'ctx_old', title: 'An older one', state: 'failed', startedAt: min(-160) }, { dispatchId: 'ctx_ancient', startedAt: min(-81 * 60) }, { dispatchId: 'ctx_nostart' })
  read(t, 0, box({ since: -9, messages }))
  assert.equal(t.older, false)
  read(t, 1, box({ since: -9, messages }), new Map(), older)
  assert.equal(t.older, true)
  read(t, 2, box({ since: -9, messages }), new Map(), older)
  const past = roundsOf(t).filter((r) => r.dispatch !== 'ctx_a')
  assert.deepEqual(past.map((r) => [r.dispatch, r.title, r.bot, minute(r.from), minute(r.to!), r.end, r.spans]), [['ctx_old', 'An older one', 'Docs Bot', -160, -100, 'failed', []]])
})

test('the record holds 3 days and no more bytes than there are for it: the oldest go first, and it says since when', () => {
  const t = madeTimeline(longDays(120), DEMO_NOW - DAYS)
  // As the days went by, one minute after the other would have written them.
  const all = t.chunks.flatMap((c) => c.rounds).sort((a, b) => a.to! - b.to!)
  t.chunks = []
  for (const r of all) {
    const last = t.chunks.at(-1)
    if (last && last.rounds.length < 40) last.rounds.push(r)
    else t.chunks.push({ id: (last?.id ?? 0) + 1, rounds: [r] })
  }
  assert.ok(all.length > 900 && all.reduce((n, r) => n + r.spans.length, 0) > 25_000)
  const { hosts, model } = reading([orca(LAPTOP, [])], DEMO_NOW)
  record(t, hosts, model, new Map(), DEMO_NOW)
  const { head, chunks } = packTimeline(t)
  const sizes = [...chunks.values()].map(storedBytes)
  assert.ok(sizes.every((s) => s < STORAGE_VALUE_MAX) && storedBytes(head) < STORAGE_VALUE_MAX)
  assert.ok(sizes.reduce((a, b) => a + b, 0) <= 330_000 + sizes.length * 2, String(sizes))
  assert.ok(t.cut !== null && t.cut > DEMO_NOW - DAYS && Math.min(...t.chunks.flatMap((c) => c.rounds.map((r) => r.to!))) >= t.cut - 1)
  assert.equal(timelineData(t, 72, DEMO_NOW).cut, t.cut)
  // What is over 3 days old goes, with the word that something is missing.
  const later = reading([orca(LAPTOP, [])], DEMO_NOW + TIMELINE_KEEP + HOUR)
  record(t, later.hosts, later.model, new Map(), DEMO_NOW + TIMELINE_KEEP + HOUR)
  assert.deepEqual([t.chunks.length, t.cut, t.merged.length], [0, null, 0])
})

test('a worker that goes on for days: its older spans go to the store of what is over, so that every minute writes little', () => {
  const t = newTimeline(min(0))
  for (let at = 0; at < 700; at++) read(t, at, box({ state: at % 2 ? 'done' : 'working', since: at - 0.5, messages: [up('a', min(-1), 'handoff')] }))
  const pieces = roundsOf(t)
  assert.ok(pieces.length > 3 && pieces.slice(0, -1).every((r) => r.to !== null && r.end === null && r.key === 'chat-a'))
  assert.ok(t.open.get('ctx_a')!.spans.length <= 101 && storedBytes(packTimeline(t).head) < 12_000)
  const spans = spansOf(t)
  assert.ok(spans.every(([, from, to], i) => to >= from && (i === 0 || Math.abs(from - spans[i - 1][2]) < 0.02)), 'without a hole and in order')
  assert.deepEqual([spans[0][1], spans.at(-1)![2]], [-0.5, 699])
})

test('200 open workers with much behind each: what is stored every minute stays under the limit of one value', () => {
  const t = newTimeline(min(0))
  const [laptop, server] = box({ since: -9 })
  const ids = Array.from({ length: 200 }, (_, i) => `w${i}`)
  const chat = { children: [{ id: 'c', kind: 'command', state: 'working', description: 'Run every test of the sample app on all three devices' }], mainAgent: { state: 'done' } }
  const items = ids.map((id, i) => item(100 + i, [link(id)], { title: `An item with a title that is as long as many are, number ${i}` }))
  let most = 0
  for (let at = 0; at < 60; at++) {
    read(t, at, [laptop, { ...server, items, workers: ids.map((id) => worker(id)), worktrees: [home('Docs Bot'), ...ids.map((id) => place(id, 'working', min(at - 0.5), at % 2 ? chat : {}))] }])
    most = Math.max(most, storedBytes(packTimeline(t).head))
  }
  assert.ok(most < 200_000, `${most} bytes`)
  assert.equal(t.open.size, 200)
})

/** Storage that refuses what Orca refuses; `fails`: the keys it cannot write. */
function storage(initial: Record<string, unknown> = {}, fails: (key: string) => boolean = () => false) {
  const data = new Map(Object.entries(initial))
  const writes: string[] = []
  const it: StorageLike = {
    get: async (key) => (data.has(key) ? structuredClone(data.get(key)) : null) as never,
    set: async (key, value) => {
      if (storedBytes(value) > STORAGE_VALUE_MAX || fails(key)) throw new Error('no')
      writes.push(key)
      data.set(key, structuredClone(value))
    },
    delete: async (key) => void data.delete(key),
    keys: async () => [...data.keys()]
  }
  return { it, data, writes }
}
/** The same as it comes back: in whole seconds. */
const plain = (t: Timeline) => JSON.parse(JSON.stringify({ rounds: roundsOf(t), gaps: t.gaps, merged: t.merged, servers: [...t.servers], since: t.since, prs: [...t.prs], cut: t.cut, older: t.older }))

test('it is stored and read back whole, and only what changed is written again', async () => {
  const t = madeTimeline()
  const { it, data, writes } = storage()
  const held: StoredDays = new Map()
  await writeTimeline(it, t, held)
  const again: StoredDays = new Map()
  const back = (await readTimeline(it, again))!
  assert.deepEqual(plain(back), plain(t))
  await writeTimeline(it, back, again)
  assert.deepEqual(writes, [`${TIMELINE_KEY}.1`, TIMELINE_KEY, TIMELINE_KEY], 'what is over is not written every minute')
  // A chunk that is gone from the record is gone from the storage.
  back.chunks = []
  await writeTimeline(it, back, again)
  assert.deepEqual([...data.keys()], [TIMELINE_KEY])
})

test('Orca stops between two writes: a round is there once, and what goes on goes on', async () => {
  const look = { since: -9 }
  const t = over([0, look], [1, look], [2, look])
  let broken = false
  const { it } = storage({}, (key) => broken && key === TIMELINE_KEY)
  const held: StoredDays = new Map()
  await writeTimeline(it, t, held)
  // The round ends and is written with those that are over, but the head with the open ones is not.
  read(t, 3, box({ since: 0, gone: true, messages: [up('a', min(2.5), 'worker_done')] }))
  broken = true
  await assert.rejects(writeTimeline(it, t, held))
  const back = (await readTimeline(it, new Map()))!
  assert.ok(roundsOf(back).filter((r) => r.dispatch === 'ctx_a').length >= 1)
  read(back, 4, box({ since: 0, gone: true, messages: [up('a', min(2.5), 'worker_done')] }))
  assert.deepEqual(roundsOf(back).map((r) => [r.dispatch, minute(r.to!)]), [['ctx_a', 2.5]])
})

test('an old store, none, or a broken one: the recording begins, and what can be read is kept', async () => {
  for (const nothing of [{}, { 'worktime.v1': { version: 1 } }, { [TIMELINE_KEY]: null }, { [TIMELINE_KEY]: 'x' }, { [TIMELINE_KEY]: { version: 2, since: 1 } }, { [TIMELINE_KEY]: { version: 1 } }]) assert.equal(await readTimeline(storage(nothing).it, new Map()), null)
  // Only a start: each list that is missing is empty.
  const bare = unpackTimeline({ version: 1, since: 5 }, () => null)!
  assert.deepEqual([bare.since, bare.open.size, bare.chunks, bare.older], [5, 0, [], false])
  const { head, chunks } = packTimeline(madeTimeline())
  // A chunk that is gone, a round that is none, a state that a later version knows.
  assert.equal(roundsOf(unpackTimeline(head, () => undefined)!).length, head.open.length)
  const rounds = [...chunks.values()][0]
  const odd = unpackTimeline(head, () => [null, 7, ['x'], [...rounds[0].slice(0, 10), [[99, 0, 60], ['x'], null, [0, 5, 60]]], ...rounds.slice(1)])!
  const [first] = odd.chunks[0].rounds
  assert.deepEqual(first.spans.map((s) => [s.what, s.to - s.from]), [['unknown', 60_000], ['work', 60_000]])
  assert.equal(odd.chunks[0].rounds.length, rounds.length)
  for (const v of [null, 7, 'x', {}, { at: 1 }, { at: 1, since: 1, from: 1 }]) assert.equal(normalizeTimeline(v), null)
})

test('the longest days of many workers go to the panel within what Orca lets through', async () => {
  // As many as fit in the store: more are never sent.
  const t = madeTimeline(longDays(120), DEMO_NOW - DAYS)
  const { hosts, model } = reading([orca(LAPTOP, [])], DEMO_NOW)
  record(t, hosts, model, new Map(), DEMO_NOW)
  const { pack, piece } = packer()
  const packed = pack(timelineData(t, 72, DEMO_NOW))
  fits(packed)
  const data = normalizeTimeline(await unpack(packed, async (of) => { const p = piece(of); fits(p); return p }))!
  assert.equal(data.rounds.length, roundsOf(t).length)
  // A shorter period has only what was in it, and of a long round only its last spans.
  const short = normalizeTimeline(timelineData(t, 3, DEMO_NOW))!
  assert.ok(short.rounds.length > 0 && short.rounds.length < data.rounds.length)
  assert.ok(short.rounds.every((r) => (r.to ?? DEMO_NOW) > short.from && r.spans.every((s) => s.to > short.from)))
})

test('nothing of a message, a prompt or a command is in the record', () => {
  const secret = 'hunter2secret'
  const chat = { children: [{ id: 'c', kind: 'command', state: 'working', description: `curl -u me:${secret} https://example.com` }], mainAgent: { state: 'done' }, lastPrompt: secret, toolInput: secret, toolName: `x ${secret}`, activity: { title: secret } }
  const messages = [up('a', min(-1), 'question', { subject: secret, body: secret }), down('a', min(-0.5), 'handoff', { subject: secret, body: secret })]
  const t = newTimeline(min(0))
  for (let at = 0; at < 8; at++) read(t, at, box({ state: at < 5 ? 'working' : 'done', since: at < 5 ? -9 : 4.5, chat, messages }))
  assert.deepEqual([...new Set(spansOf(t).map(([what]) => what))], ['command', 'work', 'stopped'])
  assert.ok(!JSON.stringify(plain(t)).includes(secret) && !JSON.stringify(packTimeline(t).head).includes(secret))
})
