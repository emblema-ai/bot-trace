// What each open worker does right now, and whom it waits for while it stands still: the rules behind the Timeline
// tab (timeline.ts keeps what they say, minute by minute) and behind the longest waits in the text for a bot (now.ts).
//   At work            Its chat works: it writes, thinks or runs something short, or a helper of it does.
//   A command runs     It rests while a command of its own still runs, or a tool was started 3 minutes ago or more and
//                      nothing has changed since. Orca keeps the name of the last tool also after it has ended, so in
//                      the first 3 minutes the two cannot be told apart.
//   It stands still    Its chat rests. A worker goes on only when a message comes, a prompt is answered, its limit
//                      lifts or its command ends, so what Orca has of these says who has the next move. It does not
//                      say why that takes long.
// Nothing here guesses: what cannot be told is `unknown`. No command is kept, not even how it begins, as it can hold a
// password or a key: see `safeWords`. Pure.
import { ENDED, parseHandle, parseTime, type HostData, type Model, type Msg, type OpenWorker, type WorkItem, type WorkLists } from './model'

/** What a worker does. After the first two it stands still, and this is what for:
 *  `prompt`       somebody has to answer a prompt in its chat
 *  `item`         its item is in Needs you
 *  `limit`        its account has reached its limit
 *  `asked`        its bot has not answered its question, or its call for help
 *  `wrote`        it wrote to its bot last
 *  `unread`       the same, and its bot has not read that yet
 *  `note`         the same, but as a note, which does not wake a bot: perhaps nobody will go on
 *  `stopped`      it ended its turn without a report
 *  `error`        it stopped on an error
 *  `undelivered`  a message for it is there, but it has not begun to work on it
 *  `unknown`      nothing says it
 * They are stored by their place in this list, so a new one goes to the end. */
export const WHATS = ['work', 'command', 'prompt', 'item', 'limit', 'asked', 'wrote', 'unread', 'note', 'stopped', 'error', 'undelivered', 'unknown'] as const
export type What = (typeof WHATS)[number]

export const standsStill = (what: What): what is Why => what !== 'work' && what !== 'command'
export const waitsForYou = (what: What): boolean => what === 'prompt' || what === 'item'
/** Its bot could go on with it. That of a note is not woken by it, so what that bot does stands beside it too. */
export const waitsForBot = (what: What): boolean => ['asked', 'wrote', 'unread', 'note', 'stopped', 'error'].includes(what)

/** Whom a worker waits for: the lines on top of the tab. */
export const GROUPS = { bot: 'Its bot', you: 'You', nobody: 'Perhaps nobody', limit: 'A limit', unknown: 'Not known' } as const
export type Group = keyof typeof GROUPS
export type Why = Exclude<What, 'work' | 'command'>

/** Each reason by whom it waits for, and in the words inside that line, of a bar, and of a sentence. */
export const WHY: Record<Why, { group: Group; label: string; short: string; says: string }> = {
  prompt: { group: 'you', label: 'A prompt in the chat to answer', short: 'you', says: 'a prompt in its chat waits for an answer' },
  item: { group: 'you', label: 'The item is in Needs you', short: 'you', says: 'its item is in Needs you' },
  limit: { group: 'limit', label: 'The account has reached its limit', short: 'the limit', says: 'its account has reached its limit' },
  asked: { group: 'bot', label: 'A question without an answer', short: 'its bot', says: 'it asked its bot, without an answer yet' },
  wrote: { group: 'bot', label: 'The worker wrote to it last', short: 'its bot', says: 'it wrote to its bot last' },
  unread: { group: 'bot', label: "It has not read the worker's message", short: 'its bot', says: 'its bot has not read its message yet' },
  note: { group: 'nobody', label: 'The worker only sent a note', short: 'a note', says: 'it only sent its bot a note, which wakes no bot, so perhaps nobody goes on' },
  stopped: { group: 'bot', label: 'The worker stopped without a report', short: 'its bot', says: 'it stopped without a report to its bot' },
  error: { group: 'bot', label: 'The worker stopped on an error', short: 'its bot', says: 'it stopped on an error' },
  undelivered: { group: 'nobody', label: 'A message the worker has not begun with', short: 'a message', says: 'a message for it is there, but it has not begun with it' },
  unknown: { group: 'unknown', label: "Nothing in Orca's data says it", short: 'not known', says: 'why is not known' }
}

