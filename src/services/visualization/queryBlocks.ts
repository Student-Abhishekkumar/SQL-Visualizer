import type {
  NestedQueryTrace,
  QueryBlockId,
  QueryBlockKind,
  StageSnapshot,
  VisualizationEvent,
  VisualizationTrace,
  VisualizedStage,
} from '../../types/visualization'

export const ROOT_BLOCK_ID: QueryBlockId = 'q1'

export function rootBlockIdOf(trace: VisualizationTrace | null | undefined): QueryBlockId {
  return trace?.rootBlockId ?? ROOT_BLOCK_ID
}

export function isRootBlock(
  blockId: QueryBlockId | null | undefined,
  rootBlockId: QueryBlockId = ROOT_BLOCK_ID,
): boolean {
  return blockId === null || blockId === undefined || blockId === rootBlockId
}

export function stageKeyFor(
  blockId: QueryBlockId | null | undefined,
  stage: VisualizedStage,
  rootBlockId: QueryBlockId = ROOT_BLOCK_ID,
  compoundOperationId?: string,
): string {
  const key = compoundOperationId ?? stage
  if (isRootBlock(blockId, rootBlockId)) return key
  return `${blockId}:${key}`
}

function stageNameForKey(key: string): VisualizedStage {
  return /^COMPOUND-\d+$/.test(key) ? 'COMPOUND' : (key as VisualizedStage)
}

export function splitStageKey(
  key: string,
  rootBlockId: QueryBlockId = ROOT_BLOCK_ID,
): { blockId: QueryBlockId | null; stage: VisualizedStage } {
  const separator = key.indexOf(':')
  if (separator < 0) return { blockId: null, stage: stageNameForKey(key) }
  const blockId = key.slice(0, separator)
  return {
    blockId: blockId === rootBlockId ? null : blockId,
    stage: stageNameForKey(key.slice(separator + 1)),
  }
}

export function snapshotStageKey(
  snapshot: StageSnapshot,
  rootBlockId: QueryBlockId = ROOT_BLOCK_ID,
): string {
  return stageKeyFor(snapshot.blockId, snapshot.stage, rootBlockId, snapshot.compoundOperationId)
}

export function eventStageKey(
  event: VisualizationEvent,
  rootBlockId: QueryBlockId = ROOT_BLOCK_ID,
): string | null {
  if (event.stage === null) return null
  return stageKeyFor(event.blockId, event.stage, rootBlockId, event.compoundOperationId)
}

export function nestedBlocksOf(trace: VisualizationTrace | null | undefined): NestedQueryTrace[] {
  return trace?.nestedQueries ?? []
}

export function nestedBlockOf(
  trace: VisualizationTrace | null | undefined,
  blockId: QueryBlockId | null | undefined,
): NestedQueryTrace | null {
  if (blockId === null || blockId === undefined) return null
  return nestedBlocksOf(trace).find((block) => block.id === blockId) ?? null
}

export function childBlocksOf(
  trace: VisualizationTrace | null | undefined,
  parentId: QueryBlockId | null | undefined,
): NestedQueryTrace[] {
  const parent = parentId ?? rootBlockIdOf(trace)
  return nestedBlocksOf(trace).filter((block) => (block.parentId ?? rootBlockIdOf(trace)) === parent)
}

export function blockStages(
  trace: VisualizationTrace,
  blockId: QueryBlockId | null | undefined,
): VisualizedStage[] {
  if (isRootBlock(blockId, rootBlockIdOf(trace))) return trace.stages
  const block = nestedBlockOf(trace, blockId)
  if (block === null) return []
  return block.stageSnapshots.map((snapshot) => snapshot.stage)
}

export function blockSnapshots(
  trace: VisualizationTrace,
  blockId: QueryBlockId | null | undefined,
): StageSnapshot[] {
  if (isRootBlock(blockId, rootBlockIdOf(trace))) return trace.stageSnapshots
  return nestedBlockOf(trace, blockId)?.stageSnapshots ?? []
}

export function blockEvents(
  trace: VisualizationTrace | null | undefined,
  blockId: QueryBlockId | null | undefined,
): VisualizationEvent[] {
  if (trace === null || trace === undefined) return []
  if (isRootBlock(blockId, rootBlockIdOf(trace))) return trace.events
  return nestedBlockOf(trace, blockId)?.events ?? []
}

export interface QueryBlockDescriptor {
  id: QueryBlockId
  label: string
  kind: QueryBlockKind
  depth: number
  parentId: QueryBlockId | null
  stageCount: number
  playable: boolean
}

function kindOf(block: NestedQueryTrace): QueryBlockKind {
  return block.kind
}

export function isCompoundTrace(trace: VisualizationTrace | null | undefined): boolean {
  return trace?.compound !== undefined || trace?.stages.includes('COMPOUND') === true
}

export function blocksOf(trace: VisualizationTrace): QueryBlockDescriptor[] {
  const rootId = rootBlockIdOf(trace)
  const blocks: QueryBlockDescriptor[] = [
    {
      id: rootId,
      label: isCompoundTrace(trace) ? 'Compound result' : 'Outer query',
      kind: 'root',
      depth: 0,
      parentId: null,
      stageCount: trace.stages.length,
      playable: trace.events.length > 0,
    },
  ]
  for (const block of nestedBlocksOf(trace)) {
    blocks.push({
      id: block.id,
      label: block.label,
      kind: kindOf(block),
      depth: block.depth ?? 1,
      parentId: block.parentId ?? rootId,
      stageCount: block.stageSnapshots.length,
      playable: (block.events?.length ?? 0) > 0 && block.status !== 'unsupported',
    })
  }
  return blocks
}

export function blockLabelOf(
  trace: VisualizationTrace | null | undefined,
  blockId: QueryBlockId | null | undefined,
): string {
  if (trace === null || trace === undefined) return 'Outer query'
  if (isRootBlock(blockId, rootBlockIdOf(trace))) {
    return isCompoundTrace(trace) ? 'Compound result' : 'Outer query'
  }
  return nestedBlockOf(trace, blockId)?.label ?? String(blockId)
}
