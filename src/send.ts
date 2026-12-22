// What Bot Trace sends, for "Analyze it", and only when the user pressed the button that says so:
//   a new chat    `orca agent launch` starts the user's own agent the way a new agent tab does
//   to a bot      `orca agent send` puts the text into the bot's Home Chat, as a message the user
//                 types there would be: the bot sees it as the user's
// Orca's `agent.launch` for plugins would start the first, but it opens a terminal even for someone
// who uses chats, and tells nobody when the prompt does not arrive. Mail (`orca orchestration send`)
// is no way to a bot from here: it needs a terminal or a chat as its sender.
import { CliError, READ_COMMANDS, botsToRead, parse, type HostSpec, type Runner } from './cli'
import { BOT_ID } from './model'

/** Both answer once the chat has the text, which can take longer than a read. */
export const SEND_TIMEOUT_MS = 110_000
/** The longest text sent; the prompt and the data are about 14 000 characters. */
export const TEXT_MAX = 200_000
/** The workspaces to choose from: the ones used last. */
const WORKSPACES_SHOWN = 20

/** Reads: the agents, the workspaces a chat can start in, a bot's chats, and what a chat does now. */
export const TARGET_COMMANDS = {
  agents: ['agent', 'installed', '--json'],
  worktrees: READ_COMMANDS.worktrees,
  bots: READ_COMMANDS.bots,
  chats: ['bot', 'chats', '--json'],
  chat: ['agent', 'show', '--json']
} as const satisfies Record<string, readonly string[]>

export type Workspace = { id: string; name: string }
/** Who can get the numbers. */
export type SendTargets = {
  /** A new chat with the user's default agent; the first workspace is the one to propose. */
  chat: { agent: { id: string; name: string } | null; workspaces: Workspace[]; error: string | null }
  /** The bots with a Home Chat, by the server they live on. */
  servers: { server: string; bots: string[] }[]
  /** Servers whose bots could not be read: none of theirs is offered. */
  unread: string[]
}

/** A bot's Home Chat. `busy`: the bot works, or waits for the user, so a message waits behind that;
 * null when Orca did not say. */
export type HomeChat = { ok: true; chat: string; busy: 'works' | 'asks' | 'no' | null } | { ok: false; error: string }

const CHAT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null)
const rows = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((v) => v && typeof v === 'object') : [])
const said = (err: unknown) => (err instanceof Error ? err.message : String(err))
const on = (host: HostSpec) => (host.environment ? ['--environment', host.environment] : [])

/**
 * The user's own default agent, and the workspaces on this computer: the one they look at, then the
 * ones used last. A bot's home is not among them: an agent started there would be that bot.
 */
export async function chatTargets(run: Runner, focused: string | null): Promise<SendTargets['chat']> {
  try {
    const [agents, worktrees] = await Promise.all([
      run(TARGET_COMMANDS.agents).then((out) => rows(parse(out, 'agent installed').agents)),
      run(TARGET_COMMANDS.worktrees).then((out) => rows(parse(out, 'worktree ps').worktrees))
    ])
    const known = agents.flatMap((a) => (text(a.id) ? [{ id: text(a.id) as string, name: text(a.name) ?? (text(a.id) as string), default: a.default === true }] : []))
    const chosen = known.find((a) => a.default) ?? known[0]
    const found = worktrees
      .filter((w) => text(w.worktreeId) && w.hostId === 'local' && w.botHome !== true && w.isArchived !== true)
      .map((w) => {
        const id = text(w.worktreeId) as string
        const [name, repo] = [text(w.displayName) ?? id, text(w.repo)]
        return { id, name: repo && repo !== name ? `${name} (${repo})` : name, folder: (text(w.path) ?? id).split(/[\\/]/).pop() ?? '', at: Number(w.lastActivityAt) || 0 }
      })
      .sort((a, b) => Number(b.id === focused) - Number(a.id === focused) || b.at - a.at)
      .slice(0, WORKSPACES_SHOWN)
    const twice = (name: string) => found.filter((w) => w.name === name).length > 1
    const workspaces = found.map(({ id, name, folder }) => ({ id, name: twice(name) ? `${name}, ${folder}` : name }))
    const error = !chosen ? 'Orca finds no agent on this computer.' : workspaces.length === 0 ? 'This Orca has no workspace a chat could start in.' : null
    return { agent: chosen ? { id: chosen.id, name: chosen.name } : null, workspaces, error }
  } catch (err) {
    return { agent: null, workspaces: [], error: said(err) }
  }
}

