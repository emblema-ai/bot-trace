// The tab "Devices", from loud to quiet: one large card for the device that should take the next worker, a
// small line for each other one, the details of the one in the card, and how all of it is worked out. The one
// number that leads in the card and ends each line is how busy a device is with one more worker, as the order goes
// by it and as it compares devices of any size; how many more fit is said in words beside it. Both are from
// room.ts; the text for a bot has the same, in the same order. Pure functions. No number of this very moment is
// in it: one reading of a load says little.
import type { Reading, Usage } from './model'
import { attr, byName, esc, foldButton, icon, isWindowsPath, plural, span } from './parts'
import { BUSY_WORDS, HOW_WORDS, LEARN_WORDS, NO_LOAD_WORDS, ORDER_WORDS, PROCESSORS_WORDS, RULE, UNKNOWN_WORDS, diskWords, firstNumberIn, isOver, learnedWords, limitWords, memoryForWords, memoryWords, percentWords, processorsWords, readingsOf, roomsOf, startedWords, takesWords, timesWords, wordWords, type Room } from './room'
import type { Snapshot } from './snapshot'
import type { OpenContext } from './view'

/** What is folded open while the panel is, beside the cards of the other tabs. */
export const DEVICE_FOLDS = { rest: 'device rest', how: 'device how' } as const
/** More lines than this are folded away. */
const MAX_LINES = 6
/** A longer name is written smaller, so that it stays in a few lines. */
const LONG_NAME = 20

/** A sentence for the card, and few words for the small line of a device. `bad`: something to look after, and not only
 * to wait for. */
type Note = { card: string; line: string; bad: boolean }
/** A device with all that is said about it. `reason`: why nothing is known, or why it is busy or full, which follows
 * that word. `wait`: how long until its first number, if it is still measured. */
type Shown = { room: Room; reason: Note | null; wait: number | null }

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const same = (line: string, bad = true): Note => ({ card: capital(line), line, bad })

/** Why nothing is known, if that is so. */
function unknownNote(room: Room, host: Snapshot['hosts'][number] | undefined, wait: number | null, now: number): Note | null {
  if (room.word !== 'not known') return null
  if (!host) return same('Bot Trace does not read it')
  if (room.openWorkers === null) return same(`not reachable, ${room.reachedAt === null ? 'no answer yet' : `last answer ${span(now - room.reachedAt)} ago`}`)
  if (wait !== null) return { card: `Still measuring, first number in about ${plural(Math.ceil(wait / 60_000), 'minute')}`, line: 'still measuring', bad: false }
  if (room.memoryFor !== null) return { card: `It does not say its load; ${memoryForWords(room.memoryFor)}`, line: 'does not say its load', bad: false }
  return same(room.readAt === null ? 'cannot be measured' : room.why)
}

function shownOf(room: Room, snap: Snapshot, now: number): Shown {
  const host = snap.hosts.find((h) => h.mac === room.mac)
  const wait = firstNumberIn(room, host, now)
  return {
    room,
    wait,
    reason: room.word === 'busy' || room.word === 'full' ? { card: room.why, line: room.why, bad: false } : unknownNote(room, host, wait, now)
  }
}

/** What the number is: under the one in the card with "worker", and once above those of the small lines. */
const BUSY_LABEL = 'busy with one more'
/** What it was made from. */
const FROM: Record<NonNullable<Room['busyWithOneMore']>['by'], string> = { 'real use': 'by its real use', load: 'by its load', memory: 'by its memory' }
/** What is said of a number by the load alone, before why its real use is not known. */
const LOAD_ALONE = 'by the load alone, which can be several times the real use'

/** How many more fit, for the card and for a small line. Null: not known. */
function fitsWords({ word, maybe, more }: Room): { card: string; line: string } | null {
  if (word === 'not known' || !more) return null
  // By the load alone there are at least so many, so only "full" is a maybe.
  if (word === 'full') return maybe ? { card: 'Maybe full', line: 'maybe full' } : { card: 'Full', line: 'full' }
  const line = word === 'room' ? `${more.fast} more at full speed` : `${more.slower} more if slower`
  return { card: `Room for ${line}`, line }
}

