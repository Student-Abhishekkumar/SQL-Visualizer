import { create } from 'zustand'
import type {
  VisualizationTrace,
  VisualizationViewState,
  ValidationResult,
} from '../types/visualization'
import { getActiveDatabaseId, getLiveDatabase } from '../services/database/databaseManager'
import { registerVisualizationReset } from './visualizationReset'
import { nestedBlockOf, rootBlockIdOf } from '../services/visualization/queryBlocks'
import type { QueryBlockId } from '../types/visualization'
import {
  PLAYBACK_SPEEDS,
  emptyViewState,
  eventDurationMs,
  foldEvents,
  playbackFinished,
  timelineOf,
  viewAt,
  type PlaybackSpeed,
} from '../application/visualization/playback'
import { prepareVisualization } from '../application/visualization/prepareVisualization'

export { PLAYBACK_SPEEDS, eventDurationMs, foldEvents }
export type { PlaybackSpeed }

interface VisualizationState {
  trace: VisualizationTrace | null
  activeBlockId: QueryBlockId | null
  eventIndex: number
  playing: boolean
  speed: PlaybackSpeed
  viewState: VisualizationViewState
  finished: boolean
  sessionId: number

  status: 'idle' | 'ready' | 'unsupported' | 'unavailable'
  unavailableReasons: string[]
  validation: ValidationResult | null
  actualRowCount: number | null
  databaseId: string | null

  visualize: (sql: string, statements: string[]) => void

  loadTrace: (trace: VisualizationTrace) => void
  setActiveBlock: (blockId: QueryBlockId | null) => void
  clear: () => void
  resetForDatabaseSwitch: () => void

  play: () => void
  pause: () => void
  restart: () => void
  next: () => void
  previous: () => void
  seek: (eventIndex: number) => void
  seekToStage: (stage: string) => void
  jumpToEnd: () => void
  setSpeed: (speed: PlaybackSpeed) => void

  tick: () => void
}

let timerId: ReturnType<typeof setTimeout> | null = null

function clearTimer(): void {
  if (timerId !== null) {
    clearTimeout(timerId)
    timerId = null
  }
}

function scheduleNextTick(
  get: () => VisualizationState,
  set: (partial: Partial<VisualizationState>) => void,
  sessionId: number,
): void {
  clearTimer()
  const state = get()
  if (!state.playing || state.trace === null) return
  const last = timelineOf(state.trace, state.activeBlockId).length - 1
  if (state.eventIndex >= last) {
    set({ playing: false, finished: playbackFinished(state.eventIndex, last + 1) })
    return
  }
  timerId = setTimeout(() => {
    if (get().sessionId !== sessionId) return // stale session — ignore
    get().tick()
  }, eventDurationMs(get().speed))
}

