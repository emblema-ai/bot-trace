// The plugin's own log. Orca keeps its last 200 lines, in memory, and `orca plugin logs` prints them. The line of
// numbers for the other devices (told.ts) comes every 2 minutes, so it alone would push out everything else within 7
// hours. So the last other lines, which tell what went wrong, are written again before that, with their first time.
export const LOG = { orcaKeeps: 200, keep: 25, againAfter: 150 }

export function logKeeper(write: (line: string) => void, now: () => number) {
  let written = 0
  let kept: { at: number; line: string; written: number }[] = []
  const put = (line: string) => {
    write(line)
    return ++written
  }
  return {
    log(line: string): void {
      kept = [...kept, { at: now(), line, written: put(line) }].slice(-LOG.keep)
    },
    numbers(line: string): void {
      put(line)
      for (const k of kept) if (written - k.written >= LOG.againAfter) k.written = put(`again, first at ${new Date(k.at).toISOString().slice(0, 16).replace('T', ' ')} UTC: ${k.line}`)
    }
  }
}
