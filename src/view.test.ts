// The panel's HTML for the fixtures: the graph first, Who has the ball second, a trace as a
// swimlane, and the Stuck and Waiting on you lists. The panel script only puts this on the page.
import { assert, test } from 'orca/testing'
import { FIXTURE_NOW, fixtureDetail, fixtureList, fixtureTraceId } from '../test/fixture-model'
import { CROWD_NOW, crowd, liveRow, workTimes } from '../test/crowd'
import { LOCAL_NAME, SERVER, localItems } from '../test/fixtures/sample'
import { YOU, buildGraph, devicesOf, edgeId } from './graph'
import { DEFAULT_LAYOUT, LAYOUTS, type LayoutName } from './layouts'
import { normalizeItems, type HostData, type StuckItem } from './model'
import { NEWS, VERSION } from './news'
import type { ListAnswer } from './protocol'
import type { Snapshot, TraceRow } from './snapshot'
import {
  DEFAULT_UI,
  foldKey,
  openContext,
  normalizeUi,
  renderApp,
  renderItemList,
  renderLegend,
  renderStuckList,
  renderTraceRows,
  span,
  type OpenState,
  type UiState,
  type ViewInput
} from './view'

const BOX = SERVER.name

function view(ui: Partial<UiState> = {}, extra: Partial<ViewInput> = {}): string {
  return renderApp({
    answer: fixtureList(),
    busy: false,
    requestError: null,
    detail: undefined,
    ui: { ...DEFAULT_UI, window: '7d', ...ui },
    now: FIXTURE_NOW,
    width: 380,
    ...extra
  })
}

const count = (html: string, needle: string) => html.split(needle).length - 1
const ITEM = '<li class="card item"'
const words = (html: string) => html.replace(/<[^>]+>/g, '').trim()
/** The chips over the graph as text: "needs you ×10 | idle ×4 | …". */
const chips = (html: string) => (/<div class="chips marks">(.*?)<\/div>/.exec(html)?.[1] ?? '').split(/(?<=<\/button>|<\/span>)/).map(words).join(' | ')
/** The one line of the legend. */
const key = (html: string) => /<details class="legend" data-legend(?: open)?><summary>(.*?)<\/summary>/.exec(html)?.[1] ?? ''

test('the panel opens on the graph, with filters, counts, the legend and what waits', () => {
  const html = view()
  assert.match(html, /<button role="tab" class="tab" data-tab="graph" aria-selected="true">Graph<\/button>/)
  assert.match(html, /data-tab="ball" aria-selected="false">Who has the ball</)
  assert.ok(html.indexOf('class="bt-graph circle"') > 0 && html.indexOf('class="bt-graph circle"') < html.indexOf('data-section="waiting"'), 'the graph comes before the lists')
  for (const filter of ['mac', 'bot', 'window']) assert.ok(html.includes(`data-filter="${filter}"`))
  assert.match(html, /<select data-filter="mac" aria-label="Server" title="Server"><option value="all" selected>Every server<\/option><option value="Laptop">Laptop<\/option><option value="Build Box">Build Box<\/option>/)
  // Needs you counts the items and stuck the bots, and both jump to their lists.
  assert.equal(chips(html), 'needs you ×10 | idle ×4 | stuck ×2 | live ×2 | moving ×2')
  assert.match(html, /<button class="chip m-waiting" data-jump="waiting" title="10 items from 6 bots in Needs you\. Go to the list">/)
  assert.match(html, /<button class="chip m-stuck" data-jump="stuck" title="2 stuck workers\. Go to the list">/)
  for (const name of ['waiting', 'stuck']) assert.equal(count(html, `data-section="${name}"`), 1)
  // Per-bot counts and every item: number, title, bot, server, how long.
  assert.match(html, /data-bot="Docs Bot"[^>]*>Docs Bot <b>3<\/b>/)
  assert.equal(count(html, ITEM), 10)
  assert.match(html, /#41<\/span><span>Release Desk · Build Box<\/span><span class="age" title="Waiting 13m">13m<\/span><\/div><p class="item-title">Ship v2\.4\.0 of the sample app<\/p>/)
})

test('needs you counts items: its chip is the number on You, in every layout, period, server and bot', () => {
  const show = (snapshot: Snapshot, ui: Partial<UiState> = {}) => {
    const html = view(ui, { answer: { snapshot, refreshing: false, error: null }, now: CROWD_NOW })
    const badges = new Map([...html.matchAll(/ data-node="([^"]*)"[^]*?<\/g>/g)].map(([group, id]) => [id, Number(/class="badge-count[^>]*>(\d+)</.exec(group)?.[1] ?? 0)]))
    const you = badges.get(YOU)
    badges.delete(YOU)
    return {
      chip: Number(/^needs you ×(\d+) /.exec(chips(html))?.[1]),
      you,
      bots: [...badges.values()].reduce((sum, n) => sum + n, 0),
      list: Number(/data-section="waiting"><div class="block-head"><h2>Waiting on you <span class="n">(\d+)</.exec(html)?.[1]),
      cards: count(html, ITEM),
      html
    }
  }
  // One bot that asks three things: three items wait, and not one.
  const one = show(crowd({ bots: 1, items: 3 }))
  assert.deepEqual([one.chip, one.you], [3, 3])
  assert.ok(one.html.includes('title="3 items from 1 bot in Needs you. Go to the list"'))
  const snap = crowd({ bots: 12, items: 20, pairs: 14 })
  const seen = new Set<number>()
  for (const layout of Object.keys(LAYOUTS) as LayoutName[])
    for (const window of ['24h', '7d'] as const)
      for (const mac of ['all', ...snap.macs])
        for (const bot of ['all', ...snap.bots]) {
          const { chip, you, bots, list, cards } = show(snap, { layout, window, mac, bot })
          const wait = snap.items.filter((i) => (mac === 'all' || i.mac === mac) && (bot === 'all' || i.bot === bot)).length
          assert.deepEqual({ chip, you, bots, list, cards }, { chip: wait, you: wait, bots: wait, list: wait, cards: wait }, `${layout}, ${window}, ${mac}, ${bot}`)
          seen.add(wait)
        }
  assert.ok(seen.has(0) && seen.has(20) && seen.size > 4, 'none, all and some of the items')
})

test('a picked bot that is idle says so; one with a live worker does not', () => {
  const pick = (id: string) => view({ selection: { kind: 'node', id } })
  assert.match(pick('Support Desk'), /<p class="idle-note">Idle: nothing of this bot runs until you answer\.<\/p>/)
  assert.ok(!pick('Docs Bot').includes('class="idle-note"'))
})

