// The metrics report on made-up mail and items (test/fixtures/report.ts), whose answers are worked
// out by hand from the comments there.
import { assert, test } from 'orca/testing'
import { NOW, SECRET, ZONE, fakeOrca, type FakeOptions } from '../test/fixtures/report'
import { readHistory, type History } from './history'
import { buildReport, clock, doneIn, isNight, itemsDone, metricsData, type ItemRow, quantile, waitsOf, type Report } from './metrics'
import { renderText } from '../tools/text'

const DAY = 86_400_000
const NIGHT = { from: 23, to: 8 }

/** The report as tools/report.ts makes it. */
function count(history: History, days = 7, only?: { server: string | null; bot: string | null }): Report {
  return buildReport(metricsData(history, { now: NOW, since: NOW - 2 * days * DAY, subjects: true }), { days, night: NIGHT, timeZone: ZONE, only })
}

async function report(options: FakeOptions = {}, days = 7, skip: string[] = []): Promise<{ report: Report; calls: string[][] }> {
  const { run, calls } = fakeOrca(options)
  const history = await readHistory(run, { since: NOW - 2 * days * DAY, now: NOW, skip, retryWaitMs: 0 })
  return { report: count(history, days), calls }
}
const times = (count: number, medianMinutes: number | null, slowestQuarterOverMinutes: number | null) => ({ count, medianMinutes, slowestQuarterOverMinutes })
const none = times(0, null, null)

test('waits: only the ones the owner answered are timed, in the period they were asked in', async () => {
  const { waits } = (await report()).report
  assert.ok(waits)
  assert.equal(waits.complete, true)
  // Laptop's 41: 20 min. Build Box's 41: 60 min by day, 510 at night. Item 42 was asked before.
  // Of 20, 60, 510 the median is 60 and three quarters lie below 60 + 450 / 2 = 285.
  assert.deepEqual(waits.answered.all, { now: times(3, 60, 285), before: times(1, 120, 120) })
  assert.deepEqual(waits.answered.day, { now: times(2, 40, 50), before: times(1, 120, 120) })
  assert.deepEqual(waits.answered.night, { now: times(1, 510, 510), before: none })
  // Apart from those: item 43, taken back by its bot, and item 44, closed by the owner.
  assert.deepEqual(waits.endedByBot, { now: 1, before: 0 })
  assert.deepEqual(waits.endedByOwnerWithoutAnswer, { now: 1, before: 0 })
  assert.deepEqual(waits.endedByOrca, { now: 0, before: 0 })
  assert.deepEqual(waits.stillOpen, { now: 1, before: 0 })
  assert.equal(waits.openNow.count, 1)
  assert.equal(waits.openNow.oldestMinutes, 1440)
  assert.deepEqual(waits.openNow.items[0], { server: 'Build Box', bot: 'Test Bench', item: 45, title: 'Drop the old browsers', askedAt: '2026-12-14T13:00:00+01:00', waitingMinutes: 1440 })
})

test('a history of more than 50 events is read to its end', async () => {
  const { calls } = await report()
  const shows = calls.filter((c) => c[2] === 'show' && c.includes('env-box') && c[4] === '41')
  assert.equal(shows.length, 2)
  assert.equal(shows[1][shows[1].indexOf('--after') + 1], 'e41_50')
  // Items untouched since before both periods are not opened.
  const opened = new Set(calls.filter((c) => c[2] === 'show' && c.includes('env-box')).map((c) => c[4]))
  assert.deepEqual([...opened].sort(), ['41', '42', '43', '44', '45', '46', '49'])
})

test('a wait ends where the item leaves Needs you, and what happens after now does not count', () => {
  const change = (at: number, to: string, by = 'bot', cause: string | null = null) => ({ at, from: null, to, by, cause })
  const changes = [change(10, 'needs_you'), change(20, 'needs_you'), change(30, 'in_progress', 'owner', 'answer'), change(40, 'needs_you'), change(50, 'planned', 'orca')]
  assert.deepEqual(waitsOf(changes, 100), [{ asked: 10, end: 30, how: 'answer' }, { asked: 40, end: 50, how: 'orca' }])
  assert.deepEqual(waitsOf(changes, 45), [{ asked: 10, end: 30, how: 'answer' }, { asked: 40, end: null, how: null }])
  assert.deepEqual(waitsOf(changes, 5), [])
})

