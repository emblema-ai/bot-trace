// The tab "Devices": a block for each server with how many more workers it can take, how busy it was in the
// last 15 minutes and how it usually is, the one that can take the most first. What has room, room.ts says; the text for
// a bot has the same, in the same order. Pure functions. No number of this very moment is in it: one
// reading of a load says little.
import { HOST_COLORS } from './graph'
import type { Reading } from './model'
import { deviceDot } from './live-view'
import { attr, esc, foldButton, plural, span } from './parts'
import { LEARN_WORDS, RULE, RULE_WORDS, diskWords, learnedWords, limitWords, memoryForWords, memoryWords, moreWords, readingsOf, roomsOf, seenWords, startedWords, takesWords, timesWords, usualFor, type Room } from './room'
import type { Snapshot } from './snapshot'
import type { OpenContext } from './view'

/** More bots than this are folded away. */
const MAX_BOTS = 8

const percent = (part: number) => `${Math.round(part * 100)}%`

/** "Most room: Spare Box", or that there is none, what the first can take then, and how many devices nobody can tell of. */
function answerLine(rooms: readonly Room[]): string {
  const [first] = rooms
  const unknown = rooms.filter((r) => r.word === 'not known').length
  const [answer, more] = first?.word === 'room' ? [`Most room: ${first.mac}`, [first.why]] : ['No device has room now', first?.more?.slower ? [`${first.mac} can take up to ${first.more.slower} more if slower is all right`] : []]
  const rest = [...more, ...(unknown > 0 ? [`${unknown} of ${plural(rooms.length, 'device')} not known`] : [])].join(' · ')
  return `<p class="most-room"><b>${esc(answer)}</b>${rest ? ` <span class="muted">${esc(rest)}</span>` : ''}</p>`
}

/** A bot, as a button that shows it on the graph, where its details and its chat are. */
const botChip = (bot: string, n: number | null, mac: string) =>
  `<button class="count-chip"${attr('data-show-bot', bot)}${attr('data-on', mac)}${attr('title', `Show ${bot} on the graph`)}>${esc(bot)}${n === null ? '' : ` <b>${n}</b>`}</button>`

/** The bots of some workers with how many each has, the one with the most first. */
function workerChips(rows: readonly { bot: string | null; n: number }[], mac: string): string {
  const sums = new Map<string | null, number>()
  for (const { bot, n } of rows) sums.set(bot, (sums.get(bot) ?? 0) + n)
  const known = [...sums].flatMap(([bot, n]) => (bot === null ? [] : [{ bot, n }])).sort((a, b) => b.n - a.n || a.bot.localeCompare(b.bot))
  const unknown = sums.get(null) ?? 0
  return known.map(({ bot, n }) => botChip(bot, n, mac)).join('') + (unknown > 0 ? `<span class="count-chip off">bot not known <b>${unknown}</b></span>` : '')
}

const chips = (label: string, inner: string) => `<div class="dev-chips"><span class="dev-what">${esc(label)}</span>${inner}</div>`

/** What one worker takes, and since when that is known: a bot reads the same words. */
function workerFact(one: NonNullable<Room['oneWorker']>): string {
  const learned = learnedWords(one)
  return `<dt>One worker</dt><dd><b>${esc(takesWords(one))}</b><span class="muted"${attr('title', LEARN_WORDS)}>${esc(learned + (learned.startsWith('start') ? '' : seenWords(one)))}</span></dd>`
}

function memoryFact(memory: NonNullable<Room['memory']>): string {
  const free = memory.available / memory.total
  return `<dt>Memory</dt><dd><b>${esc(memoryWords(memory))}</b><span class="mem" role="img"${attr('aria-label', `${percent(free)} of the memory is free`)}><i class="mem-free" style="width:${(free * 100).toFixed(1)}%"></i><i class="mark" style="left:${RULE.leastMemory * 100}%"${attr('title', `No room for another worker once only ${percent(RULE.leastMemory)} is left`)}></i></span></dd>`
}

// ---------------------------------------------------------------------------------------------
// The last 5 hours

const W = 300
const H = 46
const LOW = 12
/** The scale reaches at least so far, in times the cores, so that both marks are on it, and no farther
 * than this: a peak above it leaves the picture, and "high" says how high it usually gets. */
const SCALE = [2.4, 4] as const

/** The readings in runs without a hole: while nothing was measured, nothing is drawn. */
function runs(readings: readonly Reading[]): Reading[][] {
  const out: Reading[][] = []
  for (const r of readings) {
    const run = out.at(-1)
    const last = run?.at(-1)
    if (run && last && r.at - last.at <= RULE.tooOld) run.push(r)
    else out.push([r])
  }
  return out
}

