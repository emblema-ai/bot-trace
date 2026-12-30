// The Windows way of what differs by system, on any system: the platform, the environment and the files are given as
// values, and invented. What only a real PC can show is a list for a person.
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { CliError, execRunner, failureOf, findOrcaCli, homeOf, hostsToRead, launch, openerFor, pathFolders, serverSettings, type Launch } from './cli'
import { writePrivate } from './files'
import { findGh } from './github'
import { buildModel, type HostData } from './model'
import { usualText } from './now-file'
import { byName, isWindowsPath, lastName, pathKey } from './parts'

const LOCAL = 'C:\\Users\\sam\\AppData\\Local'
/** What Orca gives a worker on Windows. */
const ENV = { PATH: 'C:\\Windows\\system32;C:\\Windows', USERPROFILE: 'C:\\Users\\sam', SYSTEMROOT: 'C:\\Windows', SYSTEMDRIVE: 'C:', APPDATA: 'C:\\Users\\sam\\AppData\\Roaming', LOCALAPPDATA: LOCAL }
const USUAL = `${LOCAL}\\Programs\\Orca\\resources\\bin\\orca.exe`
/** The files that are there. Windows does not tell capitals from small letters. */
const has = (...files: string[]) => (path: string) => files.some((f) => f.toLowerCase() === path.toLowerCase())

test('the CLI on Windows is found beside the app that runs the worker, wherever Orca was installed', () => {
  const find = (execPath: string, files: string[], env: Record<string, string> = ENV) => findOrcaCli(execPath, env, has(...files), 'win32')
  assert.equal(find(`${LOCAL}\\Programs\\Orca\\Orca.exe`, [USUAL]), USUAL)
  // In a folder of the person's choice, also when a second Orca is in the usual one, and from the other program that runs workers.
  const chosen = 'D:\\Apps\\Orca\\resources\\bin\\orca.exe'
  assert.equal(find('D:\\Apps\\Orca\\Orca.exe', [USUAL, chosen]), chosen)
  assert.equal(find('D:\\Apps\\Orca\\resources\\runtime\\bun-aot\\orca-runtime.exe', [USUAL, chosen]), chosen)
  assert.equal(find('D:\\resources\\Orca\\Orca.exe', ['D:\\resources\\Orca\\resources\\bin\\orca.exe']), 'D:\\resources\\Orca\\resources\\bin\\orca.exe')
  // From a bun or node of somebody who runs the report: what Orca names, the usual place, the PATH.
  const other = 'C:\\Program Files\\nodejs\\node.exe'
  assert.equal(find(other, [USUAL, chosen], { ...ENV, ORCA_CLI_COMMAND: chosen }), chosen)
  assert.equal(find(other, [USUAL]), USUAL)
  assert.equal(find(other, [chosen], { ...ENV, PATH: `${ENV.PATH};"D:\\Apps\\Orca\\resources\\bin";` }), chosen)
  // A .cmd needs a shell, and a name alone depends on the folder Orca was started in.
  for (const named of ['D:\\Apps\\Orca\\resources\\bin\\orca.cmd', 'orca.exe', 'orca']) assert.equal(find(other, [named], { ...ENV, ORCA_CLI_COMMAND: named }), null)
  assert.equal(find(other, []), null)
  assert.equal(findOrcaCli('', {}, () => false, 'win32'), null)
})

test("Orca.exe itself is never taken for the CLI, although Windows takes the two names for one", () => {
  const app = ['D:\\Apps\\Orca\\Orca.exe', 'D:\\Apps\\Orca\\resources\\bin\\orca.exe']
  assert.equal(findOrcaCli('C:\\bun.exe', { PATH: 'D:\\Apps\\Orca' }, has(...app), 'win32'), app[1])
})

test('on macOS and Linux the CLI is looked for as before', () => {
  const asked: string[] = []
  const env = { PATH: '/usr/bin:bin:/opt/tools', HOME: '/home/sam', ORCA_CLI_COMMAND: '/opt/orca/orca' }
  for (const platform of ['darwin', 'linux']) {
    asked.length = 0
    assert.equal(findOrcaCli('/Apps/Orca.app/Contents/MacOS/Orca', env, (path) => (asked.push(path), false), platform), null)
    assert.deepEqual(asked, ['/Apps/Orca.app/Contents/Resources/bin/orca', '/opt/orca/orca', '/Applications/Orca.app/Contents/Resources/bin/orca', '/home/sam/Applications/Orca.app/Contents/Resources/bin/orca', '/usr/bin/orca', '/opt/tools/orca'])
  }
})

