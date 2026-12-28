// The made-up picture behind the example in the README: eight live workers of three bots, one of them on
// another server than its bot, three chats of bots at work, one list of work that was not read, two items
// in progress without a worker, work that moves, and three servers of which one has room. A test holds the README to what the code prints of it.
import { HOUR } from '../src/model'
import type { LiveRow, Snapshot, TraceRow } from '../src/snapshot'
import { CROWD_NOW, crowd, liveRow, readOrca, steady, usage, workItem } from './crowd'

const ago = (minutes: number) => CROWD_NOW - minutes * 60_000
const HOME: Record<string, string> = { 'Release Desk': 'Build Box', 'Docs Bot': 'Build Box', 'Test Bench': 'Laptop', 'Idea Box': 'Laptop' }

const worker = (bot: string, id: string, doing: LiveRow['doing'], work: LiveRow['work'], more: Partial<LiveRow> = {}): LiveRow =>
  liveRow(bot, HOME[bot], { label: `Worker ${id} · Checkout`, dispatch: `ctx_${id}`, doing, since: ago(3), work, began: work?.startedAt ?? null, ...more })
const item = (bot: string, number: number, title: string, minutes: number, status = 'in_progress') => workItem(bot, HOME[bot], number, { title, status, changedAt: ago(minutes) })
const work = (title: string, minutes: number, pr: number | null = null): LiveRow['work'] => ({ title, followUp: false, startedAt: ago(minutes), pr: pr === null ? null : { number: pr, state: 'draft', url: `https://example.com/pull/${pr}` } })

const piece = (id: number, holder: string, label: string, minutes: number, answered = false): TraceRow => ({
  id: `tr_${id}`, label, state: 'moving', answered, holderLabel: holder, heldSince: ago(minutes), lastAt: ago(minutes), macs: [HOME[holder]], bots: [holder], stuck: [], count: 3, items: []
})

export function exampleSnapshot(): Snapshot {
  const installer = item('Release Desk', 41, 'Ship v2.5.0', 6)
  return {
    ...crowd({ bots: 0, pairs: 0 }),
    stuck: [],
    macs: ['Laptop', 'Build Box', 'Spare Box'],
    hosts: [readOrca('Laptop', { local: true, usage: usage(steady(14, 20), 0.34) }), readOrca('Build Box', { usage: usage(steady(8, 20), 0.4), places: 6 }), readOrca('Spare Box', { usage: usage(steady(3, 20), 0.72) })],
    botHomes: Object.entries(HOME).map(([name, mac]) => ({ name, mac, id: null })),
    liveWorkers: [
      worker('Release Desk', '1a2b3c', 'working', work('Build the installer for v2.5.0', 6, 120), { items: [installer, item('Release Desk', 44, 'Renew the signing key', 90), item('Release Desk', 47, 'Send the beta to the testers', 300, 'waiting')] }),
      worker('Release Desk', '2b3c4d', 'working', work('Check the signature on a clean machine', 42), { mac: 'Laptop', items: [installer] }),
      worker('Release Desk', '3c4d5e', 'command', work('Run every test on the release branch', 131)),
      worker('Release Desk', '4d5e6f', 'working', { title: 'Write the release notes', followUp: true, startedAt: null, pr: null }),
      worker('Release Desk', '5e6f70', 'resting', work('Compare the two price pages', 26 * 60, 117)),
      worker('Docs Bot', '6f7081', 'working', work('Search the docs by "exact words"', 18), { items: [item('Docs Bot', 57, 'Search in the docs', 18)] }),
      worker('Docs Bot', '708192', 'resting', work('Rename the first guide', 200)),
      worker('Test Bench', '8192a3', 'working', null, { items: null })
    ],
    ownChats: [
      { bot: 'Release Desk', mac: HOME['Release Desk'], title: 'Home', since: ago(12) },
      { bot: 'Idea Box', mac: HOME['Idea Box'], title: 'Home', since: ago(4) },
      { bot: 'Docs Bot', mac: HOME['Docs Bot'], title: 'Plan the new guides', since: ago(1) }
    ],
    noWorker: [item('Docs Bot', 61, 'Plan the new guides', 4), item('Idea Box', 12, 'Sort the ideas of this month', 190)],
    workLists: [{ bot: 'Release Desk', error: null, notOpen: 0 }, { bot: 'Docs Bot', error: null, notOpen: 1 }, { bot: 'Test Bench', error: 'no answer in time', notOpen: 0 }],
    workingBots: ['Docs Bot', 'Idea Box', 'Release Desk', 'Test Bench'],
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
