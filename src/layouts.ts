// The layouts of the Graph tab: their names, in the order of the menu, and how each is drawn. They
// all show the same graph, with the same groups for the panel's clicks (graph.ts); a layout says where
// everything goes and how the mail between two bots looks. The Circle also has the working time of each
// bot, and says in its middle how it stands; the others say that with an outer ring and a badge. The Circle
// gets the graph without the quiet bots (quiet-view.ts); the others draw those small, after all the rest.
import { layoutCircle } from './circle'
import { drawCloser } from './closer'
import { graphSvg, type DrawOptions, type Graph } from './graph'
import { drawHubs } from './hubs'
import { drawLines } from './lines'
import type { Ring } from './ring'
import { drawThreads } from './threads'
import type { BotTime } from './time'
import { drawTimeline } from './timeline'

export const LAYOUTS = {
  circle: 'Circle',
  lines: 'Lines',
  closer: 'Closer to you',
  timeline: 'Timeline',
  threads: 'Threads',
  hubs: 'Hubs'
} as const
export type LayoutName = keyof typeof LAYOUTS

/** What everybody sees who has not picked a layout. */
export const DEFAULT_LAYOUT: LayoutName = 'circle'

export function isLayout(value: unknown): value is LayoutName {
  return typeof value === 'string' && Object.hasOwn(LAYOUTS, value)
}

/**
 * `length`: how long the picked period is. `timeZone`: for the hours of the Timeline. `ring`: the order
 * of the bots. `times`: how long each bot worked in the period; null while nothing is counted yet.
 */
export type LayoutInput = DrawOptions & { width: number; length: number; timeZone: string; macs: readonly string[]; ring: () => Ring; times?: ReadonlyMap<string | null, BotTime> | null }

export function drawLayout(name: LayoutName, g: Graph, input: LayoutInput): string {
  switch (name) {
    case 'circle':
      return graphSvg(g, layoutCircle(g, input.width, input.ring(), input.times), input)
    case 'lines':
      return drawLines(g, input)
    case 'closer':
      return drawCloser(g, input)
    case 'timeline':
      return drawTimeline(g, input)
    case 'threads':
      return drawThreads(g, input)
    case 'hubs':
      return drawHubs(g, input)
  }
}