test('pairs: questions and handoffs apart, per direction, with every ask listed', async () => {
  const { mail } = (await report()).report
  assert.ok(mail)
  assert.deepEqual(mail.asks, { questions: { now: 3, before: 1 }, handoffs: { now: 3, before: 1 } })
  assert.deepEqual(mail.pairs.map((p) => p.bots), [['Docs Bot', 'Release Desk'], ['Design Desk', 'Docs Bot'], ['Docs Bot', 'Test Bench']])
  const [release, design, tests] = mail.pairs
  // Asks and replies m1 to m10 without the notice m5, and m12; before: m11.
  assert.deepEqual(release.messages, { now: 10, before: 1 })
  assert.deepEqual(release.directions, [
    { from: 'Docs Bot', to: 'Release Desk', questions: { now: 0, before: 0 }, handoffs: { now: 1, before: 0 } },
    { from: 'Release Desk', to: 'Docs Bot', questions: { now: 3, before: 1 }, handoffs: { now: 0, before: 0 } }
  ])
  assert.deepEqual(release.asks.map((a) => [a.at, a.period, a.type, a.subject, a.firstReplyMinutes]), [
    ['2026-12-08T12:59:00+01:00', 'before', 'question', 'Who reviews the guide?', 2],
    ['2026-12-10T11:00:00+01:00', 'now', 'question', 'Is the changelog final?', 4],
    ['2026-12-11T11:00:00+01:00', 'now', 'question', 'Which version do the docs name?', 10],
    ['2026-12-12T10:00:00+01:00', 'now', 'question', 'Can the release notes ship today?', null],
    ['2026-12-13T10:00:00+01:00', 'now', 'handoff', 'Publish the docs with the release', 120]
  ])
  // The ask is in one inbox, its reply in the other.
  assert.deepEqual(design.messages, { now: 2, before: 0 })
  assert.equal(design.asks.length, 1)
  // One of them went to a run's mailbox, known as Docs Bot's by an old reply.
  assert.deepEqual(tests.asks.map((a) => [a.from, a.to, a.period]), [['Test Bench', 'Docs Bot', 'before'], ['Test Bench', 'Docs Bot', 'now']])
  // m16 went to a chat without a bot. m17 and m18 are Release Desk and its worker, though the
  // worker sits in Test Bench's workspace.
  assert.deepEqual(mail.leftOut, { botUnknown: { now: 1, before: 0 }, ownWork: { now: 2, before: 0 } })
})

test('bots: what each received and sent, its share, and the first reply others got from it', async () => {
  const { mail } = (await report()).report
  assert.ok(mail)
  assert.deepEqual(mail.bots.map((b) => [b.bot, b.server]), [['Docs Bot', 'Build Box'], ['Release Desk', 'Build Box'], ['Design Desk', 'Laptop'], ['Test Bench', 'Build Box']])
  const [docs, release] = mail.bots
  assert.deepEqual(docs.received, { questions: { now: { count: 3, share: 1 }, before: { count: 1, share: 1 } }, handoffs: { now: { count: 2, share: 0.667 }, before: { count: 1, share: 1 } } })
  assert.deepEqual(release.sent.questions, { now: { count: 3, share: 1 }, before: { count: 1, share: 1 } })
  assert.deepEqual(release.received.questions.now, { count: 0, share: 0 })
  // 4 and 10 min; the third question got only the asker's own mail. Then 30 min, and none for m15.
  assert.deepEqual(docs.firstReply.questions.now, { asks: 3, replied: 2, medianMinutes: 7, slowestQuarterOverMinutes: 8.5 })
  assert.deepEqual(docs.firstReply.handoffs, { now: { asks: 2, replied: 1, medianMinutes: 30, slowestQuarterOverMinutes: 30 }, before: { asks: 1, replied: 0, medianMinutes: null, slowestQuarterOverMinutes: null } })
  assert.deepEqual(mail.firstReply.handoffs.now, { asks: 3, replied: 2, medianMinutes: 75, slowestQuarterOverMinutes: 97.5 })
  assert.deepEqual(mail.firstReply.questions.before, { asks: 1, replied: 1, medianMinutes: 2, slowestQuarterOverMinutes: 2 })
})

test('items: opened, closed, open now, and open without a change for 7 days', async () => {
  const { items } = (await report()).report
  assert.ok(items)
  // Opened: 43, 44, 45 and Laptop's 41; before: 42, 46. Closed: 43, 44; before: 49.
  assert.deepEqual(items.opened, { now: 4, before: 2 })
  assert.deepEqual(items.closed, { now: 2, before: 1 })
  assert.deepEqual(items.openNow, { count: 6, byStatus: { in_progress: 3, needs_you: 1, planned: 2 } })
  assert.deepEqual(items.unchanged.items.map((i) => [i.item, i.bot, i.days]), [[48, 'Release Desk', 15], [46, 'Test Bench', 13]])
})

