// The panel's HTML for the fixtures: the graph first, Who has the ball second, a trace as a
// swimlane, and the Stuck and Waiting on you lists. The panel script only puts this on the page.
import { assert, test } from 'orca/testing'
import { FIXTURE_NOW, fixtureDetail, fixtureList, fixtureTraceId } from '../test/fixture-model'
import { LOCAL_NAME, SERVER, localItems } from '../test/fixtures/sample'
import { edgeId } from './graph'
import { normalizeItems, type HostData, type StuckItem } from './model'
import type { ListAnswer } from './protocol'
import type { Snapshot, TraceRow } from './snapshot'
import {
  DEFAULT_UI,
  openContext,
  normalizeUi,
  renderApp,
  renderItemList,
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
const ITEM = '<li class="item'

test('the panel opens on the graph, with filters, counts, the legend and what waits', () => {
  const html = view()
  assert.match(html, /<button role="tab" class="tab" data-tab="graph" aria-selected="true">Graph<\/button>/)
  assert.match(html, /data-tab="ball" aria-selected="false">Who has the ball</)
  assert.ok(html.indexOf('<svg') < html.indexOf('Waiting on you ('), 'the graph comes before the lists')
  for (const filter of ['mac', 'bot', 'window']) assert.ok(html.includes(`data-filter="${filter}"`))
  assert.match(html, /<label>Server <select data-filter="mac"><option value="all" selected>Every server<\/option><option value="Laptop">Laptop<\/option><option value="Build Box">Build Box<\/option>/)
  assert.match(html, /<span class="chip s-waiting">10 waiting on you<\/span>/)
  assert.match(html, /<span class="chip s-stuck">2 stuck<\/span>/)
  // The legend says how each state is decided.
  assert.match(html, /How Stuck, Waiting on you and Moving are decided/)
  assert.match(html, /orca bot item list, on every Orca read/)
  assert.match(html, /coordinator&#39;s reply/)
  // Per-bot counts and every item: number, title, bot, server, how long.
  assert.match(html, /data-bot="Docs Bot"[^>]*>Docs Bot <b>3<\/b>/)
  assert.equal(count(html, ITEM), 10)
  assert.match(html, /#41<\/span> <span class="item-title">Ship v2\.4\.0 of the sample app<\/span>/)
  assert.match(html, /Release Desk · Build Box · waiting \d/)
  // Each Orca has its colour in the key.
  assert.match(html, /<span class="key-dot mac-0"><\/span>Laptop <span class="key-dot mac-1"><\/span>Build Box/)
})

test('the server filter shows only with more than one Orca, and a server no longer read filters nothing', () => {
  const list = fixtureList()
  const one: Snapshot = { ...list.snapshot!, macs: [BOX] }
  const html = view({}, { answer: { ...list, snapshot: one } })
  assert.ok(!html.includes('data-filter="mac"'))
  assert.ok(html.includes('data-filter="bot"'))
  // A server the user turned off since: everything shows, as with Every server.
  const gone = view({ mac: 'Spare Box' })
  assert.match(gone, /<span class="chip s-waiting">10 waiting on you<\/span>/)
  assert.match(gone, /<option value="all" selected>Every server<\/option>/)
})

test('Who has the ball lists stuck workers, items and the traces by state', () => {
  const html = view({ tab: 'ball' })
  assert.ok(!html.includes('<svg class="bt-graph"'))
  assert.match(html, /Stuck \(2\)/)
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
  assert.match(html, /<div class="stuck-who">Worker s1 · Deploy Preview · Release Desk · Build Box<\/div>/)
  assert.match(html, /<div class="stuck-reason">Hit its usage limit and stopped working: Claude hit its weekly limit\. Resets Dec 14 at 6am\.<\/div>/)
  assert.match(html, /since 16:30 UTC \(1h 30m\) · the limit lifts 12-13 05:00 UTC/)
  assert.match(html, /Task: Item 77: fix the deploy/)
  assert.match(html, /data-trace="tr_1"/)
  assert.match(renderStuckList([{ ...s, bot: null, traceId: null, live: true }], FIXTURE_NOW), /bot unknown · Build Box[^]*Orca shows the prompt now/)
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
  assert.match(html, /<h3>Live workers \(1\)<\/h3><ul class="list plain"><li>Worker lim001 · Cache warmup<\/li><\/ul>/)
  assert.match(html, /<h3>Traces in the last 7 days \(\d+\)<\/h3>/)
  assert.match(html, /class="node mac-1 selected" data-node="Infra Keeper"/)
  // The lists under the graph give way to the selection.
  assert.ok(!html.includes('Click a bot to see'))
})

test('clicking an arrow lists the messages between the two bots; You lists every item', () => {
  const html = view({ selection: { kind: 'edge', id: edgeId('Design Desk', 'Infra Keeper') } })
  assert.match(html, /<h2>Design Desk ⇄ Infra Keeper<\/h2>/)
  assert.match(html, /17:01 UTC · Handoff · Design Desk → Infra Keeper/)
  assert.match(html, /Renew the preview server&#39;s certificate/)
  assert.match(html, /class="msg link" data-trace="tr_/)
  const you = view({ selection: { kind: 'node', id: '@you' } })
  assert.match(you, /<h2>You<\/h2>/)
  assert.equal(count(you, ITEM), 10)
  const items = view({ selection: { kind: 'edge', id: edgeId('Test Bench', '@you') } })
  assert.match(items, /<h2>Test Bench → You<\/h2>/)
  assert.equal(count(items, ITEM), 2)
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
    items: s.items.map((i) => ({ ...i, title: evil, ask: evil, bot: i.bot === 'Release Desk' ? evil : i.bot })),
    stuck: s.stuck.map((x) => ({ ...x, reason: evil, laneLabel: evil, task: evil })),
    links: s.links.map((l) => ({ ...l, subject: evil })),
    botHomes: [...s.botHomes, { name: evil, mac: BOX }],
    bots: [...s.bots, evil],
    macs: [...s.macs, evil]
  }
  const answer = { ...list, snapshot: snap }
  const id = fixtureTraceId('Item 41')
  const detail = fixtureDetail(id)!
  const pages = [
    view({}, { answer }),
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
  assert.deepEqual(normalizeUi({ tab: 'nope', window: 'year', selection: { kind: 'x', id: 1 }, legend: 'yes' }), DEFAULT_UI)
  assert.deepEqual(normalizeUi({ tab: 'ball', mac: BOX, bot: 'Release Desk', window: '7d', selection: { kind: 'edge', id: 'a→b' }, trace: 'tr_1', showStatus: true, legend: false }), {
    tab: 'ball',
    mac: BOX,
    bot: 'Release Desk',
    window: '7d',
    selection: { kind: 'edge', id: 'a→b' },
    trace: 'tr_1',
    showStatus: true,
    legend: false
  })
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
  assert.match(html, /<button class="btn small" data-action="open-item" data-key="Laptop:17" title="Open Design Desk&#39;s item 17 in Orca">Open item<\/button>/)
  assert.match(html, /<button class="btn small" data-action="open-item" data-key="Build Box:41" title="Open Release Desk&#39;s item 41 in Orca">Open item<\/button>/)
  const elsewhere = snap.items.filter((i) => !i.here && i.chat?.title !== 'Home')
  assert.equal(elsewhere.length, 2)
  for (const i of elsewhere) assert.ok(html.includes(`data-key="${i.key}"`), i.key)
  assert.ok(!html.includes('open-chat') && !html.includes('class="note"'))
  // The whole question, line breaks kept, under the item; the chat's title in its line.
  assert.ok(html.includes('<div class="question">Pick a release day:\n\n- Tuesday\n- Thursday</div>'))
  assert.match(html, /Release Desk · Build Box · waiting [^<]* · chat &quot;Home&quot;/)
  assert.match(html, /Docs Bot · Build Box · waiting [^<]* · chat &quot;API review&quot;/)
  // An item whose bot id is not known has no button.
  const unknown = renderItemList([{ ...release, botId: null }], FIXTURE_NOW, true, openContext(snap))
  assert.equal(count(unknown, 'data-action="open-item"'), 0)
})

test('Open item shows that it is opening, then a short line or the error', () => {
  const snap = withLocalItem()
  const key = `${BOX}:41`
  const items = snap.items.filter((i) => i.key === key)
  const state = (s: OpenState) => renderItemList(items, FIXTURE_NOW, true, openContext(snap, { [key]: s }))
  assert.match(state({ state: 'opening' }), /data-key="Build Box:41"[^>]* disabled>Opening…<\/button>/)
  assert.ok(state({ state: 'opened', bot: 'Release Desk', number: 41 }).includes('<span class="meta">Opened item 41 of Release Desk.</span>'))
  const failed = state({ state: 'failed', error: 'Item <41> is not in Needs you now.' })
  assert.ok(failed.includes('<span class="chat-error">Could not open the item: Item &lt;41&gt; is not in Needs you now.</span>'))
  assert.match(failed, /data-key="Build Box:41"[^>]*>Open item<\/button>/, 'the button stays to try again')
})

test('a trace that names items gets an Open item button for each', () => {
  const snap = withLocalItem()
  const row: TraceRow = { id: 'tr_demo', label: 'Item 17: Pick the icon set', state: 'waiting', holderLabel: 'You', heldSince: FIXTURE_NOW - 60_000, lastAt: FIXTURE_NOW - 60_000, macs: [LOCAL_NAME], bots: ['Design Desk'], stuck: [], count: 2, items: [`${LOCAL_NAME}:17`, `${BOX}:41`] }
  const html = renderTraceRows([row], FIXTURE_NOW, openContext(snap))
  assert.match(html, /<li class="trace-row link" data-trace="tr_demo"[^>]*>.*data-action="open-item" data-key="Laptop:17"[^>]*>Open item #17<\/button>/s)
  assert.match(html, /data-action="open-item" data-key="Build Box:41"[^>]*>Open item #41<\/button>/)
  assert.equal(count(html, 'data-action="open-item"'), 2)
  // Drawn through the whole panel: the Who has the ball tab lists the item with its button.
  const answer: ListAnswer = { snapshot: snap, refreshing: false, error: null }
  const ball = view({ tab: 'ball' }, { answer, opens: { [`${LOCAL_NAME}:17`]: { state: 'failed', error: 'timed out' } } })
  assert.ok(ball.includes('data-key="Laptop:17"'))
  assert.ok(ball.includes('Could not open the item: timed out'))
})
