import dagre from '@dagrejs/dagre'
import type { LayoutInput } from '@/components/graph/layout'

export function computePositions(input: LayoutInput): Record<string, { x: number; y: number }> {
  const graph = new dagre.graphlib.Graph({ multigraph: true })
  graph.setGraph({ rankdir: 'LR', nodesep: 44, ranksep: 100, marginx: 32, marginy: 32 })
  graph.setDefaultEdgeLabel(() => ({}))
  for (const node of input.nodes) graph.setNode(node.id, { width: 210, height: 82 })
  const known = new Set(input.nodes.map(node => node.id))
  input.edges.forEach((edge, index) => { if (known.has(edge.source) && known.has(edge.target)) graph.setEdge(edge.source, edge.target, {}, String(index)) })
  dagre.layout(graph)
  return Object.fromEntries(input.nodes.map(node => { const point = graph.node(node.id); return [node.id, { x: point.x - 105, y: point.y - 41 }] }))
}

self.onmessage = (event: MessageEvent<LayoutInput>) => {
  try { self.postMessage({ positions: computePositions(event.data) }) } catch { self.postMessage({ error: 'Graph layout could not be calculated.' }) }
}