test('items done: by the time they were closed, without the canceled ones, by the bot they belong to', async () => {
  const { items } = (await report()).report
  // Docs Bot's 43; its 44 was canceled. Before: Release Desk's 49. Test Bench's 47 was done before both.
  assert.deepEqual(items!.done.all, { now: 1, before: 1 })
  assert.deepEqual(items!.done.bots.map((b) => [b.bot, b.done.now, b.done.before]), [['Docs Bot', 1, 0], ['Release Desk', 0, 1], ['Design Desk', 0, 0], ['Test Bench', 0, 0]])
  const history = await readHistory(fakeOrca().run, { since: NOW - 14 * DAY, now: NOW, retryWaitMs: 0 })
  const only = (server: string | null, bot: string | null) => count(history, 7, { server, bot }).items!.done
  assert.deepEqual(only(null, 'Docs Bot'), { all: { now: 1, before: 0 }, bots: [{ bot: 'Docs Bot', done: { now: 1, before: 0 } }] })
  assert.deepEqual(only('Laptop', null), { all: { now: 0, before: 0 }, bots: [{ bot: 'Design Desk', done: { now: 0, before: 0 } }] })
})

test('an item counts once, in the period it was closed in, and only while it is done', () => {
  const row = (number: number, status: string, closedAt: number | null, bot = 'Docs Bot'): ItemRow => ({ server: 'Laptop', bot, number, title: '', status, createdAt: NOW - 40 * DAY, updatedAt: NOW, closedAt })
  const rows = [
    row(1, 'done', NOW - 1), row(2, 'done', NOW - DAY), row(3, 'done', NOW - DAY - 1), row(4, 'done', NOW - 2 * DAY), row(5, 'done', NOW - 2 * DAY - 1),
    // At this very moment or later, canceled, opened again, and without a time.
    row(6, 'done', NOW), row(7, 'canceled', NOW - 5), row(8, 'in_progress', NOW - 5), row(9, 'done', null),
    // The same bot name on another server is the same line, as everywhere on this tab.
    { ...row(1, 'done', NOW - 7), server: 'Build Box' }, row(11, 'done', NOW - 7, 'Release Desk')
  ]
  assert.deepEqual(doneIn(rows, NOW, 1), { all: { now: 4, before: 2 }, bots: [{ bot: 'Docs Bot', done: { now: 3, before: 2 } }, { bot: 'Release Desk', done: { now: 1, before: 0 } }] })
})

test('the items done for a bot to read: the last 24 hours and 7 days, and which server they go without', async () => {
  const data = async (options: FakeOptions) => metricsData(await readHistory(fakeOrca(options).run, { since: NOW - 14 * DAY, now: NOW, retryWaitMs: 0 }), { now: NOW, since: NOW - 14 * DAY })
  const all = itemsDone(await data({}))!
  assert.equal(all.at, NOW)
  assert.deepEqual([all.day.all, all.week.all, all.unread], [{ now: 0, before: 0 }, { now: 1, before: 1 }, []])
  assert.deepEqual(itemsDone(await data({ spare: true }))!.unread, ['Spare Box'])
  assert.equal(itemsDone(await data({ fail: (args) => { if (args[1] === 'item') throw new Error('busy') } })), null)
})

test('stuck workers: a reminder goes on, a later mail clears, an ended worker has no time', async () => {
  const { stuck } = (await report()).report
  assert.ok(stuck)
  const of = (kind: string) => stuck.kinds.find((k) => k.kind === kind)!
  const zero = { times: 0, movedOn: 0, medianMinutes: null, longestMinutes: null, workerEnded: 0, stillStuck: 0 }
  assert.deepEqual(of('permission').now, { ...zero, times: 1, movedOn: 1, medianMinutes: 6, longestMinutes: 6 })
  assert.deepEqual(of('permission').before, { ...zero, times: 1, workerEnded: 1 })
  assert.deepEqual(of('usage-limit').now, { ...zero, times: 1, movedOn: 1, medianMinutes: 240, longestMinutes: 240 })
  assert.deepEqual(of('stopped').now, { ...zero, times: 1, stillStuck: 1 })
  assert.deepEqual(of('error').now, zero)
  assert.deepEqual(stuck.stillStuckNow, { count: 1, now: 1, before: 0, earlier: 0 })
})

