import { Component, type ErrorInfo, type ReactNode } from 'react'
import { chunkFailureMessage, getLastChunkFailure, isChunkLoadError } from '../../app/chunkFailure'

interface LazyChunkBoundaryProps {
  /** Development label; never shown to users. */
  area: string
  recovery: (error: Error) => ReactNode
  children: ReactNode
}

interface LazyChunkBoundaryState {
  error: Error | null
}

/**
 * Catches a rejected lazy import or a failure while the loaded surface
 * renders, and replaces that surface with a recovery card. It is scoped to
 * one chunk so a broken optional feature cannot take the page with it.
 *
 * Recovery is deliberately the caller's decision: the boundary knows how to
 * show the failure, the owning slice knows how to obtain a fresh component.
 */
export class LazyChunkBoundary extends Component<LazyChunkBoundaryProps, LazyChunkBoundaryState> {
  state: LazyChunkBoundaryState = { error: null }

  static getDerivedStateFromError(error: unknown): LazyChunkBoundaryState {
    if (error instanceof Error) return { error }
    // Vite's preload helper can throw the failed link's Event; keep the
    // download wording so the card still explains what happened.
    if (isChunkLoadError(error)) return { error: new Error(chunkFailureMessage(error)) }
    return { error: new Error(String(error)) }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    if (!import.meta.env.DEV) return
    // Component names and the failing file only: never query text or data.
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