/** The bots of one Orca that have a Home Chat, with the ids that open them. */
async function botsOf(run: Runner, host: HostSpec): Promise<{ name: string; id: string | null }[]> {
  const list = rows(parse(await run([...TARGET_COMMANDS.bots, ...on(host)]), 'bot list').bots)
  const own = new Set(botsToRead(list, host.environment === null))
  return list
    .filter((b) => own.has(b.name as string) && !(host.environment === null && b.server) && (b.chats as { home?: unknown } | undefined)?.home !== false)
    .map((b) => ({ name: b.name as string, id: typeof b.id === 'string' && BOT_ID.test(b.id) ? b.id : null }))
}

/** The chat a bot's owner talks to: open, and not a teammate's own Home with that bot. */
async function homeChatOf(run: Runner, host: HostSpec, bot: string): Promise<string | null> {
  const chats = rows(parse(await run([...TARGET_COMMANDS.chats, '--bot', bot, ...on(host)]), `bot chats (${bot})`).chats)
  const id = text(chats.find((c) => c.home === true && c.closed !== true && (c.homeOf ?? 'owner') === 'owner')?.id)
  return id && CHAT_ID.test(id) ? id : null
}

/** What a chat does now; null when its Orca does not say. */
async function busyNow(run: Runner, host: HostSpec, chat: string): Promise<'works' | 'asks' | 'no' | null> {
  try {
    const { places } = parse(await run([...TARGET_COMMANDS.chat, `--id=orca_session_id:${chat}`, ...on(host)]), 'agent show')
    if (!Array.isArray(places)) return null
    const states = rows(places).map((p) => p.state)
    if (states.includes('working')) return 'works'
    if (states.includes('blocked') || states.includes('waiting')) return 'asks'
    // A chat that is asleep has no place.
    return states.every((s) => s === 'done') ? 'no' : null
  } catch {
    return null
  }
}

export type SendAnswer =
  /** A new chat runs. `prompt`: whether the agent has it. `warning`: what Orca adds. */
  | { state: 'started'; kind: 'chat' | 'terminal'; prompt: 'arrived' | 'missing' | 'unknown'; warning: string | null }
  /** The bot's chat took the message; `queued`: behind what the bot does now. */
  | { state: 'accepted'; queued: boolean }
  /** Nothing was sent or started. */
  | { state: 'failed'; error: string }
  /** Orca did not say what happened: the chat may run, or have the message. */
  | { state: 'unknown'; error: string }

/**
 * Starts one chat, once: it never tries again. `--prompt=` in one argument, so that a text that
 * begins with a dash is no option; nothing goes through a shell.
 */
export async function startChat(run: Runner, to: { agent: string; workspace: string; show: boolean }, body: string): Promise<SendAnswer> {
  const worktree = to.workspace.startsWith('folder:') ? to.workspace : `id:${to.workspace}`
  let out: string
  try {
    out = await run(['agent', 'launch', '--agent', to.agent, '--worktree', worktree, `--prompt=${body}`, ...(to.show ? ['--focus'] : []), '--json'])
  } catch (err) {
    // A refusal with a name proves that nothing started, except the one that says it is not known.
    const nothing = err instanceof CliError && (!err.ran || (err.code !== null && err.code !== 'agent_session_operation_unknown'))
    return { state: nothing ? 'failed' : 'unknown', error: said(err) }
  }
  let result: Record<string, unknown>
  try {
    result = parse(out, 'agent launch')
  } catch (err) {
    return { state: 'unknown', error: said(err) }
  }
  const kind = (result.outcome as { kind?: unknown } | undefined)?.kind
  if (kind !== 'structured' && kind !== 'terminal') return { state: 'unknown', error: 'agent launch: the answer names no chat' }
  const sent = (result.prompt as { outcome?: unknown } | undefined)?.outcome
  return {
    state: 'started',
    kind: kind === 'structured' ? 'chat' : 'terminal',
    prompt: sent === 'journaled' || sent === 'handed-to-terminal' ? 'arrived' : sent === 'not-delivered' ? 'missing' : 'unknown',
    warning: text(result.warning)
  }
}