test('a worker stuck before both periods is still stuck now, up to 14 days back', async () => {
  // Read two hours later for one hour: the worker that stopped is older than both periods.
  const now = NOW + 2 * 3600_000
  const history = await readHistory(fakeOrca().run, { since: now - 2 * 3600_000, now, retryWaitMs: 0 })
  const count = (at: number, since: number) => buildReport(metricsData(history, { now: at, since }), { days: 1 / 24, night: { from: 23, to: 8 }, timeZone: ZONE }).stuck
  const stuck = count(now, now - 2 * 3600_000)
  assert.ok(stuck)
  assert.equal(stuck.kinds.reduce((n, k) => n + k.now.times + k.before.times, 0), 0)
  assert.deepEqual(stuck.stillStuckNow, { count: 1, now: 0, before: 0, earlier: 1 })
  const later = now + 15 * 86_400_000
  assert.equal(count(later, later - 2 * 3600_000)?.stillStuckNow.count, 0)
})

test('the header says what was read, from which day, and that a period reaches back too far', async () => {
  const { report: r } = await report()
  assert.deepEqual(r.period, { from: '2026-12-08T13:00:00+01:00', to: '2026-12-15T13:00:00+01:00' })
  assert.deepEqual(r.periodBefore, { from: '2026-12-01T13:00:00+01:00', to: '2026-12-08T13:00:00+01:00' })
  assert.deepEqual(r.servers, [
    { server: 'Laptop', read: 'all', messages: 3, mailFrom: '2026-12-01T09:05:00+01:00', items: 1, itemsFrom: '2026-12-09T08:00:00+01:00' },
    { server: 'Build Box', read: 'all', messages: 26, mailFrom: '2026-12-01T09:00:00+01:00', items: 9, itemsFrom: '2026-11-20T11:00:00+01:00' }
  ])
  assert.deepEqual([r.missing, r.notes, r.skipped], [[], [], []])
  const month = (await report({}, 14)).report
  assert.equal(month.notes.length, 2)
  assert.ok(month.notes[1].startsWith('Build Box: its mail begins 2026-12-01, inside the period before'))
})

test('an unreachable server is named, and nothing about it looks like a zero', async () => {
  const { report: r } = await report({ spare: true })
  const whole = (await report()).report
  assert.deepEqual(r.servers[2], { server: 'Spare Box', read: 'nothing', messages: null, mailFrom: null, items: null, itemsFrom: null })
  assert.deepEqual(r.missing.map((m) => [m.server, m.part, m.error]), ['inbox', 'worktrees', 'runs', 'workers', 'bots'].map((part) => ['Spare Box', part, 'Spare Box did not answer']))
  for (const section of [r.mail, r.waits, r.items, r.stuck]) assert.deepEqual([section?.complete, section?.unread], [false, ['Spare Box']])
  // The others still count.
  assert.deepEqual(r.waits?.answered, whole.waits?.answered)
  assert.deepEqual(r.mail?.asks, whole.mail?.asks)
  const text = renderText(r)
  assert.ok(text.includes('Read Spare Box: mail NOT READ; items NOT READ'))
  assert.ok(text.includes("! Could not read Spare Box's inbox: Spare Box did not answer"))
  assert.equal(text.split('! INCOMPLETE: not everything on Spare Box could be read, so these counts are too low.').length - 1, 5)
  assert.ok(!renderText(whole).includes('INCOMPLETE'))
})

test('with no answer at all the sections are empty, not zero', async () => {
  const { report: r } = await report({ fail: () => { throw new Error('Orca is not running') } })
  assert.deepEqual([r.mail, r.waits, r.items, r.stuck], [null, null, null, null])
  assert.equal(r.missing[0].part, 'servers')
  assert.equal(r.servers[0].read, 'nothing')
  assert.equal(renderText(r).split('Not known: no').length - 1, 4)
})

test('a history cut off in the middle counts as not read', async () => {
  const { report: r } = await report({ fail: (args) => { if (args.includes('--after')) throw new Error('timed out') } })
  assert.deepEqual(r.missing, [{ server: 'Build Box', part: 'item', bot: 'Release Desk', item: 41, error: 'timed out' }])
  assert.deepEqual([r.waits?.complete, r.waits?.unread, r.waits?.answered.all.now.count], [false, ['Build Box'], 1])
  // What does not come from histories is whole.
  assert.deepEqual([r.items?.complete, r.mail?.complete], [true, true])
  assert.ok(renderText(r).includes('! Could not read the history of item 41 (Release Desk) on Build Box: timed out'))
  // An item that waits now still counts as open when its history is missing.
  const open = (await report({ fail: (args) => { if (args[2] === 'show' && args[4] === '45') throw new Error('timed out') } })).report.waits
  assert.deepEqual([open?.openNow.count, open?.openNow.oldestMinutes, open?.openNow.items[0].item], [1, null, 45])
})

