// The HTML of "Analyze it" on the Metrics tab: a button beside the filters, the menu it opens, and
// the preview where the user reads and edits the prompt before one button starts the chat. Pure
// functions; src/panel.ts keeps the state. Nothing here sends anything.
import { ANALYZE_PROMPT, dataText, namesIn, type AnalysisData } from './analyze'
import { esc } from './graph'
import type { LaunchAnswer, LaunchTargets } from './launch'
import { attr, icon, plural } from './parts'

/** What a press of the button did, with where the chat went and who got it. */
export type SendState = null | { state: 'sending' } | (LaunchAnswer & { where: string; agent: string })

export type AnalyzeState = {
  step: 'shut' | 'menu' | 'preview'
  /** Null while Orca is asked. */
  targets: LaunchTargets | null
  /** The id of the workspace the chat starts in. */
  workspace: string | null
  /** The prompt as the user left it. */
  prompt: string
  /** Show the chat when it starts. */
  show: boolean
  send: SendState
  copied: 'yes' | 'no' | null
}

export const NO_ANALYSIS: AnalyzeState = { step: 'shut', targets: null, workspace: null, prompt: ANALYZE_PROMPT, show: false, send: null, copied: null }

/** The part that shows the data opens by this key, like the parts of the tab. */
export const DATA_FOLD = 'analyze data'

export function analyzeButton(s: AnalyzeState): string {
  const menu = s.step === 'menu'
  return `<div class="analyze"><button class="btn analyze-open" data-action="analyze" aria-expanded="${menu}" title="Ask your own agent what these numbers say">Analyze it${icon('down')}</button>${menu ? analyzeMenu(s.targets) : ''}</div>`
}

function analyzeMenu(t: LaunchTargets | null): string {
  const why = !t ? 'Looking for your agent…' : (t.error ?? `${t.agent?.name} answers on this computer`)
  return (
    '<div class="menu" role="group" aria-label="Who looks at the numbers">' +
    `<button class="menu-item" data-action="analyze-chat"${t && !t.error ? '' : ' disabled'}><b>New chat</b><span${t?.error ? ' class="unread"' : ''}>${esc(why)}</span></button>` +
    '<p>Not for bots yet: Orca takes no mail for a bot from a plugin. You can copy the text in the next step and give it to a bot yourself.</p>' +
    '</div>'
  )
}

/** What went out, or did not, in words that never claim more than Orca said. */
function outcome(s: AnalyzeState['send']): string {
  if (!s || s.state === 'sending') return ''
  const note = (cls: string, text: string) => `<div class="callout ${cls}" role="status">${esc(text)}</div>`
  if (s.state === 'failed') return note('danger', `No chat was started. ${s.error}`)
  if (s.state === 'unknown') return note('danger', `Orca did not say whether the chat started, so it may be running. Look for a new tab in ${s.where} before you start another. ${s.error}`)
  const at = `${s.agent} started in a new ${s.kind} in ${s.where}`
  const more = s.warning ? ` Orca adds: ${s.warning}` : ''
  if (s.prompt === 'missing') return note('warn', `${at}, but the prompt did not arrive. Copy it and paste it there.${more}`)
  if (s.prompt === 'unknown') return note('warn', `${at}, but Orca could not confirm that the prompt arrived. Look there first.${more}`)
  return note('good', `${at}. The answer comes there, in its newest tab.${more}`)
}

/**
 * The preview: everything that goes out, and where. `period` is "these 7 days and the 7 days
 * before", `who` is "every bot" or the ones picked.
 */