/** The small line above the name: why this device is in the card. */
function leadWords(spot: Shown, next: Shown, all: readonly Shown[]): string {
  const { word, maybe, busyWithOneMore } = spot.room
  if (spot !== next) return 'You are looking at'
  if (word === 'full' && maybe) return all.length === 1 ? 'Not known to have room' : 'No device is known to be free. The least busy:'
  if (word === 'room') return 'Start the next worker on'
  if (word === 'not known') return spot.wait === null ? 'No device is known to have room' : 'Still measuring'
  if (word === 'full' && all.length === 1) return 'No room for another worker on'
  const known = all.every((s) => s.room.word !== 'not known' && !s.room.maybe)
  const free = known ? 'No device is free' : 'No device is known to be free'
  if (word === 'busy') return `${free}. If slower is fine:`
  if (!busyWithOneMore) return 'No device is known to have room'
  // The least busy one can be full by its memory while another one still has room if slower.
  return `${all.some((s) => s.room.word === 'busy') ? free : known ? 'No device has room now' : 'No device is known to have room'}. The least busy:`
}

/** What the text for a bot begins with, and what ends the room where there is some. */
const tip = (room: Room) => attr('title', wordWords(room) + (room.word === 'room' && room.more ? `; ${limitWords(room.more)}` : ''))
/** Red is for what is full for sure. */
const tone = (room: Room) => `tone t-${(room.maybe ? 'busy' : room.word).replace(' ', '-')}`
const noteMark = (note: Note) => (note.bad ? icon('warn') : '')

// ---------------------------------------------------------------------------------------------
// The load, as far back as it was measured, up to 5 hours

const W = 300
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

/** Fewer readings than this are no curve, and do not tell how it usually is. */
const LEAST_CURVE = 5

type Curve = { from: number; to: number; y: (times: number) => string; lines: string[]; areas: string[] }

/** The load by the cores as lines from the first reading to the last, in a picture this high. */
function curveOf(usage: Usage | null, height: number, now: number): Curve | null {
  const all = readingsOf(usage, RULE.keepFor, now).filter((r) => r.load !== null)
  const [from, to] = [all[0]?.at ?? 0, all.at(-1)?.at ?? 0]
  if (!usage || all.length < LEAST_CURVE || to <= from) return null
  const times = (r: Reading) => (r.load ?? 0) / usage.cores
  const top = Math.min(SCALE[1], Math.max(SCALE[0], ...all.map(times)))
  const x = (at: number) => ((W * (at - from)) / (to - from)).toFixed(1)
  const y = (n: number) => (height * (1 - Math.min(n, top) / top)).toFixed(1)
  const parts = runs(all).map((run) => ({ run, line: run.map((r) => `${x(r.at)} ${y(times(r))}`).join('L') }))
  return {
    from,
    to,
    y,
    lines: parts.map(({ run, line }) => `M${line}${run.length === 1 ? 'h0' : ''}`),
    areas: parts.map(({ run, line }) => `M${x(run[0].at)} ${height}L${line}V${height}z`)
  }
}

const AREA = 54
/** The load at the lower edge of the card: to see at a glance, without numbers. */
function quietArea(usage: Usage | null, now: number): string {
  const curve = curveOf(usage, AREA, now)
  return curve ? `<svg class="spot-area" viewBox="0 0 ${W} ${AREA}" preserveAspectRatio="none" aria-hidden="true"><path class="under" d="${curve.areas.join('')}"/><path class="edge" d="${curve.lines.join('')}"/></svg>` : ''
}

