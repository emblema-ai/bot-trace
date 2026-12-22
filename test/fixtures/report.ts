// Made-up mail and items for the metrics report, and a stand-in for the `orca` CLI that serves
// them. Every name, subject and id is invented. The comments say what each row must count as; the
// totals are worked out from them by hand in tools/metrics.test.ts.
//
// Now is Tuesday 15 December 2026, 12:00 UTC, 13:00 in Rome (UTC+1). With 7 days, this period
// begins on 8 December at 12:00 UTC and the one before on 1 December at 12:00 UTC.
import type { Runner } from '../../src/cli'

type Row = Record<string, unknown>
export const NOW = Date.parse('2026-12-15T12:00:00Z')
export const ZONE = 'Europe/Rome'
/** In every message body, description and comment: it must never reach a report. */
export const SECRET = 'SECRET-TEXT'

const at = (time: string) => Date.parse(`2026-${time}:00Z`)
const chat = (id: string) => `orca_session_id:sess-${id}`

let sequence = 0
function mail(id: string, time: string, type: string, from: string, to: string, subject: string, more: { thread?: string; run?: string; payload?: Row } = {}): Row {
  return {
    id, type, subject, body: SECRET, from_handle: from, to_handle: to, thread_id: more.thread ?? null, run_id: more.run ?? null,
    sequence: ++sequence, created_at: `2026-${time}:00Z`, payload: more.payload ? JSON.stringify(more.payload) : null
  }
}
const asks = (bot: string) => ({ payload: { botRequest: { from: bot } } })
const answers = (thread: string, bot: string) => ({ thread, payload: { botAnswer: { from: bot } } })

/** Stopped, and nothing since: still stuck. A worker's mail can be in both inboxes: one time. */
const stopped = mail('m24', '12-14T10:00', 'escalation', 'structworker_three', 'run:run_rel', 'Worker stopped without reporting', { run: 'run_rel', payload: { dispatchId: 'ctx_three' } })