test('the legend is two short rows above the graph until it is opened', () => {
  const html = view()
  const line = key(html)
  assert.ok(html.includes('class="bt-graph circle"'))
  assert.ok(html.indexOf('data-legend') < html.indexOf('class="bt-graph circle"'), 'the legend comes before the graph')
  // The rows have each Orca's colour with the bots that live on it and the workers that run on it, and
  // a bar of how each is split. Both of the fixtures' live workers run on Build Box: one Orca has no bar.
  const row = (name: string) => new RegExp(`<span class="dev-label">${name}</span>(.*?)(?=<span class="dev-label">|<span class="more">)`).exec(line)![1]
  assert.deepEqual([...row('Bots').matchAll(/<i class="key-dot (mac-\d)"><\/i><span class="dev-name">([^<]*)<\/span><b><u>×<\/u>(\d+)<\/b>/g)].map((m) => m.slice(1)), [['mac-0', 'Laptop', '3'], ['mac-1', 'Build Box', '8']])
  assert.deepEqual([...row('Workers').matchAll(/<i class="key-dot (mac-\d)"><\/i><span class="dev-name">([^<]*)<\/span><b><u>×<\/u>(\d+)<\/b>/g)].map((m) => m.slice(1)), [['mac-0', 'Laptop', '0'], ['mac-1', 'Build Box', '2']])
  assert.match(row('Bots'), /<span class="bar"[^>]* role="img" aria-label="3 bots on Laptop, 8 bots on Build Box"><i class="mac-0" style="flex-grow:3"><\/i><i class="mac-1" style="flex-grow:8"><\/i><\/span>/)
  assert.ok(!row('Workers').includes('class="bar"'))
  assert.match(line, /<span class="more">Explain /)
  // The graph's marks are on the chips: full orange for needs you and for idle, soft orange for needs you too.
  const over = html.slice(0, html.indexOf('data-legend'))
  for (const [mark, times] of [['key-badge blank', 2], ['key-badge blank soft', 1], ['key-live', 1], ['key-live chat', 1]] as const) assert.equal(count(over, `<i class="${mark}"></i>`), times, mark)
  assert.equal(count(over, '<svg class="key-stuck"'), 1)
  assert.ok(!over.includes('key-ring'))
  assert.match(view({ explain: true }), /<details class="legend" data-legend open>/)
  // Opened, it explains every mark and every state.
  assert.match(html, /Handoffs and questions between two bots in the last 7 days\. Thicker means more, and an arrowhead points at each bot that got one/)
  assert.match(html, /<svg class="key-line bright"[^>]*>.{0,120}<\/svg><\/dt><dd>Bright: the last one is at most 1 hour old, or a question still has no answer<\/dd>/)
  assert.match(html, /<svg class="key-line medium"[^>]*>.{0,120}<\/svg><\/dt><dd>Medium: the last one is at most 6 hours old<\/dd>/)
  assert.match(html, /<svg class="key-line faint"[^>]*>.{0,120}<\/svg><\/dt><dd>Faint: older than that<\/dd>/)
  assert.match(html, /The server a bot lives on: teal is Laptop, blue is Build Box/)
  assert.match(html, /<span class="key-badge">3<\/span><\/dt><dd>Idle: so many items wait on you, and nothing of the bot runs until you answer\. Answer these bots first<\/dd>/)
  assert.match(html, /<span class="key-badge soft">3<\/span><\/dt><dd>So many items wait on you, but something of the bot still runs, or its server was not fully read<\/dd>/)
  assert.match(html, /<svg class="key-stuck"[^>]*>.{0,200}<\/svg><\/dt><dd>A worker of this bot is stuck, and the bot needs nothing from you\./)
  assert.match(html, /<span class="key-live"><\/span><\/dt><dd>One dot is one live worker\. Live means its session is open, not that it is busy<\/dd>/)
  assert.match(html, /<span class="key-live chat"><\/span><\/dt><dd>One small ring is one chat of the bot&#39;s own that works right now: its Home chat or another one\. A chat that is only open, or waits for an answer, has none<\/dd>/)
  assert.match(html, /The numbers after × count the bots on the graph, but needs you counts items, live counts workers and bots' own chats at work, and moving counts pieces of work\./)
  for (const state of ['stuck', 'waiting', 'moving', 'done', 'quiet']) assert.ok(html.includes(`<dt><span class="state s-${state}">`), state)
  // An Orca without bots is there too, as its workers count, and the others keep their colour.
  const snap = { ...fixtureList().snapshot!, macs: ['Spare Box', 'Laptop', BOX] }
  const spare = renderLegend(false, { devices: devicesOf(snap, buildGraph(snap, { mac: 'all', bot: 'all', window: '24h' }, FIXTURE_NOW)), width: 400, period: 'the last 24 hours' })
  assert.equal(count(spare, '<i class="key-dot mac-0"></i><span class="dev-name">Spare Box</span><b><u>×</u>0</b>'), 2)
  assert.match(spare, /<i class="key-dot mac-1"><\/i><span class="dev-name">Laptop/)
  // Where there is no graph, it explains the states only.
  const ball = view({ tab: 'ball' })
  assert.match(ball, /<summary><span>What the states mean<\/span>/)
  assert.ok(!ball.includes('On the graph'))
})

test('the counts over the graph follow the filters; a zero stays, dimmed', () => {
  // Laptop's three bots, and Infra Keeper on Build Box, drawn because Design Desk handed it work.
  const laptop = view({ mac: 'Laptop' })
  assert.match(chips(laptop), /^needs you ×0 \| idle ×0 \| stuck ×1 \| live ×1 \| /)
  assert.match(laptop, /<button class="chip m-waiting zero" data-jump="waiting"/)
  assert.match(laptop, /<span class="chip m-idle zero" title="No bot is idle">/)
  assert.equal(words(key(laptop)), 'BotsLaptop×3Build Box×1WorkersLaptop×0Build Box×2Explain')
  // One bot and the one it mailed, both on Build Box: nothing to split, so no bar.
  const desk = view({ bot: 'Support Desk' })
  assert.match(chips(desk), /^needs you ×1 \| idle ×1 \| stuck ×0 \| live ×0 \| /)
  assert.match(desk, /<span class="chip m-idle" title="Idle until you answer: Support Desk">/)
  assert.match(key(desk), /<span class="dev zero"[^>]*><i class="key-dot mac-0"><\/i><span class="dev-name">Laptop<\/span><b><u>×<\/u>0<\/b><\/span>/)
  assert.ok(!key(desk).includes('class="bar"'))
  // Who has the ball has no marks to explain: it counts the items and workers of its lists.
  const ball = view({ tab: 'ball' })
  assert.match(ball, /<button class="chip s-waiting" data-jump="waiting" title="10 items from 6 bots in Needs you\. Go to the list">10 waiting on you<\/button>/)
  assert.match(ball, /<button class="chip s-stuck" data-jump="stuck"[^>]*>2 stuck<\/button>/)
  assert.ok(!ball.includes('class="chips marks"'))
})

test('the live number is the live workers and the chats at work the graph draws, under every filter', () => {
  // The fixtures have one live worker of Docs Bot and one of Infra Keeper. Seven of one bot and its chat
  // are a ring, four dots and "+3". Support Desk has only a chat.
  const list = fixtureList()
  const more = (bot: string, mac: string, n: number) => Array.from({ length: n }, (_, i) => liveRow(bot, mac, { label: `Extra ${i}` }))
  const snapshot: Snapshot = { ...list.snapshot!, liveWorkers: [...list.snapshot!.liveWorkers, ...more('Docs Bot', BOX, 6), ...more('Design Desk', LOCAL_NAME, 2)], ownChats: ['Docs Bot', 'Support Desk'].map((bot) => ({ bot, mac: BOX, title: 'Home', since: FIXTURE_NOW - 60_000 })) }
  /** The number on the chip, its tooltip, and what the graph has: every ring, every dot and every "+N". */
  const live = (ui: Partial<UiState>) => {
    const html = view(ui, { answer: { ...list, snapshot } })
    const chip = /<button class="chip m-live( zero)?" data-action="live" aria-expanded="false" title="([^"]*)\. Open the list"><i class="key-live"><\/i><i class="key-live chat"><\/i>live <b><u>×<\/u>(\d+)<\/b><svg/.exec(html)!
    const svg = /<svg[^>]* class="bt-graph[^]*?<\/svg>/.exec(html)![0]
    const rest = [...svg.matchAll(/class="live-more"[^>]*>\+(\d+)</g)].map((m) => Number(m[1]))
    const [rings, dots] = [count(svg, 'class="live-ring"'), count(svg, 'class="live-dot"')]
    assert.equal(Number(chip[3]), rings + dots + rest.reduce((a, b) => a + b, 0), JSON.stringify(ui))
    assert.equal(chip[1] === ' zero', chip[3] === '0')
    return { number: Number(chip[3]), rings, dots, rest, title: chip[2] }
  }
  assert.deepEqual(live({}), { number: 12, rings: 2, dots: 7, rest: [3], title: '12 live: 10 workers, 2 bot chats. In 4 bots: Design Desk ×2, Docs Bot ×8, Infra Keeper ×1, Support Desk ×1' })
  // Infra Keeper lives on Build Box, and is drawn because Design Desk handed it work.
  assert.deepEqual(live({ mac: LOCAL_NAME }), { number: 3, rings: 0, dots: 3, rest: [], title: '3 live: 3 workers, 0 bot chats. In 2 bots: Design Desk ×2, Infra Keeper ×1' })
  assert.deepEqual(live({ mac: BOX, bot: 'Docs Bot' }), { number: 8, rings: 1, dots: 4, rest: [3], title: '8 live: 7 workers, 1 bot chat. In 1 bot: Docs Bot ×8' })
  assert.deepEqual(live({ bot: 'Support Desk' }), { number: 1, rings: 1, dots: 0, rest: [], title: '1 live: 0 workers, 1 bot chat. In 1 bot: Support Desk ×1' })
  assert.deepEqual(live({ bot: 'Triage Bot' }), { number: 0, rings: 0, dots: 0, rest: [], title: 'No bot has a live worker or a chat at work' })
  for (const mac of ['all', ...snapshot.macs]) for (const bot of ['all', ...snapshot.bots]) for (const window of ['24h', '7d'] as const) live({ mac, bot, window })
})