/** The load as a line against the cores, and under it how many workers ran. */
function hoursPlot(usage: NonNullable<Snapshot['hosts'][number]['usage']>, room: Room, now: number): string {
  const all = readingsOf(usage, RULE.keepFor, now)
  const x = (at: number) => (W * (1 - (now - at) / RULE.keepFor)).toFixed(1)
  const measured = all.flatMap((r) => (r.load === null ? [] : [r.load / usage.cores]))
  const top = Math.min(SCALE[1], Math.max(SCALE[0], ...measured))
  const y = (times: number) => (H * (1 - Math.min(times, top) / top)).toFixed(1)
  const line = runs(all.filter((r) => r.load !== null)).map((run) => `M${run.map((r) => `${x(r.at)} ${y((r.load ?? 0) / usage.cores)}`).join('L')}${run.length === 1 ? 'h0' : ''}`).join('')
  const most = Math.max(0, ...all.map((r) => r.workers ?? 0))
  const step = (n: number) => (LOW * (1 - n / Math.max(1, most))).toFixed(1)
  // Each count holds until the next reading.
  const workers = runs(all.filter((r) => r.workers !== null))
    .map((run) => `M${x(run[0].at)} ${LOW}${run.map((r) => `V${step(r.workers ?? 0)}H${x(Math.min(now, r.at + RULE.readEvery))}`).join('')}V${LOW}z`)
    .join('')
  const marks = [RULE.fastLoad, RULE.slowLoad]
  if (!line && most === 0) return ''
  const words = room.usual?.load ? `Load by the cores: usually ${timesWords(room.usual.load.middle)}, high ${timesWords(room.usual.load.high)}` : 'The load is not known'
  return (
    `<div class="hours">` +
    (line
      ? `<div class="hours-plot"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img"${attr('aria-label', words)}>` +
        `<title>${esc(`${words}. The grey strip is the last ${RULE.averageOver / 60_000} minutes: what is free now comes from them`)}</title><rect class="brake" x="${x(now - RULE.averageOver)}" y="0" width="${(W * RULE.averageOver) / RULE.keepFor}" height="${H}"/>` +
        marks.map((m) => `<path class="limit" d="M0 ${y(m)}H${W}"/>`).join('') +
        `<path class="load" d="${line}"/></svg>${marks.map((m) => `<span class="tick" style="top:${((Number(y(m)) / H) * 100).toFixed(1)}%">${m}x</span>`).join('')}</div>`
      : '') +
    (most > 0 ? `<div class="hours-plot low"><svg viewBox="0 0 ${W} ${LOW}" preserveAspectRatio="none" role="img"${attr('aria-label', `Open workers: at most ${most}`)}><path class="ran" d="${workers}"/></svg><span class="tick" style="top:50%">${most}</span></div>` : '') +
    `<div class="hours-axis"><span>${RULE.keepFor / 3_600_000}h ago</span><span>${most > 0 ? 'load, and open workers' : 'load'}</span><span>now</span></div></div>`
  )
}

function usualPart(room: Room, usage: Snapshot['hosts'][number]['usage'], now: number): string {
  const { usual } = room
  if (!usual || !usage) return ''
  const row = (label: string, of: { middle: number; high: number } | null, say: (n: number) => string) => (of ? `<tr><th scope="row">${label}</th><td>${say(of.middle)}</td><td>${say(of.high)}</td></tr>` : '')
  return (
    `<div class="dev-usual"><table><caption>Usually, ${esc(usualFor(usual.since, now))}</caption>` +
    `<thead><tr><td></td><th scope="col" title="Half of the readings are not above it">middle</th><th scope="col"${attr('title', `${RULE.high * 10} of 10 readings are not above it`)}>high</th></tr></thead><tbody>` +
    row('Load, by its cores', usual.load, timesWords) +
    row('Memory in use', usual.memory, percent) +
    `</tbody></table>${hoursPlot(usage, room, now)}</div>`
  )
}

// ---------------------------------------------------------------------------------------------

