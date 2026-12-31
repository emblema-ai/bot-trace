// The Timeline tab over a made-up day with every reason to wait: that its sums, its lists and its bars say the same as the
// record, that nothing is said that is not known, and that it fits at 340 px and with long days of many workers.
import { assert, test } from 'orca/testing'
import { DEMO_NOW, demoList } from '../test/demo'
import { DAYS, demoTimeline, longDays, madeRound, madeTimeline } from '../test/demo-timeline'
import { openPanel } from '../test/page'
import { colorsOf } from './device-colors'
import { crowdOf, lanesOf, lengthOf, rowsByBot, sumsOf } from './lanes'
import { HOUR } from './model'
import { textWidth } from './parts'
import { ALL } from './snapshot'
import { hours } from './time'
import { timelineData, normalizeTimeline, type TimelineData } from './timeline'
import { NO_TIMELINE, TIMELINE_CSS, TIMELINE_FOLDS, labelWidth, type TimelineState } from './timeline-view'
import { DEFAULT_UI, PANEL_CSS, renderApp, type UiState } from './view'
import { GROUPS, WHY, standsStill, type Group, type What } from './waits'

const MINUTE = 60_000
const EVERY = { mac: ALL, bot: ALL }
const show = (data: TimelineData | null | undefined, ui: Partial<UiState> = {}, more: Partial<TimelineState> = {}, width = 820, folds: string[] = []) =>
  renderApp({ answer: demoList(), busy: false, requestError: null, detail: null, ui: { ...DEFAULT_UI, tab: 'timeline', ...ui }, now: DEMO_NOW + MINUTE, width, timeline: { ...NO_TIMELINE, data, ...more }, folds: new Set(folds), timeZone: 'UTC' })
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ')
const main = (html: string) => /<main>[^]*<\/main>/.exec(html)![0]
const sum = (all: readonly number[]) => all.reduce((a, b) => a + b, 0)
const near = (a: number, b: number, by = 1) => assert.ok(Math.abs(a - b) <= by, `${a} and ${b}`)
/** The names of the items, in their order. */
const items = (html: string) => [...html.matchAll(/<span class="item-num">#(\d+)</g)].map((m) => Number(m[1]))
const reasons = (html: string) => [...html.matchAll(/data-why="(\w+)"/g)].map((m) => m[1])
/** Whom they waited for, the lines on top, in their order. */
const groups = (html: string) => [...html.matchAll(/data-key="timeline why (\w+)"/g)].map((m) => m[1])
const OPEN = (Object.keys(GROUPS) as Group[]).map((g) => TIMELINE_FOLDS.why(g))

test('the sums on top are those of the bars: the three states, whom they waited for, and what was true meanwhile', () => {
  const d = demoTimeline()
  const lanes = lanesOf(d, EVERY)
  const s = sumsOf(lanes)
  const spans = lanes.flatMap((l) => l.counted)
  near(s.all, sum(spans.map(lengthOf)))
  near(s.all, s.work + s.command + s.still)
  near(s.still, sum(s.groups.map((g) => g.ms)))
  const downward = (all: { ms: number }[]) => assert.deepEqual(all.map((a) => a.ms), all.map((a) => a.ms).sort((a, b) => b - a))
  downward(s.groups)
  for (const g of s.groups) {
    near(g.ms, sum(g.why.map((w) => w.ms)))
    downward(g.why)
    assert.ok(g.why.every((w) => WHY[w.what].group === g.group))
  }
  assert.equal(new Set(s.groups.flatMap((g) => g.why.map((w) => w.what))).size, 11, 'the day has every reason')
  assert.equal(s.groups.length, 5)
  near(s.beside.all, s.groups.find((g) => g.group === 'bot')!.ms)
  assert.ok(s.beside.rest + s.beside.work <= s.beside.seen + 1 && s.checks > 0 && s.checks < s.command)
  const said = text(show(d))
  assert.ok(said.includes(`${hours(s.all)} of open workers, added up · recorded here since 11:25`))
  const percents = [...said.matchAll(/(\d+)% (?:at work|a command runs|stands still)/g)].map((m) => Number(m[1]))
  assert.equal(percents.length, 3)
  near(sum(percents), 100)
  assert.ok(said.includes(`a command runs (${Math.round((100 * s.checks) / s.command)}% of it during checks)`))
  assert.ok(said.includes(`Whom they waited for while they stood still, ${hours(s.still)}`))
  // One line for each, with a few words on what was true meanwhile. The reasons are inside, and so is the rest of that.
  const rested = Math.round((100 * s.beside.rest) / s.beside.seen)
  assert.deepEqual(groups(show(d)), s.groups.map((g) => g.group))
  assert.deepEqual(reasons(show(d)), [])
  for (const { group, ms } of s.groups) assert.ok(said.includes(` ${GROUPS[group]} ${group === 'bot' ? `the bot rested too for ${rested}% of it ` : ''}${hours(ms)} `), group)
  assert.ok(!said.includes('Meanwhile'))
  const inside = show(d, {}, {}, 820, OPEN)
  assert.deepEqual(reasons(inside), s.groups.flatMap((g) => g.why.map((w) => w.what)))
  for (const { what, ms } of s.groups.flatMap((g) => g.why)) assert.ok(text(inside).includes(`${WHY[what].label} ${hours(ms)}`), what)
  assert.ok(text(inside).includes(`Meanwhile: its bot was paused in Orca for ${Math.round((100 * s.beside.paused) / s.beside.seen)}% of it, its bot rested too for ${rested}%, its bot was at work for ${Math.round((100 * s.beside.work) / s.beside.seen)}%, `))
  // Of a wait that began before anybody looked, the parts are of the time since then, and that is said.
  const early = normalizeTimeline(timelineData(madeTimeline([madeRound({ dispatch: 'ctx_o', bot: 'Docs Bot', title: 'Long', from: 120, steps: [['wrote', 120, { rest: 0.25, work: 0.25 }]] })]), 8, DEMO_NOW))!
  for (const r of early.rounds) for (const span of r.spans) span.unseen = HOUR
  assert.ok(text(show(early, {}, {}, 820, OPEN)).includes('Meanwhile, in the 1h of it that Bot Trace looked: its bot rested too for 50% of it, its bot was at work for 50%.'))
  // The bots add up to the bars, and each to its items. The one rest that went on while its server was not read is there whole.
  const bots = rowsByBot(lanes, { why: null, over: 0 })
  near(sum(bots.map((b) => b.still)), sum(lanes.map((l) => l.still)))
  near(sum(bots.map((b) => b.still)) - s.still, 25 * MINUTE)
  for (const b of bots) near(b.still, sum(b.rows.map((r) => r.still)))
})

test('what the period cuts counts by its part, and what lies outside is not there', () => {
  const [all, last] = [demoTimeline(8), demoTimeline(3)]
  const [a, b] = [sumsOf(lanesOf(all, EVERY)), sumsOf(lanesOf(last, EVERY))]
  assert.ok(b.all < a.all && b.all > 0)
  for (const l of lanesOf(last, EVERY)) {
    assert.ok(l.spans.every((s) => s.from >= last.from && s.to <= last.at) && l.rounds.every((r) => r.from >= last.from && r.to <= last.at && r.to > r.from))
    assert.ok(l.rounds.length > 0, 'no row without a bar')
  }
  const wait = { dispatch: 'ctx_x', bot: 'Docs Bot', title: 'Long', from: 360, steps: [['wrote', 360, { rest: 0.5, work: 0.5 }]] as never }
  const half = normalizeTimeline(timelineData(madeTimeline([madeRound(wait)]), 3, DEMO_NOW))!
  const s = sumsOf(lanesOf(half, EVERY))
  assert.deepEqual([s.still, s.beside.rest, s.beside.work], [3 * HOUR, 1.5 * HOUR, 1.5 * HOUR])
  // One that was over before the period leaves no empty row, whoever sends it.
  assert.deepEqual(lanesOf({ ...demoTimeline(8), from: DEMO_NOW - HOUR }, EVERY).filter((l) => l.rounds.length === 0), [])
})

test('a follow-up is on the line of its chat, a worker with several items stands once, and those that waited longest are first', () => {
  const d = demoTimeline()
  const bots = rowsByBot(lanesOf(d, EVERY), { why: null, over: 0 })
  assert.deepEqual(bots.map((b) => b.bot), ['Release Desk', 'Infra Keeper', 'Docs Bot', 'Test Bench', null])
  const release = bots[0]
  assert.deepEqual(release.rows.map((r) => r.item?.number ?? null), [41, 44, null])
  const [chat, other] = release.rows[0].lanes
  assert.deepEqual([chat.rounds.length, chat.title, chat.to, other.rounds.length, other.mac], [2, 'Build the installer again, with the new name', null, 1, 'Spare Box'])
  assert.deepEqual([release.open, release.atWork], [2, 0])
  const html = show(d)
  assert.equal((html.match(/#57</g) ?? []).length, 1)
  assert.ok(text(html).includes('#57 Search in the docs stood still 1h 37m · +1 more item'))
  assert.equal((html.match(/class="tl-line"/g) ?? []).length, 1, 'a thin line between its two rounds only')
})

test('the small picture beside a bot is its bars added up: in the same shades, one on the other, to the height of all that were open', () => {
  const d = demoTimeline()
  const bots = rowsByBot(lanesOf(d, EVERY), { why: null, over: 0 })
  const lanes = bots[0].rows.flatMap((r) => r.lanes)
  const crowd = crowdOf(lanes, d.from, d.at, 48)
  const all = crowd.map((c) => c.work + c.command + c.still + c.blank)
  assert.equal(Math.max(...all), 3)
  crowd.forEach((c, i) => {
    const at = d.from + ((i + 0.5) * (d.at - d.from)) / 48
    const isIn = (s: { from: number; to: number }) => s.from <= at && s.to > at
    assert.equal(all[i], lanes.filter((l) => l.rounds.some(isIn)).length)
    assert.equal(c.still, lanes.filter((l) => l.rounds.some(isIn) && l.spans.some((s) => isIn(s) && standsStill(s.what))).length)
  })
  const drawn = [...show(d).matchAll(/tl-crowd">[^]*?<svg viewBox="0 0 120 (\d+)"[^>]*>([^]*?)<\/svg>/g)]
  assert.equal(drawn.length, bots.length)
  // The first bot has all three and the dashed frame, by the names that the bars have too. No shade is of its own.
  assert.deepEqual([...drawn[0][2].matchAll(/class="([\w-]+)"/g)].map((m) => m[1]), ['tl-work', 'tl-command', 'tl-still', 'tl-blank'])
  const bars = new Set([...show(d).matchAll(/class="tl-lane"><svg[^]*?<\/svg>/g)].flatMap(([svg]) => [...svg.matchAll(/<path class="([\w-]+)"/g)].map((m) => m[1])))
  for (const [, most, paths] of drawn) {
    for (const name of [...paths.matchAll(/class="([\w-]+)"/g)].map((m) => m[1])) assert.ok(bars.has(name), name)
    const ys = [...paths.matchAll(/(?:V|M\d+ )([\d.-]+)/g)].map((m) => Number(m[1]))
    assert.ok(Math.min(...ys) === 0 && Math.max(...ys) === Number(most), paths)
  }
  assert.ok(!/tl-(open|busy)/.test(PANEL_CSS))
})

test('beside its dot a bot has the name of its device', () => {
  const snap = demoList().snapshot!
  const homes = snap.botHomes.filter((h) => snap.macs.includes(h.mac))
  const html = show(normalizeTimeline(timelineData(madeTimeline(homes.map(({ name }) => madeRound({ dispatch: `ctx ${name}`, bot: name, title: 'Works', from: 60, steps: [['work', 60]] }))), 8, DEMO_NOW)))
  const named = [...html.matchAll(/<i class="key-dot mac-(\d)"><\/i><span><b>([^<]+)<\/b><em>([^<]+)<\/em>/g)].map((m) => [m[2], m[3], Number(m[1])])
  assert.ok(new Set(homes.map((h) => h.mac)).size > 1)
  assert.deepEqual(named.sort(), homes.map((h) => [h.name, h.mac, colorsOf(snap).get(h.mac)!]).sort())
})

test('the filters: a server, a bot, one reason, and only those that stood still for over an hour', () => {
  const d = demoTimeline()
  const bots = (html: string) => [...html.matchAll(/class="tl-name"[^>]*>.*?<b>(.*?)<\/b>/g)].map((m) => m[1])
  assert.deepEqual(bots(show(d)), ['Release Desk', 'Infra Keeper', 'Docs Bot', 'Test Bench', 'Bot not known'])
  assert.deepEqual(bots(show(d, { mac: 'Spare Box' })), ['Release Desk', 'Test Bench'])
  assert.deepEqual(bots(show(d, { bot: 'Docs Bot' })), ['Docs Bot'])
  assert.ok(text(show(d, { bot: 'Test Bench' })).includes('Test Bench Build Box 1 of 1 at work · did not stand still'))
  // The sums are those of what shows.
  assert.ok(text(show(d, { bot: 'Docs Bot' })).includes(` ${hours(sumsOf(lanesOf(d, { mac: ALL, bot: 'Docs Bot' })).all)} of open workers`))
  const note = show(d, {}, { why: 'note' }, 820, [TIMELINE_FOLDS.why('nobody')])
  assert.deepEqual([bots(note), items(note)], [['Infra Keeper'], [91]])
  assert.ok(text(note).includes('waited 3h') && note.includes('data-why="note" aria-pressed="true"') && groups(note).length === 5, 'the lines on top stay')
  assert.deepEqual(reasons(note), ['note', 'undelivered'], 'only what is inside the open one')
  // A reason that nobody waits for in this view is no filter.
  assert.deepEqual(bots(show(d, { bot: 'Docs Bot' }, { why: 'note' })), ['Docs Bot'])
  const long = show(d, { longWaits: true })
  assert.ok(items(long).length < items(show(d)).length && !items(long).includes(12))
  assert.ok(text(show(d, { bot: 'Test Bench', longWaits: true })).includes('No worker is left with this filter.'))
  assert.match(show(d, { hours: 24 }), /<option value="24" selected>Last 24 hours</)
})

test('a picked bar says what it waited for and ran, in the order of time, with what was true meanwhile', () => {
  const picked = (lane: string) => text(/<div class="tl-pick">[^]*?<\/ul>[^]*?<\/div>/.exec(show(demoTimeline(), {}, { lane }))![0])
  const release = picked('Release Desk chat-rel1')
  for (const says of [
    'Build the installer again, with the new name Release Desk · on Build Box · 10:25 to now · 2 rounds',
    '12:10 to 12:45 a command ran 35m: "Run every test". Meanwhile the checks of its pull request ran for 20% of it.',
    '13:04 to 14:22 stood still 1h 18m: it wrote to its bot last. Meanwhile its bot was at rest for 80% of it, and another worker of the item was at work for 60% of it.',
    '16:49 to 17:02 a command ran 13m, with its tool Bash.',
    '17:38 to now stands still 22m: its bot has not read its message yet. Meanwhile its bot was at work all the time.'
  ]) assert.ok(release.includes(says), `${says}\n${release}`)
  assert.ok(picked('Docs Bot ctx_doc1').includes('stood still 1h 12m: its account has reached its limit. It was to lift 14:02.'))
  assert.ok(picked('Docs Bot ctx_doc3').includes('stood still 14m: a prompt in its chat waits for an answer.'))
  assert.ok(picked('Infra Keeper ctx_inf1').includes('it only sent its bot a note, which wakes no bot, so perhaps nobody goes on.'))
  assert.ok(!picked('Infra Keeper ctx_inf2').includes('its bot was'), 'for a message it has not begun with, its bot has no next move')
  // Nothing recorded: only that is said.
  const blank = show(demoTimeline(), {}, { lane: 'Release Desk ctx_rel5' })
  assert.ok(text(blank).includes('Only its start and its end are known') && blank.includes('class="tl-blank"'))
})

test('how many stand still now is a plain number, and a bot that is paused in Orca is called so', () => {
  const steps = (last: What, more = {}): Parameters<typeof madeRound>[0]['steps'] => [['work', 100], [last, 60, more]]
  const rounds = [
    madeRound({ dispatch: 'ctx_1', bot: 'Infra Keeper', title: 'One', from: 100, steps: steps('wrote', { rest: 1, paused: 0.9 }) }),
    madeRound({ dispatch: 'ctx_2', bot: 'Infra Keeper', title: 'Two', from: 100, steps: steps('stopped', { rest: 1, paused: 0.2 }) }),
    madeRound({ dispatch: 'ctx_3', bot: 'Docs Bot', title: 'Three', from: 100, steps: steps('wrote', { rest: 1 }) }),
    madeRound({ dispatch: 'ctx_4', bot: 'Docs Bot', title: 'Four', from: 100, steps: steps('command') }),
    // Over, and one whose server is not read any more: neither says anything of now.
    madeRound({ dispatch: 'ctx_5', bot: 'Docs Bot', title: 'Five', from: 100, to: 20, steps: steps('wrote') })
  ]
  const lost = madeRound({ dispatch: 'ctx_6', bot: 'Docs Bot', title: 'Six', from: 100, steps: steps('wrote') })
  lost.spans.at(-1)!.to -= 10 * MINUTE
  const d = demoTimeline(8, madeTimeline([...rounds, lost]))
  const said = (ui: Partial<UiState> = {}, data = d) => / (\d+ of [^.]* now\.(?: [^.]* paused in Orca\.)?)/.exec(text(show(data, ui)))?.[1]
  assert.equal(said(), '3 of 4 workers stand still now. The bots of 2 of them are paused in Orca.')
  assert.equal(said({ bot: 'Docs Bot' }), '1 of 2 workers stands still now.')
  assert.equal(said({}, demoTimeline(8, madeTimeline(rounds.slice(0, 1)))), '1 of 1 worker stands still now. Its bot is paused in Orca.')
  assert.equal(said({ bot: 'Infra Keeper' }), '2 of 2 workers stand still now. Their bots are paused in Orca.')
  assert.equal(said({}, demoTimeline(8, madeTimeline([rounds[0], rounds[2]]))), '2 of 2 workers stand still now. The bot of 1 of them is paused in Orca.')
  assert.equal(said({}, demoTimeline(8, madeTimeline([rounds[4], lost]))), undefined)
  // Beside the wait it stands for how long it was so, and at the bot that it is so.
  const [one, two] = ['ctx_1', 'ctx_2'].map((lane) => text(/<div class="tl-pick">[^]*?<\/ul>/.exec(show(d, {}, { lane: `Infra Keeper ${lane}` }))![0]))
  assert.ok(one.includes('it wrote to its bot last. Meanwhile its bot was paused in Orca for 90% of it.'), one)
  assert.ok(two.includes('it stopped without a report to its bot. Meanwhile its bot was at rest all the time.'), two)
  const html = show(d, { bot: 'Infra Keeper' }, {}, 820, OPEN)
  assert.ok(text(html).includes('Infra Keeper Build Box paused in Orca · stood still 2h'))
  assert.ok(text(html).includes('Its bot the bot was paused in Orca for 55% of it') && text(html).includes('Meanwhile: its bot was paused in Orca for 55% of it, its bot rested too for 100%.'))
  assert.ok(!text(show(d, { bot: 'Docs Bot' })).includes('paused'))
})

test('what is not known is said: before the recording, a server that was silent, too much to keep, workers that are done', () => {
  const d = demoTimeline()
  const said = text(show(d))
  const note = 'This device has recorded since 11:25; each of your devices keeps its own record. The numbers on top count from then on: of what ran before, only the start and the end are known.'
  assert.ok(said.includes(note) && !said.includes('has been recorded since'))
  assert.ok(said.includes('Not recorded: Spare Box 25m') && !text(show(d, { mac: 'Laptop' })).includes('Not recorded'))
  assert.ok(said.includes('3 workers are done with their chat still open: they do not count here.'))
  // These are small print: they stand below the last bar.
  const last = show(d).lastIndexOf('class="tl-lane"')
  for (const note of ['has recorded since', 'workers are done', '</i>only start and end known']) assert.ok(show(d).indexOf(note) > last, note)
  // A server that came later has its own start, also when it is the only one that shows. Of a record that is older than what
  // is kept, the start says nothing.
  const since = (mac: string, from: number) => ({ ...d, seen: d.seen.map((s, i) => (s.mac === mac && d.seen.findIndex((o) => o.mac === mac) === i ? { ...s, from } : s)) })
  const later = since('Laptop', DEMO_NOW - 2 * HOUR)
  assert.ok(text(show(later)).includes('Laptop has been recorded since 16:00, and counts from then on.') && text(show(later)).includes(note))
  assert.ok(text(show(later, { mac: 'Laptop' })).includes('added up · recorded here since 16:00') && text(show(later, { mac: 'Build Box' })).includes('added up · recorded here since 11:25'))
  const long = { ...d, seen: d.seen.map((s) => (s.from < DEMO_NOW - 6 * HOUR ? { ...s, from: DEMO_NOW - DAYS - HOUR } : s)) }
  assert.ok(!/recorded here|has recorded/.test(text(show(long))))
  assert.ok(text(show({ ...long, seen: long.seen.map((s) => (s.from < d.from ? { ...s, from: DEMO_NOW - 30 * HOUR } : s)) })).includes('added up · recorded here since Fri 12:00'))
  assert.ok(text(show({ ...d, cut: d.from + HOUR })).includes('There was too much to keep, so before 11:00 the oldest workers are missing.'))
  assert.ok(text(show(undefined)).includes('Reading what was recorded…'))
  assert.ok(text(show(null)).includes('Bot Trace has just begun to record what the workers do.'))
  assert.ok(text(show(undefined, {}, { error: 'It did not answer' })).includes('It did not answer'))
  assert.ok(text(show({ ...d, rounds: [] })).includes('No worker was open in this time.'))
  // Only work: no list of reasons, and no sentence on the bot.
  const busy = normalizeTimeline(timelineData(madeTimeline([madeRound({ dispatch: 'ctx_w', bot: 'Docs Bot', title: 'Works', from: 60, steps: [['work', 60]] })]), 8, DEMO_NOW))!
  assert.ok(text(show(busy)).includes('No worker stood still.') && groups(show(busy)).length === 0)
})

test('a time on another day has its day, and all times are by the clock of the user', () => {
  const d = normalizeTimeline(timelineData(madeTimeline(undefined, DEMO_NOW - 30 * HOUR), 72, DEMO_NOW))!
  assert.ok(text(show(d, { hours: 72 })).includes('recorded here since Fri 12:00 '))
  const tokyo = renderApp({ answer: demoList(), busy: false, requestError: null, detail: null, ui: { ...DEFAULT_UI, tab: 'timeline' }, now: DEMO_NOW, width: 820, timeline: { ...NO_TIMELINE, data: demoTimeline() }, timeZone: 'Asia/Tokyo' })
  assert.ok(text(tokyo).includes('This device has recorded since Sat 20:25;'), text(tokyo).slice(0, 900))
})

test('no title, name or word gets through as markup', () => {
  const evil = '<img src=x onerror="alert(1)">'
  const round = madeRound({ dispatch: 'ctx_e', chat: evil, bot: evil, title: evil, item: [1, evil], from: 100, steps: [['command', 100, { words: evil, tool: evil }], ['wrote', 50]] })
  const t = madeTimeline([round])
  t.servers.set('box', { name: evil, readAt: DEMO_NOW, since: DEMO_NOW - 2 * HOUR })
  t.gaps = [{ mac: 'box', from: DEMO_NOW - HOUR, to: DEMO_NOW - HOUR / 2 }]
  for (const width of [340, 820]) {
    const html = show(normalizeTimeline(timelineData(t, 8, DEMO_NOW)), {}, { lane: `${evil} ${evil}` }, width)
    assert.ok(!html.includes('<img') && html.includes('class="tl-pick"') && html.includes('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;'))
  }
})

test('three long days with many workers: eight items of a bot and the rest behind one line, and a page of a sane size', () => {
  const t = madeTimeline(longDays(40), DEMO_NOW - DAYS)
  const d = normalizeTimeline(timelineData(t, 72, DEMO_NOW))!
  const began = performance.now()
  const html = show(d, { hours: 72 })
  const took = performance.now() - began
  assert.ok(html.length < 1_500_000, `${html.length} characters`)
  assert.ok(took < 3000, `${took} ms`)
  const shown = items(html)
  assert.equal(shown.length, 9 * 8)
  assert.equal((html.match(/12 more items/g) ?? []).length, 9)
  // The whole list of one bot, and a bot that is shut.
  assert.equal(items(show(d, { hours: 72 }, {}, 820, [TIMELINE_FOLDS.rows('Docs Bot')])).length, 8 * 8 + 20)
  assert.equal(items(show(d, { hours: 72 }, {}, 820, [TIMELINE_FOLDS.bot('Docs Bot')])).length, 8 * 8)
  // A picked worker stays, also when it is not among the first eight.
  const last = rowsByBot(lanesOf(d, EVERY), { why: null, over: 0 })[0].rows.at(-1)!
  assert.equal(items(show(d, { hours: 72 }, { lane: last.lanes[0].key })).length, 9 * 8 + 1)
})

test('a title has two lines, in a column that grows with the panel, and is whole when one points at it', () => {
  const long = 'The first page says in plain words what the app does'
  const d = demoTimeline(8, madeTimeline([madeRound({ dispatch: 'ctx_t', bot: 'Docs Bot', title: 'Write it', item: [7, long], more: 2, from: 60, steps: [['work', 60]] })]))
  assert.deepEqual([560, 600, 820, 1000, 1600].map(labelWidth), [250, 250, 302, 371, 420])
  for (const width of [340, 560, 600, 820, 1600]) {
    const html = show(d, {}, {}, width)
    assert.ok(html.includes(`<div class="tl" style="--tl-label:${labelWidth(width)}px">`))
    assert.ok(html.includes(`<span class="tl-title" title="${long}"><span class="item-num">#7</span> ${long}</span><small>did not stand still · +2 more items</small>`))
    // The number and the title in their two lines, with a word that goes over to the next one. At 340 px the time stands beside it.
    const room = width < 560 ? width - 24 - 10 - 160 : labelWidth(width) - 39
    if (width >= 560) assert.ok(textWidth(`#7 ${long}`, 12.5) + textWidth('together', 12.5) <= 2 * room, `${width}`)
    else assert.ok(room > 130)
  }
  assert.match(TIMELINE_CSS, /\.tl-label > span \{[^}]*-webkit-line-clamp: 2;/)
  assert.ok(TIMELINE_CSS.includes('grid-template-columns: var(--tl-label) minmax(0, 1fr)'))
})

test('the words in the bars fit in them, at 340 px too, and every bar is a button with a name', () => {
  for (const width of [340, 820]) {
    const html = show(demoTimeline(), {}, {}, width)
    const pixels = width < 560 ? width - 24 : width - 24 - labelWidth(width)
    const lanes = [...html.matchAll(/<div class="tl-lane">[^]*?<\/svg>([^]*?)<\/div>/g)].map((m) => m[1])
    assert.ok(lanes.length > 10)
    let words = 0
    for (const lane of lanes) {
      const labels = [...lane.matchAll(/<i class="(\w+)" style="left:([\d.]+)%">([^<]*)<\/i>/g)].map((m) => ({ left: (Number(m[2]) / 100) * pixels, width: textWidth(m[3], 10.5) + 5 }))
      words += labels.length
      labels.forEach((l, i) => assert.ok(l.left + l.width <= (labels[i + 1]?.left ?? pixels) + 1, lane))
      assert.match(lane, /<button class="tl-bar" data-action="timeline-pick" data-lane="[^"]+" aria-expanded="false" title="[^"]+" aria-label="[^"]+ to [^"]+"/)
    }
    assert.ok(words >= (width === 340 ? 6 : 8), `${words} at ${width}`)
    // The times under the head do not run into each other or into "now".
    const axis = [.../class="tl-row tl-axis">([^]*?)<\/div><\/div>/.exec(html)![1].matchAll(/left:([\d.]+)%">([^<]+)</g)].map((m) => ({ at: (Number(m[1]) / 100) * pixels, half: textWidth(m[2], 11) / 2 }))
    axis.forEach((a, i) => assert.ok(i === 0 || a.at - a.half > axis[i - 1].at + axis[i - 1].half, `${width}`))
    assert.ok(axis.length >= 3 && pixels - axis.at(-1)!.at - axis.at(-1)!.half > textWidth('now', 11))
  }
})

/** How far apart two colours are in light, as the rules for readable pages count it. */
function contrast(a: string, b: string): number {
  const light = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

test('standing still is the palest shade and still seen on both backgrounds: it has an edge, and its words can be read', () => {
  for (const [mode, background] of [['.bt {', '#191919'], ['.light .bt {', '#ffffff']]) {
    const css = PANEL_CSS.slice(PANEL_CSS.indexOf(`${mode} --tl-work`))
    const colour = (name: string) => new RegExp(`--tl-${name}: (#[0-9a-f]{6})`).exec(css)![1]
    const [work, command, still, edge, ink] = ['work', 'command', 'still', 'edge', 'ink'].map(colour)
    assert.ok(contrast(edge, background) >= 3 && contrast(edge, still) >= 3, `${mode} the edge`)
    assert.ok(contrast(ink, still) >= 4.5, `${mode} the words`)
    // From full to pale: each is nearer to the background than the one before, and apart from it.
    const [a, b, c] = [work, command, still].map((x) => contrast(x, background))
    assert.ok(a > b * 1.4 && b > c * 1.4, `${mode} ${[a, b, c]}`)
  }
  assert.match(PANEL_CSS, /\.tl-still \{ fill: var\(--tl-still\); stroke: var\(--tl-edge\)/)
})

test('in the panel: the tab asks for its period, a click picks a bar and a reason, and a pass brings the new times', async () => {
  const p = await openPanel(demoList(), DEMO_NOW)
  assert.deepEqual(p.asked, [], 'no other tab asks for it')
  await p.click('[data-tab="timeline"]')
  assert.deepEqual(p.asked, [8])
  assert.ok(main(p.html).includes('Whom they waited for'))
  await p.click('[data-lane="Release Desk chat-rel1"]')
  assert.ok(p.html.includes('class="tl-pick"') && p.focused.dataset.lane === 'Release Desk chat-rel1', 'the focus stays')
  await p.click('[data-lane="Release Desk chat-rel1"]')
  assert.ok(!p.html.includes('class="tl-pick"'))
  const every = items(p.html).length
  assert.ok(every > 5 && !p.html.includes('data-why'))
  await p.click('[data-key="timeline why nobody"]')
  await p.click('[data-why="note"]')
  assert.deepEqual(items(p.html), [91])
  await p.click('[data-why="note"]')
  assert.equal(items(p.html).length, every)
  // Shutting a line leaves no filter behind that nothing shows any more; shutting another one changes nothing.
  await p.click('[data-why="note"]')
  await p.click('[data-key="timeline why bot"]')
  await p.click('[data-key="timeline why bot"]')
  assert.deepEqual(items(p.html), [91])
  await p.click('[data-key="timeline why nobody"]')
  assert.equal(items(p.html).length, every)
  await p.change('[data-action="timeline-long"]', true)
  await p.change('[data-filter="hours"]', '3')
  assert.deepEqual([p.asked, (p.stored.ui as UiState).hours, (p.stored.ui as UiState).longWaits], [[8, 3], 3, true])
  await p.pass(1)
  assert.deepEqual(p.asked, [8, 3, 3])
  await p.click('[data-tab="graph"]')
  await p.pass(1)
  assert.equal(p.asked.length, 3, 'closed, it asks for nothing')
  // It opens on the tab it was left with, and with the period.
  const again = await openPanel(demoList(), DEMO_NOW, { ...(p.stored.ui as UiState), tab: 'timeline' })
  assert.deepEqual(again.asked, [3])
})

test('every state that stands still can be picked by its name, and none of the others', () => {
  const html = show(demoTimeline(), {}, {}, 820, OPEN)
  assert.deepEqual(reasons(html).filter((w) => !standsStill(w as What)), [])
  assert.equal(new Set(reasons(html)).size, reasons(html).length)
})