const PLOT = 64
function loadPlot(room: Room, usage: Usage | null, now: number): string {
  const curve = curveOf(usage, PLOT, now)
  const usual = room.usual?.load
  if (!curve || !usual) return ''
  const marks = [RULE.fastLoad, RULE.slowLoad]
  return (
    `<figure class="dev-plot"><figcaption>Load by its cores: usually <b>${timesWords(usual.middle)}</b>, high <b>${timesWords(usual.high)}</b></figcaption>` +
    `<div class="plot" aria-hidden="true"><svg viewBox="0 0 ${W} ${PLOT}" preserveAspectRatio="none">${marks.map((m) => `<path class="limit" d="M0 ${curve.y(m)}H${W}"/>`).join('')}<path class="load" d="${curve.lines.join('')}"/></svg>` +
    `${marks.map((m) => `<span class="tick" style="top:${((Number(curve.y(m)) / PLOT) * 100).toFixed(1)}%">${m}x</span>`).join('')}</div>` +
    `<div class="plot-ends"><span>${esc(span(now - curve.from))} ago</span><span>${now - curve.to <= RULE.tooOld ? 'now' : `${esc(span(now - curve.to))} ago`}</span></div></figure>`
  )
}

// ---------------------------------------------------------------------------------------------
// The card and its details

/** The bots of some workers with how many each has, the one with the most first: a button shows the bot on
 * the graph, where its details and its chat are. */
function workerChips(rows: readonly { bot: string | null; n: number }[], mac: string): string {
  const sums = new Map<string | null, number>()
  for (const { bot, n } of rows) sums.set(bot, (sums.get(bot) ?? 0) + n)
  const known = [...sums].flatMap(([bot, n]) => (bot === null ? [] : [{ bot, n }])).sort((a, b) => b.n - a.n || byName(a.bot, b.bot))
  const unknown = sums.get(null) ?? 0
  return (
    known.map(({ bot, n }) => `<button class="count-chip"${attr('data-show-bot', bot)}${attr('data-on', mac)}${attr('title', `Show ${bot} on the graph`)}>${esc(bot)} <b>${n}</b></button>`).join('') +
    (unknown > 0 ? `<span class="count-chip off">bot not known <b>${unknown}</b></span>` : '')
  )
}

/** What the card leaves out, or nothing where there is no more to say. */
function detailsOf(room: Room, snap: Snapshot, now: number): string {
  const { mac, word, more, oneWorker, load, memory, processors, decidedBy, openWorkers, startedLately, disk, error } = room
  const fact = (name: string, value: string, note = '') => `<div><dt>${esc(name)}</dt><dd><b>${esc(value)}</b>${note ? ` <span>${esc(note)}</span>` : ''}</dd></div>`
  // Where there are two of them, the one that decides comes first and says so.
  const decides = (by: Room['decidedBy']) => (processors && decidedBy === by ? 'the room goes by this' : '')
  const work = [
    load ? fact(`Load, last ${RULE.averageOver / 60_000} minutes`, `${timesWords(load.perCore)} its ${plural(load.cores, 'core')}`, decides('load')) : '',
    processors && memory ? fact(`Processors, last ${RULE.averageOver / 60_000} minutes`, processorsWords(processors), decides('real use')) : ''
  ]
  const facts = [
    ...(decidedBy === 'real use' ? work.reverse() : work),
    memory ? fact('Memory', memoryWords(memory)) : '',
    disk ? fact('Disk', diskWords(disk)) : '',
    oneWorker ? fact('One worker takes', takesWords(oneWorker), learnedWords(oneWorker)) : '',
    word === 'room' && more && more.slower > more.fast ? fact('If slower is fine', `up to ${more.slower} more`) : ''
  ].join('')
  const workers = [...snap.liveWorkers, ...snap.liveUnknown.map((w) => ({ mac: w.mac, bot: null }))].filter((w) => w.mac === mac).map((w) => ({ bot: w.bot, n: 1 }))
  const away = snap.notReached.filter((r) => r.mac === mac).map((r) => ({ bot: r.bot, n: r.workers }))
  const [who, rows] = openWorkers === null ? ['Worked there at the last answer', away] : [`Working there now, ${startedWords(startedLately ?? 0)}`, workers]
  return [
    loadPlot(room, snap.hosts.find((h) => h.mac === mac)?.usage ?? null, now),
    facts && `<dl class="dev-facts">${facts}</dl>`,
    rows.length > 0 ? `<div class="dev-who"><h3>${esc(who)}</h3>${workerChips(rows, mac)}</div>` : '',
    error ? `<p class="dev-error">${esc(error)}</p>` : ''
  ].join('')
}

