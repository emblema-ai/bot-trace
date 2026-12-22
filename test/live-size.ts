// Made-up mail at the size Bot Trace reads from busy Orcas: two inboxes full at the 3000 messages
// `orca orchestration inbox --limit 3000` returns, over 7 days, with 25 bots, a few hundred
// workers each, handoffs and questions between bots, escalations and Needs you items. Subjects
// are long and full of accents, arrows, CJK and emoji, so their UTF-8 is bigger than their length.
// Nothing here comes from real mail: it only has to be as big as real mail. The snapshot is about
// 650 KB: what two full inboxes, every subject at its 160-character cut, make.
import type { Runner } from '../src/cli'
import type { HostData } from '../src/model'
import { serverItems } from './fixtures/sample'

export const LIVE_NOW = Date.parse('2026-12-14T16:00:00Z')
const DAY = 24 * 3600_000
const INBOX_LIMIT = 3000

const SERVER_BOTS = [
  'Release Desk', 'Test Bench', 'Desk Keeper', 'App Builder', 'Desktop Builder', 'Press Room', 'Nudge Bot',
  'Lab Bench', 'Release Captain', 'Design Review', 'Docs Bot', 'Data Pipeline', 'Billing Desk',
  'Support Desk', 'Security Watch', 'Infra Keeper', 'Mobile Builder', 'Web Builder', 'Usage Analyst', 'Roadmap Bot'
]
const LOCAL_BOTS = ['Performance Coach', 'Design Desk', 'Triage Bot', 'Bridge Bot', 'Inbox Sorter']

const WORDS = [
  'Démo', 'café menu', '→ steps 1–8', '« vérifié »', 'データ移行', '数据备份', 'vector index', 'nightly backup ✅',
  'rollback 🚀', 'PR review', 'release notes', 'ein Schlüssel', 'naïve cache', 'sign-off', 'step 2 of 3',
  'permission “Allow Bash?”', 'C:\\path\\escaped', 'usage limit', 'mail queue', 'canary 🐤'
]