const boxMail = [
  // This period: a question with its first reply after 4 min, and a second reply that must not count.
  mail('m1', '12-10T10:00', 'question', chat('release'), chat('docs'), 'Is the changelog final?', asks('Release Desk')),
  mail('m2', '12-10T10:04', 'status', chat('docs'), chat('release'), 'Re: Is the changelog final?', answers('m1', 'Docs Bot')),
  mail('m3', '12-10T11:00', 'status', chat('docs'), chat('release'), 'Re: Is the changelog final?', answers('m1', 'Docs Bot')),
  // This period: Orca's automatic notice after 1 min is no reply; the real one came after 10 min.
  mail('m4', '12-11T10:00', 'question', chat('release'), chat('docs'), 'Which version do the docs name?', asks('Release Desk')),
  mail('m5', '12-11T10:01', 'status', chat('docs'), chat('release'), 'Docs Bot ended its turn without a reply', { thread: 'm4', payload: { botRequestNotice: 'm4' } }),
  mail('m6', '12-11T10:10', 'status', chat('docs'), chat('release'), 'Re: Which version do the docs name?', answers('m4', 'Docs Bot')),
  // This period: only the asker wrote again, so there is no reply.
  mail('m7', '12-12T09:00', 'question', chat('release'), chat('docs'), 'Can the release notes ship today?', asks('Release Desk')),
  mail('m8', '12-12T09:02', 'status', chat('release'), chat('docs'), 'Re: Can the release notes ship today?', { thread: 'm7' }),
  // This period: a handoff the other way, first reply after 2 h.
  mail('m9', '12-13T09:00', 'handoff', chat('docs'), chat('release'), 'Publish the docs with the release', asks('Docs Bot')),
  mail('m10', '12-13T11:00', 'status', chat('release'), chat('docs'), 'Re: Publish the docs with the release', answers('m9', 'Release Desk')),
  // The period before: asked a minute before this period began, answered in it, after 2 min.
  mail('m11', '12-08T11:59', 'question', chat('release'), chat('docs'), 'Who reviews the guide?', asks('Release Desk')),
  mail('m12', '12-08T12:01', 'status', chat('docs'), chat('release'), 'Re: Who reviews the guide?', answers('m11', 'Docs Bot')),
  // The period before: a handoff nobody replied to.
  mail('m13', '12-03T09:00', 'handoff', chat('tests'), chat('docs'), 'Document the test runner', asks('Test Bench')),
  // Before both periods: counts nowhere, but names the bot behind run_box, by the reply Laptop holds.
  mail('m14', '12-01T08:00', 'question', `${chat('design')} on Laptop`, 'run:run_box', 'Where do the icons live?', asks('Design Desk on Laptop')),
  // This period: to that mailbox, so to Docs Bot, without a reply.
  mail('m15', '12-09T10:00', 'handoff', chat('tests'), 'run:run_box', 'The search tests changed', asks('Test Bench')),
  // This period: to a chat no bot is known for.
  mail('m16', '12-12T10:00', 'handoff', chat('tests'), chat('gone'), 'Look at the slow test', asks('Test Bench')),
  // Release Desk's own work: it briefs a worker in Test Bench's workspace, and the worker asks back.
  mail('m17', '12-10T12:00', 'handoff', chat('release'), 'dispatch:ctx_one', 'Build the release', { run: 'run_rel', payload: { dispatchId: 'ctx_one' } }),
  mail('m18', '12-10T12:05', 'question', 'dispatch:ctx_one', 'run:run_rel', 'Which branch?', { run: 'run_rel', payload: { dispatchId: 'ctx_one' } }),
  // That worker waits for permission, and moves on after 6 min.
  mail('m19', '12-10T13:00', 'escalation', 'structworker_one', 'run:run_rel', 'Worker is waiting for permission', { run: 'run_rel', payload: { dispatchId: 'ctx_one' } }),
  mail('m20', '12-10T13:06', 'status', 'run:run_rel', 'dispatch:ctx_one', 'Go on', { run: 'run_rel', payload: { dispatchId: 'ctx_one' } }),
  // A usage limit and its reminder are one time stuck: 4 h until the worker writes again.
  mail('m21', '12-11T08:00', 'escalation', 'structworker_two', 'run:run_rel', 'Worker hit its usage limit', { run: 'run_rel', payload: { dispatchId: 'ctx_two', failureKind: 'usageLimitReached' } }),
  mail('m22', '12-11T09:00', 'escalation', 'structworker_two', 'run:run_rel', 'Worker is still on its usage limit', { run: 'run_rel', payload: { dispatchId: 'ctx_two', failureKind: 'usageLimitReached' } }),
  mail('m23', '12-11T12:00', 'status', 'structworker_two', 'run:run_rel', 'Back at work', { run: 'run_rel', payload: { dispatchId: 'ctx_two' } }),
  stopped,
  // The period before: it waited for permission, and Orca lists it as stopped.
  mail('m25', '12-05T10:00', 'escalation', 'structworker_four', 'run:run_rel', 'Worker is waiting for permission', { run: 'run_rel', payload: { dispatchId: 'ctx_four' } }),
  // This period: a handoff from a bot on the other Orca, whose inbox has the reply, after 30 min.
  mail('m30', '12-14T08:00', 'handoff', `${chat('design')} on Laptop`, chat('docs'), 'New icons for the docs', asks('Design Desk on Laptop'))
]

const laptopMail = [
  stopped,
  mail('m31', '12-14T08:30', 'status', `${chat('docs')} on Build Box`, chat('design'), 'Re: New icons for the docs', answers('m30', 'Docs Bot on Build Box')),
  mail('m32', '12-01T08:05', 'status', 'orca_session_id:sess-olddocs on Build Box', chat('design'), 'Re: Where do the icons live?', answers('m14', 'Docs Bot on Build Box'))
]

type Event = { id: string; kind: string; actor: Row; data: Row; at: number }
type Item = { number: number; owner: string; title: string; events: Event[] } & Record<'createdAt' | 'updatedAt', number> & { status: string; closedAt: number | null }