/** After these the message may have arrived; any other name is the refusal of the bot's own Orca. */
const MAY_HAVE_ARRIVED = ['runtime_timeout', 'runtime_unavailable', 'operation_unknown', 'runtime_error']

/**
 * Puts one message into a chat, behind what the bot does now, never into the middle of it (`--now`).
 * When the answer is lost it asks once more with the id of the same request: Orca then says what
 * became of it (`--retry-request`), and never sends it a second time.
 */
export async function sendToChat(run: Runner, host: HostSpec, chat: string, body: string): Promise<SendAnswer> {
  const args = ['agent', 'send', `--id=orca_session_id:${chat}`, `--text=${body}`, ...on(host), '--json']
  const attempt = async (more: readonly string[]): Promise<SendAnswer> => {
    const result = parse(await run([...args, ...more]), 'agent send')
    const delivery = (result.receipt as { delivery?: unknown } | undefined)?.delivery
    return result.status === 'accepted' ? { state: 'accepted', queued: delivery === 'admitted_queued' } : { state: 'unknown', error: 'agent send: the answer does not say whether the chat took it' }
  }
  try {
    return await attempt([])
  } catch (err) {
    // The advice for a terminal is no help here.
    const error = said(err).replace(/ Orchestration mutation request ID: \S+/, '').replace(/ The message may have been accepted\.[\s\S]*$/, '')
    if (!(err instanceof CliError)) return { state: 'unknown', error }
    const { code, data, ran } = err
    if (!ran || data.effectsApplied === false || data.requestSent === false || (code !== null && !MAY_HAVE_ARRIVED.includes(code))) return { state: 'failed', error }
    const request = text(data.orchestrationRequestId)
    if (!request) return { state: 'unknown', error }
    return attempt(['--retry-request', request]).catch((): SendAnswer => ({ state: 'unknown', error }))
  }
}

/** Where the text goes: a new chat, or the Home Chat the preview named. */
export type SendTo = { kind: 'chat'; agent: string; workspace: string; show: boolean } | { kind: 'bot'; server: string; bot: string; chat: string }
/** What the panel asks for. `id` names one press of the button. */
export type SendRequest = { id: string; to: SendTo; text: string }
export type BotName = { server: string; bot: string }
export type OpenBotAnswer = { ok: true } | { ok: false; error: string }

export type Sender = {
  targets(): Promise<SendTargets>
  /** The Home Chat of a bot the menu offered, and whether a message would have to wait. */
  homeChat(input: unknown): Promise<HomeChat>
  /** Sends what a press of the button asks for. The same `id` again gets the same answer and sends
   * nothing, so a double click sends once. */
  send(input: unknown): Promise<SendAnswer>
  /** Has Orca show a bot the menu offered. */
  open(input: unknown): Promise<OpenBotAnswer>
}

type OfferedBot = { host: HostSpec; id: string | null }
const keyOf = (b: BotName) => JSON.stringify([b.server, b.bot])
const object = (input: unknown) => (input && typeof input === 'object' ? input : {}) as Record<string, unknown>

