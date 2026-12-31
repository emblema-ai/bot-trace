// The "demo" scenario behind the listing images in media/: the made-up Orcas of test/fixtures,
// trimmed to nine bots, five items in Needs you, one stuck worker (on its usage limit) and the
// handoffs and questions between them, with some more workers, two of them on another Orca than their
// bot, and a third Orca that has room. Everything here is invented.
import { buildModel, type HostData, type Hour, type Model, type TraceDetail, type Usage, type WorkLists } from '../src/model'
import type { ListAnswer } from '../src/protocol'
import { toDetail, toSnapshot } from '../src/snapshot'
import { DEFAULT_UI, type UiState } from '../src/view'
import { learned, workTimes } from './crowd'
import { FIXTURE_NOW, localHost, serverHost } from './fixture-model'
import { LOCAL_NAME, localBots, localWorktrees, openItems, sample, serverItems, workLists } from './fixtures/sample'

export const DEMO_NOW = FIXTURE_NOW

/** Laptop keeps only Design Desk, whose handoff to Infra Keeper crosses to Build Box. */
const LOCAL_KEPT = new Set(['Design Desk'])
/** One item in Needs you for each of five bots. */
const ITEMS_KEPT = new Set([41, 57, 62, 70, 90])

const ago = (minutes: number) => DEMO_NOW - minutes * 60_000
type Row = Record<string, unknown>
type Job = { id: string; bot: string; title: string; place: string; here?: boolean; state: 'working' | 'done'; since: number; started: number; items: Row[] }
const item = (bot: string, number: number, title: string, changed: number, status = 'in_progress'): Row => ({ number, title, status, owner: { name: bot }, bot, lastActivityAt: ago(changed) })
/** The workers beside the two of the fixtures; the first is a second follow-up, open for over 5 hours. `here`: on the laptop, although their bots live on Build Box. */
const JOBS: Job[] = [
  { id: 'doc102', bot: 'Docs Bot', title: 'Take the pictures for the tutorials', place: 'tutorials', here: true, state: 'working', since: 4, started: 21, items: [item('Docs Bot', 65, 'Pictures in all three tutorials', 4), item('Docs Bot', 67, 'A short film for the start page', 95, 'waiting'), item('Docs Bot', 68, 'One size for all pictures', 200, 'planned')] },
  { id: 'inf102', bot: 'Infra Keeper', title: 'Renew the certificate', place: 'certificates', state: 'working', since: 2, started: 43, items: [item('Infra Keeper', 91, 'The preview server has a new certificate', 2)] },
  { id: 'map103', bot: 'Roadmap Bot', title: 'Compare the last two surveys', place: 'surveys', state: 'done', since: 18, started: 75, items: [item('Roadmap Bot', 82, 'What the surveys say about dark mode', 18)] },
  { id: 'dat104', bot: 'Data Loader', title: 'Try the import on a small file', place: 'small-import', here: true, state: 'working', since: 7, started: 9, items: [] }
]
const link = (id: string, minutes: number, here = false): Row => ({ kind: 'dispatch', ref: `ctx_${id}`, latest: null, state: 'working', host: here ? LOCAL_NAME : null, startedAt: ago(minutes) })
const ITEMS: Row[] = [
  ...JOBS.flatMap((j) => j.items.map((i) => ({ ...i, links: [link(j.id, j.started, j.here)] }))),
  ...openItems.filter((i) => i.number !== 45 && i.number !== 58),
  { ...item('Style Guide', 71, 'New heading styles for the docs', 26), links: [] },
  { ...item('Release Desk', 45, 'Write down how a release goes', 120), links: [] }
]
const workersOn = (here: boolean): Row[] =>
  JOBS.filter((j) => (j.here ?? false) === here).map((j) => ({ dispatchId: `ctx_${j.id}`, run: null, state: 'ready', liveness: 'live', terminal: `structworker_${j.id}`, workspace: `sample-app::/w/${j.place}`, host: 'local', session: `chat-${j.id}`, activity: j.state }))
const placesOn = (here: boolean): Row[] =>
  JOBS.filter((j) => (j.here ?? false) === here).map((j) => ({ displayName: j.place, path: `/w/${j.place}`, bot: null, botHome: false, agents: [{ orcaSessionId: `chat-${j.id}`, state: j.state, stateStartedAt: ago(j.since) }] }))
const WORK: WorkLists = new Map(
  ['Docs Bot', 'Infra Keeper', 'Roadmap Bot', 'Data Loader'].map((bot) => [
    bot,
    { error: null, rows: [...(workLists[bot] ?? []), ...JOBS.filter((j) => j.bot === bot).map((j) => ({ dispatchId: `ctx_${j.id}`, title: j.title, state: 'working', server: j.here ? LOCAL_NAME : null, startedAt: ago(j.started), pr: null }))] }
  ])
)
/** What the two workers of the fixtures do now: the usage limit stopped one, the other waits for a command it started. */
const ACTIVITY: Record<string, string> = { ctx_lim001: 'idle', ctx_qst001: 'command' }
/** The Home chat of Style Guide works on what it was asked. */
const atWork = (w: Row): Row => (w.bot === 'Style Guide' && w.botHome === true ? { ...w, agents: (w.agents as Row[]).map((a) => ({ ...a, state: 'working', stateStartedAt: ago(3), activity: { title: 'Home' } })) } : w)

/** What was measured in these last minutes, every 2 of them: the load goes up and down around `around`, by the
 * cores, and `workers` says how many ran so many minutes ago. `hours`: what the days before that come to. `busy`: how
 * busy the processors are for each 1x of load, on the computer Bot Trace runs on. */