function spotCard(spot: Shown, next: Shown, all: readonly Shown[], snap: Snapshot, now: number, open: boolean): string {
  const { room, reason, wait } = spot
  const { mac, openWorkers, mostWorkers, load, disk, busyWithOneMore: busy, noRealUse } = room
  const fits = fitsWords(room)
  const lead = leadWords(spot, next, all)
  const workers = openWorkers === null ? '' : mostWorkers !== null ? `${openWorkers} of at most ${plural(mostWorkers, 'worker')} there now` : `${plural(openWorkers, 'worker').replace(/^0/, 'No')} there now`
  const area = load ? quietArea(snap.hosts.find((h) => h.mac === mac)?.usage ?? null, now) : ''
  const details = detailsOf(room, snap, now)
  // The line above the name has the first half of this sentence already.
  const said = (note: Note) => (wait !== null && spot === next ? capital(note.card.replace('Still measuring, ', '')) : note.card)
  // The number is alone on its side, with what it is. Beside it, from the name down: how many more fit and why no more,
  // or why nothing is known, then what works there. The disk is never why, so it stands outside the card, and quieter.
  return (
    `<section class="spot ${tone(room)}" aria-labelledby="spot-name"><div class="spot-top"><p class="spot-lead">${esc(lead)}</p>` +
    `<h2 id="spot-name"${mac.length > LONG_NAME ? ' class="long"' : ''} tabindex="-1" data-spot aria-describedby="spot-number spot-say">${esc(mac)}</h2>` +
    `<div class="spot-number" id="spot-number"${tip(room)}>${busy || isOver(room) ? `${busy ? (busy.atMost ? '<span>at most</span> ' : '') : '<span>over</span> '}<b>${busy?.percent ?? 100}%</b> <span>${BUSY_LABEL} worker</span> <span>${FROM[busy?.by ?? 'real use']}</span>` : '<b aria-hidden="true">?</b> <span>not known</span>'}</div>` +
    `<div id="spot-say">${fits || reason ? `<p class="spot-fits">${reason && !fits ? noteMark(reason) : ''}<span>${fits ? `<b>${esc(fits.card)}${reason ? ':</b> ' : '</b>'}` : ''}${reason ? esc(fits ? reason.line : said(reason)) : ''}</span></p>` : ''}` +
    `${workers ? `<p>${esc(workers)}</p>` : ''}${noRealUse && (!busy || busy.atMost) ? `<p class="spot-hint">${esc(`${busy?.atMost ? `${capital(LOAD_ALONE)}. ` : ''}${capital(noRealUse)}.`)}</p>` : ''}</div></div>` +
    (details ? `<button class="spot-more" data-action="device-details" aria-expanded="${open}"${open ? ' aria-controls="spot-details"' : ''}>Details${icon('down')}</button>` : '') +
    `${area}</section>` +
    (disk?.low ? `<p class="disk-note" title="The disk has no part in the number above">${icon('warn')}<span>${esc(`Disk nearly full: ${diskWords(disk)}`)}</span></p>` : '') +
    (details && open ? `<section class="spot-details" id="spot-details"${attr('aria-label', `Details of ${mac}`)}>${details}</section>` : '')
  )
}

// ---------------------------------------------------------------------------------------------
// The other devices, and the two links at the end

