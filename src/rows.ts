// What the layouts with a row for each bot share (Lines, Threads, Hubs and Over time): the order of
// the rows, a bot's dot and name in one, what it asks beside it, and the quiet bots below them all.
import { YOU, edgeGroup, isQuiet, markBoxes, n1, nodeDot, nodeGroup, nodeMarks, type Graph, type GraphEdge, type GraphNode, type Pen, type Placed } from './graph'
import type { NeedsYouItem } from './model'
import { cutText, esc, plural, span, textWidth } from './parts'
import { inRing, type Ring } from './ring'

export const ROW_R = 9
export const ROW_FONT = 12
/** A row gets no wider than this: its text and its age would be too far apart. */
export const ROWS_WIDE = 760

/** `y`: where its dot is. `items`: what waits on the user, the longest wait first. */
export type Row = { node: GraphNode; y: number; items: NeedsYouItem[] }
export type Rows = { rows: Row[]; quiet: GraphNode[]; y: Map<string, number>; bottom: number }

/** The width a layout draws in: the panel's, between the least that works and the most of use. */
export const widthOf = (width: number, most = ROWS_WIDE) => Math.min(most, Math.max(280, Math.round(width)))

/**
 * A row for each bot: first those that need the user, the longest wait on top, then the others in
 * the order of the ring, so that bots which write to each other are close and new mail moves nobody.
 * A bot with nothing to say goes to `quiet`. `isTall`: the row of this bot has a second line of text.
 */
export function rowsOf(g: Graph, ring: Ring, top: number, isTall: (n: GraphNode) => boolean): Rows {
  const items = new Map<string, NeedsYouItem[]>()
  for (const i of [...g.items].sort((a, b) => a.since - b.since)) items.set(i.bot, [...(items.get(i.bot) ?? []), i])
  const bots = inRing(g.nodes.filter((n) => n.kind === 'bot'), ring)
  const since = (n: GraphNode) => items.get(n.id)?.[0].since ?? Infinity
  const waiting = bots.filter((n) => items.has(n.id)).sort((a, b) => since(a) - since(b))
  const others = bots.filter((n) => !items.has(n.id) && !isQuiet(n))
  let edge = top
  const rows = [...waiting, ...others].map((node): Row => {
    const own = items.get(node.id) ?? []
    // Room for its ring and badge above, and for its live dots or the second line below.
    const up = node.needsYou > 0 || node.stuck > 0 ? 17 : 13
    const down = Math.max(isTall(node) ? 19 : 13, node.live.length > 0 ? ROW_R + 11 : node.stuck > 0 || node.idle ? 16 : 0)
    const y = edge + up
    edge = y + down
    return { node, y, items: own }
  })
  return { rows, quiet: bots.filter((n) => isQuiet(n)), y: new Map(rows.map((r) => [r.node.id, r.y])), bottom: edge }
}

/** The least room left of a row's dot: a long row of live dots fits there, beside the text. */
export const LEFT = 37

/** For rows that say what a bot asks under its name. */
export const asks = (n: GraphNode) => n.needsYou > 0

/** The dot of a row. A long row of live dots goes to the left, away from the text beside the dot. */
export function dotOf(node: GraphNode, x: number, y: number, r = ROW_R): Pick<Placed, 'x' | 'y' | 'r' | 'lean'> {
  if (node.live.length === 0) return { x, y, r }
  const dots = markBoxes(node, { x, y, r }).slice(-1)[0]
  return { x, y, r, lean: Math.max(3 - dots.left, Math.min(0, x + r + 5 - dots.right)) }
}

/** How far from the middle of a bot's dot a line ends: outside of its ring. */
export const gapOf = (n: GraphNode, r = ROW_R) => r + (n.stuck > 0 || n.idle ? 8 : 4)

/** "4h", "2d": only the biggest part, for where there is little room. */
export const shortAge = (ms: number) => (ms < 60_000 ? 'now' : span(ms).split(' ')[0])

const text = (cls: string, x: number, y: number, inner: string, end = false) => `<text class="${cls}" x="${n1(x)}" y="${n1(y)}"${end ? ' text-anchor="end"' : ''}>${inner}</text>`
export const hitBox = (cls: string, left: number, top: number, right: number, bottom: number) =>
  `<rect class="${cls}" x="${n1(left)}" y="${n1(top)}" width="${n1(Math.max(0, right - left))}" height="${n1(bottom - top)}"/>`

/**
 * A row with its dot at `x` and its text up to `right`: the bot is its dot and name, and its link to
 * You is what it asks, how long it has waited, and how many more there are. `more` is what a layout
 * adds to the bot.
 */