/** An item from its events: [time, who, what]. `ask`, `answer`, a status, or `comment`. */
function item(number: number, owner: string, title: string, steps: [time: string, by: 'owner' | 'bot', what: string][]): Item {
  let status = 'planned'
  let closedAt: number | null = null
  const events = steps.map(([time, by, what], i): Event => {
    const base = { id: `e${number}_${i + 1}`, actor: { kind: by }, at: at(time) }
    if (i === 0) return { ...base, kind: 'made', data: { status, title, description: SECRET } }
    if (what === 'comment') return { ...base, kind: 'commented', data: { text: SECRET } }
    const from = status
    status = what === 'ask' ? 'needs_you' : what === 'answer' ? 'in_progress' : what
    closedAt = status === 'done' || status === 'canceled' ? at(time) : null
    return { ...base, kind: 'status', data: { from, to: status, ...(what === 'answer' ? { cause: 'answer' } : {}), text: SECRET } }
  })
  return { number, owner, title, events, status, createdAt: events[0].at, updatedAt: events[events.length - 1].at, closedAt }
}
const comments = (time: string, n: number): [string, 'bot', string][] => Array.from({ length: n }, () => [time, 'bot', 'comment'])

const boxItems = [
  // 73 events, over two pages. Asked by day, asked again, answered 60 min after the first ask: the
  // ask is on the first page, the answer on the second. Then asked at 23:30 in Rome, 510 min.
  item(41, 'Release Desk', 'Ship the release', [
    ['12-01T09:00', 'bot', 'made'], ['12-01T10:00', 'bot', 'in_progress'], ...comments('12-02T10:00', 26),
    ['12-09T10:00', 'bot', 'ask'], ...comments('12-09T10:10', 20), ['12-09T10:30', 'bot', 'ask'], ...comments('12-09T10:40', 20), ['12-09T11:00', 'owner', 'answer'],
    ['12-10T22:30', 'bot', 'ask'], ['12-11T07:00', 'owner', 'answer']
  ]),
  // Asked before this period began and answered in it: the period before, 120 min.
  item(42, 'Docs Bot', 'Choose a theme', [['12-07T09:00', 'bot', 'made'], ['12-08T11:00', 'bot', 'ask'], ['12-08T13:00', 'owner', 'answer']]),
  // The bot took its question back. Opened and closed in this period.
  item(43, 'Docs Bot', 'Fix the search box', [['12-11T09:00', 'bot', 'made'], ['12-12T09:00', 'bot', 'ask'], ['12-12T09:20', 'bot', 'in_progress'], ['12-13T09:00', 'bot', 'done']]),
  // The owner closed it instead of answering.
  item(44, 'Docs Bot', 'Rename the guide', [['12-12T09:00', 'bot', 'made'], ['12-13T09:00', 'bot', 'ask'], ['12-13T10:00', 'owner', 'canceled']]),
  // Still waits on the owner: a day so far.
  item(45, 'Test Bench', 'Drop the old browsers', [['12-14T09:00', 'bot', 'made'], ['12-14T12:00', 'bot', 'ask']]),
  // Open, unchanged for 13 days.
  item(46, 'Test Bench', 'Speed up the suite', [['12-02T10:00', 'bot', 'made']]),
  // Untouched since before both periods: their histories are not needed. One is open for 15 days.
  item(47, 'Test Bench', 'Move the fixtures', [['11-20T10:00', 'bot', 'made'], ['11-25T10:00', 'bot', 'done']]),
  item(48, 'Release Desk', 'Automate the tags', [['11-30T10:00', 'bot', 'made']]),
  // Closed in the period before.
  item(49, 'Release Desk', 'Sign the builds', [['11-30T10:00', 'bot', 'made'], ['12-05T10:00', 'bot', 'done']])
]
/** Asked and answered by day, 20 min. Item numbers count per Orca, so this 41 is another item. */
const laptopItems = [item(41, 'Design Desk', 'Pick the icon set', [['12-09T07:00', 'bot', 'made'], ['12-09T08:00', 'bot', 'ask'], ['12-09T08:20', 'owner', 'answer']])]

const home = (name: string, id: string): Row => ({ displayName: name, path: `/w/${id}`, bot: name, botHome: true, agents: [{ orcaSessionId: `sess-${id}`, state: 'done' }] })
const worker = (id: string, path: string, state: string): Row => ({ dispatchId: `ctx_${id}`, terminal: `structworker_${id}`, workspace: `app::${path}`, host: 'local', state })

