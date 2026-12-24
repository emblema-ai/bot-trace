// The layouts of the Graph tab: their names, in the order of the menu, and how each is drawn. They
// all show the same graph, with the same marks, and the same groups for the panel's clicks
// (graph.ts); a layout only says where everything goes.
import { layoutCircle } from './circle'
import { graphSvg, layoutGraph, type DrawOptions, type Graph } from './graph'
import type { Ring } from './ring'

export const LAYOUTS = { graph: 'Graph', circle: 'Circle' } as const
export type LayoutName = keyof typeof LAYOUTS

export function isLayout(value: unknown): value is LayoutName {
  return typeof value === 'string' && Object.hasOwn(LAYOUTS, value)
}

/** `ring` is the order of the bots in the Circle, worked out only when that shows. */
export type LayoutInput = DrawOptions & { width: number; macs: readonly string[]; ring: () => Ring }

export function drawLayout(name: LayoutName, g: Graph, input: LayoutInput): string {
  const layout = name === 'circle' ? layoutCircle(g, input.width, input.ring()) : layoutGraph(g, input.width, input.macs)
  return graphSvg(g, layout, input)
}
