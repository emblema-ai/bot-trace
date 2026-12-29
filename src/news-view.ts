// What's new, in the panel: one quiet line after an update, and a small line at the foot of each tab for
// later. A click on either opens the entries of news.ts. Pure.
import { esc } from './parts'
import { NEWS, VERSION, newsSince, type Entry } from './news'

/** Where What's new is open. From the line after an update: with the versions after `since`. From the foot: with all. */
export type OpenNews = { at: 'top'; since: string } | { at: 'foot' } | null

const entries = (news: readonly Entry[]) => news.map((e) => `<h3>${esc(e.version)}${e.date === null ? '' : ` <span>${esc(e.date)}</span>`}</h3><ul>${e.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`).join('')

/** The last line of the header, so that the number of what needs the user stays over it. The entries are as high as
 * half of the panel at most and scroll by themselves. `known`: up to which version the user knows what is new. */
export function newsTop(known: string, open: OpenNews): string {
  if (open?.at === 'top')
    return (
      '<section class="news-box" aria-label="What\'s new"><div class="news-line"><h2>What\'s new</h2><button class="quiet" data-action="news-close">Close</button></div>' +
      `<div class="news" data-scroll="news" tabindex="0">${entries(newsSince(open.since))}</div></section>`
    )
  if (newsSince(known).length === 0) return ''
  return (
    `<div class="news-line"><button class="news-open" data-action="news" data-at="top">Updated to ${VERSION} · <u>What's new</u></button>` +
    '<button class="quiet" data-action="news-close" title="Close this line">Close</button></div>'
  )
}

export function newsFoot(open: OpenNews): string {
  const on = open?.at === 'foot'
  return (
    `<footer class="news-foot">Bot Trace ${VERSION} · <button class="news-open" data-action="news" data-at="foot" aria-expanded="${on}"><u>What's new</u></button>` +
    `${on ? `<div class="news">${entries(NEWS)}</div>` : ''}</footer>`
  )
}

export const NEWS_CSS = `
.news-line { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 24px; }
.news-line, .news-foot { font-size: 12px; color: var(--orca-muted-foreground); }
.news-line h2 { margin: 0; color: var(--orca-foreground); }
.news-line .quiet { flex: none; padding-block: 2px; margin-right: -6px; }
.news-open { font: inherit; color: inherit; background: none; border: 0; padding: 2px 0; text-align: left; cursor: pointer; }
.news-open u { text-decoration-color: var(--bt-line); text-underline-offset: 3px; }
.news-open:hover { color: var(--orca-foreground); }
.news-box { border: 1px solid var(--bt-line); border-radius: var(--orca-radius, 6px); padding: 6px 12px 0; margin: 4px 0 8px; }
.news-box .news { max-height: 45vh; overflow-y: auto; margin-right: -12px; padding: 0 12px 4px 0; }
.news-foot { border-top: 1px solid var(--bt-line); margin-top: 24px; padding-top: 8px; }
.news h3 { margin: 10px 0 4px; color: var(--orca-foreground); }
.news h3 span { margin-left: 4px; font-weight: 400; color: var(--orca-muted-foreground); }
.news ul { margin: 0 0 12px; padding-left: 16px; font-size: 12.5px; color: var(--orca-foreground); }
.news li { margin: 4px 0; overflow-wrap: anywhere; }
`