function rand(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
const iso = (at: number) => new Date(at).toISOString().replace(/\.\d{3}Z$/, 'Z')
const hex = (r: () => number, n: number) => Array.from({ length: n }, () => Math.floor(r() * 16).toString(16)).join('')

/** A subject of 120-160 characters with many multi-byte characters in it. */
function subject(r: () => number, head: string): string {
  let s = head
  while (s.length < 120 + r() * 40) s += ` ${WORDS[Math.floor(r() * WORDS.length)]}`
  return s
}

/** A bot id as long as Orca's: 36 characters. */
const botId = (host: number, i: number) => `example-bot-${host}-${String(i).padStart(22, '0')}`

function host(mac: string, bots: string[], local: boolean, seed: number, inbox = INBOX_LIMIT, days = 7): HostData {
  const r = rand(seed)
  const tag = local ? 'a' : 'b'
  const sessions = bots.map((_, i) => `sess-${tag}-${i}-${hex(r, 24)}`)
  const worktrees: Record<string, unknown>[] = bots.map((bot, i) => ({
    displayName: bot,
    path: `/w/${slug(bot)}`,
    bot,
    botHome: true,
    agents: [{ orcaSessionId: sessions[i], state: 'done' }]
  }))
  const workers: Record<string, unknown>[] = []
  const runs: Record<string, unknown>[] = []
  const messages: Record<string, unknown>[] = []
  let seq = 1
  const add = (m: Record<string, unknown>) => {
    if (messages.length < inbox) messages.push({ id: `msg_${tag}${(seq++).toString(16).padStart(10, '0')}`, priority: 'normal', thread_id: null, body: '', sequence: seq, ...m })
  }
  for (let w = 0; messages.length < inbox; w++) {
    const b = Math.floor(r() * bots.length)
    const bot = bots[b]
    const other = (b + 1 + Math.floor(r() * (bots.length - 1))) % bots.length
    const dispatch = `ctx_${tag}${hex(r, 11)}`
    const terminal = `structworker_${tag}${hex(r, 24)}`
    const run = `run_${tag}${hex(r, 11)}`
    // Most workers carry their own item; every fifth shares the one before, as follow-ups do.
    const item = (local ? 2000 : 300) + (w % 5 === 4 ? w - 1 : w)
    const path = `/w/${slug(bot)}-${w}`
    worktrees.push({ displayName: `${bot} task ${w}`, path, bot, botHome: false, agents: [] })
    workers.push({ dispatchId: dispatch, taskId: `task_${hex(r, 12)}`, state: w % 32 === 3 || w % 32 === 19 ? 'ready' : r() < 0.9 ? 'succeeded' : 'stopped', terminal, host: 'local', workspace: path })
    runs.push({ id: run, objective: subject(r, `Run for item ${item}:`).slice(0, 120) })
    let at = LIVE_NOW - days * DAY + r() * days * DAY
    const next = () => (at = Math.min(LIVE_NOW - 1000, at + 60_000 + r() * 1800_000))
    const coordinator = `orca_session_id:${sessions[b]}`
    const payload = (p: Record<string, unknown>) => JSON.stringify({ dispatchId: dispatch, ...p })
    add({ run_id: run, from_handle: coordinator, to_handle: `dispatch:${dispatch}`, type: 'handoff', created_at: iso(next()), subject: subject(r, `Item ${item}: hand-off`) })
    for (let k = 0; k < 3; k++)
      add({ run_id: run, from_handle: terminal, to_handle: coordinator, type: 'status', created_at: iso(next()), subject: subject(r, `Item ${item}: status ${k + 1}`), payload: payload({}) })
    add({ run_id: null, from_handle: coordinator, to_handle: `orca_session_id:${sessions[other]}`, type: r() < 0.5 ? 'question' : 'handoff', created_at: iso(next()), subject: subject(r, `Item ${item}: ${bot} asks ${bots[other]}`) })
    if (w % 32 === 3)
      add({ run_id: run, from_handle: terminal, to_handle: coordinator, type: 'escalation', created_at: iso(next()), subject: subject(r, 'Worker is waiting for permission:'), body: `task "Item ${item}" (task_x)\nAllow Bash?\n"command": "rm -rf build && pnpm build"`, payload: payload({ approval: { state: 'open', worker: { handle: terminal, dispatchId: dispatch } } }) })
    else if (w % 32 === 19)
      add({ run_id: run, from_handle: terminal, to_handle: coordinator, type: 'escalation', created_at: iso(next()), subject: subject(r, 'Worker hit its usage limit'), payload: payload({ failureKind: 'usageLimitReached', error: 'Usage limit reached', resetsAt: iso(LIVE_NOW + 3600_000) }) })
    // Escalated workers stop there, as stuck ones do; the rest report.
    if (w % 32 !== 3 && w % 32 !== 19)
      add({ run_id: run, from_handle: terminal, to_handle: `run:${run}`, type: 'worker_done', created_at: iso(next()), subject: subject(r, `Item ${item}: done, PR #${(local ? 9000 : 5000) + w}`), payload: payload({ outcome: 'succeeded' }) })
  }
  // Real questions run to about 1000 characters, in paragraphs and lists; each item has its chat.
  const question = (n: number) => {
    let text = `Item ${n}: what should happen next?\n\n`
    while (text.length < 950) text += `- ${subject(r, 'Option')}\n`
    return { gist: subject(r, `Item ${n}`).slice(0, 60), text }
  }
  const withChat = (i: Record<string, unknown>, n: number) => ({
    ...i,
    question: question(n),
    chat: { id: `chat-${hex(r, 24)}`, kind: 'home', title: subject(r, 'Chat').slice(0, 40) }
  })
  const items = local
    ? bots.flatMap((bot, i) => [0, 1].map((k) => withChat({ ...serverItems[(i * 2 + k) % serverItems.length], number: 600 + i * 2 + k, owner: { name: bot }, bot }, 600 + i * 2 + k)))
    : [...serverItems, ...serverItems.map((i) => ({ ...i, number: Number(i.number) + 100 }))].map((i) => withChat({ ...i }, Number(i.number)))
  return {
    mac,
    local,
    fetchedAt: LIVE_NOW,
    messages,
    runs,
    workers,
    worktrees,
    bots: local
      ? [...LOCAL_BOTS.map((name, i) => ({ id: botId(1, i), name })), ...SERVER_BOTS.map((name, i) => ({ id: botId(2, i), name, server: { name: 'Build Box' } }))]
      : SERVER_BOTS.map((name, i) => ({ id: botId(2, i), name })),
    items,
    errors: []
  }
}

/** This Orca and a paired server, both inboxes full. */
export function liveSizeHosts(): HostData[] {
  return [host('Laptop', LOCAL_BOTS, true, 11), host('Build Box', SERVER_BOTS, false, 5)]
}

type Row = Record<string, unknown>
/** In every message and item text: it must never be stored. */
export const LIVE_SECRET = 'SECRET-LIVE-TEXT'
const BOX_ID = 'env-live-box'

/** `count` items of these bots with the status changes behind them, the older ones closed. */
function history(bots: string[], count: number, seed: number): { row: Row; events: Row[] }[] {
  const r = rand(seed)
  return Array.from({ length: count }, (_, i) => {
    const bot = bots[i % bots.length]
    const createdAt = LIVE_NOW - r() * 30 * DAY
    const events: Row[] = [{ id: `e${i}_0`, kind: 'made', actor: { kind: 'bot' }, at: createdAt, data: { status: 'planned', description: LIVE_SECRET } }]
    let at = createdAt
    let status = 'planned'
    const to = (next: string, by: string, more: Row = {}) => {
      at = Math.min(LIVE_NOW - 1000, at + r() * 8 * 3600_000)
      events.push({ id: `e${i}_${events.length}`, kind: 'status', actor: { kind: by }, at, data: { from: status, to: next, text: LIVE_SECRET, ...more } })
      status = next
    }
    if (i % 7 !== 0)
      for (let k = 0; k < 4; k++) {
        to('needs_you', 'bot')
        if (i % 50 !== 1 || k < 3) to('in_progress', r() < 0.8 ? 'owner' : 'bot', { cause: 'answer' })
      }
    if (i % 7 !== 0 && i % 50 !== 1 && r() < 0.85) to('done', 'bot')
    const row = { number: 1000 + i, title: subject(r, `Item ${1000 + i}:`), status, createdAt, updatedAt: at, closedAt: status === 'done' ? at : null, description: LIVE_SECRET, owner: { name: bot } }
    return { row, events }
  })
}

/** The CLI of two Orcas as big as busy real ones: 9000 messages and 800 items, over 30 days. */
export function liveSizeOrca(): { run: Runner; calls: string[][] } {
  const orcas = {
    local: { data: host('Laptop', LOCAL_BOTS, true, 11, 1800, 30), items: history(LOCAL_BOTS, 80, 3) },
    box: { data: host('Build Box', SERVER_BOTS, false, 5, 7200, 30), items: history(SERVER_BOTS, 720, 9) }
  }
  for (const { data } of Object.values(orcas)) for (const m of data.messages as Row[]) m.body = `${LIVE_SECRET} ${m.body}`
  const calls: string[][] = []
  const run: Runner = async (args) => {
    calls.push([...args])
    const value = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null)
    const { data, items } = value('--environment') === BOX_ID ? orcas.box : orcas.local
    const answer = (result: Row) => JSON.stringify({ ok: true, result })
    const command = args.slice(0, 3).join(' ')
    if (command === 'environment list --json') return answer({ environments: [{ id: BOX_ID, name: 'Build Box' }] })
    if (command === 'orchestration inbox --json') return answer({ messages: data.messages.slice(-Number(value('--limit'))) })
    if (command === 'orchestration run-list --json') return answer({ runs: data.runs })
    if (command === 'orchestration worker-list --json') return answer({ workers: data.workers })
    if (command === 'worktree ps --json') return answer({ worktrees: data.worktrees })
    if (command === 'bot list --json') return answer({ bots: data.bots })
    if (command === 'bot item list') return answer({ items: items.filter((i) => (i.row.owner as Row).name === value('--bot') && (args.includes('--all') || i.row.status === 'needs_you')).map((i) => i.row) })
    if (command === 'bot item show') {
      const found = items.find((i) => String(i.row.number) === args[4])
      if (found) return answer({ item: found.row, events: found.events })
    }
    throw new Error(`the stand-in does not know: ${args.join(' ')}`)
  }
  return { run, calls }
}
