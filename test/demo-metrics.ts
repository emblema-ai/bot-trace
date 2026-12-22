// Made-up numbers for the Metrics tab: fourteen days of asks, answers, items and stuck workers of
// the bots in fixtures/sample.ts, for the picture of the tab and its tests. Nothing here comes from
// a real Orca; every time and title is invented.
import type { MetricsData, StuckRow, WaitRow } from '../src/metrics'
import { LOCAL_BOTS, LOCAL_NAME, SERVER, SERVER_BOTS, localBots, serverBots } from './fixtures/sample'

export const METRICS_NOW = Date.parse('2026-12-12T18:00:00Z')
const MIN = 60_000
const DAY = 24 * 60 * MIN
const BOX = SERVER.name

function rand(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

/** From, to, questions and handoffs of the last seven days, then those of the seven before. */
const PAIRS: [from: string, to: string, questions: number, handoffs: number, questionsBefore: number, handoffsBefore: number][] = [
  ['Release Desk', 'Infra Keeper', 13, 6, 6, 5],
  ['Release Desk', 'Docs Bot', 7, 9, 8, 7],
  ['Support Desk', 'Docs Bot', 5, 3, 4, 6],
  ['Data Loader', 'Infra Keeper', 6, 4, 3, 2],
  ['Test Bench', 'Release Desk', 5, 8, 4, 9],
  ['Design Desk', 'Style Guide', 3, 2, 5, 1],
  ['Roadmap Bot', 'Release Desk', 2, 7, 3, 4],
  ['Docs Bot', 'Release Desk', 2, 5, 1, 3],
  ['Infra Keeper', 'Test Bench', 2, 1, 4, 2],
  ['Triage Bot', 'Support Desk', 1, 6, 2, 8],
  ['Style Guide', 'Design Desk', 1, 1, 0, 2]
]
/** Of each bot: how long its first reply takes, in minutes, now and before. */
const REPLY: Record<string, [number, number]> = { 'Infra Keeper': [4.6, 1.8], 'Docs Bot': [2.4, 2.6], 'Release Desk': [1.6, 1.5], 'Test Bench': [6, 5], 'Style Guide': [0.8, 1.2] }

/** Bot, number, title, status, days since the last change. */
const STILL: [bot: string, number: number, title: string, status: string, days: number][] = [
  ['Roadmap Bot', 12, 'Plan the spring release', 'planned', 41],
  ['Roadmap Bot', 15, 'Compare the two search engines', 'planned', 33],
  ['Roadmap Bot', 21, 'Collect ideas for the mobile app', 'planned', 19],
  ['Docs Bot', 34, 'Rewrite the getting started page', 'planned', 16],
  ['Docs Bot', 38, 'Add a page about backups', 'waiting', 9],
  ['Infra Keeper', 27, 'Move the build cache to the new disk', 'planned', 12],
  ['Style Guide', 30, 'Dark colours for the charts', 'waiting', 8]
]

export function demoMetrics(): MetricsData {
  const r = rand(7)
  const now = METRICS_NOW
  /** A time in this week or the one before. */
  const within = (week: 'now' | 'before') => now - (week === 'now' ? 0 : 7 * DAY) - (0.02 + r() * 0.96) * 7 * DAY
  /** Around `middle`, mostly near it and sometimes far above. */
  const around = (middle: number) => middle * (r() < 0.25 ? 3 + r() * 9 : 0.5 + r())
  const data: MetricsData = {
    readAt: now,
    since: now - 14 * DAY,
    servers: [
      { server: LOCAL_NAME, read: 'all', messages: 1240, mailFrom: now - 60 * DAY, items: 31, itemsFrom: now - 60 * DAY, atLimit: false },
      { server: BOX, read: 'all', messages: 5310, mailFrom: now - 60 * DAY, items: 268, itemsFrom: now - 60 * DAY, atLimit: false }
    ],
    skipped: [],
    missing: [],
    bots: [
      ...LOCAL_BOTS.map((name) => ({ name, server: LOCAL_NAME, id: String(localBots.find((b) => b.name === name)?.id) })),
      ...SERVER_BOTS.map((name) => ({ name, server: BOX, id: String(serverBots.find((b) => b.name === name)?.id) }))
    ],
    asks: [], mail: [], leftOut: [], waits: [], items: [], waitUnknown: [], stuck: []
  }
  for (const [from, to, ...n] of PAIRS)
    n.forEach((count, i) => {
      for (let k = 0; k < count; k++) {
        const week = i < 2 ? 'now' : 'before'
        const at = within(week)
        const type = i % 2 === 0 ? 'question' : 'handoff'
        const replied = r() < (type === 'question' ? 0.96 : 0.6)
        const replyAt = replied ? at + around((REPLY[to] ?? [3, 3])[week === 'now' ? 0 : 1]) * MIN : null
        data.asks.push({ at, type, from, to, replyAt })
        data.mail.push({ at, from, to })
        if (replyAt !== null) data.mail.push({ at: replyAt, from: to, to: from })
      }
    })

  let number = 100
  const homes: [string, string][] = data.bots.map((b) => [b.name, b.server])
  const item = (bot: string, server: string, title: string, status: string, createdAt: number, updatedAt: number, closed = false) => {
    data.items.push({ server, bot, number: ++number, title, status, createdAt, updatedAt, closedAt: closed ? updatedAt : null })
    return number
  }
  const wait = (row: WaitRow) => data.waits.push(row)
  for (const [week, opened, typical] of [['now', 41, 16], ['before', 36, 11]] as const)
    for (let k = 0; k < opened; k++) {
      const [bot, server] = homes[Math.floor(r() * homes.length)]
      const createdAt = within(week)
      const closed = r() < 0.86
      const updatedAt = Math.min(now - 5 * MIN, createdAt + r() * 2 * DAY)
      const id = item(bot, server, `Made-up task ${k + 1} of ${bot}`, closed ? 'done' : 'in_progress', createdAt, updatedAt, closed)
      const asked = createdAt + r() * (updatedAt - createdAt) * 0.5
      const night = new Date(asked).getUTCHours() >= 22 || new Date(asked).getUTCHours() < 7
      const how = r() < 0.86 ? 'answer' : r() < 0.7 ? 'bot' : 'owner'
      wait({ server, bot, item: id, asked, end: Math.min(now - MIN, asked + around(night ? typical * 4 : typical) * MIN), how })
    }
  for (const [bot, minutes, title] of [['Release Desk', 125, 'Ship v2.4.0 of the sample app'], ['Docs Bot', 64, 'Choose the picture for the front page'], ['Support Desk', 31, 'Answer the question about invoices'], ['Triage Bot', 12, 'Which label for slow pages?']] as const) {
    const server = homes.find(([name]) => name === bot)![1]
    const id = item(bot, server, title, 'needs_you', now - 3 * DAY, now - minutes * MIN)
    wait({ server, bot, item: id, asked: now - minutes * MIN, end: null, how: null })
  }
  for (const [bot, n, title, status, days] of STILL)
    data.items.push({ server: BOX, bot, number: n, title, status, createdAt: now - (days + 2) * DAY, updatedAt: now - days * DAY - 60 * MIN, closedAt: null })

  const stuck = (kind: StuckRow['kind'], week: 'now' | 'before', times: number, typical: number) => {
    for (let k = 0; k < times; k++) {
      const since = within(week)
      const clearedAt = since + around(typical) * MIN
      data.stuck.push({ server: BOX, bot: SERVER_BOTS[Math.floor(r() * SERVER_BOTS.length)], kind, since, clearedAt: clearedAt < now ? clearedAt : null, ended: false })
    }
  }
  stuck('permission', 'now', 5, 6)
  stuck('permission', 'before', 9, 5)
  stuck('usage-limit', 'now', 2, 190)
  stuck('usage-limit', 'before', 1, 240)
  stuck('stopped', 'now', 2, 14)
  stuck('stopped', 'before', 4, 9)
  data.stuck.push({ server: BOX, bot: 'Data Loader', kind: 'usage-limit', since: now - 100 * MIN, clearedAt: null, ended: false })
  return data
}
