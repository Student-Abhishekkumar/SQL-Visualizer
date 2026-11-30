import { memo, useMemo } from 'react'
import type { FlowGraph, FlowGraphNode, FlowGraphState } from '../../../types/flowGraph'
import { FlowCanvas } from './FlowCanvas'

interface FlowViewProps {
  graph: FlowGraph
  flowState: FlowGraphState
  selectedNodeId: string | null
  playing: boolean
  focusStageKey?: string | null
  onSelectNode: (node: FlowGraphNode) => void
  onDeselectNode?: () => void
}

export const FlowView = memo(function FlowView({
  graph,
  flowState,
  selectedNodeId,
  playing,
  focusStageKey = null,
  onSelectNode,
  onDeselectNode,
}: FlowViewProps) {
  const packetEdgeIds = useMemo(() => {
    if (flowState.packetEdgeIds.length > 0) return flowState.packetEdgeIds
    if (focusStageKey === null) return []
    return graph.edges
      .filter(
        (edge) =>
          (edge.stageKey ?? edge.stage) === focusStageKey &&
          flowState.edges[edge.id] !== 'hidden' &&
          edge.curve.length >= 4,
      )
      .map((edge) => edge.id)
  }, [flowState.packetEdgeIds, flowState.edges, graph.edges, focusStageKey])

  return (
    <FlowCanvas
      graph={graph}
      nodeStatuses={flowState.nodes}
      edgeStatuses={flowState.edges}
      packetEdgeIds={packetEdgeIds}
      selectedNodeId={selectedNodeId}
      following={playing}
      focusStageKey={focusStageKey}
      onSelectNode={onSelectNode}
      onDeselectNode={onDeselectNode}
    />
  )
})
