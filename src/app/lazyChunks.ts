import { lazy, type ComponentProps, type ComponentType, type LazyExoticComponent } from 'react'
import type { SQLEditorSurface } from '../components/editor/SQLEditorSurface'
import type { VisualizationWorkspace } from '../components/visualization/VisualizationWorkspace'
import { forgetEditorPreload, forgetWorkspacePreload } from './preload'

/**
 * Retryable lazy chunks.
 *
 * `React.lazy` keeps the promise it was created with. Once that promise
 * rejects, re-rendering the same lazy component throws the same error
 * forever, so an error boundary alone can only hide the failure. A slice
 * owns both halves of a successful retry: it drops the failed preload memo
 * and hands out a brand new `lazy()` identity created from a fresh import.
 *
 * Chunks that already resolved are untouched: their import comes from the
 * browser's module map, so retrying one slice never re-downloads another.
 */

export type EditorSurfaceProps = ComponentProps<typeof SQLEditorSurface>
export type VisualizationSurfaceProps = ComponentProps<typeof VisualizationWorkspace>
/** The workspace shell takes no props. */
export type WorkspaceSurfaceProps = Record<string, never>

export interface LazySlice<P extends object> {
  /** Stable lazy identity for the current attempt. */
  component(): LazyExoticComponent<ComponentType<P>>
  /**
   * Replace the failed attempt with a fresh import and lazy identity.
   * Resolves once the chunk is available and rejects if it still is not.
   */
  retry(): Promise<void>
}

interface Attempt<P extends object> {
  generation: number
  Component: LazyExoticComponent<ComponentType<P>>
  promise: Promise<{ default: ComponentType<P> }>
}

export function createLazySlice<P extends object>(
  loader: () => Promise<{ default: ComponentType<P> }>,
  invalidate: () => void = () => {},
): LazySlice<P> {
  let generation = 0
  let attempt: Attempt<P> | null = null

  const start = (): Attempt<P> => {
    // One import per attempt, shared by the lazy component and the caller
    // that waits on it, so a retry never issues the same request twice.
    const promise = loader()
    // React observes the same rejection when it renders the lazy component;
    // this handler only keeps an early rejection from becoming an unhandled
    // promise (for example when the chunk fails before the first render).
    void promise.catch(() => {})
    return { generation, Component: lazy(() => promise), promise }
  }

  return {
    component() {
      if (attempt === null || attempt.generation !== generation) attempt = start()
      return attempt.Component
    },
    async retry() {
      // Only this slice's memo is dropped; other chunks keep their state.
      invalidate()
      generation += 1
      attempt = start()
      await attempt.promise
    },
  }
}

/** The workspace shell: navigation, sidebar, editor and results frame. */
export const workspaceShellSlice: LazySlice<WorkspaceSurfaceProps> = createLazySlice(
  () => import('../components/layout/MainLayout').then((module) => ({ default: module.MainLayout })),
  forgetWorkspacePreload,
)

/** Monaco and the SQL language support. */
export const editorSurfaceSlice: LazySlice<EditorSurfaceProps> = createLazySlice(
  () => import('../components/editor/SQLEditorSurface'),
  forgetEditorPreload,
)

/** The animated Canvas workspace and its simulation engine. */
export const canvasSlice: LazySlice<VisualizationSurfaceProps> = createLazySlice(() =>
  import('../components/visualization/VisualizationWorkspace').then((module) => ({
    default: module.VisualizationWorkspace,
  })),
)