// The HTML of "Analyze it" on the Metrics tab: the button beside what waits for the user, the menu
// it opens (a new chat, or one of the bots), and the preview where the user reads and edits the
// prompt before one button sends it. Pure functions; src/panel.ts keeps the state. Nothing here
// sends anything.
import { ANALYZE_PROMPT, BOT_PROMPT, dataText, namesIn, type AnalysisData } from './analyze'
import { esc } from './graph'
import { attr, icon, plural } from './parts'
import type { BotName, HomeChat, SendAnswer, SendTargets } from './send'

/** Who the user picked in the menu. */
export type Picked = { kind: 'chat' } | ({ kind: 'bot' } & BotName)

/** What a press of the button did. `where`: the workspace of a new chat. */
export type SendState = null | { state: 'sending' } | (SendAnswer & { where: string })

export type AnalyzeState = {
  step: 'shut' | 'menu' | 'preview'
  /** Null while Orca is asked. */
  targets: SendTargets | null
  to: Picked
  /** The picked bot's Home Chat; null while Orca is asked. */
  home: HomeChat | null
  /** The id of the workspace a new chat starts in. */
  workspace: string | null
  /** The prompts as the user left them. */
  prompts: Record<Picked['kind'], string>
  /** Show a new chat when it starts. */
  show: boolean
  send: SendState
  /** What the button that opens the bot did. */
  opened: null | { state: 'opening' } | { state: 'asked' } | { state: 'failed'; error: string }
}

export const PROMPTS: AnalyzeState['prompts'] = { chat: ANALYZE_PROMPT, bot: BOT_PROMPT }
export const NO_ANALYSIS: AnalyzeState = { step: 'shut', targets: null, to: { kind: 'chat' }, home: null, workspace: null, prompts: PROMPTS, show: true, send: null, opened: null }

/** The part that shows the data opens by this key, like the parts of the tab. */
export const DATA_FOLD = 'analyze data'

/** The one filled button of the tab. While the preview is open that is the one that sends. */
export function analyzeButton(s: AnalyzeState): string {
  const menu = s.step === 'menu'
  return (
    `<div class="analyze"><button class="btn analyze-open${s.step === 'preview' ? '' : ' strong'}" data-action="analyze" aria-expanded="${menu}" title="Ask an agent what these numbers say">` +
    `${icon('sparkles')}<span>Analyze it</span>${icon('down')}</button>${menu ? analyzeMenu(s.targets) : ''}</div>`
  )
}

function analyzeMenu(t: SendTargets | null): string {
  const why = !t ? 'Looking for your agent and your bots…' : (t.chat.error ?? `${t.chat.agent?.name} answers on this computer`)
  const lost = t?.unread ?? []
  return (
    '<div class="menu" role="group" aria-label="Who looks at the numbers" data-scroll="menu">' +
    `<button class="menu-item" data-action="analyze-chat"${t && !t.chat.error ? '' : ' disabled'}><b>New chat</b><span${t?.chat.error ? ' class="unread"' : ''}>${esc(why)}</span></button>` +
    (lost.length > 0 ? `<p class="unread">${esc(`${lost.join(' and ')} ${lost.length === 1 ? 'was not read, so its' : 'were not read, so their'} bots are not here.`)}</p>` : '') +
    (t?.servers ?? [])
      .map(
        ({ server, bots }) =>
          `<div role="group"${attr('aria-label', `Bots on ${server}`)}><h3>${esc(`Bots on ${server}`)}</h3>` +
          bots.map((bot) => `<button class="menu-item" data-action="analyze-bot"${attr('data-server', server)}${attr('data-name', bot)}>${esc(bot)}</button>`).join('') +
          '</div>'
      )
      .join('') +
    '</div>'
  )
}

const note = (cls: string, text: string) => `<div class="callout ${cls}" role="status">${esc(text)}</div>`