function deviceCard(room: Room, snap: Snapshot, now: number, ctx: OpenContext): string {
  const { mac, word, more, memoryFor, oneWorker, load, memory, openWorkers, startedLately, mostWorkers, disk, readAt, reachedAt } = room
  const host = snap.hosts.find((h) => h.mac === mac)
  const index = snap.macs.indexOf(mac)
  const reached = openWorkers !== null
  const since = reached ? '' : reachedAt === null ? ', since when is not known' : `, last reached ${span(now - reachedAt)} ago`
  const facts = [
    oneWorker ? workerFact(oneWorker) : '',
    load ? `<dt>Load</dt><dd><b>${esc(`${timesWords(load.perCore)} its ${plural(load.cores, 'core')}`)}</b><span class="muted">average of ${RULE.averageOver / 60_000} minutes</span></dd>` : '',
    memory ? memoryFact(memory) : '',
    disk ? `<dt>Disk</dt><dd>${esc(diskWords(disk))}</dd>` : ''
  ].join('')
  const workers = [...snap.liveWorkers.map((w) => ({ mac: w.mac, bot: w.bot, n: 1 })), ...snap.liveUnknown.map((w) => ({ mac: w.mac, bot: null, n: 1 }))].filter((w) => w.mac === mac)
  const away = snap.notReached.filter((r) => r.mac === mac).map((r) => ({ bot: r.bot, n: r.workers }))
  const ran = away.reduce((sum, r) => sum + r.n, 0)
  const homes = snap.botHomes.filter((b) => b.mac === mac).map((b) => b.name).sort((a, b) => a.localeCompare(b))
  const key = `lives ${mac}`
  const open = ctx.folds.has(key)
  const lives = (open || homes.length <= MAX_BOTS + 1 ? homes : homes.slice(0, MAX_BOTS)).map((bot) => botChip(bot, null, mac)).join('')
  return (
    `<li class="card device"><div class="card-in"><div class="dev-head">${deviceDot(index < 0 ? HOST_COLORS : index)}<h2>${esc(mac)}</h2>${readAt === null ? '' : `<span class="muted age">${now - readAt < 60_000 ? 'just measured' : `measured ${esc(span(now - readAt))} ago`}</span>`}</div>` +
    `<p class="dev-word"><span class="word w-${word.replace(' ', '-')}"><i></i>${word}</span><span>${esc(word === 'busy' && more ? moreWords(more) : room.why + since)}</span>${more && word !== 'full' ? `<span class="muted">${esc(word === 'busy' ? room.why : limitWords(more))}</span>` : !more && memoryFor !== null ? `<span class="muted">${esc(memoryForWords(memoryFor))}</span>` : ''}</p>` +
    (room.error ? `<p class="meta">${esc(room.error)}</p>` : '') +
    `<div class="dev-parts">${facts ? `<dl class="dev-facts">${facts}</dl>` : ''}${usualPart(room, host?.usage ?? null, now)}</div>` +
    (reached ? chips(`${plural(openWorkers, 'open worker')}${mostWorkers === null ? '' : ` of at most ${mostWorkers}`}${openWorkers > 0 ? `, ${startedWords(startedLately ?? 0)}` : ''}`, workerChips(workers, mac)) : ran > 0 ? chips(`${plural(ran, 'worker')} ran there when last reached`, workerChips(away, mac)) : '') +
    (homes.length > 0 ? chips(`${plural(homes.length, 'bot')} ${homes.length === 1 ? 'lives' : 'live'} there`, lives + (homes.length > MAX_BOTS + 1 ? foldButton(key, `${homes.length - MAX_BOTS} more`, open) : '')) : '') +
    '</div></li>'
  )
}

/** The command by which a bot reads all of this as text. `file`: where this computer has it, as the worker
 * says; until then, where Orca keeps it unless it is told another place. */
export const nowCommand = (file?: string | null): string =>
  `date -u; cat ${file ? `'${file.replace(/'/g, "'\\''")}'` : '"${ORCA_USER_DATA_PATH:-$HOME/Library/Application Support/orca}/plugins-data/emblema-ai.bot-trace/now.txt"'}`

function forBots(snap: Snapshot, file?: string | null): string {
  const here = snap.hosts.find((h) => h.local)?.mac
  return (
    `<div class="for-bots"><span>${esc(`For a bot on ${here ?? 'this computer'}: the same numbers as text, to decide with.`)}</span>` +
    `<code>${esc(nowCommand(file))}</code><button class="btn" data-action="copy" title="Copy the command for your bot">Copy</button></div>`
  )
}

export function renderDevicesTab(snap: Snapshot, now: number, ctx: OpenContext, nowFile?: string | null): string {
  const rooms = roomsOf(snap, now)
  return (
    answerLine(rooms) +
    `<ul class="cards devices-list">${rooms.map((r) => deviceCard(r, snap, now, ctx)).join('')}</ul>` +
    forBots(snap, nowFile) +
    `<p class="rule"><b>What the words mean.</b> ${esc(RULE_WORDS)}</p>` +
    `<p class="rule">${esc(`${LEARN_WORDS} The last ${RULE.keepFor / 3_600_000} hours are to look at: they decide nothing. The plugin's settings can set the most workers of a device.`)}</p>`
  )
}