/** `next`: this one should take the next worker, while the card shows another. */
function smallLine({ room, reason }: Shown, next: boolean): string {
  const { busyWithOneMore: busy } = room
  const note = [fitsWords(room)?.line, reason?.line].filter(Boolean).join(': ')
  return (
    `<li><button class="mini ${tone(room)}"${attr('data-device', room.mac)}${tip(room)}><i class="dot"></i><span class="mini-who"><span class="mini-name">${esc(room.mac)}</span> ` +
    `${next ? '<span class="mini-next">next worker</span> ' : ''}${note ? `<span class="mini-note">${reason ? noteMark(reason) : ''}${esc(note)}</span> ` : ''}${room.disk?.low ? `<span class="mini-disk">${icon('warn')}disk nearly full</span> ` : ''}</span><span class="mini-value">${busy ? `${busy.atMost ? '<i>at most</i> ' : ''}${busy.percent}%` : isOver(room) ? '<i>over</i> 100%' : 'not known'}</span></button></li>`
  )
}

/** "4 more: 3 full, 1 not reachable": what is folded away hides nothing that is wrong. */
function restWords(hidden: readonly Shown[]): string {
  const kinds: [string, (s: Shown) => boolean][] = [
    ['with room', (s) => s.room.word === 'room'],
    ['with room if slower', (s) => s.room.word === 'busy'],
    ['full', (s) => s.room.word === 'full' && !s.room.maybe],
    ['maybe full', (s) => s.room.word === 'full' && s.room.maybe],
    ['not known', (s) => s.room.word === 'not known' && s.room.openWorkers !== null],
    ['not reachable', (s) => s.room.word === 'not known' && s.room.openWorkers === null],
    ['with a nearly full disk', (s) => s.room.disk?.low === true]
  ]
  return `${hidden.length} more: ${kinds.flatMap(([word, is]) => (hidden.some(is) ? [`${hidden.filter(is).length} ${word}`] : [])).join(', ')}`
}

/** Under the list, for what goes by the load alone: what that means, and what would make it true. */
function loadNote(shown: readonly Shown[]): string {
  const by = new Map<string, string[]>()
  for (const { room } of shown) if (room.noRealUse && room.busyWithOneMore?.atMost) by.set(room.noRealUse, [...(by.get(room.noRealUse) ?? []), room.mac])
  const names = (all: string[]) => (all.length > 2 ? `${all.length} devices` : all.join(' and '))
  return by.size > 0 ? `<p class="dev-load">${esc(`"At most" is ${LOAD_ALONE}. ${[...by].map(([why, all]) => `${names(all)}: ${why}.`).join(' ')}`)}</p>` : ''
}

function otherDevices(others: readonly Shown[], next: Shown, open: boolean): string {
  if (others.length === 0) return ''
  const hidden = others.slice(MAX_LINES)
  const worth = next.room.word === 'room' || next.room.word === 'busy'
  const shown = open ? others : others.slice(0, MAX_LINES)
  return (
    `<section aria-labelledby="other-devices"><div class="dev-sub"><h2 id="other-devices">Other devices</h2>${others.some(({ room }) => room.busyWithOneMore || isOver(room)) ? `<span>${BUSY_LABEL}</span>` : ''}</div>` +
    `<ul class="minis">${shown.map((s) => smallLine(s, worth && s === next)).join('')}</ul>` +
    `${hidden.length > 0 ? foldButton(DEVICE_FOLDS.rest, restWords(hidden), open) : ''}${loadNote(shown)}</section>`
  )
}

/** The command by which a bot reads all of this as text. `file`: where this computer has it, as the worker
 * says; until then, where Orca keeps it unless it is told another place. */
export const nowCommand = (file?: string | null): string =>
  file && isWindowsPath(file)
    ? windowsCommand(file)
    : `date -u; cat ${file ? `'${file.replace(/'/g, "'\\''")}'` : '"${ORCA_USER_DATA_PATH:-$HOME/Library/Application Support/orca}/plugins-data/emblema-ai.bot-trace/now.txt"'}`
/** On Windows a bot types into PowerShell, the Command Prompt or Git Bash, and this one command is the same in all of
 * them: only double quotes around it, and no `$` in it. PowerShell takes the curly quotes for `'` too. */
