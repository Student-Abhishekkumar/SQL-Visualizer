// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ComponentType } from 'react'
import { SQLEditor } from './SQLEditor'
import { createLazySlice } from '../../app/lazyChunks'
import type { EditorSurfaceProps } from '../../app/lazyChunks'

const Surface = ({ value }: EditorSurfaceProps) => <p>Editor for {value}</p>
const CHUNK_MESSAGE = 'Failed to fetch dynamically imported module: /assets/SQLEditorSurface-abc.js'

const props = { value: 'select 1', onChange: () => {}, onRun: () => {} }

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('SQLEditor loading', () => {
  it('shows the editor loading placeholder while the bundle downloads', () => {
    const slice = createLazySlice<EditorSurfaceProps>(() => new Promise(() => {}))
    render(<SQLEditor {...props} slice={slice} />)
    expect(screen.getByText('Loading editor…')).toBeInTheDocument()
  })

  it('isolates an editor download failure to the editor region', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const slice = createLazySlice<EditorSurfaceProps>(async () => {
      throw new Error(CHUNK_MESSAGE)
    })
    render(<SQLEditor {...props} slice={slice} />)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("The SQL editor didn't load")
    expect(alert).toHaveTextContent('Your query and results are still here.')
    expect(screen.queryByRole('button', { name: 'Back to homepage' })).not.toBeInTheDocument()
  })

  it('replaces the card with the editor after a successful retry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const loader = vi
      .fn<() => Promise<{ default: ComponentType<EditorSurfaceProps> }>>()
      .mockRejectedValueOnce(new Error(CHUNK_MESSAGE))
      .mockResolvedValue({ default: Surface })
    render(<SQLEditor {...props} slice={createLazySlice(loader)} />)

    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Editor for select 1')).toBeInTheDocument()
  })
})