/** The worker's part of Analyze it. It has no timer, and nothing calls `send` but the panel. */
export function sender(on: {
  /** Runs the reads, and what is sent; null: there is no CLI. */
  read: Runner | null
  send: Runner | null
  /** The Orcas Bot Trace reads, by the names the panel shows, and why the list may lack one. */
  hosts(run: Runner): Promise<{ hosts: readonly HostSpec[]; error: string | null }>
  /** The id of the workspace the user looks at. */
  focused(): Promise<string | null>
  /** Hands a bot's link to Orca. */
  openBot(id: string): Promise<void>
  log(line: string): void
}): Sender {
  let offered: SendTargets | null = null
  let bots = new Map<string, OfferedBot>()
  let running = false
  const answers = new Map<string, Promise<SendAnswer>>()
  const refuse = (error: string): SendAnswer => ({ state: 'failed', error })
  const noCli = 'Bot Trace cannot find the orca CLI on this machine.'

  async function targets(): Promise<SendTargets> {
    const { read } = on
    if (!read) return { chat: { agent: null, workspaces: [], error: noCli }, servers: [], unread: [] }
    const known = new Map<string, OfferedBot>()
    const unread: string[] = []
    const [chat, servers] = await Promise.all([
      on.focused().then((focused) => chatTargets(read, focused)),
      on.hosts(read).then(async ({ hosts, error }) => {
        const lists = await Promise.all(
          hosts.map(async (host) => {
            try {
              const list = await botsOf(read, host)
              for (const b of list) known.set(keyOf({ server: host.mac, bot: b.name }), { host, id: b.id })
              return { server: host.mac, bots: list.map((b) => b.name).sort((a, b) => a.localeCompare(b)) }
            } catch {
              unread.push(host.mac)
              return null
            }
          })
        )
        if (error) unread.push('The list of paired servers')
        return lists.filter((s) => s !== null).filter((s) => s.bots.length > 0)
      })
    ])
    bots = known
    offered = { chat, servers, unread }
    return offered
  }

  /** A bot the menu offered; after a restart of the worker the menu is read again. */
  async function offeredBot(input: unknown): Promise<(OfferedBot & { bot: string }) | null> {
    const { server, bot } = object(input)
    if (typeof server !== 'string' || typeof bot !== 'string') return null
    if (!offered) await targets()
    const found = bots.get(keyOf({ server, bot }))
    return found ? { ...found, bot } : null
  }

  async function homeChat(input: unknown): Promise<HomeChat> {
    const found = await offeredBot(input)
    if (!on.read || !found) return { ok: false, error: on.read ? 'Orca does not offer that bot now.' : noCli }
    try {
      const chat = await homeChatOf(on.read, found.host, found.bot)
      return chat ? { ok: true, chat, busy: await busyNow(on.read, found.host, chat) } : { ok: false, error: `${found.bot} has no open Home Chat.` }
    } catch (err) {
      return { ok: false, error: said(err) }
    }
  }

  async function toBot(send: Runner, to: Record<string, unknown>, body: string): Promise<SendAnswer> {
    const found = await offeredBot(to)
    if (!on.read || !found) return refuse('Orca does not offer that bot now.')
    // The chat the preview named must still be the bot's Home Chat: "start fresh" replaces it.
    let now: string | null
    try {
      now = await homeChatOf(on.read, found.host, found.bot)
    } catch (err) {
      return refuse(said(err))
    }
    if (!now || now !== to.chat) return refuse(`${found.bot} has another Home Chat now. Pick the bot again.`)
    return sendToChat(send, found.host, now, body)
  }

  async function toChat(send: Runner, to: Record<string, unknown>, body: string): Promise<SendAnswer> {
    const { agent, workspaces } = (offered ?? (await targets())).chat
    if (agent === null || agent.id !== to.agent) return refuse('Orca does not offer that agent now.')
    const workspace = workspaces.find((w) => w.id === to.workspace)
    if (!workspace) return refuse('Orca does not offer that workspace now.')
    return startChat(send, { agent: agent.id, workspace: workspace.id, show: to.show === true }, body)
  }

  return {
    targets,
    homeChat,
    send(input) {
      const r = object(input)
      const { id, text: body } = r
      const to = object(r.to)
      if (typeof id !== 'string' || !id || typeof body !== 'string' || (to.kind !== 'chat' && to.kind !== 'bot')) return Promise.resolve(refuse('The request is not complete.'))
      const known = answers.get(id)
      if (known) return known
      const { send } = on
      if (!send) return Promise.resolve(refuse(noCli))
      if (!body.trim() || body.length > TEXT_MAX) return Promise.resolve(refuse(body.trim() ? 'The prompt is too long.' : 'There is no prompt.'))
      if (running) return Promise.resolve(refuse('Another analysis is being sent now.'))
      running = true
      const answer = (to.kind === 'bot' ? toBot(send, to, body) : toChat(send, to, body))
        .then((a) => {
          on.log(`analyze, ${to.kind === 'bot' ? 'to a bot' : 'new chat'}: ${a.state}${'error' in a ? `: ${a.error}` : ''}`)
          return a
        })
        .finally(() => {
          running = false
        })
      answers.set(id, answer)
      return answer
    },
    async open(input) {
      const found = await offeredBot(input)
      if (!found) return { ok: false, error: 'Orca does not offer that bot now.' }
      if (!found.id) return { ok: false, error: `Bot Trace does not know the id of ${found.bot}.` }
      try {
        await on.openBot(found.id)
        return { ok: true }
      } catch (err) {
        return { ok: false, error: said(err) }
      }
    }
  }
}
