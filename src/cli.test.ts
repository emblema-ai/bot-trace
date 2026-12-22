// Merging the newest messages into the mail Bot Trace holds for an Orca, and failed commands.
import { assert, test } from 'orca/testing'
import { INBOX_LIMIT, execRunner, failureOf, mergeMessages } from './cli'

const msg = (id: string, at: string, sequence = 0, subject = id) => ({ id, created_at: at, sequence, subject })

test('merging keeps one copy of each message, the one read last, newest first', () => {
  const held = [msg('a3', '2026-12-14T10:03:00Z', 3), msg('a2', '2026-12-14T10:02:00Z', 2), msg('a1', '2026-12-14T10:01:00Z', 1)]
  const fresh = [
    msg('a5', '2026-12-14T10:05:00Z', 5),
    msg('a4', '2026-12-14T10:04:00Z', 4),
    msg('a3', '2026-12-14T10:03:00Z', 3, 'a3 answered')
  ]
  const merged = mergeMessages(held, fresh)
  assert.deepEqual(merged.map((m) => m.id), ['a5', 'a4', 'a3', 'a2', 'a1'])
  assert.equal(merged.find((m) => m.id === 'a3')?.subject, 'a3 answered')
  // Merging the same read again changes nothing.
  assert.deepEqual(mergeMessages(merged, fresh), merged)
})

test('merging orders by time, then sequence, whatever order the reads came in', () => {
  const merged = mergeMessages(
    [msg('b', '2026-12-14T10:00:00Z', 7), msg('late', '2026-12-14T11:00:00Z', 1)],
    [msg('a', '2026-12-14T10:00:00Z', 9), msg('early', '2026-12-14T09:00:00Z', 50)]
  )
  assert.deepEqual(merged.map((m) => m.id), ['late', 'a', 'b', 'early'])
  for (let i = 1; i < merged.length; i++) assert.ok(Date.parse(String(merged[i - 1].created_at)) >= Date.parse(String(merged[i].created_at)))
})

test('merging keeps the newest 3000 and drops rows without an id', () => {
  const held = Array.from({ length: INBOX_LIMIT }, (_, i) => msg(`old${i}`, new Date(Date.parse('2026-12-10T00:00:00Z') + i * 1000).toISOString(), i))
  const fresh = [msg('new1', '2026-12-14T00:00:00Z', 1), msg('new2', '2026-12-14T00:00:01Z', 2), { subject: 'no id' }, { id: '', subject: 'empty id' }]
  const merged = mergeMessages(held, fresh)
  assert.equal(merged.length, INBOX_LIMIT)
  assert.deepEqual(merged.slice(0, 2).map((m) => m.id), ['new2', 'new1'])
  assert.ok(!merged.some((m) => m.id === 'old0' || m.id === 'old1'), 'the two oldest made room')
  assert.equal(new Set(merged.map((m) => m.id)).size, INBOX_LIMIT)
})

test('a failed command never repeats what it printed, which may be mail', async () => {
  // A real process that prints half an inbox and then fails.
  const run = execRunner('/bin/sh', { BODY: 'SECRET-TEXT' })
  const half = 'printf \'{"ok":true,"result":{"messages":[{"body":"%s"\' "$BODY"; '
  await assert.rejects(run(['-c', `${half} exit 3`]), / failed: exit code 3$/)
  await assert.rejects(run(['-c', `${half} echo "connection lost" >&2; exit 1`]), / failed: connection lost$/)
  const cut = '{"ok":true,"result":{"messages":[{"body":"SECRET-TEXT"'
  assert.equal(failureOf({ killed: true, code: null }, cut, ''), 'no answer in time')
  assert.equal(failureOf({ code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' }, cut, ''), 'it printed too much')
  assert.equal(failureOf({ code: 'ENOENT' }, '', ''), 'it did not run (ENOENT)')
  // With --json the CLI prints its own error, and that is the best reason there is.
  assert.equal(failureOf({ code: 1 }, '{"ok":false,"error":{"code":"unknown_bot","message":"No bot is called\\nHelper."}}', ''), 'No bot is called Helper.')
})