/** What came of a new chat, in words that never claim more than Orca said. */
function chatOutcome(s: AnalyzeState['send'], agent: string): string {
  if (!s || s.state === 'sending' || s.state === 'accepted') return ''
  if (s.state === 'failed') return note('danger', `No chat was started. ${s.error}`)
  if (s.state === 'unknown') return note('danger', `Orca did not say whether the chat started, so it may be running. Look for a new tab in ${s.where} before you start another. ${s.error}`)
  const at = `${agent} started in a new ${s.kind} in ${s.where}`
  const more = s.warning ? ` Orca adds: ${s.warning}` : ''
  if (s.prompt === 'missing') return note('warn', `${at}, but the prompt did not arrive. Close that tab and start another chat.${more}`)
  if (s.prompt === 'unknown') return note('warn', `${at}, but Orca could not confirm that the prompt arrived. Look there first.${more}`)
  return note('good', `${at}. The answer comes there, in its newest tab.${more}`)
}

/** What came of a message to a bot: a chat that took it is not a bot that read it. */
function botOutcome(s: AnalyzeState, { bot, server }: BotName): string {
  const { send, opened } = s
  if (!send || send.state === 'sending' || send.state === 'started') return ''
  if (send.state === 'failed') return note('danger', `Nothing was sent. ${send.error}`)
  const said =
    send.state === 'accepted'
      ? note('good', `The Home Chat of ${bot} took the message${send.queued ? ', and it waits there behind what the bot does now' : ''}. That does not mean that the bot has read it. The answer comes in that chat.`)
      : note('danger', `Orca did not say whether the message arrived, so it may have. Look in the Home Chat of ${bot} before you send it again. ${send.error}`)
  const look = `Look for ${bot} among the bots in Orca, on ${server}.`
  const after = !opened || opened.state === 'opening' ? '' : opened.state === 'asked' ? `Orca was asked to show it. If it does not, ${look.replace('Look', 'look')}` : `${opened.error} ${look}`
  return (
    `${said}<div class="analyze-after"><button class="btn" data-action="analyze-show-bot"${opened?.state === 'opening' ? ' disabled' : ''}>${esc(`Open ${bot}`)}${icon('open')}</button>` +
    `${after ? `<span class="meta" role="status">${esc(after)}</span>` : ''}</div>`
  )
}

/** Whether the message has to wait, before it is sent. */
function waiting({ home, send }: AnalyzeState, bot: string): string {
  if (send) return ''
  if (!home) return `<p class="goes" role="status">${esc(`Looking at the Home Chat of ${bot}…`)}</p>`
  if (!home.ok) return note('danger', `This cannot be sent. ${home.error}`)
  // Amber only where the bot waits for the user.
  if (home.busy === 'asks') return note('warn', `${bot} waits for an answer from you now, so the message waits behind that.`)
  if (home.busy === 'works') return note('calm', `${bot} is working now, so the message waits behind that work.`)
  return home.busy === 'no' ? '' : note('calm', `Orca does not say whether ${bot} is working now. If it is, the message waits behind that work.`)
}

/**
 * The preview: everything that goes out, and to whom. `period` is "these 7 days and the 7 days
 * before", `who` is "every bot" or the ones picked.
 */
