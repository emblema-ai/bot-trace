// The one thing Bot Trace starts: a new chat with the user's own agent, for "Analyze it", and only
// when the user pressed the button that says so. It runs `orca agent launch`, which starts the agent
// the way a new agent tab does and says whether the prompt arrived.
//
// Orca's `agent.launch` for plugins would do, but it opens a terminal even for someone who uses
// chats, and tells nobody when the prompt does not arrive. A bot cannot be written to from here:
// `orca orchestration send` takes mail only from a terminal or a chat, and a plugin has neither.
import { CliError, parse, type Runner } from './cli'

/** `orca agent launch` answers once the agent runs, which can take longer than a read. */
export const LAUNCH_TIMEOUT_MS = 110_000
/** The longest text sent; the prompt and the data are about 12 000 characters. */
export const TEXT_MAX = 200_000
/** The workspaces to choose from: the ones used last. */
const WORKSPACES_SHOWN = 20

/** Reads: which agents there are, and in which workspaces a chat can start. */
export const TARGET_COMMANDS = {
  agents: ['agent', 'installed', '--json'],
  worktrees: ['worktree', 'ps', '--json']
} as const satisfies Record<string, readonly string[]>

export type Workspace = { id: string; name: string }
/** Where a new chat can start. The first workspace is the one to propose. */
export type LaunchTargets = { agent: { id: string; name: string } | null; workspaces: Workspace[]; error: string | null }

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null)
const rows = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((v) => v && typeof v === 'object') : [])

/**
 * The user's own default agent, and the workspaces on this computer: the one they look at, then the
 * ones used last. A bot's home is not among them: an agent started there would be that bot.
 */
export async function launchTargets(run: Runner, focused: string | null): Promise<LaunchTargets> {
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
    return { agent: null, workspaces: [], error: err instanceof Error ? err.message : String(err) }
  }
}

export type LaunchAnswer =
  /** `prompt`: whether the agent has it. `warning`: what Orca adds. */
  | { state: 'started'; kind: 'chat' | 'terminal'; prompt: 'arrived' | 'missing' | 'unknown'; warning: string | null }
  /** Nothing was started. */
  | { state: 'failed'; error: string }
  /** Orca did not say what happened: the chat may run. */
  | { state: 'unknown'; error: string }

/**
 * Starts one chat, once: it never tries again. `--prompt=` in one argument, so that a text that
 * begins with a dash is no option; nothing goes through a shell.
 */
export async function launchChat(run: Runner, to: { agent: string; workspace: string; text: string; show: boolean }): Promise<LaunchAnswer> {
  const worktree = to.workspace.startsWith('folder:') ? to.workspace : `id:${to.workspace}`
  let out: string
  try {
    out = await run(['agent', 'launch', '--agent', to.agent, '--worktree', worktree, `--prompt=${to.text}`, ...(to.show ? ['--focus'] : []), '--json'])
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err)
    // A refusal with a name proves that nothing started, except the one that says it is not known.
    const nothing = err instanceof CliError && (!err.ran || (err.code !== null && err.code !== 'agent_session_operation_unknown'))
    return { state: nothing ? 'failed' : 'unknown', error }
  }
  let result: Record<string, unknown>
  try {
    result = parse(out, 'agent launch')
  } catch (err) {
    return { state: 'unknown', error: err instanceof Error ? err.message : String(err) }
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

/** What the panel asks for. `id` names one press of the button. */
export type LaunchRequest = { id: string; agent: string; workspace: string; text: string; show: boolean }

export type Launcher = {
  targets(): Promise<LaunchTargets>
  /** Starts the chat a press of the button asks for. The same `id` again gets the same answer and
   * starts nothing, so a double click starts one chat. */
  start(input: unknown): Promise<LaunchAnswer>
}

/** The worker's part of Analyze it. It has no timer, and nothing calls `start` but the panel. */
export function launcher(on: {
  /** Runs the reads, and the launch; null: there is no CLI. */
  read: Runner | null
  send: Runner | null
  /** The id of the workspace the user looks at. */
  focused(): Promise<string | null>
  log(line: string): void
}): Launcher {
  let offered: LaunchTargets | null = null
  let running = false
  const answers = new Map<string, Promise<LaunchAnswer>>()
  const refuse = (error: string): LaunchAnswer => ({ state: 'failed', error })

  async function targets(): Promise<LaunchTargets> {
    if (!on.read) return { agent: null, workspaces: [], error: 'Bot Trace cannot find the orca CLI on this machine.' }
    offered = await launchTargets(on.read, await on.focused())
    return offered
  }

  async function launch(send: Runner, r: LaunchRequest): Promise<LaunchAnswer> {
    // Only what the panel was offered: never a bot's home, or another agent.
    const { agent, workspaces } = offered ?? (await targets())
    if (agent?.id !== r.agent) return refuse('Orca does not offer that agent now.')
    if (!workspaces.some((w) => w.id === r.workspace)) return refuse('Orca does not offer that workspace now.')
    const answer = await launchChat(send, r)
    on.log(`analyze: ${answer.state}${answer.state === 'started' ? `, prompt ${answer.prompt}` : `: ${answer.error}`}`)
    return answer
  }

  return {
    targets,
    start(input) {
      const r = (input && typeof input === 'object' ? input : {}) as Record<keyof LaunchRequest, unknown>
      const { id, agent, workspace, text } = r
      if (typeof id !== 'string' || !id || typeof agent !== 'string' || typeof workspace !== 'string' || typeof text !== 'string') return Promise.resolve(refuse('The request is not complete.'))
      const known = answers.get(id)
      if (known) return known
      if (!on.send) return Promise.resolve(refuse('Bot Trace cannot find the orca CLI on this machine.'))
      if (!text.trim() || text.length > TEXT_MAX) return Promise.resolve(refuse(text.trim() ? 'The prompt is too long.' : 'There is no prompt.'))
      if (running) return Promise.resolve(refuse('Another analysis is being started now.'))
      running = true
      const answer = launch(on.send, { id, agent, workspace, text, show: r.show === true }).finally(() => {
        running = false
      })
      answers.set(id, answer)
      return answer
    }
  }
}
