// The pull requests that were merged and the commits in them, as the Metrics tab, now.json and Analyze it say
// them. They come from GitHub (github.ts asks for them), and only once the user has switched that on. Pure.
import type { Periods } from './metrics'
import type { Filters } from './snapshot'

/** `commits`: those of the pull requests with up to MOST_COMMITS; `prs` are all of them. */
export type Merged = { prs: number; commits: number }
/** What has more commits than this is a release or a sync between branches: it brings along commits that were counted
 * with the pull requests they came from. No branch tells such a one apart, as which of them is the main one differs. */
export const MOST_COMMITS = 250
/** Counted up to `at`. Null: a period that is not counted yet. */
export type MergedCounts = { at: number } & Record<Filters['window'], Periods<Merged> | null>
export type GitHubError = 'no-gh' | 'signed-out' | 'no-answer'
export type GitHubStatus = {
  /** The user has switched it on. */
  on: boolean
  /** GitHub is being asked now. */
  reading: boolean
  /** The last numbers, also when it could not be asked since. */
  counts: MergedCounts | null
  /** Why the last try brought nothing new. */
  error: GitHubError | null
}

/** Why there are no numbers, and what helps. */
export const GITHUB_WHY: Record<GitHubError, { why: string; hint: string }> = {
  'no-gh': { why: 'the command gh of GitHub is not on this computer', hint: 'Install it and sign in, and Bot Trace counts them.' },
  'signed-out': { why: 'the command gh is not signed in to GitHub on this computer', hint: 'Run "gh auth login" in a terminal, and Bot Trace counts them.' },
  'no-answer': { why: 'GitHub did not give a complete answer', hint: 'Bot Trace asks again after 15 minutes.' }
}
/** What the button starts, for before it is pressed: no approval of Orca asks for it. */
export const GITHUB_ASKS = 'If you count them, Bot Trace asks GitHub, with the login of gh on this computer, how many of your pull requests were merged and how many commits are in them, and sends nothing else.'
export const ALL_BOTS_ONLY = 'GitHub does not know which bot made a pull request, so these numbers are for all bots together only.'
export const PRS_WORDS = 'Pull requests merged are the ones of the account that gh is signed in with on the computer Bot Trace runs on, whoever worked on them, in every repository of GitHub.'
/** Whoever sees the number of commits sees this too. */
export const COMMITS_WORDS = `Commits are the ones in those merged pull requests, no others. A pull request with more than ${MOST_COMMITS} commits counts as a release or a sync that carries on work which is already counted, so its commits are left out. The number of commits says little about how much was done, as one pull request can have 1 or 45.`

/** What there is to say for a period. `filtered`: only one server or bot is asked for. */
export type MergedFor =
  | { kind: 'numbers'; at: number; merged: Periods<Merged>; error: GitHubError | null }
  | { kind: 'failed'; error: GitHubError }
  | { kind: 'unknown' | 'off' | 'filtered' | 'counting' }

export function mergedFor(status: GitHubStatus | null, window: Filters['window'], filtered: boolean): MergedFor {
  if (!status) return { kind: 'unknown' }
  if (!status.on) return { kind: 'off' }
  if (filtered) return { kind: 'filtered' }
  const merged = status.counts?.[window]
  if (status.counts && merged) return { kind: 'numbers', at: status.counts.at, merged, error: status.error }
  return status.error ? { kind: 'failed', error: status.error } : { kind: 'counting' }
}
