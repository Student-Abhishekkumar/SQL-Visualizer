/**
 * Chunk preloading for the workspace route.
 *
 * The homepage must not download the workspace shell or the Monaco editor,
 * so both live behind dynamic imports. Hovering or focusing an "Open
 * workspace" link is a strong intent signal, so those downloads can start
 * while the visitor is still reading the homepage; the real render then
 * resolves out of the module cache instead of waiting on the network.
 *
 * Preloading is best effort: a failed download only clears the memo, so the
 * lazy boundary retries when the workspace actually mounts.
 */

import { getHomeIntroPhase, subscribeHomeIntro } from '../components/home/homeIntro'

export interface ChunkPreload {
  promise: Promise<unknown> | null
}

/**
 * Start one chunk download at most once and keep it warm for the lazy
 * boundary that will mount it. A rejection releases the slot so a later
 * attempt can retry instead of reusing the failed promise.
 */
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

/** Workspace shell plus the editor surface that mounts inside it. */
export function preloadWorkspaceChunks(): void {
  preloadOnce(workspaceChunk, () => import('../components/layout/MainLayout'))
  // On a direct workspace link there is no entrance to wait for, and the
  // homepage intro phase would otherwise stay `pending` forever.
  if (!isWorkspaceRoute() && getHomeIntroPhase() === 'pending') {
    // The cinematic entrance still owns the screen; parsing the editor bundle
    // under it would stall that story, so wait until it hands over.
    waitForHandoff()
    return
  }
  preloadEditorChunk()
}

let waitingForHandoff = false

function preloadEditorChunk(): void {
  preloadOnce(editorChunk, () => import('../components/editor/SQLEditorSurface'))
}

/**
 * Start the editor download as soon as the homepage takes the screen. The
 * subscription is one-shot: the first non-pending phase releases it.
 */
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

/**
 * Forget the workspace shell download after a failed mount so the recovery
 * retry issues a fresh import. A chunk that already loaded stays in the
 * browser's module map, so clearing the memo never re-downloads it.
 */
export function forgetWorkspacePreload(): void {
  workspaceChunk.promise = null
}

/** Forget the editor download for the same reason, editor slice only. */
export function forgetEditorPreload(): void {
  editorChunk.promise = null
}

/** Test seam: forget what was preloaded so a fresh scenario can start over. */
export function resetWorkspacePreloads(): void {
  forgetWorkspacePreload()
  forgetEditorPreload()
}