// What a worker does and whom it waits for, over made-up Orcas: one test for each thing that Orca's data can say, and for what
// it cannot. What waits for the owner, a limit and an unknown reason are here only, as no real hour had all of them.
import { assert, test } from 'orca/testing'
import { BOX, LAPTOP, MINUTE, down, home, item, link, listOf, mail, min, orca, place, reading, up, worker, type Row } from '../test/workers'
import type { HostData, WorkLists } from './model'
import { GROUPS, WHATS, WHY, safeWords, standsStill, waitsForBot, waitsForYou, workersNow, type WorkerNow } from './waits'

const NOW = min(0)
/** The worker `ctx_a` of the Docs Bot on Build Box. */
function one(more: { chat?: [state: string, since: number, more?: Row]; row?: Row; messages?: Row[]; items?: Row[]; bot?: Row; others?: Row[]; places?: Row[]; hosts?: HostData[]; box?: Partial<HostData>; work?: WorkLists; now?: number } = {}): WorkerNow {
  const [state, since, chat] = more.chat ?? ['done', min(-30)]
  const box = orca(BOX, ['Docs Bot'], {
    workers: [worker('a', more.row), ...(more.others ?? [])],
    worktrees: [more.bot ?? home('Docs Bot'), place('a', state, since, chat), ...(more.places ?? [])],
    messages: more.messages ?? [],
    items: more.items ?? [item(7, [link('a')])],
    ...more.box
  })
  const { hosts, model } = reading([orca(LAPTOP, []), box, ...(more.hosts ?? [])], more.now ?? NOW, more.work)
  const found = workersNow(hosts, model, more.work ?? new Map(), more.now ?? NOW).find((w) => w.dispatch === 'ctx_a')
  assert.ok(found)
  return found
}
/** At rest for 30 minutes, with this mail. */
const why = (...messages: Row[]) => one({ messages }).what
const command = (description: unknown, more: Row = {}): Row => ({ children: [{ id: 'c1', kind: 'command', state: 'working', description, ...more }], mainAgent: { state: 'done' } })

test('at work, a command that runs, and standing still: the three things a worker does', () => {
  const now = (state: string, since: number, more?: Row, row?: Row) => {
    const { what, since: from, tool, words } = one({ chat: [state, since, more], row })
    return [what, from, tool, words]
  }
  assert.deepEqual(now('working', min(-9)), ['work', min(-9), null, null])
  assert.deepEqual(now('done', min(-9))[0], 'unknown')
  // Its own command in the background, by its chat or by the list of workers: Orca calls the chat working then.
  assert.deepEqual(now('working', min(-9), command('Run every test')), ['command', min(-9), null, 'Run every test'])
  assert.deepEqual(now('done', min(-9), {}, { activity: 'command' }), ['command', min(-9), null, null])
  // While its chat writes too, or once the command has ended, it is just at work.
  assert.equal(now('working', min(-9), { ...command('Run every test'), mainAgent: { state: 'working' } })[0], 'work')
  assert.equal(now('working', min(-9), command('Run every test', { state: 'done' }))[0], 'work')
  // A helper of it that works is no command.
  assert.equal(now('working', min(-9), command('Look around', { kind: 'agent' }))[0], 'work')
  // Orca does not say what it does.
  assert.deepEqual(now('something-new', min(-9)), [null, null, null, null])
})

test('a tool counts as a command once nothing has changed for 3 minutes, from when it was started', () => {
  const tool = (changed: number, name: unknown = 'Bash') => {
    const { what, since, tool } = one({ chat: ['working', min(-40), { toolName: name, updatedAt: changed }] })
    return [what, since, tool]
  }
  assert.deepEqual(tool(min(-3)), ['command', min(-3), 'Bash'])
  assert.deepEqual(tool(min(-3) + 1000), ['work', min(-40), null])
  assert.deepEqual(tool(min(-20), 'mcp__sample__read'), ['command', min(-20), 'mcp__sample__read'])
  // Without a tool it thinks for long, and what is no name of a tool is not kept.
  for (const no of [null, '', 'npm test -- --token=abc', 7]) assert.deepEqual(tool(min(-20), no), ['work', min(-40), null])
})

