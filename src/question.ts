// The text a bot writes for an item in Needs you: background, then what it asks, as a line ending
// in "?" with its answers as a list under it. This finds the questions and draws the little
// markdown bots use. Links show their label and are not clickable: the panel opens no web page.
import { esc } from './graph'

export type Ask = { question: string; options: string[] }

const BULLET = /^\s*[-*•]\s+(.*)$/
const INLINE = /`([^`\n]+)`|\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)|\*\*(.+?)\*\*/g

function withoutMarks(text: string): string {
  return text.replace(INLINE, (_all, code?: string, label?: string, _url?: string, bold?: string) => code ?? withoutMarks(label ?? bold ?? ''))
}

/** The text without its markdown and with single spaces, to compare or to cut. */
export function plainText(text: string): string {
  return withoutMarks(text).replace(/\s+/g, ' ').trim()
}

/** The index of the next line that is not blank, from `i` on. */
function skipBlank(lines: readonly string[], i: number): number {
  while (i < lines.length && !lines[i].trim()) i++
  return i
}

/**
 * The questions the text asks, in order, and the rest of it. A question is a line ending in "?"
 * followed by a list; a "?" with no list under it stays in the rest, since nothing says it is the
 * decision.
 */
export function splitQuestion(text: string): { asks: Ask[]; rest: string } {
  const lines = text.split('\n')
  const asks: Ask[] = []
  const rest: string[] = []
  let i = 0
  while (i < lines.length) {
    let next = skipBlank(lines, i + 1)
    if (!plainText(lines[i]).endsWith('?') || BULLET.test(lines[i]) || !BULLET.test(lines[next] ?? '')) {
      rest.push(lines[i++])
      continue
    }
    const ask: Ask = { question: plainText(lines[i]).replace(/^\d+[.)]\s+/, ''), options: [] }
    for (let option = BULLET.exec(lines[next]); option; option = BULLET.exec(lines[next] ?? '')) {
      ask.options.push(option[1].trim())
      i = next + 1
      next = skipBlank(lines, i)
    }
    asks.push(ask)
  }
  return { asks, rest: rest.join('\n').trim() }
}

/** One line's bold, code and links as HTML; everything else is escaped. */
export function inlineHtml(text: string): string {
  let out = ''
  let at = 0
  for (const m of text.matchAll(INLINE)) {
    out += esc(text.slice(at, m.index))
    if (m[1] !== undefined) out += `<code>${esc(m[1])}</code>`
    else if (m[2] !== undefined) out += `<span class="ref" title="${esc(m[3])}">${inlineHtml(m[2])}</span>`
    else out += `<b>${inlineHtml(m[4])}</b>`
    at = m.index + m[0].length
  }
  return out + esc(text.slice(at))
}

/** A whole text as paragraphs and lists; single line breaks are kept. */
export function textHtml(text: string): string {
  const out: string[] = []
  let lines: string[] = []
  let items: string[] = []
  const flush = () => {
    if (lines.length > 0) out.push(`<p>${lines.map(inlineHtml).join('<br>')}</p>`)
    if (items.length > 0) out.push(`<ul>${items.map((i) => `<li>${inlineHtml(i)}</li>`).join('')}</ul>`)
    lines = []
    items = []
  }
  for (const line of text.split('\n')) {
    const bullet = BULLET.exec(line)
    if (!line.trim()) flush()
    else if (bullet) {
      if (lines.length > 0) flush()
      items.push(bullet[1])
    } else {
      if (items.length > 0) flush()
      lines.push(line)
    }
  }
  flush()
  return `<div class="text">${out.join('')}</div>`
}

/** One answer: "Approve it (recommended): a worker opens the PR" as its label, a tag and the why. */
export function optionHtml(option: string): string {
  const recommended = /\s*\(recommended\)/i
  const text = option.replace(recommended, '')
  const parts = /^([^:`[\]]{2,70}):\s+(.+)$/.exec(text)
  return (
    `<li>${inlineHtml(parts ? parts[1] : text)}` +
    (recommended.test(option) ? ' <span class="tag">recommended</span>' : '') +
    (parts ? ` <span class="why">${inlineHtml(parts[2])}</span>` : '') +
    '</li>'
  )
}
