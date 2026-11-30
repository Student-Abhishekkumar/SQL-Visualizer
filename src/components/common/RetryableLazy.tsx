import { Suspense, useCallback, useRef, useState, type ComponentType, type ReactNode } from 'react'
import type { LazySlice } from '../../app/lazyChunks'
import { LazyChunkBoundary } from './LazyChunkBoundary'
import { RecoveryPanel } from './RecoveryPanel'

interface RetryableLazyProps<P extends object> {
  slice: LazySlice<P>
  surfaceProps: P
  fallback: ReactNode
  area: string
  title: string
  description: string
  variant?: 'screen' | 'panel'
  secondaryAction?: ReactNode
  onRecovered?: () => void
}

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
      setSurface(slice.component())
      setGeneration((value) => value + 1)
      try {
        onRecovered?.()
      } catch {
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