test('whom it waits for, by its last mail: each reason', () => {
  assert.equal(why(), 'unknown', 'no mail at all')
  assert.equal(why(down('a', min(-60), 'handoff')), 'stopped', 'the last word is that of its bot, from before it stopped')
  assert.equal(why(down('a', min(-60), 'handoff'), up('a', min(-31), 'question')), 'asked')
  assert.equal(why(up('a', min(-40), 'question'), up('a', min(-31), 'status', { thread_id: 'msg_x' })), 'asked', 'a status after its question answers nothing')
  assert.equal(why(up('a', min(-40), 'question'), down('a', min(-35), 'status')), 'stopped', 'answered, and it stopped without a word')
  assert.equal(why(up('a', min(-40), 'question'), down('a', min(-35), 'status'), up('a', min(-31), 'handoff')), 'wrote')
  assert.equal(why(up('a', min(-31), 'status', { thread_id: 'msg_x' })), 'wrote', 'an answer in a thread wakes a bot')
  assert.equal(why(up('a', min(-31), 'status')), 'note', 'a status of its own wakes nobody')
  assert.equal(why(up('a', min(-31), 'escalation', { subject: 'Worker stopped without reporting', payload: { stopReason: 'finished' } })), 'stopped')
  assert.equal(why(up('a', min(-31), 'escalation', { subject: 'Worker stopped on an error', payload: { failureKind: 'other' } })), 'error')
  assert.equal(why(up('a', min(-31), 'escalation', { subject: 'I need a decision' })), 'asked', 'a call for help')
  assert.equal(why(up('a', min(-31), 'escalation', { subject: 'Queued mail did not reach the worker' })), 'undelivered')
  // A message that came after it stopped: at first it may be on its way, then the worker has not begun with it.
  assert.equal(why(up('a', min(-31), 'handoff'), down('a', min(-20), 'handoff')), 'undelivered')
  assert.equal(why(up('a', min(-31), 'handoff'), down('a', min(-1), 'handoff')), 'wrote')
  // What Orca itself notes, and what the items say, is mail of nobody.
  assert.equal(why(up('a', min(-31), 'handoff'), mail(min(-20), 'status', 'orca:items', 'dispatch:ctx_a')), 'wrote')
  assert.equal(one({ messages: [up('a', min(-31), 'handoff'), down('a', min(-20), 'handoff')] }).from, min(-20), 'since the message came')
})

test('you: a prompt in its chat, or its item in Needs you', () => {
  assert.equal(one({ chat: ['waiting', min(-9)] }).what, 'prompt')
  assert.equal(one({ chat: ['permission', min(-9)] }).what, 'prompt')
  const asks = (state: string) => up('a', min(-31), 'escalation', { subject: 'Worker is waiting for permission', payload: { approval: { state, worker: { handle: 'structworker_a', dispatchId: 'ctx_a' } } } })
  assert.equal(why(asks('open')), 'prompt')
  const waits = one({ items: [item(7, [link('a')], { status: 'needs_you', lastActivityAt: min(-12) })], messages: [up('a', min(-31), 'handoff')] })
  assert.deepEqual([waits.what, waits.since, waits.from, waits.item?.number], ['item', min(-30), min(-12), 7])
  // At work it waits for nobody, wherever its item is.
  assert.equal(one({ chat: ['working', min(-9)], items: [item(7, [link('a')], { status: 'needs_you' })] }).what, 'work')
  assert.deepEqual(WHATS.filter(waitsForYou), ['prompt', 'item'])
})

test('a limit, with when it lifts, comes before what its mail says otherwise', () => {
  const limit = up('a', min(-31), 'escalation', { subject: 'Worker hit its usage limit', payload: { failureKind: 'usageLimitReached', resetsAt: new Date(min(95)).toISOString() } })
  const w = one({ messages: [down('a', min(-60), 'handoff'), limit], items: [item(7, [link('a')], { status: 'needs_you' })] })
  assert.deepEqual([w.what, w.until], ['limit', min(95)])
  const open = one({ messages: [up('a', min(-31), 'escalation', { subject: 'Worker hit its usage limit' })] })
  assert.deepEqual([open.what, open.until], ['limit', null])
})

