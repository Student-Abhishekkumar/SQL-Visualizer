import { Component, type ErrorInfo, type ReactNode } from 'react'
import { RecoveryPanel } from '../common/RecoveryPanel'
import { Button } from '../common/Button'

interface HomeErrorBoundaryProps {
  children: ReactNode
  /** Injectable for tests; the default performs a real page reload. */
  onReload?: () => void
}

interface HomeErrorBoundaryState {
  error: Error | null
  /** Failed render attempts, so a second failure can explain the next step. */
  attempts: number
}

const reloadPage = () => window.location.reload()

/**
 * Route-level safety net for the public homepage.
 *
 * A render error here used to replace the whole page with a blank screen (the
 * workspace has its own boundary, the homepage had none). The panel reuses the
 * workspace recovery surface so both routes fail the same calm way: a plain
 * explanation, a retry, and an explicit reload — never an automatic loop.
 */
export class HomeErrorBoundary extends Component<HomeErrorBoundaryProps, HomeErrorBoundaryState> {
  state: HomeErrorBoundaryState = { error: null, attempts: 0 }

  static getDerivedStateFromError(error: unknown): Partial<HomeErrorBoundaryState> {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (import.meta.env.DEV) {
      console.error('Homepage render failed', error, info.componentStack)
    }
  }

  private handleRetry = () => {
    this.setState((state) => ({ error: null, attempts: state.attempts + 1 }))
  }

  private handleReload = () => {
    const reload = this.props.onReload ?? reloadPage
    reload()
  }

  render() {
    const { error, attempts } = this.state
    if (error !== null) {
      return (
        <RecoveryPanel
          title="The homepage didn't load"
          description="Something interrupted this page before it finished drawing. Nothing was uploaded, and retrying is safe."
          error={error}
          retrying={false}
          retryFailed={attempts > 0}
          onRetry={this.handleRetry}
          secondaryAction={
            <Button type="button" variant="ghost" size="sm" onClick={this.handleReload}>
              Reload page
            </Button>
          }
        />
      )
    }
    return this.props.children
  }
}
