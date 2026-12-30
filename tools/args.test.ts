// The report's command line, and where and how it writes.
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { assert, test } from 'orca/testing'
import { writePrivate } from '../src/files'
import { parseArgs, repositoryOf } from './args'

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
    assert.equal(basename(repositoryOf(join(root, 'repo', 'report')) ?? ''), 'repo')
    assert.equal(basename(repositoryOf(join(root, 'repo', 'deep', 'er', 'report')) ?? ''), 'repo')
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
    // Windows lets only some users make a link, and has no mode that says who can read a file.
    const windows = process.platform === 'win32'
    if (windows) writeFileSync(join(root, 'link.txt'), 'old')
    else symlinkSync(join(root, 'elsewhere.txt'), join(root, 'link.txt'))
    for (const name of ['new.txt', 'old.txt', 'link.txt']) {
      writePrivate(join(root, name), 'report')
      assert.equal(readFileSync(join(root, name), 'utf8'), 'report')
      if (!windows) assert.equal(statSync(join(root, name)).mode & 0o777, 0o600, name)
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
