// The metrics report as a short text for a person. Every number is "this period (the one before)".
import { STILL_STUCK_DAYS, type FirstReply, type Periods, type Report, type Times } from '../src/metrics'
import { plain } from '../src/parts'

/** How many pairs, bots and items the text names; the JSON has them all. */
const TOP = 8

/** Minutes as a person says them: "45 s", "19.5 min", "4 h 1 min", "2 days 3 h". */
export function span(minutes: number | null): string {
  if (minutes === null) return '-'
  if (minutes < 1) return `${Math.round(minutes * 60)} s`
  if (minutes < 60) return `${Number(minutes.toFixed(1))} min`
  const whole = Math.round(minutes)
  const [days, hours, rest] = [Math.floor(whole / 1440), Math.floor((whole % 1440) / 60), whole % 60]
  if (days > 0) return `${days} ${days === 1 ? 'day' : 'days'}${hours ? ` ${hours} h` : ''}`
  return `${hours} h${rest ? ` ${rest} min` : ''}`
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const pair = (p: Periods<number>) => `${p.now} (${p.before})`
const percent = (share: number | null) => (share === null ? '-' : `${Math.round(share * 100)}%`)
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)
const day = (iso: string) => iso.slice(0, 10)
const minute = (iso: string) => iso.slice(0, 16).replace('T', ' ')
const hour = (h: number) => `${String(h).padStart(2, '0')}:00`

/** Rows with their columns lined up; numbers to the right. */
function table(head: string[], rows: string[][]): string[] {
  const all = [head, ...rows].map((row) => row.map(plain))
  const width = head.map((_, c) => Math.max(...all.map((row) => row[c].length)))
  return all.map((row) => `  ${row.map((cell, c) => (c === 0 ? cell.padEnd(width[c]) : cell.padStart(width[c]))).join('   ')}`.trimEnd())
}

const took = (t: { medianMinutes: number | null; slowestQuarterOverMinutes: number | null }) =>
  t.medianMinutes === null ? '' : `, half within ${span(t.medianMinutes)}, the slowest quarter over ${span(t.slowestQuarterOverMinutes)}`
const waited = (t: Times) => `${t.count}${took(t)}`
const replied = (r: FirstReply) => `${r.replied} of ${r.asks} got one${took(r)}`

