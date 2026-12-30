// Made-up Orcas for the tests of what each worker does (waits.ts, timeline.ts): a worker, its chat, its mail and its item, each
// as Orca prints it, with only what a test needs. Every name is invented.
import { buildModel, type HostData, type Model, type WorkLists } from '../src/model'

export type Row = Record<string, unknown>
export const START = Date.parse('2026-12-14T16:00:00Z')
export const MINUTE = 60_000
/** So many minutes after the first reading. */
export const min = (minutes: number) => START + minutes * MINUTE
export const [LAPTOP, BOX, SPARE] = ['Laptop', 'Build Box', 'Spare Box']

/** The worker `ctx_<id>` in the terminal `structworker_<id>`, with the chat `chat-<id>`. */
export const worker = (id: string, more: Row = {}): Row => ({ dispatchId: `ctx_${id}`, state: 'ready', liveness: 'live', terminal: `structworker_${id}`, workspace: `app::/w/${id}`, host: 'local', server: null, run: null, session: `chat-${id}`, activity: null, ...more })
/** Its workspace, with what the chat does and since when. */
export const place = (id: string, state: string, since: number, more: Row = {}): Row => ({ path: `/w/${id}`, displayName: id, bot: null, botHome: false, hostId: 'local', agents: [{ orcaSessionId: `chat-${id}`, state, stateStartedAt: since, updatedAt: since, ...more }] })
/** The bot's own chat. */
export const home = (bot: string, state = 'done', since = min(-600)): Row => ({ path: `/w/${bot}`, displayName: bot, bot, botHome: true, hostId: 'local', agents: [{ orcaSessionId: `home-${bot}`, state, stateStartedAt: since }] })
export const homeOf = (bot: string) => `orca_session_id:home-${bot}`

let count = 0
/** A message that bot or worker got, read by its receiver unless `read` says otherwise. */
export const mail = (at: number, type: string, from: string, to: string, more: Row = {}): Row => {
  const { payload, ...rest } = more
  const id = `msg_${++count}`
  return { id, run_id: null, from_handle: from, to_handle: to, type, priority: 'normal', thread_id: null, sequence: count, created_at: new Date(at).toISOString(), subject: 'Words', body: '', read: 1, payload: payload === undefined ? null : JSON.stringify(payload), ...rest }
}
/** From the worker to its bot, and from the bot to the worker. */
export const up = (id: string, at: number, type: string, more: Row = {}) => mail(at, type, `structworker_${id}`, homeOf('Docs Bot'), { ...more, payload: { dispatchId: `ctx_${id}`, ...(more.payload as Row) } })
export const down = (id: string, at: number, type: string, more: Row = {}) => mail(at, type, homeOf('Docs Bot'), `dispatch:ctx_${id}`, more)

export const link = (id: string, more: Row = {}): Row => ({ kind: 'dispatch', ref: `ctx_${id}`, latest: null, state: 'working', host: null, startedAt: null, ...more })
export const item = (number: number, links: Row[], more: Row = {}): Row => ({ number, title: `Item ${number}`, status: 'in_progress', owner: { name: 'Docs Bot' }, bot: 'Docs Bot', createdAt: min(-900), updatedAt: min(-900), lastActivityAt: min(-900), links, ...more })

export const orca = (mac: string, bots: string[], more: Partial<HostData> = {}): HostData => ({
  mac, local: mac === LAPTOP, ids: mac === LAPTOP ? [] : [`env-${mac}`], fetchedAt: START,
  messages: [], runs: [], workers: [], worktrees: bots.map((b) => home(b)), items: [], errors: [],
  bots: bots.map((name) => ({ id: `id-${name}`, name })),
  ...more
})
/** What a bot's list of work says of these. */
export const listOf = (bot: string, ...rows: Row[]): WorkLists => new Map([[bot, { rows: rows.map((r) => ({ title: 'Work', state: 'working', server: null, startedAt: null, ...r })) as never, error: null }]])

/** The same Orcas as all of them were read at `at`, and the model of them. */
export function reading(hosts: HostData[], at: number, work?: WorkLists): { hosts: HostData[]; model: Model } {
  const all = hosts.map((h) => ({ ...h, readAt: h.readAt ?? { mail: at, items: at, workers: at, sessions: at, chats: at } }))
  return { hosts: all, model: buildModel(all, at, [], work) }
}