export function analyzePreview(s: AnalyzeState, data: AnalysisData, of: { period: string; who: string }, open: boolean): string {
  const { to, send, targets } = s
  const agent = targets?.chat.agent
  if (s.step !== 'preview' || !targets || (to.kind === 'chat' && !agent)) return ''
  const toBot = to.kind === 'bot'
  const sending = send?.state === 'sending'
  const off = sending ? ' disabled' : ''
  // While it is being sent the preview stays, so that nobody misses what came of it.
  const head = `<div class="analyze-head"><h2>${esc(toBot ? `Analyze with ${to.bot} on ${to.server}` : 'Analyze in a new chat')}</h2><button class="quiet" data-action="analyze-close"${off}>Close</button></div>`
  const outcome = toBot ? botOutcome(s, to) : chatOutcome(send, agent?.name ?? '')
  if (send?.state === 'accepted' || (send?.state === 'started' && send.prompt === 'arrived')) return `<section class="analyze-card" tabindex="-1">${head}${outcome}</section>`
  const again = send?.state === 'started' || send?.state === 'unknown'
  const { bots, titles } = namesIn(data)
  const prompt = s.prompts[to.kind]
  const goes =
    `${toBot ? `${to.bot} on ${to.server}` : agent?.name} gets this prompt and the numbers of ${of.period}, for ${of.who}: ${plural(bots, 'bot name')}, ${plural(titles, 'item title')}, no message text.` +
    (toBot ? ' It comes into the Home Chat of the bot, as a message from you.' : '')
  const button = toBot ? (sending ? 'Sending…' : again ? `Send again to ${to.bot}` : `Send to ${to.bot}`) : sending ? 'Starting…' : again ? 'Start another chat' : 'Start the chat'
  return (
    `<section class="analyze-card" tabindex="-1" aria-busy="${sending}">${head}` +
    `<textarea data-field="analyze-prompt" data-scroll="prompt" aria-label="Prompt" rows="12" spellcheck="false"${sending ? ' readonly' : ''}>${esc(prompt)}</textarea>` +
    (prompt === PROMPTS[to.kind] ? '' : `<button class="quiet" data-action="analyze-reset"${off}>Use the original prompt</button>`) +
    `<p class="goes">${esc(goes)}</p>` +
    `<button class="quiet" data-action="fold"${attr('data-key', DATA_FOLD)} aria-expanded="${open}">${open ? 'Hide the numbers' : 'Show the numbers that go along'}${icon('down')}</button>` +
    (open ? `<pre data-scroll="data" tabindex="0" aria-label="The numbers that go along">${esc(dataText(data))}</pre>` : '') +
    (toBot
      ? waiting(s, to.bot)
      : `<label class="where"><span>Start it in</span><select data-field="analyze-workspace"${off}>${targets.chat.workspaces.map((w) => `<option${attr('value', w.id)}${w.id === s.workspace ? ' selected' : ''}>${esc(w.name)}</option>`).join('')}</select></label>` +
        `<label class="show"><input type="checkbox" data-field="analyze-show"${s.show ? ' checked' : ''}${off}> Go to the chat when it starts</label>`) +
    outcome +
    `<div class="analyze-send"><button class="btn strong" data-action="analyze-send"${sending || (toBot && !s.home?.ok) ? ' disabled' : ''}>${esc(button)}</button>` +
    `<span class="meta">${toBot ? "Uses the bot's agent and its tokens." : 'Uses your agent and its tokens.'}</span></div>` +
    '</section>'
  )
}

