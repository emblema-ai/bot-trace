// What's new, in the panel: the last tab, with every version of news.ts, and one quiet line after an update that
// leads to it. Pure.
import { attr, esc, icon } from './parts'
import { NEWS, VERSION, isNewer, newsSince, type Entry } from './news'

/** Names a version that folds open, in the panel's memory of which are open. */
export const newsKey = (version: string): string => `news ${version}`

/** So many versions are open at most when somebody comes to the tab: who updates after months gets no wall of text. */
const OPEN_AT_FIRST = 3
/** What is open when somebody comes to the tab: the installed version, and what is new to them. By `newsKey`. */
export const openAtFirst = (since: string, news: readonly Entry[] = NEWS): string[] =>
  news.slice(0, Math.min(Math.max(newsSince(since, news).length, 1), OPEN_AT_FIRST)).map((e) => newsKey(e.version))

/** The last line of the header of the other tabs, so that the number of what needs the user stays over it. `known`: up
 * to which version the user knows what is new. */
export const newsLine = (known: string): string =>
  newsSince(known).length === 0
    ? ''
    : `<div class="news-line"><button class="news-open" data-action="news">Updated to ${VERSION} · <u>What's new</u></button>` +
      '<button class="quiet" data-action="news-close" title="Close this line">Close</button></div>'

/** The first sentence of a line says what changed; the others explain it, and stand back. */
function sentences(line: string): string {
  const first = /^.+?\.(?= [A-Z"])/.exec(line)?.[0] ?? line
  return esc(first) + (first === line ? '' : `<span>${esc(line.slice(first.length))}</span>`)
}

const DAY = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' })

/** One version: a head that opens and shuts it, and its lines. A shut one shows how its first line begins. */
function version(e: Entry, since: string, folds: ReadonlySet<string>): string {
  const key = newsKey(e.version)
  const open = folds.has(key)
  const id = key.replace(/\W/g, '-')
  const installed = e.version === VERSION
  return (
    `<li class="news${installed ? ' installed' : ''}"><h3><button data-action="fold"${attr('data-key', key)} aria-expanded="${open}"${open ? ` aria-controls="${id}"` : ''}>` +
    `<b>${esc(e.version)}</b>` +
    (installed ? '<span class="news-tag">Installed</span>' : '') +
    (isNewer(e.version, since) ? '<span class="news-tag new">New</span>' : '') +
    (e.date === null ? '' : `<time datetime="${e.date}">${DAY.format(new Date(e.date))}</time>`) +
    (open ? '' : `<span class="news-begins">${esc(e.lines[0])}</span>`) +
    `${icon('down')}</button></h3>` +
    (open ? `<ul id="${id}">${e.lines.map((l) => `<li>${sentences(l)}</li>`).join('')}</ul>` : '') +
    '</li>'
  )
}

/** The tab: every version, the newest first. `since`: up to which one the user knew it before they came; what came
 * after that is marked. `folds`: which are open. Nothing here goes by the time or by what was read, so a redraw
 * changes nothing and the page keeps its place. */
export function renderNewsTab(since: string, folds: ReadonlySet<string>): string {
  const top = Math.max(newsSince(since).length, 1)
  const list = (news: readonly Entry[]) => `<ul class="news-list">${news.map((e) => version(e, since, folds)).join('')}</ul>`
  return list(NEWS.slice(0, top)) + (top < NEWS.length ? `<h2 class="news-before">Earlier versions</h2>${list(NEWS.slice(top))}` : '')
}

export const NEWS_CSS = `
.news-line { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 24px; font-size: 12px; color: var(--orca-muted-foreground); }
.news-line .quiet { flex: none; padding-block: 2px; margin-right: -6px; }
.news-open { font: inherit; color: inherit; background: none; border: 0; padding: 2px 0; text-align: left; cursor: pointer; }
.news-open u { text-decoration-color: var(--bt-line); text-underline-offset: 3px; }
.news-open:hover { color: var(--orca-foreground); }
.news-list { list-style: none; margin: 0; padding: 0; }
.news-before { margin: 22px 12px 4px; font-size: 12px; color: var(--orca-muted-foreground); }
.news h3 { margin: 0; font-size: inherit; font-weight: 400; color: inherit; }
.news button { display: flex; align-items: baseline; gap: 8px; width: 100%; padding: 8px 12px; font: inherit; text-align: left; border: 0; border-radius: 8px; background: none; color: var(--orca-foreground); cursor: pointer; }
.news button:hover { background: var(--bt-raise); }
.news b { flex: none; min-width: 46px; font-size: 14px; font-weight: 650; font-variant-numeric: tabular-nums; }
.news time { order: 1; flex: none; margin-left: auto; font-size: 12px; color: var(--orca-muted-foreground); }
.news .icon { order: 2; align-self: center; margin-left: auto; color: var(--orca-muted-foreground); }
.news time ~ .icon { margin-left: 0; }
.news-begins { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--orca-muted-foreground); }
.news-tag { flex: none; padding: 0 7px; font-size: 11px; font-weight: 600; border-radius: 999px; background: color-mix(in srgb, var(--orca-foreground) 12%, transparent); }
.news-tag.new { color: color-mix(in srgb, #6366f1 60%, var(--orca-foreground)); background: color-mix(in srgb, #6366f1 20%, transparent); }
.news ul { list-style: disc; max-width: 68ch; margin: 2px 12px 16px; padding-left: 16px; line-height: 1.5; }
.news li { margin: 0 0 8px; overflow-wrap: anywhere; }
.news li::marker { color: var(--orca-muted-foreground); }
.news li span { color: var(--orca-muted-foreground); }
.news.installed { margin: 14px 0 6px; border: 1px solid var(--bt-line); border-radius: 12px; background: var(--bt-raise); }
.news.installed b { font-size: 20px; font-weight: 700; letter-spacing: -.01em; }
.news.installed button { padding-top: 12px; }
@media (max-width: 440px) {
  .news button { flex-wrap: wrap; gap: 2px 8px; }
  .news-begins { order: 3; flex-basis: 100%; }
}
`
