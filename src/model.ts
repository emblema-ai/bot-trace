// The trace model: turns what `orca orchestration inbox/run-list/worker-list`, `orca worktree ps`
// and `orca bot list` print into traces. Pure functions with no Orca imports, so the worker and
// the tests share them.
import { deviceColors } from './device-colors'
import { byName, lastName, pathKey } from './parts'
import type { Told } from './told'

export const MSG_TYPES = [
  'handoff',
  'question',
  'worker_done',
  'escalation',
  'merge_ready',
  'status'
] as const
export type MsgType = (typeof MSG_TYPES)[number]

export type TraceState = 'stuck' | 'waiting' | 'moving' | 'done' | 'quiet'
export type StuckKind = 'permission' | 'usage-limit' | 'stopped' | 'error' | 'mail' | 'blocked'
export type LaneKind = 'bot' | 'chat' | 'worker' | 'run' | 'system'

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
type Obj = Record<string, unknown>

/** The name the panel gives this Orca until a paired server's mail shows what it calls it. */
export const THIS_ORCA = 'This Orca'

/**
 * What one Orca's CLI printed, already parsed: this Orca (`local`) or a paired server. `mac` is the
 * name the panel shows for it. Every list may be empty when a command failed.
 */
export type HostData = {
  mac: string
  local: boolean
  /** The ids Orca's workspace list may name a paired server by (`runtime:<id>`). */
  ids?: string[]
  /** The id of this installation of Orca, which every Orca paired with it sees too. An older one does not say it. */
  installation?: string | null
  /** When the last pass read it, or tried to. */
  fetchedAt: number
  /** When what it holds was read. Left out: all of it at `fetchedAt`. */
  readAt?: ReadTimes
  /** The last try to read its workers or their chats failed: which of them are live is not known now. */
  unreached?: boolean
  /** How busy its computer was in the last hours. Why the last try to measure it failed is no error of the
   * read: an older Orca cannot do it. `mostWorkers`: the most it may have, if the settings say so. */
  usage?: Usage | null
  usageError?: string | null
  /** The last line in which its own Bot Trace says how busy it really is (told.ts), null if there is none, and why the
   * last try to read it failed. */
  told?: Told | null
  toldError?: string | null
  mostWorkers?: number | null
  disk?: Disk | null
  /** When the computer was started, where that is known: only of the one that Bot Trace runs on. */
  restartedAt?: number | null
  /** When a worker was first in the list of those with an open session, by dispatch: only of those that
   * were not in the read shortly before. */
  firstSeen?: ReadonlyMap<string, number>
  /** Of each worker with an open session, by dispatch, and of the ones before it in that session. */
  starts?: ReadonlyMap<string, Start>
  startsError?: string | null
  /** By how much its clock is behind this one, in ms, as far as it was measured. */
  clockBehind?: number
  messages: Obj[]
  runs: Obj[]
  /** `run`: the run it belongs to. `session`: the chat it is. `activity`: what it does now. A row with
   * `server` is a worker on a paired server, which `host` names: it knows nothing of the session. */
  workers: Obj[]
  worktrees: Obj[]
  bots: Obj[]
  /** The open items of each bot, from `orca bot item list`, with the workers linked to each. */
  items: Obj[]
  errors: string[]
}

/** How busy a computer was at one time: its load, which is the mean of a minute (null where it cannot be
 * measured), the part of its memory that was available, and its workers with an open session (null: not known).
 * `atWork`: how many of these were at work. Missing: not known of one of them, or a reading from before 0.22.0.
 * `busy`: the part of the time since the reading before in which its processors worked, only where that is known, so
 * on the computer that Bot Trace runs on. Others tell their own (told.ts). Up to 0.17.1 no reading had it.
 * `settling`: the computer had just been started, so this says nothing of its workers (learn.ts). */
export type Reading = { at: number; load: number | null; free: number; workers: number | null; atWork?: number; busy?: number; settling?: true }
/** What the readings of one hour with the same number of workers come to: how many they are, their mean load, the
 * mean memory in use, in GB, and how busy the processors were (null: not known). It is kept longer than they are.
 * `atWork`: how many of the workers were at work, the mean of the readings; missing as there. Up to 0.19.0 no hour had
 * `busy`. */
export type Hour = { at: number; workers: number; atWork?: number; readings: number; load: number | null; used: number; busy?: number | null }
/** A computer with its processor cores and its memory in bytes, and what was measured on it, the oldest
 * first. The newest reading stays however old it is. */
export type Usage = { cores: number; total: number; readings: Reading[]; hours: Hour[] }
export type Disk = { free: number; total: number }
/** When a worker got its work, and the one it is a follow-up of: of these two, nothing ever changes. */
export type Start = { at: number | null; after: string | null }

/**
 * When each part of what is known of an Orca was last read without an error; null: never. A pass
 * reads only some parts, and a part that could not be read keeps its last answer, so they differ.
 * `workers` stands for the workers, runs, workspaces and bots: the oldest of them. `chats`: for what
 * the chats in the workspaces do. `sessions`: for which workers have an open session, read more often
 * than the rest of what is known of them.
 */
export type ReadTimes = { mail: number | null; items: number | null; workers: number | null; sessions: number | null; chats: number | null }

/** What a chat did longer ago than this says nothing about now: many work for a few minutes only. */
export const CHATS_FOR = 5 * 60_000

/** Live workspace status from the host API's `workspace.list` (`includeStatus`). */
export type LiveWorkspace = { name: string; path: string; hostId: string | null; state: string; since?: number | null }

export type Msg = {
  key: string
  id: string
  mac: string
  type: string
  from: string
  to: string
  subject: string
  at: number
  seq: number
  run: string | null
  thread: string | null
  dispatch: string | null
  approvalState: string | null
  approvalWorker: string | null
  stopReason: string | null
  failureKind: string | null
  escalationKind: string | null
  outcome: string | null
  botFrom: string | null
  /** Orca's own note that a bot read mail and ended its turn without a reply: not a reply. */
  notice: boolean
  itemOwner: string | null
  high: boolean
  /** Escalations only: what the worker was doing, and the error, prompt or mail problem. */
  task: string | null
  detail: string | null
  /** Usage limits: when Orca expects the limit to lift. */
  resetsAt: number | null
}

export type Lane = {
  id: string
  label: string
  kind: LaneKind
  mac: string
  bot: string | null
  workspace: string | null
  /** Session ids or worker handles behind this lane, for live agent state. */
  sessions: string[]
}

export type StuckItem = {
  kind: StuckKind
  /** Short name of the kind: "Permission prompt", "Usage limit", ... */
  label: string
  /** The whole reason in plain words, with the error, the tool a prompt is for or the mail problem when known. */
  reason: string
  /** The task the worker was on, as Orca named it. */
  task: string | null
  traceId: string | null
  lane: string
  /** The worker ("Worker abc123 · icon-refresh") or workspace that is stuck. */
  laneLabel: string
  bot: string | null
  workspace: string | null
  mac: string
  since: number
  /** Usage limits: when the limit lifts. */
  until: number | null
  subject: string
  live: boolean
}

/** An item a bot put in Needs you: a question or decision only you can give. */
export type NeedsYouItem = {
  key: string
  mac: string
  bot: string
  number: number
  title: string
  /** The question's gist, when the item asks one. */
  ask: string | null
  /** The whole question, as the bot wrote it for you. */
  question: string | null
  /** The bot chat the item lives in (`chat.id` in \`orca bot item list\`), if Orca names one. */
  chat: { id: string; title: string | null } | null
  /** The bot lives on the Orca that runs Bot Trace. */
  here: boolean
  /** The bot's id on its Orca (`orca bot list`), for Orca's `orca://bot/<id>?botItem=<n>` link. */
  botId: string | null
  /** When the item last changed: it has waited on you since then. */
  since: number
  snoozedUntil: number | null
  /** Traces whose mail names the item. */
  traceIds: string[]
}

/** An open item, as the row of a worker that works for it names it. */
export type WorkItem = {
  /** `<mac>:<number>` */
  key: string
  /** The Orca its bot lives on. */
  mac: string
  bot: string
  /** For Orca's link to it, as in NeedsYouItem. */
  botId: string | null
  number: number
  title: string
  /** `in_progress`, `needs_you`, `waiting` or `planned`. */
  status: string
  changedAt: number
}

export type TraceSummary = {
  id: string
  label: string
  state: TraceState
  /** All that is left of it are handoffs that got a reply: accepted or done, Orca does not say which. */
  answered: boolean
  holder: string | null
  holderLabel: string
  heldSince: number
  lastAt: number
  firstAt: number
  macs: string[]
  bots: string[]
  refs: string[]
  count: number
  stuck: StuckKind[]
  /** Keys of the Needs you items this trace carries (`<mac>:<number>`). */
  items: string[]
}

export type TraceEvent = {
  key: string
  at: number
  type: string
  from: string
  to: string
  subject: string
  mac: string
  ball: boolean
  note: string | null
}

export type TraceDetail = TraceSummary & {
  lanes: Lane[]
  events: TraceEvent[]
  runs: { mac: string; id: string; objective: string }[]
}

/** What a worker does now. `command`: it waits for a command it started. `answer`: for someone's
 * answer. Null: not known. */
export type Doing = 'working' | 'command' | 'answer' | 'resting' | null
/** One that waits for its own command is at work, as that command runs. */
export const isAtWork = (doing: Doing): boolean => doing === 'working' || doing === 'command'

/** A worker whose session is still open, whether it works or not. */
export type LiveWorker = {
  /** The bot that started it. */
  bot: string
  /** The Orca it runs on, which can be another one than its bot's. */
  mac: string
  label: string
  state: string
  dispatch: string
  /** The chat it is, by the id the workspaces list it with. Null: not known. */
  session: string | null
  doing: Doing
  /** Since when it does that. Null: not known. */
  since: number | null
  /** The open items it is linked to: those in progress first, then the newest change. Which of them it
   * works on this minute, Orca does not say. Null: none is known, but the items were not all read. */
  items: WorkItem[] | null
  /** The dispatches that ran in its session or workspace before it, newest first. */
  earlier: string[]
  /** It goes on in the session of a worker before it. */
  followUp: boolean
  /** Since when its session is open, over all its follow-ups: the oldest start that any source tells, else
   * the read that had it first. Null: not known, and not lately. */
  began: number | null
  /** Since when its session is open this time. It is later than `began` where the session had ended and was
   * opened again for a follow-up: the worker is not new, but takes room again only since then. */
  opened: number | null
}

/** An open worker with what tells what it does and whom it waits for (waits.ts), also one whose bot is not known.
 * `on`: the Orca that lists it, whose clock its times are by. `chat`: its chat as that Orca's workspaces have it. `ownCommand`: the list of workers
 * says that it waits for a command of its own. */