/** What the layouts add to the panel's styles for the graph (view.ts). */
export const LAYOUT_CSS = `
.bt-graph .strong { font-weight: 600; }
.bt-graph .you-label.small { font-size: 10.5px; }
.bt-graph .aside { fill: var(--orca-muted-foreground); font-size: 10px; pointer-events: none; }
.bt-graph .mid { text-anchor: middle; }
.bt-graph .guide, .bt-graph .tick { fill: none; stroke: var(--bt-line); stroke-width: 1; pointer-events: none; }
.bt-graph .tick { stroke-dasharray: 2 4; }
.bt-graph .ask-hit, .bt-graph .cell-hit { fill: transparent; stroke: none; pointer-events: all; }
.bt-graph .ask-text { fill: var(--orca-foreground); font-size: 12px; }
.bt-graph .ask-age { fill: var(--bt-amber); font-size: 12px; font-weight: 600; }
.bt-graph .ask-more { fill: var(--orca-muted-foreground); font-weight: 400; }
.bt-graph .ask:is(.near, :hover, :focus-visible) :is(.ask-text, .ask-age) { fill: #6366f1; }
.bt-graph.focus :is(.ask, .wait, .cell):not(.near, :hover, :focus-visible) { opacity: .15; }
.bt-graph .pull .edge-line { stroke-dasharray: none; }
.bt-graph.closer :is(.medium, .faint):not(.near, :focus-visible) { opacity: 0; pointer-events: none; }
.bt-graph.closer :is(.medium, .faint):not(.near, :focus-visible) .edge-hit { pointer-events: none; }
:where(.bt-graph.circle) .edge.bright { opacity: .55; }
:where(.bt-graph.circle) .edge.medium { opacity: .26; }
:where(.bt-graph.circle) .edge.faint { opacity: .12; }
:where(.bt-graph.circle) .edge:where(:not(.near, :hover, :focus-visible)) .edge-count { display: none; }
:where(.bt-graph.circle) .node.quiet { opacity: 1; }
.bt-graph .less:not(.selected) .node-label { fill: var(--orca-muted-foreground); }
.time-back { fill: var(--orca-background); stroke: var(--orca-background); stroke-width: 2; }
.bt-graph .node.selected .time-back { stroke: #6366f1; }
.bt-graph .node:focus-visible .time-back { stroke: var(--orca-ring); }
.time-ring, .time-rest { fill: none; stroke: var(--bt-server); }
.time-rest { opacity: .26; }
.time-dot { fill: var(--bt-server); }
.time-dot.stuck { fill: #ef4444; }
.time-bar { fill: none; stroke: #fff; stroke-linecap: round; }
.bt-graph .none .time-dot:not(.stuck) { opacity: .4; }
.bt-graph .after { font-weight: 700; }
.graph-note { margin: 2px 0 0; font-size: 12px; color: var(--orca-muted-foreground); }
.bt-graph.timeline :is(.bright, .medium, .faint) { opacity: 1; }
.bt-graph.timeline .at-medium { opacity: .5; }
.bt-graph.timeline .at-faint { opacity: .22; }
.bt-graph.timeline .edge:is(.near, :hover, :focus-visible) :is(.at-medium, .at-faint) { opacity: .9; }
.bt-graph .now { stroke: var(--orca-foreground); stroke-width: 2; }
.bt-graph .wait-box { fill: color-mix(in srgb, #f59e0b 14%, var(--orca-background)); stroke: #f59e0b; stroke-width: 1.5; }
.bt-graph .idle .wait-box { fill: #f59e0b; }
.bt-graph .wait-text { fill: var(--orca-foreground); font-size: 11.5px; font-weight: 600; }
.bt-graph .wait-mark { fill: none; stroke: var(--orca-foreground); stroke-width: 1.5; }
.bt-graph .idle .wait-text:not(.beside) { fill: #1f1300; }
.bt-graph .idle .wait-mark { stroke: #1f1300; }
.bt-graph .beside { paint-order: stroke; stroke: var(--orca-background); stroke-width: 4px; stroke-linejoin: round; }
.bt-graph .wait:is(.near, :hover, :focus-visible) .wait-box { stroke: #6366f1; stroke-width: 2.5; }
.bt-graph .cell:is(.bright, .medium, .faint) { opacity: 1; }
.bt-graph .cell-dot { fill: var(--orca-foreground); }
.bt-graph .medium .cell-dot { fill: color-mix(in srgb, var(--orca-foreground) 55%, var(--orca-background)); }
.bt-graph .faint .cell-dot { fill: color-mix(in srgb, var(--orca-foreground) 20%, var(--orca-background)); }
.bt-graph .cell-count { fill: var(--orca-background); font-size: 10px; font-weight: 700; text-anchor: middle; pointer-events: none; }
.bt-graph .faint .cell-count { fill: var(--orca-foreground); }
.bt-graph .cell:is(.near, :hover, :focus-visible) .cell-dot { fill: #6366f1; }
.bt-graph .cell:is(.near, :hover, :focus-visible) .cell-count { fill: #fff; }
.bt-graph .hub-name { fill: var(--orca-foreground); font-size: 11.5px; }
.bt-graph .hub-own { stroke: var(--orca-muted-foreground); stroke-width: 2; }
.key-age { color: var(--bt-amber); font-weight: 600; }
.key-wait { display: inline-block; width: 26px; height: 9px; border: 1.5px solid #f59e0b; border-radius: 3px; background: color-mix(in srgb, #f59e0b 14%, var(--orca-background)); }
.key-wait.idle { background: #f59e0b; }
.key-pull { display: inline-block; width: 26px; height: 5px; background: #f59e0b; vertical-align: 2px; }
.key-time { --bt-server: var(--orca-foreground); vertical-align: -6px; }
.key-cell { display: inline-block; width: 12px; height: 12px; border-radius: 50%; background: var(--orca-foreground); vertical-align: -1px; }
.key-cell.medium { opacity: .55; }
.key-cell.faint { opacity: .2; }
.key-cell.square { width: 8px; height: 8px; border-radius: 2px; vertical-align: 1px; }
`
