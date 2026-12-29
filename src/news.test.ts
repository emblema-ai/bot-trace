// What's new: one text for the panel, CHANGELOG.md and the release, and who sees the line after an update.
import { readFileSync } from 'node:fs'
import { assert, test } from 'orca/testing'
import { DEMO_NOW, demoList } from '../test/demo'
import { NEWS, VERSION, changelog, entryText, isNewer, knownVersion, newsSince, type Entry } from './news'
import type { OpenNews } from './news-view'
import { textWidth } from './parts'
import { DEFAULT_UI, TABS, normalizeUi, renderApp, type Tab, type UiState } from './view'

const file = (name: string) => readFileSync(decodeURIComponent(new URL(`../${name}`, import.meta.url).pathname), 'utf8')
const LINE = `Updated to ${VERSION} · <u>What's new</u>`
const BEFORE = NEWS[1].version

const show = (ui: Partial<UiState> = {}, news: OpenNews = null) =>
  renderApp({ answer: demoList(), busy: false, requestError: null, detail: undefined, ui: { ...DEFAULT_UI, ...ui }, now: DEMO_NOW, width: 580, timeZone: 'UTC', news })
/** The versions whose entries show, from the top. */
const shown = (html: string) => [...html.matchAll(/<h3>(\d+\.\d+\.\d+)(?: <span>|<\/h3>)/g)].map((m) => m[1])

test('the version of the plugin has the newest entry, and CHANGELOG.md is what the panel shows', () => {
  assert.equal(VERSION, (JSON.parse(file('orca-plugin.json')) as { version: string }).version, 'write what is new in src/news.ts')
  assert.equal(file('CHANGELOG.md'), changelog(), 'run `bun tools/changelog.ts`')
  assert.match(file('README.md'), /\]\(CHANGELOG\.md\)/)
  const all = show({}, { at: 'foot' })
  assert.deepEqual(shown(all), [...file('CHANGELOG.md').matchAll(/^## (\S+)/gm)].map((m) => m[1]))
  assert.equal(all.match(/<footer[^]*<\/footer>/)?.[0].match(/<li>/g)?.length, file('CHANGELOG.md').match(/^- /gm)?.length)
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

test('one line after an update; none for who is new here, and none once it was opened or closed', () => {
  assert.ok(!show(normalizeUi(null)).includes(LINE))
  const { known: _, ...old } = { ...DEFAULT_UI, bot: 'Docs Bot' }
  assert.ok(show(normalizeUi(old)).includes(LINE), 'from a version that stored none')
  assert.equal(normalizeUi(old).bot, 'Docs Bot')
  for (const tab of Object.keys(TABS) as Tab[]) assert.equal(show({ tab, known: BEFORE }).split(LINE).length, 2, tab)
  // What the panel stores when it is opened or closed, and reads after a restart.
  const after = normalizeUi(JSON.parse(JSON.stringify({ ...DEFAULT_UI, known: VERSION })))
  assert.ok(!show(after).includes(LINE))
  assert.ok(!show({ known: '99.0.0' }).includes(LINE), 'an older version that is installed again')
})

test('it stays under the number of what needs you, and in one line at 300 px', () => {
  for (const news of [null, { at: 'top', since: BEFORE } as const]) {
    const html = show({ known: BEFORE }, news)
    const at = html.indexOf('news-line')
    assert.ok(html.indexOf('needs you <b>') > 0 && html.indexOf('needs you <b>') < at && at < html.indexOf('<main>'))
  }
  assert.ok(textWidth(`Updated to 0.99.99 · What's new`, 12) + 8 + textWidth('Close', 12) + 12 <= 300 - 24)
})

test('a click opens the entries since the version somebody knows, and the foot of each tab opens all', () => {
  const since = NEWS[3].version
  const open = show({ known: VERSION }, { at: 'top', since })
  assert.deepEqual(shown(open), NEWS.slice(0, 3).map((e) => e.version))
  assert.ok(!open.includes(LINE) && open.includes('data-action="news-close"'))
  assert.deepEqual(shown(show({}, { at: 'top', since: BEFORE })), [VERSION])
  for (const tab of Object.keys(TABS) as Tab[]) {
    const [shut, all] = [show({ tab }), show({ tab }, { at: 'foot' })]
    assert.match(shut, new RegExp(`</main><footer class="news-foot">Bot Trace ${VERSION.replaceAll('.', '\\.')} · <button[^>]*data-at="foot" aria-expanded="false"`), tab)
    assert.deepEqual([shown(shut), shown(all)], [[], NEWS.map((e) => e.version)], tab)
  }
  // A trace has the panel for itself.
  assert.ok(!/news-/.test(show({ trace: 'tr_1', known: BEFORE })))
})