export type OpenWorker = Pick<LiveWorker, 'mac' | 'label' | 'dispatch' | 'session' | 'doing' | 'since' | 'began'> & { bot: string | null; on: string; terminal: string | null; items: WorkItem[]; chat: Obj | null; ownCommand: boolean }

/** A chat in a bot's own folder that works right now, and is no live worker: its Home chat, or another one. */
export type OwnChat = {
  bot: string
  mac: string
  /** "Home", or what the chat is about. Null: Orca does not say. */
  title: string | null
  /** When it began to work. */
  since: number | null
}

/**
 * What a chat does now, as the Orca it is on (`mac`) says: a row for each chat, and for each open worker
 * without one. The working time is added up from these (worktime.ts). `key`: the chat, which stays the
 * same over all follow-ups in it, or the worker where no chat is known. `kind`: a worker, or one of its
 * bot's own; null: neither, as far as is known. `works`: it works, or waits for a command of its own.
 * `since`: since when it does, or does not.
 */
export type ChatState = { key: string; mac: string; bot: string | null; kind: 'worker' | 'chat' | null; works: boolean; since: number | null }

/** What `orca bot work list` printed for each bot with a live worker; `error`: why its last read
 * failed, and the rows are the ones from before. It is Orca's own word on which bot a worker is of. */
export type WorkLists = Map<string, { rows: Obj[]; error: string | null }>

export type Model = {
  generatedAt: number
  traces: TraceSummary[]
  details: Map<string, TraceDetail>
  stuck: StuckItem[]
  items: NeedsYouItem[]
  /** Bots on each Orca, from `orca bot list`. */
  /** `paused`: its owner paused it in Orca, so no message wakes it. */
  botHomes: { name: string; mac: string; id: string | null; paused?: true }[]
  liveWorkers: LiveWorker[]
  /** The workers that are live too, of a bot that is not known: they are in no bot's number. `maybe`: the
   * bots whose items name it. */
  liveUnknown: { mac: string; doing: Doing; dispatch: string; maybe: string[]; began: number | null; opened: number | null }[]
  /** Workers that ran when last heard of, on an Orca that cannot be read now (`mac`): not counted. */
  notReached: { mac: string; bot: string | null; dispatch: string }[]
  /** Items in progress without an open worker, the newest change first. */
  noWorker: WorkItem[]
  /** Items in progress whose worker cannot be seen. `on`: the Orca it runs on, which is not read now;
   * null: it began after the workers were read. */
  workerUnseen: (WorkItem & { on: string | null })[]
  /** Every open item, whatever its status. */
  openItems: WorkItem[]
  /** The bots' own chats at work: with the live workers they are what is live. The longest first. */
  ownChats: OwnChat[]
  /** By bot, how many chats work in a workspace of it that are neither its own nor a live worker. */
  otherChats: { bot: string; chats: number }[]
  /** Bots with any chat at work right now: their own, a worker's, or another one in a workspace of theirs. */
  workingBots: string[]
  chatStates: ChatState[]
  /** Handoffs and questions from one bot to another, newest last (7 days). */
  links: BotLink[]
  /** For the timeline, so for the worker only: every open worker, and one copy of each message. */
  openWorkers: OpenWorker[]
  msgs: readonly Msg[]
  macs: string[]
  bots: string[]
  /** `local`: the Orca that runs Bot Trace. `reached`: its workers could be read. `color`: the same on every device
   * (device-colors.ts). */
  hosts: { mac: string; color: number; local: boolean; ok: boolean; reached: boolean; messages: number; errors: string[]; fetchedAt: number; readAt: ReadTimes; usage: Usage | null; usageError: string | null; told: Told | null; toldError: string | null; mostWorkers: number | null; disk: Disk | null; restartedAt: number | null; starts: [string, Start][] }[]
}

/** One handoff or question between two bots, for the graph. */
export type BotLink = {
  key: string
  at: number
  type: string
  from: string
  to: string
  mac: string
  subject: string
  traceId: string
  /** A question nobody replied to yet. False too while an Orca the reply may be on is not read. */
  open: boolean
}

export const HOUR = 3_600_000
export type Window = '24h' | '7d'
export const WINDOWS: Record<Window, number> = { '24h': 24 * HOUR, '7d': 7 * 24 * HOUR }
export const DONE_AFTER = 1 * HOUR
export const QUIET_AFTER = 6 * HOUR
const SUBJECT_MAX = 160
/** How many of a subject's references join traces: more merges more, and chains grow. */
const MAX_JOIN_REFS = 2

// ---------------------------------------------------------------------------------------------
// Normalizing

/** The CLI prints Python-style `None` for some empty fields: treat it and '' as absent. */
export function str(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const text = String(value)
  return text === '' || text === 'None' || text === 'null' ? null : text
}

function obj(value: unknown): Obj {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Obj
  if (typeof value === 'string' && value.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(value)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Obj
    } catch {
      return {}
    }
  }
  return {}
}

export function clip(text: string, max = SUBJECT_MAX): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

/** Like `clip`, but keeps line breaks: a question's paragraphs and lists stay readable. */
export function clipLines(text: string, max: number): string {
  const tidy = text
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return tidy.length > max ? `${tidy.slice(0, max - 1)}…` : tidy
}

export function parseTime(value: unknown): number {
  const text = str(value)
  if (!text) return 0
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(text) ? text : `${text.replace(' ', 'T')}Z`
  const at = Date.parse(iso)
  return Number.isFinite(at) ? at : 0
}

function stripOn(name: string | null): string | null {
  return name ? name.replace(/ on .+$/, '') : null
}

/** Sorts an escalation into what stops the worker. */
export function escalationKind(m: {
  subject: string
  stopReason: string | null
  failureKind: string | null
  approvalState: string | null
}): StuckKind {
  const s = m.subject.toLowerCase()
  if (m.approvalState === 'open' || /waiting for permission/.test(s) || m.stopReason === 'needs-input')
    return 'permission'
  if (m.failureKind === 'usageLimitReached' || /usage limit/.test(s)) return 'usage-limit'
  if (/mail did not reach|queued mail/.test(s)) return 'mail'
  if (/on an error/.test(s) || (m.failureKind && m.failureKind !== 'usageLimitReached')) return 'error'
  if (/stopped/.test(s)) return 'stopped'
  return 'blocked'
}

export function normalizeMessage(raw: Obj, mac: string): Msg | null {
  const id = str(raw.id)
  const type = str(raw.type)
  if (!id || !type) return null
  const p = obj(raw.payload)
  const approval = obj(p.approval)
  const approvalWorker = obj(approval.worker)
  const botRequest = obj(p.botRequest)
  const botAnswer = obj(p.botAnswer)
  const itemOwner = obj(p.itemOwner)
  const from = str(raw.from_handle) ?? str(raw.from) ?? '?'
  const to = str(raw.to_handle) ?? str(raw.to) ?? '?'
  let dispatch = str(p.dispatchId) ?? str(approvalWorker.dispatchId)
  if (!dispatch) {
    for (const h of [to, from]) {
      const m = /^dispatch:(ctx_[\w-]+)/.exec(h)
      if (m) {
        dispatch = m[1]
        break
      }
    }
  }
  const msg: Msg = {
    key: `${mac}:${id}`,
    id,
    mac,
    type,
    from,
    to,
    subject: clip(str(raw.subject) ?? ''),
    at: parseTime(raw.created_at),
    seq: Number(str(raw.sequence) ?? 0) || 0,
    run: str(raw.run_id),
    thread: str(raw.thread_id),
    dispatch,
    approvalState: str(approval.state),
    approvalWorker: str(approvalWorker.handle),
    stopReason: str(p.stopReason),
    failureKind: str(p.failureKind),
    escalationKind: null,
    outcome: str(p.outcome),
    botFrom: stripOn(str(botRequest.from) ?? str(botAnswer.from)),
    notice: str(p.botRequestNotice) !== null,
    itemOwner: str(itemOwner.name),
    high: str(raw.priority) === 'high',
    task: null,
    detail: null,
    resetsAt: null
  }
  if (type === 'escalation') {
    const kind = escalationKind(msg)
    msg.escalationKind = kind
    const body = str(raw.body) ?? ''
    msg.task = taskOf(body)
    msg.detail = escalationDetail(kind, str(raw.subject) ?? '', body, p)
    msg.resetsAt = parseTime(p.resetsAt ?? p.continuesAt) || null
  }
  return msg
}

/** The task a worker escalation names: `... task "Verify PR 120" (task_<id>)`. */
function taskOf(body: string): string | null {
  const m = /\btask "(.+?)" \(task_\w+\)/.exec(body)
  return m ? clip(m[1], 200) : null
}

/** What a permission prompt asks about: "Allow Bash?", with the name of the tool alone. The command behind it is in the same mail,
 * and can hold a password or a key: nothing of it is kept, shown or written. */
const promptOf = (text: string): string | null => /:\s*(Allow [A-Za-z][\w-]{0,59}\?)(?=[\s.]|$)/.exec(text)?.[1] ?? null

/**
 * The specific problem behind an escalation, in Orca's own words: the tool a prompt is for,
 * the error it stopped on, why mail did not arrive. Bodies are read here and never leave the
 * worker: only this short extract goes to the panel.
 */
function escalationDetail(kind: StuckKind, subject: string, body: string, p: Obj): string | null {
  const error = str(p.error)
  const detail = str(p.detail)
  switch (kind) {
    case 'permission':
      return promptOf(body)
    case 'usage-limit':
      return error && detail ? clip(`${error} ${detail}`, 240) : (error ?? detail)
    case 'error':
      return error ? clip(error, 240) : null
    case 'mail': {
      const unread = Number(str(p.unreadCount) ?? 0)
      const reason = str(p.reason)
      const latest = /\(latest: "([^"]{1,120})/.exec(body)?.[1] ?? null
      const parts = [
        unread > 0 ? `${unread} message${unread === 1 ? '' : 's'} unread` : null,
        latest ? `latest "${latest}"` : null,
        reason
      ].filter((x): x is string => !!x)
      return parts.length > 0 ? clip(parts.join('; '), 240) : null
    }
    case 'stopped':
      return str(p.stopReason) === 'finished' ? 'It ended its turn without sending worker_done.' : null
    case 'blocked':
      return clip(subject, 400)
  }
}

