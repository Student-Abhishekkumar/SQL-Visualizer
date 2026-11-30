import type {
  GroupSnapshot,
  StageSnapshot,
  TraceSourceTable,
  VisualizedRow,
  VisualizedStage,
} from './visualization'

export type FlowNodeKind = 'source' | 'operation' | 'data' | 'branch' | 'group' | 'final'

export type FlowEdgeKind = 'main' | 'join-input' | 'cte' | 'compound' | 'rejected' | 'group-member' | 'final'

export type FlowSocketSide = 'top' | 'bottom' | 'left' | 'right'

export type FlowSocketKind = 'data' | 'branch'

export interface FlowSocket {
  id: string
  direction: 'input' | 'output'
  kind: FlowSocketKind
  side: FlowSocketSide
  label?: string
  x: number
  y: number
}

export interface FlowGraphNode {
  id: string
  kind: FlowNodeKind
  stage: VisualizedStage | null
  blockId?: string
  stageKey?: string | null
  compoundOperationId?: string
  label: string
  detail?: string
  hint?: string
  x: number
  y: number
  width: number
  height: number
  sockets: FlowSocket[]
  expandedHeight?: number
  unsupported?: boolean
  incomplete?: boolean
  incompleteReasons?: string[]
  table?: TraceSourceTable
  snapshot?: StageSnapshot
  rows?: VisualizedRow[]
  removedRows?: VisualizedRow[]
  group?: GroupSnapshot
  revealsAt: VisualizedStage | null
  revealsAtKey?: string | null
  isRejected?: boolean
}

export interface FlowGraphEdge {
  id: string
  from: string
  to: string
  kind: FlowEdgeKind
  label?: string
  stage: VisualizedStage | null
  stageKey?: string | null
  fromSocket: string
  toSocket: string
  curve: Array<{ x: number; y: number }>
  labelPoint?: { x: number; y: number }
}

export interface FlowGraph {
  nodes: FlowGraphNode[]
  edges: FlowGraphEdge[]
  bounds: { width: number; height: number; flowWidth: number }
}

export type FlowElementStatus = 'pending' | 'active' | 'completed' | 'hidden'

export interface FlowGraphState {
  nodes: Record<string, FlowElementStatus>
  edges: Record<string, FlowElementStatus>
  packetEdgeIds: string[]
}
