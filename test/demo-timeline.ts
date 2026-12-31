// A made-up day of the workers of demo.ts, for the pictures of the Timeline tab and its tests: every reason to wait,
// follow-ups, a worker with several items, one that failed, a server that was not read for a while, and work from before
// the recording. Everything here is invented.
import { HOUR } from '../src/model'
import { timelineData, normalizeTimeline, newTimeline, type Round, type Span, type Timeline, type TimelineData } from '../src/timeline'
import type { What } from '../src/waits'
import { DEMO_NOW } from './demo'

const MINUTE = 60_000
const ago = (minutes: number) => DEMO_NOW - minutes * MINUTE
/** What, from how many minutes ago, and what goes with it. `rest`, `work`, `paused`, `peer`, `checks`: the part of it, from 0 to 1. */
type Step = [what: What | 'gap', from: number, more?: Partial<Record<'rest' | 'work' | 'paused' | 'peer' | 'checks', number>> & { words?: string; tool?: string; until?: number }]
type Made = Pick<Round, 'dispatch' | 'bot' | 'title'> & { chat?: string; mac?: string; item?: [number, string]; more?: number; from: number; to?: number; end?: Round['end']; steps: Step[] }

export function madeRound({ dispatch, bot, title, chat, mac = 'box', item, more = 0, from, to, end, steps }: Made): Round {
  const spans = steps.flatMap(([what, start, { words, tool, until, ...beside } = {}], i): Span[] => {
    if (what === 'gap') return []
    const s = { from: ago(start), to: ago(steps[i + 1]?.[1] ?? to ?? 0) }
    const part = (k: 'rest' | 'work' | 'paused' | 'peer' | 'checks') => Math.round((beside[k] ?? 0) * (s.to - s.from))
    return [{ ...s, what, words: words ?? null, tool: tool ?? null, until: until === undefined ? null : ago(until), rest: part('rest'), work: part('work'), paused: part('paused'), peer: part('peer'), checks: part('checks'), unseen: 0 }]
  })
  return { key: chat ?? dispatch, dispatch, bot, mac, title, item: item ? { key: `Build Box:${item[0]}`, number: item[0], title: item[1] } : null, more, from: ago(from), to: to === undefined ? null : ago(to), end: to === undefined ? null : (end ?? 'done'), spans }
}

const ROUNDS: Made[] = [
  // Release Desk: two workers on one item, a follow-up, and one that waits for the owner.
  { dispatch: 'ctx_rel1', chat: 'chat-rel1', bot: 'Release Desk', title: 'Build the installer for v2.5.0', item: [41, 'Ship v2.5.0'], from: 455, to: 168, steps: [['gap', 455], ['work', 395], ['command', 350, { words: 'Run every test', checks: 0.2 }], ['work', 315], ['wrote', 296, { rest: 0.8, work: 0.2, peer: 0.6 }], ['work', 218], ['command', 198, { words: 'Wait for the checks of PR 120', checks: 1 }], ['work', 176]] },
  { dispatch: 'ctx_rel2', chat: 'chat-rel1', bot: 'Release Desk', title: 'Build the installer again, with the new name', item: [41, 'Ship v2.5.0'], from: 96, steps: [['work', 96], ['command', 71, { tool: 'Bash' }], ['work', 58], ['unread', 22, { work: 1 }]] },
  { dispatch: 'ctx_rel3', bot: 'Release Desk', mac: 'spare', title: 'Check the signature on a clean machine', item: [41, 'Ship v2.5.0'], from: 330, to: 140, steps: [['work', 330], ['stopped', 288, { rest: 1, peer: 0.5 }], ['work', 172], ['command', 158, { words: 'Start the installer' }], ['work', 147]] },
  { dispatch: 'ctx_rel4', bot: 'Release Desk', title: 'Write the release notes', item: [44, 'Release notes in plain words'], from: 230, steps: [['work', 230], ['item', 188], ['work', 54], ['wrote', 29, { rest: 1 }]] },
  { dispatch: 'ctx_rel5', bot: 'Release Desk', title: 'Compare the two price pages', from: 470, to: 412, steps: [] },
  // Docs Bot: a limit, a question, an error.
  { dispatch: 'ctx_doc1', bot: 'Docs Bot', mac: 'local', title: "Search the docs by 'exact words'", item: [57, 'Search in the docs'], more: 1, from: 370, steps: [['work', 370], ['limit', 312, { until: 238 }], ['work', 240], ['asked', 207, { work: 0.7, rest: 0.3 }], ['work', 182], ['command', 100, { words: 'Build the search index' }], ['work', 35]] },
  { dispatch: 'ctx_doc2', bot: 'Docs Bot', title: 'Write the tutorial', item: [60, 'Tutorial for the first import'], from: 285, to: 214, end: 'failed', steps: [['work', 285], ['unknown', 260], ['work', 220]] },
  { dispatch: 'ctx_doc3', bot: 'Docs Bot', title: 'Take the pictures for the tutorials', item: [65, 'Pictures in all three tutorials, taken again in the new colours and once more for the dark ones'], from: 150, steps: [['work', 150], ['prompt', 126], ['work', 112], ['error', 80, { rest: 1 }]] },
  // Infra Keeper: a note that wakes nobody, and a message to a bot that is paused.
  { dispatch: 'ctx_inf1', bot: 'Infra Keeper', title: 'Renew the certificate', item: [91, 'The preview server has a new certificate'], from: 360, steps: [['work', 360], ['note', 300, { rest: 0.95, work: 0.05 }], ['work', 120], ['wrote', 90, { rest: 1, paused: 0.9, peer: 0.3 }]] },
  { dispatch: 'ctx_inf2', bot: 'Infra Keeper', title: 'Second look', item: [91, 'The preview server has a new certificate'], from: 180, steps: [['work', 180], ['undelivered', 95], ['work', 83], ['command', 40, { words: 'Watch the preview server', checks: 0.5 }]] },
  { dispatch: 'ctx_tst1', bot: 'Test Bench', mac: 'spare', title: 'Run the checkout tests', item: [12, 'Checkout'], from: 110, steps: [['work', 110], ['command', 70, { tool: 'Bash', checks: 0.3 }]] },
  { dispatch: 'ctx_who1', bot: null, title: null, from: 60, to: 31, end: 'closed', steps: [['work', 60]] }
]

