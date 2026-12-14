// The "demo" scenario behind the listing images in media/: the made-up Orcas of test/fixtures,
// trimmed to nine bots, five items in Needs you, one stuck worker (on its usage limit) and the
// handoffs and questions between them. Every name, subject and id comes from fixtures/sample.ts.
import { buildModel, type Model, type TraceDetail } from '../src/model'
import type { ListAnswer } from '../src/protocol'
import { toDetail, toSnapshot } from '../src/snapshot'
import { DEFAULT_UI, type UiState } from '../src/view'
import { FIXTURE_NOW, localHost, serverHost } from './fixture-model'
import { localBots, localWorktrees, serverItems } from './fixtures/sample'

export const DEMO_NOW = FIXTURE_NOW

/** Laptop keeps only Design Desk, whose handoff to Infra Keeper crosses to Build Box. */
const LOCAL_KEPT = new Set(['Design Desk'])
/** One item in Needs you for each of five bots. */
const ITEMS_KEPT = new Set([41, 57, 62, 70, 90])

let model: Model | null = null

function demoModel(): Model {
  if (model) return model
  const local = localHost({
    bots: localBots.filter((b) => b.server !== undefined || LOCAL_KEPT.has(String(b.name))),
    worktrees: localWorktrees.filter((w) => LOCAL_KEPT.has(String(w.bot)))
  })
  const server = serverHost({ items: serverItems.filter((i) => ITEMS_KEPT.has(Number(i.number))) })
  model = buildModel([local, server], DEMO_NOW, [])
  return model
}

export function demoList(): ListAnswer {
  return { snapshot: toSnapshot(demoModel(), DEMO_NOW), refreshing: false, error: null }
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
export function demoViews(): Record<'graph' | 'selected' | 'ball' | 'trace', UiState> {
  const base: UiState = { ...DEFAULT_UI, window: '7d' }
  return {
    graph: base,
    selected: { ...base, legend: false, selection: { kind: 'node', id: 'Infra Keeper' } },
    ball: { ...base, tab: 'ball', legend: false },
    trace: { ...base, legend: false, trace: demoTraceId('Item 41') }
  }
}
