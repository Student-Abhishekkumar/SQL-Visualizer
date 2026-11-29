import type {
  QueryBlockId,
  StageSnapshot,
  VisualizationEvent,
  VisualizationTrace,
  VisualizationViewState,
} from '../../types/visualization'
import {
  ROOT_BLOCK_ID,
  blockEvents,
  rootBlockIdOf,
  stageKeyFor,
} from '../../services/visualization/queryBlocks'

/**
 * Pure playback logic.
 *
 * The store owns the timer and the cursor, but everything here is a
 * deterministic function of a trace, a block selection and an event
 * index. Keeping it out of Zustand makes the folding rules easy to test
 * and reusable outside the React store.
 */

/** Base dwell time per event at 1x, in milliseconds. */
const BASE_EVENT_MS = 700

/** Allowed playback speeds. */
export const PLAYBACK_SPEEDS = [0.5, 1, 1.5, 2] as const
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number]

/** Completion is cursor-derived; an empty timeline is never finished. */
export function playbackFinished(eventIndex: number, eventCount: number): boolean {
  return eventCount > 0 && eventIndex === eventCount - 1
}

/** Fold events[0..eventIndex] into the view state. */
export function foldEvents(
  events: VisualizationEvent[],
  eventIndex: number,
  rootBlockId: QueryBlockId = ROOT_BLOCK_ID,
  blockId: QueryBlockId | null = null,
): VisualizationViewState {
  const clamped = Math.max(0, Math.min(eventIndex, events.length - 1))
  const event = events[clamped] ?? null

  let snapshot: StageSnapshot | null = null
  const completedStages: StageSnapshot[] = []
  const completedStageKeys: string[] = []
  const seenStages = new Set<string>()
  for (let i = 0; i <= clamped; i++) {
    const candidate = events[i]
    if (candidate?.type === 'STAGE_COMPLETED' && candidate.snapshot !== undefined) {
      snapshot = candidate.snapshot
      // Keep one snapshot per block-scoped stage (first completed wins
      // for repeated stages, e.g. multiple JOINs).
      const key = stageKeyFor(
        candidate.snapshot.blockId ?? candidate.blockId,
        candidate.snapshot.stage,
        rootBlockId,
        candidate.snapshot.compoundOperationId,
      )
      if (!seenStages.has(key)) {
        seenStages.add(key)
        completedStageKeys.push(key)
        completedStages.push(candidate.snapshot)
      }
    }
  }

  const activeStage =
    event !== null && event.type !== 'STAGE_COMPLETED' && event.type !== 'QUERY_VISUALIZATION_COMPLETED'
      ? event.stage
      : null
  const activeStageKey =
    activeStage !== null
      ? stageKeyFor(event?.blockId, activeStage, rootBlockId, event?.compoundOperationId)
      : null

  const finished = playbackFinished(clamped, events.length)

  return {
    eventIndex: clamped,
    event,
    snapshot,
    activeStage,
    activeStageKey,
    completedStages,
    completedStageKeys,
    blockId,
    finished,
  }
}

/** Dwell time for the current speed. */
export function eventDurationMs(speed: PlaybackSpeed): number {
  return BASE_EVENT_MS / speed
}

/** View state before any trace is loaded. */
export function emptyViewState(): VisualizationViewState {
  return {
    eventIndex: 0,
    event: null,
    snapshot: null,
    activeStage: null,
    activeStageKey: null,
    completedStages: [],
    completedStageKeys: [],
    blockId: null,
    finished: false,
  }
}

/** Playback timeline of the block currently being followed. */
export function timelineOf(
  trace: VisualizationTrace | null,
  activeBlockId: QueryBlockId | null,
): VisualizationEvent[] {
  if (trace === null) return []
  if (activeBlockId === null) return trace.events
  return blockEvents(trace, activeBlockId)
}

/** Fold the active block's timeline at an index. */
export function viewAt(
  trace: VisualizationTrace,
  activeBlockId: QueryBlockId | null,
  index: number,
): VisualizationViewState {
  return foldEvents(
    timelineOf(trace, activeBlockId),
    index,
    rootBlockIdOf(trace),
    activeBlockId,
  )
}
