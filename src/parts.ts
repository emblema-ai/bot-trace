// The small pieces of HTML and text that more than one of the panel's views use. Pure functions;
// every text read from Orca goes through `esc`.
export function esc(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)
}

/** "35m", "4h 10m", "2d 4h". */
export function span(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000))
  if (m < 1) return 'under a minute'
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`
  const d = Math.floor(h / 24)
  return h % 24 ? `${d}d ${h % 24}h` : `${d}d`
}

/** "14:02" on the reference's day, "12-11 14:02" on any other; UTC, as Orca's mail is. */
export function hhmm(at: number, reference: number): string {
  const d = new Date(at).toISOString()
  return d.slice(0, 10) === new Date(reference).toISOString().slice(0, 10) ? d.slice(11, 16) : `${d.slice(5, 10)} ${d.slice(11, 16)}`
}

/** What a terminal acts on, and what ends a line. This and INVISIBLE go inside [ ], with the flag u. */
export const CONTROL = String.raw`\p{Cc}\u2028\u2029`
/**
 * What nobody sees but a language model reads: zero-width, tag and filler characters, variation
 * selectors, and the marks that turn the reading direction around.
 */
export const INVISIBLE = String.raw`\p{Default_Ignorable_Code_Point}\ufff9-\ufffb`
const CONTROLS = new RegExp(`[${CONTROL}]+`, 'gu')
const INVISIBLES = new RegExp(`[${INVISIBLE}]+`, 'gu')

/**
 * For text outside the panel, without both. Titles, names and errors come from mail and items anyone
 * may have written.
 */
export const plain = (text: string): string => text.replace(CONTROLS, ' ').replace(INVISIBLES, '')

/** The order of names. It is the same on every computer: that of its own language would put Chinese names first on one
 * and last on another. */
export const byName: (a: string, b: string) => number = new Intl.Collator('en').compare

/** A full path of Windows: "C:\work", "C:/work" or "\\server\work". A paired server can send one to any computer. */
export const isWindowsPath = (path: string): boolean => /^([a-z]:|\\)[\\/]/i.test(path)
/** The last folder or file of a path. On other systems a name may have a `\` in it. */
export const lastName = (path: string): string => path.split(isWindowsPath(path) ? /[\\/]/ : '/').pop() || path
/** The same text for one folder: on Windows Orca prints both kinds of slashes, and capitals make no other folder. */
export const pathKey = (path: string): string => (isWindowsPath(path) ? path.replaceAll('/', '\\').toLowerCase() : path)

export function attr(name: string, value: string): string {
  return ` ${name}="${esc(value)}"`
}

/** How wide a character is, in parts of the font size: rather a little too wide than too narrow. */
function charWidth(c: string): number {
  // Chinese, Japanese and Korean characters and emoji take a full square.
  if ((c.codePointAt(0) ?? 0) >= 0x1100) return 1.1
  if (/[iljtfrI.,:;'|!()[\] ]/.test(c)) return 0.38
  if (/[mwMW@%]/.test(c)) return 0.92
  return /[A-Z0-9]/.test(c) ? 0.7 : 0.6
}

/** About how wide a text is, for placing it without measuring, which only the page could do. */
export function textWidth(text: string, size: number): number {
  let sum = 0
  for (const c of text) sum += charWidth(c)
  return sum * size
}

/** The text, cut with "…" where it gets wider than `room`. */
export function cutText(text: string, room: number, size: number): string {
  if (textWidth(text, size) <= room) return text
  const chars = [...text]
  while (chars.length > 1 && textWidth(`${chars.join('')}…`, size) > room) chars.pop()
  return `${chars.join('').trimEnd()}…`
}

/** Breaks a text into at most two lines that fit `room`, at spaces when it can. */
export function twoLines(text: string, room: number, size: number): string[] {
  if (textWidth(text, size) <= room) return [text]
  const words = text.split(' ')
  let first = words.shift() ?? ''
  if (textWidth(first, size) > room) return [cutText(text, room, size)]
  while (words.length > 0 && textWidth(`${first} ${words[0]}`, size) <= room) first = `${first} ${words.shift()}`
  return words.length > 0 ? [first, cutText(words.join(' '), room, size)] : [first]
}

const ICONS = { warn: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4M12 17h.01', open: 'M7 17 17 7M8 7h9v9', down: 'm6 9 6 6 6-6', sparkles: 'M9.94 15.5A2 2 0 0 0 8.5 14.06l-6.14-1.58a.5.5 0 0 1 0-.96L8.5 9.94A2 2 0 0 0 9.94 8.5l1.58-6.14a.5.5 0 0 1 .96 0l1.58 6.14a2 2 0 0 0 1.44 1.44l6.14 1.58a.5.5 0 0 1 0 .96l-6.14 1.58a2 2 0 0 0-1.44 1.44l-1.58 6.14a.5.5 0 0 1-.96 0zM20 3v4M22 5h-4' }
export function icon(name: keyof typeof ICONS): string {
  return `<svg class="icon ${name}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

