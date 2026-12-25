// The metrics report: `bun tools/report.ts --days 7 --json`. See tools/args.ts for the options.
// Plain Node cannot run it, because Bot Trace's files import each other without an extension.
import { execRunner, findOrcaCli } from '../src/cli'
import { writePrivate } from '../src/files'
import { readHistory } from '../src/history'
import { buildReport, metricsData } from '../src/metrics'
import { plain } from '../src/parts'
import { USAGE, parseArgs, repositoryOf } from './args'
import { renderText } from './text'

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    process.stdout.write(USAGE)
    return
  }
  if (args.out !== null) {
    const repository = repositoryOf(args.out)
    if (repository) throw new Error(`The report holds real names, and ${args.out} is inside the repository ${repository}. Choose a folder outside it.`)
  }
  const bin = findOrcaCli(process.execPath, process.env)
  if (!bin) throw new Error('The orca CLI was not found.')
  const now = Date.now()
  const since = now - 2 * args.days * 86_400_000
  const history = await readHistory(execRunner(bin, process.env), { since, now, skip: args.skip })
  const report = buildReport(metricsData(history, { now, since, subjects: true }), { days: args.days, night: args.night, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
  // JSON escapes the control characters below U+0020 itself; a terminal can act on these too.
  const json = `${JSON.stringify(report, null, 2).replace(/[\u007f-\u009f]/g, (c) => `\\u00${c.charCodeAt(0).toString(16)}`)}\n`
  if (args.out !== null) {
    writePrivate(`${args.out}.json`, json)
    writePrivate(`${args.out}.txt`, renderText(report))
    process.stdout.write(`${args.out}.json\n${args.out}.txt\n`)
  } else process.stdout.write(args.json ? json : renderText(report))
  const failed = report.missing.length
  process.stderr.write(`Read ${report.servers.length} servers in ${Math.round((Date.now() - now) / 1000)} s${failed > 0 ? `; ${failed} reads FAILED, see "missing"` : ''}\n`)
  if (!report.mail && !report.items) process.exitCode = 1
}

main().catch((error: unknown) => {
  process.stderr.write(`${plain(error instanceof Error ? error.message : String(error))}\n`)
  process.exitCode = 1
})
