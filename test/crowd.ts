// A made-up crowd of any size for the layouts: up to 40 bots on two Orcas, with the marks a bot can
// have, mail between them and items that wait. Every name and title is invented. The same numbers
// always give the same crowd.
import { deviceColors } from '../src/device-colors'
import { HOUR, type BotLink, type Hour, type NeedsYouItem, type StuckItem, type Usage, type WorkItem } from '../src/model'
import { ownNumbers } from '../src/room'
import type { LiveRow, Snapshot } from '../src/snapshot'
import { lineOf } from '../src/told'
import type { WorkTimes } from '../src/worktime'

export const CROWD_NOW = Date.parse('2026-12-14T16:00:00Z')

const NAMES = [
  'Release Desk', 'Test Bench', 'Docs Bot', 'Infra Keeper', 'Support Desk', 'Roadmap Bot', 'Style Guide', 'Data Loader',
  'App Builder', 'Desktop Builder', 'Press Room', 'Idea Box', 'Lab Bench', 'Voice Builder', 'Billing Desk', 'News Reader',
  'Cleanup Crew', 'Survey Builder', 'Bridge Bot', 'Performance And Load Coach', 'Design Desk', 'Inbox Sorter', 'Triage Bot',
  'Usage Analyst', 'Contract Reader', 'Ox', 'Migration Planner For Old Data', 'Weather', 'Translation Checker', 'Demo Host',
  'Backup Watch', 'Color Picker', '文档助手', 'Newsletter', 'Accessibility Reviewer', 'Map Maker', 'Quiz Master', 'Garden Shop',
  'Internationalization', 'Zoo'
]
const TITLES = ['Pick a release day', 'Approve the new price page', 'Which guide comes first?', 'Choose the icon for the menu', 'May the nightly import run twice?', 'Two texts for the banner', 'Close the old survey']

/** A live worker with nothing known of it but its bot, unless `more` says it. Its session was opened once, when it
 * began, unless `opened` says otherwise. */
export const liveRow = (bot: string, mac: string, more: Partial<LiveRow> = {}): LiveRow => ({ bot, mac, label: 'Worker 1', state: 'ready', dispatch: '', doing: null, since: null, items: [], work: null, followUp: false, began: null, opened: more.began ?? null, ...more })

/** An open item in progress, unless `more` says otherwise. */
export const workItem = (bot: string, mac: string, number: number, more: Partial<WorkItem> = {}): WorkItem => ({ key: `${mac}:${number}`, mac, bot, botId: `bot-${number}`, number, title: `Item ${number}`, status: 'in_progress', changedAt: CROWD_NOW - number * 60_000, ...more })

/** A computer with 10 cores and 64 GB, so one worker counts as 2 cores and 8 GB until `hours` says better,
 * measured every 2 minutes, the last time just now: its load each time, the part of its memory that is
 * available, and how busy its processors were where that is known. */
export const usage = (loads: number[], free = 0.5, at = CROWD_NOW, workers: number | null = 0, hours: Hour[] = [], busy?: number): Usage => ({
  cores: 10,
  total: 64 * 2 ** 30,
  readings: loads.map((load, i) => ({ at: at - (loads.length - 1 - i) * 120_000, load, free, workers, ...(busy !== undefined && { busy }) })),
  hours
})
/** The summary of so many hours up to now with these numbers of workers in turn, all of them at work, where each
 * takes so many cores and GB, and everything else 1 core and 10 GB. */
export const learned = (hours: number, cores: number, gb: number, workers: readonly number[] = [0, 1, 2, 3], at = CROWD_NOW): Hour[] =>
  Array.from({ length: hours }, (_, i) => {
    const n = workers[i % workers.length]
    return { at: Math.floor(at / HOUR) * HOUR - (hours - i) * HOUR, workers: n, atWork: n, readings: 30, load: 1 + n * cores, used: 10 + n * gb }
  })
/** The same load for so many minutes. */
export const steady = (load: number, minutes: number): number[] => Array.from({ length: minutes / 2 }, () => load)

/** An Orca that was read just now, unless `more` says otherwise. */
export const readOrca = (mac: string, more: Partial<Snapshot['hosts'][number]> = {}, at = CROWD_NOW): Snapshot['hosts'][number] => ({ mac, color: deviceColors(['Laptop', 'Build Box', 'Spare Box', mac]).get(mac)!, local: false, ok: true, reached: true, messages: 1, errors: [], fetchedAt: at, readAt: { mail: at, items: at, workers: at, sessions: at, chats: at }, usage: usage(steady(4, 20), 0.5, at), usageError: null, told: null, toldError: null, mostWorkers: null, disk: null, restartedAt: null, starts: [], ...more })

/** The same Orca with Bot Trace on it, which just told how busy its processors really are. From 85% on it goes by its load. */
export const tells = (host: Snapshot['hosts'][number], busy: number): Snapshot['hosts'][number] => {
  const own = host.usage && ownNumbers({ ...host.usage, readings: host.usage.readings.map((r) => ({ ...r, busy })) }, [], CROWD_NOW)
  return { ...host, told: own && { at: host.usage!.readings.at(-1)!.at, line: lineOf(own) } }
}

