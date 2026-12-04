import { useMemo } from 'react'
import { mapQueryClauses } from '../../services/visualization/clauseMapper'
import type {
  NestedQueryTrace,
  QueryBlockId,
  VisualizedStage,
} from '../../types/visualization'

interface ClauseStripProps {
  query: string
  activeStage?: VisualizedStage | null
  activeStageKey?: string | null
  seekableStages: ReadonlySet<string>
  nestedQueries?: NestedQueryTrace[]
  rootBlockId?: QueryBlockId
  onSeekStage: (stage: VisualizedStage, blockId?: QueryBlockId) => void
  onSeekStageKey?: (stageKey: string, stage: VisualizedStage, blockId: QueryBlockId) => void
}

export function ClauseStrip({
  query,
  activeStage = null,
  activeStageKey = null,
  seekableStages,
  nestedQueries,
  rootBlockId,
  onSeekStage,
  onSeekStageKey,
}: ClauseStripProps) {
  const spans = useMemo(
    () => mapQueryClauses(query, { nestedQueries, rootBlockId }),
    [query, nestedQueries, rootBlockId],
  )

  if (spans.length === 0) return null

  const activeKey = activeStageKey ?? activeStage

  return (
    <div
      role="toolbar"
      aria-label="Query clauses"
      className="scroll-row flex flex-nowrap items-center gap-1.5 overflow-x-auto border-b border-border bg-surface px-3 py-1.5 sm:flex-wrap sm:overflow-visible"
    >
      <span className="shrink-0 text-[9px] font-semibold tracking-wide text-text-muted uppercase">
        Query
      </span>
      {spans.map((span) => {
        const seekable = seekableStages.has(span.stageKey)
        const isActive = activeKey === span.stageKey
        return (
          <button
            key={`${span.stageKey}-${span.start}`}
            type="button"
            disabled={!seekable}
            onClick={() => {
              if (onSeekStageKey !== undefined) {
                onSeekStageKey(span.stageKey, span.stage, span.blockId)
              } else {
                onSeekStage(span.stage, span.blockId)
              }
            }}
            title={`${span.keyword} clause${seekable ? ' — jump to this stage' : ''}`}
            className={`shrink-0 inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border px-1.5 py-0.5 font-mono text-[10px] transition-colors lg:min-h-0 lg:min-w-0 ${
              isActive
                ? 'border-accent bg-accent-soft font-semibold text-accent'
                : seekable
                  ? 'border-border bg-surface-2 text-text-secondary hover:border-accent/60 hover:text-text-primary'
                  : 'border-border/60 bg-surface text-text-muted opacity-60'
            }`}
          >
            {span.keyword}
          </button>
        )
      })}
      <span className="ml-1 hidden shrink-0 text-[9px] text-text-muted sm:inline">
        click a clause to jump to it
      </span>
    </div>
  )
}
