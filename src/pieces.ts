// What grows with the mail, on its way from the worker to the panel. Orca counts every object and every list of an
// answer, empty ones too, and refuses the whole answer when there are too many or when it is too long. So the worker
// sends such a value as JSON text, which counts as one however much is in it, and cuts a long text into pieces that
// the panel asks for one after the other. Pure, shared by both.

/** Orca's limits (1.4.323) for what its worker answers a panel. */
export const ANSWER_MAX = { bytes: 1_048_576, objects: 10_000, depth: 100 }
/** ... and for anything a panel sends: what it asks the worker, and what it stores. */
export const PANEL_MESSAGE_MAX = 65_536
const PIECE_BYTES = 800_000
/** The longest text a panel sends, with room for what goes along. */
const TEXT_BYTES = 60_000
/** How many of the last values with more than one piece the worker keeps, for a panel that still asks for them. */
const KEPT = 4

/** The first piece of a value's JSON text, and how many there are. The others are asked for by `id`. */
export type Packed = { id: string; pieces: number; text: string }

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff

/** UTF-8 bytes of one UTF-16 unit once JSON.stringify has written it inside a string. */
function unitBytes(c: number): number {
  if (c === 0x22 || c === 0x5c) return 2 // \" and \\
  if (c < 0x20) return c === 8 || c === 9 || c === 10 || c === 12 || c === 13 ? 2 : 6 // \n, \u0001
  if (c < 0x80) return 1
  if (c < 0x800) return 2
  if (c >= 0xd800 && c <= 0xdfff) return 6 // a lone surrogate is written as \udXXX
  return 3
}

/** The text in pieces of at most so many bytes each, measured inside a JSON string: never less than the plain text
 * has. A cut never splits a surrogate pair. */
export function cut(text: string, most: number): string[] {
  const pieces: string[] = []
  let start = 0
  let bytes = 0
  for (let i = 0; i < text.length; ) {
    const pair = isHigh(text.charCodeAt(i)) && isLow(text.charCodeAt(i + 1))
    const cost = pair ? 4 : unitBytes(text.charCodeAt(i))
    if (bytes + cost > most) {
      pieces.push(text.slice(start, i))
      start = i
      bytes = 0
    }
    bytes += cost
    i += pair ? 2 : 1
  }
  pieces.push(text.slice(start))
  return pieces
}

const encoder = new TextEncoder()
/** The UTF-8 bytes of a value's JSON, and of that text inside a JSON string, as `cut` measures it. */
export const jsonBytes = (value: unknown): number => encoder.encode(JSON.stringify(value)).length
export const packedBytes = (value: unknown): number => jsonBytes(JSON.stringify(value)) - 2

/** Whether Orca takes this text from the panel. */
export const canSend = (text: string): boolean => jsonBytes(text) <= TEXT_BYTES

export type Packer = {
  /** A long value is packed once, also when it is asked for again. `part`: what of it is sent. */
  pack<T extends object>(value: T, part?: (value: T) => T): Packed
  /** Null: it is not kept any more. */
  piece(input: unknown): string | null
}

/** The worker's side. */
export function packer(pieceBytes = PIECE_BYTES): Packer {
  let kept: { value: object; id: string; pieces: string[] }[] = []
  return {
    pack(value, part = (all) => all) {
      let found = kept.find((k) => k.value === value)
      if (!found) {
        found = { value, id: crypto.randomUUID(), pieces: cut(JSON.stringify(part(value)), pieceBytes) }
        if (found.pieces.length > 1) kept = [found, ...kept].slice(0, KEPT)
      }
      return { id: found.id, pieces: found.pieces.length, text: found.pieces[0] }
    },
    piece(input) {
      const { id, index } = (input ?? {}) as { id?: unknown; index?: unknown }
      return typeof index === 'number' ? (kept.find((k) => k.id === id)?.pieces[index] ?? null) : null
    }
  }
}

/** The panel's side: the value again. Its shape is not checked here. */
export async function unpack(packed: Packed, piece: (of: { id: string; index: number }) => Promise<string | null>): Promise<unknown> {
  let text = packed.text
  for (let index = 1; index < packed.pieces; index++) {
    const next = await piece({ id: packed.id, index })
    if (next === null) throw new Error('Bot Trace read newer mail while this was on its way. Press Refresh.')
    text += next
  }
  return JSON.parse(text)
}
