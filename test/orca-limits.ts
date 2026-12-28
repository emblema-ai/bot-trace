// What Orca (1.4.323) measures of whatever goes between a worker and a panel, counted as it counts: the bytes of a
// structured value, how deep it goes, and every object and list in it, empty ones too.
const encoder = new TextEncoder()

export function measure(value: unknown): { bytes: number; objects: number; depth: number } {
  const seen = new Set<object>()
  let bytes = 0
  let deepest = 0
  const add = (v: unknown, depth: number): void => {
    if (typeof v === 'string') bytes += encoder.encode(v).length
    else if (typeof v === 'number') bytes += 8
    else if (typeof v !== 'object' || v === null) bytes += 1
    else if (seen.has(v)) bytes += 8
    else {
      seen.add(v)
      deepest = Math.max(deepest, depth)
      if (Array.isArray(v)) bytes += 8 + 4 * v.length
      else for (const key of Object.keys(v)) bytes += 4 + encoder.encode(key).length
      for (const inner of Object.values(v)) add(inner, depth + 1)
    }
  }
  add(value, 1)
  return { bytes, objects: seen.size, depth: deepest }
}

/** Whether Orca lets it through; it says "answer has more than 10,000 objects" otherwise. */
export function fits(value: unknown, most = { bytes: 1_048_576, objects: 10_000, depth: 100 }): void {
  const is = measure(value)
  for (const what of ['objects', 'bytes', 'depth'] as const) if (is[what] > most[what]) throw new Error(`${is[what]} ${what}, and Orca takes at most ${most[what]}`)
}
