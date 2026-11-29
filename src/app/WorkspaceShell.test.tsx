// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ComponentType } from 'react'
import { WorkspaceShell } from './WorkspaceShell'
import { createLazySlice } from './lazyChunks'

const Ready = () => <p>Workspace ready</p>
const CHUNK_MESSAGE = 'Failed to fetch dynamically imported module: /assets/MainLayout-abc.js'

function failingSlice(loader: () => Promise<{ default: ComponentType<Record<string, never>> }>) {
  return createLazySlice(loader)
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('WorkspaceShell', () => {
  it('offers a way back home when the workspace files cannot be downloaded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const onExit = vi.fn()
    render(
      <WorkspaceShell
        onExit={onExit}
        slice={failingSlice(async () => {
          throw new Error(CHUNK_MESSAGE)
        })}
      />,
    )

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("The workspace didn't load")
    expect(alert).toHaveTextContent('Your databases and saved queries are safe.')

    fireEvent.click(screen.getByRole('button', { name: 'Back to homepage' }))
    expect(onExit).toHaveBeenCalledTimes(1)
  })

  it('mounts the workspace after a successful retry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const loader = vi
      .fn<() => Promise<{ default: ComponentType<Record<string, never>> }>>()
      .mockRejectedValueOnce(new Error(CHUNK_MESSAGE))
      .mockResolvedValue({ default: Ready })

    render(<WorkspaceShell onExit={() => {}} slice={failingSlice(loader)} />)

    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Workspace ready')).toBeInTheDocument()
    expect(loader).toHaveBeenCalledTimes(2)
  })
})