/** So long nothing may change before a tool that was started counts as a command that runs. */
export const COMMAND_FROM = 3 * 60_000
/** A message that came later than this may still be on its way to the worker. */
const ON_ITS_WAY = 2 * 60_000
/** The clocks of two computers differ, and measuring by how much takes a moment itself. */
const CLOCK_OFF_FROM = 30_000

export type WorkerNow = {
  dispatch: string
  /** Its chat, which stays the same over all its follow-ups; the worker, where no chat is known. */
  key: string
  bot: string | null
  /** Where it runs. */
  mac: string
  title: string | null
  item: Pick<WorkItem, 'key' | 'number' | 'title'> | null
  /** How many more items it is linked to. */
  more: number
  /** When it got this piece of work; a follow-up has its own. Null: not known. */
  began: number | null
  /** Null: Orca does not say what it does. */
  what: What | null
  /** Since when it works, runs the command or stands still. Null: not known. */
  since: number | null
  /** When the reason began, where it is later than `since`. Null: with `since`, or not known. */
  from: number | null
  /** What the worker calls its command, or the kind of tool. */
  words: string | null
  tool: string | null
  /** When its limit lifts. */
  until: number | null
  /** What is true beside it, and no reason: what the chats of its bot do (null: not known), whether that bot is paused in
   * Orca, whether another worker of its item is at work, and whether the checks of its pull request run. */
  bots: 'work' | 'rest' | null
  paused: boolean
  peer: boolean
  checks: boolean
}

type Obj = Record<string, unknown>
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)) : [])
const obj = (v: unknown): Obj => objs([v])[0] ?? {}
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const time = (v: unknown): number | null => (typeof v === 'number' && v > 0 ? v : parseTime(v) || null)

// ---------------------------------------------------------------------------------------------
// Words that may be kept