export const DEVICES_CSS = `
.most-room { font-size: 14px; margin: 12px 0 10px; }
.most-room .muted { font-size: 12px; margin-left: 4px; }
.dev-head { display: flex; align-items: center; gap: 7px; }
.dev-head h2 { font-size: 14px; margin: 0; min-width: 0; }
.dev-head .key-dot { flex: none; }
.dev-head .age { margin-left: auto; font-size: 11.5px; white-space: nowrap; }
.device .dev-word { display: flex; align-items: center; flex-wrap: wrap; gap: 3px 7px; margin: 6px 0 9px; font-weight: 600; }
.word { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; font-weight: 650; padding: 1px 9px 1px 7px; border-radius: 999px; background: color-mix(in srgb, var(--word) 18%, transparent); white-space: nowrap; }
.word i { box-sizing: border-box; width: 10px; height: 10px; border-radius: 50%; border: 2px solid var(--word); }
.w-room { --word: #22c55e; }
.w-busy { --word: #f59e0b; }
.w-busy i { background: linear-gradient(to top, var(--word) 50%, transparent 50%); }
.w-full { --word: #ef4444; }
.w-full i { background: var(--word); }
.w-not-known { --word: #94a3b8; }
.w-not-known i { border-style: dotted; }
.dev-parts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(236px, 100%), 1fr)); gap: 10px 22px; align-items: start; }
.dev-facts { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 7px 10px; margin: 0; font-size: 12.5px; }
.dev-facts dt { color: var(--orca-muted-foreground); }
.dev-facts dd { margin: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 1px 7px; }
.dev-facts b { font-weight: 600; }
.dev-facts .muted { font-size: 11.5px; }
.mem { flex-basis: 100%; position: relative; height: 7px; margin-top: 4px; border-radius: 4px; background: color-mix(in srgb, var(--orca-foreground) 13%, transparent); }
.mem-free { position: absolute; inset: 0 auto 0 0; border-radius: 4px; background: color-mix(in srgb, var(--orca-foreground) 62%, transparent); }
.mem .mark { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: var(--bt-raise); }
.dev-usual table { width: 100%; border-collapse: collapse; font-size: 12px; font-variant-numeric: tabular-nums; }
.dev-usual caption { text-align: left; color: var(--orca-muted-foreground); font-size: 12px; }
.dev-usual :is(th, td) { padding: 0; font-weight: 400; text-align: right; width: 56px; }
.dev-usual tbody td { font-weight: 600; }
.dev-usual :is(th[scope="row"], thead td) { text-align: left; width: auto; }
.dev-usual thead th { color: var(--orca-muted-foreground); font-size: 11px; }
.hours { margin-top: 6px; }
.hours-plot { position: relative; height: ${H}px; margin-right: 20px; border-bottom: 1px solid var(--bt-line); }
.hours-plot.low { height: ${LOW}px; margin-top: 4px; }
.hours-plot svg { display: block; width: 100%; height: 100%; overflow: hidden; }
.hours-plot path { vector-effect: non-scaling-stroke; }
.hours-plot .load { fill: none; stroke: #6366f1; stroke-width: 1.75; stroke-linejoin: round; stroke-linecap: round; }
.hours-plot .limit { fill: none; stroke: var(--orca-muted-foreground); stroke-width: 1; stroke-dasharray: 5 4; opacity: .6; }
.hours-plot .brake { fill: color-mix(in srgb, var(--orca-foreground) 11%, transparent); }
.hours-plot .ran { fill: color-mix(in srgb, #22c55e 70%, transparent); }
.hours-plot .tick { position: absolute; right: -20px; width: 16px; text-align: right; transform: translateY(-50%); font-size: 10px; line-height: 1; color: var(--orca-muted-foreground); }
.hours-axis { display: flex; justify-content: space-between; gap: 6px; margin: 2px 20px 0 0; font-size: 10px; color: var(--orca-muted-foreground); }
.hours-axis span { white-space: nowrap; }
.dev-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin-top: 9px; }
.dev-chips .dev-what { font-size: 12px; color: var(--orca-muted-foreground); margin-right: 2px; }
.dev-chips .count-chip b { color: inherit; font-weight: 650; }
.dev-chips .off { border-style: dashed; cursor: default; }
.dev-chips .quiet { padding: 1px 6px; }
.for-bots { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin: 14px 0 0; font-size: 12px; color: var(--orca-muted-foreground); }
.for-bots span { flex-basis: 100%; }
.for-bots code { flex: 1 1 0; min-width: 0; overflow-x: auto; white-space: nowrap; user-select: all; font-size: 11px; padding: 4px 7px; border: 1px solid var(--bt-line); border-radius: 6px; color: var(--orca-foreground); }
.dev-word .muted { font-weight: 400; font-size: 12px; }
.rule { font-size: 12px; color: var(--orca-muted-foreground); margin: 12px 0 0; }
`
