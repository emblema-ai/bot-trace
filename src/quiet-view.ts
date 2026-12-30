// The bots with nothing going on in the picked period take no place in the Circle, so that the others have the
// room. One line under it says how many they are, and a click on it names them. Pure.
import { HOST_COLORS, isQuiet, runningBots, type Graph, type GraphNode } from './graph'
import { deviceDot } from './live-view'
import { HOUR } from './model'
import { attr, esc, icon, plural } from './parts'
import type { Snapshot } from './snapshot'
import type { BotTime } from './time'

/** The working time has to be counted for this long before a bot without any is left out: on a new install it is
 * not known yet who works. */
const KNOWN_AFTER = 1 * HOUR

/**
 * The graph without the quiet bots, and these, by the device they live on and then by name. Quiet is who has no
 * mail with another bot and no working time in the period, no open worker and no chat at work, nothing that needs
 * the user and nothing stuck. A worker on a server that cannot be reached now counts as open. No line is lost, as
 * a bot with a line is not quiet. `picked`: the bot of the filter, which stays, as it is the one asked for.
 */
export function withoutQuiet(g: Graph, snap: Snapshot, times: ReadonlyMap<string | null, BotTime> | null, picked: string): { graph: Graph; quiet: GraphNode[] } {
  if (!times || !snap.workTimes || snap.workTimes.since > g.now - KNOWN_AFTER) return { graph: g, quiet: [] }
  const running = runningBots(snap)
  const isOut = (n: GraphNode) => isQuiet(n) && !running.has(n.id) && !times.has(n.id) && n.id !== picked
  return { graph: { ...g, nodes: g.nodes.filter((n) => !isOut(n)) }, quiet: g.nodes.filter(isOut).sort((a, b) => colorOf(a, snap.macs) - colorOf(b, snap.macs)) }
}

const colorOf = (n: GraphNode, macs: readonly string[]) => (n.mac !== null && macs.includes(n.mac) ? macs.indexOf(n.mac) : HOST_COLORS)

/**
 * What stands under the Circle: that nobody was active, if so, and the line with the number of quiet bots, which
 * opens their names. A name has the id of its bot as a dot of the graph has, so a click on it does the same
 * (src/panel.ts). Empty when nobody is quiet and somebody is in the Circle.
 */
export function renderQuiet(quiet: readonly GraphNode[], of: { graph: Graph; open: boolean; selected: string | null; macs: readonly string[]; period: string }): string {
  const { open, period } = of
  const name = (n: GraphNode) =>
    `<li><button${attr('data-node', n.id)} aria-pressed="${n.id === of.selected}"${attr('title', `${n.label} on ${n.mac ?? 'a server that is not known'}`)}>${deviceDot(colorOf(n, of.macs))}${esc(n.label)}</button></li>`
  return (
    (of.graph.nodes.some((n) => n.kind === 'bot') ? '' : `<p class="nobody">${esc(`No bot was active in ${period}.`)}</p>`) +
    (quiet.length === 0
      ? ''
      : `<div class="quiet-line"><button class="quiet" data-action="quiet-bots" aria-expanded="${open}"${open ? ' aria-controls="quiet-bots"' : ''}${attr('title', `No mail, no work, and nothing that needs you or is stuck in ${period}. ${open ? 'Hide' : 'Show'} their names`)}>${plural(quiet.length, 'quiet bot')}${icon('down')}</button></div>` +
        (open ? `<ul class="quiet-bots" id="quiet-bots" aria-label="Quiet bots">${quiet.map(name).join('')}</ul>` : ''))
  )
}

export const QUIET_CSS = `
.nobody, .quiet-line { margin: 0; text-align: center; font-size: 12px; color: var(--orca-muted-foreground); }
.quiet-bots { list-style: none; display: flex; flex-wrap: wrap; justify-content: center; gap: 2px 4px; margin: 2px 0 0; padding: 0; font-size: 12px; }
.quiet-bots li { max-width: 100%; }
.quiet-bots button { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; font: inherit; text-align: left; overflow-wrap: anywhere; padding: 3px 7px; border: 0; border-radius: 6px; background: none; color: var(--orca-foreground); cursor: pointer; }
.quiet-bots button:hover { background: var(--orca-accent); }
.quiet-bots button[aria-pressed="true"] { box-shadow: inset 0 0 0 1.5px #6366f1; background: var(--orca-accent); }
.quiet-bots .key-dot { flex: none; }
`