const WORDS_MAX = 80
/** Letters, with a hyphen or an apostrophe inside. A key or a password has other characters too, or no end. */
const WORD = /^[\p{L}\p{M}]{1,20}(?:['’-][\p{L}\p{M}]{1,20}){0,3}$/u
const NUMBER = /^#?\d{1,6}(?:\.\d{1,4}){0,3}%?$/
/** A sentence begins with a capital and goes on in small letters, or is in a script that has none. */
const FIRST = /^(?:\p{Lu}\p{Ll}+|\p{Lo}[\p{L}\p{M}]*)$/u

/**
 * What a worker calls its command, such as "Run every test", if it is a plain sentence, and else null. Orca puts the
 * command itself there when the worker gave it no name, and a command can hold a password. So this lets through words and
 * numbers only: no path, no option, no sign of a shell, nothing that mixes letters and digits.
 */
export function safeWords(value: unknown): string | null {
  const said = text(value)
  if (said === null || said.length > 120 || /[\n\r\t]/.test(said)) return null
  const words = said.split(/ +/).map((w) => w.replace(/^["'“‘(]+/, '').replace(/[.,:!?)"'”’…]+$/, ''))
  const spaced = words.length >= 2 || (/^\p{Lo}{4,}$/u.test(words[0]))
  if (!spaced || !FIRST.test(words[0]) || !words.every((w) => WORD.test(w) || NUMBER.test(w))) return null
  return said.length > WORDS_MAX ? `${said.slice(0, WORDS_MAX).replace(/ \S*$/, '')}…` : said
}

/** The kind of tool, by the name the agent has for it. */
const toolName = (value: unknown): string | null => (/^[A-Za-z]\w{1,59}$/.test(text(value) ?? '') ? text(value) : null)

// ---------------------------------------------------------------------------------------------
// The rules

/** A time that an Orca printed, by this computer's clock. */
export function clockOf(hosts: readonly HostData[]): (mac: string, at: number) => number {
  const behind = new Map(hosts.map((h) => [h.mac, Math.abs(h.clockBehind ?? 0) > CLOCK_OFF_FROM ? (h.clockBehind as number) : 0]))
  return (mac, at) => at + (behind.get(mac) ?? 0)
}

const idOf = (handle: string, mac: string): string | null => {
  const { kind, id } = parseHandle(handle, mac)
  return kind === 'worker' || kind === 'dispatch' || kind === 'session' ? id : null
}

/** The mail of a worker, the oldest first: by its dispatch, and by its terminal, which its follow-ups keep. */
function mailByWorker(msgs: readonly Msg[]): (w: OpenWorker) => { m: Msg; own: boolean }[] {
  const by = new Map<string, Msg[]>()
  for (const m of msgs) {
    if (m.notice || parseHandle(m.from, m.mac).kind === 'items') continue
    for (const id of new Set([m.dispatch, idOf(m.from, m.mac), idOf(m.to, m.mac)])) if (id !== null) by.set(id, [...(by.get(id) ?? []), m])
  }
  return (w) => {
    const ids = new Set([w.dispatch, w.terminal && idOf(w.terminal, w.on)].filter((id): id is string => !!id))
    return [...new Set([...ids].flatMap((id) => by.get(id) ?? []))].sort((a, b) => a.at - b.at || a.seq - b.seq).map((m) => ({ m, own: ids.has(idOf(m.from, m.mac) ?? '') }))
  }
}

/** Whether a bot has read a message: a copy that says so is enough, but that it has not is known only from the Orca the bot
 * lives on, as another one keeps a copy that nobody reads. */
function readState(hosts: readonly HostData[], id: string, botMac: string | null): boolean | null {
  let unread = false
  for (const h of hosts) {
    const copy = h.messages.find((raw) => raw.id === id)
    if (!copy) continue
    if (copy.read === 1 || copy.read === true) return true
    if (h.mac === botMac && (copy.read === 0 || copy.read === false)) unread = true
  }
  return unread ? false : null
}

type Reason = Pick<WorkerNow, 'from' | 'until'> & { what: What }

/** Whom a worker waits for that stands still since `since`. */
function reasonOf(w: OpenWorker, mail: { m: Msg; own: boolean }[], since: number | null, now: number, clock: (mac: string, at: number) => number, isRead: (id: string) => boolean | null): Reason {
  const as = (what: What, from: number | null = null, until: number | null = null): Reason => ({ what, from, until })
  const known = mail.filter(({ m, own }) => own || now - clock(m.mac, m.at) >= ON_ITS_WAY)
  const last = known.at(-1)
  const trouble = last?.m.type === 'escalation' ? last.m.escalationKind : null
  if (w.doing === 'answer' || (trouble === 'permission' && last?.m.approvalState !== 'answered')) return as('prompt')
  if (trouble === 'usage-limit') return as('limit', null, last?.m.resetsAt ? clock(last.m.mac, last.m.resetsAt) : null)
  const item = w.items.find((i) => i.status === 'needs_you')
  if (item) return as('item', clock(item.mac, item.changedAt))
  if (!last) return as('unknown')
  // A message that comes back answers a question, whatever thread it is in.
  const back = [...known].reverse().findIndex(({ m, own }) => !own || m.type === 'question' || m.type === 'escalation')
  const asked = back < 0 ? undefined : known.at(-1 - back)
  if (asked?.own && asked.m.type === 'question') return as('asked')
  if (trouble === 'stopped') return as('stopped')
  if (trouble === 'error') return as('error')
  if (trouble === 'mail') return as('undelivered', clock(last.m.mac, last.m.at))
  if (trouble !== null) return as('asked')
  if (last.own) {
    // Orca wakes a bot for every kind of mail but a status, and for that only as an answer in a thread.
    if (last.m.type === 'status' && (last.m.thread === null || last.m.thread === last.m.id)) return as('note')
    return as(isRead(last.m.id) === false ? 'unread' : 'wrote')
  }
  const came = clock(last.m.mac, last.m.at)
  return since !== null && came > since ? as('undelivered', came) : as('stopped')
}

/** What a worker does now, but for the reason why it stands still. */
function stateOf(w: OpenWorker, now: number, clock: (mac: string, at: number) => number): Pick<WorkerNow, 'since' | 'words' | 'tool'> & { what: 'work' | 'command' | 'still' | null } {
  const at = (v: unknown) => (typeof v === 'number' && v > 0 ? Math.min(now, clock(w.on, v)) : null)
  const since = at(w.since)
  const chat = w.chat ?? {}
  const own = objs(chat.children).filter((c) => c.kind === 'command' && c.state === 'working')
  if (w.doing === 'command' || (w.doing === 'working' && obj(chat.mainAgent).state === 'done' && (own.length > 0 || w.ownCommand)))
    return { what: 'command', since, words: own.map((c) => safeWords(c.description)).find((s) => s !== null) ?? null, tool: null }
  if (w.doing === 'working') {
    const tool = toolName(chat.toolName)
    const changed = at(chat.updatedAt)
    if (tool !== null && changed !== null && now - changed >= COMMAND_FROM) return { what: 'command', since: Math.max(changed, since ?? changed), words: null, tool }
    return { what: 'work', since, words: null, tool: null }
  }
  return { what: w.doing === null ? null : 'still', since, words: null, tool: null }
}

/** What an item's links and its bot's list of work say of a worker. */
type Known = { titles: string[]; starts: number[]; ends: { at: number | null; how: End }[]; pr: Pr | null; item: WorkItem | null; more: number; bot: string | null }
type Pr = { number: number; state: string | null; checks: string | null }
export type End = 'done' | 'failed' | 'closed'

const prOf = (v: unknown): Pr | null => {
  const pr = obj(v)
  return typeof pr.number === 'number' ? { number: pr.number, state: text(pr.state)?.toLowerCase() ?? null, checks: text(pr.checks) } : null
}
const endOf = (state: unknown): End | null => {
  const s = text(state) ?? ''
  if (s === 'completed' || s === 'succeeded') return 'done'
  return s === 'failed' ? 'failed' : ENDED.test(s) || s === 'missing' ? 'closed' : null
}

export function knownWork(hosts: readonly HostData[], m: Pick<Model, 'openItems' | 'msgs'>, work: WorkLists): Map<string, Known> {
  const clock = clockOf(hosts)
  const out = new Map<string, Known>()
  const of = (id: string): Known => {
    const known = out.get(id) ?? { titles: [], starts: [], ends: [], pr: null, item: null, more: 0, bot: null }
    out.set(id, known)
    return known
  }
  const items = new Map(m.openItems.map((i) => [i.key, i]))
  for (const { mac, items: rows } of hosts)
    for (const raw of rows) {
      const item = items.get(`${mac}:${Number(raw.number)}`)
      for (const l of objs(raw.links)) {
        const ref = text(l.ref)
        if (l.kind !== 'dispatch' || ref === null || !item) continue
        // The start is that of the first round, the title, the end and the pull request are those of the last.
        const newest = text(l.latest) ?? ref
        const [start, end] = [time(l.startedAt), endOf(l.state)]
        if (start !== null) of(ref).starts.push(clock(mac, start))
        for (const known of new Set([of(ref), of(newest)])) {
          if (known.item) known.more++
          else Object.assign(known, { item, bot: item.bot })
          known.titles.push(...[text(l.title)].filter((t) => t !== null))
        }
        const settled = time(l.settledAt)
        if (end !== null) of(newest).ends.push({ at: settled && clock(mac, settled), how: end })
        of(newest).pr ??= prOf(l.pr)
      }
    }
  for (const [bot, { rows }] of work)
    for (const row of rows) {
      const id = text(row.dispatchId)
      if (id === null) continue
      const known = of(id)
      known.bot = bot
      known.titles.unshift(...[text(row.title)].filter((t) => t !== null))
      const [start, end] = [time(row.startedAt), endOf(row.state)]
      if (start !== null) known.starts.push(start)
      if (end !== null) known.ends.push({ at: null, how: end })
      known.pr = prOf(row.pr) ?? known.pr
    }
  for (const { mac, starts } of hosts) for (const [id, { at }] of starts ?? []) if (at !== null) of(id).starts.push(clock(mac, at))
  // Its report says when it ended, and how.
  for (const msg of m.msgs) if (msg.type === 'worker_done' && msg.dispatch !== null) of(msg.dispatch).ends.unshift({ at: clock(msg.mac, msg.at), how: msg.outcome === 'failed' ? 'failed' : 'done' })
  return out
}

/** Every open worker that is not done, with what it does now. */
export function workersNow(hosts: readonly HostData[], m: Model, work: WorkLists, now: number, known = knownWork(hosts, m, work)): WorkerNow[] {
  const clock = clockOf(hosts)
  const mailOf = mailByWorker(m.msgs)
  const homes = new Map(m.botHomes.map((b) => [b.name, b.mac]))
  const paused = new Set(m.botHomes.filter((b) => b.paused).map((b) => b.name))
  const reached = new Set(hosts.filter((h) => !h.unreached).map((h) => h.mac))
  const states = new Map(m.openWorkers.map((w) => [w.dispatch, stateOf(w, now, clock)]))
  const atWork = (w: OpenWorker) => ['work', 'command'].includes(states.get(w.dispatch)?.what ?? '')
  const botDoes = (bot: string | null): WorkerNow['bots'] => {
    const chats = m.chatStates.filter((c) => c.kind === 'chat' && c.bot === bot && reached.has(c.mac))
    return bot === null || chats.length === 0 ? null : chats.some((c) => c.works) ? 'work' : 'rest'
  }
  return m.openWorkers.map((w): WorkerNow => {
    const of = known.get(w.dispatch)
    const { what: state, since, words, tool } = states.get(w.dispatch)!
    const home = homes.get(w.bot ?? '') ?? null
    const reason = state === 'still' ? reasonOf(w, mailOf(w), since, now, clock, (id) => readState(hosts, id, home)) : { what: state, from: null, until: null }
    const [first, ...others] = w.items
    const starts = of?.starts ?? []
    return {
      dispatch: w.dispatch,
      key: w.session ?? w.dispatch,
      bot: w.bot,
      mac: w.mac,
      title: of?.titles[0] ?? null,
      item: first ? { key: first.key, number: first.number, title: first.title } : null,
      more: others.length,
      began: starts.length > 0 ? Math.min(now, ...starts) : w.began === null ? null : Math.min(now, clock(w.on, w.began)),
      ...reason,
      since,
      words,
      tool,
      bots: botDoes(w.bot),
      paused: w.bot !== null && paused.has(w.bot),
      peer: m.openWorkers.some((o) => o !== w && atWork(o) && o.items.some((i) => w.items.includes(i))),
      checks: of?.pr?.checks === 'pending' && of.pr.state !== 'merged' && of.pr.state !== 'closed'
    }
  })
}

/** How many workers are done while their chat is still open, by the Orca they run on. */
export function doneButOpen(hosts: readonly HostData[]): { mac: string; workers: number }[] {
  return hosts
    .filter((h) => !h.unreached)
    .map((h) => ({ mac: h.mac, workers: h.workers.filter((w) => text(w.server) === null && w.liveness === 'live' && ENDED.test(text(w.state) ?? '')).length }))
    .filter((d) => d.workers > 0)
}
