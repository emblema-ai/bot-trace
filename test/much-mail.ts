// Made-up mail from this Orca and four servers whose inboxes are all full, for what must not stop when there is a
// lot: over 5,000 traces, over 5,000 messages between bots, and how busy each computer was in the last 5 hours.
import type { Runner } from '../src/cli'

export const MUCH_NOW = Date.parse('2026-12-14T16:00:00Z')
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
export const LAPTOP = 'Laptop'
export const SERVERS = ['Build Box', 'Spare Box', 'Attic Box', 'Studio Box']
const BOTS = ['Release Desk', 'Test Bench', 'Docs Bot', 'Infra Keeper', 'Support Desk', 'Roadmap Bot', 'Style Guide', 'Data Loader']
const SUBJECTS = ['Which day suits the release?', 'Please check the price page', '« vérifié » データ移行 🚀', 'The nightly import ran twice, "why" is not known']

type Row = Record<string, unknown>
const idOf = (server: string) => `env-${server.toLowerCase().replace(' ', '-')}`
const iso = (at: number) => new Date(at).toISOString().replace(/\.\d{3}Z$/, 'Z')

/** One Orca: `pieces` pieces of work over the last 6 days, each a question or handoff to another bot and its reply. */
function orca(index: number, pieces: number): Record<string, Row[]> {
  const bots = BOTS.map((name) => ({ name: `${name} ${index + 1}`, chat: `sess-${index}-${name.toLowerCase().replace(' ', '-')}` }))
  const messages = Array.from({ length: pieces }, (_, i): Row[] => {
    const from = bots[i % bots.length]
    const to = bots[(i + 1 + (i % 5)) % bots.length]
    const at = MUCH_NOW - 5 * MINUTE - ((pieces - i) * 6 * DAY) / pieces
    const id = `msg_${index}_${i}`
    const mail = (more: Row): Row => ({ id, run_id: null, thread_id: null, priority: 'normal', body: '', payload: null, sequence: 2 * i, from_handle: `orca_session_id:${from.chat}`, to_handle: `orca_session_id:${to.chat}`, ...more })
    return [
      mail({ type: i % 3 ? 'handoff' : 'question', created_at: iso(at), subject: `Item ${(index + 1) * 10_000 + i}: ${SUBJECTS[i % SUBJECTS.length]}` }),
      mail({ id: `${id}_re`, thread_id: id, type: 'status', created_at: iso(at + 3 * MINUTE), sequence: 2 * i + 1, from_handle: `orca_session_id:${to.chat}`, to_handle: `orca_session_id:${from.chat}`, subject: `Re: item ${(index + 1) * 10_000 + i}` })
    ]
  }).flat()
  return {
    messages,
    runs: [],
    workers: [],
    worktrees: bots.map((b) => ({ displayName: b.name, path: `/w/${b.chat}`, bot: b.name, botHome: true, agents: [{ orcaSessionId: b.chat, state: 'done' }] })),
    bots: bots.map((b) => ({ id: `bot-${b.chat}`, name: b.name })),
    items: []
  }
}

/** The CLI of those Orcas. */
export function muchMail(pieces = 1100): Runner {
  const orcas = [LAPTOP, ...SERVERS].map((_, i) => orca(i, pieces))
  return async (args) => {
    const env = args.includes('--environment') ? args[args.indexOf('--environment') + 1] : null
    const { messages, ...of } = orcas[env === null ? 0 : 1 + SERVERS.findIndex((name) => idOf(name) === env)]
    const answer = (result: Row) => JSON.stringify({ ok: true, result })
    switch (args.slice(0, 2).join(' ')) {
      case 'environment list':
        return answer({ environments: SERVERS.map((name) => ({ id: idOf(name), name })) })
      case 'orchestration inbox':
        return answer({ messages: messages.slice(-Number(args[args.indexOf('--limit') + 1])) })
      case 'orchestration run-list':
        return answer({ runs: of.runs })
      case 'orchestration worker-list':
        return answer({ workers: of.workers })
      case 'worktree ps':
        return answer({ worktrees: of.worktrees })
      case 'bot list':
        return answer({ bots: of.bots })
      case 'bot item':
        return answer({ items: of.items })
      case 'diagnostics memory':
        return answer({ host: { loadAverage1m: 4, cpuCoreCount: 10, availableMemory: 32 * 2 ** 30, totalMemory: 64 * 2 ** 30 } })
    }
    throw new Error(`the stand-in does not know: ${args.join(' ')}`)
  }
}

/** What an earlier run stored: how busy each of the servers was, every 2 minutes for 5 hours. */
export const readingsBefore = () => ({
  generatedAt: MUCH_NOW - 2 * MINUTE,
  hosts: [LAPTOP, ...SERVERS].map((mac) => ({
    mac,
    local: mac === LAPTOP,
    usage: { cores: 10, total: 64 * 2 ** 30, readings: Array.from({ length: 149 }, (_, i) => ({ at: MUCH_NOW - (149 - i) * 2 * MINUTE, load: 4, free: 0.5, workers: 2 })), hours: [] },
    starts: []
  }))
})