export function drawRow(pen: Pen, row: Row, x: number, right: number, more = ''): { node: string; edge: string } {
  const { node, y, items } = row
  const left = x + ROW_R + 10
  const first = items[0]
  const age = first ? shortAge(pen.g.now - first.since) : ''
  const rest = items.length > 1 ? `+${items.length - 1}` : ''
  // The age goes beside the name, or beside what the bot asks where there is little room for the name.
  const beside = first ? textWidth(`${rest}  ${age}`, ROW_FONT) + 8 : 0
  const isNarrow = right - left < 130
  const name = cutText(node.label, right - left - (isNarrow ? 0 : beside), ROW_FONT)
  const ask = first && pen.g.edges.find((e) => e.kind === 'needs-you' && e.from === node.id)
  return {
    node: nodeGroup(
      pen,
      node,
      hitBox('node-hit', x - ROW_R - 6, y - 16, left + textWidth(name, ROW_FONT) + 6, first ? y + 1 : y + 13) +
        nodeDot(node, { x, y, r: ROW_R }) +
        text(first ? 'node-label strong' : 'node-label', left, first ? y - 4 : y + 4, esc(name)) +
        nodeMarks(node, dotOf(node, x, y)) +
        more
    ),
    edge: ask
      ? edgeGroup(
          pen,
          ask,
          hitBox('ask-hit', left - 4, y - 16, right + 4, y + 18) +
            text('ask-age', right, isNarrow ? y + 11 : y - 4, `${rest ? `<tspan class="ask-more">${rest}</tspan> ` : ''}${esc(age)}`, true) +
            text('ask-text', left, y + 11, esc(cutText(first.title, right - left - (isNarrow ? beside : 0), ROW_FONT))),
          { as: 'ask' }
        )
      : ''
  }
}

const YOU_SIZE = 14
/** The room the row of You takes, with its badge. */
export const YOU_ROW = 42

/** You, in a row of its own over the others: all that waits, and a click for the list of it. */
export function drawYouRow(pen: Pen, x: number, top: number, right: number): string {
  const you = pen.g.nodes.find((n) => n.id === YOU)
  if (!you) return ''
  const y = top + 22
  const left = x + YOU_SIZE + 10
  const waits = `${you.needsYou === 1 ? 'waits' : 'wait'} on you`
  const all = you.needsYou > 0 ? [`${plural(you.needsYou, 'item')} ${waits}`, `${you.needsYou} ${waits}`] : ['Nothing waits on you', 'Nothing waits']
  const says = all.find((s) => textWidth(s, ROW_FONT) * 1.04 <= right - left) ?? all[1]
  return nodeGroup(pen, you, hitBox('node-hit', x - YOU_SIZE, y - 20, Math.min(right, left + textWidth(says, ROW_FONT)), y + 16) + youDot(you, x, y) + text('node-label strong', left, y + 4, esc(says)))
}

export function youDot(you: GraphNode, x: number, y: number): string {
  // The badge is a little further out than on a bot, so that it does not cover the word.
  return `${nodeDot(you, { x, y, r: YOU_SIZE })}<text class="you-label small" x="${n1(x - 0.5)}" y="${n1(y)}" dy="4.5">You</text>${nodeMarks(you, { x, y, r: YOU_SIZE + 3 })}`
}

/** The bots with nothing to say in the period, small and side by side under the rows. */
export function drawQuiet(pen: Pen, quiet: readonly GraphNode[], left: number, top: number, right: number): { html: string; bottom: number } {
  if (quiet.length === 0) return { html: '', bottom: top }
  const r = 5
  let x = left
  let y = top + 34
  const nodes = quiet.map((n) => {
    const name = cutText(n.label, right - left - 2 * r - 8, ROW_FONT)
    const wide = 2 * r + 6 + textWidth(name, ROW_FONT)
    if (x > left && x + wide > right) {
      x = left
      y += 22
    }
    const html = nodeGroup(pen, n, hitBox('node-hit', x - 3, y - 11, x + wide + 3, y + 11) + nodeDot(n, { x: x + r, y, r }) + text('node-label', x + 2 * r + 6, y + 4, esc(name)))
    x += wide + 14
    return html
  })
  return { html: text('aside', left, top + 16, esc(`Quiet in ${pen.period}`)) + nodes.join(''), bottom: y + 12 }
}

/** The line of a pair that a layout draws, with the two rows it joins. */
export function joined(rows: Rows, e: GraphEdge): { a: number; b: number } | null {
  const [a, b] = [rows.y.get(e.from), rows.y.get(e.to)]
  return e.kind === 'mail' && a !== undefined && b !== undefined ? { a, b } : null
}