/** Working times as they are counted, by minutes: a bot (null: not known), a server, its own chats and its workers in the
 * last 24 hours, and how many times that in 7 days. Counted for 30 days, unless `since` says otherwise. */
export const workTimes = (rows: readonly (readonly [bot: string | null, server: string, own: number, workers: number, week?: number])[], more: Partial<WorkTimes> = {}): WorkTimes => ({
  since: CROWD_NOW - 30 * 24 * HOUR,
  bots: rows.map(([bot, server, own, workers, week = 5]) => ({ bot, server, in: { '24h': { own: own * 60_000, workers: workers * 60_000 }, '7d': { own: own * week * 60_000, workers: workers * week * 60_000 } } })),
  notRead: [],
  ...more
})

export type CrowdOptions = {
  bots: number
  items?: number
  /** Pairs of bots with mail; as many as there are bots when left out. */
  pairs?: number
  /** Every bot has every mark: two chats at work, seven live workers, items and a ring. For the least room. */
  full?: boolean
  /** How many minutes each bot worked in the last 24 hours, by its number: a fifth of it in its own chats. Nothing is counted when left out. */
  worked?: (index: number) => number
}

export function crowd({ bots, items = 0, pairs = bots, full = false, worked }: CrowdOptions): Snapshot {
  let seed = 11
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const names = NAMES.slice(0, bots)
  const home = (name: string) => (names.indexOf(name) % 5 === 4 ? 'Laptop' : 'Build Box')
  const links: BotLink[] = []
  if (names.length > 1)
    for (let p = 0; p < pairs; p++) {
      // A few bots have most of the mail, and the last fifth has none.
      const a = names[Math.floor(rnd() ** 2 * names.length * 0.8)]
      const b = names[Math.floor(rnd() * names.length * 0.8)]
      if (a === b) continue
      const last = rnd() ** 2 * 30
      for (let i = 0, n = 1 + Math.floor(rnd() ** 3 * 14); i < n; i++) {
        const [from, to] = i % 2 ? [b, a] : [a, b]
        links.push({ key: `m${p}-${i}`, at: CROWD_NOW - Math.round((last + i * 1.7) * HOUR), type: i % 3 ? 'handoff' : 'question', from, to, mac: home(from), subject: `Note ${p}.${i}`, traceId: 'tr_1', open: p % 9 === 4 && i === 0 })
      }
    }
  links.sort((a, b) => a.at - b.at)
  const waiting: NeedsYouItem[] = Array.from({ length: full ? Math.max(items, names.length) : names.length ? items : 0 }, (_, i) => {
    const bot = names[full && i < names.length ? i : Math.floor(rnd() * names.length)]
    return { key: `${home(bot)}:${i + 1}`, mac: home(bot), bot, number: i + 1, title: TITLES[i % TITLES.length], ask: null, question: null, chat: null, here: false, botId: `bot-${names.indexOf(bot)}`, since: CROWD_NOW - Math.round(rnd() ** 2 * 60 * HOUR), snoozedUntil: null, traceIds: [] }
  })
  const stuck = names
    .filter((_, i) => (full ? i % 2 === 0 : i % 13 === 7))
    .map((bot): StuckItem => ({ kind: 'usage-limit', label: 'Usage limit', reason: 'Hit its usage limit.', task: null, traceId: null, lane: `worker:${bot}`, laneLabel: 'Worker', bot, workspace: null, mac: home(bot), since: CROWD_NOW - 2 * HOUR, until: null, subject: '', live: true }))
  return {
    generatedAt: CROWD_NOW,
    newestFrom: null,
    traces: [],
    stuck,
    items: waiting,
    botHomes: names.map((name, i) => ({ name, mac: home(name), id: `bot-${i}` })),
    liveWorkers: names.flatMap((bot, i) => Array.from({ length: full ? 7 : i % 6 === 0 ? 1 + (i % 8) : 0 }, (_, k) => liveRow(bot, home(bot), { label: `Worker ${k + 1}`, dispatch: `ctx_${i}_${k}` }))),
    liveUnknown: [],
    notReached: [],
    noWorker: [],
    workerUnseen: [],
    // Some bots have only a chat at work, some also workers.
    ownChats: names.flatMap((bot, i) => ['Home', 'Weekly summary'].slice(0, full ? 2 : i % 5 === 2 || i === 6 ? 1 : 0).map((title, k) => ({ bot, mac: home(bot), title, since: CROWD_NOW - (2 + i + k) * 60_000 }))),
    otherChats: [],
    workLists: [],
    workingBots: [],
    workTimes: worked ? workTimes(names.map((name, i) => [name, home(name), Math.round(worked(i) / 5), Math.round(worked(i)) - Math.round(worked(i) / 5)] as const).filter(([, , own, workers]) => own + workers > 0)) : null,
    links,
    macs: ['Laptop', 'Build Box'],
    bots: [...names].sort(),
    hosts: ['Laptop', 'Build Box'].map((mac) => readOrca(mac, { local: mac === 'Laptop' }))
  }
}
