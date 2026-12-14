// The panel <-> worker contract, declared once: src/panel.ts and src/worker.ts both read it.
import type { TraceDetail } from './model'
import type { Snapshot } from './snapshot'

export type ListAnswer = { snapshot: Snapshot | null; refreshing: boolean; error: string | null }

/** What Open item did: the item Orca was asked to show, or why it was not. */
export type ItemOpenAnswer =
  | { ok: true; key: string; bot: string; mac: string; number: number }
  | { ok: false; key: string; error: string }

declare module 'orca' {
  interface PluginRequests {
    /** The traces of the last 7 days, from the worker's cache; starts a refresh when stale. */
    'trace.list': { output: ListAnswer }
    /** One trace's lanes and events (subjects only, never bodies); null when it is gone. */
    'trace.detail': { input: { id: string }; output: TraceDetail | null }
    /** Reads this Orca and its paired servers now and answers the new list. */
    'trace.refresh': { output: ListAnswer }
    /** Opens an item in Needs you in Orca's item view, by the item's key (`<mac>:<number>`): the
     * worker finds the item and its bot itself, so nothing else can be asked for. */
    'item.open': { input: { key: string }; output: ItemOpenAnswer }
    /** The panel is showing (or not): while it shows, the worker reads mail on agent events
     * and items every minute; while it does not, only what the status bar needs. */
    'panel.seen': { input: { visible: boolean }; output: { open: boolean } }
  }
  interface PluginPanelEvents {
    /** Posted to open panels after each pass; `changed` false: only the read time moved. */
    'trace.updated': { generatedAt: number; changed: boolean }
  }
}
