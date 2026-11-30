import { Button } from '../components/common/Button'
import { CanvasLoadingMark } from '../components/common/CanvasLoadingMark'
import { RetryableLazy } from '../components/common/RetryableLazy'
import { workspaceShellSlice, type LazySlice, type WorkspaceSurfaceProps } from './lazyChunks'

export function WorkspaceChunkFallback() {
  return (
    <div className="lazy-fade flex h-full w-full items-center justify-center bg-bg">
      <CanvasLoadingMark label="Opening workspace…" />
    </div>
  )
}

interface WorkspaceShellProps {
  onExit: () => void
  slice?: LazySlice<WorkspaceSurfaceProps>
}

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