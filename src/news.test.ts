// What's new: one text for the panel, CHANGELOG.md and the release, the tab that shows it, and who sees the line after
// an update. What a click and a redraw do is in panel.test.ts.
import { readFileSync } from 'node:fs'
import { assert, test } from 'orca/testing'
import { DEMO_NOW, demoDetail, demoList, demoViews } from '../test/demo'
import { NEWS, VERSION, changelog, entryText, isNewer, knownVersion, newsSince, type Entry } from './news'
import { newsKey, openAtFirst } from './news-view'
import { nowOf, nowText } from './now'
import { esc, textWidth } from './parts'
import { DEFAULT_UI, TABS, normalizeUi, renderApp, type Tab, type UiState, type ViewInput } from './view'

const file = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8')
const LINE = `Updated to ${VERSION} · <u>What's new</u>`
const BEFORE = NEWS[1].version

const ALL_OPEN = new Set(NEWS.map((e) => newsKey(e.version)))
const show = (ui: Partial<UiState> = {}, more: Partial<ViewInput> = {}) =>
  renderApp({ answer: demoList(), busy: false, requestError: null, detail: undefined, ui: { ...DEFAULT_UI, ...ui }, now: DEMO_NOW, width: 580, timeZone: 'UTC', ...more })
/** The tab, with what is open when somebody comes who knew it up to this version. */
const tab = (since: string, folds: ReadonlySet<string> = new Set(openAtFirst(since))) => show({ tab: 'news', known: VERSION }, { newsSince: since, folds })
/** The entries of the tab, from the top. */
const entries = (html: string) =>
  html
    .split('<li class="news')
    .slice(1)
    .map((e) => ({ version: /<b>(.*?)<\/b>/.exec(e)![1], date: /<time datetime="(.*?)">/.exec(e)?.[1] ?? null, installed: e.includes('>Installed<'), isNew: e.includes('>New<'), open: e.includes('aria-expanded="true"'), lines: [...e.matchAll(/<li>(.*?)<\/li>/g)].map((m) => m[1].replace(/<\/?span>/g, '')) }))
const versions = (from: number, to?: number) => NEWS.slice(from, to).map((e) => e.version)

