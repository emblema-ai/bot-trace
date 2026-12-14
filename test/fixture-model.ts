// The model built from the made-up fixtures (this Orca, called "Laptop", and the paired server
// "Build Box"), as the worker would answer the panel.
import { buildModel, type HostData, type Model, type TraceDetail } from '../src/model'
import type { ListAnswer } from '../src/protocol'
import { toDetail, toSnapshot } from '../src/snapshot'
import { LOCAL_NAME, SERVER, localBots, localWorktrees, sample, serverBots, serverItems } from './fixtures/sample'

export const FIXTURE_NOW = Date.parse('2026-12-12T18:00:00Z')

let model: Model | null = null

/** Build Box as the worker reads it. */
export function serverHost(overrides: Partial<HostData> = {}): HostData {
  return {
    mac: SERVER.name,
    local: false,
    ids: [SERVER.id, SERVER.runtimeId],
    fetchedAt: FIXTURE_NOW,
    ...sample,
    bots: serverBots,
    items: serverItems,
    errors: [],
    ...overrides
  }
}

/** This Orca: its bots' Home chats and nothing in its inbox. */
export function localHost(overrides: Partial<HostData> = {}): HostData {
  return { mac: LOCAL_NAME, local: true, fetchedAt: FIXTURE_NOW, messages: [], runs: [], workers: [], worktrees: localWorktrees, bots: localBots, items: [], errors: [], ...overrides }
}

function fixtureModel(): Model {
  if (model) return model
  // An agent on this Orca waits on a permission prompt right now.
  const prompt = { name: 'icon-refresh', path: '/w/icon-refresh', hostId: 'local', state: 'permission', since: FIXTURE_NOW - 5 * 60_000 }
  model = buildModel([localHost(), serverHost()], FIXTURE_NOW, [prompt])
  return model
}

export function fixtureList(): ListAnswer {
  return { snapshot: toSnapshot(fixtureModel(), FIXTURE_NOW), refreshing: false, error: null }
}

export function fixtureDetail(id: string): TraceDetail | null {
  const d = fixtureModel().details.get(id)
  return d ? toDetail(d) : null
}

export function fixtureTraceId(labelStart: string): string {
  const t = fixtureModel().traces.find((t) => t.label.startsWith(labelStart))
  if (!t) throw new Error(`no fixture trace "${labelStart}"`)
  return t.id
}