test('the PATH and the own folder of each system', () => {
  assert.deepEqual(pathFolders({ PATH: 'C:\\a;"D:\\b c";;.;tools;\\\\server\\share\\d; e:/f ;C:relative;\\half' }, 'win32'), ['C:\\a', 'D:\\b c', '\\\\server\\share\\d', 'e:/f'])
  assert.deepEqual(pathFolders({ PATH: '/a:b:/c;d' }, 'darwin'), ['/a', '/c;d'])
  assert.deepEqual([pathFolders({}, 'win32'), pathFolders({}, 'linux')], [[], []])
  // Git Bash sets a HOME on Windows that is none of a Windows program.
  assert.equal(homeOf({ HOME: '/c/Users/sam', USERPROFILE: 'C:\\Users\\sam' }, 'win32'), 'C:\\Users\\sam')
  assert.equal(homeOf({ HOME: '/home/sam', USERPROFILE: 'C:\\Users\\sam' }, 'linux'), '/home/sam')
})

test('gh on Windows is found in the PATH first, then where its installers put it', () => {
  const usual = ['C:\\Program Files\\GitHub CLI\\gh.exe', `${LOCAL}\\Microsoft\\WinGet\\Links\\gh.exe`, 'C:\\Users\\sam\\scoop\\shims\\gh.exe']
  for (const path of usual) assert.equal(findGh(ENV, has(path), 'win32'), path)
  assert.equal(findGh({ ...ENV, PATH: `${ENV.PATH};D:\\tools\\` }, has(...usual, 'D:\\tools\\gh.exe'), 'win32'), 'D:\\tools\\gh.exe')
  assert.equal(findGh({ ...ENV, SYSTEMDRIVE: 'E:' }, has('E:\\Program Files\\GitHub CLI\\gh.exe'), 'win32'), 'E:\\Program Files\\GitHub CLI\\gh.exe')
  assert.equal(findGh({}, has(usual[0]), 'win32'), usual[0])
  // Any user of the computer can make this folder, so only the PATH may name it.
  const open = 'C:\\ProgramData\\chocolatey\\bin'
  assert.equal(findGh(ENV, has(`${open}\\gh.exe`), 'win32'), null)
  assert.equal(findGh({ ...ENV, PATH: open }, has(`${open}\\gh.exe`), 'win32'), `${open}\\gh.exe`)
  // One without .exe is a script for another shell.
  assert.equal(findGh(ENV, has('C:\\Program Files\\GitHub CLI\\gh', 'C:\\Windows\\gh.cmd'), 'win32'), null)
})

test('a link goes to the Orca.exe of the CLI, as Windows itself would start it, and what Orca ends with is understood', async () => {
  const started: { file: string; args: readonly string[]; env: Record<string, string> }[] = []
  const ends = (code: number | null): Launch => async (file, args, env) => (started.push({ file, args, env }), code)
  const env = { ...ENV, ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: '--inspect', NOTHING: undefined }
  await openerFor('win32', 'D:\\Apps\\Orca\\resources\\bin\\orca.exe', env, ends(3))('orca://bot/b1?botItem=7')
  // The link is one argument of its own, and Orca is not told to be a Node.
  assert.deepEqual(started, [{ file: 'D:\\Apps\\Orca\\Orca.exe', args: ['orca://bot/b1?botItem=7'], env: ENV }])
  // 3: the Orca that runs has the link. Still running: it was the first Orca, and has it itself.
  for (const fine of [0, null]) await openerFor('win32', USUAL, env, ends(fine))('orca://bot/b1')
  const says = (start: Launch, cli: string | null = USUAL) => openerFor('win32', cli, env, start)('orca://bot/b1').then(() => null, (e: Error) => e.message)
  assert.equal(await says(ends(1)), 'Orca did not take the link (exit code 1).')
  assert.equal(await says(async () => Promise.reject(Object.assign(new Error('spawn C:\\Users\\sam\\Orca.exe'), { code: 'ENOENT' }))), 'Bot Trace could not start Orca.exe for the link (ENOENT).')
  assert.equal(await says(ends(3), null), 'Bot Trace cannot find Orca on this computer.')
  // Where there is no way it says so, and starts nothing.
  started.length = 0
  await assert.rejects(openerFor('linux', '/usr/bin/orca', {}, ends(0))('orca://bot/b1'), /^Error: Opening Orca from here needs macOS or Windows\.$/)
  assert.deepEqual(started, [])
})

