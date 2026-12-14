# Bot Trace

An [Orca](https://www.onorca.dev) plugin that shows the work between your Orca bots and their
workers, on this Orca and on every paired Orca server it has saved. It answers three questions:

- **What waits on you?** Every item a bot put in **Needs you**, with its whole question.
- **Which workers are stuck, and why?** A permission prompt, a usage limit, an error, a worker that
  stopped without reporting, mail that did not arrive, or a worker that says it is blocked.
- **Who has the ball?** For each piece of bot work, who was handed it last, and since when.

It only reads. The one thing it does that is not a read is **Open item**, a button that asks Orca to
show an item in its bot's Home tab. It uses no LLM, no API key and no network service: everything it
shows comes from the `orca` CLI on your machine.

## What you see

A sidebar panel, **Bot Trace**, with two tabs:

- **Graph**: your bots as a ring around **You**. Arrows are handoffs and questions between bots
  (thicker for more); dashed arrows point at You for items in Needs you. Badges count those items,
  a red ring marks a bot with a stuck worker, green dots are live workers. Click a bot for its items,
  stuck and live workers and its work; click an arrow for the messages between two bots.
- **Who has the ball**: the stuck workers, the items waiting on you, and every piece of work of the
  last 24 hours or 7 days by state (Stuck, Waiting on you, Moving, Done, Quiet).

Click any piece of work to see it as a swimlane: one column per bot, chat or worker, one row per
message, with who holds it now. Filters pick the server, the bot and the period.

A status bar item reads, for example, `Bots: 10 need you · 1 stuck`; pressing it reads everything
again.

## What it asks for, and why

Bot Trace runs code (a worker) on your machine, so Orca asks you to approve it when you install it.
It asks for:

| Access | Why |
| --- | --- |
| `trusted-worker` | Orca's plugin API has no way to read orchestration mail, runs, bots or items, so the worker runs the `orca` CLI itself. |
| `agent:read` | To read the new mail soon after an agent changes status, while the panel shows. |
| `workspace:read` | To show permission prompts Orca shows right now, even when no worker mailed about them. |
| `storage:own` | To keep the last list it showed, so the panel opens at once, and the panel's filters. |
| `settings:own` | To read its own settings: which Orcas to read. |

### The commands it runs

Only these read commands, on this Orca and, with `--environment <id>`, on each paired server
(`src/cli.ts`, `READ_COMMANDS`):

| Command | Used for |
| --- | --- |
| `orca environment list --json` | the paired servers this Orca has saved |
| `orca orchestration inbox --json --full --limit 3000` | the mail, read whole |
| `orca orchestration inbox --json --full --limit 200` | the newest mail, merged into the mail held |
| `orca orchestration run-list --json --full --limit 100` | run objectives (up to 3 pages) |
| `orca orchestration worker-list --json --limit 100` | which worker works in which workspace, and which are live (up to 3 pages) |
| `orca worktree ps --json` | which workspace and chat belongs to which bot |
| `orca bot list --json` | the bots on each Orca |
| `orca bot item list --status needs-you --json --limit 100 --bot <name>` | the items in Needs you, one bot at a time |

For **Open item** it hands Orca's own link, `orca://bot/<bot-id>?botItem=<number>`, to macOS
`open` (no shell), and Orca shows the item. That button needs macOS; everything else works wherever
the `orca` CLI runs.

It never sends mail, answers prompts, or changes items, bots, terminals or workspaces. It stores
the list it last showed: subjects, item titles and questions, and for stuck workers a short reason
(an error message, or the command a permission prompt asks about). It never stores message bodies.

## Settings

Under Settings → Plugins → Bot Trace:

| Setting | Default | What it does |
| --- | --- | --- |
| Read this Orca | on | Read the Orca the plugin runs in. |
| Read paired servers | on | Also read every paired server `orca environment list` names. |
| Servers to skip | empty | Servers never to read: one per line (or comma-separated), by name or id. |

The list of servers is read again every 10 minutes, on Refresh, and at the next read after a setting
changes. A server that cannot be reached shows a warning; the others still show.

## How often it reads

| Pass | When | What it reads, on each Orca |
| --- | --- | --- |
| full | at start, then every 10 minutes | the server list, the whole inbox, worktrees, runs, workers, bots, items |
| slow | each minute while the panel shows, and on Refresh | the newest 200 messages, worktrees, runs, workers, bots, items |
| fast | after an agent changes status while the panel shows, at most every 10 s | the newest 200 messages |
| counts | each minute while the panel is closed | the newest 200 messages, and every 3 minutes the items |

Item reads are one CLI call per bot, so with many bots they are most of the calls. With the panel
closed, the status bar's Needs you count can be up to 3 minutes old. The storage key `stats` counts
the calls and passes since the worker started.

## How it decides

Mail is grouped into pieces of work: all the mail of one worker, reply threads, and mail whose
subjects name the same item, pull request, request number or release (`item 41`, `PR #120`,
`Request 7`, `v2.4.0`). The **holder** is whoever got the latest handoff, question, escalation or
done report, or a reply that answers one. A run's mailbox counts as the bot chat that briefs the
run's workers.

- **Stuck**: a worker mailed that it waits on a permission prompt, hit its usage limit, stopped
  without reporting or on an error, lost mail, or is blocked; or Orca shows a prompt now. It clears
  once later mail from or to that worker, or its coordinator's reply, shows it moved on.
- **Waiting on you**: its mail names an item that is in Needs you now.
- **Moving**: mail in the last 6 hours. **Done**: it ended with a worker's done report over an hour
  ago. **Quiet**: no mail for 6 hours.

This is a heuristic. Two features that name the same pull request merge into one; workers on one
feature that never name its item or pull request stay apart; an item whose number no mail names
shows in the lists and on the graph but on no piece of work. Item numbers count per Orca, so item 41
on one server is not item 41 on another. Each Orca's name comes from `orca environment list`; this
Orca takes the name its servers' mail gives it, or "This Orca".

## Install

```sh
orca plugin install emblema-ai/bot-trace --json
```

The first run stops with `approval_required`: it lists the access above and the exact command to
approve it. The approval is bound to this version, its files and its access; an update that asks
for more asks again.

## Develop

```sh
orca plugin types . --json     # writes the typings to .orca/types (git-ignored)
orca plugin test . --json      # model, CLI, worker, graph, store and panel view tests
orca plugin check . --json     # validates the plugin and runs its worker on a stand-in host
npx tsc -p .                   # type-check
```

The tests run on made-up data in `test/fixtures/sample.ts`: a paired server called "Build Box"
with eight bots, and this Orca, which Build Box calls "Laptop", with three. `test/live-size.ts`
makes up two inboxes full at 3000 messages each, with long subjects in many scripts, and the store
tests check that every stored value stays under Orca's 256 KiB cap.

The listing images in `media/` show the demo in `test/demo.ts`: the same made-up data, trimmed to
nine bots, five items in Needs you and one stuck worker. Orca drew them with `orca plugin shot`,
from the panel's own `src/view.ts` and in Orca's dark theme.

## License

MIT, see [LICENSE](LICENSE).
