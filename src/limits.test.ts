// Orca refuses an answer to the panel with more than 10,000 objects and lists, or of more than 1 MiB. Up to 0.18.0
// the list went as it is, so with enough mail the panel stopped on its last picture. This file only uses what 0.18.0
// has too, so that it can be run there and fail.
import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import { MUCH_NOW, muchMail, readingsBefore } from '../test/much-mail'
import { fits, measure } from '../test/orca-limits'
import type { Snapshot } from './snapshot'
import { packSnapshot } from './store'
import * as main from './worker'

let worker: TestWorker | undefined
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  main.configure({})
})

test('Orca takes the list with over 5,000 traces, over 5,000 messages between bots and 5 hours of readings of 4 servers', async () => {
  main.configure({ runner: muchMail(), now: () => MUCH_NOW, timer: false })
  worker = await mountWorker(main, { host: mockHost({ storage: JSON.parse(JSON.stringify(Object.fromEntries(packSnapshot(readingsBefore() as unknown as Snapshot)))) }) })
  await main.runDuePass()
  const answer = await worker.request('trace.list')
  fits(answer)
  assert.ok(measure(answer).objects < 100, `${measure(answer).objects} objects and lists`)
})