test('the server filter shows only with more than one Orca, and a server no longer read filters nothing', () => {
  const list = fixtureList()
  const one: Snapshot = { ...list.snapshot!, macs: [BOX] }
  const html = view({}, { answer: { ...list, snapshot: one } })
  assert.ok(!html.includes('data-filter="mac"'))
  assert.ok(html.includes('data-filter="bot"'))
  // A server the user turned off since: everything shows, as with Every server.
  const gone = view({ mac: 'Spare Box' })
  assert.equal(chips(gone), chips(view()))
  assert.match(gone, /<option value="all" selected>Every server<\/option>/)
})

test('Who has the ball lists stuck workers, items and the traces by state', () => {
  const html = view({ tab: 'ball' })
  assert.ok(!html.includes('class="bt-graph'))
  assert.match(html, /<h2>Stuck <span class="n">2<\/span><\/h2>/)
  assert.match(html, /Hit its usage limit and stopped working: Weekly limit reached\. Resets Dec 13 at 5am\./)
  assert.match(html, /Who has the ball \(\d+\)/)
  const id = fixtureTraceId('Item 41')
  assert.match(html, new RegExp(`data-trace="${id}"[^>]*><div><span class="state s-waiting">Waiting on you</span>`))
  assert.match(html, /item 41/)
  assert.match(html, /Done or quiet \(\d+\)/)
})

test('a stuck entry shows the worker, its bot and server, the reason in full, since when and the task', () => {
  const s: StuckItem = {
    kind: 'usage-limit',
    label: 'Usage limit',
    reason: 'Hit its usage limit and stopped working: Claude hit its weekly limit. Resets Dec 14 at 6am.',
    task: 'Item 77: fix the deploy',
    traceId: 'tr_1',
    lane: 'worker:ctx_s1',
    laneLabel: 'Worker s1 · Deploy Preview',
    bot: 'Release Desk',
    workspace: 'Deploy Preview',
    mac: BOX,
    since: FIXTURE_NOW - 90 * 60_000,
    until: FIXTURE_NOW + 11 * 3_600_000,
    subject: 'Worker hit its usage limit',
    live: false
  }
  const html = renderStuckList([s], FIXTURE_NOW)
  assert.match(html, /<span>Release Desk · Build Box<\/span><span class="age">1h 30m<\/span>/)
  assert.match(html, /<p class="card-head">Usage limit<\/p><p class="stuck-reason">Hit its usage limit and stopped working: Claude hit its weekly limit\. Resets Dec 14 at 6am\.<\/p>/)
  assert.match(html, /<p class="meta">the limit lifts 12-13 05:00 UTC<\/p><p class="stuck-task">Item 77: fix the deploy<\/p>/)
  assert.match(html, /<button class="quiet" data-trace="tr_1"[^>]*>Trace<\/button>/)
  // The worker's name and the exact time are folded under Details.
  assert.ok(!html.includes('Worker s1'))
  const open = renderStuckList([s], FIXTURE_NOW, openContext(null, {}, new Set([foldKey(s)])))
  assert.match(open, /aria-expanded="true">Show less[^]*Worker s1 · Deploy Preview · since 16:30 UTC/)
  // A stopped worker's reason only spells out its label, so it is folded away too.
  const stopped: StuckItem = { ...s, kind: 'stopped', reason: 'Stopped without reporting: it ended its turn.', until: null }
  assert.ok(!renderStuckList([stopped], FIXTURE_NOW).includes('it ended its turn'))
  assert.ok(renderStuckList([stopped], FIXTURE_NOW, openContext(null, {}, new Set([foldKey(stopped)]))).includes('<p>Stopped without reporting: it ended its turn.</p>'))
  const bare = renderStuckList([{ ...s, bot: null, traceId: null, live: true }], FIXTURE_NOW)
  assert.match(bare, /bot unknown · Build Box[^]*Orca shows the prompt now/)
  assert.ok(!bare.includes('data-trace'))
  assert.equal(renderStuckList([], FIXTURE_NOW), '<p class="muted">No worker is stuck.</p>')
  assert.equal(span(59_000), 'under a minute')
  assert.equal(span(26 * 3_600_000), '1d 2h')
})