export function renderText(r: Report): string {
  const out: string[] = []
  const line = (text = '') => out.push(plain(text))
  const title = (text: string) => out.push('', text.toUpperCase())
  const warn = (s: { complete: boolean; unread: string[] }) => {
    if (!s.complete) line(`  ! INCOMPLETE: not everything on ${s.unread.join(', ')} could be read, so these counts are too low.`)
  }

  line(`Bot Trace metrics, made ${minute(r.madeAt)} (${r.timeZone})`)
  line(`This period:       ${minute(r.period.from)} to ${minute(r.period.to)}, ${plural(r.days, 'day')}`)
  line(`The period before: ${minute(r.periodBefore.from)} to ${minute(r.periodBefore.to)}, in brackets below`)
  line(`Night is ${hour(r.night.from)} to ${hour(r.night.to)}. An ask, a wait or a stuck worker counts in the period it began in.`)
  line()
  for (const s of r.servers) {
    const mail = s.messages === null ? 'mail NOT READ' : `${plural(s.messages, 'message')}${s.mailFrom ? ` since ${day(s.mailFrom)}` : ''}`
    const items = s.items === null ? 'items NOT READ' : `${plural(s.items, 'item')}${s.itemsFrom ? ` since ${day(s.itemsFrom)}` : ''}`
    line(`Read ${s.server}: ${mail}; ${items}${s.read === 'part' ? ' (something is missing, see below)' : ''}`)
  }
  if (r.skipped.length > 0) line(`Left out as asked: ${r.skipped.join(', ')}`)
  for (const m of r.missing.slice(0, TOP)) {
    const what = m.part === 'servers' ? 'the list of paired servers' : m.part === 'item' ? `the history of item ${m.item} (${m.bot})` : m.part === 'items' ? `the items of ${m.bot}` : `${m.server}'s ${m.part}`
    line(`! Could not read ${what}${m.part === 'item' || m.part === 'items' ? ` on ${m.server}` : ''}: ${m.error}`)
  }
  if (r.missing.length > TOP) line(`! And ${plural(r.missing.length - TOP, 'more failed read')}: see "missing" in the JSON.`)
  for (const note of r.notes) line(`! ${note}`)

  title('1. Who asks whom')
  if (!r.mail) line('  Not known: no inbox could be read.')
  else {
    warn(r.mail)
    line(`  Between two bots: ${pair(r.mail.asks.questions)} questions, ${pair(r.mail.asks.handoffs)} handoffs`)
    const busy = r.mail.pairs.filter((p) => p.directions.some((d) => d.questions.now + d.handoffs.now > 0))
    const rows = busy.slice(0, TOP).flatMap((p) =>
      p.directions
        .filter((d) => d.questions.now + d.handoffs.now + d.questions.before + d.handoffs.before > 0)
        .sort((a, b) => b.questions.now + b.handoffs.now - a.questions.now - a.handoffs.now)
        .map((d, i) => [`${d.from} -> ${d.to}`, pair(d.questions), pair(d.handoffs), i === 0 ? pair(p.messages) : ''])
    )
    if (rows.length > 0) out.push(...table(['', 'questions', 'handoffs', 'all mail of the pair'], rows))
    if (busy.length > TOP) line(`  and ${plural(busy.length - TOP, 'more pair')} with asks in this period`)
    line(`  Left out: asks with a bot that is not known ${pair(r.mail.leftOut.botUnknown)}, bots briefing and hearing their own workers ${pair(r.mail.leftOut.ownWork)}`)

    title('2. Load per bot')
    warn(r.mail)
    const loaded = r.mail.bots.filter((b) => b.received.questions.now.count + b.received.handoffs.now.count + b.sent.questions.now.count + b.sent.handoffs.now.count > 0)
    const share = (s: Periods<{ count: number; share: number | null }>) => `${s.now.count}, ${percent(s.now.share)} (${s.before.count}, ${percent(s.before.share)})`
    if (loaded.length > 0)
      out.push(...table(['', 'questions received', 'handoffs received', 'questions sent', 'handoffs sent'], loaded.slice(0, TOP).map((b) => [b.bot, share(b.received.questions), share(b.received.handoffs), share(b.sent.questions), share(b.sent.handoffs)])))
    if (loaded.length > TOP) line(`  and ${plural(loaded.length - TOP, 'more bot')}`)
    line('  First reply to a question: ' + replied(r.mail.firstReply.questions.now))
    line(`    the period before: ${replied(r.mail.firstReply.questions.before)}`)
    line('  First reply to a handoff: ' + replied(r.mail.firstReply.handoffs.now))
    line(`    the period before: ${replied(r.mail.firstReply.handoffs.before)}`)
  }

  title('3. Waits on you')
  if (!r.waits) line('  Not known: no items could be read.')
  else {
    const w = r.waits
    warn(w)
    for (const [name, t] of [['You answered', w.answered.all], ['  asked by day', w.answered.day], ['  asked at night', w.answered.night]] as const) {
      line(`  ${name}: ${waited(t.now)}`)
      line(`  ${name.startsWith(' ') ? '  ' : ''}  the period before: ${waited(t.before)}`)
    }
    line(`  Not counted above: a bot ended it ${pair(w.endedByBot)}, you ended it without an answer ${pair(w.endedByOwnerWithoutAnswer)}${w.endedByOrca.now + w.endedByOrca.before > 0 ? `, Orca ended it ${pair(w.endedByOrca)}` : ''}, asked then and still open ${pair(w.stillOpen)}`)
    line(`  Open now: ${plural(w.openNow.count, 'item')}${w.openNow.oldestMinutes === null ? '' : `, the oldest for ${span(w.openNow.oldestMinutes)}`}`)
    for (const o of w.openNow.items.slice(0, TOP)) line(`    ${span(o.waitingMinutes)}: ${o.bot}, item ${o.item} on ${o.server}, ${clip(o.title, 70)}`)
    if (w.openNow.items.length > TOP) line(`    and ${w.openNow.items.length - TOP} more`)
  }

  title('4. Items')
  if (!r.items) line('  Not known: no items could be read.')
  else {
    const i = r.items
    warn(i)
    line(`  Opened ${pair(i.opened)}, closed ${pair(i.closed)}`)
    const by = i.done.bots.filter((b) => b.done.now > 0)
    line(`  Done, without the canceled ones: ${pair(i.done.all)}${by.length > 0 ? `: ${by.slice(0, TOP).map((b) => `${b.bot} ${pair(b.done)}`).join(', ')}${by.length > TOP ? `, and ${plural(by.length - TOP, 'more bot')}` : ''}` : ''}`)
    line(`  Open now: ${i.openNow.count}${i.openNow.count > 0 ? ` (${Object.entries(i.openNow.byStatus).sort((a, b) => b[1] - a[1]).map(([status, n]) => `${n} ${status.replace(/_/g, ' ')}`).join(', ')})` : ''}`)
    line(`  Open and unchanged for ${i.unchanged.days} days: ${i.unchanged.count}${i.unchanged.count > 0 ? ', longest first' : ''}`)
    for (const u of i.unchanged.items.slice(0, TOP)) line(`    ${plural(u.days, 'day')}: ${u.bot}, item ${u.item} on ${u.server}, ${u.status.replace(/_/g, ' ')}, ${clip(u.title, 70)}`)
    if (i.unchanged.count > TOP) line(`    and ${i.unchanged.count - TOP} more`)
  }

  title('5. Stuck workers')
  if (!r.stuck) line('  Not known: no inbox could be read.')
  else {
    warn(r.stuck)
    const seen = r.stuck.kinds.filter((k) => k.now.times + k.before.times > 0)
    if (seen.length === 0) line('  None in either period')
    else out.push(...table(['', 'times', 'moved on', 'half within', 'longest', 'worker ended', 'still stuck'], seen.map((k) => [k.label, `${k.now.times} (${k.before.times})`, `${k.now.movedOn} (${k.before.movedOn})`, `${span(k.now.medianMinutes)} (${span(k.before.medianMinutes)})`, `${span(k.now.longestMinutes)} (${span(k.before.longestMinutes)})`, `${k.now.workerEnded} (${k.before.workerEnded})`, `${k.now.stillStuck} (${k.before.stillStuck})`])))
    const still = r.stuck.stillStuckNow
    if (still.count > 0) line(`  Still stuck now, whenever it began in the last ${Math.max(STILL_STUCK_DAYS, 2 * r.days)} days: ${still.count}`)
  }

  title('How to read this')
  line('  A first reply may only say "on it". Orca\'s automatic notices do not count as replies.')
  line('  Many handoffs only bring news and ask for nothing: do not add them to the questions.')
  line('  A wait a bot ended may be one you answered in its chat, or one the bot withdrew; Orca does not record which.')
  line('  When a stuck worker moved on is read from its later mail, not recorded by Orca.')
  line('  The latest asks and waits of this period may still get their reply.')
  return `${out.join('\n')}\n`
}
