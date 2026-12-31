// The bots with next to nothing going on in the picked period take no place in the Circle, so that the others have the
// room. One line under it says how many they are, and a click on it names them. Pure.
import { HOST_COLORS } from './device-colors'
import { isQuiet, runningBots, type Graph, type GraphNode } from './graph'
import { deviceDot } from './live-view'
import { HOUR } from './model'
import { attr, esc, icon, plural } from './parts'
import type { Snapshot } from './snapshot'
import type { BotTime } from './time'

/** The working time has to be counted for this long before a bot without any is left out: on a new install it is
 * not known yet who works. */
const KNOWN_AFTER = 1 * HOUR

/**
 * Hardly any work counts as none, as one mail to all bots gives each of them some minutes of it: less than FEW in the
 * period, and less than this part of the time of the bot that worked most. Both have to hold. With the first alone
 * the Circle would be empty where every bot works a few minutes a day; with the second alone half an hour would be
 * nothing beside a bot that ran all day.
 */
const FEW = 10 * 60_000
const FEW_OF_LONGEST = 0.02
const hardlyAny = (time: number, longest: number) => time === 0 || (time < FEW && time < FEW_OF_LONGEST * longest)

/**
 * The graph without the quiet bots, and these, by the device they live on and then by name. Quiet is who has no
 * mail with another bot and hardly any working time in the period, no open worker and no chat at work, nothing that
 * needs the user and nothing stuck. A worker on a server that cannot be reached now counts as open. No line is lost,
 * as a bot with a line is not quiet. The bot that worked most is the one of this graph, whose ring is full: it always
 * stays, so the Circle is never empty while one of its bots worked. `picked`: the bot of the filter, which stays, as
 * it is the one asked for.
 */
export function withoutQuiet(g: Graph, snap: Snapshot, times: ReadonlyMap<string | null, BotTime> | null, picked: string): { graph: Graph; quiet: GraphNode[] } {
  if (!times || !snap.workTimes || snap.workTimes.since > g.now - KNOWN_AFTER) return { graph: g, quiet: [] }
  const running = runningBots(snap)
  const timeOf = (n: GraphNode) => times.get(n.id)?.all ?? 0
  const longest = Math.max(...g.nodes.map(timeOf))
  const isOut = (n: GraphNode) => isQuiet(n) && !running.has(n.id) && hardlyAny(timeOf(n), longest) && n.id !== picked
  return { graph: { ...g, nodes: g.nodes.filter((n) => !isOut(n)) }, quiet: g.nodes.filter(isOut).sort((a, b) => placeOf(a, snap.macs) - placeOf(b, snap.macs)) }
}

const placeOf = (n: GraphNode, macs: readonly string[]) => (n.mac !== null && macs.includes(n.mac) ? macs.indexOf(n.mac) : macs.length)

/**
 * What stands under the Circle: that nobody was active, if so, and the line with the number of quiet bots, which
 * opens their names. A name has the id of its bot as a dot of the graph has, so a click on it does the same
 * (src/panel.ts). Empty when nobody is quiet and somebody is in the Circle.
 */
export function renderQuiet(quiet: readonly GraphNode[], of: { graph: Graph; open: boolean; selected: string | null; colors: ReadonlyMap<string, number>; period: string }): string {
  const { open, period } = of
  const name = (n: GraphNode) =>
    `<li><button${attr('data-node', n.id)} aria-pressed="${n.id === of.selected}"${attr('title', `${n.label} on ${n.mac ?? 'a server that is not known'}`)}>${deviceDot(of.colors.get(n.mac ?? '') ?? HOST_COLORS)}${esc(n.label)}</button></li>`
  return (
    (of.graph.nodes.some((n) => n.kind === 'bot') ? '' : `<p class="nobody">${esc(`No bot was active in ${period}.`)}</p>`) +
    (quiet.length === 0
      ? ''
      : `<div class="quiet-line"><button class="quiet" data-action="quiet-bots" aria-expanded="${open}"${open ? ' aria-controls="quiet-bots"' : ''}${attr('title', `No mail, hardly any work, and nothing that needs you or is stuck in ${period}. ${open ? 'Hide' : 'Show'} their names`)}>${plural(quiet.length, 'quiet bot')}${icon('down')}</button></div>` +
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