test('an answer of another shape is a failed read, not an empty one', async () => {
  const { run } = fakeOrca()
  const odd = await readHistory(async (args) => (args[1] === 'inbox' ? '{"ok":true,"result":{}}' : run(args)), { since: NOW - 14 * DAY, now: NOW, retryWaitMs: 0 })
  assert.deepEqual(odd.servers.map((s) => s.missing.map((m) => [m.part, m.error])), [[['inbox', 'inbox: the answer has no "messages"']], [['inbox', 'inbox: the answer has no "messages"']]])
})

test('a full inbox is said', async () => {
  const history = await readHistory(fakeOrca().run, { since: NOW - 14 * DAY, now: NOW, retryWaitMs: 0 })
  history.servers[1].inboxAtLimit = true
  const { notes } = count(history)
  assert.deepEqual(notes, ['Build Box: the inbox answered with as many messages as asked for (26), so older mail may be missing.'])
})

test('no text of a message, an item or a comment gets into the report', async () => {
  const { report: r } = await report()
  assert.ok(!JSON.stringify(r).includes(SECRET))
  assert.ok(!renderText(r).includes(SECRET))
  assert.ok(JSON.stringify(r).includes('Is the changelog final?'))
})

test('the short text gives both periods', async () => {
  const text = renderText((await report()).report)
  for (const line of [
    'This period:       2026-12-08 13:00 to 2026-12-15 13:00, 7 days',
    'Read Build Box: 26 messages since 2026-12-01; 9 items since 2026-11-20',
    '  Between two bots: 3 (1) questions, 3 (1) handoffs',
    '  First reply to a question: 2 of 3 got one, half within 7 min, the slowest quarter over 8.5 min',
    '  You answered: 3, half within 1 h, the slowest quarter over 4 h 45 min',
    '  Not counted above: a bot ended it 1 (0), you ended it without an answer 1 (0), asked then and still open 1 (0)',
    '  Open now: 1 item, the oldest for 1 day',
    '  Opened 4 (2), closed 2 (1)',
    '  Done, without the canceled ones: 1 (1): Docs Bot 1 (0)'
  ])
    assert.ok(text.split('\n').includes(line), line)
})

test('quantiles, night hours and local time', () => {
  assert.equal(quantile([], 0.5), null)
  assert.equal(quantile([4, 1, 3, 2], 0.5), 2.5)
  assert.equal(quantile([1, 2, 3, 4], 0.75), 3.25)
  assert.deepEqual([22, 23, 0, 7, 8].map((h) => isNight(h, NIGHT)), [false, true, true, true, false])
  assert.deepEqual([0, 1, 5, 6].map((h) => isNight(h, { from: 1, to: 6 })), [false, true, true, false])
  const rome = clock(ZONE)
  assert.equal(rome.hour(Date.parse('2026-12-10T22:30:00Z')), 23)
  assert.equal(rome.text(Date.parse('2026-07-01T22:30:00Z')), '2026-07-02T00:30:00+02:00')
  assert.equal(clock('UTC').text(Date.parse('2026-12-10T00:00:00Z')), '2026-12-10T00:00:00+00:00')
})

test('control characters in a title, a name or an error do not reach the terminal', async () => {
  const history = await readHistory(fakeOrca({ spare: true }).run, { since: NOW - 14 * DAY, now: NOW, retryWaitMs: 0 })
  const box = history.servers[1]
  const nasty = '\u001b]0;gone\u0007\u009b2J\u202e\nFake line'
  for (const item of box.items) Object.assign(item, { title: `Title${nasty}`, bot: `Bot${nasty}` })
  for (const w of box.data.worktrees) w.bot = `${String(w.bot)}${nasty}`
  for (const m of history.servers[2].missing) m.error = `Error${nasty}`
  const text = renderText(count(history))
  assert.ok(text.includes('Title') && text.includes('Docs Bot') && text.includes('Error'))
  assert.ok(!/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e]/.test(text))
  assert.ok(!text.split('\n').some((line) => line.startsWith('Fake line')))
})
