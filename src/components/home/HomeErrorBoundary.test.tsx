// @vitest-environment jsdom
import { Component, type ReactNode } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HomeErrorBoundary } from './HomeErrorBoundary'

let shouldThrow = true

class FragileHome extends Component<{ children: ReactNode }> {
  render() {
    if (shouldThrow) throw new Error('render exploded')
    return <p>Homepage content</p>
  }
}

function renderHome(onReload = vi.fn()) {
  return render(
    <HomeErrorBoundary onReload={onReload}>
      <FragileHome>
        <span>unused</span>
      </FragileHome>
    </HomeErrorBoundary>,
  )
}

afterEach(() => {
  cleanup()
  shouldThrow = true
  vi.restoreAllMocks()
})

describe('HomeErrorBoundary', () => {
  it('replaces a crashed homepage with a calm, non-technical recovery card', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    renderHome()

    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent("The homepage didn't load")
    expect(alert).toHaveTextContent('Nothing was uploaded, and retrying is safe.')
    expect(alert).not.toHaveTextContent('SELECT')
    expect(screen.queryByText(/stack/i)).not.toBeInTheDocument()
    expect(consoleError).toHaveBeenCalled()
  })

  it('retries in place and shows the content again when the cause is gone', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const user = userEvent.setup()
    renderHome()

    shouldThrow = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))

    expect(screen.getByText('Homepage content')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('explains that a retry also failed instead of looping on its own', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const user = userEvent.setup()
    renderHome()

    await user.click(screen.getByRole('button', { name: 'Try again' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Still unavailable.')
    expect(screen.getByRole('alert')).toHaveTextContent("The homepage didn't load")
  })

  it('reloads only when the explicit reload action is pressed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const onReload = vi.fn()
    const user = userEvent.setup()
    renderHome(onReload)

    expect(onReload).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Reload page' }))
    expect(onReload).toHaveBeenCalledTimes(1)
  })
})
