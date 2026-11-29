import { Suspense, useCallback, useRef, useState, type ComponentType, type ReactNode } from 'react'
import type { LazySlice } from '../../app/lazyChunks'
import { LazyChunkBoundary } from './LazyChunkBoundary'
import { RecoveryPanel } from './RecoveryPanel'

interface RetryableLazyProps<P extends object> {
  slice: LazySlice<P>
  surfaceProps: P
  /** Suspense placeholder for the normal first load. */
  fallback: ReactNode
  area: string
  title: string
  description: string
  variant?: 'screen' | 'panel'
  secondaryAction?: ReactNode
  /** Runs after a successful retry, for work the surface needs to start. */
  onRecovered?: () => void
}

/**
 * Combines a lazy slice with an error boundary: the normal path is plain
 * Suspense, and a failure becomes a recovery card whose Retry asks the slice
 * for a fresh import. A successful retry remounts the boundary with the new
 * lazy identity, so React never retries the promise that already rejected.
 *
 * Retry is guarded by a ref rather than a disabled button: the focused
 * control keeps focus while the download runs, and repeated presses cannot
 * start a second request.
 */
export function RetryableLazy<P extends object>({
  slice,
  surfaceProps,
  fallback,
  area,
  title,
  description,
  variant = 'screen',
  secondaryAction,
  onRecovered,
}: RetryableLazyProps<P>) {
  // The lazy identity is state, not a render-time creation: a retry replaces
  // it on purpose, which is the only way out of a rejected lazy promise.
  const [Surface, setSurface] = useState<ComponentType<P>>(() => slice.component())
  const [generation, setGeneration] = useState(0)
  const [retrying, setRetrying] = useState(false)
  const [retryFailed, setRetryFailed] = useState(false)
  const retryingRef = useRef(false)

  const handleRetry = useCallback(() => {
    if (retryingRef.current) return
    retryingRef.current = true
    setRetrying(true)
    setRetryFailed(false)
    void (async () => {
      try {
        await slice.retry()
      } catch {
        setRetryFailed(true)
        return
      } finally {
        retryingRef.current = false
        setRetrying(false)
      }
      // Fresh identity: the boundary remounts around the new lazy component.
      setSurface(slice.component())
      setGeneration((value) => value + 1)
      try {
        onRecovered?.()
      } catch {
        // The chunk is available again; restarting its work is best effort.
      }
    })()
  }, [slice, onRecovered])

  return (
    <LazyChunkBoundary
      key={generation}
      area={area}
      recovery={(error) => (
        <RecoveryPanel
          error={error}
          title={title}
          description={description}
          variant={variant}
          retrying={retrying}
          retryFailed={retryFailed}
          onRetry={handleRetry}
          secondaryAction={secondaryAction}
        />
      )}
    >
      <Suspense fallback={fallback}>
        <Surface {...surfaceProps} />
      </Suspense>
    </LazyChunkBoundary>
  )
}