/** The record after such a day: `box` was not read for 25 minutes. */
export function madeTimeline(rounds: readonly Round[] = ROUNDS.map(madeRound), since = ago(395)): Timeline {
  const t = newTimeline(since)
  for (const [key, name] of [['local', 'Laptop'], ['box', 'Build Box'], ['spare', 'Spare Box']]) t.servers.set(key, { name, readAt: DEMO_NOW, since })
  t.gaps.push({ mac: 'spare', from: ago(270), to: ago(245) })
  t.merged.push({ at: ago(171), item: 'Build Box:41', number: 120 })
  t.done = [{ mac: 'Build Box', workers: 3 }]
  for (const r of rounds) {
    if (r.to === null) t.open.set(r.dispatch, r)
    else if (t.chunks.length > 0) t.chunks[0].rounds.push(r)
    else t.chunks.push({ id: 1, rounds: [r] })
  }
  return t
}

/** As the panel has it. */
export const demoTimeline = (hours = 8, t = madeTimeline()): TimelineData => normalizeTimeline(JSON.parse(JSON.stringify(timelineData(t, hours, DEMO_NOW))))!

const BOTS = ['Release Desk', 'Docs Bot', 'Infra Keeper', 'Test Bench', 'Data Loader', 'Roadmap Bot', 'Style Guide', 'Support Desk', 'Design Desk']
/** Three long days: `workers` of each bot one after the other and side by side, each with many short spans. */
export function longDays(workers: number): Round[] {
  const whats: What[] = ['work', 'command', 'wrote', 'work', 'stopped', 'work', 'asked', 'command', 'work', 'item']
  return BOTS.flatMap((bot, b) =>
    Array.from({ length: workers }, (_, i) => {
      const from = 72 * 60 - ((i * 37 + b * 11) % (70 * 60))
      const long = Math.min(from, 180 + ((i * 53) % 400))
      const steps = Array.from({ length: Math.floor(long / 9) }, (_, s): Step => [whats[(s + i) % whats.length], from - s * 9, { rest: 0.6, words: whats[(s + i) % whats.length] === 'command' ? 'Run every test of the sample app' : undefined }])
      return madeRound({ dispatch: `ctx_${b}_${i}`, bot, title: `Piece of work ${i + 1} with a title of the usual length`, item: [b * 100 + Math.floor(i / 2) + 1, `Item ${Math.floor(i / 2) + 1} of ${bot}`], from, to: from - long > 0 ? from - long : undefined, steps })
    })
  )
}
export const DAYS = 72 * HOUR