export function analyzePreview(s: AnalyzeState, data: AnalysisData, of: { period: string; who: string }, open: boolean): string {
  const t = s.targets
  if (s.step !== 'preview' || !t?.agent) return ''
  const done = s.send?.state === 'started' && s.send.prompt === 'arrived'
  const sending = s.send?.state === 'sending'
  const off = sending ? ' disabled' : ''
  // While it is being sent the preview stays, so that nobody misses what came of it.
  const head = `<div class="analyze-head"><h2>Analyze in a new chat</h2><button class="quiet" data-action="analyze-close"${off}>Close</button></div>`
  if (done) return `<section class="analyze-card" tabindex="-1">${head}${outcome(s.send)}</section>`
  const again = s.send?.state === 'started' || s.send?.state === 'unknown'
  const { bots, titles } = namesIn(data)
  const goes = `${t.agent.name} gets this prompt and the numbers of ${of.period}, for ${of.who}: ${plural(bots, 'bot name')}, ${plural(titles, 'item title')}, no message text.`
  return (
    `<section class="analyze-card" tabindex="-1" aria-busy="${sending}">${head}` +
    `<textarea data-field="analyze-prompt" data-scroll="prompt" aria-label="Prompt" rows="12" spellcheck="false"${sending ? ' readonly' : ''}>${esc(s.prompt)}</textarea>` +
    (s.prompt === ANALYZE_PROMPT ? '' : `<button class="quiet" data-action="analyze-reset"${off}>Use the original prompt</button>`) +
    `<p class="goes">${esc(goes)}</p>` +
    `<button class="quiet" data-action="fold"${attr('data-key', DATA_FOLD)} aria-expanded="${open}">${open ? 'Hide the numbers' : 'Show the numbers that go along'}${icon('down')}</button>` +
    (open ? `<pre data-scroll="data" tabindex="0" aria-label="The numbers that go along">${esc(dataText(data))}</pre>` : '') +
    `<label class="where"><span>Start it in</span><select data-field="analyze-workspace"${off}>${t.workspaces.map((w) => `<option${attr('value', w.id)}${w.id === s.workspace ? ' selected' : ''}>${esc(w.name)}</option>`).join('')}</select></label>` +
    `<label class="show"><input type="checkbox" data-field="analyze-show"${s.show ? ' checked' : ''}${off}> Go to the chat when it starts</label>` +
    outcome(s.send) +
    `<div class="analyze-send"><button class="btn send" data-action="analyze-send"${off}>${sending ? 'Starting…' : again ? 'Start another chat' : 'Start the chat'}</button>` +
    `<button class="btn" data-action="analyze-copy">${s.copied === 'yes' ? 'Copied' : 'Copy'}</button>` +
    `<span class="meta">${s.copied === 'no' ? 'This panel may not copy. Select the text instead.' : 'Uses your agent and its tokens.'}</span></div>` +
    '</section>'
  )
}

export const ANALYZE_CSS = `
.analyze { position: relative; flex: none; }
.analyze-open { display: inline-flex; align-items: center; gap: 4px; height: 26px; padding: 0 6px 0 10px; background: transparent; color: var(--orca-foreground); white-space: nowrap; }
.analyze-open:hover, .analyze-open[aria-expanded="true"] { background: var(--orca-accent); color: var(--orca-accent-foreground, var(--orca-foreground)); }
.menu { position: absolute; z-index: 5; right: 0; top: calc(100% + 4px); width: 268px; padding: 4px; border: 1px solid var(--orca-border); border-radius: 10px; background: var(--orca-popover, var(--orca-background)); color: var(--orca-popover-foreground, var(--orca-foreground)); box-shadow: 0 8px 24px rgb(0 0 0 / .28); }
.menu-item { display: grid; gap: 1px; width: 100%; padding: 7px 8px; font: inherit; text-align: left; border: 0; border-radius: 6px; background: none; color: inherit; cursor: pointer; }
.menu-item:hover:not(:disabled) { background: var(--orca-accent); color: var(--orca-accent-foreground, var(--orca-foreground)); }
.menu-item:disabled { cursor: default; }
.menu-item span, .menu p { font-size: 12px; color: color-mix(in srgb, var(--orca-muted-foreground) 78%, var(--orca-foreground)); }
.menu .unread { color: color-mix(in srgb, #d97706 62%, var(--orca-foreground)); }
.menu p { margin: 4px 0 0; padding: 8px 8px 5px; border-top: 1px solid var(--bt-line); }
.analyze-card { display: grid; grid-template-columns: minmax(0, 1fr); justify-items: start; gap: 8px; margin: 10px 0 4px; padding: 10px 12px 12px; border: 1px solid var(--orca-border); border-radius: 12px; background: var(--orca-background); }
.analyze-card:focus { outline: none; }
.analyze-card > * { max-width: 100%; box-sizing: border-box; margin: 0; }
.analyze-head { display: flex; align-items: center; justify-content: space-between; width: 100%; }
.analyze-head h2 { margin: 0; font-size: 13px; }
.analyze-card .quiet { margin-left: -6px; }
.analyze-head .quiet { margin: 0 -6px 0 0; }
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
.analyze-card .callout { width: 100%; }
.callout.good { background: color-mix(in srgb, #22c55e 14%, transparent); }
.analyze-send { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.analyze-send .btn { height: 28px; padding: 0 12px; }
.analyze-send .send { font-weight: 600; border-color: transparent; background: var(--orca-primary); color: var(--orca-primary-foreground, var(--orca-background)); }
.analyze-send .meta { font-size: 12px; }
@media (max-width: 400px) {
  .filters:has(.analyze) { flex-wrap: wrap; }
  .filters .analyze { width: 100%; }
  .menu { left: 0; right: auto; }
}
`