test('clicking a bot lists its items, stuck workers, live workers and traces', () => {
  const html = view({ selection: { kind: 'node', id: 'Infra Keeper' } })
  assert.match(html, /<section class="block pick"><div class="pick-head"><h2>Infra Keeper<\/h2><span class="muted">Build Box<\/span>/)
  assert.match(html, /<h3>Waiting on you \(1\)<\/h3>/)
  assert.ok(html.includes('#90</span>'))
  assert.match(html, /<h3>Stuck workers \(1\)<\/h3>/)
  assert.match(html, /<h3 class="live-head">Live workers \(1\)<span[^>]*>open for<\/span><\/h3><ul class="list live-rows"><li class="live-row">[^]*?<span class="live-title">Worker lim001 · Cache warmup<\/span>/)
  // Its own chats have a list only while one works: it says which one and for how long.
  assert.ok(!html.includes('Own chats at work'))
  const list = fixtureList()
  const chats = [{ title: 'Home', since: FIXTURE_NOW - 240_000 }, { title: 'Is <b> bold?', since: null }].map((c) => ({ bot: 'Infra Keeper', mac: BOX, ...c }))
  const busy = view({ selection: { kind: 'node', id: 'Infra Keeper' } }, { answer: { ...list, snapshot: { ...list.snapshot!, ownChats: chats } } })
  const own = /<h3 class="live-head">Own chats at work \(2\)<span[^>]*>working for<\/span><\/h3>([^]*?)<h3>/.exec(busy)![1]
  assert.deepEqual([...own.matchAll(/<li class="live-row">([^]*?)<\/li>/g)].map((m) => words(m[1])), ['Home chat4m', 'Chat &quot;Is &lt;b&gt; bold?&quot;–'])
  assert.match(html, /<h3>Traces in the last 7 days \(\d+\)<\/h3>/)
  assert.match(html, /class="node mac-1 near selected" data-node="Infra Keeper"/)
  // The lists under the graph give way to the selection.
  assert.ok(!html.includes('data-section='))
})

