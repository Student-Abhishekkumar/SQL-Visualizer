import { Button } from '../components/common/Button'
import { CanvasLoadingMark } from '../components/common/CanvasLoadingMark'
import { RetryableLazy } from '../components/common/RetryableLazy'
import { workspaceShellSlice, type LazySlice, type WorkspaceSurfaceProps } from './lazyChunks'

/** Neutral full-bleed placeholder; `.lazy-fade` keeps it invisible for the
 *  common case where the chunk is already downloaded. */
export function WorkspaceChunkFallback() {
  return (
    <div className="lazy-fade flex h-full w-full items-center justify-center bg-bg">
      <CanvasLoadingMark label="Opening workspace…" />
    </div>
  )
}

interface WorkspaceShellProps {
  /** Leave the workspace, e.g. when its files cannot be recovered. */
  onExit: () => void
  /** Test seam: a deterministic slice instead of the real chunk import. */
  slice?: LazySlice<WorkspaceSurfaceProps>
}

/**
 * The workspace route. The shell chunk is separate from the homepage, so a
 * failed download must not leave an empty screen: this surface owns the
 * Suspense placeholder and the recovery card with its Retry action.
 */
export function WorkspaceShell({ onExit, slice = workspaceShellSlice }: WorkspaceShellProps) {
  return (
    <RetryableLazy
      slice={slice}
      surfaceProps={{}}
      fallback={<WorkspaceChunkFallback />}
      area="workspace"
      title="The workspace didn't load"
      description="The workspace files could not be opened. Your databases and saved queries are safe."
      secondaryAction={
        <Button type="button" variant="ghost" size="sm" onClick={onExit}>
          Back to homepage
        </Button>
      }
    />
  )
}