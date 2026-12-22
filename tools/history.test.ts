// What the metrics report runs, and its command line.
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { NOW, fakeOrca } from '../test/fixtures/report'
import { parseArgs, repositoryOf, writePrivate } from './args'
import { pooled, readHistory } from './history'

const since = NOW - 14 * 86_400_000

test('it runs read commands only, and asks for the whole inbox', async () => {
  const { run, calls } = fakeOrca()
  await readHistory(run, { since, now: NOW, retryWaitMs: 0 })
  const reads = ['environment list', 'orchestration inbox', 'orchestration run-list', 'orchestration worker-list', 'worktree ps', 'bot list', 'bot item list', 'bot item show']
  for (const call of calls) {
    assert.ok(reads.some((read) => call.join(' ').startsWith(read)), call.join(' '))
    assert.ok(call.includes('--json'))
    assert.ok([-1, call.length - 2, call.length - 4].includes(call.indexOf('--environment')), call.join(' '))
  }
  const inbox = calls.filter((c) => c[1] === 'inbox')
  assert.deepEqual(inbox.map((c) => c[c.indexOf('--limit') + 1]), ['100000', '100000'])
  // Each bot's items are read where it lives, though this Orca's list names the server's bots too.
  const lists = new Set(calls.filter((c) => c[2] === 'list').map((c) => `${c.includes('--environment') ? 'Build Box' : 'Laptop'}: ${c[c.indexOf('--bot') + 1]}`))
  assert.deepEqual([...lists].sort(), ['Build Box: Docs Bot', 'Build Box: Release Desk', 'Build Box: Test Bench', 'Laptop: Design Desk'])
  assert.equal(calls.filter((c) => c[1] === 'worker-list' && c.includes('env-box')).length, 2, 'four workers, three a page')
})

test('a server can be left out, by name or id, and a name nobody has is an error', async () => {
  for (const skip of ['build box', 'env-box']) {
    const { run, calls } = fakeOrca()
    const history = await readHistory(run, { since, now: NOW, skip: [skip], retryWaitMs: 0 })
    assert.deepEqual(history.skipped, ['Build Box'])
    assert.deepEqual(history.servers.map((s) => s.data.local), [true])
    assert.ok(!calls.some((c) => c.includes('--environment')))
  }
  await assert.rejects(readHistory(fakeOrca().run, { since, now: NOW, skip: ['Bild Box'], retryWaitMs: 0 }), /No server is called "bild box". There are: This Orca, Build Box/)
})

test('a command that fails once is tried again', async () => {
  const { run } = fakeOrca({ fail: (_, tries) => { if (tries === 1) throw new Error('busy') } })
  const history = await readHistory(run, { since, now: NOW, retryWaitMs: 0 })
  assert.deepEqual([...history.missing, ...history.servers.flatMap((s) => s.missing)], [])
})

test('at most so many commands run at a time', async () => {
  let running = 0
  let most = 0
  const run = pooled(async (args) => {
    most = Math.max(most, ++running)
    await new Promise((go) => setTimeout(go, 1))
    running--
    return args[0]
  }, 3, 0)
  const out = await Promise.all(Array.from({ length: 20 }, (_, i) => run([String(i)])))
  assert.deepEqual(out, Array.from({ length: 20 }, (_, i) => String(i)))
  assert.equal(most, 3)
})

test('the command line', () => {
  const defaults = { days: 7, json: false, night: { from: 23, to: 8 }, skip: [], out: null, help: false }
  assert.deepEqual(parseArgs([]), defaults)
  assert.deepEqual(parseArgs(['--days', '30', '--json', '--night', '22-7', '--skip', 'Spare Box', '--skip', 'This Orca', '--out', '/tmp/r']), {
    ...defaults, days: 30, json: true, night: { from: 22, to: 7 }, skip: ['Spare Box', 'This Orca'], out: '/tmp/r'
  })
  for (const bad of [['--days'], ['--days', '0'], ['--days', '91'], ['--days', '1.5'], ['--days', '--json'], ['--night', '23'], ['--night', '24-8'], ['--night', '8-8'], ['--push'], ['7']])
    assert.throws(() => parseArgs(bad), /takes|needs a value|Unknown option/)
})

test('the report is not written into a repository', () => {
  const root = mkdtempSync(join(tmpdir(), 'bot-trace-report-'))
  try {
    mkdirSync(join(root, 'repo', '.git'), { recursive: true })
    mkdirSync(join(root, 'repo', 'deep', 'er'), { recursive: true })
    assert.ok(repositoryOf(join(root, 'repo', 'report'))?.endsWith('/repo'))
    assert.ok(repositoryOf(join(root, 'repo', 'deep', 'er', 'report'))?.endsWith('/repo'))
    assert.equal(repositoryOf(join(root, 'report')), null)
    assert.throws(() => repositoryOf(join(root, 'nowhere', 'report')), /There is no folder/)
  } finally {
    rmSync(root, { recursive: true })
  }
})

test('a report file is private, and takes the place of an old file or a link', () => {
  const root = mkdtempSync(join(tmpdir(), 'bot-trace-report-'))
  try {
    writeFileSync(join(root, 'old.txt'), 'old', { mode: 0o644 })
    writeFileSync(join(root, 'elsewhere.txt'), 'untouched', { mode: 0o644 })
    symlinkSync(join(root, 'elsewhere.txt'), join(root, 'link.txt'))
    for (const name of ['new.txt', 'old.txt', 'link.txt']) {
      writePrivate(join(root, name), 'report')
      assert.equal(readFileSync(join(root, name), 'utf8'), 'report')
      assert.equal(statSync(join(root, name)).mode & 0o777, 0o600, name)
      assert.equal(lstatSync(join(root, name)).isSymbolicLink(), false)
    }
    assert.equal(readFileSync(join(root, 'elsewhere.txt'), 'utf8'), 'untouched')
    // A write that fails leaves nothing behind.
    mkdirSync(join(root, 'folder', 'full'), { recursive: true })
    assert.throws(() => writePrivate(join(root, 'folder'), 'report'), /EISDIR|ENOTEMPTY|EEXIST|EPERM/)
    assert.deepEqual(readdirSync(root).sort(), ['elsewhere.txt', 'folder', 'link.txt', 'new.txt', 'old.txt'])
  } finally {
    rmSync(root, { recursive: true })
  }
})