export const useVisualizationStore = create<VisualizationState>()((set, get) => ({
  trace: null,
  activeBlockId: null,
  eventIndex: 0,
  playing: false,
  speed: 1,
  viewState: emptyViewState(),
  finished: false,
  sessionId: 0,

  status: 'idle',
  unavailableReasons: [],
  validation: null,
  actualRowCount: null,
  databaseId: null,

  visualize: (sql, statements) => {
    const prepared = prepareVisualization(sql, statements, {
      getLiveDatabase,
      getActiveDatabaseId,
    })
    clearTimer()
    const sessionId = get().sessionId + 1

    if (prepared.status !== 'ready' || prepared.trace === null) {
      set({
        trace: null,
        activeBlockId: null,
        playing: false,
        status: prepared.status,
        unavailableReasons: prepared.unavailableReasons,
        validation: null,
        actualRowCount: prepared.actualRowCount,
        databaseId: prepared.databaseId,
        viewState: emptyViewState(),
        finished: false,
        eventIndex: 0,
        sessionId,
      })
      return
    }

    set({
      trace: prepared.trace,
      activeBlockId: null,
      eventIndex: 0,
      playing: false,
      viewState: foldEvents(
        prepared.trace.events,
        0,
        rootBlockIdOf(prepared.trace),
      ),
      finished: playbackFinished(0, prepared.trace.events.length),
      sessionId,
      status: 'ready',
      unavailableReasons: [],
      validation: prepared.validation,
      actualRowCount: prepared.actualRowCount,
      databaseId: prepared.databaseId,
    })
  },

  loadTrace: (trace) => {
    clearTimer()
    const sessionId = get().sessionId + 1
    set({
      trace,
      activeBlockId: null,
      eventIndex: 0,
      playing: false,
      viewState: foldEvents(trace.events, 0, rootBlockIdOf(trace)),
      finished: playbackFinished(0, trace.events.length),
      sessionId,
      databaseId: getActiveDatabaseId(),
    })
  },

  setActiveBlock: (blockId) => {
    clearTimer()
    const state = get()
    if (state.trace === null) {
      set({ activeBlockId: blockId, eventIndex: 0, playing: false, viewState: emptyViewState() })
      return
    }
    const resolved =
      blockId !== null && nestedBlockOf(state.trace, blockId) === null ? null : blockId
    const sessionId = state.sessionId + 1
    set({
      activeBlockId: resolved,
      eventIndex: 0,
      playing: false,
      finished: playbackFinished(0, timelineOf(state.trace, resolved).length),
      sessionId,
      viewState: viewAt(state.trace, resolved, 0),
    })
  },

  clear: () => {
    clearTimer()
    const sessionId = get().sessionId + 1
    set({
      trace: null,
      activeBlockId: null,
      eventIndex: 0,
      playing: false,
      viewState: emptyViewState(),
      finished: false,
      sessionId,
      databaseId: null,
    })
  },

  resetForDatabaseSwitch: () => {
    clearTimer()
    const sessionId = get().sessionId + 1
    set({
      trace: null,
      activeBlockId: null,
      eventIndex: 0,
      playing: false,
      viewState: emptyViewState(),
      finished: false,
      sessionId,
      status: 'idle',
      unavailableReasons: [],
      validation: null,
      actualRowCount: null,
      databaseId: null,
    })
  },

  play: () => {
    const state = get()
    if (state.trace === null) return
    const last = timelineOf(state.trace, state.activeBlockId).length - 1
    if (last < 0) {
      clearTimer()
      set({ eventIndex: 0, playing: false, finished: false, viewState: emptyViewState() })
      return
    }
    if (state.eventIndex >= last) {
      set({
        eventIndex: 0,
        playing: true,
        finished: false,
        viewState: viewAt(state.trace, state.activeBlockId, 0),
      })
    } else {
      set({ playing: true })
    }
    scheduleNextTick(get, set, get().sessionId)
  },

  pause: () => {
    clearTimer()
    set({ playing: false })
  },

  restart: () => {
    const state = get()
    if (state.trace === null) return
    clearTimer()
    const sessionId = get().sessionId + 1
    set({
      eventIndex: 0,
      playing: false,
      finished: playbackFinished(0, timelineOf(state.trace, state.activeBlockId).length),
      viewState: viewAt(state.trace, state.activeBlockId, 0),
      sessionId,
    })
  },

  next: () => {
    const state = get()
    if (state.trace === null) return
    const last = timelineOf(state.trace, state.activeBlockId).length - 1
    const nextIndex = Math.max(0, Math.min(state.eventIndex + 1, last))
    clearTimer()
    set({
      eventIndex: nextIndex,
      playing: false,
      finished: playbackFinished(nextIndex, last + 1),
      viewState: viewAt(state.trace, state.activeBlockId, nextIndex),
    })
  },

  previous: () => {
    const state = get()
    if (state.trace === null) return
    const previousIndex = Math.max(state.eventIndex - 1, 0)
    const last = timelineOf(state.trace, state.activeBlockId).length - 1
    clearTimer()
    set({
      eventIndex: previousIndex,
      playing: false,
      finished: playbackFinished(previousIndex, last + 1),
      viewState: viewAt(state.trace, state.activeBlockId, previousIndex),
    })
  },

  seek: (eventIndex) => {
    const state = get()
    if (state.trace === null) return
    const last = timelineOf(state.trace, state.activeBlockId).length - 1
    const clamped = Math.max(0, Math.min(Math.trunc(eventIndex), last))
    clearTimer()
    set({
      eventIndex: clamped,
      playing: false,
      finished: playbackFinished(clamped, last + 1),
      viewState: viewAt(state.trace, state.activeBlockId, clamped),
    })
  },

  seekToStage: (stage) => {
    const state = get()
    if (state.trace === null) return
    const index = timelineOf(state.trace, state.activeBlockId).findIndex(
      (event) => event.type === 'STAGE_COMPLETED' && event.stage === stage,
    )
    if (index < 0) return
    get().seek(index)
  },

  jumpToEnd: () => {
    const state = get()
    if (state.trace === null) return
    const last = timelineOf(state.trace, state.activeBlockId).length - 1
    const eventIndex = Math.max(0, last)
    clearTimer()
    set({
      eventIndex,
      playing: false,
      finished: playbackFinished(eventIndex, last + 1),
      viewState: viewAt(state.trace, state.activeBlockId, eventIndex),
    })
  },

  setSpeed: (speed) => {
    set({ speed })
    if (get().playing) {
      scheduleNextTick(get, set, get().sessionId)
    }
  },

  tick: () => {
    const state = get()
    if (!state.playing || state.trace === null) return
    const last = timelineOf(state.trace, state.activeBlockId).length - 1
    if (state.eventIndex >= last) {
      clearTimer()
      set({ playing: false, finished: playbackFinished(state.eventIndex, last + 1) })
      return
    }
    const nextIndex = state.eventIndex + 1
    set({
      eventIndex: nextIndex,
      finished: playbackFinished(nextIndex, last + 1),
      viewState: viewAt(state.trace, state.activeBlockId, nextIndex),
    })
    scheduleNextTick(get, set, state.sessionId)
  },
}))

registerVisualizationReset(() => {
  useVisualizationStore.getState().resetForDatabaseSwitch()
})