test('whether its bot has read its message counts only on the Orca the bot lives on', () => {
  const message = (read: unknown, id = 'msg_same') => ({ ...up('a', min(-31), 'handoff', { read }), id })
  assert.equal(why(message(0)), 'unread')
  assert.equal(why(message(1)), 'wrote')
  assert.equal(why(message(undefined)), 'wrote', 'an Orca that does not say it')
  // The worker runs on Build Box and its bot lives on the laptop: the copy on Build Box is read by nobody.
  const away = (there: unknown, here: unknown) => {
    const laptop = orca(LAPTOP, ['Docs Bot'], { messages: [message(here)] })
    const box = orca(BOX, [], { workers: [worker('a')], worktrees: [place('a', 'done', min(-30))], messages: [message(there)] })
    const work = listOf('Docs Bot', { dispatchId: 'ctx_a' })
    const { hosts, model } = reading([laptop, box], NOW, work)
    return workersNow(hosts, model, work, NOW)[0].what
  }
  assert.deepEqual([away(0, 1), away(0, undefined), away(0, 0), away(1, 0)], ['wrote', 'wrote', 'unread', 'wrote'])
})

test('what is true beside it: its bot, another worker of the item, and the checks of its pull request', () => {
  const beside = (more: Parameters<typeof one>[0]) => {
    const { bots, peer, checks } = one(more)
    return [bots, peer, checks]
  }
  assert.deepEqual(beside({}), ['rest', false, false])
  assert.deepEqual(beside({ bot: home('Docs Bot', 'working') }), ['work', false, false])
  const pair = (state: string) => ({ others: [worker('b')], places: [place('b', state, min(-9))], items: [item(7, [link('a'), link('b')])] })
  assert.deepEqual([beside(pair('working')), beside(pair('done'))], [['rest', true, false], ['rest', false, false]])
  const pr = (state: string, checks: unknown) => beside({ items: [item(7, [link('a', { pr: { number: 12, state, checks } })])] })[2]
  assert.deepEqual([pr('open', 'pending'), pr('draft', 'pending'), pr('open', 'passing'), pr('merged', 'pending'), pr('open', null)], [true, true, false, false, false])
  // Its bot lives on an Orca that does not answer: not known, and not at rest.
  const box = orca(BOX, [], { workers: [worker('a')], worktrees: [place('a', 'done', min(-30))] })
  const work = listOf('Docs Bot', { dispatchId: 'ctx_a' })
  const { hosts, model } = reading([orca(LAPTOP, ['Docs Bot'], { unreached: true }), box], NOW, work)
  assert.deepEqual(workersNow(hosts, model, work, NOW).map((w) => [w.bot, w.bots]), [['Docs Bot', null]])
})

test('a pause that is set in Orca is known from the list of the bots, for the bot that lives there', () => {
  const now = (local: Row, there: Row) => {
    const laptop = orca(LAPTOP, [], { bots: [{ id: 'id-there', name: 'Docs Bot', server: { id: `env-${BOX}`, name: BOX }, ...local }] })
    const box = orca(BOX, ['Docs Bot'], { bots: [{ id: 'id-docs', name: 'Docs Bot', ...there }], workers: [worker('a')], worktrees: [home('Docs Bot'), place('a', 'done', min(-30))], messages: [up('a', min(-31), 'handoff')], items: [item(7, [link('a')])] })
    const { hosts, model } = reading([laptop, box], NOW)
    return [workersNow(hosts, model, new Map(), NOW)[0].paused, model.botHomes.find((b) => b.name === 'Docs Bot')?.paused === true]
  }
  assert.deepEqual(now({}, { paused: true }), [true, true])
  for (const paused of [false, undefined, null, 'no']) assert.deepEqual(now({}, { paused }), [false, false])
  assert.deepEqual(now({ paused: true }, { paused: false }), [false, false], 'the Orca it lives on says it')
})

test('a server whose clock is wrong: its times are moved, and a small difference is left alone', () => {
  const at = (clockBehind: number) => one({ chat: ['done', min(-30)], box: { clockBehind } }).since
  assert.deepEqual([at(0), at(20_000), at(5 * MINUTE), at(-5 * MINUTE)], [min(-30), min(-30), min(-25), min(-35)])
  // Never past now.
  assert.equal(at(60 * MINUTE), NOW)
})