/** Item, PR and request numbers a subject names. */
export function refsOf(text: string): string[] {
  const refs: string[] = []
  const add = (ref: string) => {
    if (!refs.includes(ref)) refs.push(ref)
  }
  for (const m of text.matchAll(/\bitems?\s+#?(\d{1,5})\b/gi)) add(`item ${m[1]}`)
  for (const m of text.matchAll(/\b(?:PRs?|pull requests?|MR)\s*#?(\d{2,6})\b/gi)) add(`PR ${m[1]}`)
  for (const m of text.matchAll(/(?:^|[\s(])#(\d{3,6})\b/g)) add(`PR ${m[1]}`)
  for (const m of text.matchAll(/\bRequest\s+(\d{1,5})\b/g)) add(`request ${m[1]}`)
  for (const m of text.matchAll(/\bv(\d+\.\d+\.\d+)\b/g)) add(`release v${m[1]}`)
  return refs
}

const GENERIC_SUBJECT =
  /^(question|worker (is waiting for permission|stopped( on an error)? without reporting|hit its usage limit|is still on its usage limit|approval answered)|mail did not reach the stopped worker|queued mail has not reached the worker)$/i
const GENERIC_OBJECTIVE = /^(coordinated from |mail from terminals in no run)/i

// ---------------------------------------------------------------------------------------------
// Who is who

type HandleRef = { kind: 'session' | 'worker' | 'dispatch' | 'run' | 'items' | 'peer' | 'other'; id: string; mac: string }

export function parseHandle(handle: string, inboxMac: string): HandleRef {
  const on = / on (.+)$/.exec(handle)
  const base = on ? handle.slice(0, on.index) : handle
  const mac = on ? on[1] : inboxMac
  if (base.startsWith('orca_session_id:')) return { kind: 'session', id: base.slice(16), mac }
  if (base.startsWith('structworker_')) return { kind: 'worker', id: base, mac }
  if (base.startsWith('dispatch:')) return { kind: 'dispatch', id: base.slice(9), mac }
  if (base.startsWith('run:')) return { kind: 'run', id: base.slice(4), mac }
  if (base === 'orca:items') return { kind: 'items', id: 'items', mac }
  if (base.startsWith('peer:')) return { kind: 'peer', id: base.slice(5), mac }
  return { kind: 'other', id: base, mac }
}

type Workspace = { name: string; bot: string | null; botHome: boolean }
type Session = { bot: string | null; workspace: string; state: string | null }
type Worker = { dispatchId: string; workspace: Workspace | null; state: string | null; terminal: string | null }

/** The Orca a row of a workspace or worker list is on, when it is the one that printed the list. */
const isHere = (hostId: string | null) => hostId === null || hostId === 'local' || hostId.startsWith('ssh:')

class Directory {
  readonly sessions = new Map<string, Session>()
  readonly workspaces = new Map<string, Workspace>()
  readonly workersByDispatch = new Map<string, Worker>()
  readonly dispatchByTerminal = new Map<string, string>()
  /** Every dispatch a terminal handle is known to have served: one terminal can serve several. */
  private readonly terminalDispatches = new Map<string, Set<string>>()
  readonly objectives = new Map<string, string>()
  readonly learned = new Map<string, string>()
  readonly coordinators = new Map<string, string>()
  readonly workerBots = new Map<string, string>()

  constructor(readonly hosts: HostData[]) {
    for (const host of hosts) {
      for (const w of host.worktrees) {
        const path = str(w.path)
        if (!path) continue
        const ws: Workspace = {
          name: str(w.displayName) ?? lastName(path),
          bot: str(w.bot),
          botHome: w.botHome === true
        }
        this.workspaces.set(`${host.mac}:${pathKey(path)}`, ws)
        const agents = Array.isArray(w.agents) ? (w.agents as Obj[]) : []
        for (const a of agents) {
          const sid = str(a.orcaSessionId)
          if (sid) this.sessions.set(`${host.mac}:${sid}`, { bot: ws.bot, workspace: ws.name, state: str(a.state) })
        }
      }
      for (const r of host.runs) {
        const id = str(r.id)
        if (id) this.objectives.set(`${host.mac}:${id}`, str(r.objective) ?? id)
      }
      for (const w of host.workers) {
        const dispatchId = str(w.dispatchId)
        if (!dispatchId) continue
        const wsPath = str(w.workspace)?.split('::').pop() ?? null
        const wsMac = isHere(str(w.host)) ? host.mac : String(w.host)
        const ws = wsPath
          ? (this.workspaces.get(`${wsMac}:${pathKey(wsPath)}`) ?? { name: lastName(wsPath), bot: null, botHome: false })
          : null
        const terminal = str(w.terminal)
        if (!this.workersByDispatch.has(dispatchId) || ws)
          this.workersByDispatch.set(dispatchId, { dispatchId, workspace: ws, state: str(w.state), terminal })
        if (terminal) {
          this.dispatchByTerminal.set(terminal, dispatchId)
          this.served(terminal, dispatchId)
        }
      }
    }
  }

  /** Learns names and worker dispatch ids that only the mail itself carries. */
  learn(msgs: Msg[]): void {
    for (const m of msgs) {
      const from = parseHandle(m.from, m.mac)
      if (from.kind === 'session' && m.botFrom && (m.type === 'handoff' || m.type === 'question'))
        this.learned.set(`${from.mac}:${from.id}`, m.botFrom)
      if (from.kind === 'worker' && m.dispatch) {
        if (!this.dispatchByTerminal.has(from.id)) this.dispatchByTerminal.set(from.id, m.dispatch)
        this.served(from.id, m.dispatch)
      }
      if (m.approvalWorker && m.dispatch) {
        if (!this.dispatchByTerminal.has(m.approvalWorker)) this.dispatchByTerminal.set(m.approvalWorker, m.dispatch)
        this.served(m.approvalWorker, m.dispatch)
      }
    }
  }

  private served(terminal: string, dispatchId: string): void {
    const set = this.terminalDispatches.get(terminal) ?? new Set<string>()
    set.add(dispatchId)
    this.terminalDispatches.set(terminal, set)
  }

  /** The dispatch behind a worker's terminal handle, when that terminal served only one. */
  dispatchOfHandle(handle: string, mac: string): string | null {
    const h = parseHandle(handle, mac)
    if (h.kind !== 'worker') return null
    const set = this.terminalDispatches.get(h.id)
    return set && set.size === 1 ? [...set][0] : null
  }

  sessionBot(mac: string, id: string): string | null {
    return this.sessions.get(`${mac}:${id}`)?.bot ?? this.learned.get(`${mac}:${id}`) ?? null
  }

  objective(mac: string, run: string | null): string | null {
    return run ? (this.objectives.get(`${mac}:${run}`) ?? null) : null
  }

  isProxyRun(mac: string, run: string | null): boolean {
    const objective = this.objective(mac, run)
    return !!objective && GENERIC_OBJECTIVE.test(objective)
  }

  /** The lane of a handle, a run mailbox resolved to the bot that coordinates it when known. */
  lane(handle: string, inboxMac: string, resolveRun = true): Lane {
    const h = parseHandle(handle, inboxMac)
    const base: Pick<Lane, 'mac' | 'sessions'> = { mac: h.mac, sessions: [] }
    switch (h.kind) {
      case 'session': {
        const s = this.sessions.get(`${h.mac}:${h.id}`)
        const bot = this.sessionBot(h.mac, h.id)
        if (bot)
          return { ...base, id: `bot:${h.mac}:${bot}`, label: bot, kind: 'bot', bot, workspace: s?.workspace ?? null, sessions: [`${h.mac}:${h.id}`] }
        return {
          ...base,
          id: `chat:${h.mac}:${h.id}`,
          label: s?.workspace ? `Chat in ${s.workspace}` : `Chat ${h.id.replace(/^claude_/, '').slice(0, 8)}`,
          kind: 'chat',
          bot: null,
          workspace: s?.workspace ?? null,
          sessions: [`${h.mac}:${h.id}`]
        }
      }
      case 'worker':
      case 'dispatch': {
        const dispatchId = h.kind === 'dispatch' ? h.id : (this.dispatchByTerminal.get(h.id) ?? null)
        const worker = dispatchId ? this.workersByDispatch.get(dispatchId) : undefined
        const short = (dispatchId ?? h.id.replace('structworker_', '')).replace(/^ctx_/, '').slice(0, 6)
        const ws = worker?.workspace ?? null
        return {
          ...base,
          id: `worker:${dispatchId ?? h.id}`,
          label: ws ? `Worker ${short} · ${ws.name}` : `Worker ${short}`,
          kind: 'worker',
          bot: ws?.bot ?? (dispatchId ? (this.workerBots.get(dispatchId) ?? null) : null),
          workspace: ws?.name ?? null
        }
      }
      case 'run': {
        if (resolveRun) {
          const coordinator = this.coordinators.get(`${h.mac}:${h.id}`)
          if (coordinator) return this.lane(coordinator, h.mac, false)
        }
        const objective = this.objective(h.mac, h.id)
        return {
          ...base,
          id: `run:${h.mac}:${h.id}`,
          label: objective ? `Run: ${clip(objective, 40)}` : `Run ${h.id.replace(/^run_/, '').slice(0, 6)}`,
          kind: 'run',
          bot: null,
          workspace: null
        }
      }
      case 'items':
        return { ...base, id: 'system:items', label: 'Orca items', kind: 'system', bot: null, workspace: null }
      case 'peer':
        return { ...base, id: `chat:${h.mac}:peer:${h.id}`, label: `Peer chat ${h.id.replace(/^peerconv_/, '').slice(0, 6)}`, kind: 'chat', bot: null, workspace: null }
      default:
        return { ...base, id: `other:${h.id}`, label: clip(h.id, 30), kind: 'system', bot: null, workspace: null }
    }
  }

  /**
   * A run mailbox (`run:<id>`) is read by the bot that coordinates it. The CLI does not name it, so
   * take the bot chat that sends the most briefs to the run's workers (`dispatch:`/worker handles).
   */
  inferCoordinators(msgs: Msg[]): void {
    const votes = new Map<string, Map<string, number>>()
    const vote = (mac: string, run: string, from: HandleRef, weight: number) => {
      const key = `${mac}:${run}`
      const tally = votes.get(key) ?? new Map<string, number>()
      votes.set(key, tally)
      const handle = from.mac === mac ? `orca_session_id:${from.id}` : `orca_session_id:${from.id} on ${from.mac}`
      tally.set(handle, (tally.get(handle) ?? 0) + weight)
    }
    const byId = new Map(msgs.map((m) => [`${m.mac}:${m.id}`, m]))
    for (const m of msgs) {
      const from = parseHandle(m.from, m.mac)
      if (from.kind !== 'session') continue
      const to = parseHandle(m.to, m.mac)
      // Briefs and answers to a run's workers come from the chat that coordinates it.
      if (m.run && (to.kind === 'dispatch' || to.kind === 'worker')) vote(m.mac, m.run, from, m.type === 'handoff' ? 2 : 1)
      // So do replies to mail that was sent to the run's mailbox.
      const root = m.thread ? byId.get(`${m.mac}:${m.thread}`) : undefined
      const rootTo = root ? parseHandle(root.to, root.mac) : null
      if (rootTo?.kind === 'run' && rootTo.mac === m.mac) vote(m.mac, rootTo.id, from, 3)
    }
    for (const [key, tally] of votes) {
      const best = [...tally.entries()].sort((a, b) => b[1] - a[1])[0]
      if (best) this.coordinators.set(key, best[0])
    }
  }

  /** A worker works for the bot that briefs it or coordinates the run it reports to. */
  assignWorkerBots(msgs: Msg[]): void {
    for (const m of msgs) {
      if (!m.dispatch || this.workerBots.has(m.dispatch)) continue
      const to = parseHandle(m.to, m.mac)
      const from = parseHandle(m.from, m.mac)
      const other = to.kind === 'dispatch' || to.kind === 'worker' ? m.from : from.kind === 'dispatch' || from.kind === 'worker' ? m.to : null
      if (!other) continue
      const bot = this.lane(other, m.mac).bot
      if (bot) this.workerBots.set(m.dispatch, bot)
    }
  }

  workspaceOfDispatch(dispatch: string | null): Workspace | null {
    return dispatch ? (this.workersByDispatch.get(dispatch)?.workspace ?? null) : null
  }

  workerState(dispatch: string | null): string | null {
    return dispatch ? (this.workersByDispatch.get(dispatch)?.state ?? null) : null
  }
}

// ---------------------------------------------------------------------------------------------
// Grouping

class UnionFind {
  private readonly parent: number[] = []
  add(): number {
    this.parent.push(this.parent.length)
    return this.parent.length - 1
  }
  find(i: number): number {
    let root = i
    while (this.parent[root] !== root) root = this.parent[root]
    while (this.parent[i] !== root) {
      const next = this.parent[i]
      this.parent[i] = root
      i = next
    }
    return root
  }
  union(a: number, b: number): void {
    const ra = this.find(a)
    const rb = this.find(b)
    if (ra !== rb) this.parent[Math.max(ra, rb)] = Math.min(ra, rb)
  }
}

/** One copy of each message: the same id shows in two Orcas' inboxes when a bot on one Orca
 * coordinates workers on the other. Keep the copy filed in a real Run, not the proxy one. */
export function dedupe(msgs: Msg[], dir: { isProxyRun(mac: string, run: string | null): boolean }): Msg[] {
  const byId = new Map<string, Msg>()
  for (const m of msgs) {
    const prev = byId.get(m.id)
    if (!prev) byId.set(m.id, m)
    else if (dir.isProxyRun(prev.mac, prev.run) && !dir.isProxyRun(m.mac, m.run)) byId.set(m.id, m)
  }
  return [...byId.values()]
}

function chronological(a: Msg, b: Msg): number {
  return a.at - b.at || a.seq - b.seq || byName(a.key, b.key)
}

/** Groups messages into traces: one worker's mail (its dispatch), reply threads, and mail that
 * names the same item, PR or request number. What is left of a run is that run's other mail. */
export function group(msgs: Msg[]): Msg[][] {
  const uf = new UnionFind()
  const keyIndex = new Map<string, number>()
  const indexOfId = new Map<string, number>()
  const join = (i: number, key: string) => {
    const at = keyIndex.get(key)
    if (at === undefined) keyIndex.set(key, i)
    else uf.union(i, at)
  }
  for (const m of msgs) indexOfId.set(m.id, uf.add())
  for (const m of msgs) {
    const i = indexOfId.get(m.id)!
    let keyed = false
    if (m.dispatch) {
      join(i, `d:${m.dispatch}`)
      keyed = true
    }
    if (m.thread) {
      const root = indexOfId.get(m.thread)
      if (root !== undefined) uf.union(i, root)
      else join(i, `t:${m.thread}`)
      keyed = true
    }
    const refs = refsOf(m.subject)
    if (refs.length > 0 && m.type !== 'status') {
      for (const ref of refs.slice(0, MAX_JOIN_REFS)) join(i, `r:${ref}`)
      keyed = true
    } else if (refs.length > 0 && parseHandle(m.from, m.mac).kind === 'items') {
      join(i, `r:${refs[0]}`)
      keyed = true
    }
    // A handoff or question that names nothing starts its own trace; replies thread onto it.
    // Only stray status notes share their run's "other mail" trace.
    if (!keyed && m.type === 'status') join(i, `misc:${m.mac}:${m.run ?? 'none'}`)
  }
  const groups = new Map<number, Msg[]>()
  for (const m of msgs) {
    const root = uf.find(indexOfId.get(m.id)!)
    const list = groups.get(root) ?? []
    list.push(m)
    groups.set(root, list)
  }
  return [...groups.values()].map((list) => list.sort(chronological))
}

// ---------------------------------------------------------------------------------------------
// Holder and state

function isBallMove(m: Msg): boolean {
  if (parseHandle(m.from, m.mac).kind === 'items') return false
  if (m.type === 'status') return m.approvalState === 'answered' || (!!m.thread && /^re:/i.test(m.subject))
  return true
}

type Open = { kind: StuckKind; msg: Msg; lane: Lane; to: Lane }

type Analysis = {
  state: TraceState
  answered: boolean
  holder: Lane | null
  heldSince: number
  open: Open[]
}

export const ENDED = /^(succeeded|failed|stopped|cancelled|canceled|abandoned)$/

/**
 * A worker's escalation is settled by any later mail that shows it moved on: a message from or to
 * that worker, an answered approval, or the coordinator (who got the escalation) writing in the
 * trace or replying to it. A new escalation from the same worker replaces the old one.
 */
function settles(m: Msg, from: Lane, to: Lane, open: Open): boolean {
  if (m === open.msg) return false
  if (m.type === 'escalation' && m.approvalState !== 'answered') return false
  if (from.kind === 'system') return false
  const worker = open.lane.id
  if (from.id === worker || to.id === worker) return true
  if (m.dispatch && m.dispatch === open.msg.dispatch) return true
  if (m.thread === open.msg.id) return true
  return open.to.kind !== 'run' && from.id === open.to.id
}

/** Mail of these types asks for nothing: a note, a worker's report, or a stop that counts as stuck. */
const ASKS_NOTHING = new Set(['status', 'worker_done', 'escalation'])

/**
 * What a piece of work still waits for, as far as Orca says. `finished`: nothing. Every question has
 * a reply, and every worker reported success. `answered`: only handoffs to a bot that got a reply,
 * which may say "I take it" as well as "done": Orca does not tell the two apart. Whatever else is not
 * known to be over counts as `open`.
 */
type Rest = 'finished' | 'answered' | 'open'

function restOf(trace: Msg[], dir: Directory): Rest {
  const held = new Map(trace.map((m) => [m.id, m]))
  /** By message: who asked, and whom. */
  const asked = new Map<string, { from: Lane; worker: string | null; handoff: boolean; replied: boolean }>()
  /** By dispatch: whether the last thing known of the worker is that it succeeded. */
  const workers = new Map<string, boolean>()
  let unknown = false
  const settle = (worker: string) => {
    for (const [id, a] of asked) if (a.worker === worker) asked.delete(id)
  }
  for (const m of trace) {
    const from = dir.lane(m.from, m.mac)
    const to = dir.lane(m.to, m.mac)
    const lane = from.kind === 'worker' ? from : to.kind === 'worker' ? to : null
    const worker = lane && (m.dispatch ?? lane.id.replace(/^worker:/, ''))
    if (worker && !workers.has(worker)) workers.set(worker, false)
    if (worker && m.type === 'worker_done') {
      workers.set(worker, m.outcome === 'succeeded')
      if (m.outcome === 'succeeded') settle(worker)
    } else if (!ASKS_NOTHING.has(m.type)) asked.set(m.id, { from, worker, handoff: m.type === 'handoff', replied: false })
    // The owner changed an item: what the bot does with that shows nowhere in the mail.
    else if (from.kind === 'system') unknown = true
    else if (m.thread && m.type === 'status') {
      const ask = asked.get(m.thread)
      if (!held.has(m.thread)) unknown = true
      else if (ask && ask.from.id !== from.id && !m.notice) {
        if (ask.handoff) ask.replied = true
        else asked.delete(m.thread)
      }
    }
  }
  // The worker list knows of a success too, but not which mail came after it.
  for (const [worker, succeeded] of workers) {
    if (succeeded) continue
    if (dir.workerState(worker) !== 'succeeded' || trace.some((m) => m.dispatch === worker && m.type === 'worker_done')) unknown = true
    else settle(worker)
  }
  if (unknown || [...asked.values()].some((a) => a.worker || !a.handoff || !a.replied)) return 'open'
  return asked.size > 0 ? 'answered' : 'finished'
}

function analyze(trace: Msg[], dir: Directory, now: number, needsYou: boolean): Analysis {
  let holder: Lane | null = null
  let heldSince = trace[0]?.at ?? now
  let last: Msg | null = null
  const open = new Map<string, Open>()
  for (const m of trace) {
    const fromLane = dir.lane(m.from, m.mac)
    const toLane = dir.lane(m.to, m.mac)
    for (const [key, item] of open) if (settles(m, fromLane, toLane, item)) open.delete(key)
    if (m.type === 'escalation') {
      const kind = m.escalationKind as StuckKind
      open.set(m.dispatch ?? fromLane.id, { kind, msg: m, lane: fromLane, to: toLane })
    }
    if (!isBallMove(m)) continue
    last = m
    heldSince = m.at
    if (m.approvalState === 'answered' && m.approvalWorker) holder = dir.lane(m.approvalWorker, m.mac)
    else holder = toLane
  }
  if (!last && trace.length > 0) {
    // Only status notes: a worker reporting progress holds it, or the bot an item notice went to.
    const latest = trace[trace.length - 1]
    const from = dir.lane(latest.from, latest.mac)
    holder = from.kind === 'system' ? dir.lane(latest.to, latest.mac) : from
    heldSince = latest.at
  }
  // Worker-list knows when a worker ended. One that finished well is past what stopped it; one
  // that ended any other way no longer waits on a prompt or a limit, but its stop still counts.
  for (const [key, item] of open) {
    const state = dir.workerState(item.msg.dispatch)
    if (!state || !ENDED.test(state)) continue
    if (state === 'succeeded' || item.kind === 'permission' || item.kind === 'usage-limit' || item.kind === 'blocked')
      open.delete(key)
  }
  const lastAt = trace[trace.length - 1]?.at ?? now
  const rest = restOf(trace, dir)
  let state: TraceState = 'moving'
  if (open.size > 0) state = 'stuck'
  else if (needsYou) state = 'waiting'
  else if (rest === 'finished') state = 'done'
  else if (last && last.type === 'worker_done' && last.outcome !== 'failed' && now - last.at > DONE_AFTER) state = 'done'
  else if (now - lastAt > QUIET_AFTER) state = 'quiet'
  return { state, answered: rest === 'answered', holder, heldSince, open: [...open.values()] }
}

// ---------------------------------------------------------------------------------------------
// The model

const STATE_ORDER: Record<TraceState, number> = { stuck: 0, waiting: 1, moving: 2, done: 3, quiet: 4 }

export function compareTraces(a: TraceSummary, b: TraceSummary): number {
  return STATE_ORDER[a.state] - STATE_ORDER[b.state] || b.lastAt - a.lastAt
}

const isAsk = (m: Msg) => (m.type === 'handoff' || m.type === 'question') && !GENERIC_SUBJECT.test(m.subject)
const namesRef = (m: Msg, ref: string) => !GENERIC_SUBJECT.test(m.subject) && refsOf(m.subject).includes(ref)

function traceLabel(trace: Msg[], dir: Directory, refs: string[]): string {
  const runs = new Set(trace.map((m) => `${m.mac}:${m.run}`))
  for (const key of runs) {
    const objective = dir.objectives.get(key)
    if (objective && !GENERIC_OBJECTIVE.test(objective) && refsOf(objective).some((r) => refs.includes(r)))
      return clip(objective, 100)
  }
  // Item notices quote the item's title: the best name a feature has.
  const titles = new Map<string, { title: string; n: number }>()
  for (const m of trace) {
    const t = /\bitem (\d+) "([^"]{3,})/.exec(m.subject)
    if (!t) continue
    const prev = titles.get(t[1])
    titles.set(t[1], { title: prev && prev.title.length >= t[2].length ? prev.title : t[2], n: (prev?.n ?? 0) + 1 })
  }
  const item = [...titles.entries()].sort((a, b) => b[1].n - a[1].n)[0]
  if (item) return clip(`Item ${item[0]}: ${item[1].title}`, 100)
  const named = new Map<string, number>()
  for (const m of trace) if (m.type !== 'status') for (const r of refsOf(m.subject)) named.set(r, (named.get(r) ?? 0) + 1)
  const top = [...named.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  const anchor =
    (top ? trace.find((m) => isAsk(m) && namesRef(m, top)) : undefined) ??
    (top ? trace.find((m) => m.type !== 'status' && namesRef(m, top)) : undefined) ??
    trace.find((m) => (m.type === 'handoff' || m.type === 'question') && !GENERIC_SUBJECT.test(m.subject)) ??
    trace.find((m) => m.type !== 'status' && !GENERIC_SUBJECT.test(m.subject)) ??
    trace.find((m) => !GENERIC_SUBJECT.test(m.subject.replace(/^re:\s*/i, '')))
  if (anchor) return clip(anchor.subject.replace(/^(re:\s*)+/i, ''), 100)
  const first = trace[0]
  const objective = first ? dir.objective(first.mac, first.run) : null
  if (objective) return clip(`${objective} · other mail`, 100)
  return first ? clip(first.subject, 100) : 'Trace'
}

/** A chat id as `orca bot chats` prints it: a session id, maybe with its `chat:` prefix. It
 * starts with a letter or digit, so the CLI can never read it as a flag. */
export const CHAT_ID = /^(chat:)?[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/
/** A bot id as Orca's `orca://bot/<id>` link takes it. */
export const BOT_ID = /^[A-Za-z0-9_-]{1,128}$/
const QUESTION_MAX = 2000

/** The bot `name` among an Orca's own (this Orca's list also shows its servers', with `server`). */
const ownBot = (host: HostData, name: string) => host.bots.find((bot) => bot.name === name && !(host.local && bot.server && typeof bot.server === 'object'))
const botIsOn = (host: HostData, name: string): boolean => ownBot(host, name) !== undefined
function botIdOf(host: HostData, name: string): string | null {
  const id = ownBot(host, name)?.id
  return typeof id === 'string' && BOT_ID.test(id) ? id : null
}

/** Each bot with the Orca it lives on, its id there, and whether it is paused; the id is null when Orca lists no such bot. */
function homesOf(hosts: HostData[], macs: ReadonlyMap<string, string>): Model['botHomes'] {
  const idOf = (name: string, mac: string) => hosts.filter((h) => h.mac === mac).map((h) => botIdOf(h, name)).find((id) => id !== null) ?? null
  const paused = (name: string, mac: string) => hosts.some((h) => h.mac === mac && ownBot(h, name)?.paused === true)
  return [...macs].map(([name, mac]) => ({ name, mac, id: idOf(name, mac), ...(paused(name, mac) && { paused: true as const }) })).sort((a, b) => byName(a.name, b.name))
}

/** An item's status as `orca bot item list` prints it: `needs_you`, `in_progress`, `waiting`, `planned`. */
export const statusOf = (raw: Obj): string => (str(raw.status) ?? '').replace(/-/g, '_')
const changedAt = (raw: Obj): number => Number(raw.lastActivityAt) || Number(raw.updatedAt) || Number(raw.createdAt) || 0
const ownerOf = (raw: Obj): string => str(obj(raw.owner).name) ?? str(raw.bot) ?? '?'

/** The items in Needs you, keyed `<mac>:<number>`. */
export function normalizeItems(hosts: HostData[]): NeedsYouItem[] {
  const items: NeedsYouItem[] = []
  const seen = new Set<string>()
  for (const host of hosts)
    for (const raw of host.items) {
      const number = Number(raw.number)
      if (!Number.isFinite(number) || number <= 0 || statusOf(raw) !== 'needs_you') continue
      const key = `${host.mac}:${number}`
      if (seen.has(key)) continue
      seen.add(key)
      const question = obj(raw.question)
      const chat = obj(raw.chat)
      const chatId = str(chat.id)
      const bot = ownerOf(raw)
      const item: NeedsYouItem = {
        key,
        mac: host.mac,
        bot,
        number,
        title: clip(str(raw.title) ?? `Item ${number}`, 160),
        ask: str(question.gist) ? clip(str(question.gist) ?? '', 240) : null,
        question: str(question.text) ? clipLines(str(question.text) ?? '', QUESTION_MAX) || null : null,
        chat: chatId && CHAT_ID.test(chatId) ? { id: chatId, title: str(chat.title) } : null,
        here: host.local,
        botId: botIdOf(host, bot),
        since: changedAt(raw),
        snoozedUntil: Number(raw.snoozedUntil) || null,
        traceIds: []
      }
      items.push(item)
    }
  items.sort((a, b) => a.since - b.since)
  return items
}

/** Needs you items a trace carries: its mail names the item's number, on the item's Orca (item
 * numbers count per Orca, so item 41 on a paired server is not item 41 on this Orca). */
function itemsOfTrace(trace: Msg[], index: Map<string, NeedsYouItem>): string[] {
  const carried = new Set<string>()
  for (const m of trace) {
    for (const ref of refsOf(m.subject)) {
      const n = /^item (\d+)$/.exec(ref)
      if (!n) continue
      const macs = new Set([m.mac, parseHandle(m.from, m.mac).mac, parseHandle(m.to, m.mac).mac])
      for (const mac of macs) if (index.has(`${mac}:${n[1]}`)) carried.add(`${mac}:${n[1]}`)
    }
  }
  return [...carried].sort()
}

function sentence(text: string): string {
  return text.replace(/[\s.]+$/, '')
}

const PROMPT_WAITS = 'Waits for someone to answer a permission prompt'

/** The reason a worker is stuck, in full and in plain words. */
export function stuckReason(kind: StuckKind, detail: string | null, subject: string): string {
  const more = detail ? `: ${sentence(detail)}` : ''
  switch (kind) {
    case 'permission':
      return detail ? `${PROMPT_WAITS}: ${detail}` : `${PROMPT_WAITS}.`
    case 'usage-limit':
      return `Hit its usage limit and stopped working${more}.`
    case 'stopped':
      return 'Stopped without reporting: it ended its turn without sending worker_done, and its dispatch is still open.'
    case 'error':
      return `Stopped on an error without reporting${more}.`
    case 'mail':
      return `Mail did not reach the worker${more}.`
    case 'blocked':
      return `Reported itself blocked: ${sentence(detail ?? subject)}.`
  }
}

/** The reason of a prompt as an older version stored it, without the command that it had there. */
export const withoutCommand = (reason: string): string => (reason.startsWith(PROMPT_WAITS) ? stuckReason('permission', promptOf(reason), '') : reason)

const LINK_TYPES = new Set(['handoff', 'question'])

/**
 * Whether `m` is a reply to `ask`: in the thread the ask began, from another bot than the one that
 * asked (`from` is the bot, null when unknown). Orca's own note that a bot ended its turn without
 * a reply is none. The graph's unanswered questions and the metrics' first replies both use it.
 */
export function isReply(m: Pick<BotMail, 'id' | 'thread' | 'at' | 'from' | 'notice'>, ask: Pick<BotMail, 'id' | 'at' | 'from'>): boolean {
  return m.thread === ask.id && m.id !== ask.id && m.at >= ask.at && m.from !== ask.from && !m.notice
}

/** Every Orca's mail, one copy of each message, and who is who in it. */
function readMail(hosts: HostData[]): { dir: Directory; msgs: Msg[] } {
  const dir = new Directory(hosts)
  const all: Msg[] = []
  for (const host of hosts)
    for (const raw of host.messages) {
      const m = normalizeMessage(raw, host.mac)
      if (m) all.push(m)
    }
  dir.learn(all)
  // Mail from or to a worker's terminal handle belongs to that worker's dispatch.
  for (const m of all) if (!m.dispatch) m.dispatch = dir.dispatchOfHandle(m.from, m.mac) ?? dir.dispatchOfHandle(m.to, m.mac)
  dir.inferCoordinators(all)
  dir.assignWorkerBots(all)
  return { dir, msgs: dedupe(all, dir) }
}

/** `work`: the bots' lists of work as last read, for which bot each worker is of. */
export function buildModel(hosts: HostData[], now: number, liveWorkspaces: LiveWorkspace[] = [], work: WorkLists = new Map()): Model {
  const { dir, msgs } = readMail(hosts)
  const threads = new Map<string, Msg[]>()
  for (const m of msgs) if (m.thread) threads.set(m.thread, [...(threads.get(m.thread) ?? []), m])
  // A reply to a bot on another Orca may be on that Orca only: without its mail nobody can tell. A
  // bot's worker may run elsewhere than the bot lives, so both places count.
  const read = new Set(hosts.filter((h) => h.messages.length > 0 || h.errors.length === 0).map((h) => h.mac))
  const isRead = (lane: Lane) => read.has(lane.mac) && read.has(botMac.get(lane.bot ?? '') ?? lane.mac)
  const isOpen = (m: Msg, from: Lane, to: Lane) =>
    m.type === 'question' &&
    isRead(from) &&
    isRead(to) &&
    !(threads.get(m.id) ?? []).some((r) => isReply({ ...r, from: dir.lane(r.from, r.mac).bot }, { id: m.id, at: m.at, from: from.bot }))
  const items = normalizeItems(hosts)
  const itemIndex = new Map(items.map((item) => [item.key, item]))
  const traces: TraceSummary[] = []
  const details = new Map<string, TraceDetail>()
  const stuck: StuckItem[] = []
  const links: BotLink[] = []
  const botNames = new Set<string>()
  const botMac = new Map<string, string>()
  for (const host of hosts)
    for (const bot of host.bots) {
      const name = str(bot.name)
      // This Orca's list also shows its paired servers' bots, marked with `server`.
      if (!name || (host.local && bot.server && typeof bot.server === 'object')) continue
      if (!botMac.has(name)) botMac.set(name, host.mac)
    }
  for (const trace of group(msgs)) {
    const first = trace[0]
    const id = `tr_${first.id}`
    const refs: string[] = []
    for (const m of trace) for (const r of refsOf(m.subject)) if (!refs.includes(r) && m.type !== 'status') refs.push(r)
    const carried = itemsOfTrace(trace, itemIndex)
    for (const key of carried) itemIndex.get(key)?.traceIds.push(id)
    const analysis = analyze(trace, dir, now, carried.length > 0)
    const lanes = new Map<string, Lane>()
    const events: TraceEvent[] = []
    for (const m of trace) {
      const from = dir.lane(m.from, m.mac)
      const to = dir.lane(m.to, m.mac)
      for (const lane of [from, to]) {
        const prev = lanes.get(lane.id)
        if (!prev) lanes.set(lane.id, { ...lane, sessions: [...lane.sessions] })
        else for (const s of lane.sessions) if (!prev.sessions.includes(s)) prev.sessions.push(s)
        if (lane.bot && !botMac.has(lane.bot)) botMac.set(lane.bot, lane.mac)
      }
      if (LINK_TYPES.has(m.type) && from.bot && to.bot && from.bot !== to.bot && m.at >= now - WINDOWS['7d'])
        links.push({ key: m.key, at: m.at, type: m.type, from: from.bot, to: to.bot, mac: m.mac, subject: m.subject, traceId: id, open: isOpen(m, from, to) })
      events.push({
        key: m.key,
        at: m.at,
        type: m.type,
        from: from.id,
        to: to.id,
        subject: m.subject,
        mac: m.mac,
        ball: isBallMove(m),
        note: m.type === 'escalation' ? m.escalationKind : m.approvalState === 'answered' ? 'approval answered' : m.outcome === 'failed' ? 'failed' : null
      })
    }
    const bots = [...new Set([...lanes.values()].map((l) => l.bot).filter((b): b is string => !!b))].sort()
    for (const b of bots) botNames.add(b)
    const summary: TraceSummary = {
      id,
      label: traceLabel(trace, dir, refs),
      state: analysis.state,
      answered: analysis.answered,
      holder: analysis.holder?.id ?? null,
      holderLabel: analysis.holder?.label ?? '—',
      heldSince: analysis.heldSince,
      lastAt: trace[trace.length - 1].at,
      firstAt: first.at,
      macs: [...new Set(trace.map((m) => m.mac))].sort(),
      bots,
      refs: refs.slice(0, 6),
      count: trace.length,
      stuck: analysis.open.map((o) => o.kind),
      items: carried
    }
    if (analysis.holder && !lanes.has(analysis.holder.id)) lanes.set(analysis.holder.id, analysis.holder)
    const runs = [...new Map(trace.filter((m) => m.run).map((m) => [`${m.mac}:${m.run}`, m])).values()].map((m) => ({
      mac: m.mac,
      id: m.run as string,
      objective: dir.objective(m.mac, m.run) ?? m.run ?? ''
    }))
    traces.push(summary)
    details.set(id, { ...summary, lanes: [...lanes.values()], events, runs })
    for (const o of analysis.open) {
      const ws = dir.workspaceOfDispatch(o.msg.dispatch)
      stuck.push({
        kind: o.kind,
        label: STUCK_LABEL[o.kind],
        reason: stuckReason(o.kind, o.msg.detail, o.msg.subject),
        task: o.msg.task,
        traceId: id,
        lane: o.lane.id,
        laneLabel: o.lane.label,
        bot: ws?.bot ?? o.lane.bot ?? (o.to.bot !== null ? o.to.bot : (bots[0] ?? null)),
        workspace: ws?.name ?? o.lane.workspace,
        mac: o.lane.mac,
        since: o.msg.at,
        until: o.kind === 'usage-limit' ? o.msg.resetsAt : null,
        subject: o.msg.subject,
        live: false
      })
    }
  }
  // Prompts Orca shows right now, whether or not a worker mailed about them.
  for (const w of liveWorkspaces) {
    if (w.state !== 'permission') continue
    const already = stuck.find((s) => s.kind === 'permission' && s.workspace === w.name)
    if (already) {
      already.live = true
      continue
    }
    const mac = hostLabel(w.hostId, hosts)
    const bot = dir.workspaces.get(`${mac}:${pathKey(w.path)}`)?.bot ?? null
    stuck.push({
      kind: 'permission',
      label: STUCK_LABEL.permission,
      reason: `An agent in ${w.name} waits for someone to answer a permission prompt; Orca shows it in that workspace now.`,
      task: null,
      traceId: null,
      lane: `workspace:${w.path}`,
      laneLabel: w.name,
      bot,
      workspace: w.name,
      mac,
      since: w.since ?? now,
      until: null,
      subject: 'An agent here waits on a permission prompt',
      live: true
    })
  }
  const { sessions, open, endedBot, ...live } = liveWorkersOf(hosts, dir, work)
  const chats = chatsAtWork(hosts, now, sessions)
  for (const { bot, mac } of [...items, ...live.openItems, ...chats.ownChats]) {
    botNames.add(bot)
    if (!botMac.has(bot)) botMac.set(bot, mac)
  }
  // The Orca a worker runs on does not say where its bot lives.
  for (const { bot } of live.liveWorkers) botNames.add(bot)
  traces.sort(compareTraces)
  stuck.sort((a, b) => a.since - b.since)
  links.sort((a, b) => a.at - b.at)
  const idOf = (h: HostData) => h.installation ?? h.mac
  const colors = deviceColors(hosts.map(idOf))
  return {
    generatedAt: now,
    traces,
    details,
    stuck,
    items,
    botHomes: homesOf(hosts, botMac),
    ...live,
    ...chats,
    chatStates: chatStatesOf(hosts, open, endedBot),
    links,
    msgs,
    macs: hosts.map((h) => h.mac),
    bots: [...new Set([...botNames, ...botMac.keys()])].sort(),
    hosts: hosts.map((h) => ({
      mac: h.mac,
      color: colors.get(idOf(h))!,
      local: h.local,
      ok: h.errors.length === 0,
      messages: h.messages.length,
      errors: h.errors,
      fetchedAt: h.fetchedAt,
      reached: !h.unreached,
      readAt: h.readAt ?? { mail: h.fetchedAt, items: h.fetchedAt, workers: h.fetchedAt, sessions: h.fetchedAt, chats: h.fetchedAt },
      usage: h.usage ?? null,
      usageError: h.usageError ?? null,
      told: h.told ?? null,
      toldError: h.toldError ?? null,
      mostWorkers: h.mostWorkers ?? null,
      disk: h.disk ?? null,
      restartedAt: h.restartedAt ?? null,
      starts: [...(h.starts ?? [])]
    }))
  }
}

// ---------------------------------------------------------------------------------------------
// The whole mail, for the metrics (src/metrics.ts)

/** One message with the bots at its two ends; null where Bot Trace cannot tell the bot. */
export type BotMail = {
  id: string
  at: number
  type: string
  subject: string
  thread: string | null
  from: string | null
  to: string | null
  notice: boolean
  /** Between a worker and the chat that runs it (a brief, a question, a report), so one bot's own
   * work even when the worker sits in another bot's workspace. Orca marks mail to another bot. */
  ownWork: boolean
}

/** One time a worker was stuck. `cleared`: later mail showed it moved on, at `clearedAt`. `ended`:
 * its worker ended, nobody wrote when. `open`: nothing since says it moved on. */
export type StuckSpell = { kind: StuckKind; bot: string | null; mac: string; since: number; end: 'cleared' | 'ended' | 'open'; clearedAt: number | null }

export function mailHistory(hosts: HostData[]): { mail: BotMail[]; stuck: StuckSpell[] } {
  const { dir, msgs } = readMail(hosts)
  // A run's mailbox nobody is known to coordinate is the bot's that Orca names in its replies.
  const byId = new Map(msgs.map((m) => [m.id, m]))
  const answers = new Map<string, string>()
  for (const m of msgs) {
    const asked = m.thread ? byId.get(m.thread) : undefined
    if (asked && m.botFrom && m.type === 'status' && m.from !== asked.from) answers.set(dir.lane(asked.to, asked.mac).id, m.botFrom)
  }
  const laneOf = (handle: string, mac: string) => {
    const lane = dir.lane(handle, mac)
    return lane.kind === 'run' ? { ...lane, bot: answers.get(lane.id) ?? null } : lane
  }
  const mail = msgs.map((m) => {
    const from = laneOf(m.from, m.mac)
    const to = laneOf(m.to, m.mac)
    const ownWork = m.botFrom === null && (from.kind === 'worker' || to.kind === 'worker')
    return { id: m.id, at: m.at, type: m.type, subject: m.subject, thread: m.thread, from: from.bot, to: to.bot, notice: m.notice, ownWork }
  })
  return { mail: mail.sort((a, b) => a.at - b.at || byName(a.id, b.id)), stuck: group(msgs).flatMap((trace) => stuckSpells(trace, dir)) }
}

/** Every time a worker was stuck in a trace, by the rule `analyze` uses for what is stuck now. */
function stuckSpells(trace: Msg[], dir: Directory): StuckSpell[] {
  const out: StuckSpell[] = []
  const open = new Map<string, { at: Open; spell: StuckSpell }>()
  const clear = (key: string, at: number) => {
    const o = open.get(key)
    if (!o) return
    Object.assign(o.spell, { end: 'cleared', clearedAt: at })
    open.delete(key)
  }
  for (const m of trace) {
    const from = dir.lane(m.from, m.mac)
    const to = dir.lane(m.to, m.mac)
    for (const [key, o] of open) if (settles(m, from, to, o.at)) clear(key, m.at)
    if (m.type !== 'escalation') continue
    const key = m.dispatch ?? from.id
    const kind = m.escalationKind as StuckKind
    const at: Open = { kind, msg: m, lane: from, to }
    const held = open.get(key)
    // "Still on its usage limit" goes on; any other new trouble means the worker ran in between.
    if (held && kind === 'usage-limit' && held.spell.kind === kind) {
      held.at = at
      continue
    }
    clear(key, m.at)
    const spell: StuckSpell = { kind, bot: dir.workspaceOfDispatch(m.dispatch)?.bot ?? from.bot ?? to.bot, mac: from.mac, since: m.at, end: 'open', clearedAt: null }
    out.push(spell)
    open.set(key, { at, spell })
  }
  for (const { at, spell } of open.values()) {
    const state = dir.workerState(at.msg.dispatch)
    if (state && ENDED.test(state)) spell.end = 'ended'
  }
  return out
}

/** Orca's words for what an agent does, as its own list of work reads them. */
function doingOf(activity: string | null): Doing {
  if (activity === 'working' || activity === 'command') return activity
  if (activity === 'done' || activity === 'idle' || activity === 'monitoring') return 'resting'
  return activity === 'blocked' || activity === 'waiting' || activity === 'permission' ? 'answer' : null
}

/** The order of the items in a worker's row. */
const ITEM_ORDER = ['in_progress', 'needs_you', 'waiting', 'planned']
const itemRank = (i: WorkItem) => (ITEM_ORDER.includes(i.status) ? ITEM_ORDER.indexOf(i.status) : ITEM_ORDER.length)
export const compareWorkItems = (a: WorkItem, b: WorkItem): number => itemRank(a) - itemRank(b) || b.changedAt - a.changedAt || a.number - b.number

/** A worker linked to an item. `newest`: its latest follow-up, or itself. `host`: what the item's Orca
 * calls the paired server it runs on. */
type WorkerLink = { item: WorkItem; viewer: HostData; ref: string; newest: string; working: boolean; host: string | null; environment: string | null; startedAt: number }

/** Every open item once, and the workers linked to them. */
function openWork(hosts: HostData[]): { items: WorkItem[]; links: WorkerLink[] } {
  const items = new Map<string, WorkItem>()
  const links: WorkerLink[] = []
  for (const viewer of hosts)
    for (const raw of viewer.items) {
      const number = Number(raw.number)
      const key = `${viewer.mac}:${number}`
      if (!Number.isFinite(number) || number <= 0 || items.has(key)) continue
      const bot = ownerOf(raw)
      const item: WorkItem = { key, mac: viewer.mac, bot, botId: botIdOf(viewer, bot), number, title: clip(str(raw.title) ?? `Item ${number}`, 160), status: statusOf(raw), changedAt: changedAt(raw) }
      items.set(key, item)
      for (const l of Array.isArray(raw.links) ? (raw.links as Obj[]) : []) {
        const ref = str(l.ref)
        if (str(l.kind) !== 'dispatch' || !ref) continue
        links.push({ item, viewer, ref, newest: str(l.latest) ?? ref, working: str(l.state) === 'working', host: str(l.host), environment: str(l.hostEnvironmentId), startedAt: Number(l.startedAt) || 0 })
      }
    }
  return { items: [...items.values()], links }
}

/** The one bot whose list of work has this worker. Null: none has it, or several do. */
export function listedBot(work: WorkLists, dispatch: string): string | null {
  const bots = [...work].filter(([, { rows }]) => rows.some((r) => r.dispatchId === dispatch)).map(([bot]) => bot)
  return bots.length === 1 ? bots[0] : null
}

const byKey = <T>(rows: readonly T[], keys: (row: T) => readonly string[]): Map<string, T[]> => {
  const out = new Map<string, T[]>()
  for (const row of rows) for (const key of new Set(keys(row))) out.set(key, [...(out.get(key) ?? []), row])
  return out
}
/** The oldest of the times that are known. */
export const oldestOf = (times: readonly (number | null | undefined)[]): number | null => {
  const known = times.filter((t): t is number => typeof t === 'number' && t > 0)
  return known.length > 0 ? Math.min(...known) : null
}
/** What all of them are, when they are all the same. */
const agreed = (all: Iterable<string | null>): string | null => {
  const some = new Set([...all].filter((x): x is string => x !== null))
  return some.size === 1 ? [...some][0] : null
}

type Live = Pick<Model, 'liveWorkers' | 'liveUnknown' | 'openWorkers' | 'notReached' | 'noWorker' | 'workerUnseen' | 'openItems'> & {
  /** The bot of each open worker by the chat it is, also of those that cannot be read now. */
  sessions: Map<string, string | null>
  /** What the open workers do. */
  open: ChatState[]
  /** The bot of the worker that this chat of an Orca was last, when that one has ended; null: not known.
   * Undefined: it was none that is listed. */
  endedBot: (host: HostData, session: string) => string | null | undefined
}

/**
 * The workers whose session is still open, each once by its dispatch id, and a session once, for its
 * newest work. The Orca a worker runs on says that it is live. Which bot started it, another Orca may
 * know: it is the bot whose list of work has it, or else the one that coordinates the run it belongs
 * to, or the bot of its mail or its workspace, or the one whose items are linked to it. A follow-up that
 * none of them knows works for the bot of the workers that ran in the same session or workspace before
 * it, when they all had the same one.
 */
function liveWorkersOf(hosts: HostData[], dir: Directory, work: WorkLists): Live {
  const { items, links } = openWork(hosts)
  const linksOf = byKey(links, (l) => [l.ref, l.newest])
  const rows = hosts.flatMap((host) => host.workers.map((w) => ({ host, w, id: str(w.dispatchId), remote: str(w.server) !== null })))
  const isOpen = (w: Obj) => !ENDED.test(str(w.state) ?? '?')
  const macOf = ({ host, w }: (typeof rows)[number]) => (isHere(str(w.host)) ? host.mac : String(w.host))

  const listed = byKey([...work].flatMap(([bot, list]) => list.rows.map((r) => ({ bot, id: String(r.dispatchId), startedAt: Number(r.startedAt) || 0 }))), (r) => [r.id])
  /** By dispatch, the bot that coordinates its run, as far as the mail of any Orca tells. */
  const ran = new Map<string, string>()
  for (const { host, w, id } of rows) {
    const bot = id && str(w.run) && !ran.has(id) ? dir.lane(`run:${str(w.run)}`, host.mac).bot : null
    if (id && bot) ran.set(id, bot)
  }
  const known = (id: string) => agreed((listed.get(id) ?? []).map((r) => r.bot)) ?? ran.get(id) ?? null
  /** `ids`: the worker and the ones it is a follow-up of, by the links; `earlier`: those before it. */
  const botOf = (ids: readonly string[], earlier: readonly string[], mac: string): string | null => {
    const ways = [known, (id: string) => dir.lane(`dispatch:${id}`, mac).bot, (id: string) => agreed((linksOf.get(id) ?? []).map((l) => l.item.bot))]
    const first = (all: readonly (() => string | null)[]) => all.reduce<string | null>((bot, find) => bot ?? find(), null)
    return first(ways.flatMap((way) => ids.map((id) => () => way(id)))) ?? agreed(earlier.map((id) => first(ways.map((way) => () => way(id)))))
  }
  const withRefs = (id: string) => [...new Set([id, ...(linksOf.get(id) ?? []).filter((l) => l.newest === id).map((l) => l.ref)])]

  const itemsRead = (host: HostData) => (host.readAt ? host.readAt.items !== null : true)
  const itemsKnown = (bot: string) => {
    const home = hosts.find((h) => botIsOn(h, bot))
    return home ? itemsRead(home) : hosts.every(itemsRead)
  }
  /** The worker, then the ones it goes on from, the first of its session last. */
  const chainOf = (id: string, host: HostData): string[] => {
    const chain: string[] = []
    for (let next: string | null = id; next !== null && !chain.includes(next); next = host.starts?.get(next)?.after ?? null) chain.push(next)
    return chain
  }
  const isFollowUp = (id: string, host: HostData) => chainOf(id, host).length > 1 || (linksOf.get(id) ?? []).some((l) => l.newest === id && l.ref !== id)
  /** `since`: what it does now, it does in an open session. */
  const beganAt = (id: string, host: HostData, since: number | null): number | null =>
    oldestOf([
      since,
      host.firstSeen?.get(id),
      ...chainOf(id, host).flatMap((d) => [host.starts?.get(d)?.at, ...(listed.get(d) ?? []).map((r) => r.startedAt), ...(linksOf.get(d) ?? []).filter((l) => l.newest === d).map((l) => l.startedAt)])
    ])
  /** The start of the worker that this session was opened for. */
  const openedAt = (w: Obj, id: string, host: HostData, began: number | null): number | null => {
    const first = str(w.openedFor)
    return (first === null ? null : host.starts?.get(first)?.at) ?? (first === id ? host.firstSeen?.get(id) : null) ?? began
  }
  const itemsOf = (ids: readonly string[]) => [...new Set(ids.flatMap((id) => linksOf.get(id) ?? []).map((l) => l.item))].sort(compareWorkItems)

  const liveWorkers: LiveWorker[] = []
  const liveUnknown: Model['liveUnknown'] = []
  const openWorkers: OpenWorker[] = []
  const sessions = new Map<string, string | null>()
  const open: ChatState[] = []
  const notReached = new Map<string, Model['notReached'][number]>()
  /** The items with an open worker, and the dispatches known to run or to have run on an Orca read now. */
  const busy = new Set<WorkItem>()
  const seen = new Set<string>()
  const counted = new Set<string>()
  const endedElsewhere = new Set(rows.filter((r) => r.remote && !r.host.unreached && !isOpen(r.w)).map((r) => r.id))
  /** The workers that ran before this one in its terminal, and also those in its workspace. */
  const before = (own: typeof rows) => {
    const inTerminal = byKey(own, (r) => (str(r.w.terminal) === null ? [] : [String(r.w.terminal)]))
    const inPlace = byKey(own, (r) => (str(r.w.workspace) === null ? [] : [String(r.w.workspace)]))
    return ({ w, id }: (typeof rows)[number]) => {
      const others = (of: typeof inPlace, place: string | null) => (place === null ? [] : (of.get(place) ?? []).map((r) => r.id).filter((d): d is string => d !== null && d !== id))
      const sameTerminal = others(inTerminal, str(w.terminal))
      return { sameTerminal, earlier: [...new Set([...sameTerminal, ...others(inPlace, str(w.workspace))])] }
    }
  }
  const ownRows = new Map(hosts.map((host) => [host, rows.filter((r) => r.host === host && !r.remote)]))
  const endedBot: Live['endedBot'] = (host, session) => {
    const own = ownRows.get(host) ?? []
    const last = own.find((r) => r.id !== null && str(r.w.session) === session)
    return last && botOf(withRefs(last.id as string), before(own)(last).earlier, host.mac)
  }
  for (const host of hosts) {
    const own = ownRows.get(host) ?? []
    const beforeIt = before(own)
    const chats = new Map(host.worktrees.flatMap((w) => (Array.isArray(w.agents) ? (w.agents as Obj[]) : [])).map((a) => [str(a.orcaSessionId), a]))
    for (const row of own) {
      const { w, id } = row
      if (id === null || seen.has(id)) continue
      seen.add(id)
      if (!isOpen(w) || str(w.liveness) !== 'live') continue
      const session = str(w.session)
      const terminal = str(w.terminal)
      // A session, or a terminal, that got a new worker is only that one.
      const places = [session && `chat ${session}`, terminal && `terminal ${host.mac} ${terminal}`].filter((p): p is string => !!p)
      if (places.some((p) => counted.has(p))) continue
      for (const p of places) counted.add(p)
      const { sameTerminal, earlier } = beforeIt(row)
      const ids = withRefs(id)
      const bot = botOf(ids, earlier, host.mac)
      if (session !== null) sessions.set(session, bot)
      if (host.unreached) {
        if (!endedElsewhere.has(id)) notReached.set(id, { mac: macOf(row), bot, dispatch: id })
        continue
      }
      const direct = itemsOf([id])
      const linked = direct.length > 0 ? direct : itemsOf(sameTerminal)
      for (const item of linked) busy.add(item)
      // The list of workers is read less often than the chats, which say it too.
      const chat = session === null ? undefined : chats.get(session)
      const [listDoing, chatDoing] = [doingOf(str(w.activity)), doingOf(str(chat?.state))]
      const doing = chatDoing === null || (listDoing === 'command' && chatDoing === 'resting') ? listDoing : chatDoing
      const mac = macOf(row)
      const since = chatDoing === null ? null : Number(chat?.stateStartedAt) || null
      open.push({ key: session ?? id, mac: host.mac, bot, kind: 'worker', works: isAtWork(doing), since })
      const began = beganAt(id, host, since)
      const opened = openedAt(w, id, host, began)
      const { label } = dir.lane(`dispatch:${id}`, host.mac)
      openWorkers.push({ bot, mac, on: host.mac, label, dispatch: id, session, terminal, doing, since, began, items: linked, chat: chat ?? null, ownCommand: listDoing === 'command' })
      if (bot === null) liveUnknown.push({ mac, doing, dispatch: id, maybe: [...new Set(linked.map((i) => i.bot))], began, opened })
      else
        liveWorkers.push({
          bot, mac, label, state: str(w.state) ?? '?', dispatch: id, session, doing, since,
          items: linked.length > 0 || itemsKnown(bot) ? linked : null, earlier, followUp: isFollowUp(id, host), began, opened
        })
    }
  }

  // An Orca has its own names for its paired servers: the workers both list tell which one it means.
  const names = new Map<string, Map<string, number>>()
  const runsOn = new Map(rows.filter((r) => !r.remote && r.id !== null).map((r) => [r.id as string, r.host.mac]))
  const elsewhere = [
    ...links.map((l) => ({ viewer: l.viewer, id: l.newest, name: l.host, environment: l.environment, open: l.working, bot: l.item.bot })),
    ...rows.filter((r) => r.remote && r.id !== null).map((r) => ({ viewer: r.host, id: r.id as string, name: str(r.w.host), environment: str(r.w.server), open: isOpen(r.w), bot: null })),
    ...[...work].flatMap(([bot, list]) => {
      const viewer = hosts.find((h) => botIsOn(h, bot))
      return viewer ? list.rows.map((r) => ({ viewer, id: String(r.dispatchId), name: str(r.server), environment: null, open: str(r.state) === 'working', bot })) : []
    })
  ]
  for (const { viewer, id, name } of elsewhere) {
    const mac = runsOn.get(id)
    if (name === null || mac === undefined || mac === viewer.mac) continue
    const votes = names.get(`${viewer.mac}\n${name}`) ?? new Map<string, number>()
    names.set(`${viewer.mac}\n${name}`, votes.set(mac, (votes.get(mac) ?? 0) + 1))
  }
  /** The Orca that `viewer` calls `name`, as the panel names it; its own name for one that is not read. */
  const orcaOf = (viewer: HostData, name: string | null, environment: string | null): string => {
    if (name === null) return viewer.mac
    const votes = [...(names.get(`${viewer.mac}\n${name}`) ?? [])].sort((a, b) => b[1] - a[1])
    const byId = viewer.local && environment !== null ? hosts.find((h) => h.ids?.includes(environment)) : undefined
    return votes[0]?.[0] ?? byId?.mac ?? hosts.find((h) => h !== viewer && h.mac === name)?.mac ?? name
  }
  const reached = new Set(hosts.filter((h) => !h.unreached).map((h) => h.mac))
  for (const e of elsewhere) {
    if (!e.open || seen.has(e.id) || notReached.has(e.id)) continue
    const mac = orcaOf(e.viewer, e.name, e.environment)
    if (!reached.has(mac)) notReached.set(e.id, { mac, bot: botOf(withRefs(e.id), [], e.viewer.mac), dispatch: e.id })
  }

  const noWorker: WorkItem[] = []
  const workerUnseen: Model['workerUnseen'] = []
  const readAtOf = (host: HostData | undefined, part: 'items' | 'workers') => (host?.readAt ? (host.readAt[part] ?? 0) : 0)
  const linksOfItem = byKey(links, (l) => [l.item.key])
  for (const item of items.filter((i) => i.status === 'in_progress' && !busy.has(i)).sort(compareWorkItems)) {
    const own = linksOfItem.get(item.key) ?? []
    const away = own.map((l) => notReached.get(l.newest) ?? notReached.get(l.ref)).find((n) => n !== undefined)
    // One that began since the workers were read is in no list yet.
    const isNew = own.some((l) => {
      const read = readAtOf(hosts.find((h) => h.mac === orcaOf(l.viewer, l.host, l.environment)), 'workers')
      return l.working && !seen.has(l.newest) && readAtOf(l.viewer, 'items') > read && (l.newest !== l.ref || l.startedAt === 0 || l.startedAt > read)
    })
    if (away || isNew) workerUnseen.push({ ...item, on: away?.mac ?? null })
    else noWorker.push(item)
  }
  return { liveWorkers, liveUnknown, openWorkers, notReached: [...notReached.values()], noWorker, workerUnseen, openItems: items, sessions, open, endedBot }
}

/**
 * The chats that work right now, each session once. A worker's chat counts as that worker, wherever it
 * runs (`workers`: the bot of each by its session). An Orca can list the workspaces of a paired one too: then the list of the Orca the chat is on
 * decides, and the other one only while that list is not known. A chat that waits for an answer or a
 * permission (`waiting`, `blocked`) does not work, and neither does one that is only open (`done`).
 */
function chatsAtWork(hosts: HostData[], now: number, workers: ReadonlyMap<string, string | null>): Pick<Model, 'ownChats' | 'otherChats' | 'workingBots'> {
  const rows = hosts
    .filter((h) => now - (h.readAt ? (h.readAt.chats ?? -Infinity) : h.fetchedAt) <= CHATS_FOR)
    .flatMap((h) => h.worktrees.map((w) => ({ w, here: isHere(str(w.hostId)), mac: isHere(str(w.hostId)) ? h.mac : hostLabel(str(w.hostId), hosts) })))
  const seen = new Set<string>()
  const working = new Set<string>()
  const own: OwnChat[] = []
  const others = new Map<string, number>()
  for (const { w, here, mac } of [...rows.filter((r) => r.here), ...rows.filter((r) => !r.here)]) {
    const bot = str(w.bot)
    for (const a of Array.isArray(w.agents) ? (w.agents as Obj[]) : []) {
      const session = str(a.orcaSessionId)
      if (session === null ? !here : seen.has(session)) continue
      if (session !== null) seen.add(session)
      if (str(a.state) !== 'working') continue
      const worksFor = session === null ? undefined : workers.get(session)
      if (worksFor ?? bot) working.add((worksFor ?? bot) as string)
      if (worksFor !== undefined || !bot) continue
      const title = str(obj(a.activity).title)
      if (w.botHome === true) own.push({ bot, mac, title: title && clip(title), since: Number(a.stateStartedAt) || null })
      else others.set(bot, (others.get(bot) ?? 0) + 1)
    }
  }
  return {
    ownChats: own.sort((a, b) => (a.since ?? Infinity) - (b.since ?? Infinity) || byName(a.bot, b.bot)),
    otherChats: [...others].map(([bot, chats]) => ({ bot, chats })).sort((a, b) => byName(a.bot, b.bot)),
    workingBots: [...working].sort()
  }
}

/**
 * Every chat once, as the Orca it is on lists it: what another Orca lists of it can be older. A worker's chat
 * that goes on after its work was done, as when the owner writes there, still works for the bot of that
 * worker.
 */
function chatStatesOf(hosts: HostData[], open: ChatState[], endedBot: Live['endedBot']): ChatState[] {
  const seen = new Set(open.map((o) => o.key))
  const out = [...open]
  for (const host of hosts)
    for (const w of host.worktrees) {
      if (!isHere(str(w.hostId))) continue
      const bot = str(w.bot)
      for (const a of Array.isArray(w.agents) ? (w.agents as Obj[]) : []) {
        const key = str(a.orcaSessionId)
        if (key === null || seen.has(key)) continue
        seen.add(key)
        const works = str(a.state) === 'working'
        const own = w.botHome === true && bot !== null
        const was = works && !own ? endedBot(host, key) : undefined
        out.push({ key, mac: host.mac, bot: own ? bot : (was ?? null), kind: own ? 'chat' : was !== undefined ? 'worker' : null, works, since: Number(a.stateStartedAt) || null })
      }
    }
  return out
}

export const STUCK_LABEL: Record<StuckKind, string> = {
  permission: 'Permission prompt',
  'usage-limit': 'Usage limit',
  stopped: 'Stopped without reporting',
  error: 'Stopped on an error',
  mail: 'Mail not delivered',
  blocked: 'Blocked'
}

/**
 * The Orca a `workspace.list` row is on: `local` (and `ssh:…`, which this Orca drives) is this one;
 * `runtime:<id>` is the paired server with that environment or runtime id, or the only one read.
 */
export function hostLabel(hostId: string | null, hosts: HostData[]): string {
  const here = hosts.find((h) => h.local)?.mac ?? THIS_ORCA
  if (!hostId || hostId === 'local' || hostId.startsWith('ssh:')) return here
  const id = hostId.replace(/^runtime:/, '')
  const remotes = hosts.filter((h) => !h.local)
  const named = remotes.find((h) => h.ids?.includes(id) || h.ids?.includes(hostId))
  if (named) return named.mac
  return remotes.length === 1 ? remotes[0].mac : hostId
}

/** What this Orca is called: a paired server's inbox names its chats "… on <name>". */
export function inferLocalMac(local: HostData, remotes: HostData[], fallback: string): string {
  const sessions = new Set<string>()
  for (const w of local.worktrees) {
    const agents = Array.isArray(w.agents) ? (w.agents as Obj[]) : []
    for (const a of agents) {
      const sid = str(a.orcaSessionId)
      if (sid) sessions.add(sid)
    }
  }
  const votes = new Map<string, number>()
  for (const host of remotes)
    for (const raw of host.messages) {
      for (const h of [str(raw.from_handle), str(raw.to_handle)]) {
        const m = h ? /^orca_session_id:(\S+) on (.+)$/.exec(h) : null
        if (m && sessions.has(m[1])) votes.set(m[2], (votes.get(m[2]) ?? 0) + 1)
      }
    }
  const best = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]
  return best ? best[0] : fallback
}

export type { Json }