// The button and the waiting line share a row. The line never breaks or shrinks for it: where they
// do not both fit, the button goes under it and takes the whole width.
export const ANALYZE_CSS = `
.btn.strong { font-weight: 600; border-color: transparent; background: var(--orca-primary); color: var(--orca-primary-foreground, var(--orca-background)); }
.btn.strong:hover:not(:disabled) { background: color-mix(in srgb, var(--orca-primary) 88%, var(--orca-background)); }
.analyze { position: relative; flex: 1 0 auto; }
.analyze-open { display: flex; align-items: center; justify-content: center; gap: 7px; width: 100%; height: 34px; padding: 0 10px 0 12px; font-size: 13px; font-weight: 600; border-radius: 8px; border-color: color-mix(in srgb, var(--orca-foreground) 24%, transparent); background: transparent; color: var(--orca-foreground); white-space: nowrap; }
.analyze-open:not(.strong):hover { background: color-mix(in srgb, var(--orca-foreground) 8%, transparent); }
.analyze-open .icon.sparkles { width: 15px; height: 15px; }
.menu { position: absolute; z-index: 5; right: 0; top: calc(100% + 5px); width: 268px; max-height: 330px; box-sizing: border-box; overflow-y: auto; overscroll-behavior: contain; padding: 4px; border: 1px solid var(--orca-border); border-radius: 10px; background: var(--orca-popover, var(--orca-background)); color: var(--orca-popover-foreground, var(--orca-foreground)); box-shadow: 0 8px 24px rgb(0 0 0 / .28); }
.menu-item { display: grid; gap: 1px; width: 100%; padding: 6px 8px; font: inherit; text-align: left; border: 0; border-radius: 6px; background: none; color: inherit; cursor: pointer; overflow-wrap: anywhere; }
.menu-item:hover:not(:disabled) { background: var(--orca-accent); color: var(--orca-accent-foreground, var(--orca-foreground)); }
.menu-item:disabled { cursor: default; }
.bt .menu-item:focus-visible { outline-offset: -2px; }
.menu-item span, .metrics .menu h3 { font-size: 12px; color: color-mix(in srgb, var(--orca-muted-foreground) 78%, var(--orca-foreground)); }
.metrics .menu h3 { margin: 4px -4px 0; padding: 8px 12px 3px; font-weight: 500; border-top: 1px solid var(--bt-line); }
.menu .unread { font-size: 12px; color: color-mix(in srgb, #d97706 62%, var(--orca-foreground)); }
.metrics .menu p { padding: 4px 8px 6px; }
.analyze-card { display: grid; grid-template-columns: minmax(0, 1fr); justify-items: start; gap: 8px; padding: 10px 12px 12px; border: 1px solid color-mix(in srgb, var(--orca-foreground) 24%, transparent); border-radius: 12px; background: var(--orca-background); }
.metrics .lead + .analyze-card { margin-top: -12px; }
.analyze-card:focus { outline: none; }
.analyze-card > * { max-width: 100%; box-sizing: border-box; margin: 0; }
.analyze-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; width: 100%; }
.analyze-head h2 { min-width: 0; padding-top: 4px; font-size: 13px; overflow-wrap: anywhere; }
.analyze-card .quiet { margin-left: -6px; }
.analyze-head .quiet { flex: none; margin: 0 -6px 0 0; }
.analyze-card textarea, .analyze-card pre { width: 100%; padding: 8px 10px; border: 1px solid var(--orca-input); border-radius: 8px; color: var(--orca-foreground); background: var(--bt-raise); }
.analyze-card textarea { font: 12.5px/1.5 var(--orca-font-sans, system-ui, sans-serif); resize: vertical; min-height: 96px; }
.analyze-card textarea:focus-visible, .analyze-card pre:focus-visible, .analyze-card input:focus-visible { outline: 2px solid var(--orca-ring); outline-offset: 1px; }
.analyze-card pre { max-height: 220px; overflow: auto; font: 11px/1.5 var(--orca-font-mono, ui-monospace, Menlo, monospace); white-space: pre-wrap; overflow-wrap: anywhere; }
.analyze-card .goes { max-width: 62ch; font-size: 12.5px; }
.analyze-card .where { display: flex; align-items: center; gap: 8px; width: 100%; font-size: 12.5px; }
.analyze-card .where span { flex: none; }
.analyze-card .where select { flex: 0 1 auto; min-width: 0; height: 26px; font: inherit; color: var(--orca-foreground); background: var(--orca-background); border: 1px solid var(--orca-input); border-radius: var(--orca-radius, 6px); padding: 2px 4px; }
.analyze-card .show { display: flex; align-items: center; gap: 6px; font-size: 12.5px; }
.analyze-card .show input { margin: 0; }
.analyze-card .callout { width: 100%; overflow-wrap: anywhere; }
.callout.calm { background: color-mix(in srgb, var(--orca-foreground) 9%, transparent); }
.callout.good { background: color-mix(in srgb, #22c55e 14%, transparent); }
.analyze-send, .analyze-after { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.analyze-send .btn { min-height: 30px; padding: 4px 12px; }
.analyze-after .btn { display: inline-flex; align-items: center; gap: 6px; min-height: 28px; }
.analyze-send .btn, .analyze-after .btn { max-width: 100%; overflow-wrap: anywhere; }
.analyze-send .meta, .analyze-after .meta { font-size: 12px; }
@media (max-width: 400px) {
  .analyze { flex-basis: 100%; }
  .menu { left: 0; right: 0; width: auto; }
}
`