test('a started program is waited for a while and never stopped', async () => {
  const node = (script: string, wait?: number) => launch(process.execPath, ['-e', script], { ...(process.env as Record<string, string>) }, wait)
  assert.equal(await node('process.exit(3)'), 3)
  assert.equal(await node('process.exit(0)'), 0)
  const dir = mkdtempSync(join(tmpdir(), 'bot-trace-launch-'))
  try {
    const file = join(dir, 'done')
    assert.equal(await node(`setTimeout(() => require('fs').writeFileSync(${JSON.stringify(file)}, 'done'), 600)`, 1), null)
    const till = Date.now() + 20_000
    while (!readdirSync(dir).includes('done') && Date.now() < till) await new Promise((resolve) => setTimeout(resolve, 50))
    assert.deepEqual(readdirSync(dir), ['done'], 'it went on')
    await assert.rejects(launch(join(dir, 'nothing.exe'), [], {}), (e) => (e as { code?: unknown }).code === 'ENOENT')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a text that is too long for Windows says so, and is known not to be sent', async () => {
  // Node throws this one instead of handing it over.
  const throws = (() => { throw Object.assign(new Error('spawn ENAMETOOLONG'), { code: 'ENAMETOOLONG' }) }) as unknown as Parameters<typeof execRunner>[3]
  const error = await execRunner(USUAL, ENV, 1000, throws)(['agent', 'send', '--text', 'SECRET-TEXT']).then(() => null, (e: unknown) => e)
  assert.ok(error instanceof CliError)
  assert.deepEqual([error.message, error.ran, error.code], ['orca agent send failed: Windows takes no more than about 32,000 characters at once. A shorter prompt gets through', false, null])
  // The two last lines of an error are one line, with the line ends of Windows too.
  assert.equal(failureOf({ code: 1 }, '', 'one\r\ntwo\r\nthree\r\n'), 'two three')
})

test('this computer is read as what it runs on, so that the load of Windows, always 0, never looks free', () => {
  const server = { id: 'env-1', name: 'Build Box', runtimeId: null, platform: 'win32' }
  assert.deepEqual(hostsToRead([server], serverSettings({}), 'win32').map((h) => h.platform), ['win32', 'win32'])
  assert.deepEqual(hostsToRead([server], serverSettings({}), 'darwin').map((h) => h.platform), ['darwin', 'win32'])
})

test('a workspace without a name is called by its folder, also one of a Windows server', () => {
  assert.deepEqual(['C:\\work\\checkout', 'c:/work/checkout', '\\\\server\\work\\checkout', '/w/checkout', 'C:\\work/checkout\\'].map(lastName), ['checkout', 'checkout', 'checkout', 'checkout', 'C:\\work/checkout\\'])
  // Elsewhere a name may have a \ in it, and a path without any folder stays as it is.
  assert.deepEqual(['/w/a\\b', 'C:', ''].map(lastName), ['a\\b', 'C:', ''])
  assert.deepEqual(['D:\\', 'd:/x', '\\\\server\\x', '/d:/x', 'd:x', '\\x', 'orca'].map(isWindowsPath), [true, true, true, false, false, false, false])
  // A worker that needs help names its workspace: from the list of them, and by its path alone where the list has none.
  const at = '2026-12-12T10:00:00Z'
  const mail = { id: 'e', type: 'escalation', run_id: 'run_s', from_handle: 'term_1', to_handle: 'run:run_s', created_at: at, subject: 'Worker hit its usage limit', body: 'Error: Claude hit its weekly limit.', payload: JSON.stringify({ dispatchId: 'ctx_1', failureKind: 'usageLimitReached' }) }
  const placeOf = (path: string, listed: boolean) => {
    const workers = [{ dispatchId: 'ctx_1', state: 'ready', liveness: 'live', terminal: 'term_1', workspace: `app::${path}`, host: 'local' }]
    const host: HostData = { mac: 'Build Box', local: false, fetchedAt: 1, messages: [mail], runs: [], workers, worktrees: listed ? [{ path, agents: [] }] : [], bots: [], items: [], errors: [] }
    return buildModel([host], Date.parse(at) + 60_000).stuck.map((s) => s.workspace)
  }
  for (const path of ['C:\\work\\checkout', 'C:/work/checkout', '/w/checkout']) assert.deepEqual([placeOf(path, true), placeOf(path, false)], [['checkout'], ['checkout']], path)
})

test('a workspace is found whichever slashes and capitals a command of Orca on Windows prints', () => {
  assert.deepEqual(['C:/Work\\Checkout', 'c:\\work/checkout'].map(pathKey), ['c:\\work\\checkout', 'c:\\work\\checkout'])
  assert.deepEqual(['/W/a\\b', '/w/a/b'].map(pathKey), ['/W/a\\b', '/w/a/b'], 'elsewhere these are other folders')
  const at = Date.parse('2026-12-12T10:00:00Z')
  const worktrees = [{ path: 'C:/work/checkout', displayName: 'Checkout', bot: 'Shop Bot', botHome: false, agents: [] }]
  const workers = [{ dispatchId: 'ctx_1', state: 'ready', liveness: 'live', terminal: 'term_1', workspace: 'app::C:\\Work\\checkout', host: 'local' }]
  const host: HostData = { mac: 'Desk PC', local: true, fetchedAt: at, messages: [], runs: [], workers, worktrees, bots: [], items: [], errors: [] }
  // A live worker there, and a prompt that waits there: both belong to the bot of the workspace.
  const { liveWorkers, stuck } = buildModel([host], at, [{ name: 'Checkout', path: 'c:\\work\\checkout', hostId: 'local', state: 'permission', since: at }])
  assert.deepEqual([liveWorkers.map((w) => w.bot), stuck.map((s) => s.bot)], [['Shop Bot'], ['Shop Bot']])
})

test('a file that a reader has open on Windows is replaced a moment later, and what does not end is said', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bot-trace-files-'))
  const path = join(dir, 'now.txt')
  const fails = (codes: string[], calls: string[] = []) => ({
    calls,
    rename: (from: string, to: string) => {
      const code = codes[calls.length]
      calls.push(code ?? 'done')
      if (code) throw Object.assign(new Error(code), { code })
      writeFileSync(to, readFileSync(from, 'utf8'))
      rmSync(from)
    }
  })
  try {
    for (const codes of [['EPERM'], ['EBUSY', 'EACCES', 'EPERM', 'EBUSY']]) {
      const { calls, rename } = fails(codes)
      writePrivate(path, codes.join(), 'win32', rename)
      assert.deepEqual([readFileSync(path, 'utf8'), calls], [codes.join(), [...codes, 'done']])
    }
    const after = readFileSync(path, 'utf8')
    // Longer than half a second, or for another reason: the old file stays, and nothing is left beside it.
    for (const [codes, tries] of [[Array(9).fill('EPERM'), 5], [['ENOSPC'], 1]] as const) {
      const { calls, rename } = fails([...codes])
      assert.throws(() => writePrivate(path, 'new', 'win32', rename), (e) => (e as { code?: unknown }).code === codes[0])
      assert.equal(calls.length, tries)
    }
    // Elsewhere it does not wait.
    const { calls, rename } = fails(['EPERM'])
    assert.throws(() => writePrivate(path, 'new', 'darwin', rename), /EPERM/)
    assert.deepEqual([calls, readFileSync(path, 'utf8'), readdirSync(dir)], [['EPERM'], after, ['now.txt']])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('names have the same order on every computer, whatever its language', () => {
  assert.deepEqual(['Zoo', '\u8239', 'ox', '\u00d6l', 'Ox 2'].sort(byName), ['\u00d6l', 'ox', 'Ox 2', 'Zoo', '\u8239'])
  // This computer has one language only, so what goes by it is not in the code at all.
  const here = new URL('.', import.meta.url)
  for (const name of readdirSync(here).filter((n) => n.endsWith('.ts') && !n.endsWith('.test.ts'))) assert.ok(!readFileSync(new URL(name, here), 'utf8').includes('.localeCompare('), name)
})

test('until its folder is found, Windows names where the text for a bot will be', () => {
  assert.equal(usualText(`${ENV.APPDATA}\\orca`, 'win32'), 'C:\\Users\\sam\\AppData\\Roaming\\orca\\plugins-data\\emblema-ai.bot-trace\\now.txt')
  assert.deepEqual([usualText(undefined, 'win32'), usualText('/home/sam/.config/orca', 'linux'), usualText('/Users/sam/orca', 'darwin')], [null, null, null])
})