const windowsCommand = (file: string): string =>
  `powershell.exe -NoProfile -Command "[Console]::OutputEncoding = [Text.Encoding]::UTF8; [DateTime]::UtcNow.ToString('u'); Get-Content -Encoding UTF8 -LiteralPath '${file.replace(/['\u2018-\u201b]/g, '$&$&')}'"`

function footer(snap: Snapshot, open: boolean, file?: string | null): string {
  const here = snap.hosts.find((h) => h.local)?.mac
  const command = nowCommand(file)
  return (
    `<div class="dev-links"><button class="link" data-action="fold"${attr('data-key', DEVICE_FOLDS.how)} aria-expanded="${open}"${open ? ' aria-controls="dev-how"' : ''}>How this is worked out</button>` +
    `<button class="link" data-action="copy"${attr('data-text', command)} title="Copy the command that gives your bot the same numbers as text">Copy for a bot</button><span class="meta" role="status"></span></div>` +
    (open
      ? `<div class="dev-how" id="dev-how"><p>${esc(`${BUSY_WORDS} ${ORDER_WORDS}`)}</p><p>${esc(`${HOW_WORDS} ${UNKNOWN_WORDS}`)}</p><p>${esc(`${PROCESSORS_WORDS} ${NO_LOAD_WORDS}`)}</p>` +
        `<p>${esc(`${LEARN_WORDS} The curve of up to ${RULE.keepFor / 3_600_000} hours is to look at: it decides nothing. The plugin's settings can set the most workers of a device.`)}</p>` +
        `<p>${esc(`For a bot on ${here ?? 'this computer'}: the same numbers as text, to decide with.`)}</p><code>${esc(command)}</code></div>`
      : '')
  )
}

/** `details`: those of the device in the card are open. `picked`: the device whose small line was clicked,
 * while the panel is open. */
export function renderDevicesTab(snap: Snapshot, now: number, on: { folds: OpenContext['folds']; details: boolean; picked?: string | null; nowFile?: string | null }): string {
  const { folds, details, picked, nowFile } = on
  const all = roomsOf(snap, now).map((room) => shownOf(room, snap, now))
  // While nothing is known of any, the one that will be known first.
  const soon = all.filter((s) => s.wait !== null).sort((a, b) => (a.wait ?? 0) - (b.wait ?? 0))
  const next = all[0]?.room.word === 'not known' ? (soon[0] ?? all[0]) : all[0]
  const spot = all.find((s) => s.room.mac === picked) ?? next
  return (
    (spot ? spotCard(spot, next, all, snap, now, details) : '<p class="muted">No device was read yet.</p>') +
    otherDevices(all.filter((s) => s !== spot), next, folds.has(DEVICE_FOLDS.rest)) +
    footer(snap, folds.has(DEVICE_FOLDS.how), nowFile)
  )
}

