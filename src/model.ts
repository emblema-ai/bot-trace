// The trace model: turns what `orca orchestration inbox/run-list/worker-list`, `orca worktree ps`
// and `orca bot list` print into traces. Pure functions with no Orca imports, so the worker and
// the tests share them.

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
  /** When the last pass read it, or tried to. */
  fetchedAt: number
  /** When what it holds was read. Left out: all of it at `fetchedAt`. */
  readAt?: ReadTimes
  messages: Obj[]
  runs: Obj[]
  /** On those with an open session: `session`, the chat it is, and `activity`, what it does now. */
  workers: Obj[]
  worktrees: Obj[]
  bots: Obj[]
  /** Items in Needs you, from `orca bot item list --status needs-you` for each bot. */
  items: Obj[]
  errors: string[]
}

/**
 * When each part of what is known of an Orca was last read without an error; null: never. A pass
 * reads only some parts, and a part that could not be read keeps its last answer, so they differ.
 * `workers` stands for the workers, runs, workspaces and bots: the oldest of them. `chats`: for what
 * the chats in the workspaces do.
 */
export type ReadTimes = { mail: number | null; items: number | null; workers: number | null; chats: number | null }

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
  /** The whole reason in plain words, with the error, prompt or mail problem when known. */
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
  counts: Record<string, number>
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

/** A worker whose session is still open, whether it works or not. */
export type LiveWorker = {
  bot: string
  mac: string
  label: string
  state: string
  dispatch: string
  /** The chat it is, by the id the workspaces list it with. Null: not known. */
  session: string | null
  /** `command`: it waits for a command it started. `answer`: for someone's answer. Null: not known. */
  doing: 'working' | 'command' | 'answer' | 'resting' | null
  /** The dispatches that ran in its session or workspace before it, newest first. */
  earlier: string[]
}

/** A chat in a bot's own folder that works right now, and is no live worker: its Home chat, or another one. */
export type OwnChat = {
  bot: string
  mac: string
  /** "Home", or what the chat is about. Null: Orca does not say. */
  title: string | null
  /** When it began to work. */
  since: number | null
}

/** What `orca bot work list` printed for each bot with a live worker; `error`: why its last read
 * failed, and the rows are the ones from before. */
export type WorkLists = Map<string, { rows: Obj[]; error: string | null }>

export type Model = {
  generatedAt: number
  traces: TraceSummary[]
  details: Map<string, TraceDetail>
  stuck: StuckItem[]
  items: NeedsYouItem[]
  /** Bots on each Orca, from `orca bot list`. */
  botHomes: { name: string; mac: string; id: string | null }[]
  liveWorkers: LiveWorker[]
  /** How many more workers are live on an Orca, of a bot that is not known: they count nowhere. */
  liveUnknown: { mac: string; workers: number }[]
  /** The bots' own chats at work: with the live workers they are what is live. The longest first. */
  ownChats: OwnChat[]
  /** By bot, how many chats work in a workspace of it that are neither its own nor a live worker. */
  otherChats: { bot: string; chats: number }[]
  /** Bots with any chat at work right now: their own, a worker's, or another one in a workspace of theirs. */
  workingBots: string[]
  /** Handoffs and questions from one bot to another, newest last (7 days). */
  links: BotLink[]
  /** Messages per type, by window and then by Orca (`all` counts each message once). */
  counts: Record<Window, Record<string, Record<string, number>>>
  macs: string[]
  bots: string[]
  /** `local`: the Orca that runs Bot Trace. */
  hosts: { mac: string; local: boolean; ok: boolean; messages: number; errors: string[]; fetchedAt: number; readAt: ReadTimes }[]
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

/**
 * The specific problem behind an escalation, in Orca's own words: the prompt a worker waits on,
 * the error it stopped on, why mail did not arrive. Bodies are read here and never leave the
 * worker: only this short extract goes to the panel.
 */
function escalationDetail(kind: StuckKind, subject: string, body: string, p: Obj): string | null {
  const error = str(p.error)
  const detail = str(p.detail)
  switch (kind) {
    case 'permission': {
      const ask = /:\s*(Allow [^?\n]{1,60}\?)/.exec(body)?.[1] ?? null
      const command = /"command":\s*"((?:[^"\\]|\\.){1,400})/.exec(body)?.[1]?.replace(/\\"/g, '"') ?? null
      if (ask && command) return clip(`${ask} ${command}`, 240)
      return ask
    }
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

type Workspace = { name: string; bot: string | null; path: string; botHome: boolean }
type Session = { bot: string | null; workspace: string; state: string | null }
type Worker = { dispatchId: string; workspace: Workspace | null; state: string | null; terminal: string | null }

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
          name: str(w.displayName) ?? path.split('/').pop() ?? path,
          bot: str(w.bot),
          path,
          botHome: w.botHome === true
        }
        this.workspaces.set(`${host.mac}:${path}`, ws)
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
        const workerHost = str(w.host)
        const wsMac = !workerHost || workerHost === 'local' ? host.mac : workerHost
        const ws = wsPath
          ? (this.workspaces.get(`${wsMac}:${wsPath}`) ?? { name: wsPath.split('/').pop() || wsPath, bot: null, path: wsPath, botHome: false })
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
  return a.at - b.at || a.seq - b.seq || a.key.localeCompare(b.key)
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

