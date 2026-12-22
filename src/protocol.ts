// The panel <-> worker contract, declared once: src/panel.ts and src/worker.ts both read it.
import type { LaunchAnswer, LaunchRequest, LaunchTargets } from './launch'
import type { TraceDetail } from './model'
import type { Snapshot } from './snapshot'

export type ListAnswer = { snapshot: Snapshot | null; refreshing: boolean; error: string | null }

/** What Open item did: the item Orca was asked to show, or why it was not. */
export type ItemOpenAnswer =
  | { ok: true; key: string; bot: string; mac: string; number: number }
  | { ok: false; key: string; error: string }

/** Where the metrics stand. The numbers themselves are in the plugin's storage, where the panel
 * reads them (`readMetrics` in store.ts): they are more than one answer may hold. */
export type MetricsStatus = {
  /** When the stored numbers were read; null when there are none yet. */
  readAt: number | null
  /** The history is being read now. */
  reading: boolean
  /** Why the last read brought nothing new. */
  error: string | null
}

declare module 'orca' {
  interface PluginRequests {
    /** The traces of the last 7 days, from the worker's cache; starts a refresh when stale. */
    'trace.list': { output: ListAnswer }
    /** One trace's lanes and events (subjects only, never bodies); null when it is gone. */
    'trace.detail': { input: { id: string }; output: TraceDetail | null }
    /** Reads this Orca and its paired servers now and answers the new list. */
    'trace.refresh': { output: ListAnswer }
    /** Where the metrics stand, at once. Starts reading the history when there are no numbers yet
     * or they are old: the Metrics tab asks this while it shows, and nothing else does. */
    'metrics.get': { output: MetricsStatus }
    /** Starts reading the history now, for Refresh on the Metrics tab; answers at once. */
    'metrics.refresh': { output: MetricsStatus }
    /** Opens an item that is in Needs you, or open in the metrics, in Orca's item view, by the
     * item's key (`<mac>:<number>`): the worker finds the item and its bot itself, so nothing else
     * can be asked for. */
    'item.open': { input: { key: string }; output: ItemOpenAnswer }
    /** Which agent and workspaces a new chat can have. A read, when the user opens Analyze it. */
    'analyze.targets': { output: LaunchTargets }
    /** Starts one new chat with the text the user saw, when they press the button for it. The same
     * `id` never starts a second one. */
    'analyze.start': { input: LaunchRequest; output: LaunchAnswer }
    /** The panel is showing (or not): while it shows, the worker reads mail on agent events
     * and items every minute; while it does not, only what the status bar needs. */
    'panel.seen': { input: { visible: boolean }; output: { open: boolean } }
  }
  interface PluginPanelEvents {
    /** Posted to open panels after each pass; `changed` false: only the read time moved. */
    'trace.updated': { generatedAt: number; changed: boolean }
    /** Posted when a read of the history is over, with or without new numbers. */
    'metrics.updated': MetricsStatus
  }
}
