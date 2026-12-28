// `bun tools/changelog.ts` writes CHANGELOG.md from src/news.ts, where the text is.
// `bun tools/changelog.ts 0.18.0` prints the entry of that version: the text of its release.
import { writeFileSync } from 'node:fs'
import { NEWS, changelog, entryText } from '../src/news'

const version = process.argv[2]
const entry = NEWS.find((e) => e.version === version)
if (entry) process.stdout.write(`${entryText(entry)}\n`)
else if (version === undefined) writeFileSync(decodeURIComponent(new URL('../CHANGELOG.md', import.meta.url).pathname), changelog())
else {
  process.stderr.write(`src/news.ts has no entry for ${version}\n`)
  process.exitCode = 1
}