test('the version of the plugin has the newest entry, and CHANGELOG.md is what the panel shows', () => {
  assert.equal(VERSION, (JSON.parse(file('orca-plugin.json')) as { version: string }).version, 'write what is new in src/news.ts')
  assert.equal(file('CHANGELOG.md'), changelog(), 'run `bun tools/changelog.ts`')
  assert.match(file('README.md'), /\]\(CHANGELOG\.md\)/)
  // Every entry, the newest first, with its date and all its lines.
  const all = entries(tab(VERSION, ALL_OPEN))
  assert.deepEqual(all.map(({ version, date, lines }) => ({ version, date, lines })), NEWS.map((e) => ({ version: e.version, date: e.date, lines: e.lines.map(esc) })))
  assert.deepEqual(all.map((e) => `${e.version}${e.date ? ` (${e.date})` : ''}`), [...file('CHANGELOG.md').matchAll(/^## (.+)/gm)].map((m) => m[1]))
})

test('an entry is short plain text, and the newest version is the first', () => {
  NEWS.forEach((e, i) => {
    const text = entryText(e)
    assert.ok(text.length <= 2000, `${e.version} has ${text.length} characters`)
    assert.ok(e.lines.length >= 1 && e.lines.length <= 5, e.version)
    for (const line of e.lines) assert.match(line, /^[A-Z"][^\n`*_<>#[\]]*[.]$/, e.version)
    // Only the newest can still be without the day of its tag.
    assert.match(e.date ?? (i === 0 ? '2026-12-29' : ''), /^\d{4}-\d\d-\d\d$/, e.version)
    if (i > 0) assert.ok(isNewer(NEWS[i - 1].version, e.version) && (NEWS[i - 1].date ?? '9') >= (e.date ?? ''), e.version)
  })
  const heading = (date: string | null) => changelog([{ version: '1.2.0', date, lines: ['A.'] }]).split('\n')[2]
  assert.deepEqual([heading('2027-01-01'), heading(null)], ['## 1.2.0 (2027-01-01)', '## 1.2.0'])
})

test('versions are compared by their numbers, and what is new begins after the one somebody knows', () => {
  assert.deepEqual([isNewer('0.10.0', '0.9.0'), isNewer('0.9.0', '0.10.0'), isNewer('1.0.0', '1.0.0'), isNewer('1.0.0', '0.99.9'), isNewer('0.17.1', '0.17.0')], [true, false, false, true, true])
  const news = ['0.20.0', '0.19.1', '0.19.0', '0.18.0'].map((version): Entry => ({ version, date: '2027-01-01', lines: ['.'] }))
  const since = (version: string) => newsSince(version, news).map((e) => e.version)
  assert.deepEqual(since('0.19.0'), ['0.20.0', '0.19.1'])
  assert.deepEqual(since('0.18.5'), ['0.20.0', '0.19.1', '0.19.0'])
  assert.deepEqual([since('0.20.0'), since('0.21.0')], [[], []])
  // A panel that never stored anything is new here; one that stored no version is from before 0.18.0.
  assert.deepEqual([null, undefined, {}, { tab: 'graph' }, { known: 'soon' }, { known: 18 }, { known: '0.18.0' }].map((stored) => knownVersion(stored, news)), ['0.20.0', '0.20.0', '0.19.1', '0.19.1', '0.19.1', '0.19.1', '0.18.0'])
})

test('one line after an update, on every tab but its own; none for who is new here, and none once it was read', () => {
  assert.ok(!show(normalizeUi(null)).includes(LINE))
  const { known: _, ...old } = { ...DEFAULT_UI, bot: 'Docs Bot' }
  assert.ok(show(normalizeUi(old)).includes(LINE), 'from a version that stored none')
  assert.equal(normalizeUi(old).bot, 'Docs Bot')
  for (const tab of Object.keys(TABS) as Tab[]) assert.equal(show({ tab, known: BEFORE }).split(LINE).length, tab === 'news' ? 1 : 2, tab)
  // What the panel stores when it was read or closed, and reads after a restart.
  const after = normalizeUi(JSON.parse(JSON.stringify({ ...DEFAULT_UI, known: VERSION })))
  assert.ok(!show(after).includes(LINE))
  assert.ok(!show({ known: '99.0.0' }).includes(LINE), 'an older version that is installed again')
  // A trace has the panel for itself, and no tab has a line at its foot any more.
  assert.ok(!/news-/.test(show({ trace: 'tr_1', known: BEFORE })))
  for (const tab of Object.keys(TABS) as Tab[]) assert.ok(show({ tab }).endsWith('</main></div>') && !show({ tab }).includes('<footer'), tab)
})

test('it stays under the number of what needs you, and in one line at 300 px', () => {
  const html = show({ known: BEFORE })
  const at = html.indexOf('news-line')
  assert.ok(html.indexOf('needs you <b>') > 0 && html.indexOf('needs you <b>') < at && at < html.indexOf('<main>'))
  assert.ok(textWidth(`Updated to 0.99.99 · What's new`, 12) + 8 + textWidth('Close', 12) + 12 <= 300 - 24)
})

test('the tab marks what came after the version somebody knew, and nothing else', () => {
  for (const known of [0, 1, 3, NEWS.length - 1]) {
    const all = entries(tab(NEWS[known].version))
    assert.deepEqual(all.map((e) => e.version), versions(0))
    assert.deepEqual(all.filter((e) => e.isNew).map((e) => e.version), versions(0, known), `known: ${NEWS[known].version}`)
    assert.deepEqual(all.filter((e) => e.installed).map((e) => e.version), [VERSION])
    // Those the user knows stand under a heading of their own.
    assert.equal(entries(tab(NEWS[known].version).split('Earlier versions')[0]).length, Math.max(known, 1))
  }
  assert.ok(!tab('0.1.0').includes('Earlier versions'), 'all of it is new')
  assert.ok(!entries(tab('99.0.0')).some((e) => e.isNew), 'an older version that is installed again')
})

test('open from the start: the installed version and what is new, three at most; the others show how they begin', () => {
  const open = (since: string) => entries(tab(since)).filter((e) => e.open).map((e) => e.version)
  assert.deepEqual([open(VERSION), open(BEFORE), open(NEWS[2].version), open(NEWS[9].version), open('99.0.0')], [versions(0, 1), versions(0, 1), versions(0, 2), versions(0, 3), versions(0, 1)])
  const shut = tab(VERSION).split('<li class="news').at(-1)!
  assert.ok(shut.includes(`<span class="news-begins">${esc(NEWS.at(-1)!.lines[0])}</span>`) && !shut.includes('<ul id='))
  // The first sentence of a line says what changed; what explains it stands back.
  const lines = [...tab(VERSION, ALL_OPEN).matchAll(/<li>(.*?)(?:<span>(.*?)<\/span>)?<\/li>/g)]
  assert.ok(lines.length > 60 && lines.some((m) => m[2]) && lines.every((m) => /\.$/.test(m[1]) && !/\. [A-Z]/.test(m[1])))
})

test('the tab needs nothing that was read: no filter, no counts, and it shows before the first answer', () => {
  for (const answer of [null, demoList(), { snapshot: null, refreshing: false, error: 'Bot Trace cannot find the orca CLI on this machine.' }]) {
    const html = show({ tab: 'news', mac: 'Build Box', bot: 'Docs Bot' }, { answer })
    assert.equal(entries(html).length, NEWS.length)
    assert.ok(!/data-filter|class="chips|data-legend|Reading the bots|Nothing to show yet/.test(html))
  }
})

test('the five tabs in their order, one stop for the Tab key, named for a screen reader', () => {
  assert.deepEqual(Object.values(TABS), ['Graph', 'Timeline', 'Metrics', 'Devices', "What's new"])
  for (const at of Object.keys(TABS) as Tab[]) {
    const html = show({ tab: at })
    const row = /<div class="tabs" role="tablist" aria-label="Bot Trace">(.*?)<\/div>/.exec(html)![1]
    const tabs = [...row.matchAll(/<button role="tab" class="tab" id="tab-(\w+)" data-tab="(\w+)" aria-selected="(\w+)" aria-controls="tab-page" tabindex="(-?\d)">(.*?)<\/button>/g)]
    assert.deepEqual(tabs.map((m) => m[5]), Object.values(TABS).map(esc))
    assert.deepEqual(tabs.map((m) => m[2]), Object.keys(TABS))
    assert.deepEqual(tabs.map((m) => [m[1] === m[2], m[3], m[4]]), Object.keys(TABS).map((t) => [true, String(t === at), t === at ? '0' : '-1']))
    assert.ok(html.includes(`<div id="tab-page" role="tabpanel" aria-labelledby="tab-${at}">`))
  }
  // Over a trace no tab shows, so there is no page of one; the keyboard still gets to the tabs.
  const trace = show({ trace: 'tr_1' })
  assert.ok(!/tabpanel|aria-controls="tab-page"|aria-selected="true"/.test(trace) && trace.includes('tabindex="0">Graph<'))
  // In one line at 340 px, with 3 px at each side of a name, and at 300 in smaller letters with 2.
  for (const [width, size, side] of [[340, 13, 3], [300, 11.5, 2]]) {
    const row = Object.values(TABS).reduce((sum, name) => sum + textWidth(name, size) + 2 * side, 0)
    assert.ok(row <= width - 24, `${row} px at ${width}`)
  }
})

test('the tab that is gone is named nowhere: not in the panel, the README, the store or the text for the bots', () => {
  const snap = demoList().snapshot!
  const trace = demoViews().trace
  const pages = [
    ...(Object.keys(TABS) as Tab[]).map((tab) => show({ tab, known: BEFORE, explain: true }, { folds: ALL_OPEN })),
    ...Object.values(demoViews()).map((ui) => show(ui)),
    show(trace, { detail: demoDetail(trace.trace!) }),
    file('README.md'),
    file('CHANGELOG.md'),
    file('orca-plugin.json'),
    nowText(nowOf(snap)),
    JSON.stringify(nowOf(snap))
  ]
  for (const text of pages) assert.ok(!/\bball\b/i.test(text), text.slice(0, 200))
  assert.equal(normalizeUi({ tab: 'ball' }).tab, 'graph')
})
