import { EditorLoadingFallback } from './EditorLoadingFallback'
import { RetryableLazy } from '../common/RetryableLazy'
import { editorSurfaceSlice, type EditorSurfaceProps, type LazySlice } from '../../app/lazyChunks'

interface SQLEditorProps {
  value: string
  onChange: (value: string) => void
  onRun: () => void
  slice?: LazySlice<EditorSurfaceProps>
}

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