test('clicking a line lists the messages between the two bots; You lists every item', () => {
  const html = view({ selection: { kind: 'edge', id: edgeId('Design Desk', 'Infra Keeper') } })
  assert.match(html, /<h2>Design Desk → Infra Keeper<\/h2>/)
  assert.match(html, /<p class="way"><b>Design Desk<\/b> → Infra Keeper: 1 handoff<\/p>/)
  assert.match(html, /17:01 UTC · Handoff · <b>Design Desk<\/b> → Infra Keeper<\/div>/)
  assert.match(html, /Renew the preview server&#39;s certificate/)
  assert.match(html, /class="msg link" data-trace="tr_/)
  const you = view({ selection: { kind: 'node', id: '@you' } })
  assert.match(you, /<h2>You<\/h2>/)
  assert.equal(count(you, ITEM), 10)
  const items = view({ selection: { kind: 'edge', id: edgeId('Test Bench', '@you') } })
  assert.match(items, /<h2>Test Bench → You<\/h2>/)
  assert.equal(count(items, ITEM), 2)
  // Mail both ways: who wrote how much to whom, and which question still has no answer.
  const both = view({ selection: { kind: 'edge', id: edgeId('Docs Bot', 'Release Desk') } })
  assert.match(both, /<h2>Docs Bot ⇄ Release Desk<\/h2>/)
  assert.deepEqual([...both.matchAll(/<p class="way">(.*?)<\/p>/g)].map((m) => words(m[1])), ['Docs Bot → Release Desk: 1 question, no answer yet', 'Release Desk → Docs Bot: 1 handoff'])
  assert.match(both, /16:00 UTC · Question · <b>Docs Bot<\/b> → Release Desk <span class="tag open">No answer yet<\/span>/)
  assert.equal(count(both, 'class="tag open"'), 1)
  // Up to 0.10.0 each way had its own line: a selection stored then, by either, is this one.
  for (const id of ['Docs Bot→Release Desk', 'Release Desk→Docs Bot']) assert.equal(view({ ...normalizeUi({ selection: { kind: 'edge', id }, window: '7d' }), known: VERSION }), both)
  // A selection the filters no longer show is dropped, not left hanging.
  const gone = view({ selection: { kind: 'node', id: 'Release Desk' }, mac: LOCAL_NAME, bot: 'Inbox Sorter' })
  assert.ok(!gone.includes('class="block pick"'))
})

test('a trace opens as a swimlane with its items and stuck workers; a gone one says so', () => {
  const id = fixtureTraceId('Item 41')
  const html = view({ trace: id }, { detail: fixtureDetail(id) })
  assert.match(html, /data-action="back"/)
  assert.ok(!html.includes('data-filter='), 'no filters over a trace')
  assert.match(html, /<h2 class="trace-title">Item 41: Ship v2\.4\.0 of the sample app<\/h2>/)
  assert.ok(!html.includes(`data-trace="${id}"`), 'no link to the trace that is open')
  assert.match(html, /<span class="chip s-waiting">Waiting on you<\/span>/)
  assert.match(html, /Waiting on you<\/h2>[^]*#41<\/span>/)
  assert.match(html, /<div class="lane-head holder" title="Release Desk">● Release Desk<\/div>/)
  // Seven of its ten messages are not status notes.
  assert.equal(count(html, 'class="ev t-'), 7)
  assert.match(html, /Done report: PR #120: release checks pass, merge when you like/)
  assert.match(html, /marker-end="url\(#sl-arrow-worker_done\)"/)
  assert.ok(!html.includes('Status note:'), 'status notes stay hidden until asked')
  const all = view({ trace: id, showStatus: true }, { detail: fixtureDetail(id) })
  assert.equal(count(all, 'class="ev t-'), 10)
  assert.ok(all.includes('Status note: Your owner updated (item 41'))
  assert.match(view({ trace: 'tr_x' }, { detail: null }), /This trace is gone: Orca no longer keeps its mail/)
  assert.match(view({ trace: 'tr_x' }, { detail: undefined }), /Loading the trace/)
})

test('failures show: a server not read, a worker error, nothing yet', () => {
  const list = fixtureList()
  const snap: Snapshot = { ...list.snapshot!, hosts: list.snapshot!.hosts.map((h) => (h.mac === BOX ? { ...h, ok: false, errors: ['orca orchestration inbox failed: Could not reach Build Box'] } : h)) }
  assert.match(view({}, { answer: { ...list, snapshot: snap } }), /<b>Build Box<\/b> was not fully read: orca orchestration inbox failed: Could not reach Build Box/)
  const failed: ListAnswer = { snapshot: null, refreshing: false, error: 'Bot Trace cannot find the orca CLI on this machine.' }
  const html = view({}, { answer: failed })
  assert.match(html, /callout danger">Bot Trace cannot find the orca CLI on this machine\./)
  assert.match(html, /Nothing to show yet/)
  assert.match(view({}, { answer: null, busy: true }), /Reading the bots' mail…/)
})

test('text read from Orca is escaped everywhere', () => {
  const evil = '<img src=x onerror="alert(1)">'
  const list = fixtureList()
  const s = list.snapshot!
  const snap: Snapshot = {
    ...s,
    traces: s.traces.map((t) => ({ ...t, label: `${evil} ${t.label}`, holderLabel: evil })),
    items: s.items.map((i) => ({ ...i, title: evil, ask: evil, question: `Why ${evil}?\n- ${evil}: ${evil}\n\n**${evil}** \`${evil}\` [${evil}](https://x.test/"onclick="${evil})`, bot: i.bot === 'Release Desk' ? evil : i.bot })),
    stuck: s.stuck.map((x) => ({ ...x, reason: evil, laneLabel: evil, task: evil })),
    links: s.links.map((l) => ({ ...l, subject: evil })),
    botHomes: [...s.botHomes, { name: evil, mac: BOX, id: 'bot-evil' }],
    bots: [...s.bots, evil],
    macs: [...s.macs, evil]
  }
  const answer = { ...list, snapshot: snap }
  const id = fixtureTraceId('Item 41')
  const detail = fixtureDetail(id)!
  const pages = [
    view({}, { answer }),
    view({ explain: true }, { answer, folds: new Set([...snap.items, ...snap.stuck].map(foldKey)) }),
    view({ tab: 'ball' }, { answer }),
    view({ selection: { kind: 'node', id: evil } }, { answer }),
    view({ selection: { kind: 'edge', id: edgeId('Design Desk', 'Infra Keeper') } }, { answer }),
    view({ trace: id }, { answer, detail: { ...detail, label: evil, holderLabel: evil, events: detail.events.map((e) => ({ ...e, subject: evil })) } })
  ]
  for (const html of pages) {
    assert.ok(!html.includes('<img'), 'no markup gets through')
    assert.ok(html.includes('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;'))
  }
  assert.ok(!renderItemList(snap.items, FIXTURE_NOW).includes('<img'))
})

test('the remembered UI state falls back to defaults for anything unknown', () => {
  assert.deepEqual(normalizeUi(null), DEFAULT_UI)
  assert.deepEqual(normalizeUi({ tab: 'nope', window: 'year', selection: { kind: 'x', id: 1 }, explain: 'yes', known: DEFAULT_UI.known }), DEFAULT_UI)
  assert.deepEqual(normalizeUi({ tab: 'ball', mac: BOX, bot: 'Release Desk', window: '7d', selection: { kind: 'edge', id: 'a→b' }, trace: 'tr_1', showStatus: true, explain: true }), {
    tab: 'ball',
    mac: BOX,
    bot: 'Release Desk',
    window: '7d',
    layout: 'circle',
    ring: null,
    selection: { kind: 'edge', id: 'a→b' },
    trace: 'tr_1',
    showStatus: true,
    explain: true,
    deviceDetails: true,
    quietBots: false,
    known: NEWS[1].version
  })
  // 0.6.0 stored its legend open for everybody: that is not somebody who asked for this one.
  assert.equal(normalizeUi({ legend: true }).explain, false)
})

// ---------------------------------------------------------------------------------------------
// Open item

/** The fixtures plus one item of a bot on this Orca. */
function withLocalItem(): Snapshot {
  const snap = fixtureList().snapshot!
  const bots = [{ id: 'bot-design-desk', name: 'Design Desk' }]
  const host: HostData = { mac: LOCAL_NAME, local: true, fetchedAt: FIXTURE_NOW, messages: [], runs: [], workers: [], worktrees: [], bots, items: localItems, errors: [] }
  return { ...snap, items: [...snap.items, ...normalizeItems([host])] }
}

test('each item shows its question and an Open item button, on every Orca and whatever chat it is in', () => {
  const snap = withLocalItem()
  const local = snap.items.find((i) => i.key === `${LOCAL_NAME}:17`)!
  assert.deepEqual({ here: local.here, botId: local.botId }, { here: true, botId: 'bot-design-desk' })
  const release = snap.items.find((i) => i.key === `${BOX}:41`)!
  assert.deepEqual({ here: release.here, chat: release.chat, botId: release.botId }, { here: false, chat: { id: 'sess-release', title: 'Home' }, botId: 'bot-release-desk' })
  assert.ok(snap.items.every((i) => i.botId), 'every fixture item knows its bot id')

  const html = renderItemList(snap.items, FIXTURE_NOW, true, openContext(snap))
  // One button per item, the 2 in chats other than the Home chat included; each names the item only.
  assert.equal(count(html, 'data-action="open-item"'), snap.items.length)
  assert.match(html, /<button class="open-item foot" data-action="open-item" data-key="Laptop:17" title="Open Design Desk&#39;s item 17 in Orca">Open item<svg/)
  assert.match(html, /<button class="open-item foot" data-action="open-item" data-key="Build Box:41" title="Open Release Desk&#39;s item 41 in Orca">Open item<svg/)
  const elsewhere = snap.items.filter((i) => !i.here && i.chat?.title !== 'Home')
  assert.equal(elsewhere.length, 2)
  for (const i of elsewhere) assert.ok(html.includes(`data-key="${i.key}"`), i.key)
  assert.ok(!html.includes('class="note"'))
  // Only a chat other than the bot's Home chat is named.
  assert.match(html, /<span>Docs Bot · Build Box · chat &quot;API review&quot;<\/span>/)
  assert.ok(!html.includes('&quot;Home&quot;'))
  // An item whose bot id is not known has no button.
  const unknown = renderItemList([{ ...release, botId: null }], FIXTURE_NOW, true, openContext(snap))
  assert.equal(count(unknown, 'data-action="open-item"'), 0)
})

test('an item shows what it asks first and folds the rest away; without a question it shows the gist', () => {
  const base = fixtureList().snapshot!.items.find((i) => i.number === 41)!
  const draw = (question: string | null, ask: string | null, open = false) =>
    renderItemList([{ ...base, question, ask }], FIXTURE_NOW, true, openContext(null, {}, new Set(open ? [foldKey(base)] : [])))
  const text = 'The candidate passed **every** check.\n\n1. Ship today?\n- Yes (recommended): the docs follow tomorrow\n- No\n\n2. Tell the customers?\n- Yes\n- Later'
  const shut = draw(text, 'The candidate passed every check.')
  assert.match(shut, /<p class="card-head">Ship today\?<\/p><ul class="options"><li>Yes <span class="tag">recommended<\/span> <span class="why">the docs follow tomorrow<\/span><\/li><li>No<\/li><\/ul>/)
  assert.match(shut, /data-action="fold" data-key="item Build Box:41" aria-expanded="false">Background and 1 more question</)
  assert.ok(!shut.includes('passed') && !shut.includes('Tell the customers'), 'the rest is folded away')
  const open = draw(text, null, true)
  assert.match(open, /aria-expanded="true">Show less</)
  assert.match(open, /<div class="card-more"><div class="text"><p>The candidate passed <b>every<\/b> check\.<\/p><\/div><p class="more-ask">Tell the customers\?<\/p>/)
  // A question with no answers listed is counted too, so it is not missed.
  assert.match(draw('Ship today?\n- Yes\n- No\n\n2. Where should the backup go?', null), />1 more question</)
  assert.match(draw('It is ready.\n\nShip today?\n- Yes\n- No\n\n2. Where should the backup go?', null), />Background and 1 more question</)
  // Only a question: nothing to fold away.
  assert.ok(!draw('Ship today?\n- Yes\n- No', null).includes('data-action="fold"'))
  // No question with answers: the gist, and the full text only where it says more.
  assert.match(draw('Pick a release day:\n\n- Tuesday\n- Thursday', 'Which day?'), /<p class="card-gist">Which day\?<\/p>[^]*>Full text</)
  assert.ok(!draw('The **same** words.', 'The same words.').includes('data-action="fold"'))
  assert.match(draw('Long. '.repeat(100), null), /<p class="card-gist">Long\. [^<]*…<\/p>[^]*>Full text</)
  assert.match(draw(null, null), /<p class="item-title">Ship v2\.4\.0 of the sample app<\/p>/)
  // The messages behind an item are one press away.
  assert.match(shut, /<button class="quiet" data-trace="tr_[^"]*"[^>]*>Trace<\/button>/)
})

test('a picked bot shows as pressed, so a second press shows every bot again', () => {
  assert.match(view({ bot: 'Docs Bot' }), /data-bot="Docs Bot" aria-pressed="true"/)
  assert.ok(!view().includes('aria-pressed="true"'))
})

test('Open item shows that it is opening, then a short line or the error', () => {
  const snap = withLocalItem()
  const key = `${BOX}:41`
  const items = snap.items.filter((i) => i.key === key)
  const state = (s: OpenState) => renderItemList(items, FIXTURE_NOW, true, openContext(snap, { [key]: s }))
  assert.match(state({ state: 'opening' }), /data-key="Build Box:41"[^>]* disabled>Opening…<svg/)
  assert.ok(state({ state: 'opened', bot: 'Release Desk', number: 41 }).includes('<span class="meta">Opened item 41 of Release Desk.</span>'))
  const failed = state({ state: 'failed', error: 'Item <41> is not open now.' })
  assert.ok(failed.includes('<span class="chat-error">Could not open the item: Item &lt;41&gt; is not open now.</span>'))
  assert.match(failed, /data-key="Build Box:41"[^>]*>Open item<svg/, 'the button stays to try again')
})

const chatButtons = (html: string) => [...html.matchAll(/<button class="open-item (foot|inline)" data-action="open-chat" data-key="([^"]*)" data-server="([^"]*)" data-name="([^"]*)"[^>]*>([^<]*)</g)].map((m) => m.slice(1))

test('Explain names the double click that opens a chat', () => {
  assert.ok(view({ explain: true }).includes('Double click a bot to open its chat.'))
})

test('a picked bot has Open chat beside its name, a picked line one for each bot, You none', () => {
  const head = (selection: UiState['selection'], extra: Partial<ViewInput> = {}) => /<section class="block pick">([^]*?)(?:<h3>|<ul|<p class="way">)/.exec(view({ selection }, extra))![1]
  const bot = head({ kind: 'node', id: 'Infra Keeper' })
  assert.match(bot, /<h2>Infra Keeper<\/h2><span class="muted">Build Box<\/span><button class="open-item inline" data-action="open-chat"/)
  assert.deepEqual(chatButtons(bot), [['inline', 'chat of Infra Keeper', BOX, 'Infra Keeper', 'Open chat']])
  // It says what Orca will show, and no more than that.
  assert.ok(bot.includes('title="Show Infra Keeper and its Home chat in Orca"'))
  const pair = view({ selection: { kind: 'edge', id: edgeId('Design Desk', 'Infra Keeper') } })
  assert.deepEqual(chatButtons(pair).map((b) => [b[2], b[3], b[4]]).sort(), [[BOX, 'Infra Keeper', 'Open chat of Infra Keeper'], [LOCAL_NAME, 'Design Desk', 'Open chat of Design Desk']])
  assert.deepEqual(chatButtons(head({ kind: 'edge', id: edgeId('Infra Keeper', YOU) })).map((b) => b[3]), ['Infra Keeper'])
  assert.deepEqual(chatButtons(head({ kind: 'node', id: YOU })), [])
  // A bot whose id Orca did not give has no button.
  const list = fixtureList()
  const answer: ListAnswer = { ...list, snapshot: { ...list.snapshot!, botHomes: list.snapshot!.botHomes.map((b) => ({ ...b, id: null })) } }
  assert.deepEqual(chatButtons(head({ kind: 'node', id: 'Infra Keeper' }, { answer })), [])
})

test('the cards of items and stuck workers have Open chat, beside Open item, where the bot is known', () => {
  const snap = withLocalItem()
  const items = renderItemList(snap.items, FIXTURE_NOW, true, openContext(snap))
  assert.equal(chatButtons(items).length, snap.items.length)
  assert.match(items, /<div class="card-feet"><button class="open-item foot" data-action="open-item" data-key="Laptop:17"[^>]*>Open item<svg[^]*?<\/button><button class="open-item foot" data-action="open-chat" data-key="chat item Laptop:17" data-server="Laptop" data-name="Design Desk"/)
  assert.deepEqual(chatButtons(renderItemList([{ ...snap.items[0], botId: null }], FIXTURE_NOW, true, openContext(snap))), [])
  // A stuck worker may run on another Orca than its bot: the button goes to the bot's own.
  const worker = { ...snap.stuck[0], bot: 'Design Desk', mac: BOX }
  const stuck = (s: typeof worker | (Omit<typeof worker, 'bot'> & { bot: string | null })) => chatButtons(renderStuckList([s], FIXTURE_NOW, openContext(snap)))
  assert.deepEqual(stuck(worker).map((b) => b.slice(2)), [[LOCAL_NAME, 'Design Desk', 'Open chat']])
  assert.deepEqual(stuck({ ...worker, bot: null }), [])
  assert.deepEqual(stuck({ ...worker, bot: 'Somebody Else' }), [])
})

test('Open chat says beside its own button that it is opening, then a short line or the error', () => {
  const page = (s: OpenState) => view({ selection: { kind: 'node', id: 'Infra Keeper' } }, { opens: { 'chat of Infra Keeper': s } })
  const opening = page({ state: 'opening' })
  assert.match(opening, /data-key="chat of Infra Keeper"[^>]* disabled>Opening…<svg/)
  assert.equal(count(opening, 'Opening…'), 1, 'only the button that was pressed')
  assert.match(page({ state: 'opened', bot: 'Infra Keeper', number: null }), /<\/div><p class="pick-note"><span class="meta">Opened Infra Keeper\.<\/span><\/p>/)
  const failed = page({ state: 'failed', error: 'open failed: <none>' })
  assert.match(failed, /<\/div><p class="pick-note"><span class="chat-error">Could not open the chat of Infra Keeper: open failed: &lt;none&gt;<\/span><\/p>/)
  assert.match(failed, /data-key="chat of Infra Keeper"[^>]*>Open chat<svg/, 'the button stays to try again')
})

// ---------------------------------------------------------------------------------------------
// The layouts

const menu = (html: string) => /<select data-filter="layout"[^>]*>(.*?)<\/select>/.exec(html)?.[1]

test('Layout is the last choice of the filter row, on the Graph tab only, and Circle is the default', () => {
  const ORDER = ['Circle', 'Lines', 'Closer to you', 'Timeline', 'Threads', 'Hubs']
  const names = [...menu(view())!.matchAll(/<option value="([^"]*)"( selected)?>([^<]*)</g)].map((m) => ({ value: m[1], picked: m[2] !== undefined, label: m[3] }))
  assert.deepEqual(names.map((n) => n.label), ORDER)
  assert.deepEqual(names.filter((n) => n.picked).map((n) => n.value), ['circle'])
  assert.deepEqual([...view().matchAll(/data-filter="(\w+)"/g)].map((m) => m[1]).slice(-1), ['layout'])
  assert.equal(menu(view({ tab: 'ball' })), undefined)
  assert.equal(menu(view({ tab: 'metrics' })), undefined)
})

test('who has not picked a layout sees Circle: with nothing stored, and with what 0.11.0 stored', () => {
  assert.deepEqual([DEFAULT_LAYOUT, DEFAULT_UI.layout, normalizeUi(null).layout, normalizeUi({}).layout], ['circle', 'circle', 'circle', 'circle'])
  // All that 0.11.0 kept, which had no layouts: the rest stays as the user left it.
  const old = { tab: 'graph', mac: BOX, bot: 'all', window: '7d', selection: { kind: 'node', id: 'Release Desk' }, trace: null, showStatus: true, explain: true }
  assert.deepEqual(normalizeUi(JSON.parse(JSON.stringify(old))), { ...old, layout: 'circle', ring: null, deviceDetails: true, quietBots: false, known: NEWS[1].version })
  assert.match(view(normalizeUi(old)), /<option value="circle" selected>/)
})

test('who still has the removed layout "graph" stored sees Circle, picked in the menu, and keeps all the rest', () => {
  const old = { tab: 'graph', mac: BOX, bot: 'all', window: '7d', layout: 'graph', ring: null, selection: { kind: 'node', id: 'Release Desk' }, trace: null, showStatus: true, explain: true }
  const ui = normalizeUi(JSON.parse(JSON.stringify(old)))
  assert.deepEqual(ui, { ...old, layout: 'circle', deviceDetails: true, quietBots: false, known: NEWS[1].version })
  assert.equal(view(ui), view({ ...ui, layout: 'circle' }))
  assert.deepEqual([...menu(view(ui))!.matchAll(/<option value="([^"]*)" selected>/g)].map((m) => m[1]), ['circle'])
  assert.ok(!menu(view(ui))!.includes('"graph"'))
  // The tab keeps its name.
  assert.match(view(ui), /data-tab="graph" aria-selected="true">Graph<\/button>/)
})

test('who had picked "Working time", which is a part of the Circle now, sees the Circle, picked in the menu, and keeps all the rest', () => {
  const ring = { talk: ['Release Desk', 'Docs Bot'], quiet: ['Test Bench'], at: FIXTURE_NOW }
  const old = { tab: 'graph', mac: BOX, bot: 'all', window: '7d', layout: 'time', ring, selection: { kind: 'node', id: 'Release Desk' }, trace: null, showStatus: true, explain: true, deviceDetails: false, quietBots: true, known: NEWS[1].version }
  const ui = normalizeUi(JSON.parse(JSON.stringify(old)))
  assert.deepEqual(ui, { ...old, layout: 'circle' })
  const snapshot: Snapshot = { ...fixtureList().snapshot!, workTimes: workTimes([['Release Desk', BOX, 30, 90]]) }
  const html = view(ui, { answer: { ...fixtureList(), snapshot } })
  assert.deepEqual([...menu(html)!.matchAll(/<option value="([^"]*)" selected>/g)].map((m) => m[1]), ['circle'])
  assert.ok(!/callout danger|could not draw|Nothing to show/.test(html))
  // The picture has every bot of that server, or its name is under it, and the time of who worked.
  const picture = /<svg [^>]*class="bt-graph circle focus"[^]*?<\/svg>/.exec(html)![0]
  const under = /<ul class="quiet-bots"[^]*?<\/ul>/.exec(html)?.[0] ?? ''
  for (const b of snapshot.botHomes.filter((b) => b.mac === BOX)) assert.notEqual(picture.includes(`data-node="${b.name}"`), under.includes(`data-node="${b.name}"`), b.name)
  assert.match(picture, /<tspan class="after"[^>]*>10h<\/tspan>/)
  assert.match(html, /<option value="circle" selected>Circle<\/option>/)
  // What the panel stores from then on is the Circle.
  assert.equal(normalizeUi(JSON.parse(JSON.stringify(ui))).layout, 'circle')
})

test('the picked layout is remembered, and one it does not know falls back to Circle', () => {
  for (const layout of Object.keys(LAYOUTS)) assert.equal(normalizeUi(JSON.parse(JSON.stringify({ ...DEFAULT_UI, layout }))).layout, layout)
  for (const layout of ['graph', 'time', 'spiral', '', null, 3, 'toString', undefined]) assert.equal(normalizeUi({ layout }).layout, 'circle', String(layout))
  assert.equal(normalizeUi({ ring: { talk: 'x' } }).ring, null)
  const ring = { talk: ['Docs Bot'], quiet: ['Release Desk'], at: 5 }
  assert.deepEqual(normalizeUi(JSON.parse(JSON.stringify({ ring }))).ring, ring)
})

test('a layout changes the picture, its marks and what Explain says of it, and nothing else on the page', () => {
  const place = /<div class="legend-body">[^]*?<\/div><\/details>(<p class="graph-note">[^<]*<\/p>)?/
  // The Circle has no outer rings, so the counts over it show none: the two oranges, and a red dot for stuck.
  const marks = (html: string) => html.replace(/(<(?:span|button) class="chip m-(?:waiting|idle|stuck)[^>]*>)(?:<i class="key-(?:ring|badge)[^>]*><\/i>|<svg class="key-stuck".*?<\/svg>)+/g, '$1')
  const rest = (html: string) => marks(html.replace(/<svg [^>]*class="bt-graph[^]*?<\/svg>/, '').replace(/<select data-filter="layout"[^]*?<\/select>/, '').replace(place, ''))
  const svg = (html: string) => /<svg [^>]*class="bt-graph[^]*?<\/svg>/.exec(html)![0]
  const seen = new Set<string | undefined>()
  for (const layout of Object.keys(LAYOUTS) as LayoutName[]) {
    for (const ui of [{}, { mac: BOX }, { bot: 'Release Desk' }, { selection: { kind: 'node', id: 'Infra Keeper' } }, { window: '24h' }] as Partial<UiState>[])
      assert.equal(rest(view({ ...ui, layout })), rest(view(ui)), `${layout} ${JSON.stringify(ui)}`)
    const page = view({ layout, explain: true })
    seen.add(svg(page))
    seen.add(place.exec(page)?.[0])
  }
  // Every layout has a picture and an explanation of its own.
  assert.equal(seen.size, 2 * Object.keys(LAYOUTS).length)
  // The counts over it have the marks of the picture.
  const chip = (layout: LayoutName, name: string) => new RegExp(`<(?:span|button) class="chip m-${name}[^>]*>((?:<i [^>]*></i>|<svg.*?</svg>)*)`).exec(view({ layout }))!
  const [full, soft] = ['<i class="key-badge blank"></i>', '<i class="key-badge blank soft"></i>']
  for (const layout of Object.keys(LAYOUTS) as LayoutName[]) {
    const circle = layout === 'circle'
    assert.equal(chip(layout, 'waiting')[1], circle ? full + soft : full, layout)
    assert.equal(chip(layout, 'idle')[1], circle ? full : '<i class="key-ring idle"></i>', layout)
    assert.match(chip(layout, 'stuck')[1], circle ? /^<svg class="key-stuck"/ : /^<i class="key-ring"><\/i>$/, layout)
    assert.match(chip(layout, 'idle')[0], /title="Idle until you answer: /)
    assert.match(chip(layout, 'stuck')[0], /data-jump="stuck"/)
  }
})

test('Explain has the marks of the layout that shows, and no others', () => {
  // A mark in Explain, and what it stands for in the picture.
  const marks: [string, RegExp][] = [
    ['<svg class="key-line bright', /class="edge-tip"/],
    ['<svg class="key-line needs-you', /class="edge needs-you( near)?"/],
    ['class="key-pull"', /class="edge needs-you pull/],
    ['class="key-age"', /class="ask-age"/],
    ['class="key-ring"', /class="stuck-ring"/],
    ['class="key-ring idle"', /class="idle-ring"/],
    ['class="key-stuck"', /class="time-dot stuck"/],
    ['class="key-badge soft"', /class="badge middle soft"/],
    ['class="key-time"', /class="time-rest"/],
    ['class="key-wait idle"', /class="wait-box"/],
    ['class="key-cell bright"', /<circle class="cell-dot"/],
    ['class="key-cell square"', /<rect class="cell-dot"/]
  ]
  const snap = crowd({ bots: 25, items: 20, pairs: 50 })
  for (const layout of Object.keys(LAYOUTS) as LayoutName[]) {
    const page = view({ layout, explain: true }, { answer: { snapshot: snap, refreshing: false, error: null }, now: CROWD_NOW })
    const [, key, picture] = /<div class="legend-body">([^]*?)<\/details>[^]*?(<svg [^>]*class="bt-graph[^]*?<\/svg>)/.exec(page)!
    for (const [mark, drawn] of marks) assert.equal(key.includes(mark), drawn.test(picture), `${mark} in ${layout}`)
    for (const mark of ['key-badge', 'key-live', 'key-live chat', 'key-dot mac-0']) assert.ok(key.includes(`class="${mark}"`), `${mark} in ${layout}`)
  }
})

test('a trace that names items gets an Open item button for each', () => {
  const snap = withLocalItem()
  const row: TraceRow = { id: 'tr_demo', label: 'Item 17: Pick the icon set', state: 'waiting', answered: false, holderLabel: 'You', heldSince: FIXTURE_NOW - 60_000, lastAt: FIXTURE_NOW - 60_000, macs: [LOCAL_NAME], bots: ['Design Desk'], stuck: [], count: 2, items: [`${LOCAL_NAME}:17`, `${BOX}:41`] }
  const html = renderTraceRows([row], FIXTURE_NOW, openContext(snap))
  assert.match(html, /<li class="trace-row link" data-trace="tr_demo"[^>]*>.*data-action="open-item" data-key="Laptop:17"[^>]*>Open item #17<svg/s)
  assert.match(html, /data-action="open-item" data-key="Build Box:41"[^>]*>Open item #41<svg/)
  assert.equal(count(html, 'data-action="open-item"'), 2)
  // Drawn through the whole panel: the Who has the ball tab lists the item with its button.
  const answer: ListAnswer = { snapshot: snap, refreshing: false, error: null }
  const ball = view({ tab: 'ball' }, { answer, opens: { [`${LOCAL_NAME}:17`]: { state: 'failed', error: 'timed out' } } })
  assert.ok(ball.includes('data-key="Laptop:17"'))
  assert.ok(ball.includes('Could not open the item: timed out'))
})
