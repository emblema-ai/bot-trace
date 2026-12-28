// What the worker answers, put together again as the panel does it.
import type { TestWorker } from 'orca/testing'
import { normalizeMetrics, type MetricsData } from '../src/metrics'
import type { TraceDetail } from '../src/model'
import { unpack, type Packed } from '../src/pieces'
import type { ListAnswer } from '../src/protocol'
import type { Snapshot } from '../src/snapshot'

export const whole = (w: TestWorker, packed: Packed): Promise<unknown> => unpack(packed, (of) => w.request('answer.piece', of))

/** The list. Its snapshot is as it came: the panel checks it with `normalizeSnapshot`. */
export async function readList(w: TestWorker, ask: 'trace.list' | 'trace.refresh' = 'trace.list'): Promise<ListAnswer> {
  const { snapshot, ...rest } = await w.request(ask)
  return { ...rest, snapshot: snapshot && ((await whole(w, snapshot)) as Snapshot) }
}

export async function readDetail(w: TestWorker, id: string): Promise<TraceDetail | null> {
  const packed = await w.request('trace.detail', { id })
  return packed && ((await whole(w, packed)) as TraceDetail)
}

export async function readNumbers(w: TestWorker): Promise<MetricsData | null> {
  const packed = await w.request('metrics.data')
  return packed && normalizeMetrics(await whole(w, packed))
}
