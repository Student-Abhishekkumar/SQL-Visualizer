import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Loader2, RotateCcw, TriangleAlert } from 'lucide-react'
import { Button } from './Button'
import { isChunkLoadError } from '../../app/chunkFailure'

export interface RecoveryPanelProps {
  title: string
  /** One neutral sentence about what was lost; both failure kinds use it. */
  description: string
  error: Error
  /** `screen` fills the route, `panel` sits inside the workspace chrome. */
  variant?: 'screen' | 'panel'
  retrying: boolean
  /** True after a retry that also failed, so the card explains what to do. */
  retryFailed: boolean
  onRetry: () => void
  secondaryAction?: ReactNode
}

/**
 * Recovery surface for a lazy chunk that never became usable.
 *
 * It never shows a stack trace: the message says what the user can do, and
 * the only technical detail is the failed download itself. The card takes
 * focus when it appears so keyboard and screen-reader users land on the
 * explanation instead of the top of the document. Retry stays focusable
 * while it runs (the button reports busy instead of disabling, which would
 * drop focus); the action itself is idempotent.
 */
export function RecoveryPanel({
  title,
  description,
  error,
  variant = 'screen',
  retrying,
  retryFailed,
  onRetry,
  secondaryAction,
}: RecoveryPanelProps) {
  const titleId = useId()
  const descriptionId = useId()
  const cardRef = useRef<HTMLDivElement>(null)
  const download = isChunkLoadError(error)

  useEffect(() => {
    cardRef.current?.focus({ preventScroll: true })
  }, [])

  return (
    <div
      className={`flex h-full min-h-0 w-full items-center justify-center overflow-y-auto p-4 ${
        variant === 'panel' ? 'bg-surface' : 'bg-bg'
      }`}
    >
      <div
        ref={cardRef}
        tabIndex={-1}
        role="alert"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        aria-busy={retrying || undefined}
        className="w-full max-w-md rounded-xl border border-border bg-surface p-5 shadow-sm outline-none"
      >
        <div className="flex items-start gap-3">
          <span
            className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-danger-soft text-danger"
            aria-hidden="true"
          >
            <TriangleAlert className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-sm font-semibold text-text-primary">
              {title}
            </h2>
            <p id={descriptionId} className="mt-1.5 text-[13px] leading-relaxed text-text-secondary">
              {description}
            </p>
            <p className="mt-2 text-xs leading-relaxed text-text-muted">
              {download
                ? 'The files needed here did not finish downloading. Check your connection and try again.'
                : 'Something went wrong while starting this part of the app. Trying again reloads it.'}
            </p>
            {download && (
              <p className="mt-1 text-xs leading-relaxed text-text-muted">
                If this keeps happening, reload the page to get the latest version.
              </p>
            )}
            {retryFailed && (
              <p role="status" className="mt-2 text-xs leading-relaxed text-danger">
                Still unavailable. Check your connection, then try again.
              </p>
            )}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="primary"
            size="sm"
            aria-disabled={retrying || undefined}
            onClick={retrying ? undefined : onRetry}
            icon={
              retrying ? (
                <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              ) : (
                <RotateCcw className="size-3.5" aria-hidden="true" />
              )
            }
          >
            {retrying ? 'Retrying…' : 'Try again'}
          </Button>
          {secondaryAction}
        </div>
      </div>
    </div>
  )
}