// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const canvasImports = vi.hoisted(() => ({ count: 0 }))

vi.mock('../editor/SQLEditor', () => ({
  SQLEditor: () => <div>editor-surface</div>,
}))

vi.mock('../../app/lazyChunks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../app/lazyChunks')>()
  return {
    ...actual,
    canvasSlice: actual.createLazySlice(async () => {
      canvasImports.count += 1
      if (canvasImports.count === 1) {
        throw new Error(
          'Failed to fetch dynamically imported module: /assets/VisualizationWorkspace-abc.js',
        )
      }
      return { default: () => <div>canvas-surface</div> }
    }),
  }
})

import { MainLayout } from './MainLayout'
import { useEditorStore } from '../../store/editorStore'
import { useUIStore } from '../../store/uiStore'

beforeEach(() => {
  canvasImports.count = 0
  useEditorStore.setState({ content: 'select 1', stageHighlight: null })
  useUIStore.setState({ workspaceView: 'canvas' })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('MainLayout region isolation', () => {
  it('keeps the editor alive when the canvas chunk fails, and recovers the canvas alone', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<MainLayout />)

    expect(screen.getByText('editor-surface')).toBeInTheDocument()

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("The canvas didn't load")
    expect(alert).toHaveTextContent('The editor and your results are unaffected.')
    expect(screen.getByText('editor-surface')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Back to query' }))
    expect(useUIStore.getState().workspaceView).toBe('query')

    fireEvent.click(screen.getByRole('tab', { name: 'Canvas' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('canvas-surface')).toBeInTheDocument()
    expect(canvasImports.count).toBe(2)
  })
})