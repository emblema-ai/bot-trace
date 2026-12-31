// The made-up picture behind the example in the README: eight live workers of three bots, one of them on
// another server than its bot, three chats of bots at work, one list of work that was not read, two items
// in progress without a worker, work that moves, and three servers of which one has room
// and no Bot Trace. A test holds the README to what the code prints of it.
import { HOUR } from '../src/model'
import type { LiveRow, Snapshot, TraceRow } from '../src/snapshot'
import type { WorkerNow } from '../src/waits'
import { CROWD_NOW, crowd, learned, liveRow, readOrca, steady, tells, usage, workItem, workTimes } from './crowd'

const ago = (minutes: number) => CROWD_NOW - minutes * 60_000
const HOME: Record<string, string> = { 'Release Desk': 'Build Box', 'Docs Bot': 'Build Box', 'Test Bench': 'Laptop', 'Idea Box': 'Laptop' }

const worker = (bot: string, id: string, doing: LiveRow['doing'], minutes: number | null, work: LiveRow['work'], more: Partial<LiveRow> = {}): LiveRow =>
  liveRow(bot, HOME[bot], { label: `Worker ${id} · Checkout`, dispatch: `ctx_${id}`, doing, since: ago(3), work, began: minutes === null ? null : ago(minutes), ...more })
const item = (bot: string, number: number, title: string, minutes: number, status = 'in_progress') => workItem(bot, HOME[bot], number, { title, status, changedAt: ago(minutes) })
const work = (title: string, pr: number | null = null, ofEarlier = false): LiveRow['work'] => ({ title, ofEarlier, pr: pr === null ? null : { number: pr, state: 'draft', url: `https://example.com/pull/${pr}` } })

const piece = (id: number, holder: string, label: string, minutes: number, answered = false): TraceRow => ({
  id: `tr_${id}`, label, state: 'moving', answered, holderLabel: holder, heldSince: ago(minutes), lastAt: ago(minutes), macs: [HOME[holder]], bots: [holder], stuck: [], count: 3, items: []
})

export function exampleSnapshot(): Snapshot {
  const installer = item('Release Desk', 41, 'Ship v2.5.0', 6)
  return {
    ...crowd({ bots: 0, pairs: 0 }),
    stuck: [],
    macs: ['Laptop', 'Build Box', 'Spare Box'],
    hosts: [readOrca('Laptop', { local: true, usage: usage(steady(19, 20), 0.5, CROWD_NOW, 2, [], 0.82) }), tells(readOrca('Build Box', { usage: usage(steady(17, 20), 0.21, CROWD_NOW, 6, learned(72, 1.8, 4.5, [2, 3, 5, 6])) }), 0.91), readOrca('Spare Box', { usage: usage(steady(3, 20), 0.72, CROWD_NOW, 0, learned(120, 1.8, 3)) })],
    botHomes: Object.entries(HOME).map(([name, mac]) => ({ name, mac, id: null })),
    liveWorkers: [
      worker('Release Desk', '1a2b3c', 'working', 6, work('Build the installer for v2.5.0', 120), { items: [installer, item('Release Desk', 44, 'Renew the signing key', 90), item('Release Desk', 47, 'Send the beta to the testers', 300, 'waiting')] }),
      worker('Release Desk', '2b3c4d', 'working', 42, work('Check the signature on a clean machine'), { mac: 'Laptop', items: [installer] }),
      worker('Release Desk', '3c4d5e', 'command', 131, work('Run every test on the release branch')),
      worker('Release Desk', '4d5e6f', 'working', 200, work('Write the release notes', null, true), { followUp: true, opened: ago(3) }),
      worker('Release Desk', '5e6f70', 'resting', 26 * 60, work('Compare the two price pages', 117)),
      worker('Docs Bot', '6f7081', 'working', 18, work('Search the docs by "exact words"'), { items: [item('Docs Bot', 57, 'Search in the docs', 18)] }),
      worker('Docs Bot', '708192', 'resting', 200, work('Rename the first guide')),
      worker('Test Bench', '8192a3', 'working', null, null, { items: null })
    ],
    ownChats: [
      { bot: 'Release Desk', mac: HOME['Release Desk'], title: 'Home', since: ago(12) },
      { bot: 'Idea Box', mac: HOME['Idea Box'], title: 'Home', since: ago(4) },
      { bot: 'Docs Bot', mac: HOME['Docs Bot'], title: 'Plan the new guides', since: ago(1) }
    ],
    noWorker: [item('Docs Bot', 61, 'Plan the new guides', 4), item('Idea Box', 12, 'Sort the ideas of this month', 190)],
    workLists: [{ bot: 'Release Desk', error: null, notOpen: 0 }, { bot: 'Docs Bot', error: null, notOpen: 1 }, { bot: 'Test Bench', error: 'no answer in time', notOpen: 0 }],
    workingBots: ['Docs Bot', 'Idea Box', 'Release Desk', 'Test Bench'],
    workTimes: workTimes([['Release Desk', 'Build Box', 74, 512], ['Release Desk', 'Laptop', 0, 96], ['Docs Bot', 'Build Box', 41, 187], ['Test Bench', 'Laptop', 0, 58], ['Idea Box', 'Laptop', 12, 0]]),
    traces: [
      piece(1, 'Release Desk', 'PR 120: may the installer go out?', 9),
      piece(2, 'Docs Bot', 'Item 57: which guide comes first?', 25),
      piece(3, 'Release Desk', 'Item 41: ship v2.5.0', 2 * HOUR / 60_000),
      piece(4, 'Docs Bot', 'Screenshots for the new guide', 70, true),
      piece(5, 'Docs Bot', 'Old links on the start page', 95, true),
      piece(6, 'Test Bench', 'Run the slow tests at night', 140, true)
    ]
  }
}

const still = (bot: string, title: string | null, number: number | null, what: WorkerNow['what'], minutes: number, more: Partial<WorkerNow> = {}): WorkerNow => ({
  dispatch: `ctx_${minutes}`, key: `chat_${minutes}`, bot, mac: HOME[bot], title, item: number === null ? null : { key: `${HOME[bot]}:${number}`, number, title: 'An item' }, more: 0, began: null,
  what, since: ago(minutes), from: null, words: null, tool: null, until: null, bots: 'rest', paused: false, peer: false, checks: false, ...more
})

/** What these workers do, and whom the two at rest wait for. */
export const exampleWorkers = (): WorkerNow[] => [
  still('Release Desk', 'Build the installer for v2.5.0', 41, 'work', 3),
  still('Release Desk', 'Run every test on the release branch', null, 'command', 25, { words: 'Run every test' }),
  still('Docs Bot', 'Rename the first guide', null, 'note', 100),
  still('Release Desk', 'Compare the two price pages', null, 'wrote', 190, { bots: 'work' })
]