type Orca = { messages: Row[]; runs: Row[]; workers: Row[]; worktrees: Row[]; bots: Row[]; items: Item[] }
const box: Orca = {
  messages: boxMail,
  runs: [{ id: 'run_rel', objective: 'The release' }, { id: 'run_box', objective: 'Docs' }],
  workers: [worker('one', '/w/tests-run', 'succeeded'), worker('two', '/w/release', 'ready'), worker('three', '/w/release', 'ready'), worker('four', '/w/release', 'stopped')],
  worktrees: [home('Release Desk', 'release'), home('Docs Bot', 'docs'), home('Test Bench', 'tests'), { displayName: 'Tests run', path: '/w/tests-run', bot: 'Test Bench', botHome: false, agents: [] }],
  bots: ['Release Desk', 'Docs Bot', 'Test Bench'].map((name) => ({ id: name, name })),
  items: boxItems
}
const laptop: Orca = {
  messages: laptopMail, runs: [], workers: [], worktrees: [home('Design Desk', 'design')],
  // This Orca's list also names its paired server's bots.
  bots: [{ id: 'design', name: 'Design Desk' }, { id: 'docs', name: 'Docs Bot', server: { id: 'env-box' } }],
  items: laptopItems
}

/** Lists come in pages of 3 here, an item's events in pages of 50 as in Orca. */
const LIST_PAGE = 3
const EVENT_PAGE = 50
const page = <T>(rows: T[], start: number, size: number, cursor: (last: T, next: number) => string) => ({
  rows: rows.slice(start, start + size),
  nextCursor: start + size < rows.length ? cursor(rows[start + size - 1], start + size) : null
})

export type FakeOptions = {
  /** A second paired server, Spare Box, that never answers. */
  spare?: boolean
  /** Throw here to make a command fail; `tries` counts how often this same one has run. */
  fail?: (args: readonly string[], tries: number) => void
}

/** The CLI as `execRunner` runs it: prints `{ ok, result }` or fails. `calls` keeps what it was asked. */
export function fakeOrca(options: FakeOptions = {}): { run: Runner; calls: string[][] } {
  const calls: string[][] = []
  const run: Runner = async (args) => {
    calls.push([...args])
    const command = args.join(' ')
    options.fail?.(args, calls.filter((c) => c.join(' ') === command).length)
    const value = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null)
    const answer = (result: Row) => JSON.stringify({ ok: true, result })
    if (command.startsWith('environment list'))
      return answer({ environments: [{ id: 'env-box', name: 'Build Box' }, ...(options.spare ? [{ id: 'env-spare', name: 'Spare Box' }] : [])] })
    if (value('--environment') === 'env-spare') throw new Error('Spare Box did not answer')
    const orca = value('--environment') === 'env-box' ? box : laptop
    const listed = (key: string, rows: Row[]) => {
      const { rows: some, nextCursor } = page(rows, Number(value('--cursor') ?? 0), LIST_PAGE, (_, next) => String(next))
      return answer({ [key]: some, nextCursor })
    }
    const row = ({ events: _, owner, ...rest }: Item): Row => ({ ...rest, owner: { name: owner }, description: SECRET })
    if (command.startsWith('orchestration inbox')) return answer({ messages: [...orca.messages].reverse() })
    if (command.startsWith('orchestration run-list')) return listed('runs', orca.runs)
    if (command.startsWith('orchestration worker-list')) return listed('workers', orca.workers)
    if (command.startsWith('worktree ps')) return answer({ worktrees: orca.worktrees })
    if (command.startsWith('bot list')) return answer({ bots: orca.bots })
    if (command.startsWith('bot item list')) return listed('items', orca.items.filter((i) => i.owner === value('--bot')).map(row))
    if (command.startsWith('bot item show')) {
      const found = orca.items.find((i) => String(i.number) === args[4])
      if (!found) throw new Error(`no item ${args[4]}`)
      const after = value('--after')
      const { rows, nextCursor } = page(found.events, after ? found.events.findIndex((e) => e.id === after) + 1 : 0, EVENT_PAGE, (last) => last.id)
      return answer({ item: row(found), events: rows, nextCursor })
    }
    throw new Error(`the stand-in does not know: ${command}`)
  }
  return { run, calls }
}
