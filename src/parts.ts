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

export function attr(name: string, value: string): string {
  return ` ${name}="${esc(value)}"`
}

const ICONS = { open: 'M7 17 17 7M8 7h9v9', down: 'm6 9 6 6 6-6', sparkles: 'M9.94 15.5A2 2 0 0 0 8.5 14.06l-6.14-1.58a.5.5 0 0 1 0-.96L8.5 9.94A2 2 0 0 0 9.94 8.5l1.58-6.14a.5.5 0 0 1 .96 0l1.58 6.14a2 2 0 0 0 1.44 1.44l6.14 1.58a.5.5 0 0 1 0 .96l-6.14 1.58a2 2 0 0 0-1.44 1.44l-1.58 6.14a.5.5 0 0 1-.96 0zM20 3v4M22 5h-4' }
export function icon(name: keyof typeof ICONS): string {
  return `<svg class="icon ${name}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

/** The button that unfolds what `key` names, and folds it again. */
export function foldButton(key: string, label: string, open: boolean): string {
  return `<button class="quiet" data-action="fold"${attr('data-key', key)} aria-expanded="${open}">${esc(open ? 'Show less' : label)}${icon('down')}</button>`
}

/** What pressing Open item did, by item key; kept by the panel while it is open. */
export type OpenState =
  | { state: 'opening' }
  | { state: 'opened'; bot: string; number: number }
  | { state: 'failed'; error: string }

/** An item the Open item button can open: its key is `<server>:<number>`. */
export type OpenableItem = { key: string; bot: string; number: number; botId: string | null }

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
    note:
      s?.state === 'failed'
        ? `<span class="chat-error">${esc(`Could not open the item: ${s.error}`)}</span>`
        : s?.state === 'opened'
          ? `<span class="meta">${esc(`Opened item ${s.number} of ${s.bot}.`)}</span>`
          : ''
  }
}
