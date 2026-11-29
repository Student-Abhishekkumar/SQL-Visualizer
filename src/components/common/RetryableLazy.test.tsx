// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ComponentType } from 'react'
import { RetryableLazy } from './RetryableLazy'
import { createLazySlice } from '../../app/lazyChunks'
import { getLastChunkFailure, resetChunkFailureForTests } from '../../app/chunkFailure'

interface SurfaceProps {
  label: string
}

const Ready = ({ label }: SurfaceProps) => <p>{label}</p>
const CHUNK_MESSAGE = 'Failed to fetch dynamically imported module: /assets/MainLayout-abc.js'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function renderSurface(loader: () => Promise<{ default: ComponentType<SurfaceProps> }>) {
  return render(
    <RetryableLazy
      slice={createLazySlice(loader)}
      surfaceProps={{ label: 'Workspace ready' }}
      fallback={<p>Opening workspace…</p>}
      area="workspace"
      title="The workspace didn't load"
      description="Your databases and saved queries are safe."
      secondaryAction={<button type="button">Back to homepage</button>}
    />,
  )
}

afterEach(() => {
  cleanup()
  resetChunkFailureForTests()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('RetryableLazy', () => {
  it('renders the surface normally when the chunk is available', async () => {
    const loader = vi.fn(async () => ({ default: Ready }))
    renderSurface(loader)

    expect(await screen.findByText('Workspace ready')).toBeInTheDocument()
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('shows the suspense placeholder while the chunk is still downloading', async () => {
    const attempt = deferred<{ default: ComponentType<SurfaceProps> }>()
    renderSurface(() => attempt.promise)

    expect(screen.getByText('Opening workspace…')).toBeInTheDocument()
    attempt.resolve({ default: Ready })
    expect(await screen.findByText('Workspace ready')).toBeInTheDocument()
  })

  it('replaces a failed download with a recovery card and takes focus', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    renderSurface(async () => {
      throw new Error(CHUNK_MESSAGE)
    })

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("The workspace didn't load")
    expect(alert).toHaveTextContent('Your databases and saved queries are safe.')
    expect(alert).toHaveTextContent('did not finish downloading')
    expect(alert).toHaveTextContent('reload the page to get the latest version')
    expect(alert).not.toHaveTextContent('dynamically imported module')
    expect(alert).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Back to homepage' })).toBeInTheDocument()
  })

  it('recovers when the chunk becomes available again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const loader = vi
      .fn<() => Promise<{ default: ComponentType<SurfaceProps> }>>()
      .mockRejectedValueOnce(new Error(CHUNK_MESSAGE))
      .mockResolvedValue({ default: Ready })
    renderSurface(loader)

    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByText('Workspace ready')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(loader).toHaveBeenCalledTimes(2)
  })

  it('keeps a stable card and explains the failure when the retry also fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const loader = vi.fn(async () => {
      throw new Error(CHUNK_MESSAGE)
    })
    renderSurface(loader)

    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Still unavailable')
    expect(screen.getByRole('alert')).toHaveTextContent("The workspace didn't load")
    expect(screen.getByRole('button', { name: 'Try again' })).not.toHaveAttribute('aria-disabled')
    expect(loader).toHaveBeenCalledTimes(2)
  })

  it('ignores repeated retry presses while one download is running', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const retryAttempt = deferred<{ default: ComponentType<SurfaceProps> }>()
    const loader = vi
      .fn<() => Promise<{ default: ComponentType<SurfaceProps> }>>()
      .mockRejectedValueOnce(new Error(CHUNK_MESSAGE))
      .mockImplementation(() => retryAttempt.promise)
    renderSurface(loader)

    await screen.findByRole('alert')
    const button = screen.getByRole('button', { name: 'Try again' })
    const user = userEvent.setup()
    await user.click(button)

    const busy = screen.getByRole('button', { name: /Retrying/ })
    expect(screen.getByRole('alert')).toHaveAttribute('aria-busy', 'true')
    expect(busy).toHaveAttribute('aria-disabled', 'true')
    expect(busy).toHaveFocus()
    await user.click(busy)
    fireEvent.click(busy)
    expect(loader).toHaveBeenCalledTimes(2)

    retryAttempt.resolve({ default: Ready })
    expect(await screen.findByText('Workspace ready')).toBeInTheDocument()
  })

  it('does not treat an ordinary render error as a download failure', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    function Broken(): never {
      throw new Error('boom')
    }
    renderSurface(async () => ({ default: Broken }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Something went wrong while starting this part of the app.')
    expect(alert).not.toHaveTextContent('reload the page to get the latest version')
    expect(getLastChunkFailure()).toBeNull()
    // Diagnostics stay in the development console, not in the interface.
    expect(error.mock.calls.some(([first]) => String(first).includes('lazy-boundary:workspace'))).toBe(true)
  })

  it('treats a thrown resource error event as a download failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const event = new Event('error')
    Object.defineProperty(event, 'target', { value: { src: 'https://example.com/assets/sql-abc.js' } })
    renderSurface(async () => {
      throw event
    })

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('did not finish downloading')
    expect(alert).not.toHaveTextContent('[object Event]')
  })

  it('retries from the keyboard without moving focus out of the card', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const loader = vi
      .fn<() => Promise<{ default: ComponentType<SurfaceProps> }>>()
      .mockRejectedValueOnce(new Error(CHUNK_MESSAGE))
      .mockResolvedValue({ default: Ready })
    renderSurface(loader)

    await screen.findByRole('alert')
    screen.getByRole('button', { name: 'Try again' }).focus()
    const user = userEvent.setup()
    await user.keyboard('{Enter}')

    expect(await screen.findByText('Workspace ready')).toBeInTheDocument()
  })

  it('keeps the busy state static under prefers-reduced-motion', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('matchMedia', (query: string) =>
        ({
          matches: query === '(prefers-reduced-motion: reduce)',
          media: query,
          onchange: null,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          addListener: vi.fn(),
          removeListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }) as unknown as MediaQueryList,
    )
    const retryAttempt = deferred<{ default: ComponentType<SurfaceProps> }>()
    const loader = vi
      .fn<() => Promise<{ default: ComponentType<SurfaceProps> }>>()
      .mockRejectedValueOnce(new Error(CHUNK_MESSAGE))
      .mockImplementation(() => retryAttempt.promise)
    renderSurface(loader)

    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    const spinner = document.querySelector('.animate-spin')
    expect(spinner).not.toBeNull()
    expect(spinner?.getAttribute('class')).toContain('motion-reduce:animate-none')

    retryAttempt.resolve({ default: Ready })
    expect(await screen.findByText('Workspace ready')).toBeInTheDocument()
  })
})