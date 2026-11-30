import { lazy, type ComponentProps, type ComponentType, type LazyExoticComponent } from 'react'
import type { SQLEditorSurface } from '../components/editor/SQLEditorSurface'
import type { VisualizationWorkspace } from '../components/visualization/VisualizationWorkspace'
import { forgetEditorPreload, forgetWorkspacePreload } from './preload'

export type EditorSurfaceProps = ComponentProps<typeof SQLEditorSurface>
export type VisualizationSurfaceProps = ComponentProps<typeof VisualizationWorkspace>
export type WorkspaceSurfaceProps = Record<string, never>

export interface LazySlice<P extends object> {
  component(): LazyExoticComponent<ComponentType<P>>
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
    const promise = loader()
    void promise.catch(() => {})
    return { generation, Component: lazy(() => promise), promise }
  }

  return {
    component() {
      if (attempt === null || attempt.generation !== generation) attempt = start()
      return attempt.Component
    },
    async retry() {
      invalidate()
      generation += 1
      attempt = start()
      await attempt.promise
    },
  }
}

export const workspaceShellSlice: LazySlice<WorkspaceSurfaceProps> = createLazySlice(
  () => import('../components/layout/MainLayout').then((module) => ({ default: module.MainLayout })),
  forgetWorkspacePreload,
)

export const editorSurfaceSlice: LazySlice<EditorSurfaceProps> = createLazySlice(
  () => import('../components/editor/SQLEditorSurface'),
  forgetEditorPreload,
)

export const canvasSlice: LazySlice<VisualizationSurfaceProps> = createLazySlice(() =>
  import('../components/visualization/VisualizationWorkspace').then((module) => ({
    default: module.VisualizationWorkspace,
  })),
)