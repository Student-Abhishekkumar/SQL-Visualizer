import type { FlowGraph, FlowGraphEdge } from '../../types/flowGraph'

export interface FlowUpstreamPath {
  hasSelection: boolean
  nodeIds: ReadonlySet<string>
  edgeIds: ReadonlySet<string>
  orderedEdgeIds: readonly string[]
  edgeDepths: ReadonlyMap<string, number>
}

const EMPTY_PATHS = new WeakMap<FlowGraph, FlowUpstreamPath>()

export function emptyUpstreamPath(): FlowUpstreamPath {
  return {
    hasSelection: false,
    nodeIds: new Set(),
    edgeIds: new Set(),
    orderedEdgeIds: [],
    edgeDepths: new Map(),
  }
}

export function traceUpstreamPath(
  graph: FlowGraph,
  selectedNodeId: string | null,
): FlowUpstreamPath {
  if (selectedNodeId === null) return emptyUpstreamPath()

  const knownNodes = new Set(graph.nodes.map((node) => node.id))
  if (!knownNodes.has(selectedNodeId)) {
    let cached = EMPTY_PATHS.get(graph)
    if (cached === undefined) {
      cached = emptyUpstreamPath()
      EMPTY_PATHS.set(graph, cached)
    }
    return cached
  }

  const incoming = new Map<string, FlowGraphEdge[]>()
  for (const edge of graph.edges) {
    const bucket = incoming.get(edge.to)
    if (bucket === undefined) incoming.set(edge.to, [edge])
    else bucket.push(edge)
  }

  const nodeIds = new Set<string>([selectedNodeId])
  const edgeIds = new Set<string>()
  const orderedEdgeIds: string[] = []
  const edgeDepths = new Map<string, number>()

  let frontier: string[] = [selectedNodeId]
  let depth = 0
  while (frontier.length > 0) {
    depth += 1
    const next: string[] = []
    for (const nodeId of frontier) {
      for (const edge of incoming.get(nodeId) ?? []) {
        if (edgeIds.has(edge.id)) continue
        edgeIds.add(edge.id)
        orderedEdgeIds.push(edge.id)
        edgeDepths.set(edge.id, depth)
        if (!nodeIds.has(edge.from) && knownNodes.has(edge.from)) {
          nodeIds.add(edge.from)
          next.push(edge.from)
        }
      }
    }
    frontier = next
  }

  return { hasSelection: true, nodeIds, edgeIds, orderedEdgeIds, edgeDepths }
}
