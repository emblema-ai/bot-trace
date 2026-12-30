// The panel <-> worker contract, declared once: src/panel.ts and src/worker.ts both read it.
import type { GitHubStatus } from './merged'
import type { Packed } from './pieces'
import type { BotName, HomeChat, OpenBotAnswer, SendAnswer, SendRequest, SendTargets } from './send'
import type { Snapshot } from './snapshot'

/** The list as the panel draws it. `nowFile`: where now.txt is on this computer, once it was written. */
export type ListAnswer = { snapshot: Snapshot | null; refreshing: boolean; error: string | null; nowFile?: string | null }
/** The same on its way to the panel: whatever grows with the mail is packed (pieces.ts). */
export type PackedList = Omit<ListAnswer, 'snapshot'> & { snapshot: Packed | null }

/** What Open item did: the item Orca was asked to show, or why it was not. */
export type ItemOpenAnswer =
  | { ok: true; key: string; bot: string; mac: string; number: number }
  | { ok: false; key: string; error: string }

/** Where the metrics stand. The numbers themselves the panel asks for with `metrics.data`, when they are others
 * than those it has. */
export type MetricsStatus = {
  /** When the numbers were read; null when there are none yet. */
  readAt: number | null
  /** The history is being read now. */
  reading: boolean
  /** Why the last read brought nothing new. */
  error: string | null
}

declare module 'orca' {
  interface PluginRequests {
    /** The traces of the last 7 days, from the worker's cache; starts a refresh when stale. */
    'trace.list': { output: PackedList }
    /** One trace's lanes and events (subjects only, never bodies), a `TraceDetail`; null when it is gone. */
    'trace.detail': { input: { id: string }; output: Packed | null }
    /** Reads this Orca and its paired servers now and answers the new list. */
    'trace.refresh': { output: PackedList }
    /** The next piece of something packed; null when the worker does not keep it any more. */
    'answer.piece': { input: { id: string; index: number }; output: string | null }
    /** Where the metrics stand, at once. Starts reading the history when there are no numbers yet
     * or they are old: the Metrics tab asks this while it shows, and nothing else does. */
    'metrics.get': { output: MetricsStatus }
    /** Starts reading the history now, for Refresh on the Metrics tab; answers at once. */
    'metrics.refresh': { output: MetricsStatus }
    /** The numbers, a `MetricsData`; null when there are none yet. */
    'metrics.data': { output: Packed | null }
    /** What every worker did in the last so many hours, a `PackedTimeline`; null when nothing was recorded yet. The
     * Timeline tab asks this while it shows, and nothing else does. Nothing is read for it. */
    'timeline.get': { input: { hours: number }; output: Packed | null }
    /** The pull requests merged and the commits in them, at once. Asks GitHub when the user has switched that
     * on and the last time is over 15 minutes ago: the Metrics tab asks this while it shows, and nothing else does. */
    'github.get': { output: GitHubStatus }
    /** Switches it on or off, on the user's press. */
    'github.turn': { input: { on: boolean }; output: GitHubStatus }
    /** Opens an item that is in Needs you, or open in the metrics, in Orca's item view, by the
     * item's key (`<mac>:<number>`): the worker finds the item and its bot itself, so nothing else
     * can be asked for. */
    'item.open': { input: { key: string }; output: ItemOpenAnswer }
    /** Has Orca show a bot and its Home chat, by the bot's name and server, on the user's press: the
     * worker finds the id itself, among the bots it read. */
    'bot.open': { input: BotName; output: OpenBotAnswer }
    /** Who can get the numbers: a new chat, or a bot. A read, when the user opens Analyze it. */
    'analyze.targets': { output: SendTargets }
    /** The Home Chat of the bot the user picked, and whether it is busy. A read. */
    'analyze.bot': { input: BotName; output: HomeChat }
    /** Sends the text the user saw, to a new chat or to a bot, when they press the button for it.
     * The same `id` never sends a second time. */
    'analyze.send': { input: SendRequest; output: SendAnswer }
    /** Has Orca show a bot from the menu, through its orca://bot/ link, on the user's press. */
    'analyze.open': { input: BotName; output: OpenBotAnswer }
    /** The panel is showing (or not): while it shows, the worker reads mail on agent events
     * and items every minute; while it does not, only what the status bar needs. */
    'panel.seen': { input: { visible: boolean }; output: { open: boolean } }
  }
  interface PluginPanelEvents {
    /** Posted to open panels after each pass; `changed` false: only the read time moved. */
    'trace.updated': { generatedAt: number; changed: boolean }
    /** Posted when a read of the history is over, with or without new numbers. */
    'metrics.updated': MetricsStatus
    /** Posted when a count of the pull requests is over, when a part of it can show, and when it is switched on or off. */
    'github.updated': GitHubStatus
  }
}
