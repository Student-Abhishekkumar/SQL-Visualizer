import { getHomeIntroPhase, subscribeHomeIntro } from '../components/home/homeIntro'

export interface ChunkPreload {
  promise: Promise<unknown> | null
}

export function preloadOnce(slot: ChunkPreload, load: () => Promise<unknown>): void {
  if (slot.promise !== null) return
  const attempt = load()
  slot.promise = attempt
  void attempt.catch(() => {
    if (slot.promise === attempt) slot.promise = null
  })
}

const workspaceChunk: ChunkPreload = { promise: null }
const editorChunk: ChunkPreload = { promise: null }

function isWorkspaceRoute(): boolean {
  return typeof window !== 'undefined' && window.location.hash.startsWith('#/app')
}

export function preloadWorkspaceChunks(): void {
  preloadOnce(workspaceChunk, () => import('../components/layout/MainLayout'))
  if (!isWorkspaceRoute() && getHomeIntroPhase() === 'pending') {
    waitForHandoff()
    return
  }
  preloadEditorChunk()
}

let waitingForHandoff = false

function preloadEditorChunk(): void {
  preloadOnce(editorChunk, () => import('../components/editor/SQLEditorSurface'))
}

function waitForHandoff(): void {
  if (waitingForHandoff) return
  waitingForHandoff = true
  const stop = subscribeHomeIntro(() => {
    if (getHomeIntroPhase() === 'pending') return
    stop()
    waitingForHandoff = false
    preloadEditorChunk()
  })
}

export function forgetWorkspacePreload(): void {
  workspaceChunk.promise = null
}

export function forgetEditorPreload(): void {
  editorChunk.promise = null
}

export function resetWorkspacePreloads(): void {
  forgetWorkspacePreload()
  forgetEditorPreload()
}