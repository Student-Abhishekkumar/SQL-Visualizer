import { EditorLoadingFallback } from './EditorLoadingFallback'
import { RetryableLazy } from '../common/RetryableLazy'
import { editorSurfaceSlice, type EditorSurfaceProps, type LazySlice } from '../../app/lazyChunks'

interface SQLEditorProps {
  value: string
  onChange: (value: string) => void
  onRun: () => void
  /** Test seam: a deterministic slice instead of the real Monaco import. */
  slice?: LazySlice<EditorSurfaceProps>
}

/**
 * Lightweight editor boundary. Monaco and the SQL language support are
 * loaded on demand so the initial workspace shell does not wait for the
 * editor bundle. The surface is kept mounted after its first render, so
 * editor content, selection and decorations survive workspace switches.
 *
 * If the editor bundle cannot be downloaded, the recovery card replaces the
 * editor region only: the workspace, query text and results stay usable.
 */
export function SQLEditor({ slice = editorSurfaceSlice, ...props }: SQLEditorProps) {
  return (
    <RetryableLazy
      slice={slice}
      surfaceProps={props}
      fallback={<EditorLoadingFallback />}
      area="editor"
      variant="panel"
      title="The SQL editor didn't load"
      description="The editor files could not be opened. Your query and results are still here."
    />
  )
}