test('its title, its item and its start, also with several items and with a follow-up', () => {
  const work = listOf('Docs Bot', { dispatchId: 'ctx_a', title: 'Write the tutorial', startedAt: min(-80) })
  const w = one({ work, items: [item(7, [link('a')]), item(9, [link('a')], { lastActivityAt: min(-5) }), item(11, [])] })
  assert.deepEqual([w.title, w.item?.number, w.more, w.began, w.bot, w.mac, w.key], ['Write the tutorial', 9, 1, min(-80), 'Docs Bot', BOX, 'chat-a'])
  // The link names the first round and the newest one: the title of the link is good for both.
  const again = one({ items: [item(7, [link('first', { latest: 'ctx_a', title: 'Second round', startedAt: min(-400) })])] })
  assert.deepEqual([again.title, again.item?.number], ['Second round', 7])
  const bare = one({ items: [] })
  assert.deepEqual([bare.title, bare.item, bare.more], [null, null, 0])
})

test('a worker that is done or gone is none of them', () => {
  const { hosts, model } = reading([orca(BOX, ['Docs Bot'], { workers: [worker('a', { state: 'succeeded' }), worker('b', { liveness: 'exited' })], worktrees: [place('a', 'done', min(-9)), place('b', 'done', min(-9))] })], NOW)
  assert.deepEqual(workersNow(hosts, model, new Map(), NOW), [])
})

test('only a plain sentence is kept of what a worker calls its command, and never the command', () => {
  for (const good of ['Run every test', 'Wait for the checks of PR 120', 'Build version 2.5.0, then test it', "Start the installer's second part", 'Watch the preview server (5 minutes)', 'Bauen für zwei Geräte', '運行所有測試', 'Run the tests: 3 of 4'])
    assert.equal(safeWords(good), good)
  const bad = [
    'npm test', 'PASSWORD=hunter2 npm test', 'curl -H "Authorization: Bearer abc" https://example.com', 'Export TOKEN=abc and run', 'Login with hunter2x9', 'Use sk-ant-0123456789abcdef', 'git push', 'cd /w/app && make',
    'Read ~/.netrc', 'Run ./deploy.sh now', 'Set A=b', 'Send to a@example.com', 'Sleep 5; echo done', 'Echo $SECRET', 'Mysql -uroot -phunter', 'Make', 'Two\nlines here', 'Open https://example.com/x?key=1', 'Password is Xk9fQ2', '', '   ', null, 7, {},
    `Run ${'very '.repeat(30)}long`
  ]
  for (const b of bad) assert.equal(safeWords(b), null, String(b))
  const long = safeWords('Run every test of the sample application on all of the three computers and then once more')!
  assert.ok(long.length <= 81 && long.endsWith('…') && !long.includes('  '), long)
  // Whatever stands where the words should be, nothing of it is in what is known of the worker.
  for (const b of bad.filter((b) => typeof b === 'string' && b.trim())) {
    const w = one({ chat: ['working', min(-9), { ...command(b), toolName: b, toolInput: b, lastPrompt: b }] })
    assert.equal(w.what, 'command')
    assert.ok(!JSON.stringify(w).includes(JSON.stringify(b).slice(1, -1)), String(b))
  }
  // Another command of it has a name: that one shows.
  assert.equal(one({ chat: ['working', min(-9), { mainAgent: { state: 'done' }, children: [...(command('make -j8').children as Row[]), ...(command('Build the app').children as Row[])] }] }).words, 'Build the app')
})

test('every reason has its words, says who has the next move and never why it takes long', () => {
  const still = WHATS.filter(standsStill)
  assert.deepEqual(Object.keys(WHY).sort(), [...still].sort())
  for (const w of still) {
    const { group, label, short, says } = WHY[w]
    assert.ok(label && short && says && !/[.]$/.test(says) && short.length <= 9, w)
    assert.equal(waitsForYou(w), group === 'you', w)
    // A note wakes no bot, so its worker perhaps waits for nobody.
    assert.equal(waitsForBot(w) && w !== 'note', group === 'bot', w)
  }
  assert.equal(new Set(still.map((w) => WHY[w].label)).size, still.length)
  assert.deepEqual(new Set(still.map((w) => WHY[w].group)), new Set(Object.keys(GROUPS)), 'five lines on top, and none that is always empty')
  // They are stored by their place, so the first ones stay where they are.
  assert.deepEqual(WHATS.slice(0, 13), ['work', 'command', 'prompt', 'item', 'limit', 'asked', 'wrote', 'unread', 'note', 'stopped', 'error', 'undelivered', 'unknown'])
})