export const DEVICES_CSS = `
.t-room { --tone: #16a34a; }
.t-busy { --tone: #d97706; }
.t-full { --tone: #dc2626; }
.t-not-known { --tone: #64748b; }
.tone { --ink: color-mix(in srgb, var(--tone) 70%, var(--orca-foreground)); }
.spot-details, .minis { --quiet: color-mix(in srgb, var(--orca-foreground) 62%, var(--orca-background)); }
.spot { --ground: color-mix(in srgb, var(--tone) 12%, var(--orca-background)); --soft: color-mix(in srgb, var(--orca-foreground) 72%, var(--ground)); display: flex; flex-direction: column; margin-top: 14px; padding-top: 18px; border-radius: 14px; border: 1px solid color-mix(in srgb, var(--tone) 32%, transparent); background: var(--ground); overflow: hidden; scroll-margin: 10px; }
.spot-top { display: grid; grid-template: auto auto 1fr / minmax(0, 1fr) auto; gap: 2px 16px; align-items: start; padding: 0 20px; }
.spot p { margin: 0; }
.spot-lead { grid-column: 1; font-size: 13px; color: var(--soft); }
.spot h2 { margin: 0; font-size: 30px; line-height: 1.14; font-weight: 700; letter-spacing: -.02em; overflow-wrap: anywhere; }
.spot h2.long { font-size: 22px; line-height: 1.2; letter-spacing: -.01em; }
.spot h2:focus-visible { outline: 2px solid var(--orca-ring); outline-offset: 3px; border-radius: 4px; }
#spot-say { grid-column: 1; margin-top: 6px; font-size: 13px; line-height: 1.45; color: var(--soft); }
.spot-number { grid-column: 2; grid-row: 1 / span 3; padding-top: 4px; text-align: right; }
.spot-number b { display: block; margin-bottom: 5px; font-size: 60px; line-height: .95; font-weight: 740; letter-spacing: -.03em; color: var(--ink); }
.spot-number span { display: block; font-size: 13px; line-height: 1.35; color: var(--soft); }
.spot .spot-fits { display: flex; gap: 6px; margin-bottom: 2px; font-size: 14px; color: var(--orca-foreground); }
.spot-fits b { font-weight: 600; }
.spot-fits .icon { margin-top: 3px; color: var(--ink); }
.spot .spot-hint { margin-top: 4px; font-size: 12px; }
.disk-note { display: flex; align-items: center; gap: 6px; margin: 10px 16px 0; font-size: 12px; color: var(--orca-muted-foreground); }
.spot-more { align-self: flex-start; display: inline-flex; align-items: center; gap: 4px; margin: 6px 0 12px 12px; padding: 4px 8px; font: inherit; font-size: 12px; border: 0; border-radius: 6px; background: none; color: var(--soft); cursor: pointer; }
.spot-more:hover { color: var(--orca-foreground); background: color-mix(in srgb, var(--tone) 14%, transparent); }
.spot-top:last-child { padding-bottom: 18px; }
.spot-area { display: block; width: 100%; height: ${AREA}px; margin-top: auto; }
.spot-area .under { fill: var(--tone); opacity: .17; }
.spot-area .edge { fill: none; stroke: var(--tone); stroke-width: 2; stroke-linejoin: round; opacity: .75; vector-effect: non-scaling-stroke; }
.spot-details { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); gap: 14px 24px; align-items: start; margin-top: 10px; padding: 14px 16px; border-radius: 12px; background: var(--bt-raise); font-size: 12px; }
.dev-plot:not(:has(+ .dev-facts)), .dev-facts:first-child, .dev-who, .dev-error { grid-column: 1 / -1; }
.dev-plot { margin: 0; }
.dev-plot figcaption { color: var(--quiet); }
.dev-plot b, .dev-facts b { font-weight: 600; color: var(--orca-foreground); }
.plot { position: relative; height: ${PLOT}px; margin: 8px 22px 0 0; border-bottom: 1px solid var(--bt-line); }
.plot svg { display: block; width: 100%; height: 100%; overflow: hidden; }
.plot path { fill: none; vector-effect: non-scaling-stroke; }
.plot .load { stroke: #6366f1; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.plot .limit { stroke: var(--orca-muted-foreground); stroke-width: 1; stroke-dasharray: 5 4; opacity: .55; }
.plot .tick { position: absolute; right: -22px; width: 17px; text-align: right; transform: translateY(-50%); font-size: 11px; line-height: 1; color: var(--quiet); }
.plot-ends { display: flex; justify-content: space-between; gap: 6px; margin: 3px 22px 0 0; font-size: 11px; color: var(--quiet); }
.dev-facts { display: grid; gap: 9px; margin: 0; }
.dev-facts dt { color: var(--quiet); }
.dev-facts dd { margin: 0; font-size: 13px; }
.dev-facts dd span { display: block; font-size: 12px; color: var(--quiet); }
.dev-who { display: flex; flex-wrap: wrap; gap: 6px; }
.dev-who h3 { flex-basis: 100%; margin: 0; font-weight: 400; color: var(--quiet); }
.dev-who .count-chip { font-size: 12px; padding: 3px 10px; }
.dev-who .count-chip b { color: inherit; font-weight: 650; }
.dev-who .off { border-style: dashed; cursor: default; }
.dev-error { margin: 0; color: var(--quiet); overflow-wrap: anywhere; }
.dev-sub { display: flex; justify-content: space-between; gap: 10px; margin: 20px 12px 4px 4px; font-size: 12px; color: var(--orca-muted-foreground); }
.dev-sub h2 { margin: 0; font-size: inherit; font-weight: 600; }
.minis { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
.mini { display: grid; grid-template-columns: 10px minmax(0, 1fr) auto; gap: 10px; align-items: baseline; width: 100%; padding: 8px 12px; font: inherit; text-align: left; border: 0; border-radius: 8px; background: none; color: var(--orca-foreground); cursor: pointer; }
.mini:hover { background: var(--bt-raise); }
.dot { box-sizing: border-box; align-self: baseline; width: 10px; height: 10px; border-radius: 50%; border: 2px solid var(--tone); }
.t-busy .dot { background: linear-gradient(to top, var(--tone) 50%, transparent 50%); }
.t-full .dot { background: var(--tone); }
.t-not-known .dot { border-style: dotted; }
.mini-who { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 9px; }
.mini-name { font-weight: 600; min-width: 0; overflow-wrap: anywhere; }
.mini-next { font-size: 11px; font-weight: 600; padding: 0 7px; border-radius: 999px; color: var(--ink); background: color-mix(in srgb, var(--tone) 12%, var(--orca-background)); white-space: nowrap; }
.mini-note, .mini-disk { font-size: 12px; color: var(--quiet); }
.mini-note .icon, .mini-disk .icon { width: 12px; height: 12px; margin-right: 4px; vertical-align: -1.5px; }
.mini-note .icon { color: var(--ink); }
.mini-disk { flex-basis: 100%; }
.mini-value { font-weight: 700; font-variant-numeric: tabular-nums; color: var(--ink); white-space: nowrap; }
.mini-value i { margin-right: 2px; font-size: 12px; font-style: normal; font-weight: 400; color: var(--quiet); }
.dev-load { max-width: 64ch; margin: 6px 12px 0; font-size: 12px; color: var(--orca-muted-foreground); }
.minis + .quiet { margin-left: 6px; text-align: left; }
.dev-links { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 18px; margin: 18px 0 0 4px; }
.link { padding: 4px 0; font: inherit; font-size: 12px; border: 0; background: none; color: var(--orca-muted-foreground); text-decoration: underline; text-decoration-color: color-mix(in srgb, currentColor 45%, transparent); text-underline-offset: 3px; cursor: pointer; }
.link:hover { color: var(--orca-foreground); }
.dev-how { max-width: 64ch; margin: 6px 4px 0; font-size: 12px; color: var(--orca-muted-foreground); }
.dev-how p { margin: 0 0 8px; }
.dev-how code { display: block; padding: 6px 9px; font-size: 11px; border: 1px solid var(--bt-line); border-radius: 6px; color: var(--orca-foreground); white-space: pre-wrap; overflow-wrap: anywhere; user-select: all; }
@media (max-width: 440px) {
  .spot { padding-top: 14px; }
  .spot-top { padding: 0 14px; column-gap: 12px; }
  .spot-lead { grid-column: 1 / -1; }
  .spot-top { grid-template-rows: none; }
  .spot-number { grid-row: 2; width: min-content; }
  #spot-say { grid-column: 1 / -1; }
  .spot h2 { font-size: 23px; }
  .spot h2.long { font-size: 18px; }
  .spot-number b { font-size: 46px; }
  .spot-more { margin-left: 6px; }
  .spot-details { grid-template-columns: minmax(0, 1fr); padding: 12px 14px; }
}
@media (prefers-reduced-motion: reduce) { .icon.down { transition: none; } }
`