/** The id of `name` among an Orca's own bots (this Orca's list also shows its servers', with `server`). */
function botIdOf(host: HostData, name: string): string | null {
  for (const bot of host.bots) {
    if (bot.name !== name || (host.local && bot.server && typeof bot.server === 'object')) continue
    return typeof bot.id === 'string' && BOT_ID.test(bot.id) ? bot.id : null
  }
  return null
}

/** Each bot with the Orca it lives on and its id there; the id is null when Orca lists no such bot. */
function homesOf(hosts: HostData[], macs: ReadonlyMap<string, string>): Model['botHomes'] {
  const idOf = (name: string, mac: string) => hosts.filter((h) => h.mac === mac).map((h) => botIdOf(h, name)).find((id) => id !== null) ?? null
  return [...macs].map(([name, mac]) => ({ name, mac, id: idOf(name, mac) })).sort((a, b) => a.name.localeCompare(b.name))
}

/** Needs you items as `orca bot item list` prints them, keyed `<mac>:<number>`. */

export function normalizeItems(hosts: HostData[]): NeedsYouItem[] {
  const items: NeedsYouItem[] = []
  const seen = new Set<string>()
  for (const host of hosts)
    for (const raw of host.items) {
      const number = Number(raw.number)
      if (!Number.isFinite(number) || number <= 0) continue
      const key = `${host.mac}:${number}`
      if (seen.has(key)) continue
      seen.add(key)
      const question = obj(raw.question)
      const chat = obj(raw.chat)
      const chatId = str(chat.id)
      const bot = str(obj(raw.owner).name) ?? str(raw.bot) ?? '?'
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
        since: Number(raw.lastActivityAt) || Number(raw.updatedAt) || Number(raw.createdAt) || 0,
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

/** The reason a worker is stuck, in full and in plain words. */
export function stuckReason(kind: StuckKind, detail: string | null, subject: string): string {
  const more = detail ? `: ${sentence(detail)}` : ''
  switch (kind) {
    case 'permission':
      return `Waits for someone to answer a permission prompt${more}.`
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

const LINK_TYPES = new Set(['handoff', 'question'])

/**
 * Whether `m` is a reply to `ask`: in the thread the ask began, from another bot than the one that
 * asked (`from` is the bot, null when unknown). Orca's own note that a bot ended its turn without
 * a reply is none. The graph's unanswered questions and the metrics' first replies both use it.
 */
export function isReply(m: Pick<BotMail, 'id' | 'thread' | 'at' | 'from' | 'notice'>, ask: Pick<BotMail, 'id' | 'at' | 'from'>): boolean {
  return m.thread === ask.id && m.id !== ask.id && m.at >= ask.at && m.from !== ask.from && !m.notice
}

/** Every Orca's mail and who is who in it: `all` as each inbox has it, `msgs` one copy of each. */
function readMail(hosts: HostData[]): { dir: Directory; all: Msg[]; msgs: Msg[] } {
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
  return { dir, all, msgs: dedupe(all, dir) }
}

export function buildModel(hosts: HostData[], now: number, liveWorkspaces: LiveWorkspace[] = []): Model {
  const counts: Model['counts'] = { '24h': { all: {} }, '7d': { all: {} } }
  const bump = (bucket: Record<string, number>, type: string) => {
    bucket[type] = (bucket[type] ?? 0) + 1
  }
  const count = (mac: string, m: Msg) => {
    for (const w of Object.keys(WINDOWS) as Window[])
      if (m.at >= now - WINDOWS[w]) bump((counts[w][mac] ??= {}), m.type)
  }
  for (const host of hosts) {
    counts['24h'][host.mac] = {}
    counts['7d'][host.mac] = {}
  }
  const { dir, all, msgs } = readMail(hosts)
  for (const m of all) count(m.mac, m)
  for (const m of msgs) count('all', m)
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
    const typeCounts: Record<string, number> = {}
    for (const m of trace) {
      bump(typeCounts, m.type)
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
      counts: typeCounts,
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
    const bot = [...dir.workspaces.entries()].find(([key, ws]) => ws.path === w.path && key.startsWith(`${mac}:`))?.[1].bot ?? null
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
  const live = liveWorkersOf(hosts, dir)
  const chats = chatsAtWork(hosts, now, live.liveWorkers)
  for (const { bot, mac } of [...items, ...chats.ownChats]) {
    botNames.add(bot)
    if (!botMac.has(bot)) botMac.set(bot, mac)
  }
  traces.sort(compareTraces)
  stuck.sort((a, b) => a.since - b.since)
  links.sort((a, b) => a.at - b.at)
  return {
    generatedAt: now,
    traces,
    details,
    stuck,
    items,
    botHomes: homesOf(hosts, botMac),
    ...live,
    ...chats,
    links,
    counts,
    macs: hosts.map((h) => h.mac),
    bots: [...new Set([...botNames, ...botMac.keys()])].sort(),
    hosts: hosts.map((h) => ({
      mac: h.mac,
      local: h.local,
      ok: h.errors.length === 0,
      messages: h.messages.length,
      errors: h.errors,
      fetchedAt: h.fetchedAt,
      readAt: h.readAt ?? { mail: h.fetchedAt, items: h.fetchedAt, workers: h.fetchedAt, chats: h.fetchedAt }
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
  return { mail: mail.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id)), stuck: group(msgs).flatMap((trace) => stuckSpells(trace, dir)) }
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
function doingOf(activity: string | null): LiveWorker['doing'] {
  if (activity === 'working' || activity === 'command') return activity
  if (activity === 'done' || activity === 'idle' || activity === 'monitoring') return 'resting'
  return activity === 'blocked' || activity === 'waiting' || activity === 'permission' ? 'answer' : null
}

/**
 * Workers whose session is still open, by the bot they work for. A follow-up on another Orca has no
 * mail and no bot of its own: it works for the bot of the workers that ran in the same session or
 * workspace before it, when they all had the same one. A session counts once, for its newest work.
 */
function liveWorkersOf(hosts: HostData[], dir: Directory): Pick<Model, 'liveWorkers' | 'liveUnknown'> {
  const out = new Map<string, LiveWorker>()
  const unknown = new Map<string, Set<string>>()
  const sessions = new Set<string>()
  for (const host of hosts) {
    const placesOf = (w: Obj) => [str(w.terminal), str(w.workspace)].filter((p): p is string => p !== null)
    const served = new Map<string, string[]>()
    for (const w of host.workers) for (const p of placesOf(w)) served.set(p, [...(served.get(p) ?? []), String(w.dispatchId)])
    for (const w of host.workers) {
      const dispatchId = str(w.dispatchId)
      const state = str(w.state) ?? '?'
      if (!dispatchId || out.has(dispatchId) || ENDED.test(state)) continue
      if (str(w.liveness) !== 'live') continue
      const session = str(w.session)
      if (session !== null && sessions.has(session)) continue
      if (session !== null) sessions.add(session)
      const lane = dir.lane(`dispatch:${dispatchId}`, host.mac)
      const earlier = [...new Set(placesOf(w).flatMap((p) => served.get(p) ?? []))].filter((d) => d !== dispatchId)
      const before = new Set(earlier.map((d) => dir.lane(`dispatch:${d}`, host.mac).bot).filter((b): b is string => b !== null))
      const bot = lane.bot ?? (before.size === 1 ? [...before][0] : null)
      const workerHost = str(w.host)
      const mac = !workerHost || workerHost === 'local' ? host.mac : workerHost
      if (bot) out.set(dispatchId, { bot, mac, label: lane.label, state, dispatch: dispatchId, session, doing: doingOf(str(w.activity)), earlier })
      else unknown.set(mac, (unknown.get(mac) ?? new Set()).add(dispatchId))
    }
  }
  return { liveWorkers: [...out.values()], liveUnknown: [...unknown].map(([mac, ids]) => ({ mac, workers: ids.size })) }
}

/**
 * The chats that work right now, each session once. A worker's chat counts as that worker, wherever it
 * runs. An Orca can list the workspaces of a paired one too: then the list of the Orca the chat is on
 * decides, and the other one only while that list is not known. A chat that waits for an answer or a
 * permission (`waiting`, `blocked`) does not work, and neither does one that is only open (`done`).
 */
function chatsAtWork(hosts: HostData[], now: number, workers: readonly LiveWorker[]): Pick<Model, 'ownChats' | 'otherChats' | 'workingBots'> {
  const isHere = (hostId: string | null) => hostId === null || hostId === 'local' || hostId.startsWith('ssh:')
  const rows = hosts
    .filter((h) => now - (h.readAt ? (h.readAt.chats ?? -Infinity) : h.fetchedAt) <= CHATS_FOR)
    .flatMap((h) => h.worktrees.map((w) => ({ w, here: isHere(str(w.hostId)), mac: isHere(str(w.hostId)) ? h.mac : hostLabel(str(w.hostId), hosts) })))
  const live = new Set(workers.map((w) => w.session))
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
      if (!bot || str(a.state) !== 'working') continue
      working.add(bot)
      if (session !== null && live.has(session)) continue
      const title = str(obj(a.activity).title)
      if (w.botHome === true) own.push({ bot, mac, title: title && clip(title), since: Number(a.stateStartedAt) || null })
      else others.set(bot, (others.get(bot) ?? 0) + 1)
    }
  }
  return {
    ownChats: own.sort((a, b) => (a.since ?? Infinity) - (b.since ?? Infinity) || a.bot.localeCompare(b.bot)),
    otherChats: [...others].map(([bot, chats]) => ({ bot, chats })).sort((a, b) => a.bot.localeCompare(b.bot)),
    workingBots: [...working].sort()
  }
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
