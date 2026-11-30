import { Component, type ErrorInfo, type ReactNode } from 'react'
import { chunkFailureMessage, getLastChunkFailure, isChunkLoadError } from '../../app/chunkFailure'

interface LazyChunkBoundaryProps {
  area: string
  recovery: (error: Error) => ReactNode
  children: ReactNode
}

interface LazyChunkBoundaryState {
  error: Error | null
}

export class LazyChunkBoundary extends Component<LazyChunkBoundaryProps, LazyChunkBoundaryState> {
  state: LazyChunkBoundaryState = { error: null }

  static getDerivedStateFromError(error: unknown): LazyChunkBoundaryState {
    if (error instanceof Error) return { error }
    if (isChunkLoadError(error)) return { error: new Error(chunkFailureMessage(error)) }
    return { error: new Error(String(error)) }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    if (!import.meta.env.DEV) return
    console.error(`[lazy-boundary:${this.props.area}] ${error.name}: ${error.message}`)
    if (info.componentStack !== undefined) console.error(info.componentStack)
    const failure = getLastChunkFailure()
    if (failure !== null) {
      console.error(`[lazy-boundary:${this.props.area}] last failed download: ${failure.message}`)
    }
  }

  render(): ReactNode {
    return this.state.error !== null ? this.props.recovery(this.state.error) : this.props.children
  }
}