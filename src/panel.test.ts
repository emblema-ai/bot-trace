// The panel's own script on a small stand-in of a page (test/page.ts): what opens, what counts as read, and what a
// redraw leaves as it is.
import { assert, test } from 'orca/testing'
import { DEMO_NOW, demoList } from '../test/demo'
import { openPanel, type Page } from '../test/page'
import { NEWS, VERSION } from './news'
import { DEFAULT_UI, type UiState } from './view'

const LINE = `Updated to ${VERSION}`
const versions = (from: number, to?: number) => NEWS.slice(from, to).map((e) => e.version)
const open = (ui?: unknown, how?: { panel?: boolean; window?: boolean }) => openPanel(demoList(), DEMO_NOW, ui, how)
const after = (known: string, more: Partial<UiState> = {}) => ({ ...DEFAULT_UI, known, ...more })

const tabOf = (p: Page) => /data-tab="(\w+)" aria-selected="true"/.exec(p.html)?.[1]
const storedKnown = (p: Page) => (p.stored.ui as UiState | undefined)?.known
/** The versions of the tab What's new that have this in their head. */
const heads = (p: Page, what: string) => [...p.html.matchAll(/<li class="news[^]*?<\/button>/g)].filter((m) => m[0].includes(what)).map((m) => /<b>(.*?)<\/b>/.exec(m[0])![1])
const marked = (p: Page) => heads(p, '>New<')
const unfolded = (p: Page) => heads(p, 'aria-expanded="true"')

test('a stored setting with the tab that is gone opens the Graph, and everything else in it is kept', async () => {
  const old = { tab: 'ball', mac: 'Build Box', bot: 'Docs Bot', window: '7d', layout: 'lines', ring: null, selection: { kind: 'node', id: 'Docs Bot' }, trace: null, showStatus: true, explain: true, deviceDetails: false, quietBots: true, hours: 24, longWaits: true, known: NEWS[1].version }
  const p = await open(old)
  assert.equal(tabOf(p), 'graph')
  assert.ok(p.html.includes('<h2>Docs Bot</h2>') && p.html.includes('<option value="lines" selected>'))
  await p.click('[data-action="news-close"]')
  const { ring: _, ...rest } = p.stored.ui as UiState
  const { ring: _old, ...kept } = old
  assert.deepEqual(rest, { ...kept, tab: 'graph', known: VERSION })
  // A trace that was open over that tab is still open, and Back goes to the Graph.
  const trace = await open({ ...old, trace: 'tr_1' })
  assert.deepEqual([tabOf(trace), trace.html.includes('This trace is gone')], [undefined, true])
  await trace.click('[data-action="back"]')
  assert.equal(tabOf(trace), 'graph')
})

test('the line after an update leads to What\'s new, which marks what came since, for that visit only', async () => {
  const p = await open(after(NEWS[2].version))
  assert.ok(p.html.includes(LINE))
  assert.equal(storedKnown(p), NEWS[2].version)
  await p.click('.news-open')
  assert.deepEqual([tabOf(p), marked(p), unfolded(p)], ['news', versions(0, 2), versions(0, 2)])
  assert.equal(p.focused.dataset.tab, 'news', 'the line is gone, so the tab has the focus')
  assert.equal(storedKnown(p), VERSION)
  for (let i = 0; i < 3; i++) await p.pass(5)
  assert.deepEqual(marked(p), versions(0, 2), 'a redraw is no new visit')
  for (const tab of ['graph', 'timeline', 'metrics', 'devices']) {
    await p.click(`[data-tab="${tab}"]`)
    assert.ok(!p.html.includes(LINE), tab)
  }
  await p.click('[data-tab="news"]')
  assert.deepEqual(marked(p), [])
  const later = await open(p.stored.ui)
  assert.deepEqual([tabOf(later), marked(later), unfolded(later)], ['news', [], [VERSION]])
})

test('opening the tab in any way counts as read, and so does Close', async () => {
  const known = NEWS[1].version
  const ways: Record<string, (p: Page) => Promise<void>> = {
    line: (p) => p.click('.news-open'),
    tab: (p) => p.click('[data-tab="news"]'),
    keys: async (p) => {
      p.find('[data-tab="graph"]').focus()
      await p.press('End')
      await p.press('Enter')
    }
  }
  for (const [way, go] of Object.entries(ways)) {
    const p = await open(after(known))
    await go(p)
    assert.deepEqual([tabOf(p), marked(p), storedKnown(p)], ['news', [VERSION], VERSION], way)
    await p.click('[data-tab="graph"]')
    assert.ok(!p.html.includes(LINE), way)
  }
  // The update came while the tab was open: the panel starts on it.
  const there = await open(after(known, { tab: 'news' }))
  assert.deepEqual([tabOf(there), marked(there), storedKnown(there)], ['news', [VERSION], VERSION])
  const closed = await open(after(known))
  await closed.click('[data-action="news-close"]')
  assert.deepEqual([tabOf(closed), closed.html.includes(LINE), storedKnown(closed)], ['graph', false, VERSION])
  assert.equal(closed.focused.dataset.tab, 'graph')
  await closed.click('[data-tab="news"]')
  assert.deepEqual(marked(closed), [])
  // An older version that is installed again has nothing new, and does not forget what is known.
  const older = await open(after('99.0.0'))
  assert.ok(!older.html.includes(LINE))
  await older.click('[data-tab="news"]')
  assert.deepEqual([marked(older), storedKnown(older)], [[], '99.0.0'])
})

test('an update that nobody could see yet stays new, and closing the panel ends the visit', async () => {
  const known = NEWS[1].version
  for (const hidden of [{ window: false }, { panel: false }]) {
    const p = await open(after(known, { tab: 'news' }), hidden)
    await p.pass(5)
    assert.notEqual(storedKnown(p), VERSION)
    await p.show({ window: true, panel: true })
    assert.deepEqual([marked(p), storedKnown(p)], [[VERSION], VERSION])
    // Another window in front is no end of it.
    await p.show({ window: false })
    await p.pass(5)
    await p.show({ window: true })
    assert.deepEqual(marked(p), [VERSION])
    await p.show({ panel: false })
    await p.show({ panel: true })
    assert.deepEqual([tabOf(p), marked(p)], ['news', []])
  }
})

test('who is new here has no line and no mark', async () => {
  const p = await open()
  assert.deepEqual([tabOf(p), p.html.includes(LINE), storedKnown(p)], ['graph', false, VERSION])
  await p.click('[data-tab="news"]')
  assert.deepEqual([marked(p), unfolded(p)], [[], [VERSION]])
})

test('a redraw of What\'s new keeps the place and what is open', async () => {
  const p = await open(after(VERSION, { tab: 'news' }))
  const far = NEWS.at(-3)!.version
  await p.click(`[data-key="news ${NEWS[4].version}"]`)
  await p.click(`[data-key="news ${VERSION}"]`)
  await p.click(`[data-key="news ${far}"]`)
  assert.deepEqual(unfolded(p), [NEWS[4].version, far])
  const list = () => /<main>[^]*<\/main>/.exec(p.html)![0]
  const [before, moved, draws] = [list(), p.moved, p.draws]
  for (const minutes of [0.1, 3, 90, 60 * 24 * 40]) await p.pass(minutes)
  // The page itself scrolls, and nothing on it gets higher or lower: the same list again, letter for letter.
  assert.ok(p.draws >= draws + 4)
  assert.equal(list(), before)
  assert.equal(p.moved, moved, 'the script does not move the page')
  assert.equal(p.focused.dataset.key, `news ${far}`)
  assert.ok(!before.includes('data-scroll'))
  // They are still open after a look at another tab, and the installed version always is when somebody comes.
  await p.click('[data-tab="devices"]')
  await p.click('[data-tab="news"]')
  assert.deepEqual(unfolded(p), [VERSION, NEWS[4].version, far])
})

test('the arrow keys go along the tabs and only Enter opens one', async () => {
  const p = await open(after(VERSION))
  p.find('[data-tab="graph"]').focus()
  const [draws, seen] = [p.draws, [] as (string | undefined)[]]
  for (const key of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft', 'Home', 'End']) {
    await p.press(key)
    seen.push(p.focused.dataset.tab)
  }
  assert.deepEqual(seen, ['timeline', 'metrics', 'devices', 'news', 'graph', 'news', 'graph', 'news'])
  assert.deepEqual([p.draws, tabOf(p)], [draws, 'graph'], 'passing a tab reads nothing')
  await p.pass(1)
  assert.equal(p.focused.dataset.tab, 'news', 'a redraw leaves the focus there')
  await p.press('Enter')
  assert.deepEqual([tabOf(p), p.focused.dataset.tab], ['news', 'news'])
})
