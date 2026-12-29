// What only this computer itself can tell, as Node has it of no other and Orca reports it of none: how busy its
// processors really were, and when it was started.
// How busy: the part of their time in which they did not idle, from the counters of each core that Node gives. The difference between two readings is the average of all the time between
// them, so it misses no peak and costs nothing.
import { cpus, uptime } from 'node:os'

/** Of each core, how long it worked and how long it idled since the computer started, in ms. */
export type Cores = readonly { worked: number; idle: number }[]
/** What they said at one time. */
export type Counted = { at: number; cores: Cores }

/** The counters and the clock may differ by this part. They stand still while the computer sleeps. */
const APART = 0.1

/** Null where Node cannot tell. */
export function coresNow(read: typeof cpus = cpus): Cores | null {
  try {
    const cores = read().map(({ times: t }) => ({ worked: t.user + t.nice + t.sys + t.irq, idle: t.idle }))
    return cores.length > 0 ? cores : null
  } catch {
    return null
  }
}

/** When this computer was started, the time it slept since then included. Null where Node cannot tell. */
export function startedAt(now: number, read: typeof uptime = uptime): number | null {
  try {
    const seconds = read()
    return seconds > 0 ? now - Math.round(seconds * 1000) : null
  } catch {
    return null
  }
}

/** The part of the time from `before` to `after` in which the cores worked, all of them together. Null: not known,
 * as there is no reading before, or one longer ago than `most`, the computer slept, or a counter or the clock went
 * back. */
export function busyBetween(before: Counted | null, after: Counted | null, most: number): number | null {
  if (!before || !after || before.cores.length !== after.cores.length) return null
  const clock = after.at - before.at
  if (clock > most) return null
  const parts = after.cores.map((core, i) => ({ worked: core.worked - before.cores[i].worked, idle: core.idle - before.cores[i].idle }))
  if (!parts.every((p) => p.worked >= 0 && p.idle >= 0)) return null
  const worked = parts.reduce((sum, p) => sum + p.worked, 0)
  const all = parts.reduce((sum, p) => sum + p.idle, worked)
  return Math.abs(all / parts.length / clock - 1) <= APART ? worked / all : null
}
