// That a device has the same colour on every device, whoever lists it, under whatever name and in whatever order.
import { assert, test } from 'orca/testing'
import { orca, reading } from '../test/workers'
import { HOST_COLORS, colorsOf, deviceColors } from './device-colors'
import { normalizeSnapshot, toSnapshot } from './snapshot'

/** Made-up ids of installations, as Orca writes them. */
const id = (n: number) => `${String(n * 7919).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`
const ids = (n: number) => Array.from({ length: n }, (_, i) => id(i + 1))

test('the colour of a device is the same on each of them, though each lists itself first and may call it by another name', () => {
  const at = Date.parse('2026-12-14T16:00:00Z')
  const devices = [['Laptop', id(1)], ['Build Box', id(2)], ['Spare Box', id(3)], ['Attic Box', id(4)]] as const
  /** What Bot Trace on this one has: itself first, then the others, by its own names. */
  const on = (self: number, nameOf: (name: string) => string) => {
    const order = [devices[self], ...devices.filter((_, i) => i !== self).reverse()]
    const { model } = reading(order.map(([name, installation], i) => orca(nameOf(name), [], { local: i === 0, installation })), at)
    const snap = normalizeSnapshot(JSON.parse(JSON.stringify(toSnapshot(model, at))))!
    return devices.map(([name]) => colorsOf(snap).get(nameOf(name)))
  }
  const first = on(0, (n) => n)
  assert.equal(new Set(first).size, 4, 'four devices, four colours')
  for (const self of [1, 2, 3]) assert.deepEqual(on(self, (n) => `${n} of mine`), first)
})

test('no two have the same colour while there are enough, and any further one is grey', () => {
  for (let n = 1; n <= HOST_COLORS; n++) {
    const colors = [...deviceColors(ids(n)).values()]
    assert.equal(new Set(colors).size, n)
    assert.ok(colors.every((c) => c >= 0 && c < HOST_COLORS))
  }
  const nine = [...deviceColors(ids(9)).values()]
  assert.deepEqual([nine.length, nine.filter((c) => c === HOST_COLORS).length, new Set(nine).size], [9, 3, HOST_COLORS + 1])
  assert.equal(deviceColors([]).size, 0)
})

test('one device more takes the colour of no other, unless two of them would have the same', () => {
  for (let n = 2; n <= HOST_COLORS; n++) {
    const all = deviceColors(ids(n))
    const own = new Map(ids(n).map((x) => [x, deviceColors([x]).get(x)!]))
    for (const [x, color] of all) if ([...own.values()].filter((c) => c === own.get(x)).length === 1) assert.equal(color, own.get(x), x)
  }
})

test('an Orca that does not say its id goes by its name, and a list from before 0.25.1 by the places in it', () => {
  const at = Date.parse('2026-12-14T16:00:00Z')
  const { model } = reading([orca('Laptop', []), orca('Build Box', [])], at)
  const snap = toSnapshot(model, at)
  assert.deepEqual([...colorsOf(snap)], [...deviceColors(['Laptop', 'Build Box'])].sort((a, b) => snap.macs.indexOf(a[0]) - snap.macs.indexOf(b[0])))
  const old = JSON.parse(JSON.stringify(snap))
  for (const h of old.hosts) delete h.color
  assert.deepEqual([...colorsOf(normalizeSnapshot(old)!).values()], [0, 1])
})