/** The button that unfolds what `key` names, and folds it again. */
export function foldButton(key: string, label: string, open: boolean, title = ''): string {
  return `<button class="quiet" data-action="fold"${attr('data-key', key)}${title ? attr('title', title) : ''} aria-expanded="${open}">${esc(open ? 'Show less' : label)}${icon('down')}</button>`
}

/**
 * What pressing Open item did, by item key, or Open chat, by the button's own key (the same bot may
 * have one in several places); kept by the panel while it is open. `number`: null for a chat.
 */
export type OpenState =
  | { state: 'opening' }
  | { state: 'opened'; bot: string; number: number | null }
  | { state: 'failed'; error: string }

/** An item the Open item button can open: its key is `<server>:<number>`. */
export type OpenableItem = { key: string; bot: string; number: number; botId: string | null }

/** What the last press of an open button did, for beside it. `what` could not be opened. */
export function openNote(s: OpenState | undefined, what: string): string {
  if (s?.state === 'failed') return `<span class="chat-error">${esc(`Could not open ${what}: ${s.error}`)}</span>`
  if (s?.state === 'opened') return `<span class="meta">${esc(s.number === null ? `Opened ${s.bot}.` : `Opened item ${s.number} of ${s.bot}.`)}</span>`
  return ''
}

/** The Open item button and what its last press did, or null when the bot's id is not known. */
export function openButton(i: OpenableItem, states: Readonly<Record<string, OpenState>>, label: string, cls: string): { button: string; note: string } | null {
  if (!i.botId) return null
  const s = states[i.key]
  const opening = s?.state === 'opening'
  const title = `Open ${i.bot}'s item ${i.number} in Orca`
  return {
    button:
      `<button class="open-item ${cls}" data-action="open-item"${attr('data-key', i.key)}${attr('title', title)}${opening ? ' disabled' : ''}>` +
      `${esc(opening ? 'Opening…' : label)}${icon('open')}</button>`,
    note: openNote(s, 'the item')
  }
}

/** A bot whose chat can be opened, when Orca gave its id: `server` is the Orca it lives on. */
export type OpenableBot = { bot: string; server: string; id: string | null }

/**
 * The Open chat button and what its last press did, or null when the bot's id is not known. Orca
 * shows the bot and its Home chat; `key` names this one button.
 */
export function chatButton(of: OpenableBot, key: string, states: Readonly<Record<string, OpenState>>, label: string, cls: string): { button: string; note: string } | null {
  if (!of.id) return null
  const s = states[key]
  const opening = s?.state === 'opening'
  return {
    button:
      `<button class="open-item ${cls}" data-action="open-chat"${attr('data-key', key)}${attr('data-server', of.server)}${attr('data-name', of.bot)}${attr('title', `Show ${of.bot} and its Home chat in Orca`)}${opening ? ' disabled' : ''}>` +
      `${esc(opening ? 'Opening…' : label)}${icon('open')}</button>`,
    note: openNote(s, `the chat of ${of.bot}`)
  }
}
