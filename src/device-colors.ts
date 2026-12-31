// Which colour a device has. Every device that runs Bot Trace has its own list of the others, with itself first, so the
// place in that list is another one on each. Orca gives each of its installations an id that all of them see, so the
// colour goes by that. Pure.

/** Devices with a colour of their own (`mac-0` ... in the styles); any further one is grey. */
export const HOST_COLORS = 6

/** The same number for the same text, on every computer (FNV-1a). */
function numberOf(text: string): number {
  let n = 0x811c9dc5
  for (const byte of new TextEncoder().encode(text)) n = Math.imul(n ^ byte, 0x01000193) >>> 0
  return n
}

/**
 * The colour of each id. Two devices that know the same ones give each the same colour, in whatever order they list them.
 * Where one knows a device more, only a colour that two of them would have can differ: each has the one of its number, and of
 * two with the same, the first by its id keeps it and the other gets the next that is free.
 */
export function deviceColors(ids: readonly string[]): Map<string, number> {
  const out = new Map<string, number>()
  const free = new Set(Array.from({ length: HOST_COLORS }, (_, i) => i))
  const take = (id: string, color: number) => {
    if (free.delete(color)) out.set(id, color)
  }
  const sorted = [...new Set(ids)].sort()
  for (const id of sorted) take(id, numberOf(id) % HOST_COLORS)
  for (const id of sorted) {
    if (out.has(id)) continue
    const own = numberOf(id) % HOST_COLORS
    const next = [...free].sort((a, b) => ((a - own + HOST_COLORS) % HOST_COLORS) - ((b - own + HOST_COLORS) % HOST_COLORS))[0]
    if (next === undefined) out.set(id, HOST_COLORS)
    else take(id, next)
  }
  return out
}

/** The colours of the devices of a picture, by name. */
export const colorsOf = (snap: { macs: readonly string[]; hosts: readonly { mac: string; color: number }[] }): ReadonlyMap<string, number> =>
  new Map(snap.macs.map((mac, i) => [mac, snap.hosts.find((h) => h.mac === mac)?.color ?? Math.min(i, HOST_COLORS)]))