const measuredFor = (minutes: number, cores: number, gb: number, around: (ago: number) => number, free: number, workers: (ago: number) => number, hours: Hour[] = [], busy?: number): Usage => ({
  cores,
  total: gb * 2 ** 30,
  readings: Array.from({ length: minutes / 2 }, (_, i) => {
    const before = minutes - 2 - i * 2
    const wave = 1 + 0.16 * Math.sin(i / 2.3) + 0.12 * Math.sin(i / 0.9 + cores) + 0.07 * Math.sin(i * 2.4)
    return { at: ago(before), load: Math.round(around(before) * wave * cores * 100) / 100, free: Math.round((free + 0.03 * Math.sin(i / 11)) * 1000) / 1000, workers: workers(before), ...(busy && { busy: Math.min(1, Math.round(around(before) * wave * busy * 1000) / 1000) }) }
  }),
  hours
})
/** The laptop was measured for a while only, so it still has the start value; of the others some days are known. */
const LAPTOP_USE = measuredFor(80, 10, 48, (m) => (m < 24 ? 1.56 : 0.6), 0.6, (m) => (m < 9 ? 2 : m < 21 ? 1 : 0), [], 0.54)
const BUILD_USE = measuredFor(300, 12, 64, (m) => (m < 45 ? 0.72 : m < 130 ? 1.5 : m < 160 ? 2.2 : 0.5), 0.17, (m) => (m < 43 ? 4 : m < 75 ? 3 : m < 170 ? 5 : 1), learned(72, 1.6, 4.2, [1, 3, 4, 5, 4, 2], DEMO_NOW))
const SPARE_USE = measuredFor(300, 16, 64, (m) => (m > 190 && m < 250 ? 0.95 : 0.24), 0.71, (m) => (m > 190 && m < 250 ? 3 : 0), learned(120, 1.4, 2.6, [0, 0, 1, 3, 2, 0], DEMO_NOW))

/** What they worked in the last 24 hours, by minutes: its own chats and its workers, and how many times that in 7 days. */
const WORK_TIMES = workTimes(
  [
    ['Infra Keeper', 'Build Box', 48, 566, 5.2],
    ['Docs Bot', 'Build Box', 65, 214, 4.1],
    ['Docs Bot', 'Laptop', 0, 92, 1.4],
    ['Release Desk', 'Build Box', 71, 118, 6.3],
    ['Roadmap Bot', 'Build Box', 22, 83, 3.2],
    ['Data Loader', 'Laptop', 0, 9, 1],
    ['Data Loader', 'Build Box', 6, 31, 3.5],
    ['Style Guide', 'Build Box', 24, 0, 2.5],
    ['Test Bench', 'Build Box', 12, 40, 4],
    ['Support Desk', 'Build Box', 8, 0, 6]
  ],
  { since: DEMO_NOW - 30 * 24 * 60 * 60_000 }
)

let model: Model | null = null

function demoModel(): Model {
  if (model) return model
  const local = localHost({
    usage: LAPTOP_USE,
    starts: new Map([['ctx_doc102', { at: ago(21), after: 'ctx_doc101' }], ['ctx_doc101', { at: ago(150), after: 'ctx_doc100' }], ['ctx_doc100', { at: ago(323), after: null }]]),
    bots: localBots.filter((b) => b.server !== undefined || LOCAL_KEPT.has(String(b.name))),
    worktrees: [...localWorktrees.filter((w) => LOCAL_KEPT.has(String(w.bot))), ...placesOn(true)],
    workers: workersOn(true)
  })
  const server = serverHost({
    usage: BUILD_USE,
    // One of them is paused, as its owner can set it in Orca.
    bots: serverHost().bots.map((b) => (b.name === 'Infra Keeper' ? { ...b, paused: true } : b)),
    items: [...serverItems.filter((i) => ITEMS_KEPT.has(Number(i.number))), ...ITEMS],
    worktrees: [...sample.worktrees.map(atWork), ...placesOn(false)],
    workers: [...sample.workers.map((w) => ({ ...w, activity: ACTIVITY[String(w.dispatchId)] ?? null })), ...workersOn(false)]
  })
  const spare: HostData = { mac: 'Spare Box', local: false, fetchedAt: DEMO_NOW, messages: [], runs: [], workers: [], worktrees: [], bots: [], items: [], errors: [], usage: SPARE_USE }
  model = buildModel([local, server, spare], DEMO_NOW, [], WORK)
  return model
}

export function demoList(): ListAnswer {
  return { snapshot: toSnapshot(demoModel(), DEMO_NOW, WORK, WORK_TIMES), refreshing: false, error: null }
}

export function demoDetail(id: string): TraceDetail | null {
  const d = demoModel().details.get(id)
  return d ? toDetail(d) : null
}

export function demoTraceId(labelStart: string): string {
  const t = demoModel().traces.find((t) => t.label.startsWith(labelStart))
  if (!t) throw new Error(`no demo trace "${labelStart}"`)
  return t.id
}

/** The panel states the listing images show. */
export function demoViews(): Record<'graph' | 'selected' | 'live' | 'trace' | 'devices' | 'news', UiState> {
  const base: UiState = { ...DEFAULT_UI, window: '7d' }
  return {
    graph: base,
    selected: { ...base, selection: { kind: 'node', id: 'Release Desk' } },
    live: { ...base, selection: { kind: 'live', id: '' } },
    trace: { ...base, trace: demoTraceId('Item 41') },
    devices: { ...base, tab: 'devices' },
    news: { ...base, tab: 'news' }
  }
}
